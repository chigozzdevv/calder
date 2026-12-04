//! Claims (sections 8 and 9): binary and event claims bound, sold and redeemed against the claim
//! book (sections 8.5 to 8.7) and their apps' capacity (section 11), and the steps binds and sales
//! share. Every formula comes from src/math.

pub mod bind;
pub mod redeem;
pub mod sell;

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};

use crate::constants::{Tier, TAG_CAP_BPS};
use crate::errors::CalderError;
use crate::instructions::apps::tags::Groups;
use crate::instructions::{pay_from_vault, signed_message, verified_update, SignedMessage, SignedUpdate, SignerApproval};
use crate::math::capacity::{
    backing_refusal, backing_used_for, cap_of, effective_ratio, lp_cap_refusal, per_market_cap_bps,
    per_market_refusal, split_claim_share, starting_capacity_refusal, tier_ratio, vault_reserves_refusal, LpCap,
    LpCapCheck, PerMarketCheck, StartingCapacityCheck,
};
use crate::math::fees::{calder_fee_bps, trading_fee};
use crate::math::odds::{
    above_odds, binary_claim_price, event_claim_price, event_trading_refusal, trading_cutoff_refusal,
    BinaryPriceInput, ClaimPrice,
};
use crate::math::relay::{apply_trade_update, RelayerUpdate};
use crate::math::risk::{
    binary_distribution, binary_member, contribution, event_unit, share_of_lock, with_book, GroupKey, UnitRisk,
};
use crate::math::waterfall::ClaimSale;
use crate::math::{
    add, add_u64, mul, positive_part, signed, signed_sub, sub, sub_u64, to_i64, to_u64, Direction, MathResult,
    Outcome, TradeSide, SCALE,
};
use crate::state::{
    App, AppAuthorization, BinaryMarket, BinaryUnit, ClaimRisk, ClaimTotals, EventMarket, EventPhase, Feed, Fill,
    FillTerms, MarketCapacity, MarketKind, OraclePrice, Relayer, RiskGroup, SharedReserve, Vault,
};

/// The kind of message a backend signer signs to approve a claim bind (section 15), followed in
/// the signed bytes by the SHA-256 digest of its fields' Borsh encoding (see `signed_message`).
pub const CLAIM_KIND: &[u8] = b"claim";

/// A claim bind's terms (sections 15 and 19): the outcome and shares bought, the most their cost may
/// be before fees, and the nonce that seeds the new cover. Shares are base units: 1,000,000 per
/// share, each paying 1 USDC.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct ClaimOrder {
    pub outcome: Outcome,
    pub shares: u64,
    pub max_cost: u64,
    pub nonce: u64,
}

/// What a backend signer signs to approve a claim bind (`CLAIM_KIND`).
#[derive(AnchorSerialize)]
pub struct ClaimAuthorization {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub outcome: Outcome,
    pub shares: u64,
    pub max_cost: u64,
    pub nonce: u64,
    pub expires_at: i64,
}

/// Section 15: the message a backend-signer app must have signed to approve a claim bind, for
/// `require_app_approval`. A program-id app approves by signing the call with its app address.
pub fn claim_approval(
    app: &App,
    owner: Pubkey,
    market: Pubkey,
    order: &ClaimOrder,
    approval: Option<SignerApproval>,
) -> Result<Option<SignedMessage>> {
    match app.authorization {
        AppAuthorization::Program(_) => Ok(None),
        AppAuthorization::Signer(_) => {
            let approval = approval.ok_or(CalderError::Unauthorized)?;
            let fields = ClaimAuthorization {
                owner,
                market,
                outcome: order.outcome,
                shares: order.shares,
                max_cost: order.max_cost,
                nonce: order.nonce,
                expires_at: approval.expires_at,
            };
            let message = signed_message(CLAIM_KIND, &fields)?;
            Ok(Some(SignedMessage { message, expires_at: approval.expires_at }))
        }
    }
}

/// Sections 8.9 and 10.2: a binary trades inside its feed's hours and before its pre-expiry cutoff.
pub fn binary_trading(market: &BinaryMarket, feed: &Feed, now: i64) -> Result<()> {
    require!(feed.schedule.is_open(now), CalderError::MarketClosed);
    trading_cutoff_refusal(now, market.expires_at)?;
    Ok(())
}

/// Sections 9.5 and 9.9: an event market trades while it is listed and before its trading close.
pub fn event_trading(market: &EventMarket, now: i64) -> Result<()> {
    require!(market.phase == EventPhase::Listed, CalderError::MarketClosed);
    event_trading_refusal(now, market.closes_at)?;
    Ok(())
}

fn shares_mut(totals: &mut ClaimTotals, outcome: Outcome) -> &mut u64 {
    match outcome {
        Outcome::Yes => &mut totals.yes_shares,
        Outcome::No => &mut totals.no_shares,
    }
}

/// Adds bought shares and their cost to a claim market and to the claim book. The cost is held as
/// premium until the market settles (section 8.5).
pub fn add_claims(
    totals: &mut ClaimTotals,
    reserve: &mut SharedReserve,
    outcome: Outcome,
    shares: u128,
    cost: u128,
) -> Result<()> {
    let held = shares_mut(totals, outcome);
    *held = add_u64(*held, shares)?;
    totals.premiums = add_u64(totals.premiums, cost)?;
    reserve.total_payout = add_u64(reserve.total_payout, shares)?;
    reserve.premiums_held = add_u64(reserve.premiums_held, cost)?;
    Ok(())
}

/// Takes sold shares and the premium released for them out of a claim market and the claim book
/// (section 12.4).
pub fn remove_claims(
    totals: &mut ClaimTotals,
    reserve: &mut SharedReserve,
    outcome: Outcome,
    shares: u128,
    premium: u128,
) -> Result<()> {
    let held = shares_mut(totals, outcome);
    *held = sub_u64(*held, shares)?;
    totals.premiums = sub_u64(totals.premiums, premium)?;
    reserve.total_payout = sub_u64(reserve.total_payout, shares)?;
    reserve.premiums_held = sub_u64(reserve.premiums_held, premium)?;
    Ok(())
}

/// The Pyth price, σ and time to expiry every strike of a binary unit is priced from (section 8.2).
pub struct UnitPricing {
    pub price: u128,
    pub priced_at: i64,
    pub volatility: u64,
    pub seconds_to_expiry: u128,
}

impl UnitPricing {
    pub fn new(market: &BinaryMarket, feed: &Feed, oracle: &OraclePrice, now: i64) -> Result<Self> {
        let seconds =
            market.expires_at.checked_sub(now).filter(|seconds| *seconds > 0).ok_or(CalderError::TradingCutoff)?;
        Ok(Self {
            price: oracle.price,
            priced_at: oracle.publish_time,
            volatility: feed.volatility.sigma,
            seconds_to_expiry: u128::from(seconds.unsigned_abs()),
        })
    }
}

/// Sections 8.4 and 8.10: a binary claim's price on a buy or a sale, with the exposure spread
/// following every binary's LP allocation on the feed toward the per-feed binary cap (section 11.3).
pub fn binary_price(
    market: &BinaryMarket,
    feed: &Feed,
    pricing: &UnitPricing,
    trade: TradeSide,
    outcome: Outcome,
    vault_value: u128,
) -> Result<ClaimPrice> {
    let feed_cap_bps = per_market_cap_bps(MarketKind::Binary, Some(feed.tier))?;
    let price = binary_claim_price(&BinaryPriceInput {
        trade,
        direction: market.direction,
        outcome,
        price: pricing.price,
        strike: u128::from(market.strike),
        volatility: u128::from(pricing.volatility),
        seconds_to_expiry: pricing.seconds_to_expiry,
        max_price_age_seconds: u128::from(feed.tier.limits().max_price_age_seconds.unsigned_abs()),
        exposure: u128::from(feed.binary_lp_allocation),
        exposure_cap: cap_of(vault_value, feed_cap_bps)?,
    })?;
    Ok(price)
}

fn strike_index(unit: &BinaryUnit, strike: u64) -> Result<usize> {
    unit.strikes.binary_search_by_key(&strike, |claims| claims.strike).map_err(|_| error!(CalderError::InvalidAccount))
}

/// A binary market's place in its unit: the shares at its strike, direction and outcome across
/// every app (section 8.6).
pub fn unit_shares<'a>(unit: &'a mut BinaryUnit, market: &BinaryMarket, outcome: Outcome) -> Result<&'a mut u64> {
    let index = strike_index(unit, market.strike)?;
    let strike = &mut unit.strikes[index];
    Ok(match (market.direction, outcome) {
        (Direction::Above, Outcome::Yes) => &mut strike.above_yes,
        (Direction::Above, Outcome::No) => &mut strike.above_no,
        (Direction::Below, Outcome::Yes) => &mut strike.below_yes,
        (Direction::Below, Outcome::No) => &mut strike.below_no,
    })
}

/// Replaces a unit's terms in its group and in the claim book's sums, then recomputes the book's
/// variance, bound and lock (sections 8.6 and 8.7). The units of one group are perfectly
/// correlated, so the group's deviation is the sum of theirs.
pub fn replace_unit(
    reserve: &mut SharedReserve,
    group: &mut RiskGroup,
    before: &UnitRisk,
    after: &UnitRisk,
) -> Result<()> {
    let previous = group.deviation;
    group.deviation = add(sub(previous, before.deviation)?, after.deviation)?;
    reserve.replace_group(group.key.is_asset_class(), previous, group.deviation)?;
    reserve.mean = add(sub(reserve.mean, before.mean)?, after.mean)?;
    reserve.refresh()?;
    Ok(())
}

/// A market's terms in the bound and its share of the lock (section 8.7): its contribution
/// μₘ + √99 × covₘ ÷ sd, and lock × contribution ÷ bound, at most the lock. The contributions of
/// every market add up to the bound, so the share needs no other market's terms. It is core's
/// share, up to rounding, while no market offsets others, and larger when some do.
pub fn market_terms(
    reserve: &SharedReserve,
    group: &RiskGroup,
    unit_deviation: u128,
    mean: u128,
    covariance: i128,
) -> Result<(ClaimRisk, u128)> {
    let factor = with_book(group.deviation, reserve.class_sum, group.key.is_asset_class())?;
    let value = contribution(mean, covariance, unit_deviation, factor, reserve.deviation)?;
    let share = share_of_lock(u128::from(reserve.lock), value, reserve.bound.max(positive_part(value)))?;
    Ok((ClaimRisk { mean: to_u64(mean)?, covariance, contribution: to_i64(value)? }, share))
}

/// Sections 8.2, 8.6 and 8.7 after a trade on a binary market: every strike of its unit priced
/// from one price, the unit's terms replaced in its asset class's group and in the book, and the
/// market's terms in the bound. Returns the market's share of the lock.
pub fn refresh_binary_market(
    market: &mut BinaryMarket,
    unit: &mut BinaryUnit,
    group: &mut RiskGroup,
    reserve: &mut SharedReserve,
    pricing: &UnitPricing,
) -> Result<u128> {
    let before = UnitRisk { mean: unit.mean, variance: unit.variance, deviation: unit.deviation };
    for strike in unit.strikes.iter_mut() {
        let odds = above_odds(
            pricing.price,
            u128::from(strike.strike),
            u128::from(pricing.volatility),
            pricing.seconds_to_expiry,
        )?;
        strike.above_odds = to_u64(odds)?;
    }
    let distribution = binary_distribution(&unit.strikes)?;
    unit.price = to_u64(pricing.price)?;
    unit.priced_at = pricing.priced_at;
    unit.volatility = pricing.volatility;
    unit.mean = distribution.risk.mean;
    unit.variance = distribution.risk.variance;
    unit.deviation = distribution.risk.deviation;
    replace_unit(reserve, group, &before, &distribution.risk)?;

    let index = strike_index(unit, market.strike)?;
    let (yes, no) = (u128::from(market.claims.yes_shares), u128::from(market.claims.no_shares));
    let (mean, covariance) = binary_member(&distribution, index, market.direction, yes, no)?;
    let (risk, share) = market_terms(reserve, group, distribution.risk.deviation, mean, covariance)?;
    market.risk = risk;
    Ok(share)
}

/// Section 8.7 after a trade on an event market: its unit's terms from its claims and its bound bid
/// and ask, replaced in the group its last group now belongs to and in the book, and its terms in
/// the bound. Returns the market's share of the lock.
pub(crate) fn refresh_event_market(
    market: &mut EventMarket,
    groups: &mut Groups,
    reserve: &mut SharedReserve,
) -> Result<u128> {
    let bound = market.relay.bound.ok_or(CalderError::SourceStale)?;
    let before = UnitRisk {
        mean: u128::from(market.risk.mean),
        variance: market.variance,
        deviation: u128::from(market.deviation),
    };
    let after = event_unit(
        u128::from(market.claims.yes_shares),
        u128::from(market.claims.no_shares),
        u128::from(bound.bid),
        u128::from(bound.ask),
    )?;
    let root = groups.root_of(market.group)?;
    let group = groups.group_mut(root)?;
    replace_unit(reserve, group, &before, &after)?;
    let (risk, share) = market_terms(reserve, group, after.deviation, after.mean, signed(after.variance)?)?;
    market.group = root;
    market.risk = risk;
    market.variance = after.variance;
    market.deviation = to_u64(after.deviation)?;
    Ok(share)
}

/// What a claim market's share of the lock uses of its app's capacity, and whether it counts as
/// starting capacity (sections 8.7, 11.1 and 11.2).
#[derive(Clone, Copy)]
pub struct ShareUse {
    pub capacity: MarketCapacity,
    pub starting_capacity: bool,
}

impl ShareUse {
    pub fn of_binary(market: &BinaryMarket) -> Self {
        Self { capacity: market.capacity, starting_capacity: market.starting_capacity }
    }

    /// Event markets need backing (section 11.2), so their shares never count as starting capacity.
    pub fn of_event(market: &EventMarket) -> Self {
        Self { capacity: market.capacity, starting_capacity: false }
    }
}

fn count_share(app: &mut App, vault: &mut Vault, share: &ShareUse) -> Result<()> {
    let capacity = &share.capacity;
    let used = u128::from(capacity.capacity_used);
    let sums = &mut app.capacity;
    sums.capacity_used = add(sums.capacity_used, used)?;
    sums.backing_used = add(sums.backing_used, u128::from(capacity.backing_used))?;
    sums.lp_allocation = add(sums.lp_allocation, u128::from(capacity.lp_allocation))?;
    sums.weighted_capacity = add(sums.weighted_capacity, mul(used, capacity.ratio)?)?;
    if share.starting_capacity {
        sums.starting_capacity_used = add(sums.starting_capacity_used, used)?;
        vault.starting_capacity_used = add_u64(vault.starting_capacity_used, used)?;
    }
    Ok(())
}

fn uncount_share(app: &mut App, vault: &mut Vault, share: &ShareUse) -> Result<()> {
    let capacity = &share.capacity;
    let used = u128::from(capacity.capacity_used);
    let sums = &mut app.capacity;
    sums.capacity_used = sub(sums.capacity_used, used)?;
    sums.backing_used = sub(sums.backing_used, u128::from(capacity.backing_used))?;
    sums.lp_allocation = sub(sums.lp_allocation, u128::from(capacity.lp_allocation))?;
    sums.weighted_capacity = sub(sums.weighted_capacity, mul(used, capacity.ratio)?)?;
    if share.starting_capacity {
        sums.starting_capacity_used = sub(sums.starting_capacity_used, used)?;
        vault.starting_capacity_used = sub_u64(vault.starting_capacity_used, used)?;
    }
    Ok(())
}

/// Moves a claim market's use of its app's capacity from `previous` to its new share of the lock
/// (sections 8.7 and 11.1): share ÷ (1 + ratio) of backing, at most the backing the app's other
/// covers leave, and the rest LP allocation. An app on starting capacity has no backing, so its
/// share is all LP allocation (section 11.2).
pub fn move_share(app: &mut App, vault: &mut Vault, previous: &ShareUse, share: u128, ratio: u128) -> Result<ShareUse> {
    uncount_share(app, vault, previous)?;
    let starting_capacity = app.on_starting_capacity();
    let available = if starting_capacity {
        0
    } else {
        signed_sub(signed(app.ledger.backing)?, signed(app.capacity.backing_used)?)?
    };
    let split = split_claim_share(share, ratio, available)?;
    let next = ShareUse {
        capacity: MarketCapacity {
            capacity_used: to_u64(share)?,
            backing_used: to_u64(split.backing_used)?,
            lp_allocation: to_u64(split.lp_allocation)?,
            ratio,
        },
        starting_capacity,
    };
    count_share(app, vault, &next)?;
    Ok(next)
}

/// A sum of LP allocation, of a feed's binaries or of a tag's markets, with one market's part moved
/// from `previous` to `next`.
pub fn move_allocation(total: u64, previous: &ShareUse, next: &ShareUse) -> MathResult<u64> {
    add_u64(sub_u64(total, u128::from(previous.capacity.lp_allocation))?, u128::from(next.capacity.lp_allocation))
}

/// Section 9.4: the exposure an event market's spread follows, the most LP allocation on any of its
/// correlation tags across every app.
fn tag_exposure(market: &EventMarket, groups: &Groups) -> Result<u128> {
    let mut exposure = 0u64;
    for tag in &market.tags {
        exposure = exposure.max(groups.group(GroupKey::Tag(*tag))?.lp_allocation);
    }
    Ok(u128::from(exposure))
}

/// Section 9.4: the relayer update an event trade carries. It must be signed by a valid relayer
/// for the market's source, at most 5 seconds old, no older than the newest update seen on the
/// market, at the set depth and within the relayer move limit of the reference. It then moves the
/// market's reference, stored readAt and bound bid and ask.
pub fn trade_update(
    market: &mut EventMarket,
    relayer: &Relayer,
    instructions: &AccountInfo,
    update: &SignedUpdate,
    now: i64,
) -> Result<RelayerUpdate> {
    let relayed = verified_update(market, relayer, instructions, update)?;
    market.relay = apply_trade_update(&market.relay, &relayed, now)?;
    Ok(relayed)
}

/// Sections 9.4 and 9.9: an event claim's price on a buy or a sale from the update that priced it,
/// with the exposure spread following the LP allocation on the market's tags toward the tag cap
/// (section 11.3).
pub(crate) fn event_price(
    market: &EventMarket,
    groups: &Groups,
    update: &RelayerUpdate,
    trade: TradeSide,
    outcome: Outcome,
    vault_value: u128,
) -> Result<ClaimPrice> {
    let price = event_claim_price(
        trade,
        outcome,
        u128::from(update.bid),
        u128::from(update.ask),
        tag_exposure(market, groups)?,
        cap_of(vault_value, TAG_CAP_BPS)?,
    )?;
    Ok(price)
}

/// Section 11.3: moves an event market's LP allocation on each of its tags, and returns each tag's
/// LP allocation after.
pub(crate) fn move_tag_allocations(
    market: &EventMarket,
    groups: &mut Groups,
    previous: &ShareUse,
    next: &ShareUse,
) -> Result<Vec<u128>> {
    let mut totals = Vec::with_capacity(market.tags.len());
    for tag in &market.tags {
        let group = groups.group_mut(GroupKey::Tag(*tag))?;
        group.lp_allocation = move_allocation(group.lp_allocation, previous, next)?;
        totals.push(u128::from(group.lp_allocation));
    }
    Ok(totals)
}

/// The caps a claim bind is checked against besides its app's and its market's (section 11.3).
pub struct ClaimCaps<'a> {
    pub kind: MarketKind,
    pub tier: Option<Tier>,
    pub vault_value: u128,
    /// A binary's feed: every binary's LP allocation on it after the bind.
    pub feed_binaries: Option<u128>,
    /// An event market's tags: each tag's LP allocation after the bind.
    pub tags: &'a [u128],
}

/// Sections 8.7 and 11.1 to 11.3, checked once a claim bind has counted its market's new share of
/// the lock and set aside what it added to the lock. The book must pass its bound, and the
/// market's largest payout less its premiums must fit its app's available backing plus the
/// market's LP cap (TailRiskLimit). The share's backing part must fit the backing the app's other
/// covers leave, an app on starting capacity must stay within its limits, LP allocation within the
/// per-market, per-feed binary, per-tag and per-app caps, and vault reserves within 50% of the
/// vault (CapacityExceeded).
pub fn bind_refusal(
    app: &App,
    vault: &Vault,
    reserve: &SharedReserve,
    totals: &ClaimTotals,
    share: &ShareUse,
    caps: &ClaimCaps,
) -> Result<()> {
    require!(!reserve.failing(), CalderError::TailRiskLimit);
    let capacity = &share.capacity;
    let cap_bps = per_market_cap_bps(caps.kind, caps.tier)?;
    let others = sub(app.capacity.backing_used, u128::from(capacity.backing_used))?;
    per_market_refusal(&PerMarketCheck {
        yes_payout: u128::from(totals.yes_shares),
        no_payout: u128::from(totals.no_shares),
        premiums: u128::from(totals.premiums),
        available_backing: signed_sub(signed(app.ledger.backing)?, signed(others)?)?,
        lp_cap: cap_of(caps.vault_value, cap_bps)?,
    })?;
    if share.starting_capacity {
        starting_capacity_refusal(&StartingCapacityCheck {
            kind: caps.kind,
            tier: caps.tier,
            added: 0,
            app_used: app.capacity.starting_capacity_used,
            all_apps_used: u128::from(vault.starting_capacity_used),
            vault_value: caps.vault_value,
        })?;
    } else {
        let needed = backing_used_for(u128::from(capacity.capacity_used), capacity.ratio)?;
        backing_refusal(app.ledger.backing, add(others, needed)?)?;
    }
    lp_cap_refusal(&LpCapCheck {
        vault_value: caps.vault_value,
        lp_added: 0,
        market: LpCap { lp_allocation: u128::from(capacity.lp_allocation), cap_bps },
        app_lp_allocation: app.capacity.lp_allocation,
        feed_binaries: caps.feed_binaries.map(|lp_allocation| LpCap { lp_allocation, cap_bps }),
        tags: caps.tags,
    })?;
    vault_reserves_refusal(vault.reserves(reserve)?, caps.vault_value)?;
    Ok(())
}

/// A claim market's effective ratio (section 11.1), and Calder's fee rate on it with the app's
/// flow fee multiplier (sections 11.6 and 13).
pub struct ClaimRates {
    pub ratio: u128,
    pub fee_bps: u128,
    pub fee_multiplier: u128,
}

impl ClaimRates {
    pub fn of(app: &App, kind: MarketKind, tier: Option<Tier>, now: i64) -> Result<Self> {
        let (capacity_multiplier, fee_multiplier) = app.flow.multipliers(now)?;
        Ok(Self {
            ratio: effective_ratio(tier_ratio(kind, tier)?, capacity_multiplier)?,
            fee_bps: calder_fee_bps(kind, tier)?,
            fee_multiplier,
        })
    }

    /// Calder's binary or event trading fee on a claim's cost or proceeds, and the app fee on top.
    pub fn fees(&self, base: u128, app: &App) -> MathResult<ClaimFees> {
        Ok(ClaimFees {
            calder: trading_fee(base, self.fee_bps, self.fee_multiplier)?,
            app: trading_fee(base, u128::from(app.fee_bps), SCALE)?,
        })
    }
}

/// The fees on a claim's cost or proceeds (section 13).
#[derive(Clone, Copy)]
pub struct ClaimFees {
    pub calder: u128,
    pub app: u128,
}

impl ClaimFees {
    /// A sale's fees come out of its proceeds: Calder's first, then the app's, each capped by what
    /// is left.
    pub fn within(self, proceeds: u128) -> Self {
        let calder = self.calder.min(proceeds);
        Self { calder, app: self.app.min(proceeds - calder) }
    }

    pub fn total(&self) -> MathResult<u128> {
        add(self.calder, self.app)
    }

    /// Splits Calder's fee by the market's ratio with the app's capacity as it stands (section
    /// 12.2), and accrues the app fee to the app.
    pub fn credit(&self, app: &mut App, vault: &mut Vault, ratio: u128) -> Result<()> {
        app.credit_fees(vault, ratio, self.calder)?;
        app.fees_owed = add_u64(app.fees_owed, self.app)?;
        Ok(())
    }
}

/// Section 12.4: books a sale on its app's ledger. Proceeds above the sold shares' own premium are
/// a trading loss, paid by the app's backing, its fee reserve and then LPs through the shared
/// reserve; a premium above the proceeds is a trading gain (section 12.3).
pub fn book_sale(
    app: &mut App,
    vault: &mut Vault,
    reserve: &mut SharedReserve,
    sale: &ClaimSale,
    ratio: u128,
) -> Result<()> {
    app.book_gain(vault, ratio, sale.trading_gain)?;
    let lps = app.book_loss(vault, sale.trading_loss)?;
    reserve.pay_loss(lps)?;
    Ok(())
}

/// Section 8.7 once a bind or sale has refreshed the lock: what the trade added to the book's
/// deficit (`deficit_before` being the deficit it started from) is set aside from free LP capital
/// as far as it reaches.
pub fn set_aside(vault: &Vault, reserve: &mut SharedReserve, deficit_before: u64) -> Result<()> {
    let free = vault.free_capital(reserve)?;
    reserve.rebalance(deficit_before, free)?;
    Ok(())
}

/// The token accounts a claim's payments move between. Premiums, proceeds and payouts all go
/// through the vault's token account, where each market's premiums are held (section 8.5).
pub struct ClaimTokens<'info> {
    pub token_program: AccountInfo<'info>,
    pub vault_tokens: AccountInfo<'info>,
    pub owner_usdc: AccountInfo<'info>,
}

impl<'info> ClaimTokens<'info> {
    /// Moves a buyer's cost and fees into the vault's token account, signed by the buyer.
    pub fn pay_in(&self, owner: &AccountInfo<'info>, amount: u128) -> Result<()> {
        if amount == 0 {
            return Ok(());
        }
        let accounts =
            Transfer { from: self.owner_usdc.clone(), to: self.vault_tokens.clone(), authority: owner.clone() };
        token::transfer(CpiContext::new(self.token_program.clone(), accounts), to_u64(amount)?)
    }

    /// Pays the claim's owner out of the vault's token account, signed by the vault.
    pub fn pay_out(&self, vault: &Account<'info, Vault>, amount: u128) -> Result<()> {
        if amount == 0 {
            return Ok(());
        }
        pay_from_vault(&self.token_program, vault, &self.vault_tokens, &self.owner_usdc, to_u64(amount)?)
    }
}

/// A claim bind or sale as its markout record measures it (section 11.6).
pub struct ClaimFill {
    pub market: Pubkey,
    pub app: Pubkey,
    pub payer: Pubkey,
    pub side: TradeSide,
    /// The publish time of the Pyth price the fill used, or the readAt of its relayer update.
    pub price_time: i64,
    /// The binary's tier trading fee or the event trading fee: its markout's fee rate.
    pub fee_bps: u128,
    pub terms: FillTerms,
}

impl ClaimFill {
    /// Counts the fill on its market and in its app's flow score, and returns its markout record,
    /// numbered by the market's fill count.
    pub fn record(self, fills: &mut u64, app: &mut App, now: i64, bump: u8) -> Result<Fill> {
        let index = *fills;
        *fills = index.checked_add(1).ok_or(CalderError::MathOverflow)?;
        app.flow.record_fill(now)?;
        Ok(Fill {
            market: self.market,
            app: self.app,
            index,
            payer: self.payer,
            side: self.side,
            price_time: self.price_time,
            fee_bps: to_u64(self.fee_bps)?,
            terms: self.terms,
            markouts: [None; 3],
            bump,
        })
    }
}
