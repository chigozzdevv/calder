use anchor_lang::prelude::*;

// Keep removed relayer records so a suspended key cannot be approved again.
#[account]
#[derive(InitSpace)]
pub struct Relayer {
    pub key: Pubkey,
    pub approved: bool,
    pub suspended: bool,
    pub suspended_at: Option<i64>,
    pub bump: u8,
}

impl Relayer {
    pub const SEED: &'static [u8] = b"relayer";

    pub fn valid(&self) -> bool {
        self.approved && !self.suspended
    }
}

#[account]
#[derive(InitSpace)]
pub struct Resolver {
    pub key: Pubkey,
    pub approved: bool,
    pub bump: u8,
}

impl Resolver {
    pub const SEED: &'static [u8] = b"resolver";
}
