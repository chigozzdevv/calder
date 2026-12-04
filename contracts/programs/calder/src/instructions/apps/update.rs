use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use crate::errors::CalderError;
use crate::events::{AppFeesCollected, AppUpdated};
use crate::instructions::pay_from_vault;
use crate::math::BPS;
use crate::state::{App, AppAuthorization, Vault};

/// Settings the app's authority changes; a field left out stays as it is (section 18.2).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct AppSettings {
    pub name: Option<String>,
    pub fee_bps: Option<u64>,
    /// A new backend signer key, for backend-signer apps only.
    pub signer: Option<Pubkey>,
    /// Pausing makes every market of the app reduce-only (section 6.6).
    pub paused: Option<bool>,
}

/// An app name fits its account.
pub(crate) fn validate_name(name: &str) -> Result<()> {
    require!(name.len() <= App::MAX_NAME_LEN, CalderError::InvalidAmount);
    Ok(())
}

/// The app fee is whole basis points of at most 100%.
pub(crate) fn validate_fee(fee_bps: u64) -> Result<()> {
    require!(u128::from(fee_bps) <= BPS, CalderError::InvalidAmount);
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateApp<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CalderError::Unauthorized)]
    pub app: Box<Account<'info, App>>,
}

/// Section 18.2: the app's authority changes its name, its fee on all its markets, its backend
/// signer key, or pauses itself.
pub fn update_app(ctx: Context<UpdateApp>, settings: AppSettings) -> Result<()> {
    let app = &mut ctx.accounts.app;
    if let Some(name) = settings.name {
        validate_name(&name)?;
        app.name = name;
    }
    if let Some(fee_bps) = settings.fee_bps {
        validate_fee(fee_bps)?;
        app.fee_bps = fee_bps;
    }
    if let Some(signer) = settings.signer {
        require_keys_neq!(signer, Pubkey::default(), CalderError::InvalidAccount);
        require!(matches!(app.authorization, AppAuthorization::Signer(_)), CalderError::InvalidAccount);
        app.authorization = AppAuthorization::Signer(signer);
    }
    if let Some(paused) = settings.paused {
        app.paused = paused;
    }
    emit!(AppUpdated { app: app.key(), fee_bps: app.fee_bps, paused: app.paused });
    Ok(())
}

#[derive(Accounts)]
pub struct CollectAppFees<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CalderError::Unauthorized)]
    pub app: Box<Account<'info, App>>,
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint)]
    pub destination: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 13: pays out the app fees the app's markets earned, which accrue in the vault until its
/// authority collects them.
pub fn collect_app_fees(ctx: Context<CollectAppFees>) -> Result<()> {
    let accounts = ctx.accounts;
    let amount = accounts.app.fees_owed;
    require!(amount > 0, CalderError::InvalidAmount);
    accounts.app.fees_owed = 0;
    pay_from_vault(
        &accounts.token_program.to_account_info(),
        &accounts.vault,
        &accounts.vault_tokens.to_account_info(),
        &accounts.destination.to_account_info(),
        amount,
    )?;
    emit!(AppFeesCollected { app: accounts.app.key(), amount });
    Ok(())
}
