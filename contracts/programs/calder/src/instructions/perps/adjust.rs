use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    add_collateral, charge_borrow_fees, closing_price, perp_limits, remove_collateral, Adjustment, CoverTokens,
    PerpTerms,
};
use crate::errors::CalderError;
use crate::events::PositionChanged;
use crate::instructions::keeper::mark::{mark_perp, MarkPools};
use crate::math::risk::{pnl, remove_collateral_refusal};
use crate::math::{sub, to_u64};
use crate::state::{App, Backing, Feed, PerpMarket, Position, SharedReserve, Vault};

#[derive(Accounts)]
pub struct AdjustPosition<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = owner @ CalderError::NotOwner,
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
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    pub token_program: Program<'info, Token>,
}

pub fn adjust_position(ctx: Context<AdjustPosition>, adjustment: Adjustment) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    require!(accounts.feed.schedule.is_open(now), CalderError::MarketClosed);
    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let index = accounts.vault.borrow_index;
    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let borrow_fees = charge_borrow_fees(
        &tokens,
        &mut accounts.position,
        &mut accounts.market,
        &mut accounts.vault,
        &mut accounts.app,
        index,
    )?;

    match adjustment {
        Adjustment::Add(amount) => {
            require!(amount > 0, CalderError::InvalidAmount);
            require!(accounts.owner_usdc.amount >= amount, CalderError::InsufficientFunds);
            tokens.pay_from_owner(&accounts.owner.to_account_info(), &tokens.escrow, u128::from(amount))?;
            add_collateral(&mut accounts.position, &mut accounts.market, u128::from(amount))?;
        }
        Adjustment::Remove(amount) => {
            require!(amount > 0 && amount <= accounts.position.collateral, CalderError::InvalidAmount);
            let terms = PerpTerms::of(&accounts.position);
            let limits = perp_limits(&accounts.market, &accounts.feed)?;
            let vault_value = accounts.vault.value(now)?;
            let max_skew = limits.max_skew_spread_bps;
            let exit_price = closing_price(terms.side, &oracle, &accounts.feed, terms.size, vault_value, max_skew)?;
            let pnl_at_close = pnl(terms.side, terms.quantity, terms.entry_price, exit_price, terms.reserve)?;
            let collateral_after = sub(terms.collateral, u128::from(amount))?;
            remove_collateral_refusal(terms.size, collateral_after, pnl_at_close, 0, limits.max_leverage)?;
            tokens.pay_from_escrow(&accounts.position, &tokens.owner_usdc, u128::from(amount))?;
            remove_collateral(&mut accounts.position, &mut accounts.market, u128::from(amount))?;
        }
    }
    let pools = MarkPools { app: &accounts.app, vault: &mut accounts.vault, backing: &mut accounts.backing };
    mark_perp(&mut accounts.market, accounts.feed.tier, oracle.price, false, pools, now)?;

    emit!(PositionChanged {
        position: accounts.position.key(),
        collateral: accounts.position.collateral,
        auto_renew: accounts.position.auto_renew,
        app_can_close: accounts.position.app_can_close,
        borrow_fees: to_u64(borrow_fees)?,
    });
    Ok(())
}
