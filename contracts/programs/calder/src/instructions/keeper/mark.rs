use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::Tier;
use crate::errors::CalderError;
use crate::events::MarketMarked;
use crate::instructions::apps::tags::Groups;
use crate::instructions::claims::{
    move_allocation, move_share, move_tag_allocations, refresh_binary_market, refresh_event_market, strike_index,
    ClaimRates, ShareUse, UnitPricing,
};
use crate::instructions::{verified_update, SignedUpdate};
use crate::math::capacity::{effective_ratio, tier_ratio};
use crate::math::fees::{backers_cut, blended_cut_of, fee_reserve_limit_of, market_borrow_fees_owed};
use crate::math::odds::{above_odds, claims_owed, event_buy_side_price, fair_odds};
use crate::math::relay::{apply_mark_updates, depth_adjusted, RelayerUpdate};
use crate::math::risk::{gap_prices, perp_mark_results, GroupKey, PerpSideSums};
use crate::math::waterfall::{claim_mark_results, mark_values, MarkInput, MarkResults, PoolMark};
use crate::math::{price_to_scaled, to_i64, MathResult, Outcome, SCALE};
use crate::state::{
    App, Backing, BinaryMarket, BinaryUnit, EventMarket, EventPhase, Feed, Mark, MarkValues, MarketKind, OraclePrice,
    PerpMarket, PerpSide, Relayer, RiskGroup, SharedReserve, Vault,
};

pub(crate) struct MarkPools<'a> {
    pub(crate) app: &'a App,
    pub(crate) vault: &'a mut Vault,
    pub(crate) backing: &'a mut Backing,
}

struct Marked {
    kind: MarketKind,
    tier: Option<Tier>,
    backing_used: u64,
}

fn stored(mark: &PoolMark) -> MathResult<MarkValues> {
    Ok(MarkValues { value: to_i64(mark.value)?, withdraw: to_i64(mark.withdraw)?, deposit: to_i64(mark.deposit)? })
}

fn record_mark(
    mark: &mut Mark,
    results: &MarkResults,
    marked: Marked,
    stale: bool,
    pools: MarkPools,
    now: i64,
) -> Result<()> {
    let MarkPools { app, vault, backing } = pools;
    let (capacity_multiplier, _) = app.flow.multipliers(now)?;
    let ratio = effective_ratio(tier_ratio(marked.kind, marked.tier)?, capacity_multiplier)?;
    let (ledger, capacity) = (&app.ledger, &app.capacity);
    let starting_capacity = app.on_starting_capacity();
    let split = mark_values(&MarkInput {
        results: *results,
        backing_layer: u128::from(marked.backing_used).min(ledger.backing),
        cut: blended_cut_of(capacity.backing_used, capacity.capacity_used, ratio, starting_capacity)?,
        fee_reserve: ledger.fee_reserve,
        fee_reserve_limit: fee_reserve_limit_of(ledger.backing, capacity.weighted_capacity, capacity.capacity_used, ratio)?,
        fee_cut: backers_cut(ratio, starting_capacity)?,
    })?;
    let next = Mark { marked_at: now, stale, lps: stored(&split.lps)?, backers: stored(&split.backers)? };
    vault.marks.remove(mark.marked_at, !mark.stale, &mark.lps)?;
    backing.marks.remove(mark.marked_at, !mark.stale, &mark.backers)?;
    vault.marks.add(next.marked_at, !next.stale, &next.lps)?;
    backing.marks.add(next.marked_at, !next.stale, &next.backers)?;
    *mark = next;
    Ok(())
}

fn side_sums(side: &PerpSide, index: u128) -> MathResult<PerpSideSums> {
    let reserve = u128::from(side.reserve);
    Ok(PerpSideSums {
        quantity: side.quantity,
        quantity_entry: side.quantity_entry,
        collateral: u128::from(side.collateral),
        reserve,
        fees_owed: market_borrow_fees_owed(index, reserve, side.reserve_index)?,
    })
}

// Use the worse of the buffered prices for a closed feed.
pub(crate) fn mark_perp(
    market: &mut PerpMarket,
    tier: Tier,
    price: u128,
    closed: bool,
    pools: MarkPools,
    now: i64,
) -> Result<()> {
    let prices = if closed { gap_prices(price, tier.limits().gap_buffer_bps)?.to_vec() } else { vec![price] };
    let index = pools.vault.borrow_index;
    let results = perp_mark_results(&side_sums(&market.longs, index)?, &side_sums(&market.shorts, index)?, &prices)?;
    let marked = Marked { kind: MarketKind::Perp, tier: Some(tier), backing_used: market.capacity.backing_used };
    record_mark(&mut market.mark, &results, marked, false, pools, now)
}

fn binary_worth(market: &BinaryMarket, above: u128) -> MathResult<u128> {
    let yes = fair_odds(market.direction, Outcome::Yes, above);
    claims_owed(u128::from(market.claims.yes_shares), u128::from(market.claims.no_shares), yes, SCALE - yes)
}

pub(crate) fn mark_binary(
    market: &mut BinaryMarket,
    unit: &BinaryUnit,
    tier: Tier,
    pricing: &UnitPricing,
    closed: bool,
    pools: MarkPools,
    now: i64,
) -> Result<()> {
    let owed = if closed {
        let (strike, volatility) = (u128::from(market.strike), u128::from(pricing.volatility));
        let mut owed = Vec::with_capacity(2);
        for price in gap_prices(pricing.price, tier.limits().gap_buffer_bps)? {
            owed.push(binary_worth(market, above_odds(price, strike, volatility, pricing.seconds_to_expiry)?)?);
        }
        owed
    } else {
        let strike = &unit.strikes[strike_index(unit, market.strike)?];
        vec![binary_worth(market, u128::from(strike.above_odds))?]
    };
    let claims = &market.claims;
    let (premiums, yes, no) =
        (u128::from(claims.premiums), u128::from(claims.yes_shares), u128::from(claims.no_shares));
    let results = claim_mark_results(premiums, yes, no, &owed)?;
    let marked = Marked { kind: MarketKind::Binary, tier: Some(tier), backing_used: market.capacity.backing_used };
    record_mark(&mut market.mark, &results, marked, false, pools, now)
}

pub(crate) fn mark_event(
    market: &mut EventMarket,
    newest: &RelayerUpdate,
    stale: bool,
    pools: MarkPools,
    now: i64,
) -> Result<()> {
    let used = depth_adjusted(newest)?;
    let (bid, ask) = (u128::from(used.bid), u128::from(used.ask));
    let yes_value = price_to_scaled(event_buy_side_price(Outcome::Yes, bid, ask)?)?;
    let no_value = price_to_scaled(event_buy_side_price(Outcome::No, bid, ask)?)?;
    let claims = &market.claims;
    let (premiums, yes, no) =
        (u128::from(claims.premiums), u128::from(claims.yes_shares), u128::from(claims.no_shares));
    let results = claim_mark_results(premiums, yes, no, &[claims_owed(yes, no, yes_value, no_value)?])?;
    let marked = Marked { kind: MarketKind::Event, tier: None, backing_used: market.capacity.backing_used };
    record_mark(&mut market.mark, &results, marked, stale, pools, now)
}

fn feed_price(feed: &mut Feed, update: &PriceUpdateV2, now: i64) -> Result<(OraclePrice, bool)> {
    if feed.schedule.is_open(now) {
        return Ok((feed.use_price(update, now)?, false));
    }
    Ok((feed.last_price(update)?, true))
}

#[derive(Accounts)]
pub struct MarkPerpMarket<'info> {
    #[account(mut, has_one = app @ CalderError::InvalidAccount, has_one = feed @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, PerpMarket>>,
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
}

pub fn mark_perp_market(ctx: Context<MarkPerpMarket>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let (oracle, closed) = feed_price(&mut accounts.feed, &accounts.price_update, now)?;
    let pools = MarkPools { app: &accounts.app, vault: &mut accounts.vault, backing: &mut accounts.backing };
    mark_perp(&mut accounts.market, accounts.feed.tier, oracle.price, closed, pools, now)?;
    let mark = &accounts.market.mark;
    emit!(MarketMarked {
        market: accounts.market.key(),
        stale: mark.stale,
        lp_value: mark.lps.value,
        backer_value: mark.backers.value,
        share_of_lock: None,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct MarkBinaryMarket<'info> {
    #[account(
        mut,
        has_one = app @ CalderError::InvalidAccount,
        has_one = feed @ CalderError::InvalidAccount,
        has_one = unit @ CalderError::InvalidAccount
    )]
    pub market: Box<Account<'info, BinaryMarket>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
    #[account(mut)]
    pub unit: Box<Account<'info, BinaryUnit>>,
    #[account(mut, constraint = group.key == GroupKey::AssetClass(unit.asset_class) @ CalderError::InvalidAccount)]
    pub group: Box<Account<'info, RiskGroup>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
}

// A mark can increase the lock. Keepers move capital separately.
pub fn mark_binary_market(ctx: Context<MarkBinaryMarket>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require!(accounts.market.resolution.is_none() && now < accounts.market.expires_at, CalderError::WrongPhase);
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let (oracle, closed) = feed_price(&mut accounts.feed, &accounts.price_update, now)?;
    let pricing = UnitPricing::new(&accounts.market, &accounts.feed, &oracle, now)?;
    let tier = accounts.feed.tier;
    let ratio = ClaimRates::of(&accounts.app, MarketKind::Binary, Some(tier), now)?.ratio;

    let previous = ShareUse::of_binary(&accounts.market);
    let share = refresh_binary_market(
        &mut accounts.market,
        &mut accounts.unit,
        &mut accounts.group,
        &mut accounts.shared_reserve,
        &pricing,
    )?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, ratio)?;
    accounts.market.capacity = next.capacity;
    accounts.market.starting_capacity = next.starting_capacity;
    accounts.feed.binary_lp_allocation = move_allocation(accounts.feed.binary_lp_allocation, &previous, &next)?;

    let pools = MarkPools { app: &accounts.app, vault: &mut accounts.vault, backing: &mut accounts.backing };
    mark_binary(&mut accounts.market, &accounts.unit, tier, &pricing, closed, pools, now)?;
    let market = &accounts.market;
    emit!(MarketMarked {
        market: market.key(),
        stale: market.mark.stale,
        lp_value: market.mark.lps.value,
        backer_value: market.mark.backers.value,
        share_of_lock: Some(market.capacity.capacity_used),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct MarkEventMarket<'info> {
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, EventMarket>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
    pub relayer: Box<Account<'info, Relayer>>,
    pub second_relayer: Option<Account<'info, Relayer>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// CHECK: Address constrained to the instructions sysvar.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
}

// The first mark needs two relayer keys. Pass the market’s groups and their merge chains.
pub fn mark_event_market<'info>(
    ctx: Context<'_, '_, '_, 'info, MarkEventMarket<'info>>,
    update: SignedUpdate,
    second_update: Option<SignedUpdate>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    require!(
        !matches!(accounts.market.phase, EventPhase::Settled | EventPhase::Void),
        CalderError::WrongPhase
    );
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let mut updates = vec![verified_update(&accounts.market, &accounts.relayer, &accounts.instructions, &update)?];
    match (&second_update, &accounts.second_relayer) {
        (Some(second), Some(relayer)) => {
            updates.push(verified_update(&accounts.market, relayer, &accounts.instructions, second)?);
        }
        (None, None) => {}
        _ => return err!(CalderError::InvalidAccount),
    }
    let marked = apply_mark_updates(&accounts.market.relay, &updates, now)?;
    accounts.market.relay = marked.state;
    let newest = updates.iter().max_by_key(|relayed| relayed.read_at).copied().ok_or(CalderError::SourceStale)?;

    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let ratio = ClaimRates::of(&accounts.app, MarketKind::Event, None, now)?.ratio;
    let previous = ShareUse::of_event(&accounts.market);
    let share = refresh_event_market(&mut accounts.market, &mut groups, &mut accounts.shared_reserve)?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, ratio)?;
    accounts.market.capacity = next.capacity;
    move_tag_allocations(&accounts.market, &mut groups, &previous, &next)?;
    groups.save()?;

    let pools = MarkPools { app: &accounts.app, vault: &mut accounts.vault, backing: &mut accounts.backing };
    mark_event(&mut accounts.market, &newest, marked.stale, pools, now)?;
    let market = &accounts.market;
    emit!(MarketMarked {
        market: market.key(),
        stale: market.mark.stale,
        lp_value: market.mark.lps.value,
        backer_value: market.mark.backers.value,
        share_of_lock: Some(market.capacity.capacity_used),
    });
    Ok(())
}
