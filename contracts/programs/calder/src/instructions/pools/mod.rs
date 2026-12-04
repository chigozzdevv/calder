pub mod complete;
pub mod deposit;
pub mod withdraw;

use anchor_lang::prelude::*;

use crate::errors::CalderError;
use crate::math::{mul_div, to_u64};

/// Pool tokens (vault shares or an app's backing tokens) a deposit buys at the deposit share price
/// (section 12.7), rounded down. A pool with no tokens sells them 1 for 1.
pub fn tokens_for_deposit(amount: u64, supply: u64, value: u128) -> Result<u64> {
    if supply == 0 {
        return Ok(amount);
    }
    require!(value > 0, CalderError::InvalidAmount);
    let tokens = to_u64(mul_div(u128::from(amount), u128::from(supply), value)?)?;
    require!(tokens > 0, CalderError::InvalidAmount);
    Ok(tokens)
}

/// USDC a withdrawal of `tokens` is paid at the withdrawal share price when it is paid (section
/// 14.1), rounded down.
pub fn payout_for(tokens: u64, supply: u64, value: u128) -> Result<u64> {
    require!(supply > 0, CalderError::InvalidAmount);
    Ok(to_u64(mul_div(u128::from(tokens), value, u128::from(supply))?)?)
}
