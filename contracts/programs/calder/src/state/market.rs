use anchor_lang::prelude::*;

use crate::constants::DURATIONS;
use crate::errors::CalderError;
use crate::math::relay::RelayState;
use crate::math::risk::GroupKey;
use crate::math::{Direction, MathResult, PRICE_SCALE};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum MarketKind {
    Perp,
    Binary,
    Event,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarketCapacity {
    pub capacity_used: u64,
    pub backing_used: u64,
    pub lp_allocation: u64,
    pub ratio: u128,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarkValues {
    pub value: i64,
    pub withdraw: i64,
    pub deposit: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct Mark {
    pub marked_at: i64,
    pub stale: bool,
    pub lps: MarkValues,
    pub backers: MarkValues,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct PerpSide {
    pub positions: u32,
    pub size: u64,
    pub collateral: u64,
    pub quantity: u128,
    pub quantity_entry: u128,
    pub reserve: u64,
    pub reserve_index: u128,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct ClaimTotals {
    pub yes_shares: u64,
    pub no_shares: u64,
    pub premiums: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct ClaimRisk {
    pub mean: u64,
    pub covariance: i128,
    pub contribution: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Resolution {
    pub yes_fraction: u64,
    pub haircut: u64,
}

pub const MARKET_SEED: &[u8] = b"market";

#[account]
#[derive(InitSpace)]
pub struct PerpMarket {
    pub app: Pubkey,
    pub index: u64,
    pub created_at: i64,
    pub feed: Pubkey,
    pub max_leverage: u64,
    pub max_move_bps: u64,
    pub longs: PerpSide,
    pub shorts: PerpSide,
    pub capacity: MarketCapacity,
    pub mark: Mark,
    pub fills: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct FallbackWindow {
    pub k: u64,
    pub price: i64,
    pub challenge_ends_at: i64,
}

#[account]
#[derive(InitSpace)]
pub struct BinaryMarket {
    pub app: Pubkey,
    pub index: u64,
    pub created_at: i64,
    pub feed: Pubkey,
    pub unit: Pubkey,
    pub strike: u64,
    pub direction: Direction,
    pub expires_at: i64,
    pub claims: ClaimTotals,
    pub risk: ClaimRisk,
    pub capacity: MarketCapacity,
    pub starting_capacity: bool,
    pub mark: Mark,
    pub fallback: Option<FallbackWindow>,
    pub resolution: Option<Resolution>,
    pub fills: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum EventPhase {
    Listed,
    Posted,
    Disputed,
    Settled,
    Void,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum EventResult {
    Resolved { yes_fraction: u64 },
    Void,
}

impl EventResult {
    pub fn is_valid(&self) -> bool {
        match self {
            EventResult::Resolved { yes_fraction } => u128::from(*yes_fraction) <= PRICE_SCALE,
            EventResult::Void => true,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct PostedResult {
    pub result: EventResult,
    pub posted_at: i64,
    pub poster: Pubkey,
}

impl PostedResult {
    pub fn dispute_ends_at(&self) -> MathResult<i64> {
        self.posted_at.checked_add(DURATIONS.dispute_window).ok_or(CalderError::MathOverflow)
    }
}

#[account]
#[derive(InitSpace)]
pub struct EventMarket {
    pub app: Pubkey,
    pub index: u64,
    pub created_at: i64,
    pub venue: Pubkey,
    #[max_len(96)]
    pub venue_market: String,
    pub category: Pubkey,
    pub venue_closes_at: i64,
    pub closes_at: i64,
    #[max_len(8)]
    pub tags: Vec<[u8; 32]>,
    pub group: GroupKey,
    pub venue_changed: bool,
    pub relay: RelayState,
    pub claims: ClaimTotals,
    pub risk: ClaimRisk,
    pub variance: u128,
    pub deviation: u64,
    pub capacity: MarketCapacity,
    pub mark: Mark,
    pub phase: EventPhase,
    pub posted: Option<PostedResult>,
    pub resolution: Option<Resolution>,
    pub fills: u64,
    pub bump: u8,
}

impl EventMarket {
    pub const MAX_TAGS: usize = 8;
    pub const MAX_VENUE_MARKET_LEN: usize = 96;
}
