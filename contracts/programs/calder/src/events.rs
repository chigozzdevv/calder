use anchor_lang::prelude::*;

use crate::math::{Outcome, Side};
use crate::state::{BondRole, EventResult, MarketKind};

// Admin and registry (section 17).

#[event]
pub struct ProtocolInitialized {
    pub admin: Pubkey,
    pub guardian: Pubkey,
    pub council: Pubkey,
    pub listing_signer: Pubkey,
    pub volatility_publisher: Pubkey,
    pub usdc_mint: Pubkey,
}

#[event]
pub struct ChangeQueued {
    pub change: Pubkey,
    pub id: u64,
    pub ready_at: i64,
    pub cancellable: bool,
}

#[event]
pub struct ChangeExecuted {
    pub change: Pubkey,
    pub id: u64,
}

#[event]
pub struct ChangeCancelled {
    pub change: Pubkey,
    pub id: u64,
}

#[event]
pub struct PauseSet {
    pub paused: bool,
}

#[event]
pub struct RelayerSuspended {
    pub key: Pubkey,
}

#[event]
pub struct ProtocolFeesCollected {
    pub amount: u64,
    pub to: Pubkey,
}

// Apps and markets (sections 6.5, 9.1, 9.3 and 15).

#[event]
pub struct AppRegistered {
    pub app: Pubkey,
    pub id: u64,
    pub authority: Pubkey,
    pub signer: Option<Pubkey>,
    pub program: Option<Pubkey>,
}

#[event]
pub struct AppUpdated {
    pub app: Pubkey,
    pub fee_bps: u64,
    pub paused: bool,
}

#[event]
pub struct AppFeesCollected {
    pub app: Pubkey,
    pub amount: u64,
}

#[event]
pub struct MarketCreated {
    pub app: Pubkey,
    pub market: Pubkey,
    pub kind: MarketKind,
}

#[event]
pub struct TagsAdded {
    pub market: Pubkey,
    pub tags: Vec<[u8; 32]>,
}

// Covers (section 19).

#[event]
pub struct PositionBound {
    pub position: Pubkey,
    pub market: Pubkey,
    pub owner: Pubkey,
    pub side: Side,
    pub size: u64,
    pub collateral: u64,
    pub entry_price: u64,
    pub reserve: u64,
    pub cap_price: u64,
    pub auto_renew: bool,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub fill: u64,
}

#[event]
pub struct PositionChanged {
    pub position: Pubkey,
    pub collateral: u64,
    pub auto_renew: bool,
    pub app_can_close: bool,
    pub borrow_fees: u64,
}

#[event]
pub struct PositionClosed {
    pub position: Pubkey,
    pub by_app: bool,
    pub size_closed: u64,
    pub exit_price: u64,
    pub pnl: i64,
    pub borrow_fees: u64,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub to_owner: u64,
    pub size_left: u64,
    pub fill: u64,
}

#[event]
pub struct PositionLiquidated {
    pub position: Pubkey,
    pub liquidator: Pubkey,
    pub exit_price: u64,
    pub pnl: i64,
    pub borrow_fees: u64,
    pub liquidation_fee: u64,
    pub shortfall: u64,
    pub to_owner: u64,
}

#[event]
pub struct PositionCapped {
    pub position: Pubkey,
    pub keeper: Pubkey,
    pub exit_price: u64,
    pub profit: u64,
    pub borrow_fees: u64,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub reward: u64,
    pub to_owner: u64,
}

#[event]
pub struct PositionRenewed {
    pub position: Pubkey,
    pub keeper: Option<Pubkey>,
    pub entry_price: u64,
    pub size: u64,
    pub collateral: u64,
    pub reserve: u64,
    pub cap_price: u64,
    pub profit: u64,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub borrow_fees: u64,
    pub reward: u64,
    pub payout: u64,
}

#[event]
pub struct ClaimBound {
    pub claim: Pubkey,
    pub market: Pubkey,
    pub owner: Pubkey,
    pub outcome: Outcome,
    pub shares: u64,
    pub price: u64,
    pub cost: u64,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub fill: u64,
}

#[event]
pub struct ClaimSold {
    pub claim: Pubkey,
    pub shares: u64,
    pub price: u64,
    pub proceeds: u64,
    pub calder_fee: u64,
    pub app_fee: u64,
    pub to_owner: u64,
    pub shares_left: u64,
    pub fill: u64,
}

#[event]
pub struct ClaimRedeemed {
    pub claim: Pubkey,
    pub shares: u64,
    pub paid: u64,
    pub haircut: u64,
}

// Results and settlement (sections 8.9, 9.5, 9.7 and 9.8).

#[event]
pub struct ResultPosted {
    pub market: Pubkey,
    pub poster: Pubkey,
    pub result: EventResult,
    pub by_council: bool,
}

#[event]
pub struct VenueChangePosted {
    pub market: Pubkey,
    pub resolver: Pubkey,
    pub venue_closes_at: i64,
    /// Calder's trading close after the change.
    pub closes_at: i64,
}

#[event]
pub struct ResultDisputed {
    pub market: Pubkey,
    pub disputer: Pubkey,
    pub bond: u64,
}

#[event]
pub struct DisputeDecided {
    pub market: Pubkey,
    pub upheld: bool,
    pub result: EventResult,
}

#[event]
pub struct FallbackWindowPosted {
    pub market: Pubkey,
    pub k: u64,
    pub price: i64,
    pub challenge_ends_at: i64,
}

#[event]
pub struct MarketSettled {
    pub market: Pubkey,
    pub yes_fraction: u64,
    pub haircut: u64,
    /// What the market's claims are paid in all, each side rounded down.
    pub paid: u64,
    /// A binary's settlement price, a Pyth mantissa in its feed's precision.
    pub settlement_price: Option<i64>,
}

#[event]
pub struct MarketVoided {
    pub market: Pubkey,
    /// The held premiums its claims are refunded from.
    pub refunds: u64,
}

#[event]
pub struct BondPosted {
    pub key: Pubkey,
    pub role: BondRole,
    pub amount: u64,
    pub total: u64,
}

#[event]
pub struct BondCut {
    pub key: Pubkey,
    pub role: BondRole,
    pub amount: u64,
    pub to: Pubkey,
}

// Pools (section 14).

#[event]
pub struct Deposited {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub shares: u64,
}

#[event]
pub struct WithdrawalRequested {
    pub pool: Pubkey,
    pub request: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub ready_at: i64,
    pub min_amount: Option<u64>,
}

#[event]
pub struct WithdrawalCancelled {
    pub pool: Pubkey,
    pub request: Pubkey,
}

#[event]
pub struct WithdrawalPaid {
    pub pool: Pubkey,
    pub request: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub amount: u64,
}

#[event]
pub struct WithdrawalSkipped {
    pub pool: Pubkey,
    pub request: Pubkey,
    pub amount: u64,
}

// Keeper jobs (section 16).

#[event]
pub struct MarketMarked {
    pub market: Pubkey,
    pub stale: bool,
    pub lp_value: i64,
    pub share_of_lock: u64,
}

#[event]
pub struct MarkoutRecorded {
    pub fill: Pubkey,
    pub horizon: i64,
    pub update_time: i64,
    pub markout: i128,
}

#[event]
pub struct BookToppedUp {
    pub amount: u64,
    pub shared_reserve: u64,
    pub lock: u64,
}

#[event]
pub struct VolatilityPublished {
    pub feed: Pubkey,
    pub volatility: u64,
}

#[event]
pub struct TypicalDailyMovePublished {
    pub feed: Pubkey,
    pub typical_daily_move_bps: u64,
}
