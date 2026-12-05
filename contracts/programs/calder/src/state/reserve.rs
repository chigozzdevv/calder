use anchor_lang::prelude::*;

use crate::math::risk::{book_bound, book_lock, book_variance};
use crate::math::{add, add_u64, mul, sqrt_up, sub, to_u64, MathResult};

// Incremental group and market totals let the book recompute its lock without scanning claims.
#[account]
#[derive(InitSpace)]
pub struct SharedReserve {
    pub amount: u64,
    pub premiums_held: u64,
    pub total_payout: u64,
    pub mean: u128,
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

    pub fn replace_group(&mut self, asset_class: bool, previous: u128, next: u128) -> MathResult<()> {
        self.squares = add(sub(self.squares, mul(previous, previous)?)?, mul(next, next)?)?;
        if asset_class {
            self.class_sum = add(sub(self.class_sum, previous)?, next)?;
            self.class_squares = add(sub(self.class_squares, mul(previous, previous)?)?, mul(next, next)?)?;
        }
        Ok(())
    }

    pub fn refresh(&mut self) -> MathResult<()> {
        self.variance = book_variance(self.squares, self.class_sum, self.class_squares)?;
        self.deviation = sqrt_up(self.variance);
        self.bound = book_bound(self.mean, self.deviation)?;
        self.lock = to_u64(book_lock(self.bound, u128::from(self.total_payout), u128::from(self.premiums_held)))?;
        Ok(())
    }

    pub fn failing(&self) -> bool {
        self.amount < self.lock
    }

    pub fn deficit(&self) -> u64 {
        self.lock.saturating_sub(self.amount)
    }

    pub fn counted(&self) -> u64 {
        self.amount.max(self.lock)
    }

    pub fn top_up(&mut self, free: u128) -> MathResult<u64> {
        let moved = to_u64(u128::from(self.deficit()).min(free))?;
        self.amount = add_u64(self.amount, u128::from(moved))?;
        Ok(moved)
    }

    pub fn rebalance(&mut self, deficit_before: u64, free: u128) -> MathResult<()> {
        let added = self.deficit().saturating_sub(deficit_before);
        self.top_up(u128::from(added).min(free))?;
        self.amount = self.amount.min(self.lock);
        Ok(())
    }

    pub fn pay_loss(&mut self, lps: u128) -> MathResult<()> {
        self.amount = to_u64(u128::from(self.amount).saturating_sub(lps))?;
        Ok(())
    }
}
