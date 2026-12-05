use anchor_lang::prelude::*;

use crate::constants::{BOND_MIN, BOND_VAULT_BPS};
use crate::math::{bps_of_up, MathResult};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum BondRole {
    Relayer,
    Resolver,
}

#[account]
#[derive(InitSpace)]
pub struct Bond {
    pub role: BondRole,
    pub key: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub cut: u64,
    pub bump: u8,
}

impl Bond {
    pub const SEED: &'static [u8] = b"bond";
    pub const TOKENS_SEED: &'static [u8] = b"bond-tokens";

    pub fn role_seed(role: BondRole) -> &'static [u8] {
        match role {
            BondRole::Relayer => &[0],
            BondRole::Resolver => &[1],
        }
    }

    pub fn required(vault_value: u128) -> MathResult<u128> {
        Ok(BOND_MIN.max(bps_of_up(vault_value, BOND_VAULT_BPS)?))
    }
}
