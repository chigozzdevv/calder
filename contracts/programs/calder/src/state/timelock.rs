use anchor_lang::prelude::*;

use super::feed::{AssetClass, TradingSchedule};
use crate::constants::{Tier, DURATIONS};

/// A feed as it is added to the registry (section 6.3).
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

/// A change to a listed feed's registry terms. Its σ and typical daily move change only through
/// the volatility publisher, within their limits.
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

/// Every change that runs only through the admin timelock (section 17.1).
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
    /// Upgrades the program from a buffer through the upgradeable loader, whose upgrade
    /// authority is the protocol account.
    UpgradeProgram { buffer: Pubkey },
}

impl ChangeAction {
    /// The guardian can't cancel a queued removal of a relayer key (section 17.1).
    pub fn guardian_can_cancel(&self) -> bool {
        !matches!(self, ChangeAction::RemoveRelayer(_))
    }
}

/// A queued change (section 17.1). Seeds: ["change", id]. Public for its whole delay; the guardian
/// can cancel it before it runs unless `cancellable` is off. The account closes when the change
/// runs or is cancelled.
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

    /// The delay a change waits: the timelock, or the re-queue delay for a guardian-seat change
    /// the guardian cancelled once, which it can't cancel again.
    pub fn delay(requeue: bool) -> i64 {
        if requeue {
            DURATIONS.guardian_requeue
        } else {
            DURATIONS.timelock
        }
    }
}
