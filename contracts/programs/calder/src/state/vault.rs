use anchor_lang::prelude::*;

use super::market::MarkValues;
use super::reserve::SharedReserve;
use super::withdrawal::WithdrawalQueue;
use crate::constants::MARK_FRESH_SECONDS;
use crate::errors::CalderError;
use crate::math::fees::{borrow_rate_per_hour, roll_index, utilization};
use crate::math::{add, positive_part, signed, signed_add};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PoolValues {
    // Stale markets use their largest possible loss for withdrawals.
    pub withdraw: u128,
    // Stale markets use their largest possible gain for deposits.
    pub deposit: u128,
}

// Mark freshness is tracked in ten-second buckets.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarkWindow {
    pub start: i64,
    pub withdraw_gap: i64,
    pub deposit_gap: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarkTotals {
    pub withdraw: i64,
    pub deposit: i64,
    pub windows: [MarkWindow; 16],
}

impl MarkTotals {
    const WINDOW_SECONDS: i64 = 10;

    fn window_start(at: i64) -> i64 {
        at - at.rem_euclid(Self::WINDOW_SECONDS)
    }

    fn slot(start: i64) -> usize {
        start.div_euclid(Self::WINDOW_SECONDS).rem_euclid(16) as usize
    }

    fn checked(value: Option<i64>) -> Result<i64> {
        value.ok_or_else(|| error!(CalderError::MathOverflow))
    }

    fn gaps(values: &MarkValues) -> Result<(i64, i64)> {
        Ok((
            Self::checked(values.value.checked_sub(values.withdraw))?,
            Self::checked(values.value.checked_sub(values.deposit))?,
        ))
    }

    pub fn remove(&mut self, marked_at: i64, fresh: bool, values: &MarkValues) -> Result<()> {
        self.withdraw = Self::checked(self.withdraw.checked_sub(values.withdraw))?;
        self.deposit = Self::checked(self.deposit.checked_sub(values.deposit))?;
        let start = Self::window_start(marked_at);
        let window = &mut self.windows[Self::slot(start)];
        if fresh && window.start == start {
            let (withdraw_gap, deposit_gap) = Self::gaps(values)?;
            window.withdraw_gap = Self::checked(window.withdraw_gap.checked_sub(withdraw_gap))?;
            window.deposit_gap = Self::checked(window.deposit_gap.checked_sub(deposit_gap))?;
        }
        Ok(())
    }

    pub fn add(&mut self, marked_at: i64, fresh: bool, values: &MarkValues) -> Result<()> {
        self.withdraw = Self::checked(self.withdraw.checked_add(values.withdraw))?;
        self.deposit = Self::checked(self.deposit.checked_add(values.deposit))?;
        if fresh {
            let (withdraw_gap, deposit_gap) = Self::gaps(values)?;
            let start = Self::window_start(marked_at);
            let window = &mut self.windows[Self::slot(start)];
            if window.start != start {
                *window = MarkWindow { start, withdraw_gap: 0, deposit_gap: 0 };
            }
            window.withdraw_gap = Self::checked(window.withdraw_gap.checked_add(withdraw_gap))?;
            window.deposit_gap = Self::checked(window.deposit_gap.checked_add(deposit_gap))?;
        }
        Ok(())
    }

    pub fn values_at(&self, now: i64) -> Result<(i64, i64)> {
        let mut withdraw = self.withdraw;
        let mut deposit = self.deposit;
        for window in &self.windows {
            if window.start >= now - MARK_FRESH_SECONDS && window.start <= now {
                withdraw = Self::checked(withdraw.checked_add(window.withdraw_gap))?;
                deposit = Self::checked(deposit.checked_add(window.deposit_gap))?;
            }
        }
        Ok((withdraw, deposit))
    }

    pub fn pool_values(&self, capital: u128, now: i64) -> Result<PoolValues> {
        let (withdraw, deposit) = self.values_at(now)?;
        let capital = signed(capital)?;
        Ok(PoolValues {
            withdraw: positive_part(signed_add(capital, i128::from(withdraw))?),
            deposit: positive_part(signed_add(capital, i128::from(deposit))?),
        })
    }
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub usdc_mint: Pubkey,
    pub tokens: Pubkey,
    pub share_mint: Pubkey,
    pub locked_shares: Pubkey,
    pub lp_capital: u64,
    pub protocol_fees: u64,
    pub positions_worst_case: u64,
    pub borrow_index: u128,
    pub borrow_rolled_at: i64,
    pub starting_capacity_used: u64,
    pub marks: MarkTotals,
    pub queue: WithdrawalQueue,
    pub bump: u8,
}

impl Vault {
    pub const SEED: &'static [u8] = b"vault";
    pub const TOKENS_SEED: &'static [u8] = b"vault-tokens";
    pub const SHARE_MINT_SEED: &'static [u8] = b"shares";
    pub const LOCKED_SHARES_SEED: &'static [u8] = b"locked-shares";

    pub fn values(&self, now: i64) -> Result<PoolValues> {
        self.marks.pool_values(u128::from(self.lp_capital), now)
    }

    pub fn value(&self, now: i64) -> Result<u128> {
        Ok(self.values(now)?.withdraw)
    }

    pub fn reserves(&self, shared_reserve: &SharedReserve) -> Result<u128> {
        Ok(add(u128::from(self.positions_worst_case), u128::from(shared_reserve.counted()))?)
    }

    pub fn free_capital(&self, shared_reserve: &SharedReserve) -> Result<u128> {
        let held = add(u128::from(self.positions_worst_case), u128::from(shared_reserve.amount))?;
        Ok(u128::from(self.lp_capital).saturating_sub(held))
    }

    pub fn roll_borrow_index(&mut self, shared_reserve: &SharedReserve, now: i64) -> Result<()> {
        if now <= self.borrow_rolled_at {
            return Ok(());
        }
        let rate = borrow_rate_per_hour(utilization(self.reserves(shared_reserve)?, self.value(now)?)?)?;
        self.borrow_index = roll_index(self.borrow_index, rate, now - self.borrow_rolled_at)?;
        self.borrow_rolled_at = now;
        Ok(())
    }
}
