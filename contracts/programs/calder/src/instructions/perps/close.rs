use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    charge_borrow_fees, closing_portion, closing_price, perp_limits, settle_portion, trade_side, CloseAuthorization,
    CoverTokens, PerpFill, SignerApproval, CLOSE_KIND,
};
use crate::errors::CalderError;
use crate::events::PositionClosed;
use crate::instructions::{require_app_approval, signed_message, SignedMessage};
use crate::math::fees::trading_fee;
use crate::math::risk::pnl;
use crate::math::spread::slippage_refusal;
use crate::math::waterfall::settle_position;
use crate::math::{to_i64, to_u64, SCALE};
use crate::state::{App, AppAuthorization, Feed, Fill, PerpMarket, Position, SharedReserve, Vault};

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    /// The owner, or the app that bound the position: a program-id app's app address, or any
    /// wallet carrying a backend-signer app's signed close (section 15).
    pub closer: Signer<'info>,
    /// Pays for the fill's markout record, and gets its rent back when the record closes.
    #[account(mut)]
    pub payer: Signer<'info>,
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
    /// CHECK: the position's owner, who receives the cover's rent when it closes.
    #[account(mut, address = position.owner @ CalderError::InvalidAccount)]
    pub owner: UncheckedAccount<'info>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    /// CHECK: the instructions sysvar, read for a backend-signer app's signed close.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 7.7 and 15: the app that bound a position closes it while `appCanClose` is on. A
/// program-id app's app address is the closer; a backend signer signs the close's size, limit
/// price, the position's next nonce and an expiry. Any other wallet is NotOwner.
fn approve_app_close(
    accounts: &mut ClosePosition,
    size: Option<u64>,
    limit_price: Option<u64>,
    approval: Option<SignerApproval>,
    now: i64,
) -> Result<()> {
    require!(accounts.position.app_can_close, CalderError::NotOwner);
    let signed = match accounts.app.authorization {
        AppAuthorization::Program(program) => {
            require_keys_eq!(accounts.closer.key(), App::app_address(&program), CalderError::NotOwner);
            None
        }
        AppAuthorization::Signer(_) => {
            let approval = approval.ok_or(CalderError::NotOwner)?;
            let fields = CloseAuthorization {
                position: accounts.position.key(),
                size,
                limit_price,
                nonce: accounts.position.next_nonce,
                expires_at: approval.expires_at,
            };
            Some(SignedMessage { message: signed_message(CLOSE_KIND, &fields)?, expires_at: approval.expires_at })
        }
    };
    let uses_nonce = signed.is_some();
    require_app_approval(&accounts.app, Some(&*accounts.closer), &accounts.instructions, signed, now)?;
    if uses_nonce {
        accounts.position.next_nonce = accounts.position.next_nonce.checked_add(1).ok_or(CalderError::MathOverflow)?;
    }
    Ok(())
}

/// Sections 7.3 and 7.7: closes a position fully or partly at the closing price, or refuses with
/// SlippageExceeded past `limit_price`. Borrow fees owed are taken from the whole position first,
/// then the closing part's PnL and closing fees settle against its share of the collateral, its
/// share of the reserve is released, and the payout always goes to the owner. A full close closes
/// the cover.
pub fn close_position(
    ctx: Context<ClosePosition>,
    size: Option<u64>,
    limit_price: Option<u64>,
    approval: Option<SignerApproval>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let fill_bump = ctx.bumps.fill;
    let accounts = ctx.accounts;
    let by_app = accounts.closer.key() != accounts.position.owner;
    if by_app {
        approve_app_close(accounts, size, limit_price, approval, now)?;
    }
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

    let side = accounts.position.side;
    let limits = perp_limits(&accounts.market, &accounts.feed)?;
    let portion = closing_portion(&accounts.position, u128::from(size.unwrap_or(accounts.position.size)))?;
    let vault_value = accounts.vault.value(now)?;
    let exit_price =
        closing_price(side, &oracle, &accounts.feed, portion.size, vault_value, limits.max_skew_spread_bps)?;
    let trade = trade_side(side, false);
    if let Some(limit) = limit_price {
        slippage_refusal(trade, exit_price, u128::from(limit))?;
    }
    let entry_price = u128::from(accounts.position.entry_price);
    let pnl_at_close = pnl(side, portion.quantity, entry_price, exit_price, portion.reserve)?;
    let (_, fee_multiplier) = accounts.app.flow.multipliers(now)?;
    let calder_fee = trading_fee(portion.size, limits.fee_bps, fee_multiplier)?;
    let app_fee = trading_fee(portion.size, u128::from(accounts.app.fee_bps), SCALE)?;
    let settlement = settle_position(portion.collateral, pnl_at_close, 0, calder_fee, app_fee, 0)?;

    settle_portion(
        &mut accounts.market,
        &mut accounts.feed,
        &mut accounts.vault,
        &mut accounts.app,
        &mut accounts.position,
        &portion,
        &settlement,
    )?;
    tokens.pay_settlement(&accounts.vault, &accounts.position, portion.collateral, &settlement, None)?;
    let fill = PerpFill {
        market: accounts.market.key(),
        app: accounts.app.key(),
        payer: accounts.payer.key(),
        side: trade,
        quantity: portion.quantity,
        size: portion.size,
        fee_bps: limits.fee_bps,
    }
    .record(&mut accounts.market, &mut accounts.app, &oracle, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(PositionClosed {
        position: accounts.position.key(),
        by_app,
        size_closed: to_u64(portion.size)?,
        exit_price: to_u64(exit_price)?,
        pnl: to_i64(pnl_at_close)?,
        borrow_fees: to_u64(borrow_fees)?,
        calder_fee: to_u64(settlement.calder_fee_paid)?,
        app_fee: to_u64(settlement.app_fee_paid)?,
        to_owner: to_u64(settlement.to_owner)?,
        size_left: accounts.position.size,
        fill: fill_index,
    });
    if accounts.position.size == 0 {
        tokens.close_cover(&accounts.position, &mut accounts.escrow, &accounts.owner.to_account_info())?;
    }
    Ok(())
}
