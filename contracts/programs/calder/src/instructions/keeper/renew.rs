use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::AUTO_RENEW_REWARD;
use crate::errors::CalderError;
use crate::instructions::perps::renew::{renew_cover, renewal_refusal, RenewalKeeper, Renewing};
use crate::instructions::perps::{closing_price, perp_limits, CoverTokens};
use crate::math::risk::auto_renew_due;
use crate::state::{App, Feed, PerpMarket, Position, Protocol, SharedReserve, Vault};

#[derive(Accounts)]
pub struct AutoRenewPosition<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Box<Account<'info, Protocol>>,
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
    #[account(mut, token::mint = vault.usdc_mint, token::authority = position.owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    /// Receives the auto-renewal reward.
    #[account(mut, token::mint = vault.usdc_mint)]
    pub keeper_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    pub token_program: Program<'info, Token>,
}

/// Section 7.6: anyone renews a position with auto-renewal on, whose standing approval came with
/// its bind or a later turn-on (Unauthorized without it), once its closing price is 80% of the way
/// from entry to the cap price (NotTriggered before), and takes the fixed auto-renewal reward from
/// the profit. Every check of a manual renewal applies.
pub fn auto_renew_position(ctx: Context<AutoRenewPosition>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    renewal_refusal(&accounts.protocol, &accounts.app, &accounts.feed, now)?;
    require!(accounts.position.auto_renew, CalderError::Unauthorized);

    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let limits = perp_limits(&accounts.market, &accounts.feed)?;
    let vault_value = accounts.vault.value(now)?;
    let position = &accounts.position;
    let (side, size) = (position.side, u128::from(position.size));
    let exit_price = closing_price(side, &oracle, &accounts.feed, size, vault_value, limits.max_skew_spread_bps)?;
    let due = auto_renew_due(side, u128::from(position.entry_price), u128::from(position.cap_price), exit_price)?;
    require!(due, CalderError::NotTriggered);

    let tokens = CoverTokens {
        token_program: accounts.token_program.to_account_info(),
        escrow: accounts.escrow.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    let keeper = RenewalKeeper {
        key: accounts.keeper.key(),
        reward: AUTO_RENEW_REWARD,
        reward_to: accounts.keeper_usdc.to_account_info(),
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
    renew_cover(renewing, exit_price, vault_value, now, Some(keeper))
}
