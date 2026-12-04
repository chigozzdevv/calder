use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use super::bond::post_bond;
use crate::errors::CalderError;
use crate::events::BondPosted;
use crate::state::{Bond, BondRole, Relayer, Resolver, Vault};

/// The first bond must be at least the larger of 25,000 USDC or 0.5% of the vault (section 9.7).
fn check_first_bond(vault: &Vault, amount: u64) -> Result<()> {
    let required = Bond::required(vault.value(Clock::get()?.unix_timestamp)?)?;
    require!(u128::from(amount) >= required, CalderError::InvalidAmount);
    Ok(())
}

#[derive(Accounts)]
pub struct RegisterRelayer<'info> {
    pub relayer_key: Signer<'info>,
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Relayer::SEED, relayer_key.key().as_ref()], bump = relayer.bump)]
    pub relayer: Account<'info, Relayer>,
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Bond::INIT_SPACE,
        seeds = [Bond::SEED, Bond::role_seed(BondRole::Relayer), relayer_key.key().as_ref()],
        bump
    )]
    pub bond: Account<'info, Bond>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 9.4 and 16: a relayer key the registry approved, and the guardian hasn't suspended,
/// signs its registration and posts its bond from the owner's USDC.
pub fn register_relayer(ctx: Context<RegisterRelayer>, amount: u64) -> Result<()> {
    require!(ctx.accounts.relayer.valid(), CalderError::Unauthorized);
    let bump = ctx.bumps.bond;
    let accounts = ctx.accounts;
    check_first_bond(&accounts.vault, amount)?;
    post_bond(&accounts.token_program, &accounts.owner, &accounts.owner_usdc, &accounts.bond_tokens, amount)?;
    let key = accounts.relayer_key.key();
    let owner = accounts.owner.key();
    accounts.bond.set_inner(Bond { role: BondRole::Relayer, key, owner, amount, cut: 0, bump });
    emit!(BondPosted { key, role: BondRole::Relayer, amount, total: amount });
    Ok(())
}

#[derive(Accounts)]
pub struct RegisterResolver<'info> {
    pub resolver_key: Signer<'info>,
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Resolver::SEED, resolver_key.key().as_ref()], bump = resolver.bump)]
    pub resolver: Account<'info, Resolver>,
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Bond::INIT_SPACE,
        seeds = [Bond::SEED, Bond::role_seed(BondRole::Resolver), resolver_key.key().as_ref()],
        bump
    )]
    pub bond: Account<'info, Bond>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 9.7 and 16: a resolver key the registry approved signs its registration and posts its
/// bond from the owner's USDC.
pub fn register_resolver(ctx: Context<RegisterResolver>, amount: u64) -> Result<()> {
    require!(ctx.accounts.resolver.approved, CalderError::Unauthorized);
    let bump = ctx.bumps.bond;
    let accounts = ctx.accounts;
    check_first_bond(&accounts.vault, amount)?;
    post_bond(&accounts.token_program, &accounts.owner, &accounts.owner_usdc, &accounts.bond_tokens, amount)?;
    let key = accounts.resolver_key.key();
    let owner = accounts.owner.key();
    accounts.bond.set_inner(Bond { role: BondRole::Resolver, key, owner, amount, cut: 0, bump });
    emit!(BondPosted { key, role: BondRole::Resolver, amount, total: amount });
    Ok(())
}
