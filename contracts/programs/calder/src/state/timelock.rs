use anchor_lang::prelude::*;

use super::feed::{AssetClass, TradingSchedule};
use crate::constants::{Tier, DURATIONS};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq, InitSpace)]
pub struct FeedListing {
    pub pyth_feed_id: [u8; 32],
    #[max_len(16)]
    pub symbol: String,
    pub asset_class: AssetClass,
    pub tier: Tier,
    pub exponent: i32,
    pub schedule: TradingSchedule,
    pub typical_daily_move_bps: u64,
    pub feed_net_cap_bps: u64,
    pub volatility: u64,
    pub volatility_lowest: u64,
    pub volatility_highest: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq, InitSpace)]
pub struct FeedUpdate {
    pub pyth_feed_id: [u8; 32],
    pub tier: Tier,
    pub schedule: TradingSchedule,
    pub feed_net_cap_bps: u64,
    pub volatility_lowest: u64,
    pub volatility_highest: u64,
    pub approved: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, PartialEq, Eq, InitSpace)]
pub enum ChangeAction {
    SetAdmin(Pubkey),
    SetGuardian(Pubkey),
    SetCouncil(Pubkey),
    SetListingSigner(Pubkey),
    SetVolatilityPublisher(Pubkey),
    ListFeed(FeedListing),
    UpdateFeed(FeedUpdate),
    SetVenue {
        #[max_len(16)]
        name: String,
        approved: bool,
    },
    SetCategory {
        #[max_len(32)]
        name: String,
        approved: bool,
    },
    ApproveRelayer(Pubkey),
    RemoveRelayer(Pubkey),
    ApproveResolver(Pubkey),
    RemoveResolver(Pubkey),
    UpgradeProgram { buffer: Pubkey },
}

impl ChangeAction {
    pub fn guardian_can_cancel(&self) -> bool {
        !matches!(self, ChangeAction::RemoveRelayer(_))
    }
}

#[account]
#[derive(InitSpace)]
pub struct Change {
    pub id: u64,
    pub action: ChangeAction,
    pub queued_at: i64,
    pub ready_at: i64,
    pub cancellable: bool,
    pub bump: u8,
}

impl Change {
    pub const SEED: &'static [u8] = b"change";

    pub fn delay(requeue: bool) -> i64 {
        if requeue {
            DURATIONS.guardian_requeue
        } else {
            DURATIONS.timelock
        }
    }
}
