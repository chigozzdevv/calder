//! Relayer limits (section 9.4): the forward rule, the relayer band and reference step, thin
//! sides, the first price, the bound bid and ask, markouts held to the band (section 11.6) and the
//! relayer bond trigger (section 9.7).
//! Prices are USDC per share at PRICE_SCALE, depths USDC base units, times Unix seconds.

use anchor_lang::prelude::*;

use super::{add, div_up, mul, mul_div, signed, unsigned, MathResult, PRICE_SCALE};
use crate::constants::{
    BOND_TRIGGER_TOLERANCE, FIRST_PRICE_TOLERANCE, FIRST_PRICE_WINDOW_SECONDS, MARKOUT_TOLERANCE_SECONDS,
    MARKOUT_WINDOW_SECONDS, RELAY_BAND_BASE, RELAY_MAX_AGE_SECONDS, RELAY_MAX_AHEAD_SECONDS, RELAY_STEP_PER_MINUTE,
    RELAY_TIME_TERM_CAP_SECONDS, SET_DEPTH,
};
use crate::errors::CalderError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct BidAsk {
    pub bid: u64,
    pub ask: u64,
}

/// A relayer's signed update for one event market, with the key that signed it.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct RelayerUpdate {
    pub bid: u64,
    pub ask: u64,
    pub bid_depth: u64,
    pub ask_depth: u64,
    pub read_at: i64,
    pub key: Pubkey,
}

impl RelayerUpdate {
    pub fn prices(&self) -> BidAsk {
        BidAsk { bid: self.bid, ask: self.ask }
    }
}

/// One event market's relayer state.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct RelayState {
    pub reference: Option<BidAsk>,
    /// readAt of the newest valid update seen on the market, other than markouts.
    pub read_at: Option<i64>,
    /// The newest update's bid and ask combined with the reference, for the tail-risk bound.
    pub bound: Option<BidAsk>,
    /// Until the first price is set: the newest update at the set depth and its key.
    pub candidate: Option<RelayerUpdate>,
}

/// The range checks every update must pass: each price between 0 and 1 USDC, the bid at or below the ask.
pub fn is_valid_update(update: &RelayerUpdate) -> bool {
    u128::from(update.ask) <= PRICE_SCALE && update.bid <= update.ask
}

/// Either side below the set depth makes an update thin.
pub fn is_thin(update: &RelayerUpdate) -> bool {
    u128::from(update.bid_depth) < SET_DEPTH || u128::from(update.ask_depth) < SET_DEPTH
}

/// readAt at most 5 seconds before the clock and at most 1 second after it.
pub fn is_fresh(read_at: i64, now: i64) -> bool {
    read_at >= now.saturating_sub(RELAY_MAX_AGE_SECONDS) && read_at <= now.saturating_add(RELAY_MAX_AHEAD_SECONDS)
}

/// min(seconds from the stored readAt to the update's, 2 minutes), and 0 for an earlier update.
pub fn time_term_seconds(stored_read_at: i64, read_at: i64) -> i64 {
    read_at.saturating_sub(stored_read_at).clamp(0, RELAY_TIME_TERM_CAP_SECONDS)
}

/// 3¢ + 5¢ per minute × time term, rounded down: at most 13¢.
pub fn relayer_band(time_term: i64) -> MathResult<u128> {
    add(RELAY_BAND_BASE, reference_step(time_term)?)
}

/// 5¢ per minute × time term, rounded down: at most 10¢.
pub fn reference_step(time_term: i64) -> MathResult<u128> {
    mul_div(RELAY_STEP_PER_MINUTE, u128::from(time_term.max(0).unsigned_abs()), 60)
}

pub fn within_band(prices: BidAsk, center: BidAsk, band: u128) -> bool {
    u128::from(prices.bid.abs_diff(center.bid)) <= band && u128::from(prices.ask.abs_diff(center.ask)) <= band
}

fn toward(from: u64, to: u64, step: u128) -> MathResult<u64> {
    let distance = u128::from(from.abs_diff(to)).min(step);
    let distance = u64::try_from(distance).map_err(|_| CalderError::MathOverflow)?;
    Ok(if to >= from { from + distance } else { from - distance })
}

/// Each side at the set depth moves toward the update's by at most the step; a thinner side stays.
pub fn move_reference(reference: BidAsk, update: &RelayerUpdate, step: u128) -> MathResult<BidAsk> {
    Ok(BidAsk {
        bid: if u128::from(update.bid_depth) >= SET_DEPTH { toward(reference.bid, update.bid, step)? } else { reference.bid },
        ask: if u128::from(update.ask_depth) >= SET_DEPTH { toward(reference.ask, update.ask, step)? } else { reference.ask },
    })
}

/// Section 12.7: missing depth counted at the worst price, 1 USDC on the ask and 0 on the bid, weighted by depth.
pub fn depth_adjusted(update: &RelayerUpdate) -> MathResult<BidAsk> {
    let bid_depth = u128::from(update.bid_depth).min(SET_DEPTH);
    let ask_depth = u128::from(update.ask_depth).min(SET_DEPTH);
    let bid = mul_div(u128::from(update.bid), bid_depth, SET_DEPTH)?;
    let ask = div_up(add(mul(u128::from(update.ask), ask_depth)?, mul(PRICE_SCALE, SET_DEPTH - ask_depth)?)?, SET_DEPTH)?;
    Ok(BidAsk {
        bid: u64::try_from(bid).map_err(|_| CalderError::MathOverflow)?,
        ask: u64::try_from(ask).map_err(|_| CalderError::MathOverflow)?,
    })
}

/// Section 9.4: bound ask = max(reference ask, newest ask), bound bid = min(reference bid, newest
/// bid), the newest depth-adjusted.
pub fn bound_bid_ask(reference: BidAsk, update: &RelayerUpdate) -> MathResult<BidAsk> {
    let adjusted = depth_adjusted(update)?;
    Ok(BidAsk { bid: reference.bid.min(adjusted.bid), ask: reference.ask.max(adjusted.ask) })
}

fn time_refusal(state: &RelayState, update: &RelayerUpdate, now: i64) -> MathResult<()> {
    if !is_valid_update(update) || !is_fresh(update.read_at, now) {
        return Err(CalderError::SourceStale);
    }
    if let Some(stored) = state.read_at {
        if update.read_at < stored {
            return Err(CalderError::SourceStale);
        }
    }
    Ok(())
}

fn advance(reference: BidAsk, stored_read_at: i64, update: &RelayerUpdate) -> MathResult<RelayState> {
    let moved = move_reference(reference, update, reference_step(time_term_seconds(stored_read_at, update.read_at))?)?;
    Ok(RelayState {
        reference: Some(moved),
        read_at: Some(update.read_at),
        bound: Some(bound_bid_ask(moved, update)?),
        candidate: None,
    })
}

fn reference_set(state: &RelayState) -> Option<(BidAsk, i64)> {
    match (state.reference, state.read_at) {
        (Some(reference), Some(read_at)) => Some((reference, read_at)),
        _ => None,
    }
}

/// A bind or sale: the update must be valid, at most 5 seconds old and at most 1 second ahead, at
/// least as new as the stored readAt, at the set depth, and within the relayer band of the
/// reference as it stood before it. On success it moves the reference; a refusal changes nothing.
pub fn apply_trade_update(state: &RelayState, update: &RelayerUpdate, now: i64) -> MathResult<RelayState> {
    time_refusal(state, update, now)?;
    let (reference, stored_read_at) = reference_set(state).ok_or(CalderError::SourceStale)?;
    if is_thin(update) {
        return Err(CalderError::DepthTooThin);
    }
    let band = relayer_band(time_term_seconds(stored_read_at, update.read_at))?;
    if !within_band(update.prices(), reference, band) {
        return Err(CalderError::SourceStale);
    }
    advance(reference, stored_read_at, update)
}

fn agrees(candidate: &RelayerUpdate, update: &RelayerUpdate) -> bool {
    candidate.key != update.key
        && u128::from(candidate.bid.abs_diff(update.bid)) <= FIRST_PRICE_TOLERANCE
        && u128::from(candidate.ask.abs_diff(update.ask)) <= FIRST_PRICE_TOLERANCE
        && update.read_at.saturating_sub(candidate.read_at) <= FIRST_PRICE_WINDOW_SECONDS
}

fn first_price(state: &RelayState, update: &RelayerUpdate) -> MathResult<RelayState> {
    if is_thin(update) {
        return Ok(RelayState { read_at: Some(update.read_at), bound: Some(depth_adjusted(update)?), ..*state });
    }
    if let Some(candidate) = &state.candidate {
        if agrees(candidate, update) {
            let reference = update.prices();
            return Ok(RelayState {
                reference: Some(reference),
                read_at: Some(update.read_at),
                bound: Some(bound_bid_ask(reference, update)?),
                candidate: None,
            });
        }
    }
    Ok(RelayState {
        reference: None,
        read_at: Some(update.read_at),
        bound: Some(depth_adjusted(update)?),
        candidate: Some(*update),
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkResult {
    pub state: RelayState,
    /// Stale for the share price: no first price yet, or the newest update thin or outside the band.
    pub stale: bool,
}

/// A mark (sections 9.4 and 12.7) applies its updates in readAt order. A valid, fresh update that is
/// thin or outside the band still moves the reference on each side at the set depth, sets the
/// stored readAt and the bound bid and ask, and makes the mark stale. Before the first price, two
/// agreeing updates at the set depth from different keys set the reference.
pub fn apply_mark_updates(state: &RelayState, updates: &[RelayerUpdate], now: i64) -> MathResult<MarkResult> {
    if updates.is_empty() {
        return Err(CalderError::SourceStale);
    }
    let mut ordered = updates.to_vec();
    ordered.sort_by_key(|update| update.read_at);
    let mut current = *state;
    let mut stale = true;
    for update in &ordered {
        time_refusal(&current, update, now)?;
        match reference_set(&current) {
            Some((reference, stored_read_at)) => {
                let band = relayer_band(time_term_seconds(stored_read_at, update.read_at))?;
                stale = is_thin(update) || !within_band(update.prices(), reference, band);
                current = advance(reference, stored_read_at, update)?;
            }
            None => {
                current = first_price(&current, update)?;
                stale = current.reference.is_none();
            }
        }
    }
    Ok(MarkResult { state: current, stale })
}

/// Section 11.6: a markout's price time is at or after the fill's price time plus the horizon, and at most 1 second later.
pub fn markout_time_valid(fill_time: i64, horizon: i64, update_time: i64) -> bool {
    let target = fill_time.saturating_add(horizon);
    update_time >= target && update_time <= target.saturating_add(MARKOUT_TOLERANCE_SECONDS)
}

/// Markouts can be posted or replaced until 10 minutes after the fill's price time plus the horizon.
pub fn markout_open(now: i64, fill_time: i64, horizon: i64) -> bool {
    now <= fill_time.saturating_add(horizon).saturating_add(MARKOUT_WINDOW_SECONDS)
}

/// A markout replaces the recorded one only if its update is strictly closer to the fill's price time plus the horizon.
pub fn markout_replaces(fill_time: i64, horizon: i64, recorded_time: i64, candidate_time: i64) -> bool {
    let target = fill_time.saturating_add(horizon);
    candidate_time.abs_diff(target) < recorded_time.abs_diff(target)
}

fn held(value: u64, center: u64, band: u128) -> MathResult<u64> {
    let center = signed(u128::from(center))?;
    let band = signed(band)?;
    let low = (center - band).max(0);
    let high = (center + band).min(signed(PRICE_SCALE)?);
    let value = signed(u128::from(value))?;
    let clamped = if value < low { low } else if value > high { high } else { value };
    u64::try_from(unsigned(clamped)?).map_err(|_| CalderError::MathOverflow)
}

/// Section 11.6: an event markout takes each side at its signed price, a side with no orders at its
/// value at the fill, then holds each to the band around the fill's own update. It never moves the
/// reference or the stored readAt.
pub fn markout_bid_ask(fill: BidAsk, fill_read_at: i64, update: &RelayerUpdate) -> MathResult<BidAsk> {
    let band = relayer_band(time_term_seconds(fill_read_at, update.read_at))?;
    let bid = if update.bid_depth == 0 { fill.bid } else { update.bid };
    let ask = if update.ask_depth == 0 { fill.ask } else { update.ask };
    Ok(BidAsk { bid: held(bid, fill.bid, band)?, ask: held(ask, fill.ask, band)? })
}

/// The highest and lowest prices the venue traded at within 5 minutes either side of an update's
/// readAt, at PRICE_SCALE.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct VenueTrades {
    pub highest: u64,
    pub lowest: u64,
}

/// Sections 9.7 and 16: a relayer's bond is cut only if its signed bid is more than 2¢ above the
/// highest price the venue traded at, or its signed ask more than 2¢ below the lowest, within 5
/// minutes either side of the update's readAt. With no venue trades in that window there is no cut.
pub fn relayer_bond_trigger(update: BidAsk, trades: Option<VenueTrades>) -> bool {
    let Some(trades) = trades else {
        return false;
    };
    u128::from(update.bid) > u128::from(trades.highest) + BOND_TRIGGER_TOLERANCE
        || u128::from(update.ask) + BOND_TRIGGER_TOLERANCE < u128::from(trades.lowest)
}
