use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Token, TokenAccount};

use super::pay_from_bonds;
use crate::constants::BOND_TRIGGER_WINDOW_SECONDS;
use crate::errors::CalderError;
use crate::events::BondCut;
use crate::instructions::{ed25519_signed, signed_message, SignedUpdate, UPDATE_KIND};
use crate::math::add_u64;
use crate::math::relay::{relayer_bond_trigger, BidAsk, VenueTrades};
use crate::state::{Bond, BondRole, Protocol, Vault};

#[derive(Accounts)]
pub struct CutRelayerBond<'info> {
    pub council: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = council @ CalderError::Unauthorized)]
    pub protocol: Box<Account<'info, Protocol>>,
    /// The bond of the relayer key that signed the update.
    #[account(mut, constraint = bond.role == BondRole::Relayer @ CalderError::InvalidAccount)]
    pub bond: Box<Account<'info, Bond>>,
    #[account(mut, seeds = [Bond::TOKENS_SEED], bump)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    /// CHECK: the instructions sysvar, read for the relayer's Ed25519 signature on the update.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

/// Sections 9.7 and 17.1: the council cuts a relayer's bond only on the checkable trigger. The
/// transaction carries the relayer's own signed update again, with its Ed25519 signature
/// (Unauthorized without it), and the highest and lowest prices the venue traded at within 5
/// minutes either side of its readAt, or none when the venue had no trades then. The bond is cut
/// only once that window is over and only if the signed bid was more than 2¢ above the highest
/// trade or the signed ask more than 2¢ below the lowest (NotTriggered otherwise). The whole bond
/// goes to LP capital, which bears what a wrong price costs beyond each app's backing.
pub fn cut_relayer_bond(ctx: Context<CutRelayerBond>, update: SignedUpdate, trades: Option<VenueTrades>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    let message = signed_message(UPDATE_KIND, &update)?;
    require!(ed25519_signed(&accounts.instructions, &accounts.bond.key, &message), CalderError::Unauthorized);
    let window_ends = update.read_at.checked_add(BOND_TRIGGER_WINDOW_SECONDS).ok_or(CalderError::MathOverflow)?;
    require!(now >= window_ends, CalderError::NotTriggered);
    require!(relayer_bond_trigger(BidAsk { bid: update.bid, ask: update.ask }, trades), CalderError::NotTriggered);
    let bond = &mut accounts.bond;
    let amount = bond.amount;
    require!(amount > 0, CalderError::NotTriggered);
    bond.amount = 0;
    bond.cut = bond.cut.checked_add(amount).ok_or(CalderError::MathOverflow)?;
    pay_from_bonds(
        &accounts.token_program.to_account_info(),
        &accounts.protocol,
        &accounts.bond_tokens.to_account_info(),
        &accounts.vault_tokens.to_account_info(),
        amount,
    )?;
    accounts.vault.lp_capital = add_u64(accounts.vault.lp_capital, u128::from(amount))?;
    emit!(BondCut { key: bond.key, role: BondRole::Relayer, amount, to: accounts.vault_tokens.key() });
    Ok(())
}
