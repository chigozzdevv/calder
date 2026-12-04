//! The net worst case per feed (section 11.5).

use anchor_lang::prelude::*;

use super::{add, mul_div, mul_div_up, positive_part, signed, signed_add, signed_sub, MathResult, Side, SCALE};
use crate::errors::CalderError;

/// A feed's netting state. Quantities are at SCALE, entry prices Pyth mantissas, reserves USDC
/// base units. An entry price is 0 while its side is empty.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct FeedNetting {
    pub long_quantity: u128,
    pub short_quantity: u128,
    pub lowest_long_entry: u128,
    pub highest_short_entry: u128,
    pub long_reserves: u128,
    pub short_reserves: u128,
}

/// A bind or a renewal's new terms: the sums grow, a only moves down and b only up.
pub fn add_to_feed(state: &FeedNetting, side: Side, quantity: u128, reserve: u128, entry_price: u128) -> MathResult<FeedNetting> {
    let mut next = *state;
    match side {
        Side::Long => {
            next.long_quantity = add(state.long_quantity, quantity)?;
            next.long_reserves = add(state.long_reserves, reserve)?;
            next.lowest_long_entry = if state.long_quantity == 0 { entry_price } else { state.lowest_long_entry.min(entry_price) };
        }
        Side::Short => {
            next.short_quantity = add(state.short_quantity, quantity)?;
            next.short_reserves = add(state.short_reserves, reserve)?;
            next.highest_short_entry = if state.short_quantity == 0 { entry_price } else { state.highest_short_entry.max(entry_price) };
        }
    }
    Ok(next)
}

/// A close, partial close, cap close, liquidation or a renewal's old terms; an entry resets when its side empties.
pub fn remove_from_feed(state: &FeedNetting, side: Side, quantity: u128, reserve: u128) -> MathResult<FeedNetting> {
    let mut next = *state;
    match side {
        Side::Long => {
            if quantity > state.long_quantity || reserve > state.long_reserves {
                return Err(CalderError::InvalidAmount);
            }
            next.long_quantity = state.long_quantity - quantity;
            next.long_reserves = state.long_reserves - reserve;
            if next.long_quantity == 0 {
                next.lowest_long_entry = 0;
            }
        }
        Side::Short => {
            if quantity > state.short_quantity || reserve > state.short_reserves {
                return Err(CalderError::InvalidAmount);
            }
            next.short_quantity = state.short_quantity - quantity;
            next.short_reserves = state.short_reserves - reserve;
            if next.short_quantity == 0 {
                next.highest_short_entry = 0;
            }
        }
    }
    Ok(next)
}

/// min(R_L, Q_L × (P − a)⁺), rounded up.
pub fn longs_owed_at(state: &FeedNetting, price: i128) -> MathResult<u128> {
    if state.long_quantity == 0 {
        return Ok(0);
    }
    let gain = positive_part(signed_sub(price, signed(state.lowest_long_entry)?)?);
    Ok(state.long_reserves.min(mul_div_up(state.long_quantity, gain, SCALE)?))
}

/// min(R_S, Q_S × (b − P)⁺), rounded up.
pub fn shorts_owed_at(state: &FeedNetting, price: i128) -> MathResult<u128> {
    if state.short_quantity == 0 {
        return Ok(0);
    }
    let gain = positive_part(signed_sub(signed(state.highest_short_entry)?, price)?);
    Ok(state.short_reserves.min(mul_div_up(state.short_quantity, gain, SCALE)?))
}

/// Section 11.5: the largest of longs owed plus shorts owed at P = a, a + R_L ÷ Q_L, b − R_S ÷ Q_S
/// and b. At the two inner prices the capped side is counted at its full reserves and the other
/// side at the breakpoint rounded in its favor, so the result never understates the exact maximum.
pub fn net_worst_case(state: &FeedNetting) -> MathResult<u128> {
    if state.short_quantity == 0 {
        return Ok(if state.long_quantity == 0 { 0 } else { state.long_reserves });
    }
    if state.long_quantity == 0 {
        return Ok(state.short_reserves);
    }
    let a = signed(state.lowest_long_entry)?;
    let b = signed(state.highest_short_entry)?;
    let at_long_cap = signed_add(a, signed(mul_div(state.long_reserves, SCALE, state.long_quantity)?)?)?;
    let at_short_cap = signed_sub(b, signed(mul_div(state.short_reserves, SCALE, state.short_quantity)?)?)?;
    let candidates = [
        add(longs_owed_at(state, a)?, shorts_owed_at(state, a)?)?,
        add(state.long_reserves, shorts_owed_at(state, at_long_cap)?)?,
        add(longs_owed_at(state, at_short_cap)?, state.short_reserves)?,
        add(longs_owed_at(state, b)?, shorts_owed_at(state, b)?)?,
    ];
    Ok(candidates.into_iter().max().unwrap_or(0))
}

/// Σ over feeds of the net worst case + max(shared reserve, lock): positions and claims are never netted.
pub fn vault_reserves(net_worst_cases: &[u128], shared_reserve: u128, lock: u128) -> MathResult<u128> {
    let mut total = shared_reserve.max(lock);
    for value in net_worst_cases {
        total = add(total, *value)?;
    }
    Ok(total)
}
