use anchor_lang::prelude::*;

use super::feed::AssetClass;
use crate::math::risk::{GroupKey, StrikeClaims};

#[account]
#[derive(InitSpace)]
pub struct RiskGroup {
    pub key: GroupKey,
    pub deviation: u128,
    pub units: u32,
    pub merged_into: Option<GroupKey>,
    pub lp_allocation: u64,
    pub bump: u8,
}

impl RiskGroup {
    pub const SEED: &'static [u8] = b"group";
}

impl GroupKey {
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

    pub fn merge(self, other: GroupKey) -> (GroupKey, GroupKey) {
        if self <= other {
            (self, other)
        } else {
            (other, self)
        }
    }
}

#[account]
#[derive(InitSpace)]
pub struct BinaryUnit {
    pub feed: Pubkey,
    pub expires_at: i64,
    pub asset_class: AssetClass,
    #[max_len(8)]
    pub strikes: Vec<StrikeClaims>,
    pub markets: u32,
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
    // Keep a refresh of every strike within one transaction’s compute budget.
    pub const MAX_STRIKES: usize = 8;
}
