use anchor_lang::prelude::*;

use crate::math::waterfall::AppLedger;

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
