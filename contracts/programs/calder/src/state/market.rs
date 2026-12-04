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

/// What a market's open covers use of its app's capacity (section 11.1): Σ reserves for a perp
/// market, the share of the lock for a claim market, split into backing used and LP allocation at
/// `ratio`, the market's effective ratio when the capacity was last counted (SCALE).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarketCapacity {
    pub capacity_used: u64,
    pub backing_used: u64,
    pub lp_allocation: u64,
    pub ratio: u128,
}

/// One side of a market's mark for one pool (LPs or the app's backers), in USDC base units after
/// the app's loss order: the value at the mark, the largest possible loss (for withdrawals) and
/// the largest possible gain (for deposits) (section 12.7).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct MarkValues {
    pub value: i64,
    pub withdraw: i64,
    pub deposit: i64,
}

/// A market's latest mark (section 12.7). `stale` records a mark from a thin venue book or an
/// update outside the relayer move limit; a mark older than 2 minutes is stale by its time.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct Mark {
    pub marked_at: i64,
    pub stale: bool,
    pub lps: MarkValues,
    pub backers: MarkValues,
}

/// Every open position on one side of a perp market: sums that let marks and borrow fees use the
/// market without reading each position (sections 7.5 and 24.3).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct PerpSide {
    pub positions: u32,
    pub size: u64,
    pub collateral: u64,
    /// Σ quantity at SCALE.
    pub quantity: u128,
    /// Σ quantity × entry price, at SCALE.
    pub quantity_entry: u128,
    pub reserve: u64,
    /// Σ reserve × stored borrow index, at SCALE.
    pub reserve_index: u128,
}

/// A claim market's shares and the premiums held for the shares still held (section 8.5).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct ClaimTotals {
    pub yes_shares: u64,
    pub no_shares: u64,
    pub premiums: u64,
}

/// A claim market's terms in the tail-risk bound as last refreshed (section 8.7): its mean payout,
/// the covariance of its payout with its unit's, and its contribution to the bound.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct ClaimRisk {
    pub mean: u64,
    pub covariance: i128,
    pub contribution: i64,
}

/// A settled claim market: the fraction of 1 USDC each `yes` share pays at PRICE_SCALE (`no`
/// pays the rest), and the pro-rata cut from every winner at SCALE (section 12.4).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct Resolution {
    pub yes_fraction: u64,
    pub haircut: u64,
}

/// Seeds for every market: ["market", app, index], the index counting the app's markets of every kind.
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

/// A fallback settlement window at expiry + k × 60 seconds (section 8.9).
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
    /// The (feed, expiry) unit the market's claims combine in exactly.
    pub unit: Pubkey,
    pub strike: u64,
    pub direction: Direction,
    pub expires_at: i64,
    pub claims: ClaimTotals,
    pub risk: ClaimRisk,
    pub capacity: MarketCapacity,
    /// Its share of the lock was last counted while its app had never posted backing, so it counts
    /// against the starting-capacity limits (section 11.2).
    pub starting_capacity: bool,
    pub mark: Mark,
    pub fallback: Option<FallbackWindow>,
    pub resolution: Option<Resolution>,
    pub fills: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum EventPhase {
    /// Before a result is posted: trading until the trading close, then expired.
    Listed,
    /// A resolver's result is in its dispute window.
    Posted,
    Disputed,
    Settled,
    Void,
}

/// An event market's final result as its venue published it (sections 9.7 and 9.8): the fraction
/// of 1 USDC each `yes` share pays at PRICE_SCALE (`no` pays the rest), or void, which refunds
/// every claim at cost.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum EventResult {
    Resolved { yes_fraction: u64 },
    Void,
}

impl EventResult {
    /// A resolved result pays at most 1 USDC per share.
    pub fn is_valid(&self) -> bool {
        match self {
            EventResult::Resolved { yes_fraction } => u128::from(*yes_fraction) <= PRICE_SCALE,
            EventResult::Void => true,
        }
    }
}

/// A result a resolver or the council posted.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct PostedResult {
    pub result: EventResult,
    pub posted_at: i64,
    pub poster: Pubkey,
}

impl PostedResult {
    /// The end of the dispute window the post opened (section 9.7).
    pub fn dispute_ends_at(&self) -> MathResult<i64> {
        self.posted_at.checked_add(DURATIONS.dispute_window).ok_or(CalderError::MathOverflow)
    }
}

/// An event market mirroring one venue market (section 9), with its relayer state (section 9.4).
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
    /// The venue's close time, which the 7-day and 60-day resolution timeouts count from.
    pub venue_closes_at: i64,
    /// Calder's trading close: the listing's, or an earlier one the venue set later (section 9.5).
    pub closes_at: i64,
    /// Correlation tags, zero-padded: added after listing, never removed (section 9.3).
    #[max_len(8)]
    pub tags: Vec<[u8; 32]>,
    /// The tail-risk group the market counts in, as of its last refresh.
    pub group: GroupKey,
    /// A rule or close-time change on the venue makes the market reduce-only (section 9.5).
    pub venue_changed: bool,
    pub relay: RelayState,
    pub claims: ClaimTotals,
    pub risk: ClaimRisk,
    /// The market is its own unit in the bound: its payout variance and deviation.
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
