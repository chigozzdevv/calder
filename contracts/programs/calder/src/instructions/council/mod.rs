//! The resolution council (sections 9.7 and 17.1): its own multisig, apart from the admin and the
//! guardian, and the only signer of these instructions (Protocol.council, Unauthorized otherwise).
//! It settles disputed markets on the venue's published result, posts results no resolver posted,
//! voids event markets and cuts bonds.

pub mod cut;
pub mod decide;
pub mod post;
pub mod void;

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};

use crate::state::Protocol;

/// Pays USDC out of the bond token account, signed by the protocol account that owns it.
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
