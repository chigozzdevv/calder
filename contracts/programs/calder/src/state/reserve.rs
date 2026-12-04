use anchor_lang::prelude::*;

use crate::math::risk::{book_bound, book_lock, book_variance};
use crate::math::{add, mul, sqrt_up, sub, to_u64, MathResult};

/// The claim book's shared reserve and the book-wide sums of its tail-risk bound (sections 8.5 and
/// 8.7). Seeds: ["shared-reserve"]. Each bind, sale, settlement and mark replaces its market's and
/// group's terms in these sums, so the bound and lock never need every open claim.
#[account]
#[derive(InitSpace)]
pub struct SharedReserve {
    /// LP money set aside for the claim book, part of the vault's LP capital.
    pub amount: u64,
    /// What was paid for every share still held, across every claim market.
    pub premiums_held: u64,
    /// Σ yes and no shares across every claim market.
    pub total_payout: u64,
    /// Σ of every claim market's mean payout.
    pub mean: u128,
    /// Σ over groups of sd_g², and over asset-class groups of sd_g and of sd_g².
    pub squares: u128,
    pub class_sum: u128,
    pub class_squares: u128,
    /// Σ of every claim market's positive contribution to the bound as last refreshed.
    pub positive_contributions: u128,
    pub variance: u128,
    pub deviation: u128,
    pub bound: u128,
    pub lock: u64,
    pub bump: u8,
}

impl SharedReserve {
    pub const SEED: &'static [u8] = b"shared-reserve";

    /// Replaces one group's deviation in the book's sums.
    pub fn replace_group(&mut self, asset_class: bool, previous: u128, next: u128) -> MathResult<()> {
        self.squares = add(sub(self.squares, mul(previous, previous)?)?, mul(next, next)?)?;
        if asset_class {
            self.class_sum = add(sub(self.class_sum, previous)?, next)?;
            self.class_squares = add(sub(self.class_squares, mul(previous, previous)?)?, mul(next, next)?)?;
        }
        Ok(())
    }

    /// Recomputes the variance, deviation, bound and lock from the sums.
    pub fn refresh(&mut self) -> MathResult<()> {
        self.variance = book_variance(self.squares, self.class_sum, self.class_squares)?;
        self.deviation = sqrt_up(self.variance);
        self.bound = book_bound(self.mean, self.deviation)?;
        self.lock = to_u64(book_lock(self.bound, u128::from(self.total_payout), u128::from(self.premiums_held)))?;
        Ok(())
    }

    /// The book fails its bound while the shared reserve holds less than the lock (section 8.7).
    pub fn failing(&self) -> bool {
        self.amount < self.lock
    }

    /// The shared reserve as the vault counts it: no less than the lock (section 11.5).
    pub fn counted(&self) -> u64 {
        self.amount.max(self.lock)
    }
}
