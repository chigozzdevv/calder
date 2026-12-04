use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use super::update::{validate_fee, validate_name};
use crate::constants::USDC_DECIMALS;
use crate::errors::CalderError;
use crate::events::AppRegistered;
use crate::math::waterfall::AppLedger;
use crate::state::{
    App, AppAuthorization, AppCapacity, Backing, FlowScore, MarkTotals, ProgramRegistration, Protocol, WithdrawalQueue,
};

fn new_app(id: u64, authority: Pubkey, authorization: AppAuthorization, name: String, fee_bps: u64, bump: u8) -> App {
    App {
        id,
        authority,
        authorization,
        name,
        fee_bps,
        paused: false,
        reduce_only: false,
        backed: false,
        ledger: AppLedger::default(),
        capacity: AppCapacity::default(),
        flow: FlowScore::default(),
        fees_owed: 0,
        markets: 0,
        bump,
    }
}

fn new_backing(app: Pubkey, mint: Pubkey, locked_tokens: Pubkey, bump: u8) -> Backing {
    Backing { app, mint, locked_tokens, marks: MarkTotals::default(), queue: WithdrawalQueue::default(), bump }
}

fn next_app_id(protocol: &mut Protocol) -> Result<u64> {
    let id = protocol.apps;
    protocol.apps = id.checked_add(1).ok_or(CalderError::MathOverflow)?;
    Ok(id)
}

#[derive(Accounts)]
pub struct RegisterSignerApp<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(
        init,
        payer = authority,
        space = 8 + App::INIT_SPACE,
        seeds = [App::SEED, protocol.apps.to_le_bytes().as_ref()],
        bump
    )]
    pub app: Box<Account<'info, App>>,
    #[account(init, payer = authority, space = 8 + Backing::INIT_SPACE, seeds = [Backing::SEED, app.key().as_ref()], bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(
        init,
        payer = authority,
        seeds = [Backing::MINT_SEED, app.key().as_ref()],
        bump,
        mint::decimals = USDC_DECIMALS,
        mint::authority = backing
    )]
    pub backing_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        seeds = [Backing::LOCKED_SEED, app.key().as_ref()],
        bump,
        token::mint = backing_mint,
        token::authority = backing
    )]
    pub locked_backing: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Section 15: anyone registers a backend-signer app with its admin wallet, which pays for it,
/// becomes its authority and names the signer's public key. The app's backing pool and backing
/// token are created with it.
pub fn register_signer_app(ctx: Context<RegisterSignerApp>, name: String, fee_bps: u64, signer: Pubkey) -> Result<()> {
    validate_name(&name)?;
    validate_fee(fee_bps)?;
    require_keys_neq!(signer, Pubkey::default(), CalderError::InvalidAccount);
    let (app_bump, backing_bump) = (ctx.bumps.app, ctx.bumps.backing);
    let accounts = ctx.accounts;
    let id = next_app_id(&mut accounts.protocol)?;
    let authority = accounts.authority.key();
    accounts.app.set_inner(new_app(id, authority, AppAuthorization::Signer(signer), name, fee_bps, app_bump));
    let backing = new_backing(accounts.app.key(), accounts.backing_mint.key(), accounts.locked_backing.key(), backing_bump);
    accounts.backing.set_inner(backing);
    emit!(AppRegistered { app: accounts.app.key(), id, authority, signer: Some(signer), program: None });
    Ok(())
}

#[derive(Accounts)]
pub struct RegisterApp<'info> {
    /// CHECK: the app address, the address derived from the app's program id and "calder-app";
    /// checked in the handler so a missing signature is refused with Unauthorized.
    pub app_address: UncheckedAccount<'info>,
    /// CHECK: the app's program id; only that program can sign for its app address.
    pub app_program: UncheckedAccount<'info>,
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(
        init,
        payer = authority,
        space = 8 + App::INIT_SPACE,
        seeds = [App::SEED, protocol.apps.to_le_bytes().as_ref()],
        bump
    )]
    pub app: Box<Account<'info, App>>,
    #[account(init, payer = authority, space = 8 + Backing::INIT_SPACE, seeds = [Backing::SEED, app.key().as_ref()], bump)]
    pub backing: Box<Account<'info, Backing>>,
    #[account(
        init,
        payer = authority,
        seeds = [Backing::MINT_SEED, app.key().as_ref()],
        bump,
        mint::decimals = USDC_DECIMALS,
        mint::authority = backing
    )]
    pub backing_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        seeds = [Backing::LOCKED_SEED, app.key().as_ref()],
        bump,
        token::mint = backing_mint,
        token::authority = backing
    )]
    pub locked_backing: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + ProgramRegistration::INIT_SPACE,
        seeds = [ProgramRegistration::SEED, app_program.key().as_ref()],
        bump
    )]
    pub registration: Box<Account<'info, ProgramRegistration>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 15 and 19: an app's own program registers its program id by calling this signed with
/// its app address; the admin wallet signs too, pays and becomes the app's authority, and sets the
/// name and fee with `update_app` in the same transaction. A program id belongs to one app only.
pub fn register_app(ctx: Context<RegisterApp>) -> Result<()> {
    let (app_bump, backing_bump, registration_bump) = (ctx.bumps.app, ctx.bumps.backing, ctx.bumps.registration);
    let accounts = ctx.accounts;
    let program = accounts.app_program.key();
    require!(
        accounts.app_address.is_signer && accounts.app_address.key() == App::app_address(&program),
        CalderError::Unauthorized
    );
    require_keys_eq!(accounts.registration.app, Pubkey::default(), CalderError::ProgramAlreadyRegistered);
    let id = next_app_id(&mut accounts.protocol)?;
    let authority = accounts.authority.key();
    accounts.app.set_inner(new_app(id, authority, AppAuthorization::Program(program), String::new(), 0, app_bump));
    let app = accounts.app.key();
    accounts.backing.set_inner(new_backing(app, accounts.backing_mint.key(), accounts.locked_backing.key(), backing_bump));
    accounts.registration.set_inner(ProgramRegistration { program, app, bump: registration_bump });
    emit!(AppRegistered { app, id, authority, signer: None, program: Some(program) });
    Ok(())
}
