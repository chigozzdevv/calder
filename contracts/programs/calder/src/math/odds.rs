//! Digital odds (section 8.2), the normal distribution, and claim prices (sections 8.4, 8.9 and 9.4).

use super::spread::{exposure_spread, lag_spread};
use super::{
    add, bps_of, div_up, mul, mul_div, mul_div_up, positive_part, price_to_scaled, scaled_to_price_down,
    scaled_to_price_up, signed, signed_mul, signed_sub, sqrt, sub, Direction, MathResult, Outcome, TradeSide, BPS,
    HALF_SCALE, PRICE_SCALE, SCALE, SECONDS_PER_YEAR,
};
use crate::constants::{
    CLAIM_MARKUP_BPS, CLAIM_MARKUP_MIN, MAX_DOWN_SLOTS_RATIO, MIN_BINARY_DURATION_SECONDS, PRE_EXPIRY_CUTOFF_SECONDS,
    TWAP_WINDOW_SECONDS, VOLATILITY_DAILY_BPS, VOLATILITY_UPDATE_BPS,
};
use crate::errors::CalderError;

/// floor(ln 2 × 1e18)
pub const LN2: u128 = 693_147_180_559_945_309;
/// floor(1 ÷ √(2π) × 1e18)
pub const INV_SQRT_2PI: u128 = 398_942_280_401_432_677;
/// ceil(√(2 ÷ π) × 1e18)
pub const SQRT_2_OVER_PI: u128 = 797_884_560_802_865_356;

/// exp_neg returns 0 from here on: e^−42 × 1e18 < 1.
const EXP_NEG_ZERO_FROM: u128 = 42 * SCALE;
/// From here on x² ÷ 2 ≥ 42, so the density is 0; checked first so x² can't overflow.
const DENSITY_ZERO_FROM: u128 = 10 * SCALE;
/// normal_tail uses the Taylor series up to here and the Mills ratio continued fraction above.
const TAIL_SERIES_LIMIT: u128 = 3 * SCALE;
/// normal_tail returns 0 from here on: P(Z > 9) × 1e18 < 1.
const TAIL_ZERO_FROM: u128 = 9 * SCALE;
const MILLS_DEPTH: u128 = 60;

/// e^−x for x ≥ 0 at SCALE: x = k ln 2 + r with |r| ≤ ln 2 ÷ 2, e^−r from its Taylor series
/// (terms truncated toward zero, summed until a term is zero), then shifted right by k.
pub fn exp_neg(x: u128) -> MathResult<u128> {
    if x >= EXP_NEG_ZERO_FROM {
        return Ok(0);
    }
    let k = (x + LN2 / 2) / LN2;
    let r = signed_sub(signed(x)?, signed(k * LN2)?)?;
    let scale = signed(SCALE)?;
    let mut term = scale;
    let mut sum = scale;
    let mut n: i128 = 1;
    while term != 0 {
        term = signed_mul(term, -r)? / signed_mul(n, scale)?;
        sum += term;
        n += 1;
    }
    Ok(positive_part(sum) >> k)
}

/// ln(x) for x > 0 at SCALE, signed: x = 2^k × y with y in [1, 2), then
/// ln y = 2 atanh(z), z = (y − 1) ÷ (y + 1), from its series summed until a term is zero.
pub fn ln(x: u128) -> MathResult<i128> {
    if x == 0 {
        return Err(CalderError::InvalidAmount);
    }
    let mut k: i128 = 0;
    let mut y = x;
    while y >= 2 * SCALE {
        y >>= 1;
        k += 1;
    }
    while y < SCALE {
        y <<= 1;
        k -= 1;
    }
    let z = (y - SCALE) * SCALE / (y + SCALE);
    let z2 = z * z / SCALE;
    let mut term = z;
    let mut sum = z;
    let mut n: u128 = 3;
    while term != 0 {
        term = term * z2 / SCALE;
        sum += term / n;
        n += 2;
    }
    let doubled = signed(mul(2, sum)?)?;
    signed_mul(k, signed(LN2)?)?
        .checked_add(doubled)
        .ok_or(CalderError::MathOverflow)
}

/// Standard normal density φ(x) at SCALE.
pub fn normal_density(x: i128) -> MathResult<u128> {
    let t = x.unsigned_abs();
    if t >= DENSITY_ZERO_FROM {
        return Ok(0);
    }
    mul_div(exp_neg(mul_div(t, t, 2 * SCALE)?)?, INV_SQRT_2PI, SCALE)
}

/// P(Z > t) for t ≥ 0 at SCALE. Up to t = 3: 1/2 − φ(t) × Σ t^(2n+1) ÷ (2n+1)!!.
/// Above: φ(t) × the Mills ratio from its continued fraction, evaluated from depth 60 back to 1.
pub fn normal_tail(t: u128) -> MathResult<u128> {
    if t >= TAIL_ZERO_FROM {
        return Ok(0);
    }
    let density = normal_density(signed(t)?)?;
    if t <= TAIL_SERIES_LIMIT {
        let t2 = t * t / SCALE;
        let mut term = t;
        let mut sum = t;
        let mut n: u128 = 3;
        while term != 0 {
            term = term * t2 / (n * SCALE);
            sum += term;
            n += 2;
        }
        let series = signed(mul_div(density, sum, SCALE)?)?;
        return Ok(positive_part(signed(HALF_SCALE)? - series));
    }
    let mut fraction = t;
    let mut n = MILLS_DEPTH;
    while n >= 1 {
        fraction = t + n * SCALE * SCALE / fraction;
        n -= 1;
    }
    mul_div(density, SCALE, fraction)
}

/// Standard normal distribution function N(x) at SCALE, with N(−x) = SCALE − N(x) exactly.
pub fn normal_cdf(x: i128) -> MathResult<u128> {
    let tail = normal_tail(x.unsigned_abs())?;
    Ok(if x >= 0 { SCALE - tail } else { tail })
}

/// Section 8.2: d2 = (ln(S ÷ K) − σ²T ÷ 2) ÷ (σ√T) at SCALE, with T in years of 365 days.
/// Price and strike share the feed's precision; σ is annualized at SCALE.
pub fn d2(price: u128, strike: u128, volatility: u128, seconds_to_expiry: u128) -> MathResult<i128> {
    if price == 0 || strike == 0 || volatility == 0 || seconds_to_expiry == 0 {
        return Err(CalderError::InvalidAmount);
    }
    let variance_rate = mul(volatility, volatility)?;
    let variance_time = mul_div(variance_rate, seconds_to_expiry, mul(SCALE, SECONDS_PER_YEAR)?)?;
    let deviation = sqrt(mul_div(variance_rate, seconds_to_expiry, SECONDS_PER_YEAR)?);
    if deviation == 0 {
        return Err(CalderError::InvalidAmount);
    }
    let log_ratio = ln(mul_div(price, SCALE, strike)?)?;
    let numerator = signed_mul(signed_sub(log_ratio, signed(variance_time / 2)?)?, signed(SCALE)?)?;
    Ok(numerator / signed(deviation)?)
}

/// P(above K at T) = N(d2) at SCALE.
pub fn above_odds(price: u128, strike: u128, volatility: u128, seconds_to_expiry: u128) -> MathResult<u128> {
    normal_cdf(d2(price, strike, volatility, seconds_to_expiry)?)
}

/// Fair odds of a binary outcome at SCALE: N(d2) for `yes` on "above", N(−d2) for `yes` on
/// "below", and 1 minus those for `no`. All four come from one N(d2), so they add up exactly.
pub fn fair_odds(direction: Direction, outcome: Outcome, above: u128) -> u128 {
    let yes = match direction {
        Direction::Above => above,
        Direction::Below => SCALE - above,
    };
    match outcome {
        Outcome::Yes => yes,
        Outcome::No => SCALE - yes,
    }
}

/// Section 8.3: within the feed's bounds, at most 20% from the previous σ and 50% from σ 24 hours earlier.
pub fn volatility_update_allowed(next: u128, previous: u128, day_ago: u128, lowest: u128, highest: u128) -> MathResult<bool> {
    if next < lowest || next > highest {
        return Ok(false);
    }
    if mul(next.abs_diff(previous), BPS)? > mul(VOLATILITY_UPDATE_BPS, previous)? {
        return Ok(false);
    }
    Ok(mul(next.abs_diff(day_ago), BPS)? <= mul(VOLATILITY_DAILY_BPS, day_ago)?)
}

/// Section 8.4: min(max(1¢, 2% of fair odds), (1 − fair odds) ÷ 2), at SCALE per share, rounded up.
pub fn markup(fair: u128) -> MathResult<u128> {
    let floor = CLAIM_MARKUP_MIN.max(mul_div_up(fair, CLAIM_MARKUP_BPS, BPS)?);
    Ok(floor.min(sub(SCALE + 1, fair)? / 2))
}

/// One claim price: the parts at SCALE per share, and the price in USDC per share at PRICE_SCALE,
/// rounded up on a buy and down on a sale, never below 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimPrice {
    /// Fair odds for a binary, or the buy-side or sell-side price for an event market.
    pub fair_odds: u128,
    pub markup: u128,
    pub exposure_spread: u128,
    pub lag_spread: u128,
    pub price: u128,
}

fn buy(fair: u128, exposure: u128, lag: u128) -> MathResult<ClaimPrice> {
    let up = markup(fair)?;
    let total = add(add(add(fair, up)?, exposure)?, lag)?;
    Ok(ClaimPrice { fair_odds: fair, markup: up, exposure_spread: exposure, lag_spread: lag, price: scaled_to_price_up(total)? })
}

fn sell(fair: u128, exposure: u128, lag: u128) -> MathResult<ClaimPrice> {
    let value = signed_sub(signed_sub(signed(fair)?, signed(exposure)?)?, signed(lag)?)?;
    let price = if value > 0 { scaled_to_price_down(positive_part(value)) } else { 0 };
    Ok(ClaimPrice { fair_odds: fair, markup: 0, exposure_spread: exposure, lag_spread: lag, price })
}

pub struct BinaryPriceInput {
    pub trade: TradeSide,
    pub direction: Direction,
    pub outcome: Outcome,
    /// Pyth price and strike in the feed's precision.
    pub price: u128,
    pub strike: u128,
    /// Annualized σ at SCALE.
    pub volatility: u128,
    pub seconds_to_expiry: u128,
    pub max_price_age_seconds: u128,
    /// LP allocation of all binaries on the feed, and the per-feed binary cap.
    pub exposure: u128,
    pub exposure_cap: u128,
}

/// Sections 8.4 and 8.10: fair odds + markup + exposure spread + lag spread on a buy;
/// fair odds − exposure spread − lag spread on a sale.
pub fn binary_claim_price(input: &BinaryPriceInput) -> MathResult<ClaimPrice> {
    let d = d2(input.price, input.strike, input.volatility, input.seconds_to_expiry)?;
    let odds = fair_odds(input.direction, input.outcome, normal_cdf(d)?);
    let exposure = exposure_spread(input.exposure, input.exposure_cap)?;
    let lag = lag_spread(d, input.max_price_age_seconds, input.seconds_to_expiry)?;
    match input.trade {
        TradeSide::Buy => buy(odds, exposure, lag),
        TradeSide::Sell => sell(odds, exposure, lag),
    }
}

/// The buy-side price of an event outcome at PRICE_SCALE: the ask for `yes`, 1 − bid for `no`.
pub fn event_buy_side_price(outcome: Outcome, bid: u128, ask: u128) -> MathResult<u128> {
    match outcome {
        Outcome::Yes => Ok(ask),
        Outcome::No => sub(PRICE_SCALE, bid),
    }
}

/// The sell-side price of an event outcome at PRICE_SCALE: the bid for `yes`, 1 − ask for `no`.
pub fn event_sell_side_price(outcome: Outcome, bid: u128, ask: u128) -> MathResult<u128> {
    match outcome {
        Outcome::Yes => Ok(bid),
        Outcome::No => sub(PRICE_SCALE, ask),
    }
}

/// Section 9.4: buy-side price + markup + exposure spread on a buy; sell-side price − exposure
/// spread on a sale. `exposure` is the LP allocation on the market's tag, against the tag cap.
pub fn event_claim_price(
    trade: TradeSide,
    outcome: Outcome,
    bid: u128,
    ask: u128,
    exposure: u128,
    exposure_cap: u128,
) -> MathResult<ClaimPrice> {
    let spread = exposure_spread(exposure, exposure_cap)?;
    match trade {
        TradeSide::Buy => buy(price_to_scaled(event_buy_side_price(outcome, bid, ask)?)?, spread, 0),
        TradeSide::Sell => sell(price_to_scaled(event_sell_side_price(outcome, bid, ask)?)?, spread, 0),
    }
}

/// Shares × price, rounded up: what a buyer pays before fees.
pub fn claim_cost(shares: u128, price: u128) -> MathResult<u128> {
    mul_div_up(shares, price, PRICE_SCALE)
}

/// Shares × price, rounded down: what a seller receives before fees.
pub fn claim_proceeds(shares: u128, price: u128) -> MathResult<u128> {
    mul_div(shares, price, PRICE_SCALE)
}

/// Sections 8.1, 9.7 and 9.9: what `shares` of an outcome pay at settlement before any pro-rata
/// cut, rounded down. Each `yes` share pays `yes_fraction` at PRICE_SCALE (1 USDC on a `yes`
/// result, 0 on `no`, the fraction of a split) and each `no` share the rest.
pub fn claim_payout(outcome: Outcome, shares: u128, yes_fraction: u128) -> MathResult<u128> {
    if yes_fraction > PRICE_SCALE {
        return Err(CalderError::InvalidAmount);
    }
    let fraction = match outcome {
        Outcome::Yes => yes_fraction,
        Outcome::No => PRICE_SCALE - yes_fraction,
    };
    mul_div(shares, fraction, PRICE_SCALE)
}

/// A quote's max cost: the cost plus `slippage_bps` of it, rounded down.
pub fn max_cost(cost: u128, slippage_bps: u128) -> MathResult<u128> {
    add(cost, bps_of(cost, slippage_bps)?)
}

/// Section 12.7: what a claim market's shares are worth at `yes_value` and `no_value` per share, at
/// SCALE, rounded up: a binary's fair odds, or an event market's buy-side prices.
pub fn claims_owed(yes_shares: u128, no_shares: u128, yes_value: u128, no_value: u128) -> MathResult<u128> {
    div_up(add(mul(yes_shares, yes_value)?, mul(no_shares, no_value)?)?, SCALE)
}

/// Section 8.9: binds and sells on a binary stop 5 minutes before expiry.
pub fn trading_cutoff_refusal(now: i64, expires_at: i64) -> MathResult<()> {
    if now >= expires_at.saturating_sub(PRE_EXPIRY_CUTOFF_SECONDS) {
        return Err(CalderError::TradingCutoff);
    }
    Ok(())
}

/// Section 8.9: a binary's expiry is at least 15 minutes after the market is created.
pub fn binary_expiry_refusal(created_at: i64, expires_at: i64) -> MathResult<()> {
    if expires_at.saturating_sub(created_at) < MIN_BINARY_DURATION_SECONDS {
        return Err(CalderError::ExpiryTooSoon);
    }
    Ok(())
}

/// Section 8.9: the window a TWAP update can settle a binary on. It must be 60 seconds long, end at
/// the expiry or a whole number k of 60-second steps after it, and have a down_slots_ratio of at
/// most 100,000 of 1,000,000. Returns k: 0 for the window ending at expiry, k ≥ 1 for a fallback
/// window. Any other window is StaleOracle.
pub fn settlement_window(expires_at: i64, start_time: i64, end_time: i64, down_slots_ratio: u32) -> MathResult<u64> {
    let after_expiry = end_time.checked_sub(expires_at).ok_or(CalderError::StaleOracle)?;
    let valid = end_time.checked_sub(start_time) == Some(TWAP_WINDOW_SECONDS)
        && down_slots_ratio <= MAX_DOWN_SLOTS_RATIO
        && after_expiry >= 0
        && after_expiry % TWAP_WINDOW_SECONDS == 0;
    if !valid {
        return Err(CalderError::StaleOracle);
    }
    Ok((after_expiry / TWAP_WINDOW_SECONDS).unsigned_abs())
}

/// Sections 8.9 and 24.3: what each `yes` share of a binary pays on its settlement price, at
/// PRICE_SCALE: all of 1 USDC above the strike for "above" and below it for "below", nothing
/// otherwise. A price exactly at the strike pays `no`.
pub fn binary_yes_fraction(direction: Direction, price: i128, strike: u128) -> MathResult<u128> {
    let strike = signed(strike)?;
    let yes = match direction {
        Direction::Above => price > strike,
        Direction::Below => price < strike,
    };
    Ok(if yes { PRICE_SCALE } else { 0 })
}

/// Section 9.5: buys and sells on an event market stop at its trading close.
pub fn event_trading_refusal(now: i64, closes_at: i64) -> MathResult<()> {
    if now >= closes_at {
        return Err(CalderError::MarketClosed);
    }
    Ok(())
}
