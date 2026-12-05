use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Protocol {
    pub admin: Pubkey,
    pub guardian: Pubkey,
    pub council: Pubkey,
    pub listing_signer: Pubkey,
    pub volatility_publisher: Pubkey,
    pub paused: bool,
    pub cancelled_guardian: Option<Pubkey>,
    pub changes: u64,
    pub apps: u64,
    pub bump: u8,
}

impl Protocol {
    pub const SEED: &'static [u8] = b"protocol";
}
