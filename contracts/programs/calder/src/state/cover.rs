use anchor_lang::prelude::*;

use crate::math::{Outcome, Side};

pub const COVER_SEED: &[u8] = b"cover";

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub app: Pubkey,
    pub market: Pubkey,
    pub feed: Pubkey,
    pub nonce: u64,
    pub side: Side,
    pub size: u64,
    pub quantity: u128,
    pub entry_price: u64,
    pub collateral: u64,
    pub reserve: u64,
    pub cap_price: u64,
    pub max_move_bps: u64,
    // The fee baseline is the borrow index at bind or the last charge.
    pub stored_index: u128,
    pub auto_renew: bool,
    pub app_can_close: bool,
    pub next_nonce: u64,
    pub opened_at: i64,
    pub open_fees_paid: u64,
    pub borrow_fees_paid: u64,
    // Keep the original capacity terms so a close releases exactly what the bind used.
    pub ratio: u128,
    pub starting_capacity: bool,
    pub escrow_bump: u8,
    pub bump: u8,
}

impl Position {
    pub const ESCROW_SEED: &'static [u8] = b"escrow";
}

#[account]
#[derive(InitSpace)]
pub struct Claim {
    pub owner: Pubkey,
    pub app: Pubkey,
    pub market: Pubkey,
    pub nonce: u64,
    pub outcome: Outcome,
    pub shares: u64,
    pub cost: u64,
    pub opened_at: i64,
    pub bump: u8,
}
