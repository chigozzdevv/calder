pub mod cut;
pub mod decide;
pub mod post;
pub mod void;

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};

use crate::state::Protocol;

pub(crate) fn pay_from_bonds<'info>(
    token_program: &AccountInfo<'info>,
    protocol: &Account<'info, Protocol>,
    bond_tokens: &AccountInfo<'info>,
    destination: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let bump = [protocol.bump];
    let seeds: &[&[u8]] = &[Protocol::SEED, &bump];
    let accounts = Transfer { from: bond_tokens.clone(), to: destination.clone(), authority: protocol.to_account_info() };
    token::transfer(CpiContext::new_with_signer(token_program.clone(), accounts, &[seeds]), amount)
}
