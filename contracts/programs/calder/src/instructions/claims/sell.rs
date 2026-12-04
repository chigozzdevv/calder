use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    binary_price, binary_trading, book_sale, event_price, event_trading, move_allocation, move_share,
    move_tag_allocations, refresh_binary_market, refresh_event_market, remove_claims, set_aside, trade_update,
    unit_shares, ClaimFees, ClaimFill, ClaimRates, ClaimTokens, ShareUse, UnitPricing,
};
use crate::errors::CalderError;
use crate::events::ClaimSold;
use crate::instructions::apps::tags::Groups;
use crate::instructions::{close_account, SignedUpdate};
use crate::math::odds::{claim_proceeds, ClaimPrice};
use crate::math::risk::GroupKey;
use crate::math::spread::slippage_refusal;
use crate::math::waterfall::{claim_sale, ClaimSale};
use crate::math::{sub, sub_u64, to_u64, MathResult, Outcome, TradeSide};
use crate::state::{
    App, BinaryMarket, BinaryUnit, Claim, ClaimTotals, EventMarket, Feed, Fill, FillTerms, MarketKind, Relayer,
    RiskGroup, SharedReserve, Vault,
};

/// What a sale pays (sections 8.10, 9.9, 12.4 and 13): proceeds of at least `min_proceeds`, with
/// the fees taken out of them, paid first from the sold shares' own premium.
struct Sale {
    shares: u128,
    proceeds: u128,
    fees: ClaimFees,
    released: ClaimSale,
}

impl Sale {
    fn of(
        claim: &Claim,
        shares: u64,
        min_proceeds: u64,
        price: &ClaimPrice,
        rates: &ClaimRates,
        app: &App,
    ) -> Result<Self> {
        let sold = u128::from(shares);
        let proceeds = claim_proceeds(sold, price.price)?;
        slippage_refusal(TradeSide::Sell, proceeds, u128::from(min_proceeds))?;
        let released = claim_sale(u128::from(claim.cost), u128::from(claim.shares), sold, proceeds)?;
        Ok(Self { shares: sold, proceeds, fees: rates.fees(proceeds, app)?.within(proceeds), released })
    }

    /// Books the sale while its market's share of the lock still counts in its app's capacity
    /// (section 12.2): the trading result through the app's ledger, then the fees, then the sold
    /// shares and their premium out of the market and the claim book.
    fn book(
        &self,
        app: &mut App,
        vault: &mut Vault,
        reserve: &mut SharedReserve,
        totals: &mut ClaimTotals,
        outcome: Outcome,
        ratio: u128,
    ) -> Result<()> {
        book_sale(app, vault, reserve, &self.released, ratio)?;
        self.fees.credit(app, vault, ratio)?;
        remove_claims(totals, reserve, outcome, self.shares, self.released.premium_released)
    }

    fn to_owner(&self) -> MathResult<u128> {
        sub(self.proceeds, self.fees.total()?)
    }

    /// The shares left in the cover, which keeps the cost of the shares still held.
    fn apply(&self, claim: &mut Claim) -> Result<()> {
        claim.shares = sub_u64(claim.shares, self.shares)?;
        claim.cost = to_u64(self.released.cost_remaining)?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct SellBinaryClaim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = owner @ CalderError::NotOwner,
        has_one = app @ CalderError::InvalidAccount,
        has_one = market @ CalderError::InvalidAccount
    )]
    pub claim: Box<Account<'info, Claim>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, has_one = feed @ CalderError::InvalidAccount, has_one = unit @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, BinaryMarket>>,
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
    #[account(
        init,
        payer = owner,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 8.10: sells shares of a binary claim back before the pre-expiry cutoff at fair odds less
/// the exposure and lag spreads, priced on-chain from Pyth after every strike of the unit is
/// refreshed from that one price. It needs no app approval and works while the pause is on, the
/// app is reduce-only or the book fails its bound. The proceeds are paid first from the sold
/// shares' own premium and the rest through the app's loss order; the lock is recomputed and what
/// the sale adds to it is set aside from free LP capital. The cover closes when no shares are left.
pub fn sell_binary_claim(ctx: Context<SellBinaryClaim>, shares: u64, min_proceeds: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let fill_bump = ctx.bumps.fill;
    let accounts = ctx.accounts;
    binary_trading(&accounts.market, &accounts.feed, now)?;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let pricing = UnitPricing::new(&accounts.market, &accounts.feed, &oracle, now)?;
    let vault_value = accounts.vault.value(now)?;
    let outcome = accounts.claim.outcome;
    let price = binary_price(&accounts.market, &accounts.feed, &pricing, TradeSide::Sell, outcome, vault_value)?;
    let rates = ClaimRates::of(&accounts.app, MarketKind::Binary, Some(accounts.feed.tier), now)?;
    let sale = Sale::of(&accounts.claim, shares, min_proceeds, &price, &rates, &accounts.app)?;

    let deficit_before = accounts.shared_reserve.deficit();
    let previous = ShareUse::of_binary(&accounts.market);
    sale.book(
        &mut accounts.app,
        &mut accounts.vault,
        &mut accounts.shared_reserve,
        &mut accounts.market.claims,
        outcome,
        rates.ratio,
    )?;
    let held = unit_shares(&mut accounts.unit, &accounts.market, outcome)?;
    *held = sub_u64(*held, sale.shares)?;
    let share = refresh_binary_market(
        &mut accounts.market,
        &mut accounts.unit,
        &mut accounts.group,
        &mut accounts.shared_reserve,
        &pricing,
    )?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, rates.ratio)?;
    accounts.market.capacity = next.capacity;
    accounts.market.starting_capacity = next.starting_capacity;
    accounts.feed.binary_lp_allocation = move_allocation(accounts.feed.binary_lp_allocation, &previous, &next)?;
    set_aside(&accounts.vault, &mut accounts.shared_reserve, deficit_before)?;

    let tokens = ClaimTokens {
        token_program: accounts.token_program.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let to_owner = sale.to_owner()?;
    tokens.pay_out(&accounts.vault, to_owner)?;
    sale.apply(&mut accounts.claim)?;
    let terms = FillTerms::Binary {
        outcome,
        fair_value: to_u64(price.fair_odds)?,
        volatility: pricing.volatility,
        shares,
        base: to_u64(sale.proceeds)?,
    };
    let fill = ClaimFill {
        market: accounts.market.key(),
        app: accounts.app.key(),
        payer: accounts.owner.key(),
        side: TradeSide::Sell,
        price_time: oracle.publish_time,
        fee_bps: rates.fee_bps,
        terms,
    }
    .record(&mut accounts.market.fills, &mut accounts.app, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(ClaimSold {
        claim: accounts.claim.key(),
        shares,
        price: to_u64(price.price)?,
        proceeds: to_u64(sale.proceeds)?,
        calder_fee: to_u64(sale.fees.calder)?,
        app_fee: to_u64(sale.fees.app)?,
        to_owner: to_u64(to_owner)?,
        shares_left: accounts.claim.shares,
        fill: fill_index,
    });
    if accounts.claim.shares == 0 {
        close_account(&accounts.claim.to_account_info(), &accounts.owner.to_account_info())?;
    }
    Ok(())
}

#[derive(Accounts)]
pub struct SellEventClaim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = owner @ CalderError::NotOwner,
        has_one = app @ CalderError::InvalidAccount,
        has_one = market @ CalderError::InvalidAccount
    )]
    pub claim: Box<Account<'info, Claim>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut)]
    pub market: Box<Account<'info, EventMarket>>,
    /// The registry record of the relayer key that signed the update.
    pub relayer: Box<Account<'info, Relayer>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    /// CHECK: the instructions sysvar, read for the relayer's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 9.9: sells shares of an event claim back before trading close at the relayed bid for
/// `yes` or 1 − ask for `no`, less the exposure spread, priced on-chain from the relayer's signed
/// update, which must pass the trade rules and moves the market's reference. It needs no app
/// approval and works while the pause is on, the market or app is reduce-only or the book fails its
/// bound. The proceeds are paid first from the sold shares' own premium and the rest through the
/// app's loss order; the lock is recomputed and what the sale adds to it is set aside from free LP
/// capital. The cover closes when no shares are left. The remaining accounts are the claim book
/// groups of the market's tags and every group they lead to, as for `Groups`.
pub fn sell_event_claim<'info>(
    ctx: Context<'_, '_, '_, 'info, SellEventClaim<'info>>,
    shares: u64,
    min_proceeds: u64,
    update: SignedUpdate,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let fill_bump = ctx.bumps.fill;
    let accounts = &mut *ctx.accounts;
    event_trading(&accounts.market, now)?;
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let relayed = trade_update(&mut accounts.market, &accounts.relayer, &accounts.instructions, &update, now)?;
    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let vault_value = accounts.vault.value(now)?;
    let outcome = accounts.claim.outcome;
    let price = event_price(&accounts.market, &groups, &relayed, TradeSide::Sell, outcome, vault_value)?;
    let rates = ClaimRates::of(&accounts.app, MarketKind::Event, None, now)?;
    let sale = Sale::of(&accounts.claim, shares, min_proceeds, &price, &rates, &accounts.app)?;

    let deficit_before = accounts.shared_reserve.deficit();
    let previous = ShareUse::of_event(&accounts.market);
    sale.book(
        &mut accounts.app,
        &mut accounts.vault,
        &mut accounts.shared_reserve,
        &mut accounts.market.claims,
        outcome,
        rates.ratio,
    )?;
    let share = refresh_event_market(&mut accounts.market, &mut groups, &mut accounts.shared_reserve)?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, rates.ratio)?;
    accounts.market.capacity = next.capacity;
    move_tag_allocations(&accounts.market, &mut groups, &previous, &next)?;
    set_aside(&accounts.vault, &mut accounts.shared_reserve, deficit_before)?;
    groups.save()?;

    let tokens = ClaimTokens {
        token_program: accounts.token_program.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let to_owner = sale.to_owner()?;
    tokens.pay_out(&accounts.vault, to_owner)?;
    sale.apply(&mut accounts.claim)?;
    let terms = FillTerms::Event { outcome, update: relayed.prices(), shares, base: to_u64(sale.proceeds)? };
    let fill = ClaimFill {
        market: accounts.market.key(),
        app: accounts.app.key(),
        payer: accounts.owner.key(),
        side: TradeSide::Sell,
        price_time: relayed.read_at,
        fee_bps: rates.fee_bps,
        terms,
    }
    .record(&mut accounts.market.fills, &mut accounts.app, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(ClaimSold {
        claim: accounts.claim.key(),
        shares,
        price: to_u64(price.price)?,
        proceeds: to_u64(sale.proceeds)?,
        calder_fee: to_u64(sale.fees.calder)?,
        app_fee: to_u64(sale.fees.app)?,
        to_owner: to_u64(to_owner)?,
        shares_left: accounts.claim.shares,
        fill: fill_index,
    });
    if accounts.claim.shares == 0 {
        close_account(&accounts.claim.to_account_info(), &accounts.owner.to_account_info())?;
    }
    Ok(())
}
