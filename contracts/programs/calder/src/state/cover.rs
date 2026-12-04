use anchor_lang::prelude::*;

use crate::math::{Outcome, Side};

/// Seeds for every cover: ["cover", app, owner, nonce]. The nonce is the authorization's, so a
/// second use of one authorization fails. A cover is closed, and its rent returned to the owner,
/// when nothing is left in it.
pub const COVER_SEED: &[u8] = b"cover";

/// A perp cover (section 7). Its collateral sits in its escrow token account
/// ["escrow", position], owned by the position itself.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub app: Pubkey,
    pub market: Pubkey,
    pub feed: Pubkey,
    pub nonce: u64,
    pub side: Side,
    /// Size in USDC at entry, fixed until renewal.
    pub size: u64,
    /// size ÷ entry price, at SCALE.
    pub quantity: u128,
    pub entry_price: u64,
    pub collateral: u64,
    pub reserve: u64,
    pub cap_price: u64,
    pub max_move_bps: u64,
    /// The borrow index at bind and at each charge since (section 7.5).
    pub stored_index: u128,
    pub auto_renew: bool,
    pub app_can_close: bool,
    /// The nonce the next position-bound authorization or signed app close must carry.
    pub next_nonce: u64,
    pub opened_at: i64,
    /// Opening fees paid at bind and at renewals, and borrow fees paid, for display.
    pub open_fees_paid: u64,
    pub borrow_fees_paid: u64,
    /// The market's effective ratio when the position bound or last renewed (section 11.1), at
    /// SCALE, and whether its app was then on starting capacity (section 11.2). The backing its
    /// reserve uses follows from them, so closes release exactly what the bind or renewal added.
    pub ratio: u128,
    pub starting_capacity: bool,
    pub escrow_bump: u8,
    pub bump: u8,
}

impl Position {
    pub const ESCROW_SEED: &'static [u8] = b"escrow";
}

/// A binary or event cover: shares that pay 1 USDC each if the outcome happens. Its premium joins
/// its market's held premiums in the vault's token account (section 8.5).
#[account]
#[derive(InitSpace)]
pub struct Claim {
    pub owner: Pubkey,
    pub app: Pubkey,
    pub market: Pubkey,
    pub nonce: u64,
    pub outcome: Outcome,
    pub shares: u64,
    /// What was paid for the shares still held.
    pub cost: u64,
    pub opened_at: i64,
    pub bump: u8,
}
