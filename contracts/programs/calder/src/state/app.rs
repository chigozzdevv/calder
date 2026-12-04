use anchor_lang::prelude::*;

use super::vault::Vault;
use crate::errors::CalderError;
use crate::math::capacity::{flow_capacity_multiplier, flow_fee_multiplier, flow_position_of, flow_score_active};
use crate::math::fees::{backers_cut, blended_cut_of, fee_reserve_limit_of, split_fees};
use crate::math::waterfall::{apply_gain, apply_loss, reduce_only_after, AppLedger};
use crate::math::{add, add_u64, sub_u64, MathResult, SCALE, SECONDS_PER_DAY};

/// How an app approves the trades it sends (section 15).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum AppAuthorization {
    /// The public key of the app server's Ed25519 signer.
    Signer(Pubkey),
    /// The app's program id: its app address, the address derived from this program id and
    /// "calder-app", signs every call.
    Program(Pubkey),
}

/// What all of an app's open covers use (sections 11.1 and 12.2), across its markets.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct AppCapacity {
    pub capacity_used: u128,
    pub backing_used: u128,
    pub lp_allocation: u128,
    /// Σ (capacity used × effective ratio) at SCALE, for the weighted ratio.
    pub weighted_capacity: u128,
    /// Capacity used while the app is on starting capacity (section 11.2).
    pub starting_capacity_used: u128,
}

/// The flow score's inputs (section 11.6).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct FlowScore {
    pub first_fill_at: i64,
    pub fills: u64,
    /// Σ over fills with a final 60-second markout of markout ÷ fee rate, at SCALE, rounded up.
    pub term_sum: i128,
    pub terms: u64,
}

impl FlowScore {
    /// Counts a fill toward the score's history (section 11.6).
    pub fn record_fill(&mut self, now: i64) -> MathResult<()> {
        if self.fills == 0 {
            self.first_fill_at = now;
        }
        self.fills = self.fills.checked_add(1).ok_or(CalderError::MathOverflow)?;
        Ok(())
    }

    /// Section 11.6: the capacity multiplier on the tier ratio and the multiplier on Calder's
    /// trading fee, at SCALE. Both stay at 1 until the score is active and has at least one final
    /// 60-second markout to average.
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

/// A registered app (section 15). Seeds: ["app", id], with ids handed out in order by the protocol.
#[account]
#[derive(InitSpace)]
pub struct App {
    pub id: u64,
    /// The wallet that registered the app and changes its settings.
    pub authority: Pubkey,
    pub authorization: AppAuthorization,
    #[max_len(32)]
    pub name: String,
    /// The app fee on every market of the app, in whole bps.
    pub fee_bps: u64,
    /// Paused by its authority: its markets are reduce-only.
    pub paused: bool,
    /// Its backing was used up; it leaves reduce-only once backing is above 1,000 USDC.
    pub reduce_only: bool,
    /// Has ever posted backing; an app that never has is on starting capacity (section 11.2).
    pub backed: bool,
    pub ledger: AppLedger,
    pub capacity: AppCapacity,
    pub flow: FlowScore,
    /// App fees earned and not yet collected by the authority.
    pub fees_owed: u64,
    /// Markets created, which numbers the next market.
    pub markets: u64,
    pub bump: u8,
}

impl App {
    pub const SEED: &'static [u8] = b"app";
    pub const MAX_NAME_LEN: usize = 32;
    /// The seed an app program derives its app address with, under its own program id.
    pub const APP_ADDRESS_SEED: &'static [u8] = b"calder-app";

    pub fn on_starting_capacity(&self) -> bool {
        !self.backed
    }

    /// Its markets take no new risk: it paused itself or its backing was used up (section 6.6).
    pub fn is_reduce_only(&self) -> bool {
        self.paused || self.reduce_only
    }

    fn refresh_reduce_only(&mut self) {
        self.reduce_only = reduce_only_after(self.ledger.backing, self.reduce_only, self.on_starting_capacity());
    }

    /// Section 12.2: splits fees earned on one of the app's markets, of effective ratio `ratio`,
    /// with the app's capacity as it stands, which the caller makes include the cover that earned
    /// them. The protocol's share waits in the vault, the fee reserve and backers' shares join the
    /// app's ledger and the LPs' share joins LP capital.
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

    /// Section 12.3: a trading gain repays LPs, the fee reserve and backers for earlier losses,
    /// and the rest is split by the blended cut over the app's capacity as it stands, which the
    /// caller makes include the covers that produced the gain.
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

    /// Section 12.4: a trading loss the losing traders' margin didn't cover is paid by the app's
    /// backing, then its fee reserve, then LPs. Returns what LPs paid.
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

    /// The app address of a program-id app: only that program can sign for it.
    pub fn app_address(program_id: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(&[Self::APP_ADDRESS_SEED], program_id).0
    }
}

/// The one app a program id belongs to (section 15). Seeds: ["program", program id]. Its existence
/// refuses a second registration of the same program id with ProgramAlreadyRegistered.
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
