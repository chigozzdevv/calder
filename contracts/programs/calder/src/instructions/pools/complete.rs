use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount};

use super::payout_for;
use crate::errors::CalderError;
use crate::events::{WithdrawalPaid, WithdrawalSkipped};
use crate::instructions::{close_account, load, pay_from_vault};
use crate::math::capacity::vault_reserves_refusal;
use crate::math::waterfall::reduce_only_after;
use crate::state::{App, Backing, SharedReserve, Vault, WithdrawalQueue, WithdrawalRequest};

/// What processing does with one ready request.
enum Decision {
    Pay(u64),
    /// Below its minimum: it keeps its place and the requests behind it are still tried.
    Skip(u64),
    /// Not payable from free capital: it and every request behind it wait.
    Hold,
}

/// Walks a pool's queue from its head in id order (section 14.1). The remaining accounts hold one
/// entry per id from the head: the request's address alone when it was paid or cancelled, or the
/// request, its owner and the owner's USDC token account when it is still queued. Every account is
/// writable. The walk stops at the first request whose wait isn't over, at the first one free
/// capital can't pay, or when the entries run out. Returns whether the queue moved.
fn process_queue<'info>(
    queue: &mut WithdrawalQueue,
    pool: Pubkey,
    usdc_mint: Pubkey,
    entries: &[AccountInfo<'info>],
    now: i64,
    mut settle: impl FnMut(&WithdrawalRequest, &AccountInfo<'info>) -> Result<Decision>,
) -> Result<bool> {
    let start = *queue;
    let mut entries = entries.iter();
    let mut id = queue.head;
    let mut head_held = false;
    while id < queue.next_id {
        let Some(entry) = entries.next() else { break };
        if entry.owner == &System::id() && entry.data_is_empty() {
            let (address, _) =
                Pubkey::find_program_address(&[WithdrawalRequest::SEED, pool.as_ref(), &id.to_le_bytes()], &crate::ID);
            require_keys_eq!(entry.key(), address, CalderError::InvalidAccount);
            if !head_held {
                queue.head = id + 1;
            }
            id += 1;
            continue;
        }
        let request = load::<WithdrawalRequest>(entry)?;
        require!(request.pool == pool && request.id == id, CalderError::InvalidAccount);
        let (Some(owner), Some(destination)) = (entries.next(), entries.next()) else {
            return err!(CalderError::InvalidAccount);
        };
        require_keys_eq!(owner.key(), request.owner, CalderError::InvalidAccount);
        let tokens = load::<TokenAccount>(destination)?;
        require!(tokens.mint == usdc_mint && tokens.owner == request.owner, CalderError::InvalidAccount);
        if now < request.ready_at {
            break;
        }
        match settle(&request, destination)? {
            Decision::Pay(amount) => {
                close_account(entry, owner)?;
                if !head_held {
                    queue.head = id + 1;
                }
                queue.release()?;
                emit!(WithdrawalPaid { pool, request: entry.key(), owner: request.owner, shares: request.amount, amount });
            }
            Decision::Skip(amount) => {
                head_held = true;
                emit!(WithdrawalSkipped { pool, request: entry.key(), amount });
            }
            Decision::Hold => break,
        }
        id += 1;
    }
    Ok(*queue != start)
}

fn below_minimum(request: &WithdrawalRequest, amount: u64) -> bool {
    request.min_amount.is_some_and(|minimum| amount < minimum)
}

fn burn<'info>(
    token_program: &Program<'info, Token>,
    mint: &Account<'info, Mint>,
    locked: &Account<'info, TokenAccount>,
    authority: AccountInfo<'info>,
    seeds: &[&[u8]],
    amount: u64,
) -> Result<()> {
    let burning = Burn { mint: mint.to_account_info(), from: locked.to_account_info(), authority };
    token::burn(CpiContext::new_with_signer(token_program.to_account_info(), burning, &[seeds]), amount)
}

/// Section 14.1: a request is paid only from free LP capital, outside every feed's net worst case
/// and the shared reserve counted at no less than the lock, so claim book top-ups come first while
/// the shared reserve holds less than the lock, and only if vault reserves stay at or below 50% of
/// the vault after it is paid.
fn vault_can_pay(vault: &Vault, shared_reserve: &SharedReserve, value: u128, amount: u64) -> Result<bool> {
    let reserves = vault.reserves(shared_reserve)?;
    let amount = u128::from(amount);
    if amount > u128::from(vault.lp_capital).saturating_sub(reserves) {
        return Ok(false);
    }
    match vault_reserves_refusal(reserves, value.saturating_sub(amount)) {
        Ok(()) => Ok(true),
        Err(CalderError::CapacityExceeded) => Ok(false),
        Err(error) => Err(error.into()),
    }
}

#[derive(Accounts)]
pub struct CompleteWithdrawals<'info> {
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.share_mint @ CalderError::InvalidAccount)]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = vault.locked_shares @ CalderError::InvalidAccount)]
    pub locked_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.1: permissionless processing of queued vault withdrawals, each paid at the share
/// price at payment time with stale markets at their largest possible loss (section 12.7).
pub fn complete_withdrawals<'info>(ctx: Context<'_, '_, '_, 'info, CompleteWithdrawals<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let mut queue = accounts.vault.queue;
    let pool = accounts.vault.key();
    let usdc_mint = accounts.vault.usdc_mint;
    let bump = [accounts.vault.bump];
    let seeds: &[&[u8]] = &[Vault::SEED, &bump];
    let moved = process_queue(&mut queue, pool, usdc_mint, ctx.remaining_accounts, now, |request, destination| {
        let value = accounts.vault.values(now)?.withdraw;
        let amount = payout_for(request.amount, accounts.share_mint.supply, value)?;
        if below_minimum(request, amount) {
            return Ok(Decision::Skip(amount));
        }
        if !vault_can_pay(&accounts.vault, &accounts.shared_reserve, value, amount)? {
            return Ok(Decision::Hold);
        }
        let authority = accounts.vault.to_account_info();
        burn(&accounts.token_program, &accounts.share_mint, &accounts.locked_shares, authority, seeds, request.amount)?;
        let program = accounts.token_program.to_account_info();
        pay_from_vault(&program, &accounts.vault, &accounts.vault_tokens.to_account_info(), destination, amount)?;
        accounts.share_mint.reload()?;
        accounts.vault.lp_capital = accounts.vault.lp_capital.checked_sub(amount).ok_or(CalderError::MathOverflow)?;
        Ok(Decision::Pay(amount))
    })?;
    accounts.vault.queue = queue;
    require!(moved, CalderError::WithdrawalNotReady);
    Ok(())
}

#[derive(Accounts)]
pub struct CompleteBackingWithdrawals<'info> {
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut, address = backing.mint @ CalderError::InvalidAccount)]
    pub backing_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = backing.locked_tokens @ CalderError::InvalidAccount)]
    pub locked_backing: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 14.2: permissionless processing of an app's queued backing withdrawals, each paid at the
/// backing token's share price at payment time and only from backing not used by the app's open
/// covers. Backing that falls to zero makes the app's markets reduce-only (section 11.4).
pub fn complete_backing_withdrawals<'info>(ctx: Context<'_, '_, '_, 'info, CompleteBackingWithdrawals<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let mut queue = accounts.backing.queue;
    let pool = accounts.backing.key();
    let usdc_mint = accounts.vault.usdc_mint;
    let app_key = accounts.app.key();
    let bump = [accounts.backing.bump];
    let seeds: &[&[u8]] = &[Backing::SEED, app_key.as_ref(), &bump];
    let moved = process_queue(&mut queue, pool, usdc_mint, ctx.remaining_accounts, now, |request, destination| {
        let value = accounts.backing.values(accounts.app.ledger.backing, now)?.withdraw;
        let amount = payout_for(request.amount, accounts.backing_mint.supply, value)?;
        if below_minimum(request, amount) {
            return Ok(Decision::Skip(amount));
        }
        let app = &accounts.app;
        if u128::from(amount) > app.ledger.backing.saturating_sub(app.capacity.backing_used) {
            return Ok(Decision::Hold);
        }
        let authority = accounts.backing.to_account_info();
        burn(&accounts.token_program, &accounts.backing_mint, &accounts.locked_backing, authority, seeds, request.amount)?;
        let program = accounts.token_program.to_account_info();
        pay_from_vault(&program, &accounts.vault, &accounts.vault_tokens.to_account_info(), destination, amount)?;
        accounts.backing_mint.reload()?;
        let app = &mut accounts.app;
        app.ledger.backing = app.ledger.backing.checked_sub(u128::from(amount)).ok_or(CalderError::MathOverflow)?;
        app.reduce_only = reduce_only_after(app.ledger.backing, app.reduce_only, app.on_starting_capacity());
        Ok(Decision::Pay(amount))
    })?;
    accounts.backing.queue = queue;
    require!(moved, CalderError::WithdrawalNotReady);
    Ok(())
}
