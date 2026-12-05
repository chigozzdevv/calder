use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::CAP_CLOSE_REWARD;
use crate::errors::CalderError;
use crate::events::PositionCapped;
use crate::instructions::keeper::mark::{mark_perp, MarkPools};
use crate::instructions::perps::{
    borrow_owed, closing_portion, closing_price, perp_limits, settle_portion, CoverTokens, PerpTerms,
};
use crate::math::fees::trading_fee;
use crate::math::risk::{cap_reached, pnl};
use crate::math::waterfall::settle_position;
use crate::math::{positive_part, to_u64, SCALE};
use crate::state::{App, Backing, Feed, PerpMarket, Position, SharedReserve, Vault};

#[derive(Accounts)]
pub struct CapPosition<'info> {
    pub keeper: Signer<'info>,
    #[account(
        mut,
        has_one = app @ CalderError::InvalidAccount,
        has_one = market @ CalderError::InvalidAccount,
        has_one = feed @ CalderError::InvalidAccount
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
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
    /// CHECK: Address constrained to the position owner.
    #[account(mut, address = position.owner @ CalderError::InvalidAccount)]
    pub owner: UncheckedAccount<'info>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint)]
    pub keeper_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    pub token_program: Program<'info, Token>,
}

pub fn cap_position(ctx: Context<CapPosition>) -> Result<()> {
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
    require!(
        cap_reached(terms.side, u128::from(accounts.position.cap_price), exit_price),
        CalderError::NotTriggered
    );

    let profit = pnl(terms.side, terms.quantity, terms.entry_price, exit_price, terms.reserve)?;
    let owed = borrow_owed(&accounts.position, accounts.vault.borrow_index)?;
    let (_, fee_multiplier) = accounts.app.flow.multipliers(now)?;
    let calder_fee = trading_fee(terms.size, limits.fee_bps, fee_multiplier)?;
    let app_fee = trading_fee(terms.size, u128::from(accounts.app.fee_bps), SCALE)?;
    let settlement = settle_position(terms.collateral, profit, owed, calder_fee, app_fee, CAP_CLOSE_REWARD)?;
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
    let pools = MarkPools { app: &accounts.app, vault: &mut accounts.vault, backing: &mut accounts.backing };
    mark_perp(&mut accounts.market, accounts.feed.tier, oracle.price, false, pools, now)?;
    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let keeper_usdc = accounts.keeper_usdc.to_account_info();
    tokens.pay_settlement(&accounts.vault, &accounts.position, portion.collateral, &settlement, Some(&keeper_usdc))?;

    emit!(PositionCapped {
        position: accounts.position.key(),
        keeper: accounts.keeper.key(),
        exit_price: to_u64(exit_price)?,
        profit: to_u64(positive_part(profit))?,
        borrow_fees: to_u64(settlement.borrow_fees_paid)?,
        calder_fee: to_u64(settlement.calder_fee_paid)?,
        app_fee: to_u64(settlement.app_fee_paid)?,
        reward: to_u64(settlement.reward_paid)?,
        to_owner: to_u64(settlement.to_owner)?,
    });
    tokens.close_cover(&accounts.position, &mut accounts.escrow, &accounts.owner.to_account_info())
}
