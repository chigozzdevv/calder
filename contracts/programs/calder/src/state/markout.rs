use anchor_lang::prelude::*;

use crate::math::relay::BidAsk;
use crate::math::{Outcome, TradeSide};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum FillTerms {
    Perp { price: u64, quantity: u128, size: u64 },
    Binary { outcome: Outcome, fair_value: u64, volatility: u64, shares: u64, base: u64 },
    Event { outcome: Outcome, update: BidAsk, shares: u64, base: u64 },
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Markout {
    pub update_time: i64,
    pub value: i128,
}

#[account]
#[derive(InitSpace)]
pub struct Fill {
    pub market: Pubkey,
    pub app: Pubkey,
    pub index: u64,
    pub payer: Pubkey,
    pub side: TradeSide,
    pub price_time: i64,
    pub fee_bps: u64,
    pub terms: FillTerms,
    // Markouts at 1, 10 and 60 seconds.
    pub markouts: [Option<Markout>; 3],
    pub bump: u8,
}

impl Fill {
    pub const SEED: &'static [u8] = b"fill";
}
