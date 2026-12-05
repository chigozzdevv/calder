use anchor_lang::prelude::*;

use crate::errors::CalderError;
use crate::events::{ResultPosted, VenueChangePosted};
use crate::state::{Bond, BondRole, EventMarket, EventPhase, EventResult, PostedResult, Resolver, Vault};

#[derive(Accounts)]
pub struct ResolverPost<'info> {
    pub resolver_key: Signer<'info>,
    #[account(seeds = [Resolver::SEED, resolver_key.key().as_ref()], bump = resolver.bump)]
    pub resolver: Account<'info, Resolver>,
    #[account(
        seeds = [Bond::SEED, Bond::role_seed(BondRole::Resolver), resolver_key.key().as_ref()],
        bump = bond.bump
    )]
    pub bond: Account<'info, Bond>,
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub market: Box<Account<'info, EventMarket>>,
}

fn require_bonded_resolver(accounts: &ResolverPost, now: i64) -> Result<()> {
    require!(accounts.resolver.approved, CalderError::Unauthorized);
    let required = Bond::required(accounts.vault.value(now)?)?;
    require!(u128::from(accounts.bond.amount) >= required, CalderError::Unauthorized);
    Ok(())
}

pub fn post_result(ctx: Context<ResolverPost>, result: EventResult) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require_bonded_resolver(accounts, now)?;
    require!(result.is_valid(), CalderError::InvalidAmount);
    let market = &mut accounts.market;
    require!(market.phase == EventPhase::Listed && now >= market.closes_at, CalderError::WrongPhase);
    let poster = accounts.resolver_key.key();
    market.posted = Some(PostedResult { result, posted_at: now, poster });
    market.phase = EventPhase::Posted;
    emit!(ResultPosted { market: market.key(), poster, result, by_council: false });
    Ok(())
}

pub fn post_venue_change(ctx: Context<ResolverPost>, venue_closes_at: Option<i64>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require_bonded_resolver(accounts, now)?;
    let market = &mut accounts.market;
    require!(market.phase == EventPhase::Listed, CalderError::WrongPhase);
    market.venue_changed = true;
    if let Some(closes_at) = venue_closes_at {
        market.venue_closes_at = closes_at;
        market.closes_at = market.closes_at.min(closes_at);
    }
    emit!(VenueChangePosted {
        market: market.key(),
        resolver: accounts.resolver_key.key(),
        venue_closes_at: market.venue_closes_at,
        closes_at: market.closes_at,
    });
    Ok(())
}
