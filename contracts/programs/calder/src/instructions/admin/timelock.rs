use anchor_lang::prelude::*;
use anchor_lang::solana_program::bpf_loader_upgradeable;
use anchor_lang::solana_program::program::invoke_signed;

use super::feeds::{validate_feed_listing, validate_feed_update};
use crate::errors::CalderError;
use crate::events::{ChangeCancelled, ChangeExecuted, ChangeQueued};
use crate::state::{Category, Change, ChangeAction, Protocol, Venue};

#[derive(Accounts)]
pub struct QueueChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(
        init,
        payer = admin,
        space = 8 + Change::INIT_SPACE,
        seeds = [Change::SEED, protocol.changes.to_le_bytes().as_ref()],
        bump
    )]
    pub change: Box<Account<'info, Change>>,
    pub system_program: Program<'info, System>,
}

pub fn queue_change(ctx: Context<QueueChange>, action: ChangeAction) -> Result<()> {
    validate(&action)?;
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.change;
    let protocol = &mut ctx.accounts.protocol;
    let requeue = matches!(&action, ChangeAction::SetGuardian(guardian) if protocol.cancelled_guardian == Some(*guardian));
    if requeue {
        protocol.cancelled_guardian = None;
    }
    let id = protocol.changes;
    protocol.changes = id.checked_add(1).ok_or(CalderError::MathOverflow)?;
    let ready_at = now.checked_add(Change::delay(requeue)).ok_or(CalderError::MathOverflow)?;
    let cancellable = !requeue && action.guardian_can_cancel();
    let change = &mut ctx.accounts.change;
    change.set_inner(Change { id, action, queued_at: now, ready_at, cancellable, bump });
    emit!(ChangeQueued { change: change.key(), id, ready_at, cancellable });
    Ok(())
}

fn validate(action: &ChangeAction) -> Result<()> {
    match action {
        ChangeAction::SetAdmin(key)
        | ChangeAction::SetGuardian(key)
        | ChangeAction::SetCouncil(key)
        | ChangeAction::SetListingSigner(key)
        | ChangeAction::SetVolatilityPublisher(key)
        | ChangeAction::ApproveRelayer(key)
        | ChangeAction::RemoveRelayer(key)
        | ChangeAction::ApproveResolver(key)
        | ChangeAction::RemoveResolver(key)
        | ChangeAction::UpgradeProgram { buffer: key } => {
            require_keys_neq!(*key, Pubkey::default(), CalderError::InvalidAccount);
            Ok(())
        }
        ChangeAction::ListFeed(listing) => validate_feed_listing(listing),
        ChangeAction::UpdateFeed(update) => validate_feed_update(update),
        ChangeAction::SetVenue { name, .. } => {
            require!(!name.is_empty() && name.len() <= Venue::MAX_NAME_LEN, CalderError::InvalidAmount);
            Ok(())
        }
        ChangeAction::SetCategory { name, .. } => {
            require!(!name.is_empty() && name.len() <= Category::MAX_NAME_LEN, CalderError::InvalidAmount);
            Ok(())
        }
    }
}

#[derive(Accounts)]
pub struct CancelChange<'info> {
    pub guardian: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump, has_one = guardian @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    /// CHECK: Address constrained to the admin receiving rent.
    #[account(mut, address = protocol.admin @ CalderError::InvalidAccount)]
    pub admin: UncheckedAccount<'info>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
}

pub fn cancel_change(ctx: Context<CancelChange>) -> Result<()> {
    let change = &ctx.accounts.change;
    require!(change.cancellable, CalderError::Unauthorized);
    if let ChangeAction::SetGuardian(guardian) = &change.action {
        ctx.accounts.protocol.cancelled_guardian = Some(*guardian);
    }
    emit!(ChangeCancelled { change: change.key(), id: change.id });
    Ok(())
}

pub(crate) fn run(change: &Account<'_, Change>, now: i64) -> Result<()> {
    require!(now >= change.ready_at, CalderError::ChangeNotReady);
    emit!(ChangeExecuted { change: change.key(), id: change.id });
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteUpgrade<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    /// CHECK: Address constrained to the Calder program.
    #[account(mut, address = crate::ID @ CalderError::InvalidAccount)]
    pub program: UncheckedAccount<'info>,
    /// CHECK: The upgradeable loader checks the program data account.
    #[account(mut)]
    pub program_data: UncheckedAccount<'info>,
    /// CHECK: The handler checks the queued buffer and the loader checks its authority.
    #[account(mut)]
    pub buffer: UncheckedAccount<'info>,
    pub rent: Sysvar<'info, Rent>,
    pub clock: Sysvar<'info, Clock>,
    /// CHECK: Address constrained to the upgradeable loader.
    #[account(address = bpf_loader_upgradeable::ID @ CalderError::InvalidAccount)]
    pub loader: UncheckedAccount<'info>,
}

pub fn execute_upgrade(ctx: Context<ExecuteUpgrade>) -> Result<()> {
    let accounts = &ctx.accounts;
    let ChangeAction::UpgradeProgram { buffer } = &accounts.change.action else {
        return err!(CalderError::InvalidAccount);
    };
    require_keys_eq!(accounts.buffer.key(), *buffer, CalderError::InvalidAccount);
    run(&accounts.change, accounts.clock.unix_timestamp)?;
    let upgrade = bpf_loader_upgradeable::upgrade(&crate::ID, buffer, &accounts.protocol.key(), &accounts.admin.key());
    invoke_signed(
        &upgrade,
        &[
            accounts.program_data.to_account_info(),
            accounts.program.to_account_info(),
            accounts.buffer.to_account_info(),
            accounts.admin.to_account_info(),
            accounts.rent.to_account_info(),
            accounts.clock.to_account_info(),
            accounts.protocol.to_account_info(),
            accounts.loader.to_account_info(),
        ],
        &[&[Protocol::SEED, &[accounts.protocol.bump]]],
    )?;
    Ok(())
}

#[derive(Accounts)]
pub struct CloseUpgradeBuffer<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    /// CHECK: The handler checks the loader owner and protocol PDA authority.
    #[account(mut)]
    pub buffer: UncheckedAccount<'info>,
    /// CHECK: Address constrained to the upgradeable loader.
    #[account(address = bpf_loader_upgradeable::ID @ CalderError::InvalidAccount)]
    pub loader: UncheckedAccount<'info>,
}

pub fn close_upgrade_buffer(ctx: Context<CloseUpgradeBuffer>) -> Result<()> {
    let buffer = &ctx.accounts.buffer;
    let protocol = &ctx.accounts.protocol;
    require_keys_eq!(*buffer.owner, bpf_loader_upgradeable::ID, CalderError::InvalidAccount);
    let data = buffer.try_borrow_data()?;
    require!(data.len() >= 37, CalderError::InvalidAccount);
    require!(u32::from_le_bytes(data[..4].try_into().unwrap()) == 1, CalderError::InvalidAccount);
    require!(data[4] == 1, CalderError::InvalidAccount);
    require!(data[5..37] == protocol.key().to_bytes(), CalderError::InvalidAccount);
    drop(data);

    let close = bpf_loader_upgradeable::close(&buffer.key(), &ctx.accounts.admin.key(), &protocol.key());
    invoke_signed(
        &close,
        &[
            buffer.to_account_info(),
            ctx.accounts.admin.to_account_info(),
            protocol.to_account_info(),
            ctx.accounts.loader.to_account_info(),
        ],
        &[&[Protocol::SEED, &[protocol.bump]]],
    )?;
    Ok(())
}
