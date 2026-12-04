use anchor_lang::prelude::*;

use crate::constants::DURATIONS;
use crate::errors::CalderError;
use crate::events::ResultPosted;
use crate::instructions::apps::tags::Groups;
use crate::instructions::keeper::settle::{settle_event, Books};
use crate::state::{App, Backing, EventMarket, EventPhase, EventResult, PostedResult, Protocol, SharedReserve, Vault};

#[derive(Accounts)]
pub struct CouncilPostResult<'info> {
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

/// Sections 9.7 and 17.1: when no resolver has posted a result within the network's council-post
/// delay of the venue's close (7 days on mainnet), the council posts the venue's final result. The
/// council is also who decides disputes, so its post opens no dispute window: the market settles
/// on it at once, or is voided when the venue voided it. NotTriggered before the delay is over. The
/// remaining accounts are the market's claim book groups, as for `settle_event_market`.
pub fn council_post_result<'info>(
    ctx: Context<'_, '_, '_, 'info, CouncilPostResult<'info>>,
    result: EventResult,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    require!(result.is_valid(), CalderError::InvalidAmount);
    let market = &mut accounts.market;
    require!(market.phase == EventPhase::Listed, CalderError::WrongPhase);
    let due = market.venue_closes_at.checked_add(DURATIONS.council_result_after).ok_or(CalderError::MathOverflow)?;
    require!(now >= due, CalderError::NotTriggered);
    let poster = accounts.council.key();
    market.posted = Some(PostedResult { result, posted_at: now, poster });
    emit!(ResultPosted { market: market.key(), poster, result, by_council: true });

    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let mut books = Books {
        app: &mut accounts.app,
        backing: &mut accounts.backing,
        vault: &mut accounts.vault,
        reserve: &mut accounts.shared_reserve,
    };
    settle_event(market, &mut books, &mut groups, result, now)
}
