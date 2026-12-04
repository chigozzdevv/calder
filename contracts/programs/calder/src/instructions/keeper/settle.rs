use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::TwapUpdate;

use crate::constants::DURATIONS;
use crate::errors::CalderError;
use crate::events::{FallbackWindowPosted, MarketSettled, MarketVoided};
use crate::instructions::apps::tags::Groups;
use crate::instructions::claims::{
    move_allocation, move_share, move_tag_allocations, remove_claims, replace_unit, set_aside, unit_shares, ClaimRates,
    ShareUse,
};
use crate::math::odds::{binary_yes_fraction, settlement_window};
use crate::math::risk::{binary_distribution, GroupKey, UnitRisk};
use crate::math::waterfall::{settle_claims, ClaimSettlementInput};
use crate::math::{sub_u64, to_u64, Outcome};
use crate::state::{
    App, Backing, BinaryMarket, BinaryUnit, ClaimRisk, ClaimTotals, EventMarket, EventPhase, EventResult, FallbackWindow,
    Feed, Mark, MarketKind, Resolution, RiskGroup, SharedReserve, Vault,
};

/// What a claim market's settlement or void changes besides the market itself: its app's ledger and
/// capacity, the marks of the app's backing pool and of the vault, LP capital and the claim book.
pub(crate) struct Books<'a> {
    pub(crate) app: &'a mut App,
    pub(crate) backing: &'a mut Backing,
    pub(crate) vault: &'a mut Vault,
    pub(crate) reserve: &'a mut SharedReserve,
}

impl Books<'_> {
    /// Sections 8.5, 12.3 and 12.4: books a settled market's result on its app's ledger while its
    /// share of the lock still counts in the app's capacity (section 12.2). Free LP capital first
    /// tops the shared reserve up toward the lock, so winners are cut only once the market's
    /// premiums, its app's backing and fee reserve and the whole shared reserve can't pay them.
    /// Returns the resolution and what the claims are paid, which stays in the vault's token
    /// account for their redemption.
    fn book(&mut self, claims: &ClaimTotals, yes_fraction: u64, ratio: u128) -> Result<(Resolution, u128)> {
        let free = self.vault.free_capital(self.reserve)?;
        self.reserve.top_up(free)?;
        let settlement = settle_claims(&ClaimSettlementInput {
            yes_shares: u128::from(claims.yes_shares),
            no_shares: u128::from(claims.no_shares),
            yes_fraction: u128::from(yes_fraction),
            premiums: u128::from(claims.premiums),
            backing: self.app.ledger.backing,
            fee_reserve: self.app.ledger.fee_reserve,
            shared_reserve: u128::from(self.reserve.amount),
        })?;
        self.app.book_gain(self.vault, ratio, settlement.trading_gain)?;
        let lps = self.app.book_loss(self.vault, settlement.trading_loss)?;
        self.reserve.pay_loss(lps)?;
        Ok((Resolution { yes_fraction, haircut: to_u64(settlement.haircut)? }, settlement.paid))
    }

    /// Takes a market's claims and held premiums out of the claim book's sums.
    fn remove(&mut self, claims: &mut ClaimTotals) -> Result<()> {
        let (yes, no, premiums) =
            (u128::from(claims.yes_shares), u128::from(claims.no_shares), u128::from(claims.premiums));
        remove_claims(claims, self.reserve, Outcome::Yes, yes, premiums)?;
        remove_claims(claims, self.reserve, Outcome::No, no, 0)
    }

    /// Takes a market's share of the lock out of its app's capacity and its latest mark out of the
    /// vault's and the backing pool's marks, since its result is now in the ledgers. Returns the
    /// market's use of capacity after, which is none.
    fn release(&mut self, mark: &mut Mark, previous: &ShareUse, ratio: u128) -> Result<ShareUse> {
        self.vault.marks.remove(mark.marked_at, !mark.stale, &mark.lps)?;
        self.backing.marks.remove(mark.marked_at, !mark.stale, &mark.backers)?;
        *mark = Mark::default();
        move_share(self.app, self.vault, previous, 0, ratio)
    }
}

/// Section 8.9: the window a Pyth TWAP update on the market's feed can settle it on, and its price.
/// The receiver program writes TwapUpdate accounts only from fully verified updates; the window's
/// end time, length and down slots are checked here, since get_twap_no_older_than checks only its
/// age and length.
fn twap_window(market: &BinaryMarket, feed: &Feed, update: &TwapUpdate) -> Result<(u64, i64)> {
    let twap = &update.twap;
    require!(twap.feed_id == feed.pyth_feed_id && twap.exponent == feed.exponent, CalderError::InvalidAccount);
    let k = settlement_window(market.expires_at, twap.start_time, twap.end_time, twap.down_slots_ratio)?;
    Ok((k, twap.price))
}

/// Section 8.9: a binary settles at once on the window ending at its expiry, or on the smallest
/// fallback window posted once that window's challenge period is over.
fn settlement_price(market: &BinaryMarket, feed: &Feed, update: Option<&TwapUpdate>, now: i64) -> Result<i64> {
    match update {
        Some(update) => {
            let (k, price) = twap_window(market, feed, update)?;
            require!(k == 0, CalderError::InvalidAccount);
            Ok(price)
        }
        None => {
            let fallback = market.fallback.ok_or(CalderError::NotTriggered)?;
            require!(now >= fallback.challenge_ends_at, CalderError::NotTriggered);
            Ok(fallback.price)
        }
    }
}

/// Sections 8.6 and 8.7: takes a settled binary's claims out of its unit and the claim book, and
/// the unit's new terms into its asset class's group. The unit's other markets keep the odds they
/// were last priced at until they settle on the same window.
fn release_binary(
    market: &mut BinaryMarket,
    unit: &mut BinaryUnit,
    group: &mut RiskGroup,
    books: &mut Books,
) -> Result<()> {
    let (yes, no) = (u128::from(market.claims.yes_shares), u128::from(market.claims.no_shares));
    let held = unit_shares(unit, market, Outcome::Yes)?;
    *held = sub_u64(*held, yes)?;
    let held = unit_shares(unit, market, Outcome::No)?;
    *held = sub_u64(*held, no)?;
    books.remove(&mut market.claims)?;
    let before = UnitRisk { mean: unit.mean, variance: unit.variance, deviation: unit.deviation };
    let after = binary_distribution(&unit.strikes)?.risk;
    unit.mean = after.mean;
    unit.variance = after.variance;
    unit.deviation = after.deviation;
    unit.markets = unit.markets.checked_sub(1).ok_or(CalderError::MathOverflow)?;
    if unit.markets == 0 {
        group.units = group.units.checked_sub(1).ok_or(CalderError::MathOverflow)?;
    }
    replace_unit(books.reserve, group, &before, &after)?;
    market.risk = ClaimRisk::default();
    Ok(())
}

/// Section 8.7: takes a settled or void event market's claims out of the claim book, and its unit
/// out of the group its last group now belongs to.
fn release_event(market: &mut EventMarket, groups: &mut Groups, books: &mut Books) -> Result<()> {
    books.remove(&mut market.claims)?;
    let before = UnitRisk {
        mean: u128::from(market.risk.mean),
        variance: market.variance,
        deviation: u128::from(market.deviation),
    };
    let root = groups.root_of(market.group)?;
    let group = groups.group_mut(root)?;
    group.units = group.units.checked_sub(1).ok_or(CalderError::MathOverflow)?;
    replace_unit(books.reserve, group, &before, &UnitRisk::default())?;
    market.group = root;
    market.risk = ClaimRisk::default();
    market.variance = 0;
    market.deviation = 0;
    Ok(())
}

/// Sections 8.5, 9.7, 9.8 and 12.4: settles an event market on its venue's final result, or voids
/// it. A settled market books its result on its app's ledger and pays its claims their outcome's
/// fraction, less any pro-rata cut; a void market refunds its claims their cost from its held
/// premiums, which never reach the app's backing or LPs. Either way the market leaves the claim
/// book, its app's capacity and its tags' LP allocation, and what the lock change adds to the
/// book's deficit is set aside from free LP capital.
pub(crate) fn settle_event(
    market: &mut Account<'_, EventMarket>,
    books: &mut Books,
    groups: &mut Groups,
    result: EventResult,
    now: i64,
) -> Result<()> {
    books.vault.roll_borrow_index(books.reserve, now)?;
    let ratio = ClaimRates::of(books.app, MarketKind::Event, None, now)?.ratio;
    let deficit_before = books.reserve.deficit();
    let previous = ShareUse::of_event(market);
    let settled = match result {
        EventResult::Resolved { yes_fraction } => Some(books.book(&market.claims, yes_fraction, ratio)?),
        EventResult::Void => None,
    };
    let refunds = market.claims.premiums;
    release_event(market, groups, books)?;
    let next = books.release(&mut market.mark, &previous, ratio)?;
    market.capacity = next.capacity;
    move_tag_allocations(market, groups, &previous, &next)?;
    set_aside(books.vault, books.reserve, deficit_before)?;
    groups.save()?;
    match settled {
        Some((resolution, paid)) => {
            market.phase = EventPhase::Settled;
            market.resolution = Some(resolution);
            emit!(MarketSettled {
                market: market.key(),
                yes_fraction: resolution.yes_fraction,
                haircut: resolution.haircut,
                paid: to_u64(paid)?,
                settlement_price: None,
            });
        }
        None => {
            market.phase = EventPhase::Void;
            emit!(MarketVoided { market: market.key(), refunds });
        }
    }
    Ok(())
}

#[derive(Accounts)]
pub struct PostFallbackWindow<'info> {
    #[account(mut, has_one = feed @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, BinaryMarket>>,
    pub feed: Box<Account<'info, Feed>>,
    pub twap_update: Account<'info, TwapUpdate>,
}

/// Section 8.9: when no window ending at expiry passes the settlement checks, anyone posts a valid
/// window ending at expiry + k × 60 seconds, k ≥ 1. The first one starts the challenge period;
/// until it ends, a valid window with a smaller k replaces it, so the market settles on the
/// smallest k posted. NotTriggered for a window that doesn't lower k or comes after the period.
pub fn post_fallback_window(ctx: Context<PostFallbackWindow>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require!(accounts.market.resolution.is_none(), CalderError::WrongPhase);
    let (k, price) = twap_window(&accounts.market, &accounts.feed, &accounts.twap_update)?;
    require!(k > 0, CalderError::InvalidAccount);
    let market = &mut accounts.market;
    let challenge_ends_at = match market.fallback {
        None => now.checked_add(DURATIONS.fallback_challenge).ok_or(CalderError::MathOverflow)?,
        Some(posted) => {
            require!(now < posted.challenge_ends_at && k < posted.k, CalderError::NotTriggered);
            posted.challenge_ends_at
        }
    };
    market.fallback = Some(FallbackWindow { k, price, challenge_ends_at });
    emit!(FallbackWindowPosted { market: market.key(), k, price, challenge_ends_at });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleBinaryMarket<'info> {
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
    /// The claim book group of the unit's asset class.
    #[account(mut, constraint = group.key == GroupKey::AssetClass(unit.asset_class) @ CalderError::InvalidAccount)]
    pub group: Box<Account<'info, RiskGroup>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// The window ending at expiry. Without it the market settles on its fallback window once the
    /// challenge period is over.
    pub twap_update: Option<Account<'info, TwapUpdate>>,
}

/// Sections 8.9 and 12.4: settles an expired binary on the Pyth price averaged over the window
/// ending at its expiry, or on its fallback window once the challenge period is over. `yes` pays 1
/// USDC a share above the strike for "above" and below it for "below"; a price exactly at the
/// strike pays `no`. The result is booked on the app's ledger, the market leaves the claim book,
/// its app's capacity and its feed's binary LP allocation, and what the lock change adds to the
/// book's deficit is set aside from free LP capital. Permissionless.
pub fn settle_binary_market(ctx: Context<SettleBinaryMarket>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require!(accounts.market.resolution.is_none(), CalderError::WrongPhase);
    let price = settlement_price(&accounts.market, &accounts.feed, accounts.twap_update.as_deref(), now)?;
    let market = &mut accounts.market;
    let yes_fraction =
        to_u64(binary_yes_fraction(market.direction, i128::from(price), u128::from(market.strike))?)?;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let ratio = ClaimRates::of(&accounts.app, MarketKind::Binary, Some(accounts.feed.tier), now)?.ratio;
    let deficit_before = accounts.shared_reserve.deficit();
    let previous = ShareUse::of_binary(market);
    let mut books = Books {
        app: &mut accounts.app,
        backing: &mut accounts.backing,
        vault: &mut accounts.vault,
        reserve: &mut accounts.shared_reserve,
    };
    let (resolution, paid) = books.book(&market.claims, yes_fraction, ratio)?;
    release_binary(market, &mut accounts.unit, &mut accounts.group, &mut books)?;
    let next = books.release(&mut market.mark, &previous, ratio)?;
    market.capacity = next.capacity;
    market.starting_capacity = next.starting_capacity;
    accounts.feed.binary_lp_allocation = move_allocation(accounts.feed.binary_lp_allocation, &previous, &next)?;
    set_aside(books.vault, books.reserve, deficit_before)?;
    market.resolution = Some(resolution);
    emit!(MarketSettled {
        market: market.key(),
        yes_fraction,
        haircut: resolution.haircut,
        paid: to_u64(paid)?,
        settlement_price: Some(price),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleEventMarket<'info> {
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

/// Section 9.7: once a resolver's posted result has passed its dispute window undisputed, anyone
/// settles the market on it, or voids it when the venue voided the market. The remaining accounts,
/// all writable, are the claim book groups of the market's tags and every group reachable from its
/// stored group through `merged_into`, as for `Groups`.
pub fn settle_event_market<'info>(ctx: Context<'_, '_, '_, 'info, SettleEventMarket<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    let posted = accounts.market.posted.ok_or(CalderError::WrongPhase)?;
    require!(accounts.market.phase == EventPhase::Posted, CalderError::WrongPhase);
    require!(now >= posted.dispute_ends_at()?, CalderError::NotTriggered);
    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let mut books = Books {
        app: &mut accounts.app,
        backing: &mut accounts.backing,
        vault: &mut accounts.vault,
        reserve: &mut accounts.shared_reserve,
    };
    settle_event(&mut accounts.market, &mut books, &mut groups, posted.result, now)
}
