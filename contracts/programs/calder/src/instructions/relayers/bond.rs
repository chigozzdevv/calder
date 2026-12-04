use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::CalderError;
use crate::events::BondPosted;
use crate::state::Bond;

/// Moves bond USDC from the owner into the bond token account, apart from LP money.
pub(crate) fn post_bond<'info>(
    token_program: &Program<'info, Token>,
    owner: &Signer<'info>,
    owner_usdc: &Account<'info, TokenAccount>,
    bond_tokens: &Account<'info, TokenAccount>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, CalderError::InvalidAmount);
    require!(owner_usdc.amount >= amount, CalderError::InsufficientFunds);
    let posting = Transfer {
        from: owner_usdc.to_account_info(),
        to: bond_tokens.to_account_info(),
        authority: owner.to_account_info(),
    };
    token::transfer(CpiContext::new(token_program.to_account_info(), posting), amount)
}

#[derive(Accounts)]
pub struct AddBond<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CalderError::Unauthorized)]
    pub bond: Account<'info, Bond>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = bond_tokens.mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Sections 9.7 and 16: the wallet that posted a bond adds to it, for example to keep it at 0.5% of
/// a growing vault.
pub fn add_bond(ctx: Context<AddBond>, amount: u64) -> Result<()> {
    let accounts = ctx.accounts;
    post_bond(&accounts.token_program, &accounts.owner, &accounts.owner_usdc, &accounts.bond_tokens, amount)?;
    let bond = &mut accounts.bond;
    bond.amount = bond.amount.checked_add(amount).ok_or(CalderError::MathOverflow)?;
    emit!(BondPosted { key: bond.key, role: bond.role, amount, total: bond.amount });
    Ok(())
}
