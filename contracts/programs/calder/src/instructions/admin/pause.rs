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

pub fn suspend_relayer(ctx: Context<SuspendRelayer>) -> Result<()> {
    let relayer = &mut ctx.accounts.relayer;
    require!(relayer.valid(), CalderError::InvalidAccount);
    relayer.suspended = true;
    relayer.suspended_at = Some(Clock::get()?.unix_timestamp);
    emit!(RelayerSuspended { key: relayer.key });
    Ok(())
}
