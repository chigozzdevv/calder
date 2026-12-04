//! What covers can owe: position terms (sections 7.2 to 7.4), renewal (section 7.6) and the
//! claim book's tail-risk bound, lock and shares of the lock (sections 8.6 and 8.7).

use std::collections::BTreeMap;

use anchor_lang::prelude::*;

use super::fees::trading_fee;
use super::waterfall::MarkResults;
use super::{
    add, bps_of_up, div_floor, div_up, mul, mul_div, mul_div_floor, mul_div_truncating, mul_div_up, positive_part,
    signed, signed_add, signed_mul, signed_sub, sqrt_up, sub, Direction, MathResult, Side, BPS, PRICE_SCALE, SCALE,
};
use crate::constants::{
    Tier, AUTO_RENEW_TRIGGER_BPS, MAX_MOVE_CEILING_BPS, MAX_MOVE_LIMIT_MULTIPLE, MIN_COLLATERAL,
    TYPICAL_DAILY_MOVE_UPDATE_BPS,
};
use crate::errors::CalderError;
use crate::state::AssetClass;

/// Quantity = size ÷ entry price, at SCALE: USDC base units per unit of the feed's price mantissa.
pub fn quantity_of(size: u128, entry_price: u128) -> MathResult<u128> {
    mul_div(size, SCALE, entry_price)
}

/// Size = quantity × price, rounded up.
pub fn size_of(quantity: u128, price: u128) -> MathResult<u128> {
    mul_div_up(quantity, price, SCALE)
}

/// Section 7.2: size × max move, rounded up.
pub fn reserve_of(size: u128, max_move_bps: u128) -> MathResult<u128> {
    bps_of_up(size, max_move_bps)
}

/// Entry × (1 + max move) for a long, rounded up, and entry × (1 − max move) for a short, rounded down.
pub fn cap_price(side: Side, entry_price: u128, max_move_bps: u128) -> MathResult<u128> {
    match side {
        Side::Long => mul_div_up(entry_price, add(BPS, max_move_bps)?, BPS),
        Side::Short => mul_div(entry_price, BPS - max_move_bps.min(BPS), BPS),
    }
}

/// Section 7.2: the position closes at its cap once its closing price reaches the cap price.
pub fn cap_reached(side: Side, cap: u128, closing_price: u128) -> bool {
    match side {
        Side::Long => closing_price >= cap,
        Side::Short => closing_price <= cap,
    }
}

/// Section 7.2: min(10 × typical daily move rounded down to a whole percent, 100%).
pub fn max_move_limit_bps(typical_daily_move_bps: u128) -> MathResult<u128> {
    let tenfold = mul(typical_daily_move_bps, MAX_MOVE_LIMIT_MULTIPLE)?;
    Ok((tenfold - tenfold % 100).min(MAX_MOVE_CEILING_BPS))
}

/// A market's max move for new positions: at most the feed's current limit.
pub fn effective_max_move_bps(market_max_move_bps: u128, limit_bps: u128) -> u128 {
    market_max_move_bps.min(limit_bps)
}

/// Each weekly update of the typical daily move can move it by at most 25% (section 7.2).
pub fn typical_daily_move_update_allowed(previous_bps: u128, next_bps: u128) -> MathResult<bool> {
    Ok(mul(next_bps.abs_diff(previous_bps), BPS)? <= mul(TYPICAL_DAILY_MOVE_UPDATE_BPS, previous_bps)?)
}

/// Market creation (section 6.5): max move within the feed's limit and leverage within the tier's.
pub fn perp_market_refusal(max_move_bps: u128, limit_bps: u128, max_leverage: u128, tier: Tier) -> MathResult<()> {
    if max_move_bps > limit_bps {
        return Err(CalderError::MaxMoveTooHigh);
    }
    if max_leverage < 1 || max_leverage > tier.limits().max_leverage {
        return Err(CalderError::LeverageTooHigh);
    }
    Ok(())
}

/// Section 7.2: collateral of at least the minimum, and size ÷ collateral within the market's max leverage.
pub fn perp_bind_refusal(size: u128, collateral: u128, max_leverage: u128) -> MathResult<()> {
    if collateral < MIN_COLLATERAL {
        return Err(CalderError::BelowMinCollateral);
    }
    if size > mul(max_leverage, collateral)? {
        return Err(CalderError::LeverageTooHigh);
    }
    Ok(())
}

/// Sections 7.1 and 7.2: quantity × (exit − entry) for a long, quantity × (entry − exit) for a
/// short, rounded toward −∞, and never more than the reserve.
pub fn pnl(side: Side, quantity: u128, entry_price: u128, exit_price: u128, reserve: u128) -> MathResult<i128> {
    let movement = match side {
        Side::Long => signed_sub(signed(exit_price)?, signed(entry_price)?)?,
        Side::Short => signed_sub(signed(entry_price)?, signed(exit_price)?)?,
    };
    Ok(mul_div_floor(movement, quantity, SCALE)?.min(signed(reserve)?))
}

pub fn equity(collateral: u128, pnl_at_close: i128, borrow_owed: u128) -> MathResult<i128> {
    signed_sub(signed_add(signed(collateral)?, pnl_at_close)?, signed(borrow_owed)?)
}

pub fn maintenance_margin(size: u128, maintenance_margin_bps: u128) -> MathResult<u128> {
    bps_of_up(size, maintenance_margin_bps)
}

/// Section 7.4: liquidatable when equity ≤ maintenance margin × size.
pub fn is_liquidatable(equity_value: i128, size: u128, maintenance_margin_bps: u128) -> MathResult<bool> {
    Ok(equity_value <= signed(maintenance_margin(size, maintenance_margin_bps)?)?)
}

/// The closing price at which equity reaches maintenance margin, rounded toward entry for safety:
/// up for a long (never below 0), down for a short.
pub fn liquidation_price(
    side: Side,
    entry_price: u128,
    quantity: u128,
    collateral: u128,
    borrow_owed: u128,
    size: u128,
    maintenance_margin_bps: u128,
) -> MathResult<i128> {
    let cushion = signed_sub(
        signed_sub(signed(collateral)?, signed(borrow_owed)?)?,
        signed(maintenance_margin(size, maintenance_margin_bps)?)?,
    )?;
    let distance = div_floor(signed_mul(cushion, signed(SCALE)?)?, signed(quantity)?)?;
    let entry = signed(entry_price)?;
    match side {
        Side::Long => Ok(signed_sub(entry, distance)?.max(0)),
        Side::Short => signed_add(entry, distance),
    }
}

/// Section 7.3: size ÷ (collateral after the removal + min(0, PnL) − borrow fees owed) within max
/// leverage. At every tier max leverage leaves more than maintenance margin, so this check also
/// keeps the position above it.
pub fn remove_collateral_refusal(
    size: u128,
    collateral_after: u128,
    pnl_at_close: i128,
    borrow_owed: u128,
    max_leverage: u128,
) -> MathResult<()> {
    let denominator = signed_sub(signed_add(signed(collateral_after)?, pnl_at_close.min(0))?, signed(borrow_owed)?)?;
    if denominator <= 0 || signed(size)? > signed_mul(signed(max_leverage)?, denominator)? {
        return Err(CalderError::LeverageTooHigh);
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PositionPortion {
    pub size: u128,
    pub quantity: u128,
    pub collateral: u128,
    pub reserve: u128,
}

/// Section 7.3: closing part of the size releases the same fraction of quantity, collateral and
/// reserve, rounded down; the whole size releases everything.
pub fn closed_portion(position: &PositionPortion, close_size: u128) -> MathResult<PositionPortion> {
    if close_size == 0 || close_size > position.size {
        return Err(CalderError::InvalidAmount);
    }
    if close_size == position.size {
        return Ok(*position);
    }
    Ok(PositionPortion {
        size: close_size,
        quantity: mul_div(position.quantity, close_size, position.size)?,
        collateral: mul_div(position.collateral, close_size, position.size)?,
        reserve: mul_div(position.reserve, close_size, position.size)?,
    })
}

pub struct RenewalInput {
    pub side: Side,
    pub size: u128,
    pub quantity: u128,
    pub collateral: u128,
    pub entry_price: u128,
    pub reserve: u128,
    /// The closing price at renewal, which becomes the new entry price.
    pub closing_price: u128,
    /// The market's max move for new positions (at most the feed's current limit).
    pub max_move_bps: u128,
    pub max_leverage: u128,
    pub borrow_owed: u128,
    pub calder_fee_bps: u128,
    pub app_fee_bps: u128,
    /// The flow fee multiplier on Calder's fee, SCALE when the flow score is off.
    pub fee_multiplier: u128,
    /// The auto-renewal reward, or 0 for a manual renewal.
    pub keeper_reward: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Renewal {
    pub pnl: u128,
    pub size: u128,
    pub entry_price: u128,
    pub quantity: u128,
    pub collateral: u128,
    pub collateral_top_up: u128,
    pub collateral_released: u128,
    pub reserve: u128,
    pub cap_price: u128,
    pub calder_fee: u128,
    pub app_fee: u128,
    pub borrow_fees: u128,
    pub keeper_reward: u128,
    /// Paid to the owner: the profit less the top-up (or plus the released collateral), borrow
    /// fees, the renewal fee and the reward.
    pub payout: u128,
}

/// Section 7.6: restarts the position at the closing price with the same quantity and the leverage
/// it has just before renewal. New size and new collateral round up. Capacity, reduce-only and the
/// pause are checked by the caller.
pub fn renew(input: &RenewalInput) -> MathResult<Renewal> {
    if input.size > mul(input.max_leverage, input.collateral)? {
        return Err(CalderError::LeverageTooHigh);
    }
    let profit = pnl(input.side, input.quantity, input.entry_price, input.closing_price, input.reserve)?;
    let size = size_of(input.quantity, input.closing_price)?;
    let collateral = mul_div_up(size, input.collateral, input.size)?;
    let collateral_top_up = collateral.saturating_sub(input.collateral);
    let collateral_released = input.collateral.saturating_sub(collateral);
    let calder_fee = trading_fee(size, input.calder_fee_bps, input.fee_multiplier)?;
    let app_fee = trading_fee(size, input.app_fee_bps, SCALE)?;
    let costs = add(add(add(add(collateral_top_up, input.borrow_owed)?, calder_fee)?, app_fee)?, input.keeper_reward)?;
    if profit <= 0 || profit < signed(costs)? {
        return Err(CalderError::NotProfitable);
    }
    let profit = positive_part(profit);
    Ok(Renewal {
        pnl: profit,
        size,
        entry_price: input.closing_price,
        quantity: input.quantity,
        collateral,
        collateral_top_up,
        collateral_released,
        reserve: reserve_of(size, input.max_move_bps)?,
        cap_price: cap_price(input.side, input.closing_price, input.max_move_bps)?,
        calder_fee,
        app_fee,
        borrow_fees: input.borrow_owed,
        keeper_reward: input.keeper_reward,
        payout: add(profit - costs, collateral_released)?,
    })
}

/// The closing price at which a keeper renews: 80% of the way from entry to the cap price, rounded away from entry.
pub fn auto_renew_price(side: Side, entry_price: u128, cap: u128) -> MathResult<u128> {
    let distance = match side {
        Side::Long => sub(cap, entry_price)?,
        Side::Short => sub(entry_price, cap)?,
    };
    let trigger = mul_div_up(distance, AUTO_RENEW_TRIGGER_BPS, BPS)?;
    match side {
        Side::Long => add(entry_price, trigger),
        Side::Short => sub(entry_price, trigger),
    }
}

pub fn auto_renew_due(side: Side, entry_price: u128, cap: u128, closing_price: u128) -> MathResult<bool> {
    let trigger = auto_renew_price(side, entry_price, cap)?;
    Ok(match side {
        Side::Long => closing_price >= trigger,
        Side::Short => closing_price <= trigger,
    })
}

/// One side of a perp market as its sums keep it (section 7.5): Σ quantity at SCALE, Σ quantity ×
/// entry price, Σ collateral and Σ reserve, with the side's borrow fees owed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PerpSideSums {
    pub quantity: u128,
    pub quantity_entry: u128,
    pub collateral: u128,
    pub reserve: u128,
    pub fees_owed: u128,
}

/// Section 12.7: what one side's open positions win at `price`, negative when they lose, from its
/// sums: Σ PnL rounded toward −∞, at most Σ reserve and at least the loss of all the collateral left
/// after borrow fees.
pub fn perp_side_result(side: Side, sums: &PerpSideSums, price: u128) -> MathResult<i128> {
    let total = signed(mul(price, sums.quantity)?)?;
    let entries = signed(sums.quantity_entry)?;
    let movement = match side {
        Side::Long => signed_sub(total, entries)?,
        Side::Short => signed_sub(entries, total)?,
    };
    let left = signed(sums.collateral - sums.fees_owed.min(sums.collateral))?;
    Ok(div_floor(movement, signed(SCALE)?)?.clamp(-left, signed(sums.reserve)?))
}

/// Section 12.7: a perp market's results for its mark: its open positions at the lowest value over
/// `prices`, every position owed its full reserve (withdrawals), and every position losing all its
/// collateral (deposits), with the borrow fees owed counted in all three.
pub fn perp_mark_results(longs: &PerpSideSums, shorts: &PerpSideSums, prices: &[u128]) -> MathResult<MarkResults> {
    let mut lowest: Option<i128> = None;
    for price in prices {
        let owed = signed_add(perp_side_result(Side::Long, longs, *price)?, perp_side_result(Side::Short, shorts, *price)?)?;
        let value = owed.checked_neg().ok_or(CalderError::MathOverflow)?;
        lowest = Some(lowest.map_or(value, |current| current.min(value)));
    }
    let long_fees = longs.fees_owed.min(longs.collateral);
    let short_fees = shorts.fees_owed.min(shorts.collateral);
    Ok(MarkResults {
        value: lowest.ok_or(CalderError::InvalidAmount)?,
        withdraw: signed(add(longs.reserve, shorts.reserve)?)?.checked_neg().ok_or(CalderError::MathOverflow)?,
        deposit: signed(add(longs.collateral - long_fees, shorts.collateral - short_fees)?)?,
        fees: add(long_fees, short_fees)?,
    })
}

/// Section 12.7: a closed market's last price moved by its tier's gap buffer each way, rounded away
/// from it.
pub fn gap_prices(price: u128, gap_buffer_bps: u128) -> MathResult<[u128; 2]> {
    let gap = bps_of_up(price, gap_buffer_bps)?;
    Ok([sub(price, gap)?, add(price, gap)?])
}

/// ceil(√((1 − α) ÷ α) × 1e18) for α = 1%: √99.
pub const BOUND_MULTIPLIER: u128 = 9_949_874_371_066_199_548;

/// Section 8.6: price binaries join their asset class's group; event markets join their tag
/// group, or an asset class's group when about a listed asset's price. Asset-class groups sort
/// before tag groups, and a merged group's key is its smallest key.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, InitSpace)]
pub enum GroupKey {
    AssetClass(AssetClass),
    Tag([u8; 32]),
}

impl GroupKey {
    pub fn is_asset_class(&self) -> bool {
        matches!(self, GroupKey::AssetClass(_))
    }
}

/// The mean, variance and deviation of one unit's payout: one event market, or every binary on
/// one feed with one expiry. Amounts in USDC base units, the variance in base units squared.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct UnitRisk {
    pub mean: u128,
    pub variance: u128,
    pub deviation: u128,
}

/// Section 8.7, `yes` and `no` in one event market: μ = q_yes × ask + q_no × (1 − bid) and
/// var = (q_yes − q_no)² × p × (1 − p), with p the value between bid and ask closest to 50%.
/// The market is its own unit, so its covariance with the unit is the variance.
pub fn event_unit(yes_shares: u128, no_shares: u128, bid: u128, ask: u128) -> MathResult<UnitRisk> {
    let half = PRICE_SCALE / 2;
    let p = if half < bid {
        bid
    } else if half > ask {
        ask
    } else {
        half
    };
    let mean = div_up(add(mul(yes_shares, ask)?, mul(no_shares, sub(PRICE_SCALE, bid)?)?)?, PRICE_SCALE)?;
    let net = yes_shares.abs_diff(no_shares);
    let variance = mul_div_up(mul(net, net)?, mul(p, sub(PRICE_SCALE, p)?)?, PRICE_SCALE * PRICE_SCALE)?;
    Ok(UnitRisk { mean, variance, deviation: sqrt_up(variance) })
}

/// One strike of a binary unit: P(above) from the unit's one price, and the shares of every
/// market at this strike, across every app, by direction and outcome.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct StrikeClaims {
    pub strike: u64,
    pub above_odds: u64,
    pub above_yes: u64,
    pub above_no: u64,
    pub below_yes: u64,
    pub below_no: u64,
}

/// A binary unit's payout distribution over the intervals between its strikes.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct BinaryDistribution {
    pub probability: Vec<u128>,
    pub total: Vec<u128>,
    pub risk: UnitRisk,
}

/// Whether a market at strike index `strike_index` pays `yes` when the settlement price falls in
/// interval `interval` (interval 0 below the lowest strike, interval i between strikes i − 1 and i).
fn pays_yes(direction: Direction, strike_index: usize, interval: usize) -> bool {
    match direction {
        Direction::Above => interval > strike_index,
        Direction::Below => interval <= strike_index,
    }
}

fn mean_of(values: &[u128], probability: &[u128]) -> MathResult<u128> {
    let mut weighted = 0u128;
    for (value, chance) in values.iter().zip(probability) {
        weighted = add(weighted, mul(*value, *chance)?)?;
    }
    div_up(weighted, SCALE)
}

/// Sections 8.6 and 8.7: binaries on one feed with one expiry combine exactly. Their payout is a
/// step function of the settlement price, constant between strikes, so its mean and variance come
/// from the probability of each interval. Strikes are sorted ascending without repeats and their
/// odds come from one price; P(above) cannot rise with the strike, so a later strike's odds are
/// held to the earlier one's.
pub fn binary_distribution(strikes: &[StrikeClaims]) -> MathResult<BinaryDistribution> {
    if strikes.windows(2).any(|pair| pair[0].strike >= pair[1].strike) {
        return Err(CalderError::InvalidAmount);
    }
    let mut above: Vec<u128> = Vec::with_capacity(strikes.len());
    for strike in strikes {
        let previous = above.last().copied().unwrap_or(SCALE);
        above.push(u128::from(strike.above_odds).min(SCALE).min(previous));
    }
    let intervals = strikes.len() + 1;
    let mut probability = Vec::with_capacity(intervals);
    let mut total = Vec::with_capacity(intervals);
    for interval in 0..intervals {
        let upper = if interval == 0 { SCALE } else { above[interval - 1] };
        let lower = if interval == strikes.len() { 0 } else { above[interval] };
        probability.push(upper - lower);
        let mut payout = 0u128;
        for (index, strike) in strikes.iter().enumerate() {
            let above_side = if pays_yes(Direction::Above, index, interval) { strike.above_yes } else { strike.above_no };
            let below_side = if pays_yes(Direction::Below, index, interval) { strike.below_yes } else { strike.below_no };
            payout = add(payout, add(u128::from(above_side), u128::from(below_side))?)?;
        }
        total.push(payout);
    }
    let mean = mean_of(&total, &probability)?;
    let mut variance = 0u128;
    for (value, chance) in total.iter().zip(&probability) {
        let gap = value.abs_diff(mean);
        variance = add(variance, mul_div_up(mul(gap, gap)?, *chance, SCALE)?)?;
    }
    Ok(BinaryDistribution { probability, total, risk: UnitRisk { mean, variance, deviation: sqrt_up(variance) } })
}

/// One binary market's mean payout and the covariance of its payout with its unit's.
pub fn binary_member(
    distribution: &BinaryDistribution,
    strike_index: usize,
    direction: Direction,
    yes_shares: u128,
    no_shares: u128,
) -> MathResult<(u128, i128)> {
    let values: Vec<u128> = (0..distribution.total.len())
        .map(|interval| if pays_yes(direction, strike_index, interval) { yes_shares } else { no_shares })
        .collect();
    let mean = mean_of(&values, &distribution.probability)?;
    let unit_mean = signed(distribution.risk.mean)?;
    let mut covariance = 0i128;
    for ((value, total), chance) in values.iter().zip(&distribution.total).zip(&distribution.probability) {
        let product = signed_mul(signed_sub(signed(*value)?, signed(mean)?)?, signed_sub(signed(*total)?, unit_mean)?)?;
        covariance = signed_add(covariance, mul_div_truncating(product, *chance, SCALE)?)?;
    }
    Ok((mean, covariance))
}

/// Section 8.7: Σ_g sd_g² plus 0.5 × sd_g × sd_h for each ordered pair of asset-class groups,
/// from Σ_g sd_g², the sum of the asset-class groups' deviations and the sum of their squares.
pub fn book_variance(squares: u128, class_sum: u128, class_squares: u128) -> MathResult<u128> {
    add(squares, div_up(sub(mul(class_sum, class_sum)?, class_squares)?, 2)?)
}

/// bound = μ + √99 × sd, rounded up.
pub fn book_bound(mean: u128, deviation: u128) -> MathResult<u128> {
    add(mean, mul_div_up(deviation, BOUND_MULTIPLIER, SCALE)?)
}

/// lock = max(0, min(bound, Σ q) − premiums held).
pub fn book_lock(bound: u128, total_payout: u128, premiums_held: u128) -> u128 {
    bound.min(total_payout).saturating_sub(premiums_held)
}

/// The covariance of a group's common factor with the whole book, per unit of the group's deviation:
/// sd_g plus half of every other asset-class group's deviation for an asset-class group, sd_g for a tag.
pub fn with_book(group_deviation: u128, class_sum: u128, is_asset_class: bool) -> MathResult<u128> {
    if is_asset_class {
        add(group_deviation, sub(class_sum, group_deviation)? / 2)
    } else {
        Ok(group_deviation)
    }
}

/// A market's contribution to the bound: μₘ + √99 × covₘ ÷ sd, with covₘ its covariance with the
/// book through its unit and group. Divisions truncate toward zero.
pub fn contribution(mean: u128, covariance: i128, unit_deviation: u128, with_book: u128, book_deviation: u128) -> MathResult<i128> {
    let mean = signed(mean)?;
    if unit_deviation == 0 || book_deviation == 0 {
        return Ok(mean);
    }
    let per_deviation = covariance / signed(unit_deviation)?;
    let book_covariance_over_deviation = mul_div_truncating(per_deviation, with_book, book_deviation)?;
    signed_add(mean, mul_div_truncating(book_covariance_over_deviation, BOUND_MULTIPLIER, SCALE)?)
}

/// A market's share of the lock: lock × its positive contribution ÷ the sum of positive contributions, rounded up.
pub fn share_of_lock(lock: u128, contribution: i128, positive_total: u128) -> MathResult<u128> {
    if positive_total == 0 {
        return Ok(0);
    }
    mul_div_up(lock, positive_part(contribution), positive_total)
}

/// The chance the book's winners are paid less than in full (section 8.5), by Cantelli's
/// inequality from what the book holds (premiums plus the shared reserve), at SCALE, rounded up:
/// 0 when the holdings cover the total payout, otherwise var ÷ (var + (holdings − μ)²).
pub fn shortfall_chance(variance: u128, mean: u128, total_payout: u128, premiums_held: u128, shared_reserve: u128) -> MathResult<u128> {
    let holdings = add(premiums_held, shared_reserve)?;
    if holdings >= total_payout {
        return Ok(0);
    }
    if holdings <= mean {
        return Ok(SCALE);
    }
    let margin = holdings - mean;
    mul_div_up(variance, SCALE, add(variance, mul(margin, margin)?)?)
}

/// One event market's claims, with its bound bid and ask at PRICE_SCALE.
#[derive(Clone, Copy, Debug)]
pub struct EventClaims {
    pub group: GroupKey,
    pub yes_shares: u128,
    pub no_shares: u128,
    pub bid: u128,
    pub ask: u128,
}

/// One binary market's claims, with P(price above strike at expiry) at SCALE.
#[derive(Clone, Copy, Debug)]
pub struct BinaryClaims {
    pub asset_class: AssetClass,
    pub feed: Pubkey,
    pub expires_at: i64,
    pub strike: u64,
    pub direction: Direction,
    pub yes_shares: u128,
    pub no_shares: u128,
    pub above_odds: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarketRef {
    Event(usize),
    Binary(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarketRisk {
    pub market: MarketRef,
    pub mean: u128,
    pub contribution: i128,
    pub share: u128,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BookRisk {
    pub mean: u128,
    pub variance: u128,
    pub deviation: u128,
    pub bound: u128,
    pub total_payout: u128,
    pub premiums_held: u128,
    pub lock: u128,
    pub fully_locked: bool,
    pub markets: Vec<MarketRisk>,
}

struct Unit {
    group: GroupKey,
    deviation: u128,
    members: Vec<(MarketRef, u128, i128)>,
}

fn binary_units(binaries: &[BinaryClaims]) -> MathResult<Vec<Unit>> {
    let mut sets: Vec<((Pubkey, i64), Vec<usize>)> = Vec::new();
    for (index, market) in binaries.iter().enumerate() {
        let key = (market.feed, market.expires_at);
        match sets.iter_mut().find(|(existing, _)| *existing == key) {
            Some((_, members)) => {
                if binaries[members[0]].asset_class != market.asset_class {
                    return Err(CalderError::InvalidAccount);
                }
                members.push(index);
            }
            None => sets.push((key, vec![index])),
        }
    }
    let mut units = Vec::with_capacity(sets.len());
    for (_, members) in sets {
        let mut strikes: Vec<StrikeClaims> = Vec::new();
        for &index in &members {
            let market = &binaries[index];
            let odds = u64::try_from(market.above_odds).map_err(|_| CalderError::MathOverflow)?;
            let position = match strikes.iter().position(|strike| strike.strike == market.strike) {
                Some(position) => {
                    if strikes[position].above_odds != odds {
                        return Err(CalderError::InvalidAmount);
                    }
                    position
                }
                None => {
                    strikes.push(StrikeClaims { strike: market.strike, above_odds: odds, ..StrikeClaims::default() });
                    strikes.len() - 1
                }
            };
            let entry = &mut strikes[position];
            let yes = u64::try_from(market.yes_shares).map_err(|_| CalderError::MathOverflow)?;
            let no = u64::try_from(market.no_shares).map_err(|_| CalderError::MathOverflow)?;
            let (yes_slot, no_slot) = match market.direction {
                Direction::Above => (&mut entry.above_yes, &mut entry.above_no),
                Direction::Below => (&mut entry.below_yes, &mut entry.below_no),
            };
            *yes_slot = yes_slot.checked_add(yes).ok_or(CalderError::MathOverflow)?;
            *no_slot = no_slot.checked_add(no).ok_or(CalderError::MathOverflow)?;
        }
        strikes.sort_by_key(|strike| strike.strike);
        let distribution = binary_distribution(&strikes)?;
        let mut unit_members = Vec::with_capacity(members.len());
        for &index in &members {
            let market = &binaries[index];
            let strike_index = strikes.iter().position(|strike| strike.strike == market.strike).ok_or(CalderError::InvalidAmount)?;
            let (mean, covariance) = binary_member(&distribution, strike_index, market.direction, market.yes_shares, market.no_shares)?;
            unit_members.push((MarketRef::Binary(index), mean, covariance));
        }
        units.push(Unit {
            group: GroupKey::AssetClass(binaries[members[0]].asset_class),
            deviation: distribution.risk.deviation,
            members: unit_members,
        });
    }
    Ok(units)
}

/// Sections 8.6 and 8.7 for a whole book: units within a group are perfectly correlated (their
/// deviations add), asset-class groups carry a 0.5 × sd_g × sd_h term for each ordered pair, and
/// tag groups are independent. Each market's share of the lock is proportional to its positive
/// contribution. The program keeps the same sums per group and per book in its accounts; this
/// composes them from a list of markets, exactly as packages/core does.
pub fn book_risk(events: &[EventClaims], binaries: &[BinaryClaims], premiums_held: u128) -> MathResult<BookRisk> {
    let mut units = Vec::with_capacity(events.len());
    for (index, market) in events.iter().enumerate() {
        let unit = event_unit(market.yes_shares, market.no_shares, market.bid, market.ask)?;
        units.push(Unit {
            group: market.group,
            deviation: unit.deviation,
            members: vec![(MarketRef::Event(index), unit.mean, signed(unit.variance)?)],
        });
    }
    units.extend(binary_units(binaries)?);

    let mut groups: BTreeMap<GroupKey, u128> = BTreeMap::new();
    for unit in &units {
        let deviation = groups.entry(unit.group).or_insert(0);
        *deviation = add(*deviation, unit.deviation)?;
    }
    let mut squares = 0u128;
    let mut class_sum = 0u128;
    let mut class_squares = 0u128;
    for (key, deviation) in &groups {
        let square = mul(*deviation, *deviation)?;
        squares = add(squares, square)?;
        if key.is_asset_class() {
            class_sum = add(class_sum, *deviation)?;
            class_squares = add(class_squares, square)?;
        }
    }
    let variance = book_variance(squares, class_sum, class_squares)?;
    let deviation = sqrt_up(variance);
    let mut mean = 0u128;
    for unit in &units {
        for (_, member_mean, _) in &unit.members {
            mean = add(mean, *member_mean)?;
        }
    }
    let bound = book_bound(mean, deviation)?;
    let mut total_payout = 0u128;
    for market in events {
        total_payout = add(total_payout, add(market.yes_shares, market.no_shares)?)?;
    }
    for market in binaries {
        total_payout = add(total_payout, add(market.yes_shares, market.no_shares)?)?;
    }
    let lock = book_lock(bound, total_payout, premiums_held);

    let mut markets = Vec::new();
    let mut positive_total = 0u128;
    for unit in &units {
        let group_deviation = groups.get(&unit.group).copied().unwrap_or(0);
        let factor = with_book(group_deviation, class_sum, unit.group.is_asset_class())?;
        for (market, member_mean, covariance) in &unit.members {
            let value = contribution(*member_mean, *covariance, unit.deviation, factor, deviation)?;
            positive_total = add(positive_total, positive_part(value))?;
            markets.push(MarketRisk { market: *market, mean: *member_mean, contribution: value, share: 0 });
        }
    }
    for market in &mut markets {
        market.share = share_of_lock(lock, market.contribution, positive_total)?;
    }
    Ok(BookRisk {
        mean,
        variance,
        deviation,
        bound,
        total_payout,
        premiums_held,
        lock,
        fully_locked: lock == total_payout.saturating_sub(premiums_held),
        markets,
    })
}

/// Section 9.3: a market with more than one tag joins those tags into one group, whose key is its
/// smallest tag. Returns each market's group key, in order.
pub fn merge_tag_groups<K: Ord + Clone>(markets: &[Vec<K>]) -> MathResult<Vec<K>> {
    fn find<K: Ord + Clone>(parent: &mut BTreeMap<K, K>, tag: &K) -> K {
        let mut root = tag.clone();
        while let Some(next) = parent.get(&root) {
            if *next == root {
                break;
            }
            root = next.clone();
        }
        parent.insert(tag.clone(), root.clone());
        root
    }
    let mut parent: BTreeMap<K, K> = BTreeMap::new();
    for tags in markets {
        for tag in tags {
            parent.entry(tag.clone()).or_insert_with(|| tag.clone());
        }
        let (first, rest) = tags.split_first().ok_or(CalderError::InvalidAmount)?;
        for tag in rest {
            let a = find(&mut parent, first);
            let b = find(&mut parent, tag);
            if a != b {
                let (low, high) = if a < b { (a, b) } else { (b, a) };
                parent.insert(high, low);
            }
        }
    }
    let mut roots = Vec::with_capacity(markets.len());
    for tags in markets {
        roots.push(find(&mut parent, &tags[0]));
    }
    Ok(roots)
}
