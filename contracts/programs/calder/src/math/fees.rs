use super::capacity::{backing_used, capacity_used, CapacityUse};
use super::{add, bps_of, div_up, mul, mul_div, mul_div_up, sub, MathResult, BPS, SCALE, SECONDS_PER_HOUR};
use crate::constants::{
    Tier, BASE_BORROW_RATE, EVENT_TRADING_FEE_BPS, FEE_RESERVE_LIMIT_BPS, FEE_RESERVE_SHARE_BPS, FIRST_LOSS_BONUS,
    MAX_BACKERS_CUT, PROTOCOL_FEE_BPS, UTILIZATION_BORROW_RATE, UTILIZATION_CAP,
};
use crate::errors::CalderError;
use crate::state::MarketKind;

pub fn trading_fee(base: u128, fee_bps: u128, multiplier: u128) -> MathResult<u128> {
    mul_div_up(mul(base, fee_bps)?, multiplier, BPS * SCALE)
}

pub fn calder_fee_bps(kind: MarketKind, tier: Option<Tier>) -> MathResult<u128> {
    match kind {
        MarketKind::Event => Ok(EVENT_TRADING_FEE_BPS),
        MarketKind::Perp | MarketKind::Binary => Ok(tier.ok_or(CalderError::InvalidAccount)?.limits().trading_fee_bps),
    }
}

pub fn backers_cut(ratio: u128, starting_capacity: bool) -> MathResult<u128> {
    if starting_capacity {
        return Ok(0);
    }
    Ok(MAX_BACKERS_CUT.min(mul_div(FIRST_LOSS_BONUS, SCALE, add(SCALE, ratio)?)?))
}

fn weighted_capacity(uses: &[CapacityUse]) -> MathResult<u128> {
    let mut weighted = 0u128;
    for usage in uses {
        weighted = add(weighted, mul(usage.capacity, usage.ratio)?)?;
    }
    Ok(weighted)
}

pub fn weighted_ratio(uses: &[CapacityUse], fallback_ratio: u128) -> MathResult<u128> {
    Ok(weighted_ratio_of(weighted_capacity(uses)?, capacity_used(uses)?, fallback_ratio))
}

pub fn weighted_ratio_of(weighted_capacity: u128, capacity_used: u128, fallback_ratio: u128) -> u128 {
    if capacity_used == 0 {
        return fallback_ratio;
    }
    weighted_capacity / capacity_used
}

pub fn fee_reserve_limit(backing: u128, uses: &[CapacityUse], fallback_ratio: u128) -> MathResult<u128> {
    fee_reserve_limit_of(backing, weighted_capacity(uses)?, capacity_used(uses)?, fallback_ratio)
}

pub fn fee_reserve_limit_of(
    backing: u128,
    weighted_capacity: u128,
    capacity_used: u128,
    fallback_ratio: u128,
) -> MathResult<u128> {
    let ratio = weighted_ratio_of(weighted_capacity, capacity_used, fallback_ratio);
    mul_div(mul(backing, FEE_RESERVE_LIMIT_BPS)?, ratio, BPS * SCALE)
}

pub fn blended_cut(uses: &[CapacityUse], fallback_ratio: u128, starting_capacity: bool) -> MathResult<u128> {
    if starting_capacity {
        return Ok(0);
    }
    blended_cut_of(backing_used(uses)?, capacity_used(uses)?, fallback_ratio, false)
}

pub fn blended_cut_of(
    backing_used: u128,
    capacity_used: u128,
    fallback_ratio: u128,
    starting_capacity: bool,
) -> MathResult<u128> {
    if starting_capacity {
        return Ok(0);
    }
    if capacity_used == 0 {
        return backers_cut(fallback_ratio, false);
    }
    Ok(MAX_BACKERS_CUT.min(mul_div(FIRST_LOSS_BONUS, backing_used, capacity_used)?))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FeeSplit {
    pub protocol: u128,
    pub fee_reserve: u128,
    pub backers: u128,
    pub lps: u128,
}

pub fn split_fees(fees: u128, fee_reserve_held: u128, limit: u128, cut: u128) -> MathResult<FeeSplit> {
    let protocol = bps_of(fees, PROTOCOL_FEE_BPS)?;
    let room = limit.saturating_sub(fee_reserve_held);
    let fee_reserve = bps_of(fees, FEE_RESERVE_SHARE_BPS)?.min(room);
    let remainder = sub(sub(fees, protocol)?, fee_reserve)?;
    let backers = mul_div(remainder, cut, SCALE)?;
    Ok(FeeSplit { protocol, fee_reserve, backers, lps: remainder - backers })
}

pub fn utilization(vault_reserves: u128, vault_value: u128) -> MathResult<u128> {
    if vault_reserves == 0 {
        return Ok(0);
    }
    if vault_value == 0 {
        return Ok(SCALE);
    }
    Ok(mul_div_up(vault_reserves, SCALE, vault_value)?.min(SCALE))
}

pub fn borrow_rate_per_hour(utilization: u128) -> MathResult<u128> {
    add(BASE_BORROW_RATE, mul_div_up(UTILIZATION_BORROW_RATE, utilization, UTILIZATION_CAP)?)
}

pub fn roll_index(index: u128, rate_per_hour: u128, elapsed_seconds: i64) -> MathResult<u128> {
    if elapsed_seconds <= 0 {
        return Ok(index);
    }
    add(index, mul_div_up(rate_per_hour, u128::from(elapsed_seconds.unsigned_abs()), SECONDS_PER_HOUR)?)
}

pub fn borrow_fees_owed(reserve: u128, index: u128, stored_index: u128) -> MathResult<u128> {
    if index <= stored_index {
        return Ok(0);
    }
    mul_div_up(reserve, index - stored_index, SCALE)
}

pub fn market_borrow_fees_owed(index: u128, reserve_sum: u128, reserve_index_sum: u128) -> MathResult<u128> {
    let accrued = mul(index, reserve_sum)?;
    if accrued <= reserve_index_sum {
        return Ok(0);
    }
    div_up(accrued - reserve_index_sum, SCALE)
}
