use anchor_lang::prelude::*;

/// A relayer key in the registry (sections 9.4 and 17.1). Seeds: ["relayer", key]. The record
/// stays after removal: a key the guardian suspended can never be approved again.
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

    /// Its updates can be used: approved and never suspended. Its bond is checked on its own account.
    pub fn valid(&self) -> bool {
        self.approved && !self.suspended
    }
}

/// A resolver key in the registry (section 9.7). Seeds: ["resolver", key].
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
