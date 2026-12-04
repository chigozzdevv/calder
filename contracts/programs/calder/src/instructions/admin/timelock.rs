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

/// Section 17.1: the admin multisig queues a role, registry or upgrade change, public for the
/// network's timelock. A guardian-seat change the guardian cancelled is queued once more with the
/// re-queue delay, and the guardian can't cancel that second queue. The guardian can't cancel a
/// queued removal of a relayer key.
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
    /// CHECK: the admin, which paid for the change and gets its rent back.
    #[account(mut, address = protocol.admin @ CalderError::InvalidAccount)]
    pub admin: UncheckedAccount<'info>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
}

/// Section 17.1: the guardian cancels a queued change before it runs, within its limits.
pub fn cancel_change(ctx: Context<CancelChange>) -> Result<()> {
    let change = &ctx.accounts.change;
    require!(change.cancellable, CalderError::Unauthorized);
    if let ChangeAction::SetGuardian(guardian) = &change.action {
        ctx.accounts.protocol.cancelled_guardian = Some(*guardian);
    }
    emit!(ChangeCancelled { change: change.key(), id: change.id });
    Ok(())
}

/// Checks that a queued change's delay is over and records that it runs. Every execution is
/// signed by the admin, and its `close = admin` constraint removes the change.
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
    /// CHECK: this program, upgraded in place by the loader.
    #[account(mut, address = crate::ID @ CalderError::InvalidAccount)]
    pub program: UncheckedAccount<'info>,
    /// CHECK: this program's data account; the loader checks it against the program.
    #[account(mut)]
    pub program_data: UncheckedAccount<'info>,
    /// CHECK: the buffer the change names, checked in the handler; the loader requires its
    /// authority to be the protocol account.
    #[account(mut)]
    pub buffer: UncheckedAccount<'info>,
    pub rent: Sysvar<'info, Rent>,
    pub clock: Sysvar<'info, Clock>,
    /// CHECK: the upgradeable loader.
    #[account(address = bpf_loader_upgradeable::ID @ CalderError::InvalidAccount)]
    pub loader: UncheckedAccount<'info>,
}

/// Section 17.1: a program upgrade runs only through the timelock. The protocol account is the
/// program's upgrade authority, and the buffer's rent goes to the admin.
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
