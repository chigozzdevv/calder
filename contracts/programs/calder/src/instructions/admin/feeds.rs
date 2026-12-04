use anchor_lang::prelude::*;

use super::timelock::run;
use crate::constants::Tier;
use crate::errors::CalderError;
use crate::math::netting::FeedNetting;
use crate::state::{Change, ChangeAction, Feed, FeedListing, FeedUpdate, Protocol, TradingSchedule, Volatility};

/// The registry terms a feed listing and a feed update share (sections 6.3, 7.1, 8.3 and 10.2).
fn validate_terms(tier: Tier, schedule: &TradingSchedule, feed_net_cap_bps: u64, lowest: u64, highest: u64) -> Result<()> {
    require!(schedule.is_valid() && !schedule.sessions.is_empty(), CalderError::InvalidAmount);
    require!(
        feed_net_cap_bps > 0 && u128::from(feed_net_cap_bps) <= tier.limits().feed_net_cap_max_bps,
        CalderError::InvalidAmount
    );
    require!(lowest > 0 && lowest <= highest, CalderError::InvalidAmount);
    Ok(())
}

pub(crate) fn validate_feed_listing(listing: &FeedListing) -> Result<()> {
    require!(listing.pyth_feed_id != [0u8; 32], CalderError::InvalidAccount);
    require!(!listing.symbol.is_empty() && listing.symbol.len() <= Feed::MAX_SYMBOL_LEN, CalderError::InvalidAmount);
    require!(listing.typical_daily_move_bps > 0, CalderError::InvalidAmount);
    validate_terms(
        listing.tier,
        &listing.schedule,
        listing.feed_net_cap_bps,
        listing.volatility_lowest,
        listing.volatility_highest,
    )?;
    require!(
        listing.volatility >= listing.volatility_lowest && listing.volatility <= listing.volatility_highest,
        CalderError::InvalidAmount
    );
    Ok(())
}

pub(crate) fn validate_feed_update(update: &FeedUpdate) -> Result<()> {
    validate_terms(update.tier, &update.schedule, update.feed_net_cap_bps, update.volatility_lowest, update.volatility_highest)
}

#[derive(Accounts)]
#[instruction(pyth_feed_id: [u8; 32])]
pub struct ExecuteFeedListing<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(init, payer = admin, space = 8 + Feed::INIT_SPACE, seeds = [Feed::SEED, pyth_feed_id.as_ref()], bump)]
    pub feed: Box<Account<'info, Feed>>,
    pub system_program: Program<'info, System>,
}

/// Section 6.3: adds a feed to the registry with its tier, schedule, typical daily move, feed net
/// cap and volatility bounds, after the timelock.
pub fn execute_feed_listing(ctx: Context<ExecuteFeedListing>, pyth_feed_id: [u8; 32]) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.feed;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let ChangeAction::ListFeed(listing) = &accounts.change.action else {
        return err!(CalderError::InvalidAccount);
    };
    require!(listing.pyth_feed_id == pyth_feed_id, CalderError::InvalidAccount);
    accounts.feed.set_inner(Feed {
        pyth_feed_id,
        symbol: listing.symbol.clone(),
        asset_class: listing.asset_class,
        tier: listing.tier,
        exponent: listing.exponent,
        approved: true,
        schedule: listing.schedule.clone(),
        typical_daily_move_bps: listing.typical_daily_move_bps,
        typical_daily_move_at: now,
        feed_net_cap_bps: listing.feed_net_cap_bps,
        volatility: Volatility::new(listing.volatility, listing.volatility_lowest, listing.volatility_highest, now),
        last_publish_time: 0,
        netting: FeedNetting::default(),
        net_worst_case: 0,
        long_size: 0,
        short_size: 0,
        binary_lp_allocation: 0,
        bump,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteFeedUpdate<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
}

/// Section 6.3: changes a listed feed's tier, schedule, feed net cap, volatility bounds or approval
/// for new markets, after the timelock. A σ outside the new bounds moves to the nearest bound.
pub fn execute_feed_update(ctx: Context<ExecuteFeedUpdate>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let ChangeAction::UpdateFeed(update) = &accounts.change.action else {
        return err!(CalderError::InvalidAccount);
    };
    let feed = &mut accounts.feed;
    require!(update.pyth_feed_id == feed.pyth_feed_id, CalderError::InvalidAccount);
    feed.tier = update.tier;
    feed.schedule = update.schedule.clone();
    feed.feed_net_cap_bps = update.feed_net_cap_bps;
    feed.approved = update.approved;
    feed.volatility.lowest_allowed = update.volatility_lowest;
    feed.volatility.highest_allowed = update.volatility_highest;
    let sigma = feed.volatility.sigma.clamp(update.volatility_lowest, update.volatility_highest);
    if sigma != feed.volatility.sigma {
        feed.volatility.record(now, sigma);
    }
    Ok(())
}
