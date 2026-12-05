use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;

use super::{require_position_approval, PositionSettings, SignerApproval, AUTO_RENEW_KIND};
use crate::errors::CalderError;
use crate::events::PositionChanged;
use crate::state::{App, Position};

#[derive(Accounts)]
pub struct UpdatePosition<'info> {
    pub owner: Signer<'info>,
    pub app_address: Option<Signer<'info>>,
    #[account(mut, has_one = owner @ CalderError::NotOwner, has_one = app @ CalderError::InvalidAccount)]
    pub position: Box<Account<'info, Position>>,
    pub app: Box<Account<'info, App>>,
    /// CHECK: Address constrained to the instructions sysvar.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
}

pub fn update_position(
    ctx: Context<UpdatePosition>,
    settings: PositionSettings,
    approval: Option<SignerApproval>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    if let Some(app_can_close) = settings.app_can_close {
        accounts.position.app_can_close = app_can_close;
    }
    if let Some(auto_renew) = settings.auto_renew {
        if auto_renew && !accounts.position.auto_renew {
            require_position_approval(
                AUTO_RENEW_KIND,
                &mut accounts.position,
                &accounts.app,
                accounts.app_address.as_deref(),
                &accounts.instructions,
                approval,
                now,
            )?;
        }
        accounts.position.auto_renew = auto_renew;
    }

    emit!(PositionChanged {
        position: accounts.position.key(),
        collateral: accounts.position.collateral,
        auto_renew: accounts.position.auto_renew,
        app_can_close: accounts.position.app_can_close,
        borrow_fees: 0,
    });
    Ok(())
}
