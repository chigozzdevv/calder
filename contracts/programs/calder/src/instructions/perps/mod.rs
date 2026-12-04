//! Perp covers (section 7): binding, changing, closing and renewing positions, and the steps the
//! perp keeper jobs share with them. Every formula comes from src/math.

pub mod adjust;
pub mod bind;
pub mod close;
pub mod renew;
pub mod update;

use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, TokenAccount, Transfer};

use crate::errors::CalderError;
use crate::instructions::{close_account, pay_from_vault, require_app_approval, signed_message, SignedMessage};
use crate::math::capacity::{
    backing_refusal, backing_used_for, cap_of, lp_cap_refusal, per_market_cap_bps, starting_capacity_refusal,
    tier_ratio, vault_reserves_refusal, LpCap, LpCapCheck, StartingCapacityCheck,
};
use crate::math::fees::{borrow_fees_owed, calder_fee_bps};
use crate::math::netting::{add_to_feed, net_worst_case, remove_from_feed, FeedNetting};
use crate::math::risk::{closed_portion, effective_max_move_bps, max_move_limit_bps, PositionPortion};
use crate::math::spread::{close_price, skew_spread};
use crate::math::waterfall::Settlement;
use crate::math::{add, add_u64, mul, signed, signed_add, signed_sub, sub, sub_u64, to_u64, MathResult, Side, TradeSide};
use crate::state::{
    App, AppAuthorization, Feed, Fill, FillTerms, MarketKind, OraclePrice, PerpMarket, PerpSide, Position,
    SharedReserve, Vault, COVER_SEED,
};

/// The kinds of message a backend signer signs for perps (section 15), each followed in the signed
/// bytes by the SHA-256 digest of its fields' Borsh encoding (see `signed_message`).
pub const BIND_KIND: &[u8] = b"perp";
pub const RENEW_KIND: &[u8] = b"renew";
pub const AUTO_RENEW_KIND: &[u8] = b"auto-renew";
pub const CLOSE_KIND: &[u8] = b"close";

/// A perp bind's terms (sections 15 and 19). `price` is the quote's price in the feed's Pyth
/// precision, and the fill may move from it by at most `slippage_bps` against the trader; a
/// program-id app passes its limit price with no slippage. `nonce` seeds the new cover.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct PerpOrder {
    pub side: Side,
    pub size: u64,
    pub collateral: u64,
    pub price: u64,
    pub slippage_bps: u64,
    pub auto_renew: bool,
    pub nonce: u64,
}

/// A backend-signer app's approval of a bind: whether it approves auto-renewal, and its expiry.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct BindApproval {
    pub auto_renew: bool,
    pub expires_at: i64,
}

/// A backend-signer app's approval of a claim bind, a renewal, turning auto-renewal on, or its own
/// close: the last second it can be used. A position-bound message carries the position's
/// `next_nonce`, and a claim bind's its cover's nonce, so each approval works once.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SignerApproval {
    pub expires_at: i64,
}

/// What a backend signer signs to approve a bind (`BIND_KIND`).
#[derive(AnchorSerialize)]
pub struct BindAuthorization {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: Side,
    pub size: u64,
    pub collateral: u64,
    pub price: u64,
    pub auto_renew: bool,
    pub nonce: u64,
    pub expires_at: i64,
}

/// What a backend signer signs to approve a renewal (`RENEW_KIND`) or turning auto-renewal on
/// (`AUTO_RENEW_KIND`) for one position.
#[derive(AnchorSerialize)]
pub struct PositionAuthorization {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub nonce: u64,
    pub expires_at: i64,
}

/// What a backend signer signs to close or reduce a position its app bound (`CLOSE_KIND`).
#[derive(AnchorSerialize)]
pub struct CloseAuthorization {
    pub position: Pubkey,
    pub size: Option<u64>,
    pub limit_price: Option<u64>,
    pub nonce: u64,
    pub expires_at: i64,
}

/// Add or remove collateral (section 7.3).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub enum Adjustment {
    Add(u64),
    Remove(u64),
}

/// The owner's settings changes after bind (section 7.8); a field left out stays as it is.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct PositionSettings {
    pub app_can_close: Option<bool>,
    pub auto_renew: Option<bool>,
}

/// What a market allows a new or renewing position now (sections 6.3 and 7.2): its max leverage and
/// max move capped at the feed's current tier and max move limit, and the tier's values.
pub struct PerpLimits {
    pub max_leverage: u128,
    pub max_move_bps: u128,
    pub tier_ratio: u128,
    pub fee_bps: u128,
    pub maintenance_margin_bps: u128,
    pub max_skew_spread_bps: u128,
}

pub fn perp_limits(market: &PerpMarket, feed: &Feed) -> MathResult<PerpLimits> {
    let limits = feed.tier.limits();
    let move_limit = max_move_limit_bps(u128::from(feed.typical_daily_move_bps))?;
    Ok(PerpLimits {
        max_leverage: u128::from(market.max_leverage).min(limits.max_leverage),
        max_move_bps: effective_max_move_bps(u128::from(market.max_move_bps), move_limit),
        tier_ratio: tier_ratio(MarketKind::Perp, Some(feed.tier))?,
        fee_bps: calder_fee_bps(MarketKind::Perp, Some(feed.tier))?,
        maintenance_margin_bps: limits.maintenance_margin_bps,
        max_skew_spread_bps: limits.max_skew_spread_bps,
    })
}

/// Opening a long or closing a short buys; opening a short or closing a long sells.
pub fn trade_side(side: Side, opening: bool) -> TradeSide {
    match (side, opening) {
        (Side::Long, true) | (Side::Short, false) => TradeSide::Buy,
        (Side::Long, false) | (Side::Short, true) => TradeSide::Sell,
    }
}

/// The feed net cap in USDC: the registry's share of the vault's value (section 7.1).
pub fn feed_net_cap(feed: &Feed, vault_value: u128) -> MathResult<u128> {
    cap_of(vault_value, u128::from(feed.feed_net_cap_bps))
}

/// The vault's net size on a feed (longs minus shorts) after a trade of `size`: a buy adds to it.
pub fn net_after(net_before: i128, trade: TradeSide, size: u128) -> MathResult<i128> {
    match trade {
        TradeSide::Buy => signed_add(net_before, signed(size)?),
        TradeSide::Sell => signed_sub(net_before, signed(size)?),
    }
}

/// The price `size` of a position closes at (section 7.1): a sale for a long and a purchase for a
/// short, moved by the confidence band and by the skew spread of the net exposure the close leaves.
pub fn closing_price(
    side: Side,
    oracle: &OraclePrice,
    feed: &Feed,
    size: u128,
    vault_value: u128,
    max_skew_spread_bps: u128,
) -> MathResult<u128> {
    let before = feed.net_size();
    let after = net_after(before, trade_side(side, false), size)?;
    let skew = skew_spread(oracle.price, max_skew_spread_bps, before, after, feed_net_cap(feed, vault_value)?)?;
    close_price(side, oracle.price, oracle.conf, skew)
}

/// Section 15: the app's approval of a renewal (`RENEW_KIND`) or of turning auto-renewal on
/// (`AUTO_RENEW_KIND`) for one position. A backend signer's approval uses up the position's nonce.
pub fn require_position_approval(
    kind: &[u8],
    position: &mut Account<Position>,
    app: &App,
    app_address: Option<&AccountInfo>,
    instructions: &AccountInfo,
    approval: Option<SignerApproval>,
    now: i64,
) -> Result<()> {
    let signed = match app.authorization {
        AppAuthorization::Program(_) => None,
        AppAuthorization::Signer(_) => {
            let approval = approval.ok_or(CalderError::Unauthorized)?;
            let fields = PositionAuthorization {
                position: position.key(),
                owner: position.owner,
                nonce: position.next_nonce,
                expires_at: approval.expires_at,
            };
            Some(SignedMessage { message: signed_message(kind, &fields)?, expires_at: approval.expires_at })
        }
    };
    let uses_nonce = signed.is_some();
    require_app_approval(app, app_address, instructions, signed, now)?;
    if uses_nonce {
        position.next_nonce = position.next_nonce.checked_add(1).ok_or(CalderError::MathOverflow)?;
    }
    Ok(())
}

/// A position's terms, or a closing part of them, as its market side, its feed's netting and the
/// vault's count see them.
#[derive(Clone, Copy)]
pub struct PerpTerms {
    pub side: Side,
    pub size: u128,
    pub collateral: u128,
    pub quantity: u128,
    pub entry_price: u128,
    pub reserve: u128,
    pub stored_index: u128,
}

impl PerpTerms {
    pub fn of(position: &Position) -> Self {
        Self {
            side: position.side,
            size: u128::from(position.size),
            collateral: u128::from(position.collateral),
            quantity: position.quantity,
            entry_price: u128::from(position.entry_price),
            reserve: u128::from(position.reserve),
            stored_index: position.stored_index,
        }
    }

    fn portion(position: &Position, portion: &PositionPortion) -> Self {
        Self {
            size: portion.size,
            collateral: portion.collateral,
            quantity: portion.quantity,
            reserve: portion.reserve,
            ..Self::of(position)
        }
    }
}

fn side_of(market: &mut PerpMarket, side: Side) -> &mut PerpSide {
    match side {
        Side::Long => &mut market.longs,
        Side::Short => &mut market.shorts,
    }
}

fn feed_size_of(feed: &mut Feed, side: Side) -> &mut u64 {
    match side {
        Side::Long => &mut feed.long_size,
        Side::Short => &mut feed.short_size,
    }
}

/// Stores a feed's new netting state and carries the change in its net worst case into the
/// vault's sum over feeds (section 11.5).
fn set_netting(feed: &mut Feed, vault: &mut Vault, netting: FeedNetting) -> Result<()> {
    let previous = u128::from(feed.net_worst_case);
    let next = net_worst_case(&netting)?;
    feed.netting = netting;
    feed.net_worst_case = to_u64(next)?;
    vault.positions_worst_case = sub_u64(add_u64(vault.positions_worst_case, next)?, previous)?;
    Ok(())
}

/// Adds a position's terms (a bind, or a renewal's new terms) to its market side, its feed's
/// netting and net size, and the vault's worst case (sections 7.5 and 11.5).
pub fn add_exposure(market: &mut PerpMarket, feed: &mut Feed, vault: &mut Vault, terms: &PerpTerms) -> Result<()> {
    let side = side_of(market, terms.side);
    side.positions = side.positions.checked_add(1).ok_or(CalderError::MathOverflow)?;
    side.size = add_u64(side.size, terms.size)?;
    side.collateral = add_u64(side.collateral, terms.collateral)?;
    side.quantity = add(side.quantity, terms.quantity)?;
    side.quantity_entry = add(side.quantity_entry, mul(terms.quantity, terms.entry_price)?)?;
    side.reserve = add_u64(side.reserve, terms.reserve)?;
    side.reserve_index = add(side.reserve_index, mul(terms.reserve, terms.stored_index)?)?;
    let feed_size = feed_size_of(feed, terms.side);
    *feed_size = add_u64(*feed_size, terms.size)?;
    let netting = add_to_feed(&feed.netting, terms.side, terms.quantity, terms.reserve, terms.entry_price)?;
    set_netting(feed, vault, netting)
}

/// Removes a position's terms or a closing part of them, with `whole` when the position leaves its
/// market side (sections 7.3 and 11.5).
pub fn remove_exposure(
    market: &mut PerpMarket,
    feed: &mut Feed,
    vault: &mut Vault,
    terms: &PerpTerms,
    whole: bool,
) -> Result<()> {
    let side = side_of(market, terms.side);
    if whole {
        side.positions = side.positions.checked_sub(1).ok_or(CalderError::MathOverflow)?;
    }
    side.size = sub_u64(side.size, terms.size)?;
    side.collateral = sub_u64(side.collateral, terms.collateral)?;
    side.quantity = sub(side.quantity, terms.quantity)?;
    side.quantity_entry = sub(side.quantity_entry, mul(terms.quantity, terms.entry_price)?)?;
    side.reserve = sub_u64(side.reserve, terms.reserve)?;
    side.reserve_index = sub(side.reserve_index, mul(terms.reserve, terms.stored_index)?)?;
    let feed_size = feed_size_of(feed, terms.side);
    *feed_size = sub_u64(*feed_size, terms.size)?;
    let netting = remove_from_feed(&feed.netting, terms.side, terms.quantity, terms.reserve)?;
    set_netting(feed, vault, netting)
}

/// What a position, or part of its reserve, uses of its app's capacity (section 11.1): the
/// reserve, its backing part at the market's effective ratio (none on starting capacity, section
/// 11.2), and the rest as LP allocation.
#[derive(Clone, Copy)]
pub struct CoverCapacity {
    pub reserve: u128,
    pub backing_used: u128,
    pub ratio: u128,
    pub starting_capacity: bool,
}

impl CoverCapacity {
    pub fn new(reserve: u128, ratio: u128, starting_capacity: bool) -> MathResult<Self> {
        let backing_used = if starting_capacity { 0 } else { backing_used_for(reserve, ratio)? };
        Ok(Self { reserve, backing_used, ratio, starting_capacity })
    }

    pub fn of(position: &Position) -> MathResult<Self> {
        Self::new(u128::from(position.reserve), position.ratio, position.starting_capacity)
    }

    /// What closing `reserve_closed` of a position's reserve frees: what the position uses before
    /// less what it uses after, so a series of partial closes frees exactly what the bind added.
    pub fn closed_part(position: &Position, reserve_closed: u128) -> MathResult<Self> {
        let before = Self::of(position)?;
        let after = Self::new(sub(before.reserve, reserve_closed)?, position.ratio, position.starting_capacity)?;
        Ok(Self { reserve: reserve_closed, backing_used: sub(before.backing_used, after.backing_used)?, ..before })
    }

    fn lp_allocation(&self) -> MathResult<u128> {
        sub(self.reserve, self.backing_used)
    }
}

pub fn add_capacity(market: &mut PerpMarket, app: &mut App, vault: &mut Vault, cover: &CoverCapacity) -> Result<()> {
    let lp_allocation = cover.lp_allocation()?;
    let used = &mut market.capacity;
    used.capacity_used = add_u64(used.capacity_used, cover.reserve)?;
    used.backing_used = add_u64(used.backing_used, cover.backing_used)?;
    used.lp_allocation = add_u64(used.lp_allocation, lp_allocation)?;
    used.ratio = cover.ratio;
    let app_used = &mut app.capacity;
    app_used.capacity_used = add(app_used.capacity_used, cover.reserve)?;
    app_used.backing_used = add(app_used.backing_used, cover.backing_used)?;
    app_used.lp_allocation = add(app_used.lp_allocation, lp_allocation)?;
    app_used.weighted_capacity = add(app_used.weighted_capacity, mul(cover.reserve, cover.ratio)?)?;
    if cover.starting_capacity {
        app_used.starting_capacity_used = add(app_used.starting_capacity_used, cover.reserve)?;
        vault.starting_capacity_used = add_u64(vault.starting_capacity_used, cover.reserve)?;
    }
    Ok(())
}

pub fn release_capacity(
    market: &mut PerpMarket,
    app: &mut App,
    vault: &mut Vault,
    cover: &CoverCapacity,
) -> Result<()> {
    let lp_allocation = cover.lp_allocation()?;
    let used = &mut market.capacity;
    used.capacity_used = sub_u64(used.capacity_used, cover.reserve)?;
    used.backing_used = sub_u64(used.backing_used, cover.backing_used)?;
    used.lp_allocation = sub_u64(used.lp_allocation, lp_allocation)?;
    let app_used = &mut app.capacity;
    app_used.capacity_used = sub(app_used.capacity_used, cover.reserve)?;
    app_used.backing_used = sub(app_used.backing_used, cover.backing_used)?;
    app_used.lp_allocation = sub(app_used.lp_allocation, lp_allocation)?;
    app_used.weighted_capacity = sub(app_used.weighted_capacity, mul(cover.reserve, cover.ratio)?)?;
    if cover.starting_capacity {
        app_used.starting_capacity_used = sub(app_used.starting_capacity_used, cover.reserve)?;
        vault.starting_capacity_used = sub_u64(vault.starting_capacity_used, cover.reserve)?;
    }
    Ok(())
}

/// Sections 11.1 to 11.3, checked once a bind or renewal has added its cover: the app's backing
/// covers the backing all its covers use, an app on starting capacity stays within its limits, LP
/// allocation stays within the per-market and per-app caps, and vault reserves within 50% of the
/// vault. Any failure is CapacityExceeded.
pub fn capacity_refusal(
    app: &App,
    market: &PerpMarket,
    feed: &Feed,
    vault: &Vault,
    shared_reserve: &SharedReserve,
    vault_value: u128,
) -> Result<()> {
    if app.on_starting_capacity() {
        starting_capacity_refusal(&StartingCapacityCheck {
            kind: MarketKind::Perp,
            tier: Some(feed.tier),
            added: 0,
            app_used: app.capacity.starting_capacity_used,
            all_apps_used: u128::from(vault.starting_capacity_used),
            vault_value,
        })?;
    }
    backing_refusal(app.ledger.backing, app.capacity.backing_used)?;
    lp_cap_refusal(&LpCapCheck {
        vault_value,
        lp_added: 0,
        market: LpCap {
            lp_allocation: u128::from(market.capacity.lp_allocation),
            cap_bps: per_market_cap_bps(MarketKind::Perp, Some(feed.tier))?,
        },
        app_lp_allocation: app.capacity.lp_allocation,
        feed_binaries: None,
        tags: &[],
    })?;
    vault_reserves_refusal(vault.reserves(shared_reserve)?, vault_value)?;
    Ok(())
}

/// Section 7.5: a position's borrow fees owed at the current index.
pub fn borrow_owed(position: &Position, index: u128) -> MathResult<u128> {
    borrow_fees_owed(u128::from(position.reserve), index, position.stored_index)
}

/// The token accounts a cover's payments move between.
pub struct CoverTokens<'info> {
    pub token_program: AccountInfo<'info>,
    pub escrow: AccountInfo<'info>,
    pub vault_tokens: AccountInfo<'info>,
    pub owner_usdc: AccountInfo<'info>,
}

impl<'info> CoverTokens<'info> {
    /// Moves USDC from the owner's account, signed by the owner.
    pub fn pay_from_owner(&self, owner: &AccountInfo<'info>, to: &AccountInfo<'info>, amount: u128) -> Result<()> {
        if amount == 0 {
            return Ok(());
        }
        let accounts = Transfer { from: self.owner_usdc.clone(), to: to.clone(), authority: owner.clone() };
        token::transfer(CpiContext::new(self.token_program.clone(), accounts), to_u64(amount)?)
    }

    /// Pays USDC out of the position's escrow, signed by the position, the escrow's authority.
    pub fn pay_from_escrow(
        &self,
        position: &Account<'info, Position>,
        to: &AccountInfo<'info>,
        amount: u128,
    ) -> Result<()> {
        if amount == 0 {
            return Ok(());
        }
        let nonce = position.nonce.to_le_bytes();
        let bump = [position.bump];
        let seeds: &[&[u8]] = &[COVER_SEED, position.app.as_ref(), position.owner.as_ref(), &nonce, &bump];
        let accounts = Transfer { from: self.escrow.clone(), to: to.clone(), authority: position.to_account_info() };
        token::transfer(CpiContext::new_with_signer(self.token_program.clone(), accounts, &[seeds]), to_u64(amount)?)
    }

    /// Pays USDC out of the vault's token account, signed by the vault.
    pub fn pay_from_vault(&self, vault: &Account<'info, Vault>, to: &AccountInfo<'info>, amount: u128) -> Result<()> {
        if amount == 0 {
            return Ok(());
        }
        pay_from_vault(&self.token_program, vault, &self.vault_tokens, to, to_u64(amount)?)
    }

    /// Pays out a settled portion (sections 7.3, 7.4 and 12): the collateral it drew on moves from
    /// the escrow into the vault, which pays the owner and any keeper or liquidator reward, since a
    /// trader's win is paid from vault capital.
    pub fn pay_settlement(
        &self,
        vault: &Account<'info, Vault>,
        position: &Account<'info, Position>,
        collateral: u128,
        settlement: &Settlement,
        reward_to: Option<&AccountInfo<'info>>,
    ) -> Result<()> {
        self.pay_from_escrow(position, &self.vault_tokens, collateral)?;
        self.pay_from_vault(vault, &self.owner_usdc, settlement.to_owner)?;
        if let Some(destination) = reward_to {
            self.pay_from_vault(vault, destination, settlement.reward_paid)?;
        }
        Ok(())
    }

    /// Closes a fully closed cover (section 4.3): anything still in its escrow goes to the owner's
    /// USDC account, and the escrow's and the position's rent to the owner.
    pub fn close_cover(
        &self,
        position: &Account<'info, Position>,
        escrow: &mut Account<'info, TokenAccount>,
        owner: &AccountInfo<'info>,
    ) -> Result<()> {
        escrow.reload()?;
        self.pay_from_escrow(position, &self.owner_usdc, u128::from(escrow.amount))?;
        let nonce = position.nonce.to_le_bytes();
        let bump = [position.bump];
        let seeds: &[&[u8]] = &[COVER_SEED, position.app.as_ref(), position.owner.as_ref(), &nonce, &bump];
        let authority = position.to_account_info();
        let closing = CloseAccount { account: self.escrow.clone(), destination: owner.clone(), authority };
        token::close_account(CpiContext::new_with_signer(self.token_program.clone(), closing, &[seeds]))?;
        close_account(&position.to_account_info(), owner)
    }
}

/// Section 7.5: takes a touched position's borrow fees owed from its collateral into the vault,
/// splits them (section 12.2) with the position still counted, and resets its stored index.
/// Returns the fees taken.
pub fn charge_borrow_fees<'info>(
    tokens: &CoverTokens<'info>,
    position: &mut Account<'info, Position>,
    market: &mut PerpMarket,
    vault: &mut Vault,
    app: &mut App,
    index: u128,
) -> Result<u128> {
    let paid = borrow_owed(position, index)?.min(u128::from(position.collateral));
    tokens.pay_from_escrow(position, &tokens.vault_tokens, paid)?;
    app.credit_fees(vault, position.ratio, paid)?;
    let side = side_of(market, position.side);
    let accrued = mul(u128::from(position.reserve), sub(index, position.stored_index)?)?;
    side.reserve_index = add(side.reserve_index, accrued)?;
    side.collateral = sub_u64(side.collateral, paid)?;
    position.collateral = sub_u64(position.collateral, paid)?;
    position.stored_index = index;
    position.borrow_fees_paid = add_u64(position.borrow_fees_paid, paid)?;
    Ok(paid)
}

/// Collateral the owner adds or takes out, in the position and its market side (section 7.3).
pub fn add_collateral(position: &mut Position, market: &mut PerpMarket, amount: u128) -> Result<()> {
    position.collateral = add_u64(position.collateral, amount)?;
    let side = side_of(market, position.side);
    side.collateral = add_u64(side.collateral, amount)?;
    Ok(())
}

pub fn remove_collateral(position: &mut Position, market: &mut PerpMarket, amount: u128) -> Result<()> {
    position.collateral = sub_u64(position.collateral, amount)?;
    let side = side_of(market, position.side);
    side.collateral = sub_u64(side.collateral, amount)?;
    Ok(())
}

/// The part of a position that closes: all of it, or `size` of it with the same fraction of its
/// quantity, collateral and reserve (section 7.3).
pub fn closing_portion(position: &Position, size: u128) -> MathResult<PositionPortion> {
    closed_portion(
        &PositionPortion {
            size: u128::from(position.size),
            quantity: position.quantity,
            collateral: u128::from(position.collateral),
            reserve: u128::from(position.reserve),
        },
        size,
    )
}

/// Books a closing portion's settlement through its app's ledger, then releases what the portion
/// used (sections 7.3, 7.4, 11.1, 11.5 and 12). The result is booked while the app's capacity still
/// counts the cover, as section 12.2 measures the fee reserve limit and the blended cut: borrow
/// fees are split first, then the trading result (a trader's loss is a gain, a trader's win a
/// loss), then Calder's closing fee, and the app fee accrues to the app.
pub fn settle_portion(
    market: &mut PerpMarket,
    feed: &mut Feed,
    vault: &mut Vault,
    app: &mut App,
    position: &mut Position,
    portion: &PositionPortion,
    settlement: &Settlement,
) -> Result<()> {
    let ratio = position.ratio;
    app.credit_fees(vault, ratio, settlement.borrow_fees_paid)?;
    app.book_gain(vault, ratio, settlement.loss_collected)?;
    app.book_loss(vault, settlement.trader_win)?;
    app.credit_fees(vault, ratio, settlement.calder_fee_paid)?;
    app.fees_owed = add_u64(app.fees_owed, settlement.app_fee_paid)?;

    let whole = portion.size == u128::from(position.size);
    release_capacity(market, app, vault, &CoverCapacity::closed_part(position, portion.reserve)?)?;
    remove_exposure(market, feed, vault, &PerpTerms::portion(position, portion), whole)?;
    position.size = sub_u64(position.size, portion.size)?;
    position.quantity = sub(position.quantity, portion.quantity)?;
    position.collateral = sub_u64(position.collateral, portion.collateral)?;
    position.reserve = sub_u64(position.reserve, portion.reserve)?;
    Ok(())
}

/// A fill (a bind, or an owner's or app's close) as its markout record measures it (section 11.6).
pub struct PerpFill {
    pub market: Pubkey,
    pub app: Pubkey,
    pub payer: Pubkey,
    pub side: TradeSide,
    pub quantity: u128,
    pub size: u128,
    pub fee_bps: u128,
}

impl PerpFill {
    /// Counts the fill on its market and in its app's flow score, and returns its markout record,
    /// numbered by the market's fill count: measured from the Pyth price the fill used, with its
    /// quantity and size as the base and the tier's trading fee as its market's fee rate.
    pub fn record(
        self,
        market: &mut PerpMarket,
        app: &mut App,
        oracle: &OraclePrice,
        now: i64,
        bump: u8,
    ) -> Result<Fill> {
        let index = market.fills;
        market.fills = index.checked_add(1).ok_or(CalderError::MathOverflow)?;
        app.flow.record_fill(now)?;
        Ok(Fill {
            market: self.market,
            app: self.app,
            index,
            payer: self.payer,
            side: self.side,
            price_time: oracle.publish_time,
            fee_bps: to_u64(self.fee_bps)?,
            terms: FillTerms::Perp { price: to_u64(oracle.price)?, quantity: self.quantity, size: to_u64(self.size)? },
            markouts: [None; 3],
            bump,
        })
    }
}
