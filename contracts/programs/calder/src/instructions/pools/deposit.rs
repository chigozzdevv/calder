use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use super::tokens_for_deposit;
use crate::errors::CalderError;
use crate::events::Deposited;
use crate::math::waterfall::reduce_only_after;
use crate::state::{App, Backing, SharedReserve, Vault};

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.share_mint @ CalderError::InvalidAccount)]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = share_mint)]
    pub owner_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.1: an LP deposit mints vault shares at the deposit share price, with stale markets at
/// their largest possible gain (section 12.7).
pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
    require!(amount > 0, CalderError::InvalidAmount);
    require!(ctx.accounts.owner_usdc.amount >= amount, CalderError::InsufficientFunds);
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let value = accounts.vault.values(now)?.deposit;
    let shares = tokens_for_deposit(amount, accounts.share_mint.supply, value)?;

    let payment = Transfer {
        from: accounts.owner_usdc.to_account_info(),
        to: accounts.vault_tokens.to_account_info(),
        authority: accounts.owner.to_account_info(),
    };
    token::transfer(CpiContext::new(accounts.token_program.to_account_info(), payment), amount)?;
    let bump = [accounts.vault.bump];
    let seeds: &[&[u8]] = &[Vault::SEED, &bump];
    let minting = MintTo {
        mint: accounts.share_mint.to_account_info(),
        to: accounts.owner_shares.to_account_info(),
        authority: accounts.vault.to_account_info(),
    };
    token::mint_to(CpiContext::new_with_signer(accounts.token_program.to_account_info(), minting, &[seeds]), shares)?;

    accounts.vault.lp_capital = accounts.vault.lp_capital.checked_add(amount).ok_or(CalderError::MathOverflow)?;
    emit!(Deposited { pool: accounts.vault.key(), owner: accounts.owner.key(), amount, shares });
    Ok(())
}

#[derive(Accounts)]
pub struct DepositBacking<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut, address = backing.mint @ CalderError::InvalidAccount)]
    pub backing_mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = backing_mint)]
    pub owner_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.2: a backer's deposit joins the app's backing and mints the app's backing token at
/// the deposit share price. The app leaves starting capacity for good, and new backing raises its
/// capacity at once (section 11.4).
pub fn deposit_backing(ctx: Context<DepositBacking>, amount: u64) -> Result<()> {
    require!(amount > 0, CalderError::InvalidAmount);
    require!(ctx.accounts.owner_usdc.amount >= amount, CalderError::InsufficientFunds);
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let value = accounts.backing.values(accounts.app.ledger.backing, now)?.deposit;
    let tokens = tokens_for_deposit(amount, accounts.backing_mint.supply, value)?;

    let payment = Transfer {
        from: accounts.owner_usdc.to_account_info(),
        to: accounts.vault_tokens.to_account_info(),
        authority: accounts.owner.to_account_info(),
    };
    token::transfer(CpiContext::new(accounts.token_program.to_account_info(), payment), amount)?;
    let app_key = accounts.app.key();
    let bump = [accounts.backing.bump];
    let seeds: &[&[u8]] = &[Backing::SEED, app_key.as_ref(), &bump];
    let minting = MintTo {
        mint: accounts.backing_mint.to_account_info(),
        to: accounts.owner_tokens.to_account_info(),
        authority: accounts.backing.to_account_info(),
    };
    token::mint_to(CpiContext::new_with_signer(accounts.token_program.to_account_info(), minting, &[seeds]), tokens)?;

    let app = &mut accounts.app;
    app.ledger.backing = app.ledger.backing.checked_add(u128::from(amount)).ok_or(CalderError::MathOverflow)?;
    app.backed = true;
    app.reduce_only = reduce_only_after(app.ledger.backing, app.reduce_only, false);
    emit!(Deposited { pool: accounts.backing.key(), owner: accounts.owner.key(), amount, shares: tokens });
    Ok(())
}
