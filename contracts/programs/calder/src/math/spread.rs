//! Perp prices with the skew spread (section 7.1), and the claim exposure and lag spreads (section 8.4).

use super::odds::{normal_density, SQRT_2_OVER_PI};
use super::{add, bps_of, div_up, mul, mul_div_up, sqrt_up, sub, MathResult, Side, TradeSide, BPS, SCALE};
use crate::constants::CLAIM_EXPOSURE_SPREAD_MAX;
use crate::errors::CalderError;

/// Section 7.1: price × maxSkewSpreadBps × |net size after the trade| ÷ feed net cap, in the
/// feed's precision, rounded up. A trade that reduces the vault's net exposure pays none.
/// Net sizes are signed: longs minus shorts across every app.
pub fn skew_spread(price: u128, max_skew_spread_bps: u128, net_before: i128, net_after: i128, feed_net_cap: u128) -> MathResult<u128> {
    let after = net_after.unsigned_abs();
    if after == 0 || after < net_before.unsigned_abs() {
        return Ok(0);
    }
    if feed_net_cap == 0 {
        return Err(CalderError::InvalidAmount);
    }
    mul_div_up(mul(price, max_skew_spread_bps)?, after, mul(feed_net_cap, BPS)?)
}

/// A trade may not push the net size past the feed net cap; one that reduces it is always allowed.
pub fn feed_net_cap_refusal(net_before: i128, net_after: i128, feed_net_cap: u128) -> MathResult<()> {
    let after = net_after.unsigned_abs();
    if after > feed_net_cap && after >= net_before.unsigned_abs() {
        return Err(CalderError::CapacityExceeded);
    }
    Ok(())
}

/// Buying (opening a long, closing a short) pays the price plus confidence plus skew spread.
pub fn buy_price(price: u128, conf: u128, skew: u128) -> MathResult<u128> {
    add(add(price, conf)?, skew)
}

/// Selling (opening a short, closing a long) receives the price minus confidence minus skew spread.
pub fn sell_price(price: u128, conf: u128, skew: u128) -> MathResult<u128> {
    sub(sub(price, conf)?, skew)
}

pub fn open_price(side: Side, price: u128, conf: u128, skew: u128) -> MathResult<u128> {
    match side {
        Side::Long => buy_price(price, conf, skew),
        Side::Short => sell_price(price, conf, skew),
    }
}

/// The closing price: closing a long is a sale and closing a short a purchase.
pub fn close_price(side: Side, price: u128, conf: u128, skew: u128) -> MathResult<u128> {
    match side {
        Side::Long => sell_price(price, conf, skew),
        Side::Short => buy_price(price, conf, skew),
    }
}

/// Sections 18.1 and 19: the worst fill price an order accepts, the quoted price moved against the
/// trader by `slippage_bps` and rounded toward the quote. A buy accepts at most it, a sale at least it.
pub fn worst_fill_price(side: TradeSide, price: u128, slippage_bps: u128) -> MathResult<u128> {
    let slippage = bps_of(price, slippage_bps)?;
    match side {
        TradeSide::Buy => add(price, slippage),
        TradeSide::Sell => Ok(price.saturating_sub(slippage)),
    }
}

/// A buy filled above its worst price, or a sale below it, is refused (section 18.6).
pub fn slippage_refusal(side: TradeSide, fill_price: u128, worst_price: u128) -> MathResult<()> {
    let past = match side {
        TradeSide::Buy => fill_price > worst_price,
        TradeSide::Sell => fill_price < worst_price,
    };
    if past {
        return Err(CalderError::SlippageExceeded);
    }
    Ok(())
}

/// Sections 8.4 and 9.4: rises linearly from 0 to 1¢ per share as exposure (LP allocation on the
/// feed's binaries, or on the event market's tag) approaches its cap. At SCALE per share, rounded up.
pub fn exposure_spread(exposure: u128, cap: u128) -> MathResult<u128> {
    if exposure == 0 {
        return Ok(0);
    }
    if cap == 0 || exposure >= cap {
        return Ok(CLAIM_EXPOSURE_SPREAD_MAX);
    }
    mul_div_up(CLAIM_EXPOSURE_SPREAD_MAX, exposure, cap)
}

/// Section 8.4: φ(d2) × √(2/π) × √(max price age ÷ time to expiry) per share, at SCALE, rounded up.
pub fn lag_spread(d2: i128, max_price_age_seconds: u128, seconds_to_expiry: u128) -> MathResult<u128> {
    if seconds_to_expiry == 0 {
        return Err(CalderError::InvalidAmount);
    }
    let time_root = sqrt_up(div_up(mul(mul(max_price_age_seconds, SCALE)?, SCALE)?, seconds_to_expiry)?);
    mul_div_up(mul_div_up(normal_density(d2)?, SQRT_2_OVER_PI, SCALE)?, time_root, SCALE)
}
