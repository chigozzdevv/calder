use anchor_lang::prelude::*;

/// The protocol's roles and switches (section 17.1). Seeds: ["protocol"]. Every role changes only
/// through the timelock.
#[account]
#[derive(InitSpace)]
pub struct Protocol {
    /// The admin multisig: queues program upgrades, role changes and registry changes.
    pub admin: Pubkey,
    /// Cancels queued changes, holds the emergency pause and suspends relayer keys.
    pub guardian: Pubkey,
    /// The resolution council multisig (section 9.7).
    pub council: Pubkey,
    /// The listing service's key, which signs event listings and tags (section 9.1).
    pub listing_signer: Pubkey,
    /// The permissioned volatility publisher at launch (section 8.3).
    pub volatility_publisher: Pubkey,
    /// The emergency pause: binds and renewals are refused with Paused.
    pub paused: bool,
    /// The guardian seat a cancelled change proposed; it can be queued once more with the re-queue
    /// delay, and the guardian can't cancel that second queue.
    pub cancelled_guardian: Option<Pubkey>,
    /// Ids handed out to timelocked changes and to apps.
    pub changes: u64,
    pub apps: u64,
    pub bump: u8,
}

impl Protocol {
    pub const SEED: &'static [u8] = b"protocol";
}
