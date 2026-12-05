use anchor_lang::prelude::*;

use super::market::EventResult;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct DisputeDecision {
    pub upheld: bool,
    pub result: EventResult,
    pub decided_at: i64,
}

#[account]
#[derive(InitSpace)]
pub struct Dispute {
    pub market: Pubkey,
    pub disputer: Pubkey,
    pub resolver: Pubkey,
    pub posted: EventResult,
    pub bond: u64,
    pub opened_at: i64,
    pub decision: Option<DisputeDecision>,
    pub bump: u8,
}

impl Dispute {
    pub const SEED: &'static [u8] = b"dispute";
}
