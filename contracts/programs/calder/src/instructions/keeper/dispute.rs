use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use crate::constants::DISPUTE_BOND;
use crate::errors::CalderError;
use crate::events::ResultDisputed;
use crate::instructions::relayers::bond::post_bond;
use crate::math::to_u64;
use crate::state::{Bond, Dispute, EventMarket, EventPhase};

#[derive(Accounts)]
pub struct DisputeResult<'info> {
    #[account(mut)]
    pub disputer: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, EventMarket>>,
    #[account(
        init,
        payer = disputer,
        space = 8 + Dispute::INIT_SPACE,
        seeds = [Dispute::SEED, market.key().as_ref()],
        bump
    )]
    pub dispute: Box<Account<'info, Dispute>>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = bond_tokens.mint, token::authority = disputer)]
    pub disputer_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 9.7 and 16: within the dispute window anyone disputes a resolver's posted result by
/// posting the 500 USDC dispute bond. The market becomes disputed until the resolution council
/// checks the result against the venue's published one.
pub fn dispute_result(ctx: Context<DisputeResult>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.dispute;
    let accounts = ctx.accounts;
    let posted = accounts.market.posted.ok_or(CalderError::WrongPhase)?;
    require!(accounts.market.phase == EventPhase::Posted && now < posted.dispute_ends_at()?, CalderError::WrongPhase);
    let bond = to_u64(DISPUTE_BOND)?;
    post_bond(&accounts.token_program, &accounts.disputer, &accounts.disputer_usdc, &accounts.bond_tokens, bond)?;
    let market = accounts.market.key();
    let disputer = accounts.disputer.key();
    accounts.market.phase = EventPhase::Disputed;
    accounts.dispute.set_inner(Dispute {
        market,
        disputer,
        resolver: posted.poster,
        posted: posted.result,
        bond,
        opened_at: now,
        decision: None,
        bump,
    });
    emit!(ResultDisputed { market, disputer, bond });
    Ok(())
}
