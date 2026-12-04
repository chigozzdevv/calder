use anchor_lang::prelude::*;

use crate::math::{PRICE_SCALE, SCALE, USDC};

#[cfg(all(feature = "devnet", feature = "testnet"))]
compile_error!("build for one network: enable at most one of the `devnet` and `testnet` features");

/// The risk class of a feed (section 6.3).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Tier {
    One,
    Two,
    Three,
}

pub struct TierLimits {
    pub max_leverage: u128,
    pub maintenance_margin_bps: u128,
    pub max_skew_spread_bps: u128,
    pub max_price_age_seconds: i64,
    pub max_confidence_bps: u128,
    pub trading_fee_bps: u128,
    pub per_market_cap_bps: u128,
    /// LP allocation per dollar of backing, at SCALE.
    pub ratio: u128,
    /// Ceiling on a feed's net cap, of the vault.
    pub feed_net_cap_max_bps: u128,
    /// Valuation buffer for a market outside trading hours (section 12.7).
    pub gap_buffer_bps: u128,
    pub starting_capacity: bool,
}

/// The tier table of section 6.3: hard limits that change only through a program upgrade.
pub static TIERS: [TierLimits; 3] = [
    TierLimits {
        max_leverage: 20,
        maintenance_margin_bps: 250,
        max_skew_spread_bps: 10,
        max_price_age_seconds: 5,
        max_confidence_bps: 20,
        trading_fee_bps: 6,
        per_market_cap_bps: 200,
        ratio: 2 * SCALE,
        feed_net_cap_max_bps: 1_000,
        gap_buffer_bps: 300,
        starting_capacity: true,
    },
    TierLimits {
        max_leverage: 10,
        maintenance_margin_bps: 750,
        max_skew_spread_bps: 20,
        max_price_age_seconds: 5,
        max_confidence_bps: 50,
        trading_fee_bps: 8,
        per_market_cap_bps: 100,
        ratio: SCALE,
        feed_net_cap_max_bps: 500,
        gap_buffer_bps: 700,
        starting_capacity: false,
    },
    TierLimits {
        max_leverage: 5,
        maintenance_margin_bps: 1_000,
        max_skew_spread_bps: 40,
        max_price_age_seconds: 5,
        max_confidence_bps: 100,
        trading_fee_bps: 12,
        per_market_cap_bps: 25,
        ratio: SCALE / 2,
        feed_net_cap_max_bps: 100,
        gap_buffer_bps: 1_500,
        starting_capacity: false,
    },
];

impl Tier {
    pub fn limits(self) -> &'static TierLimits {
        match self {
            Tier::One => &TIERS[0],
            Tier::Two => &TIERS[1],
            Tier::Three => &TIERS[2],
        }
    }
}

// Event markets (sections 9.6, 11.3 and 13).
pub const EVENT_RATIO: u128 = SCALE / 2;
pub const EVENT_PER_MARKET_CAP_BPS: u128 = 25;
pub const TAG_CAP_BPS: u128 = 100;
pub const EVENT_TRADING_FEE_BPS: u128 = 50;

// Hard limits and protocol values (sections 7, 11, 12 and 13).
pub const PER_APP_CAP_BPS: u128 = 1_000;
pub const VAULT_RESERVES_CAP_BPS: u128 = 5_000;
pub const STARTING_CAPACITY_PER_APP: u128 = 2_000 * USDC;
pub const STARTING_CAPACITY_CEILING_BPS: u128 = 50;
pub const MIN_COLLATERAL: u128 = 10 * USDC;
pub const MIN_BACKING_TO_LEAVE_REDUCE_ONLY: u128 = 1_000 * USDC;
pub const LIQUIDATION_FEE_BPS: u128 = 50;
pub const CAP_CLOSE_REWARD: u128 = USDC / 4;
pub const AUTO_RENEW_REWARD: u128 = USDC / 4;
pub const AUTO_RENEW_TRIGGER_BPS: u128 = 8_000;
pub const MAX_MOVE_LIMIT_MULTIPLE: u128 = 10;
pub const MAX_MOVE_CEILING_BPS: u128 = 10_000;
pub const TYPICAL_DAILY_MOVE_UPDATE_BPS: u128 = 2_500;
pub const VOLATILITY_UPDATE_BPS: u128 = 2_000;
pub const VOLATILITY_DAILY_BPS: u128 = 5_000;
pub const PROTOCOL_FEE_BPS: u128 = 1_000;
pub const FEE_RESERVE_SHARE_BPS: u128 = 1_000;
pub const FEE_RESERVE_LIMIT_BPS: u128 = 500;
pub const FIRST_LOSS_BONUS: u128 = 5 * SCALE / 4;
pub const MAX_BACKERS_CUT: u128 = 9 * SCALE / 10;
pub const CLAIM_MARKUP_MIN: u128 = SCALE / 100;
pub const CLAIM_MARKUP_BPS: u128 = 200;
pub const CLAIM_EXPOSURE_SPREAD_MAX: u128 = SCALE / 100;
pub const FLOW_SCORE_MIN_DAYS: u128 = 30;
pub const FLOW_SCORE_MIN_FILLS: u128 = 1_000;

// Borrow rate (section 7.5): 0.002% per hour plus 0.018% at the 50% utilization cap, at SCALE.
pub const BASE_BORROW_RATE: u128 = 2 * SCALE / 100_000;
pub const UTILIZATION_BORROW_RATE: u128 = 18 * SCALE / 100_000;
pub const UTILIZATION_CAP: u128 = SCALE / 2;

// Bonds (sections 9.7 and 16).
pub const BOND_MIN: u128 = 25_000 * USDC;
pub const BOND_VAULT_BPS: u128 = 50;
pub const DISPUTE_BOND: u128 = 500 * USDC;

// Pricing and safety durations, the same on every network (section 17.4).
pub const MAX_PRICE_AGE_SECONDS: i64 = 5;
pub const MIN_BINARY_DURATION_SECONDS: i64 = 900;
pub const PRE_EXPIRY_CUTOFF_SECONDS: i64 = 300;
pub const TWAP_WINDOW_SECONDS: i64 = 60;
pub const MAX_DOWN_SLOTS_RATIO: u32 = 100_000;
pub const DOWN_SLOTS_RATIO_SCALE: u32 = 1_000_000;
pub const MARK_FRESH_SECONDS: i64 = 120;
pub const MARKOUT_HORIZONS_SECONDS: [i64; 3] = [1, 10, 60];
pub const MARKOUT_TOLERANCE_SECONDS: i64 = 1;
pub const MARKOUT_WINDOW_SECONDS: i64 = 600;
pub const AUTHORIZATION_EXPIRY_SECONDS: i64 = 30;
pub const VOLATILITY_INTERVAL_SECONDS: i64 = 300;
pub const VOLATILITY_DAY_SECONDS: i64 = 86_400;
pub const TYPICAL_DAILY_MOVE_INTERVAL_SECONDS: i64 = 7 * 86_400;
pub const FLOW_SCORE_HISTORY_SECONDS: i64 = 30 * 86_400;

// Relayed prices (section 9.4): USDC per share at PRICE_SCALE, depths in USDC base units.
pub const SET_DEPTH: u128 = 500 * USDC;
pub const RELAY_BAND_BASE: u128 = 3 * PRICE_SCALE / 100;
pub const RELAY_STEP_PER_MINUTE: u128 = 5 * PRICE_SCALE / 100;
pub const RELAY_TIME_TERM_CAP_SECONDS: i64 = 120;
pub const RELAY_MAX_AGE_SECONDS: i64 = 5;
pub const RELAY_MAX_AHEAD_SECONDS: i64 = 1;
pub const FIRST_PRICE_TOLERANCE: u128 = PRICE_SCALE / 100;
pub const FIRST_PRICE_WINDOW_SECONDS: i64 = 60;
/// The relayer bond trigger (section 9.7): a signed price more than 2¢ beyond the venue's trades
/// within 5 minutes either side of the update's readAt.
pub const BOND_TRIGGER_TOLERANCE: u128 = 2 * PRICE_SCALE / 100;
pub const BOND_TRIGGER_WINDOW_SECONDS: i64 = 300;

/// Governance and waiting durations for one network (section 17.4).
pub struct NetworkDurations {
    pub timelock: i64,
    pub guardian_requeue: i64,
    pub lp_withdrawal_wait: i64,
    pub backing_withdrawal_wait: i64,
    pub dispute_window: i64,
    pub council_decision: i64,
    pub council_result_after: i64,
    pub void_after: i64,
    pub fallback_challenge: i64,
}

#[cfg(not(any(feature = "devnet", feature = "testnet")))]
pub const DURATIONS: NetworkDurations = NetworkDurations {
    timelock: 3 * 86_400,
    guardian_requeue: 7 * 86_400,
    lp_withdrawal_wait: 86_400,
    backing_withdrawal_wait: 7 * 86_400,
    dispute_window: 86_400,
    council_decision: 72 * 3_600,
    council_result_after: 7 * 86_400,
    void_after: 60 * 86_400,
    fallback_challenge: 3_600,
};

#[cfg(any(feature = "devnet", feature = "testnet"))]
pub const DURATIONS: NetworkDurations = NetworkDurations {
    timelock: 600,
    guardian_requeue: 1_800,
    lp_withdrawal_wait: 300,
    backing_withdrawal_wait: 1_800,
    dispute_window: 1_800,
    council_decision: 3_600,
    council_result_after: 3_600,
    void_after: 86_400,
    fallback_challenge: 300,
};

/// The prefix every signed message starts with, naming Calder and the network (section 9.4).
#[cfg(not(any(feature = "devnet", feature = "testnet")))]
pub const DOMAIN: &[u8] = b"calder.markets/mainnet";
#[cfg(feature = "devnet")]
pub const DOMAIN: &[u8] = b"calder.markets/devnet";
#[cfg(feature = "testnet")]
pub const DOMAIN: &[u8] = b"calder.markets/testnet";

/// The only collateral token (section 17.1). Circle issues USDC on mainnet and devnet.
#[cfg(not(any(feature = "devnet", feature = "testnet")))]
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
#[cfg(feature = "devnet")]
pub const USDC_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

/// Circle issues no USDC on testnet, so testnet builds (and localnet tests) use a 6-decimal
/// stand-in mint at this program-derived address, created once at protocol initialization.
#[cfg(feature = "testnet")]
pub const USDC_MINT_SEED: &[u8] = b"usdc";

pub const USDC_DECIMALS: u8 = 6;

#[cfg(not(feature = "testnet"))]
pub fn usdc_mint() -> Pubkey {
    USDC_MINT
}

#[cfg(feature = "testnet")]
pub fn usdc_mint() -> Pubkey {
    Pubkey::find_program_address(&[USDC_MINT_SEED], &crate::ID).0
}
