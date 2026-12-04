use anchor_lang::prelude::*;

use super::feed::AssetClass;
use crate::math::risk::{GroupKey, StrikeClaims};

/// One group of the claim book (section 8.6): an asset class, or a correlation tag group. Its
/// units are perfectly correlated, so its deviation is the sum of theirs. Seeds:
/// ["group", kind, id] from `GroupKey::seeds`. When tags merge groups (section 9.3), the group with
/// the larger key moves its deviation into the one with the smaller key and points to it.
#[account]
#[derive(InitSpace)]
pub struct RiskGroup {
    pub key: GroupKey,
    pub deviation: u128,
    pub units: u32,
    pub merged_into: Option<GroupKey>,
    /// For a tag's own group, merged or not: the LP allocation of every event market carrying the
    /// tag, across every app, for the tag cap and the event exposure spread (sections 9.4 and 11.3).
    pub lp_allocation: u64,
    pub bump: u8,
}

impl RiskGroup {
    pub const SEED: &'static [u8] = b"group";
}

impl GroupKey {
    /// The two seeds after "group": the kind (0 for an asset class, 1 for a tag) and a 32-byte id.
    pub fn seeds(&self) -> ([u8; 1], [u8; 32]) {
        match self {
            GroupKey::AssetClass(class) => {
                let mut id = [0u8; 32];
                id[0] = *class as u8;
                ([0], id)
            }
            GroupKey::Tag(tag) => ([1], *tag),
        }
    }

    /// The group a market merged in now belongs to: the smaller of two keys.
    pub fn merge(self, other: GroupKey) -> (GroupKey, GroupKey) {
        if self <= other {
            (self, other)
        } else {
            (other, self)
        }
    }
}

/// Every binary on one feed with one expiry, across every app: one unit of the claim book whose
/// payouts combine exactly (sections 8.6 and 8.7). Every strike's odds are refreshed together from
/// one Pyth price and σ. Seeds: ["unit", feed, expires_at].
#[account]
#[derive(InitSpace)]
pub struct BinaryUnit {
    pub feed: Pubkey,
    pub expires_at: i64,
    pub asset_class: AssetClass,
    /// Sorted by strike, no repeats.
    #[max_len(8)]
    pub strikes: Vec<StrikeClaims>,
    pub markets: u32,
    /// The Pyth price, its publish time and the σ the odds were last computed from.
    pub price: u64,
    pub priced_at: i64,
    pub volatility: u64,
    pub mean: u128,
    pub variance: u128,
    pub deviation: u128,
    pub bump: u8,
}

impl BinaryUnit {
    pub const SEED: &'static [u8] = b"unit";
    /// Bounded so one transaction can refresh every strike's odds within the compute limit.
    pub const MAX_STRIKES: usize = 8;
}
