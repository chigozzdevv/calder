use anchor_lang::prelude::*;

use super::vault::Vault;
use crate::errors::CalderError;
use crate::math::capacity::{flow_capacity_multiplier, flow_fee_multiplier, flow_position_of, flow_score_active};
use crate::math::fees::{backers_cut, blended_cut_of, fee_reserve_limit_of, split_fees};
use crate::math::waterfall::{apply_gain, apply_loss, reduce_only_after, AppLedger};
use crate::math::{add, add_u64, sub_u64, MathResult, SCALE, SECONDS_PER_DAY};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum AppAuthorization {
    Signer(Pubkey),
    Program(Pubkey),
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct AppCapacity {
    pub capacity_used: u128,
    pub backing_used: u128,
    pub lp_allocation: u128,
    pub weighted_capacity: u128,
    pub starting_capacity_used: u128,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct FlowScore {
    pub first_fill_at: i64,
    pub fills: u64,
    pub term_sum: i128,
    pub terms: u64,
}

impl FlowScore {
    pub fn record_fill(&mut self, now: i64) -> MathResult<()> {
        if self.fills == 0 {
            self.first_fill_at = now;
        }
        self.fills = self.fills.checked_add(1).ok_or(CalderError::MathOverflow)?;
        Ok(())
    }

    pub fn multipliers(&self, now: i64) -> MathResult<(u128, u128)> {
        let history_days = if self.fills == 0 {
            0
        } else {
            u128::from(now.saturating_sub(self.first_fill_at).max(0).unsigned_abs()) / SECONDS_PER_DAY
        };
        if self.terms == 0 || !flow_score_active(history_days, u128::from(self.fills)) {
            return Ok((SCALE, SCALE));
        }
        let position = flow_position_of(self.term_sum, u128::from(self.terms))?;
        Ok((flow_capacity_multiplier(position), flow_fee_multiplier(position)?))
    }
}

#[account]
#[derive(InitSpace)]
pub struct App {
    pub id: u64,
    pub authority: Pubkey,
    pub authorization: AppAuthorization,
    #[max_len(32)]
    pub name: String,
    pub fee_bps: u64,
    pub paused: bool,
    pub reduce_only: bool,
    // Only apps that have never posted backing can use starting capacity.
    pub backed: bool,
    pub ledger: AppLedger,
    pub capacity: AppCapacity,
    pub flow: FlowScore,
    pub fees_owed: u64,
    pub markets: u64,
    pub bump: u8,
}

impl App {
    pub const SEED: &'static [u8] = b"app";
    pub const MAX_NAME_LEN: usize = 32;
    pub const APP_ADDRESS_SEED: &'static [u8] = b"calder-app";

    pub fn on_starting_capacity(&self) -> bool {
        !self.backed
    }

    pub fn is_reduce_only(&self) -> bool {
        self.paused || self.reduce_only
    }

    fn refresh_reduce_only(&mut self) {
        self.reduce_only = reduce_only_after(self.ledger.backing, self.reduce_only, self.on_starting_capacity());
    }

    pub fn credit_fees(&mut self, vault: &mut Vault, ratio: u128, fees: u128) -> Result<()> {
        if fees == 0 {
            return Ok(());
        }
        let capacity = &self.capacity;
        let limit =
            fee_reserve_limit_of(self.ledger.backing, capacity.weighted_capacity, capacity.capacity_used, ratio)?;
        let cut = backers_cut(ratio, self.on_starting_capacity())?;
        let split = split_fees(fees, self.ledger.fee_reserve, limit, cut)?;
        vault.protocol_fees = add_u64(vault.protocol_fees, split.protocol)?;
        vault.lp_capital = add_u64(vault.lp_capital, split.lps)?;
        self.ledger.fee_reserve = add(self.ledger.fee_reserve, split.fee_reserve)?;
        self.ledger.backing = add(self.ledger.backing, split.backers)?;
        self.refresh_reduce_only();
        Ok(())
    }

    pub fn book_gain(&mut self, vault: &mut Vault, ratio: u128, gain: u128) -> Result<()> {
        if gain == 0 {
            return Ok(());
        }
        let capacity = &self.capacity;
        let cut = blended_cut_of(capacity.backing_used, capacity.capacity_used, ratio, self.on_starting_capacity())?;
        let (ledger, gain_use) = apply_gain(&self.ledger, gain, cut)?;
        self.ledger = ledger;
        vault.lp_capital = add_u64(vault.lp_capital, add(gain_use.lp_repaid, gain_use.lps)?)?;
        self.refresh_reduce_only();
        Ok(())
    }

    pub fn book_loss(&mut self, vault: &mut Vault, loss: u128) -> Result<u128> {
        if loss == 0 {
            return Ok(0);
        }
        let (ledger, paid) = apply_loss(&self.ledger, loss)?;
        self.ledger = ledger;
        vault.lp_capital = sub_u64(vault.lp_capital, paid.lps)?;
        self.refresh_reduce_only();
        Ok(paid.lps)
    }

    pub fn app_address(program_id: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(&[Self::APP_ADDRESS_SEED], program_id).0
    }
}

#[account]
#[derive(InitSpace)]
pub struct ProgramRegistration {
    pub program: Pubkey,
    pub app: Pubkey,
    pub bump: u8,
}

impl ProgramRegistration {
    pub const SEED: &'static [u8] = b"program";
}
