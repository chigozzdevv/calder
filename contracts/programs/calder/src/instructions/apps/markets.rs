use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;

use super::tags::{tags_valid, Groups};
use crate::constants::MIN_BINARY_DURATION_SECONDS;
use crate::errors::CalderError;
use crate::events::MarketCreated;
use crate::instructions::{ed25519_signed, load, signed_message};
use crate::math::relay::RelayState;
use crate::math::risk::{max_move_limit_bps, perp_market_refusal, GroupKey, StrikeClaims};
use crate::math::Direction;
use crate::state::{
    App, AssetClass, BinaryMarket, BinaryUnit, Category, ClaimRisk, ClaimTotals, EventMarket, EventPhase, Feed, Mark,
    MarketCapacity, MarketKind, PerpMarket, PerpSide, Protocol, SharedReserve, Venue, MARKET_SEED,
};

/// A registry feed approved for new markets; any other account is refused with FeedNotApproved.
fn approved_feed(account: &AccountInfo) -> Result<Box<Feed>> {
    let feed = load::<Feed>(account).map_err(|_| error!(CalderError::FeedNotApproved))?;
    require!(feed.approved, CalderError::FeedNotApproved);
    Ok(Box::new(feed))
}

fn next_market_index(app: &mut App) -> Result<u64> {
    let index = app.markets;
    app.markets = index.checked_add(1).ok_or(CalderError::MathOverflow)?;
    Ok(index)
}

#[derive(Accounts)]
pub struct CreatePerpMarket<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CalderError::Unauthorized)]
    pub app: Box<Account<'info, App>>,
    /// CHECK: read in the handler, so an account outside the registry is refused with FeedNotApproved.
    pub feed: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + PerpMarket::INIT_SPACE,
        seeds = [MARKET_SEED, app.key().as_ref(), app.markets.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Box<Account<'info, PerpMarket>>,
    pub system_program: Program<'info, System>,
}

/// Section 6.5: a perp market on a registry feed, with max leverage at or below the tier's and max
/// move at or below the feed's max move limit.
pub fn create_perp_market(ctx: Context<CreatePerpMarket>, max_leverage: u64, max_move_bps: u64) -> Result<()> {
    let feed = approved_feed(&ctx.accounts.feed)?;
    require!(max_move_bps > 0, CalderError::InvalidAmount);
    let limit = max_move_limit_bps(u128::from(feed.typical_daily_move_bps))?;
    perp_market_refusal(u128::from(max_move_bps), limit, u128::from(max_leverage), feed.tier)?;
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.market;
    let accounts = ctx.accounts;
    let index = next_market_index(&mut accounts.app)?;
    accounts.market.set_inner(PerpMarket {
        app: accounts.app.key(),
        index,
        created_at: now,
        feed: accounts.feed.key(),
        max_leverage,
        max_move_bps,
        longs: PerpSide::default(),
        shorts: PerpSide::default(),
        capacity: MarketCapacity::default(),
        mark: Mark::default(),
        fills: 0,
        bump,
    });
    emit!(MarketCreated { app: accounts.app.key(), market: accounts.market.key(), kind: MarketKind::Perp });
    Ok(())
}

#[derive(Accounts)]
#[instruction(strike: u64, direction: Direction, expires_at: i64)]
pub struct CreateBinaryMarket<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CalderError::Unauthorized)]
    pub app: Box<Account<'info, App>>,
    /// CHECK: read in the handler, so an account outside the registry is refused with FeedNotApproved.
    pub feed: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + BinaryUnit::INIT_SPACE,
        seeds = [BinaryUnit::SEED, feed.key().as_ref(), expires_at.to_le_bytes().as_ref()],
        bump
    )]
    pub unit: Box<Account<'info, BinaryUnit>>,
    /// CHECK: the feed's asset-class group in the claim book, created by the handler on first use.
    #[account(mut)]
    pub group: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + BinaryMarket::INIT_SPACE,
        seeds = [MARKET_SEED, app.key().as_ref(), app.markets.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Box<Account<'info, BinaryMarket>>,
    pub system_program: Program<'info, System>,
}

/// Sections 6.5 and 8.9: a binary on a registry feed, expiring at least 15 minutes after creation
/// and inside the feed's trading hours. Binaries on one feed with one expiry, across every app,
/// share one unit of at most eight strikes.
pub fn create_binary_market(ctx: Context<CreateBinaryMarket>, strike: u64, direction: Direction, expires_at: i64) -> Result<()> {
    let feed = approved_feed(&ctx.accounts.feed)?;
    require!(strike > 0, CalderError::InvalidAmount);
    let now = Clock::get()?.unix_timestamp;
    let earliest = now.checked_add(MIN_BINARY_DURATION_SECONDS).ok_or(CalderError::MathOverflow)?;
    require!(expires_at >= earliest, CalderError::ExpiryTooSoon);
    require!(feed.schedule.is_open(expires_at), CalderError::ExpiryOutsideHours);
    let (unit_bump, market_bump) = (ctx.bumps.unit, ctx.bumps.market);
    let accounts = ctx.accounts;

    let class = GroupKey::AssetClass(feed.asset_class);
    let group_account = [accounts.group.to_account_info()];
    let mut groups = Groups::read(&group_account)?;
    groups.ensure(class, &accounts.authority.to_account_info(), &accounts.system_program.to_account_info())?;
    let unit = &mut accounts.unit;
    if unit.feed == Pubkey::default() {
        unit.feed = accounts.feed.key();
        unit.expires_at = expires_at;
        unit.asset_class = feed.asset_class;
        unit.bump = unit_bump;
        let group = groups.group_mut(class)?;
        group.units = group.units.checked_add(1).ok_or(CalderError::MathOverflow)?;
    }
    groups.save()?;
    if let Err(position) = unit.strikes.binary_search_by_key(&strike, |claims| claims.strike) {
        require!(unit.strikes.len() < BinaryUnit::MAX_STRIKES, CalderError::CapacityExceeded);
        unit.strikes.insert(position, StrikeClaims { strike, ..StrikeClaims::default() });
    }
    unit.markets = unit.markets.checked_add(1).ok_or(CalderError::MathOverflow)?;

    let index = next_market_index(&mut accounts.app)?;
    accounts.market.set_inner(BinaryMarket {
        app: accounts.app.key(),
        index,
        created_at: now,
        feed: accounts.feed.key(),
        unit: accounts.unit.key(),
        strike,
        direction,
        expires_at,
        claims: ClaimTotals::default(),
        risk: ClaimRisk::default(),
        capacity: MarketCapacity::default(),
        starting_capacity: false,
        mark: Mark::default(),
        fallback: None,
        resolution: None,
        fills: 0,
        bump: market_bump,
    });
    emit!(MarketCreated { app: accounts.app.key(), market: accounts.market.key(), kind: MarketKind::Binary });
    Ok(())
}

/// What the listing service signs for an event market after its listing check (section 9.1): the
/// app it lists for, the market's source and category, the venue's close, Calder's trading close
/// (section 9.5), its correlation tags and, for a market on the price of a listed asset, that
/// asset's class (section 9.3). The signed message is `signed_message(b"listing", &listing)`.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct Listing {
    pub app: Pubkey,
    pub venue: String,
    pub venue_market: String,
    pub category: String,
    pub venue_closes_at: i64,
    pub closes_at: i64,
    pub tags: Vec<[u8; 32]>,
    pub asset_class: Option<AssetClass>,
    /// The last Unix time the signature can be used.
    pub expires_at: i64,
}

#[derive(Accounts)]
pub struct CreateEventMarket<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CalderError::Unauthorized)]
    pub app: Box<Account<'info, App>>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// CHECK: read in the handler, so a venue outside the registry is refused with EventNotApproved.
    pub venue: UncheckedAccount<'info>,
    /// CHECK: read in the handler, so a category outside the registry is refused with EventNotApproved.
    pub category: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + EventMarket::INIT_SPACE,
        seeds = [MARKET_SEED, app.key().as_ref(), app.markets.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Box<Account<'info, EventMarket>>,
    /// CHECK: the instructions sysvar, read for the listing service's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Sections 6.5 and 9.1: an event market mirroring one venue market, created only with a listing
/// the listing service signed for this app, on an approved venue and category. Its tags' groups,
/// and the asset class's group for a market on a listed asset's price, join into the market's
/// group. The remaining accounts are the groups, as for `Groups`.
pub fn create_event_market<'info>(ctx: Context<'_, '_, '_, 'info, CreateEventMarket<'info>>, listing: Listing) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.market;
    let accounts = &mut *ctx.accounts;
    require_keys_eq!(listing.app, accounts.app.key(), CalderError::EventNotApproved);
    require!(now <= listing.expires_at, CalderError::EventNotApproved);
    require!(now < listing.closes_at && listing.closes_at <= listing.venue_closes_at, CalderError::EventNotApproved);
    require!(
        !listing.venue_market.is_empty() && listing.venue_market.len() <= EventMarket::MAX_VENUE_MARKET_LEN,
        CalderError::EventNotApproved
    );
    require!(tags_valid(&[], &listing.tags), CalderError::EventNotApproved);
    let venue = load::<Venue>(&accounts.venue).map_err(|_| error!(CalderError::EventNotApproved))?;
    require!(venue.approved && venue.name == listing.venue, CalderError::EventNotApproved);
    let category = load::<Category>(&accounts.category).map_err(|_| error!(CalderError::EventNotApproved))?;
    require!(category.approved && category.name == listing.category, CalderError::EventNotApproved);
    let message = signed_message(b"listing", &listing)?;
    require!(
        ed25519_signed(&accounts.instructions, &accounts.protocol.listing_signer, &message),
        CalderError::EventNotApproved
    );

    let payer = accounts.authority.to_account_info();
    let system = accounts.system_program.to_account_info();
    let mut keys: Vec<GroupKey> = listing.tags.iter().map(|tag| GroupKey::Tag(*tag)).collect();
    keys.extend(listing.asset_class.map(GroupKey::AssetClass));
    let mut groups = Groups::read(ctx.remaining_accounts)?;
    for key in &keys {
        groups.ensure(*key, &payer, &system)?;
    }
    let group = groups.join(&keys, &mut accounts.shared_reserve)?;
    let root = groups.group_mut(group)?;
    root.units = root.units.checked_add(1).ok_or(CalderError::MathOverflow)?;
    groups.save()?;

    let index = next_market_index(&mut accounts.app)?;
    accounts.market.set_inner(EventMarket {
        app: accounts.app.key(),
        index,
        created_at: now,
        venue: accounts.venue.key(),
        venue_market: listing.venue_market,
        category: accounts.category.key(),
        venue_closes_at: listing.venue_closes_at,
        closes_at: listing.closes_at,
        tags: listing.tags,
        group,
        venue_changed: false,
        relay: RelayState::default(),
        claims: ClaimTotals::default(),
        risk: ClaimRisk::default(),
        variance: 0,
        deviation: 0,
        capacity: MarketCapacity::default(),
        mark: Mark::default(),
        phase: EventPhase::Listed,
        posted: None,
        resolution: None,
        fills: 0,
        bump,
    });
    emit!(MarketCreated { app: accounts.app.key(), market: accounts.market.key(), kind: MarketKind::Event });
    Ok(())
}
