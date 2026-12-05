use anchor_lang::prelude::*;

use crate::errors::CalderError;
use crate::events::BookToppedUp;
use crate::state::{SharedReserve, Vault};

#[derive(Accounts)]
pub struct TopUpClaimBook<'info> {
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
}

pub fn top_up_claim_book(ctx: Context<TopUpClaimBook>) -> Result<()> {
    let accounts = ctx.accounts;
    require!(accounts.shared_reserve.failing(), CalderError::NotTriggered);
    let free = accounts.vault.free_capital(&accounts.shared_reserve)?;
    let moved = accounts.shared_reserve.top_up(free)?;
    require!(moved > 0, CalderError::NotTriggered);
    emit!(BookToppedUp {
        amount: moved,
        shared_reserve: accounts.shared_reserve.amount,
        lock: accounts.shared_reserve.lock,
    });
    Ok(())
}
