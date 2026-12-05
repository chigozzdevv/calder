use anchor_lang::prelude::*;

use super::vault::{MarkTotals, PoolValues};
use super::withdrawal::WithdrawalQueue;

// The backing ledger belongs to the app. Its USDC sits in the shared vault token account.
#[account]
#[derive(InitSpace)]
pub struct Backing {
    pub app: Pubkey,
    pub mint: Pubkey,
    pub locked_tokens: Pubkey,
    pub marks: MarkTotals,
    pub queue: WithdrawalQueue,
    pub bump: u8,
}

impl Backing {
    pub const SEED: &'static [u8] = b"backing";
    pub const MINT_SEED: &'static [u8] = b"backing-mint";
    pub const LOCKED_SEED: &'static [u8] = b"locked-backing";

    pub fn values(&self, backing: u128, now: i64) -> Result<PoolValues> {
        self.marks.pool_values(backing, now)
    }
}
