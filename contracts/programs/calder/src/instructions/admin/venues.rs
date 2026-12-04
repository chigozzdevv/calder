use anchor_lang::prelude::*;

use super::timelock::run;
use crate::errors::CalderError;
use crate::state::{Category, Change, ChangeAction, Protocol, Relayer, Resolver, Venue};

#[derive(Accounts)]
#[instruction(name: String)]
pub struct ExecuteVenueChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Venue::INIT_SPACE,
        seeds = [Venue::SEED, name.as_bytes()],
        bump
    )]
    pub venue: Box<Account<'info, Venue>>,
    pub system_program: Program<'info, System>,
}

/// Section 6.4: approves or refuses a primary venue for event markets, after the timelock.
pub fn execute_venue_change(ctx: Context<ExecuteVenueChange>, name: String) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.venue;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let approved = match &accounts.change.action {
        ChangeAction::SetVenue { name: venue, approved } if *venue == name => *approved,
        _ => return err!(CalderError::InvalidAccount),
    };
    accounts.venue.set_inner(Venue { name, approved, bump });
    Ok(())
}

#[derive(Accounts)]
#[instruction(name: String)]
pub struct ExecuteCategoryChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Category::INIT_SPACE,
        seeds = [Category::SEED, name.as_bytes()],
        bump
    )]
    pub category: Box<Account<'info, Category>>,
    pub system_program: Program<'info, System>,
}

/// Section 9.2: approves or refuses an event category, after the timelock.
pub fn execute_category_change(ctx: Context<ExecuteCategoryChange>, name: String) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.category;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let approved = match &accounts.change.action {
        ChangeAction::SetCategory { name: category, approved } if *category == name => *approved,
        _ => return err!(CalderError::InvalidAccount),
    };
    accounts.category.set_inner(Category { name, approved, bump });
    Ok(())
}

#[derive(Accounts)]
#[instruction(relayer_key: Pubkey)]
pub struct ExecuteRelayerChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Relayer::INIT_SPACE,
        seeds = [Relayer::SEED, relayer_key.as_ref()],
        bump
    )]
    pub relayer: Box<Account<'info, Relayer>>,
    pub system_program: Program<'info, System>,
}

/// Sections 9.4 and 17.1: approves or removes a relayer key, after the timelock. A removal ends a
/// suspension; the record stays, so a key the guardian suspended can never be approved again.
pub fn execute_relayer_change(ctx: Context<ExecuteRelayerChange>, relayer_key: Pubkey) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.relayer;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let approved = match &accounts.change.action {
        ChangeAction::ApproveRelayer(key) if *key == relayer_key => true,
        ChangeAction::RemoveRelayer(key) if *key == relayer_key => false,
        _ => return err!(CalderError::InvalidAccount),
    };
    let relayer = &mut accounts.relayer;
    require!(!(approved && relayer.suspended), CalderError::Unauthorized);
    relayer.key = relayer_key;
    relayer.approved = approved;
    relayer.bump = bump;
    Ok(())
}

#[derive(Accounts)]
#[instruction(resolver_key: Pubkey)]
pub struct ExecuteResolverChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Resolver::INIT_SPACE,
        seeds = [Resolver::SEED, resolver_key.as_ref()],
        bump
    )]
    pub resolver: Box<Account<'info, Resolver>>,
    pub system_program: Program<'info, System>,
}

/// Section 9.7: approves or removes a resolver key, after the timelock.
pub fn execute_resolver_change(ctx: Context<ExecuteResolverChange>, resolver_key: Pubkey) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.resolver;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let approved = match &accounts.change.action {
        ChangeAction::ApproveResolver(key) if *key == resolver_key => true,
        ChangeAction::RemoveResolver(key) if *key == resolver_key => false,
        _ => return err!(CalderError::InvalidAccount),
    };
    accounts.resolver.set_inner(Resolver { key: resolver_key, approved, bump });
    Ok(())
}
