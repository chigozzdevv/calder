use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Mint, Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    add_capacity, add_exposure, capacity_refusal, feed_net_cap, net_after, perp_limits, trade_side, BindApproval,
    BindAuthorization, CoverCapacity, CoverTokens, PerpFill, PerpOrder, PerpTerms, BIND_KIND,
};
use crate::errors::CalderError;
use crate::events::PositionBound;
use crate::instructions::{require_app_approval, signed_message, SignedMessage};
use crate::math::capacity::effective_ratio;
use crate::math::fees::trading_fee;
use crate::math::risk::{cap_price, perp_bind_refusal, quantity_of, reserve_of};
use crate::math::spread::{feed_net_cap_refusal, open_price, skew_spread, slippage_refusal, worst_fill_price};
use crate::math::{add, add_u64, to_u64, SCALE};
use crate::state::{App, AppAuthorization, Feed, Fill, PerpMarket, Position, Protocol, SharedReserve, Vault, COVER_SEED};

#[derive(Accounts)]
#[instruction(order: PerpOrder)]
pub struct BindPosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// A program-id app's app address, which approves the bind by signing it (section 15).
    pub app_address: Option<Signer<'info>>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Box<Account<'info, Protocol>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount, has_one = feed @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, PerpMarket>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(address = vault.usdc_mint @ CalderError::InvalidAccount)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    /// Created here; an existing cover at this address means its authorization was already used.
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Position::INIT_SPACE,
        seeds = [COVER_SEED, app.key().as_ref(), owner.key().as_ref(), order.nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(
        init_if_needed,
        payer = owner,
        seeds = [Position::ESCROW_SEED, position.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = position
    )]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    /// CHECK: the instructions sysvar, read for a backend-signer app's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 15: a program-id app approves by signing with its app address; a backend signer signs
/// the order's terms, whether it approves auto-renewal, and an expiry. An order asking for
/// auto-renewal that the approval doesn't approve is Unauthorized.
fn approve_bind(accounts: &BindPosition, order: &PerpOrder, approval: Option<BindApproval>, now: i64) -> Result<()> {
    let signed = match accounts.app.authorization {
        AppAuthorization::Program(_) => None,
        AppAuthorization::Signer(_) => {
            let approval = approval.ok_or(CalderError::Unauthorized)?;
            require!(approval.auto_renew || !order.auto_renew, CalderError::Unauthorized);
            let fields = BindAuthorization {
                owner: accounts.owner.key(),
                market: accounts.market.key(),
                side: order.side,
                size: order.size,
                collateral: order.collateral,
                price: order.price,
                auto_renew: approval.auto_renew,
                nonce: order.nonce,
                expires_at: approval.expires_at,
            };
            Some(SignedMessage { message: signed_message(BIND_KIND, &fields)?, expires_at: approval.expires_at })
        }
    };
    require_app_approval(&accounts.app, accounts.app_address.as_deref(), &accounts.instructions, signed, now)
}

/// Section 7: opens a perp cover. It prices the position from Pyth with the confidence band and the
/// skew spread (section 7.1), sets its reserve aside and checks every cap (section 11) before the
/// trader's collateral moves into the cover, with the opening fees paid on top (section 13).
pub fn bind_position(ctx: Context<BindPosition>, order: PerpOrder, approval: Option<BindApproval>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let (position_bump, escrow_bump, fill_bump) = (ctx.bumps.position, ctx.bumps.escrow, ctx.bumps.fill);
    let accounts = ctx.accounts;
    require!(!accounts.protocol.paused, CalderError::Paused);
    require!(!accounts.app.is_reduce_only(), CalderError::ReduceOnly);
    require!(accounts.feed.schedule.is_open(now), CalderError::MarketClosed);
    require_keys_eq!(accounts.position.owner, Pubkey::default(), CalderError::Unauthorized);
    require!(order.size > 0, CalderError::InvalidAmount);
    approve_bind(accounts, &order, approval, now)?;

    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let limits = perp_limits(&accounts.market, &accounts.feed)?;
    let (size, collateral) = (u128::from(order.size), u128::from(order.collateral));
    perp_bind_refusal(size, collateral, limits.max_leverage)?;

    let vault_value = accounts.vault.value(now)?;
    let cap = feed_net_cap(&accounts.feed, vault_value)?;
    let trade = trade_side(order.side, true);
    let net_before = accounts.feed.net_size();
    let net = net_after(net_before, trade, size)?;
    feed_net_cap_refusal(net_before, net, cap)?;
    let skew = skew_spread(oracle.price, limits.max_skew_spread_bps, net_before, net, cap)?;
    let entry_price = open_price(order.side, oracle.price, oracle.conf, skew)?;
    let worst_price = worst_fill_price(trade, u128::from(order.price), u128::from(order.slippage_bps))?;
    slippage_refusal(trade, entry_price, worst_price)?;

    let quantity = quantity_of(size, entry_price)?;
    let reserve = reserve_of(size, limits.max_move_bps)?;
    let cap_price_at = cap_price(order.side, entry_price, limits.max_move_bps)?;
    let (capacity_multiplier, fee_multiplier) = accounts.app.flow.multipliers(now)?;
    let ratio = effective_ratio(limits.tier_ratio, capacity_multiplier)?;
    let cover = CoverCapacity::new(reserve, ratio, accounts.app.on_starting_capacity())?;
    let calder_fee = trading_fee(size, limits.fee_bps, fee_multiplier)?;
    let app_fee = trading_fee(size, u128::from(accounts.app.fee_bps), SCALE)?;
    let fees = add(calder_fee, app_fee)?;
    require!(u128::from(accounts.owner_usdc.amount) >= add(collateral, fees)?, CalderError::InsufficientFunds);

    let index = accounts.vault.borrow_index;
    let terms = PerpTerms { side: order.side, size, collateral, quantity, entry_price, reserve, stored_index: index };
    add_exposure(&mut accounts.market, &mut accounts.feed, &mut accounts.vault, &terms)?;
    add_capacity(&mut accounts.market, &mut accounts.app, &mut accounts.vault, &cover)?;
    capacity_refusal(
        &accounts.app,
        &accounts.market,
        &accounts.feed,
        &accounts.vault,
        &accounts.shared_reserve,
        vault_value,
    )?;

    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let owner = accounts.owner.to_account_info();
    tokens.pay_from_owner(&owner, &tokens.escrow, collateral)?;
    tokens.pay_from_owner(&owner, &tokens.vault_tokens, fees)?;
    accounts.app.credit_fees(&mut accounts.vault, ratio, calder_fee)?;
    accounts.app.fees_owed = add_u64(accounts.app.fees_owed, app_fee)?;

    let (position_key, market_key, app_key) = (accounts.position.key(), accounts.market.key(), accounts.app.key());
    accounts.position.set_inner(Position {
        owner: owner.key(),
        app: app_key,
        market: market_key,
        feed: accounts.feed.key(),
        nonce: order.nonce,
        side: order.side,
        size: order.size,
        quantity,
        entry_price: to_u64(entry_price)?,
        collateral: order.collateral,
        reserve: to_u64(reserve)?,
        cap_price: to_u64(cap_price_at)?,
        max_move_bps: to_u64(limits.max_move_bps)?,
        stored_index: index,
        auto_renew: order.auto_renew,
        app_can_close: true,
        next_nonce: 0,
        opened_at: now,
        open_fees_paid: to_u64(fees)?,
        borrow_fees_paid: 0,
        ratio,
        starting_capacity: cover.starting_capacity,
        escrow_bump,
        bump: position_bump,
    });
    let fill = PerpFill {
        market: market_key,
        app: app_key,
        payer: owner.key(),
        side: trade,
        quantity,
        size,
        fee_bps: limits.fee_bps,
    }
    .record(&mut accounts.market, &mut accounts.app, &oracle, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(PositionBound {
        position: position_key,
        market: market_key,
        owner: owner.key(),
        side: order.side,
        size: order.size,
        collateral: order.collateral,
        entry_price: to_u64(entry_price)?,
        reserve: to_u64(reserve)?,
        cap_price: to_u64(cap_price_at)?,
        auto_renew: order.auto_renew,
        calder_fee: to_u64(calder_fee)?,
        app_fee: to_u64(app_fee)?,
        fill: fill_index,
    });
    Ok(())
}
