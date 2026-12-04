use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    add_capacity, add_exposure, borrow_owed, capacity_refusal, closing_price, feed_net_cap, net_after, perp_limits,
    release_capacity, remove_exposure, require_position_approval, trade_side, CoverCapacity, CoverTokens, PerpTerms,
    SignerApproval, RENEW_KIND,
};
use crate::errors::CalderError;
use crate::events::PositionRenewed;
use crate::math::capacity::effective_ratio;
use crate::math::risk::{renew, RenewalInput};
use crate::math::spread::feed_net_cap_refusal;
use crate::math::{add, add_u64, sub, to_u64};
use crate::state::{App, Feed, PerpMarket, Position, Protocol, SharedReserve, Vault};

/// Section 7.6: renewals add risk, so they need the pause off, an app that isn't reduce-only and
/// an open market.
pub fn renewal_refusal(protocol: &Protocol, app: &App, feed: &Feed, now: i64) -> Result<()> {
    require!(!protocol.paused, CalderError::Paused);
    require!(!app.is_reduce_only(), CalderError::ReduceOnly);
    require!(feed.schedule.is_open(now), CalderError::MarketClosed);
    Ok(())
}

/// The accounts a renewal changes, for the owner's renewal and a keeper's auto-renewal alike.
pub struct Renewing<'a, 'info> {
    pub tokens: &'a CoverTokens<'info>,
    pub position: &'a mut Account<'info, Position>,
    pub market: &'a mut PerpMarket,
    pub feed: &'a mut Feed,
    pub vault: &'a mut Account<'info, Vault>,
    pub shared_reserve: &'a SharedReserve,
    pub app: &'a mut App,
}

/// The keeper of an auto-renewal: who renews, the reward it takes from the profit, and where the
/// reward goes (section 7.6).
pub struct RenewalKeeper<'info> {
    pub key: Pubkey,
    pub reward: u128,
    pub reward_to: AccountInfo<'info>,
}

/// Section 7.6: restarts a position at `exit_price`, its closing price, with the same quantity and
/// the leverage it has just before renewal. Borrow fees owed are split with the old terms counted,
/// the whole profit is booked as a trading loss through the loss order, the old reserve is released
/// and the new one must fit every cap (CapacityExceeded) before the opening fees on the new size are
/// split. The top-up moves from the profit into the escrow, a short's released collateral leaves it,
/// and the rest of the profit after fees and any keeper reward is paid to the owner.
pub fn renew_cover(
    renewing: Renewing,
    exit_price: u128,
    vault_value: u128,
    now: i64,
    keeper: Option<RenewalKeeper>,
) -> Result<()> {
    let Renewing { tokens, position, market, feed, vault, shared_reserve, app } = renewing;
    let index = vault.borrow_index;
    let limits = perp_limits(market, feed)?;
    let (capacity_multiplier, fee_multiplier) = app.flow.multipliers(now)?;
    let old = PerpTerms::of(position);
    let renewal = renew(&RenewalInput {
        side: old.side,
        size: old.size,
        quantity: old.quantity,
        collateral: old.collateral,
        entry_price: old.entry_price,
        reserve: old.reserve,
        closing_price: exit_price,
        max_move_bps: limits.max_move_bps,
        max_leverage: limits.max_leverage,
        borrow_owed: borrow_owed(position, index)?,
        calder_fee_bps: limits.fee_bps,
        app_fee_bps: u128::from(app.fee_bps),
        fee_multiplier,
        keeper_reward: keeper.as_ref().map_or(0, |keeper| keeper.reward),
    })?;
    let net_before = feed.net_size();
    let net_closed = net_after(net_before, trade_side(old.side, false), old.size)?;
    let net = net_after(net_closed, trade_side(old.side, true), renewal.size)?;
    feed_net_cap_refusal(net_before, net, feed_net_cap(feed, vault_value)?)?;

    app.credit_fees(vault, position.ratio, renewal.borrow_fees)?;
    app.book_loss(vault, renewal.pnl)?;
    release_capacity(market, app, vault, &CoverCapacity::of(position)?)?;
    remove_exposure(market, feed, vault, &old, true)?;
    let ratio = effective_ratio(limits.tier_ratio, capacity_multiplier)?;
    let cover = CoverCapacity::new(renewal.reserve, ratio, app.on_starting_capacity())?;
    let new = PerpTerms {
        side: old.side,
        size: renewal.size,
        collateral: renewal.collateral,
        quantity: renewal.quantity,
        entry_price: renewal.entry_price,
        reserve: renewal.reserve,
        stored_index: index,
    };
    add_exposure(market, feed, vault, &new)?;
    add_capacity(market, app, vault, &cover)?;
    let value_after_loss = vault.value(now)?;
    capacity_refusal(app, market, feed, vault, shared_reserve, value_after_loss)?;
    app.credit_fees(vault, ratio, renewal.calder_fee)?;
    app.fees_owed = add_u64(app.fees_owed, renewal.app_fee)?;

    tokens.pay_from_vault(vault, &tokens.escrow, renewal.collateral_top_up)?;
    tokens.pay_from_escrow(position, &tokens.owner_usdc, renewal.collateral_released)?;
    tokens.pay_from_vault(vault, &tokens.owner_usdc, sub(renewal.payout, renewal.collateral_released)?)?;
    if let Some(keeper) = &keeper {
        tokens.pay_from_vault(vault, &keeper.reward_to, renewal.keeper_reward)?;
    }

    position.size = to_u64(renewal.size)?;
    position.entry_price = to_u64(renewal.entry_price)?;
    position.collateral = to_u64(renewal.collateral)?;
    position.reserve = to_u64(renewal.reserve)?;
    position.cap_price = to_u64(renewal.cap_price)?;
    position.max_move_bps = to_u64(limits.max_move_bps)?;
    position.stored_index = index;
    position.ratio = ratio;
    position.starting_capacity = cover.starting_capacity;
    position.open_fees_paid = add_u64(position.open_fees_paid, add(renewal.calder_fee, renewal.app_fee)?)?;
    position.borrow_fees_paid = add_u64(position.borrow_fees_paid, renewal.borrow_fees)?;

    emit!(PositionRenewed {
        position: position.key(),
        keeper: keeper.map(|keeper| keeper.key),
        entry_price: position.entry_price,
        size: position.size,
        collateral: position.collateral,
        reserve: position.reserve,
        cap_price: position.cap_price,
        profit: to_u64(renewal.pnl)?,
        calder_fee: to_u64(renewal.calder_fee)?,
        app_fee: to_u64(renewal.app_fee)?,
        borrow_fees: to_u64(renewal.borrow_fees)?,
        reward: to_u64(renewal.keeper_reward)?,
        payout: to_u64(renewal.payout)?,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RenewPosition<'info> {
    pub owner: Signer<'info>,
    /// A program-id app's app address, which approves the renewal by signing it (section 15).
    pub app_address: Option<Signer<'info>>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Box<Account<'info, Protocol>>,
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
    /// CHECK: the instructions sysvar, read for a backend-signer app's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

/// Section 7.6: the owner renews a profitable position with the app's approval for that position.
pub fn renew_position(ctx: Context<RenewPosition>, approval: Option<SignerApproval>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    renewal_refusal(&accounts.protocol, &accounts.app, &accounts.feed, now)?;
    require_position_approval(
        RENEW_KIND,
        &mut accounts.position,
        &accounts.app,
        accounts.app_address.as_deref(),
        &accounts.instructions,
        approval,
        now,
    )?;

    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let limits = perp_limits(&accounts.market, &accounts.feed)?;
    let vault_value = accounts.vault.value(now)?;
    let size = u128::from(accounts.position.size);
    let exit_price =
        closing_price(accounts.position.side, &oracle, &accounts.feed, size, vault_value, limits.max_skew_spread_bps)?;
    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let renewing = Renewing {
        tokens: &tokens,
        position: &mut accounts.position,
        market: &mut accounts.market,
        feed: &mut accounts.feed,
        vault: &mut accounts.vault,
        shared_reserve: &accounts.shared_reserve,
        app: &mut accounts.app,
    };
    renew_cover(renewing, exit_price, vault_value, now, None)
}
