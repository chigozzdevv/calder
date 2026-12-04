use anchor_lang::prelude::*;

use crate::errors::CalderError;
use crate::events::{PauseSet, RelayerSuspended};
use crate::state::{Protocol, Relayer};

#[derive(Accounts)]
pub struct SetPause<'info> {
    pub guardian: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump, has_one = guardian @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
}

/// Section 17.1: the guardian's emergency pause. While it is on, binds and renewals are refused
/// with Paused; it never moves funds.
pub fn set_pause(ctx: Context<SetPause>, paused: bool) -> Result<()> {
    ctx.accounts.protocol.paused = paused;
    emit!(PauseSet { paused });
    Ok(())
}

#[derive(Accounts)]
pub struct SuspendRelayer<'info> {
    pub guardian: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = guardian @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut)]
    pub relayer: Account<'info, Relayer>,
}

/// Section 17.1: the guardian suspends an approved relayer key at once, without the timelock. The
/// key is never valid again; only its timelocked removal ends the suspension.
pub fn suspend_relayer(ctx: Context<SuspendRelayer>) -> Result<()> {
    let relayer = &mut ctx.accounts.relayer;
    require!(relayer.valid(), CalderError::InvalidAccount);
    relayer.suspended = true;
    relayer.suspended_at = Some(Clock::get()?.unix_timestamp);
    emit!(RelayerSuspended { key: relayer.key });
    Ok(())
}
