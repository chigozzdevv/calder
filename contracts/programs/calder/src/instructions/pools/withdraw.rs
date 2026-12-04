use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::DURATIONS;
use crate::errors::CalderError;
use crate::events::{WithdrawalCancelled, WithdrawalRequested};
use crate::state::{Backing, Vault, WithdrawalRequest};

#[derive(Accounts)]
pub struct RequestWithdrawal<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, token::mint = vault.share_mint, token::authority = owner)]
    pub owner_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.locked_shares @ CalderError::InvalidAccount)]
    pub locked_shares: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = owner,
        space = 8 + WithdrawalRequest::INIT_SPACE,
        seeds = [WithdrawalRequest::SEED, vault.key().as_ref(), vault.queue.next_id.to_le_bytes().as_ref()],
        bump
    )]
    pub request: Box<Account<'info, WithdrawalRequest>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 14.1: locks vault shares in a queued request, paid at the share price when it is paid,
/// once the LP withdrawal wait is over, and only if it would get at least `min_amount` USDC.
pub fn request_withdrawal(ctx: Context<RequestWithdrawal>, shares: u64, min_amount: Option<u64>) -> Result<()> {
    require!(shares > 0 && ctx.accounts.owner_shares.amount >= shares, CalderError::InvalidAmount);
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.request;
    let accounts = ctx.accounts;
    lock(&accounts.token_program, &accounts.owner, &accounts.owner_shares, &accounts.locked_shares, shares)?;
    let request = WithdrawalRequest {
        pool: accounts.vault.key(),
        id: accounts.vault.queue.push()?,
        owner: accounts.owner.key(),
        amount: shares,
        requested_at: now,
        ready_at: ready_at(now, DURATIONS.lp_withdrawal_wait)?,
        min_amount,
        bump,
    };
    queue(&mut accounts.request, request)
}

#[derive(Accounts)]
pub struct RequestBackingWithdrawal<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut, token::mint = backing.mint, token::authority = owner)]
    pub owner_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = backing.locked_tokens @ CalderError::InvalidAccount)]
    pub locked_backing: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = owner,
        space = 8 + WithdrawalRequest::INIT_SPACE,
        seeds = [WithdrawalRequest::SEED, backing.key().as_ref(), backing.queue.next_id.to_le_bytes().as_ref()],
        bump
    )]
    pub request: Box<Account<'info, WithdrawalRequest>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 14.2: locks backing tokens in a queued request, after the backing withdrawal wait and
/// only from backing not used by the app's open covers.
pub fn request_backing_withdrawal(ctx: Context<RequestBackingWithdrawal>, tokens: u64, min_amount: Option<u64>) -> Result<()> {
    require!(tokens > 0 && ctx.accounts.owner_tokens.amount >= tokens, CalderError::InvalidAmount);
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.request;
    let accounts = ctx.accounts;
    lock(&accounts.token_program, &accounts.owner, &accounts.owner_tokens, &accounts.locked_backing, tokens)?;
    let request = WithdrawalRequest {
        pool: accounts.backing.key(),
        id: accounts.backing.queue.push()?,
        owner: accounts.owner.key(),
        amount: tokens,
        requested_at: now,
        ready_at: ready_at(now, DURATIONS.backing_withdrawal_wait)?,
        min_amount,
        bump,
    };
    queue(&mut accounts.request, request)
}

#[derive(Accounts)]
pub struct CancelWithdrawal<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        mut,
        close = owner,
        constraint = request.owner == owner.key() @ CalderError::NotOwner,
        constraint = request.pool == vault.key() @ CalderError::InvalidAccount
    )]
    pub request: Box<Account<'info, WithdrawalRequest>>,
    #[account(mut, address = vault.locked_shares @ CalderError::InvalidAccount)]
    pub locked_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.share_mint)]
    pub owner_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.1: the owner cancels a queued request and its shares are unlocked.
pub fn cancel_withdrawal(ctx: Context<CancelWithdrawal>) -> Result<()> {
    let accounts = ctx.accounts;
    let bump = [accounts.vault.bump];
    let seeds: &[&[u8]] = &[Vault::SEED, &bump];
    let unlocking = Transfer {
        from: accounts.locked_shares.to_account_info(),
        to: accounts.owner_shares.to_account_info(),
        authority: accounts.vault.to_account_info(),
    };
    let program = accounts.token_program.to_account_info();
    token::transfer(CpiContext::new_with_signer(program, unlocking, &[seeds]), accounts.request.amount)?;
    accounts.vault.queue.release()?;
    emit!(WithdrawalCancelled { pool: accounts.vault.key(), request: accounts.request.key() });
    Ok(())
}

#[derive(Accounts)]
pub struct CancelBackingWithdrawal<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(
        mut,
        close = owner,
        constraint = request.owner == owner.key() @ CalderError::NotOwner,
        constraint = request.pool == backing.key() @ CalderError::InvalidAccount
    )]
    pub request: Box<Account<'info, WithdrawalRequest>>,
    #[account(mut, address = backing.locked_tokens @ CalderError::InvalidAccount)]
    pub locked_backing: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = backing.mint)]
    pub owner_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.2: the owner cancels a queued backing request and its tokens are unlocked.
pub fn cancel_backing_withdrawal(ctx: Context<CancelBackingWithdrawal>) -> Result<()> {
    let accounts = ctx.accounts;
    let app = accounts.backing.app;
    let bump = [accounts.backing.bump];
    let seeds: &[&[u8]] = &[Backing::SEED, app.as_ref(), &bump];
    let unlocking = Transfer {
        from: accounts.locked_backing.to_account_info(),
        to: accounts.owner_tokens.to_account_info(),
        authority: accounts.backing.to_account_info(),
    };
    let program = accounts.token_program.to_account_info();
    token::transfer(CpiContext::new_with_signer(program, unlocking, &[seeds]), accounts.request.amount)?;
    accounts.backing.queue.release()?;
    emit!(WithdrawalCancelled { pool: accounts.backing.key(), request: accounts.request.key() });
    Ok(())
}

fn lock<'info>(
    token_program: &Program<'info, Token>,
    owner: &Signer<'info>,
    from: &Account<'info, TokenAccount>,
    locked: &Account<'info, TokenAccount>,
    amount: u64,
) -> Result<()> {
    let locking = Transfer { from: from.to_account_info(), to: locked.to_account_info(), authority: owner.to_account_info() };
    token::transfer(CpiContext::new(token_program.to_account_info(), locking), amount)
}

fn ready_at(now: i64, wait: i64) -> Result<i64> {
    Ok(now.checked_add(wait).ok_or(CalderError::MathOverflow)?)
}

fn queue(account: &mut Account<'_, WithdrawalRequest>, request: WithdrawalRequest) -> Result<()> {
    emit!(WithdrawalRequested {
        pool: request.pool,
        request: account.key(),
        owner: request.owner,
        shares: request.amount,
        ready_at: request.ready_at,
        min_amount: request.min_amount,
    });
    account.set_inner(request);
    Ok(())
}
