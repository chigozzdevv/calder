use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use super::pay_from_bonds;
use crate::errors::CalderError;
use crate::events::{BondCut, DisputeDecided};
use crate::instructions::apps::tags::Groups;
use crate::instructions::keeper::settle::{settle_event, Books};
use crate::state::{
    App, Backing, Bond, BondRole, Dispute, DisputeDecision, EventMarket, EventPhase, EventResult, Protocol,
    SharedReserve, Vault,
};

#[derive(Accounts)]
pub struct DecideDispute<'info> {
    pub council: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = council @ CalderError::Unauthorized)]
    pub protocol: Box<Account<'info, Protocol>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, EventMarket>>,
    #[account(mut, seeds = [Dispute::SEED, market.key().as_ref()], bump = dispute.bump)]
    pub dispute: Box<Account<'info, Dispute>>,
    /// The bond of the resolver whose result is disputed.
    #[account(
        mut,
        seeds = [Bond::SEED, Bond::role_seed(BondRole::Resolver), dispute.resolver.as_ref()],
        bump = resolver_bond.bump
    )]
    pub resolver_bond: Box<Account<'info, Bond>>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = bond_tokens.mint, token::authority = dispute.disputer)]
    pub disputer_usdc: Box<Account<'info, TokenAccount>>,
    /// A USDC account of the wallet that posted the resolver's bond.
    #[account(mut, token::mint = bond_tokens.mint, token::authority = resolver_bond.owner)]
    pub resolver_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, seeds = [Backing::SEED, app.key().as_ref()], bump = backing.bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    pub token_program: Program<'info, Token>,
}

/// Sections 9.7 and 17.1: the council checks a disputed result against the venue's published
/// result and the market settles on the venue's result, or is voided when the venue voided it. A
/// posted result that differs from it upholds the dispute: the resolver's bond is cut and paid to
/// the disputer with the dispute bond returned. Otherwise the dispute bond goes to the resolver.
/// The remaining accounts are the market's claim book groups, as for `settle_event_market`.
pub fn decide_dispute<'info>(
    ctx: Context<'_, '_, '_, 'info, DecideDispute<'info>>,
    venue_result: EventResult,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    require!(accounts.market.phase == EventPhase::Disputed, CalderError::WrongPhase);
    require!(venue_result.is_valid(), CalderError::InvalidAmount);
    let dispute = &mut accounts.dispute;
    let upheld = venue_result != dispute.posted;
    let token_program = accounts.token_program.to_account_info();
    let bond_tokens = accounts.bond_tokens.to_account_info();
    if upheld {
        let bond = &mut accounts.resolver_bond;
        let cut = bond.amount;
        bond.amount = 0;
        bond.cut = bond.cut.checked_add(cut).ok_or(CalderError::MathOverflow)?;
        let paid = cut.checked_add(dispute.bond).ok_or(CalderError::MathOverflow)?;
        let disputer_usdc = accounts.disputer_usdc.to_account_info();
        pay_from_bonds(&token_program, &accounts.protocol, &bond_tokens, &disputer_usdc, paid)?;
        if cut > 0 {
            emit!(BondCut { key: bond.key, role: BondRole::Resolver, amount: cut, to: disputer_usdc.key() });
        }
    } else {
        let resolver_usdc = accounts.resolver_usdc.to_account_info();
        pay_from_bonds(&token_program, &accounts.protocol, &bond_tokens, &resolver_usdc, dispute.bond)?;
    }
    dispute.decision = Some(DisputeDecision { upheld, result: venue_result, decided_at: now });
    emit!(DisputeDecided { market: accounts.market.key(), upheld, result: venue_result });

    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let mut books = Books {
        app: &mut accounts.app,
        backing: &mut accounts.backing,
        vault: &mut accounts.vault,
        reserve: &mut accounts.shared_reserve,
    };
    settle_event(&mut accounts.market, &mut books, &mut groups, venue_result, now)
}
