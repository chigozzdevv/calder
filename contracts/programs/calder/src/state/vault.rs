use anchor_lang::prelude::*;

use super::market::MarkValues;
use super::reserve::SharedReserve;
use super::withdrawal::WithdrawalQueue;
use crate::constants::MARK_FRESH_SECONDS;
use crate::errors::CalderError;
use crate::math::fees::{borrow_rate_per_hour, roll_index, utilization};
use crate::math::{add, positive_part, signed, signed_add};

/// A pool's value for whoever leaves and for whoever enters (section 12.7), never below zero.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PoolValues {
    /// Stale markets at their largest possible loss.
    pub withdraw: u128,
    /// Stale markets at their largest possible gain.
    pub deposit: u128,
}

/// Marks counted for one pool's share price over ten-second windows of mark time (section 12.7).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarkWindow {
    pub start: i64,
    /// Σ (value − largest possible loss) of the markets whose latest mark falls in the window.
    pub withdraw_gap: i64,
    /// Σ (value − largest possible gain) of the same markets.
    pub deposit_gap: i64,
}

/// Every market's latest mark, summed for one pool (the vault, or one app's backing) so a deposit
/// or withdrawal prices shares without reading every market. Each market counts at its worst case
/// for whoever enters or leaves, plus, while its mark is fresh, the gap back to its value.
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

    /// Removes a market's previous mark. Its gap only counts while its window is still held.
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

    /// Adds a market's new mark; a mark that is stale for its content adds no gap.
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

    /// What open markets add to the pool for a withdrawal and for a deposit at `now`. A window
    /// counts as fresh only if it started at most 2 minutes ago, so no mark counts as fresh late.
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

    /// A pool's capital plus its markets' latest marks at `now`.
    pub fn pool_values(&self, capital: u128, now: i64) -> Result<PoolValues> {
        let (withdraw, deposit) = self.values_at(now)?;
        let capital = signed(capital)?;
        Ok(PoolValues {
            withdraw: positive_part(signed_add(capital, i128::from(withdraw))?),
            deposit: positive_part(signed_add(capital, i128::from(deposit))?),
        })
    }
}

/// The shared LP vault (sections 7.5, 11.5 and 14.1). Seeds: ["vault"]. Its USDC sits in the token
/// account ["vault-tokens"], LP shares are the mint ["shares"], and shares in withdrawal requests
/// sit in ["locked-shares"], all owned by this account.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub usdc_mint: Pubkey,
    pub tokens: Pubkey,
    pub share_mint: Pubkey,
    pub locked_shares: Pubkey,
    /// LP money: deposits, LPs' share of fees and gains, less LP losses and paid withdrawals.
    /// The shared reserve is part of it.
    pub lp_capital: u64,
    /// The protocol's 10% of fees, held until collected.
    pub protocol_fees: u64,
    /// Σ over feeds of each feed's net worst case.
    pub positions_worst_case: u64,
    /// Borrow fee per dollar of reserve since launch, at SCALE, and when it was last rolled.
    pub borrow_index: u128,
    pub borrow_rolled_at: i64,
    /// Capacity used by every app on starting capacity (section 11.2).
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

    /// The vault's value for caps, utilization and bonds: stale markets at their largest possible
    /// loss, so no limit grows on a gain a fresh mark hasn't confirmed.
    pub fn value(&self, now: i64) -> Result<u128> {
        Ok(self.values(now)?.withdraw)
    }

    /// Section 11.5: every feed's net worst case plus the shared reserve at no less than the lock.
    pub fn reserves(&self, shared_reserve: &SharedReserve) -> Result<u128> {
        Ok(add(u128::from(self.positions_worst_case), u128::from(shared_reserve.counted()))?)
    }

    /// LP capital outside every feed's net worst case and the shared reserve: what claim book
    /// top-ups can move into the shared reserve (section 8.7).
    pub fn free_capital(&self, shared_reserve: &SharedReserve) -> Result<u128> {
        let held = add(u128::from(self.positions_worst_case), u128::from(shared_reserve.amount))?;
        Ok(u128::from(self.lp_capital).saturating_sub(held))
    }

    /// Section 7.5: rolls the borrow index forward at the utilization before the caller's change.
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
