use anchor_lang::prelude::*;

use crate::constants::DURATIONS;
use crate::errors::CalderError;
use crate::instructions::apps::tags::Groups;
use crate::instructions::keeper::settle::{settle_event, Books};
use crate::state::{App, Backing, EventMarket, EventPhase, EventResult, Protocol, SharedReserve, Vault};

#[derive(Accounts)]
pub struct VoidEventMarket<'info> {
    pub council: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = council @ CalderError::Unauthorized)]
    pub protocol: Box<Account<'info, Protocol>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, EventMarket>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
}

/// Sections 9.5, 9.8 and 17.1: the council voids an event market whose venue changed its rules or
/// close time after listing, when it judges the change material, or one the venue hasn't resolved
/// within the network's void timeout of its close (60 days on mainnet). Claims are refunded at cost
/// from the market's held premiums. A posted result still in its dispute window is set aside; a
/// disputed market is decided instead. NotTriggered when neither condition holds. The remaining
/// accounts are the market's claim book groups, as for `settle_event_market`.
pub fn void_event_market<'info>(ctx: Context<'_, '_, '_, 'info, VoidEventMarket<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    let market = &accounts.market;
    require!(matches!(market.phase, EventPhase::Listed | EventPhase::Posted), CalderError::WrongPhase);
    let timeout = market.venue_closes_at.checked_add(DURATIONS.void_after).ok_or(CalderError::MathOverflow)?;
    let unresolved = market.phase == EventPhase::Listed && now >= timeout;
    require!(market.venue_changed || unresolved, CalderError::NotTriggered);

    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let mut books = Books {
        app: &mut accounts.app,
        backing: &mut accounts.backing,
        vault: &mut accounts.vault,
        reserve: &mut accounts.shared_reserve,
    };
    settle_event(&mut accounts.market, &mut books, &mut groups, EventResult::Void, now)
}
