use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::errors::CalderError;
use crate::events::PositionLiquidated;
use crate::instructions::perps::{
    borrow_owed, closing_portion, closing_price, perp_limits, settle_portion, CoverTokens, PerpTerms,
};
use crate::math::risk::{equity, is_liquidatable, pnl};
use crate::math::waterfall::liquidate;
use crate::math::{to_i64, to_u64};
use crate::state::{App, Feed, PerpMarket, Position, SharedReserve, Vault};

#[derive(Accounts)]
pub struct LiquidatePosition<'info> {
    pub liquidator: Signer<'info>,
    #[account(
        mut,
        has_one = app @ CalderError::InvalidAccount,
        has_one = market @ CalderError::InvalidAccount,
        has_one = feed @ CalderError::InvalidAccount
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut)]
    pub market: Box<Account<'info, PerpMarket>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut, seeds = [Position::ESCROW_SEED, position.key().as_ref()], bump = position.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    /// CHECK: the position's owner, who receives what is left of the collateral and the cover's rent.
    #[account(mut, address = position.owner @ CalderError::InvalidAccount)]
    pub owner: UncheckedAccount<'info>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    /// Receives the liquidation fee.
    #[account(mut, token::mint = vault.usdc_mint)]
    pub liquidator_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    pub token_program: Program<'info, Token>,
}

/// Section 7.4: anyone liquidates a position whose equity at the closing price, counting its borrow
/// fees owed, is at or below maintenance margin (NotTriggered otherwise). The whole position
/// closes: borrow fees come from the collateral first, then the loss, then the liquidator's 0.5% of
/// size capped at what is left, which replaces the closing fees, and the rest returns to the owner.
/// A loss beyond the collateral is income that never arrived (section 12.5). Liquidations wait
/// while the market is closed.
pub fn liquidate_position(ctx: Context<LiquidatePosition>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require!(accounts.feed.schedule.is_open(now), CalderError::MarketClosed);
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;

    let limits = perp_limits(&accounts.market, &accounts.feed)?;
    let terms = PerpTerms::of(&accounts.position);
    let vault_value = accounts.vault.value(now)?;
    let exit_price =
        closing_price(terms.side, &oracle, &accounts.feed, terms.size, vault_value, limits.max_skew_spread_bps)?;
    let pnl_at_close = pnl(terms.side, terms.quantity, terms.entry_price, exit_price, terms.reserve)?;
    let owed = borrow_owed(&accounts.position, accounts.vault.borrow_index)?;
    let equity_at_close = equity(terms.collateral, pnl_at_close, owed)?;
    require!(is_liquidatable(equity_at_close, terms.size, limits.maintenance_margin_bps)?, CalderError::NotTriggered);

    let settlement = liquidate(terms.collateral, pnl_at_close, owed, terms.size)?;
    let portion = closing_portion(&accounts.position, terms.size)?;
    settle_portion(
        &mut accounts.market,
        &mut accounts.feed,
        &mut accounts.vault,
        &mut accounts.app,
        &mut accounts.position,
        &portion,
        &settlement,
    )?;
    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let liquidator_usdc = accounts.liquidator_usdc.to_account_info();
    let collateral = portion.collateral;
    tokens.pay_settlement(&accounts.vault, &accounts.position, collateral, &settlement, Some(&liquidator_usdc))?;

    emit!(PositionLiquidated {
        position: accounts.position.key(),
        liquidator: accounts.liquidator.key(),
        exit_price: to_u64(exit_price)?,
        pnl: to_i64(pnl_at_close)?,
        borrow_fees: to_u64(settlement.borrow_fees_paid)?,
        liquidation_fee: to_u64(settlement.reward_paid)?,
        shortfall: to_u64(settlement.shortfall)?,
        to_owner: to_u64(settlement.to_owner)?,
    });
    tokens.close_cover(&accounts.position, &mut accounts.escrow, &accounts.owner.to_account_info())
}
