use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use super::ClaimTokens;
use crate::errors::CalderError;
use crate::events::ClaimRedeemed;
use crate::instructions::load;
use crate::math::odds::claim_payout;
use crate::math::to_u64;
use crate::math::waterfall::after_haircut;
use crate::state::{BinaryMarket, Claim, EventMarket, EventPhase, Resolution, Vault};

enum Redemption {
    Settled(Resolution),
    Void,
}

fn redemption(market: &AccountInfo) -> Result<Redemption> {
    let is_binary = market.try_borrow_data()?.starts_with(BinaryMarket::DISCRIMINATOR);
    if is_binary {
        let binary = load::<BinaryMarket>(market)?;
        return binary.resolution.map(Redemption::Settled).ok_or_else(|| error!(CalderError::NotSettled));
    }
    let event = load::<EventMarket>(market)?;
    match (event.phase, event.resolution) {
        (EventPhase::Void, _) => Ok(Redemption::Void),
        (EventPhase::Settled, Some(resolution)) => Ok(Redemption::Settled(resolution)),
        _ => err!(CalderError::NotSettled),
    }
}

#[derive(Accounts)]
pub struct RedeemClaim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        close = owner,
        has_one = owner @ CalderError::NotOwner,
        has_one = market @ CalderError::InvalidAccount
    )]
    pub claim: Box<Account<'info, Claim>>,
    /// CHECK: The handler checks the claim’s market and deserializes its type.
    pub market: UncheckedAccount<'info>,
    #[account(seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn redeem_claim(ctx: Context<RedeemClaim>) -> Result<()> {
    let accounts = ctx.accounts;
    let claim = &accounts.claim;
    let (paid, haircut) = match redemption(&accounts.market)? {
        Redemption::Settled(resolution) => {
            let payout = claim_payout(claim.outcome, u128::from(claim.shares), u128::from(resolution.yes_fraction))?;
            (after_haircut(payout, u128::from(resolution.haircut))?, resolution.haircut)
        }
        Redemption::Void => (u128::from(claim.cost), 0),
    };
    let tokens = ClaimTokens {
        token_program: accounts.token_program.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    tokens.pay_out(&accounts.vault, paid)?;
    emit!(ClaimRedeemed { claim: claim.key(), shares: claim.shares, paid: to_u64(paid)?, haircut });
    Ok(())
}
