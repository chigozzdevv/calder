//! Capacity, caps and the per-market check (sections 8.7 and 11.1 to 11.3), and the flow score (section 11.6).

use super::{
    add, bps_of, div_ceil, mul, mul_div, mul_div_up, positive_part, signed, signed_add, signed_mul, signed_sub, sub,
    MathResult, Outcome, TradeSide, BPS, PRICE_TO_SCALE, SCALE,
};
use crate::constants::{
    Tier, EVENT_PER_MARKET_CAP_BPS, EVENT_RATIO, FLOW_SCORE_MIN_DAYS, FLOW_SCORE_MIN_FILLS, PER_APP_CAP_BPS,
    STARTING_CAPACITY_CEILING_BPS, STARTING_CAPACITY_PER_APP, TAG_CAP_BPS, VAULT_RESERVES_CAP_BPS,
};
use crate::errors::CalderError;
use crate::state::MarketKind;

/// Capacity one cover or claim market uses (a reserve or a share of the lock) and its market's effective ratio.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CapacityUse {
    pub capacity: u128,
    pub ratio: u128,
}

fn tier_of(tier: Option<Tier>) -> MathResult<Tier> {
    tier.ok_or(CalderError::InvalidAccount)
}

pub fn tier_ratio(kind: MarketKind, tier: Option<Tier>) -> MathResult<u128> {
    match kind {
        MarketKind::Event => Ok(EVENT_RATIO),
        MarketKind::Perp | MarketKind::Binary => Ok(tier_of(tier)?.limits().ratio),
    }
}

pub fn per_market_cap_bps(kind: MarketKind, tier: Option<Tier>) -> MathResult<u128> {
    match kind {
        MarketKind::Event => Ok(EVENT_PER_MARKET_CAP_BPS),
        MarketKind::Perp | MarketKind::Binary => Ok(tier_of(tier)?.limits().per_market_cap_bps),
    }
}

/// The tier ratio times the app's flow multiplier once its flow score is active (section 11.1).
pub fn effective_ratio(ratio: u128, flow_multiplier: u128) -> MathResult<u128> {
    mul_div(ratio, flow_multiplier, SCALE)
}

pub fn lp_allocation(backing: u128, ratio: u128) -> MathResult<u128> {
    mul_div(backing, ratio, SCALE)
}

pub fn capacity(backing: u128, ratio: u128) -> MathResult<u128> {
    add(backing, lp_allocation(backing, ratio)?)
}

/// The backing a dollar of capacity takes: 1 ÷ (1 + ratio), rounded up.
pub fn backing_used_for(capacity_used: u128, ratio: u128) -> MathResult<u128> {
    mul_div_up(capacity_used, SCALE, add(SCALE, ratio)?)
}

pub fn lp_allocation_used_for(capacity_used: u128, ratio: u128) -> MathResult<u128> {
    sub(capacity_used, backing_used_for(capacity_used, ratio)?)
}

pub fn backing_used(uses: &[CapacityUse]) -> MathResult<u128> {
    let mut total = 0u128;
    for usage in uses {
        total = add(total, backing_used_for(usage.capacity, usage.ratio)?)?;
    }
    Ok(total)
}

pub fn capacity_used(uses: &[CapacityUse]) -> MathResult<u128> {
    let mut total = 0u128;
    for usage in uses {
        total = add(total, usage.capacity)?;
    }
    Ok(total)
}

/// A cap of the vault in basis points, rounded down.
pub fn cap_of(vault_value: u128, cap_bps: u128) -> MathResult<u128> {
    bps_of(vault_value, cap_bps)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimShareSplit {
    pub backing_used: u128,
    pub lp_allocation: u128,
}

/// Splits a claim market's share of the lock (section 8.7): the backing part is share ÷ (1 + ratio),
/// at most the app's backing not used by its other covers, and the rest is LP allocation.
/// An app on starting capacity has no backing, so its shares are all LP allocation.
pub fn split_claim_share(share: u128, ratio: u128, available_backing: i128) -> MathResult<ClaimShareSplit> {
    let backing = backing_used_for(share, ratio)?.min(positive_part(available_backing));
    Ok(ClaimShareSplit { backing_used: backing, lp_allocation: share - backing })
}

/// Section 11.1: the backing used by every cover after a bind or renewal must fit the app's backing.
pub fn backing_refusal(backing: u128, backing_used_after: u128) -> MathResult<()> {
    if backing_used_after > backing {
        return Err(CalderError::CapacityExceeded);
    }
    Ok(())
}

pub struct LpCap {
    pub lp_allocation: u128,
    pub cap_bps: u128,
}

pub struct LpCapCheck<'a> {
    pub vault_value: u128,
    /// LP allocation the bind or renewal adds.
    pub lp_added: u128,
    pub market: LpCap,
    pub app_lp_allocation: u128,
    /// Binaries: all binaries on the feed, across every app, capped at the tier's per-market cap.
    pub feed_binaries: Option<LpCap>,
    /// Event markets: the LP allocation on each of the market's correlation tags, across every app.
    pub tags: &'a [u128],
}

/// Section 11.3: the per-market, per-feed binary, per-tag and per-app caps on LP allocation.
pub fn lp_cap_refusal(check: &LpCapCheck) -> MathResult<()> {
    let exceeds = |used: u128, cap_bps: u128| -> MathResult<bool> {
        Ok(add(used, check.lp_added)? > cap_of(check.vault_value, cap_bps)?)
    };
    if exceeds(check.market.lp_allocation, check.market.cap_bps)? {
        return Err(CalderError::CapacityExceeded);
    }
    if exceeds(check.app_lp_allocation, PER_APP_CAP_BPS)? {
        return Err(CalderError::CapacityExceeded);
    }
    if let Some(feed) = &check.feed_binaries {
        if exceeds(feed.lp_allocation, feed.cap_bps)? {
            return Err(CalderError::CapacityExceeded);
        }
    }
    for tag in check.tags {
        if exceeds(*tag, TAG_CAP_BPS)? {
            return Err(CalderError::CapacityExceeded);
        }
    }
    Ok(())
}

/// Section 11.3: vault reserves, each feed's net worst case plus the shared reserve at no less than
/// the lock, at most 50% of the vault.
pub fn vault_reserves_refusal(vault_reserves_after: u128, vault_value: u128) -> MathResult<()> {
    if vault_reserves_after > cap_of(vault_value, VAULT_RESERVES_CAP_BPS)? {
        return Err(CalderError::CapacityExceeded);
    }
    Ok(())
}

pub struct StartingCapacityCheck {
    pub kind: MarketKind,
    pub tier: Option<Tier>,
    pub added: u128,
    pub app_used: u128,
    pub all_apps_used: u128,
    pub vault_value: u128,
}

/// Section 11.2: Tier 1 perps and binaries only, 2,000 USDC per app, 0.5% of the vault across all such apps.
pub fn starting_capacity_refusal(check: &StartingCapacityCheck) -> MathResult<()> {
    let eligible = match (check.kind, check.tier) {
        (MarketKind::Event, _) | (_, None) => false,
        (_, Some(tier)) => tier.limits().starting_capacity,
    };
    if !eligible
        || add(check.app_used, check.added)? > STARTING_CAPACITY_PER_APP
        || add(check.all_apps_used, check.added)? > cap_of(check.vault_value, STARTING_CAPACITY_CEILING_BPS)?
    {
        return Err(CalderError::CapacityExceeded);
    }
    Ok(())
}

pub struct PerMarketCheck {
    pub yes_payout: u128,
    pub no_payout: u128,
    pub premiums: u128,
    /// The app's backing not used by its other covers; below zero counts as zero.
    pub available_backing: i128,
    pub lp_cap: u128,
}

/// Section 8.7: the market's largest payout minus its premiums fits its app's available backing plus its LP cap.
pub fn per_market_refusal(check: &PerMarketCheck) -> MathResult<()> {
    let largest = signed(check.yes_payout.max(check.no_payout))?;
    let uncovered = signed_sub(largest, signed(check.premiums)?)?;
    let allowed = signed(add(positive_part(check.available_backing), check.lp_cap)?)?;
    if uncovered > allowed {
        return Err(CalderError::TailRiskLimit);
    }
    Ok(())
}

pub fn flow_score_active(history_days: u128, fills: u128) -> bool {
    history_days >= FLOW_SCORE_MIN_DAYS && fills >= FLOW_SCORE_MIN_FILLS
}

/// Section 11.6: price move in the trader's favor × quantity ÷ size, at SCALE, rounded up.
pub fn perp_markout(side: TradeSide, fill_price: u128, later_price: u128, quantity: u128, size: u128) -> MathResult<i128> {
    let movement = match side {
        TradeSide::Buy => signed_sub(signed(later_price)?, signed(fill_price)?)?,
        TradeSide::Sell => signed_sub(signed(fill_price)?, signed(later_price)?)?,
    };
    div_ceil(signed_mul(movement, signed(quantity)?)?, signed(size)?)
}

/// Section 11.6: fair value move per share in the trader's favor × shares ÷ cost, at SCALE, rounded up.
pub fn claim_markout(side: TradeSide, fill_value: u128, later_value: u128, shares: u128, cost: u128) -> MathResult<i128> {
    let movement = match side {
        TradeSide::Buy => signed_sub(signed(later_value)?, signed(fill_value)?)?,
        TradeSide::Sell => signed_sub(signed(fill_value)?, signed(later_value)?)?,
    };
    div_ceil(signed_mul(movement, signed(shares)?)?, signed(cost)?)
}

/// An event claim's fair value for markouts: the midpoint of a bid and ask at SCALE, and 1 minus it for `no`.
pub fn event_fair_value(outcome: Outcome, bid: u128, ask: u128) -> MathResult<u128> {
    let mid = mul(add(bid, ask)?, PRICE_TO_SCALE)? / 2;
    match outcome {
        Outcome::Yes => Ok(mid),
        Outcome::No => sub(SCALE, mid),
    }
}

/// One fill's term in the flow score: its 60-second markout divided by its market's fee rate, rounded up.
pub fn flow_term(markout: i128, fee_bps: u128) -> MathResult<i128> {
    div_ceil(signed_mul(markout, signed(BPS)?)?, signed(fee_bps)?)
}

/// Where an app's flow falls on the flow score's line, from 0 to SCALE: the mean of its fills'
/// terms, rounded up and clamped.
pub fn flow_position_of(total: i128, count: u128) -> MathResult<u128> {
    if count == 0 {
        return Ok(0);
    }
    Ok(positive_part(div_ceil(total, signed(count)?)?).min(SCALE))
}

/// Section 11.6 over a list of fills, each a 60-second markout and its market's fee rate.
pub fn flow_position(fills: &[(i128, u128)]) -> MathResult<u128> {
    let mut total = 0i128;
    for (markout, fee_bps) in fills {
        total = signed_add(total, flow_term(*markout, *fee_bps)?)?;
    }
    flow_position_of(total, fills.len() as u128)
}

/// The capacity multiplier on the tier ratio: 1.5× at position 0 down to 0.5× at position 1.
pub fn flow_capacity_multiplier(position: u128) -> u128 {
    3 * SCALE / 2 - position.min(SCALE)
}

/// The multiplier on Calder's trading fee: 0.75× (−25%) at position 0 up to 1.5× (+50%) at position 1.
pub fn flow_fee_multiplier(position: u128) -> MathResult<u128> {
    add(3 * SCALE / 4, mul_div_up(position.min(SCALE), 3, 4)?)
}
