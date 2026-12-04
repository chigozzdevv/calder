use anchor_lang::prelude::*;

/// The council's decision on a dispute (section 9.7).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct DisputeDecision {
    /// The posted result was wrong: the resolver's bond is cut to the disputer.
    pub upheld: bool,
    /// The venue's published result the market settles on, at PRICE_SCALE.
    pub yes_fraction: u64,
    pub decided_at: i64,
}

/// A dispute of an event market's posted result (section 9.7). Seeds: ["dispute", market]: one per
/// market. The 500 USDC dispute bond sits in the bond token account.
#[account]
#[derive(InitSpace)]
pub struct Dispute {
    pub market: Pubkey,
    pub disputer: Pubkey,
    /// The resolver whose result is disputed, and that result.
    pub resolver: Pubkey,
    pub posted_yes_fraction: u64,
    pub bond: u64,
    pub opened_at: i64,
    pub decision: Option<DisputeDecision>,
    pub bump: u8,
}

impl Dispute {
    pub const SEED: &'static [u8] = b"dispute";
}
