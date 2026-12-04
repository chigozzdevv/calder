use anchor_lang::prelude::*;

use super::market::EventResult;

/// The council's decision on a dispute (section 9.7).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct DisputeDecision {
    /// The posted result wasn't the venue's: the resolver's bond was cut to the disputer.
    pub upheld: bool,
    /// The venue's published result, which the market settled on.
    pub result: EventResult,
    pub decided_at: i64,
}

/// A dispute of an event market's posted result (section 9.7). Seeds: ["dispute", market]: one per
/// market. The 500 USDC dispute bond sits in the bond token account. The record stays after the
/// council's decision, so anyone can check it against the venue.
#[account]
#[derive(InitSpace)]
pub struct Dispute {
    pub market: Pubkey,
    pub disputer: Pubkey,
    /// The resolver whose result is disputed, and that result.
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
