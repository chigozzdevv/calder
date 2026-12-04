use anchor_lang::prelude::*;

use crate::math::risk::{book_bound, book_lock, book_variance};
use crate::math::{add, add_u64, mul, sqrt_up, sub, to_u64, MathResult};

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
    /// Σ of every unit's mean payout: each event market's, and each binary unit's.
    pub mean: u128,
    /// Σ over groups of sd_g², and over asset-class groups of sd_g and of sd_g².
    pub squares: u128,
    pub class_sum: u128,
    pub class_squares: u128,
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

    /// What the shared reserve holds below the lock.
    pub fn deficit(&self) -> u64 {
        self.lock.saturating_sub(self.amount)
    }

    /// The shared reserve as the vault counts it: no less than the lock (section 11.5).
    pub fn counted(&self) -> u64 {
        self.amount.max(self.lock)
    }

    /// Section 8.7: moves up to `free` LP capital into the shared reserve, never more than the
    /// book needs to pass its bound. Returns the amount moved.
    pub fn top_up(&mut self, free: u128) -> MathResult<u64> {
        let moved = to_u64(u128::from(self.deficit()).min(free))?;
        self.amount = add_u64(self.amount, u128::from(moved))?;
        Ok(moved)
    }

    /// Section 8.7, once a bind or sale has recomputed the lock: what the trade added to the
    /// book's deficit is set aside from `free` LP capital as far as it reaches, and whatever the
    /// shared reserve holds above the lock goes back to free LP capital.
    pub fn rebalance(&mut self, deficit_before: u64, free: u128) -> MathResult<()> {
        let added = self.deficit().saturating_sub(deficit_before);
        self.top_up(u128::from(added).min(free))?;
        self.amount = self.amount.min(self.lock);
        Ok(())
    }

    /// Section 12.4, step 4: LPs pay their part of a claim loss from the shared reserve, as far as
    /// it holds.
    pub fn pay_loss(&mut self, lps: u128) -> MathResult<()> {
        self.amount = to_u64(u128::from(self.amount).saturating_sub(lps))?;
        Ok(())
    }
}
