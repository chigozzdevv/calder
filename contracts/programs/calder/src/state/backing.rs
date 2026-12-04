use anchor_lang::prelude::*;

use super::vault::{MarkTotals, PoolValues};
use super::withdrawal::WithdrawalQueue;

/// One app's backing pool (section 14.2). Seeds: ["backing", app]. Backers hold the app's backing
/// token, the mint ["backing-mint", app]; tokens in withdrawal requests sit in
/// ["locked-backing", app]. The backing itself is the first layer of the app's ledger, and its
/// USDC sits in the vault's token account.
#[account]
#[derive(InitSpace)]
pub struct Backing {
    pub app: Pubkey,
    pub mint: Pubkey,
    pub locked_tokens: Pubkey,
    /// The app's markets' marks, for the backing token's price (section 12.7).
    pub marks: MarkTotals,
    pub queue: WithdrawalQueue,
    pub bump: u8,
}

impl Backing {
    pub const SEED: &'static [u8] = b"backing";
    pub const MINT_SEED: &'static [u8] = b"backing-mint";
    pub const LOCKED_SEED: &'static [u8] = b"locked-backing";

    /// The backing token's pool value: the app's backing plus its markets' latest backer marks.
    pub fn values(&self, backing: u128, now: i64) -> Result<PoolValues> {
        self.marks.pool_values(backing, now)
    }
}
