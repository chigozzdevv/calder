use anchor_lang::prelude::*;
use anchor_lang::solana_program::bpf_loader_upgradeable;
use anchor_lang::solana_program::program::invoke;
use anchor_spl::token::{Mint, Token, TokenAccount};

use super::timelock::run;
use crate::constants::{usdc_mint, USDC_DECIMALS};
use crate::errors::CalderError;
use crate::events::{ProtocolFeesCollected, ProtocolInitialized};
use crate::instructions::pay_from_vault;
use crate::program::Calder;
use crate::state::{Bond, Change, ChangeAction, MarkTotals, Protocol, SharedReserve, Vault, WithdrawalQueue};

/// The role holders named at initialization (section 17.1). Each changes later only through the
/// timelock.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct ProtocolRoles {
    pub admin: Pubkey,
    pub guardian: Pubkey,
    pub council: Pubkey,
    pub listing_signer: Pubkey,
    pub volatility_publisher: Pubkey,
}

#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    #[account(mut)]
    pub deployer: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ CalderError::InvalidAccount)]
    pub program: Program<'info, Calder>,
    #[account(mut, constraint = program_data.upgrade_authority_address == Some(deployer.key()) @ CalderError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    #[account(init, payer = deployer, space = 8 + Protocol::INIT_SPACE, seeds = [Protocol::SEED], bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(init, payer = deployer, space = 8 + SharedReserve::INIT_SPACE, seeds = [SharedReserve::SEED], bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// CHECK: the network's USDC mint; testnet builds create their 6-decimal stand-in here.
    #[account(mut, address = usdc_mint() @ CalderError::InvalidAccount)]
    pub usdc_mint: UncheckedAccount<'info>,
    /// CHECK: the upgradeable loader.
    #[account(address = bpf_loader_upgradeable::ID @ CalderError::InvalidAccount)]
    pub loader: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// One-time setup by the program's upgrade authority: the roles, the claim book's shared reserve,
/// and the hand-over of the upgrade authority to the protocol account, so every later upgrade runs
/// through the timelock (section 17.1).
pub fn initialize_protocol(ctx: Context<InitializeProtocol>, roles: ProtocolRoles) -> Result<()> {
    for role in [roles.admin, roles.guardian, roles.council, roles.listing_signer, roles.volatility_publisher] {
        require_keys_neq!(role, Pubkey::default(), CalderError::InvalidAccount);
    }
    let protocol_bump = ctx.bumps.protocol;
    let reserve_bump = ctx.bumps.shared_reserve;
    let accounts = ctx.accounts;
    accounts.protocol.set_inner(Protocol {
        admin: roles.admin,
        guardian: roles.guardian,
        council: roles.council,
        listing_signer: roles.listing_signer,
        volatility_publisher: roles.volatility_publisher,
        paused: false,
        cancelled_guardian: None,
        changes: 0,
        apps: 0,
        bump: protocol_bump,
    });
    accounts.shared_reserve.bump = reserve_bump;

    #[cfg(feature = "testnet")]
    create_usdc_stand_in(accounts, &roles.admin)?;

    let handover =
        bpf_loader_upgradeable::set_upgrade_authority(&crate::ID, &accounts.deployer.key(), Some(&accounts.protocol.key()));
    invoke(
        &handover,
        &[
            accounts.program_data.to_account_info(),
            accounts.deployer.to_account_info(),
            accounts.protocol.to_account_info(),
            accounts.loader.to_account_info(),
        ],
    )?;

    emit!(ProtocolInitialized {
        admin: roles.admin,
        guardian: roles.guardian,
        council: roles.council,
        listing_signer: roles.listing_signer,
        volatility_publisher: roles.volatility_publisher,
        usdc_mint: usdc_mint(),
    });
    Ok(())
}

/// Testnet has no Circle USDC, so the testnet build creates a 6-decimal stand-in mint at its
/// program-derived address, with the admin as mint authority.
#[cfg(feature = "testnet")]
fn create_usdc_stand_in(accounts: &InitializeProtocol, admin: &Pubkey) -> Result<()> {
    use crate::constants::USDC_MINT_SEED;
    use anchor_spl::token::{self, InitializeMint2};

    let (_, bump) = Pubkey::find_program_address(&[USDC_MINT_SEED], &crate::ID);
    crate::instructions::create_pda(
        &accounts.deployer.to_account_info(),
        &accounts.system_program.to_account_info(),
        &accounts.usdc_mint.to_account_info(),
        Mint::LEN,
        &token::ID,
        &[USDC_MINT_SEED, &[bump]],
    )?;
    let initialization = InitializeMint2 { mint: accounts.usdc_mint.to_account_info() };
    token::initialize_mint2(
        CpiContext::new(accounts.token_program.to_account_info(), initialization),
        USDC_DECIMALS,
        admin,
        None,
    )
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(init, payer = payer, space = 8 + Vault::INIT_SPACE, seeds = [Vault::SEED], bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        address = usdc_mint() @ CalderError::InvalidAccount,
        constraint = usdc_mint.decimals == USDC_DECIMALS @ CalderError::InvalidAccount
    )]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(init, payer = payer, seeds = [Vault::TOKENS_SEED], bump, token::mint = usdc_mint, token::authority = vault)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = payer,
        seeds = [Vault::SHARE_MINT_SEED],
        bump,
        mint::decimals = USDC_DECIMALS,
        mint::authority = vault
    )]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(init, payer = payer, seeds = [Vault::LOCKED_SHARES_SEED], bump, token::mint = share_mint, token::authority = vault)]
    pub locked_shares: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = payer, seeds = [Bond::TOKENS_SEED], bump, token::mint = usdc_mint, token::authority = protocol)]
    pub bond_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// One-time setup of the vault (sections 7.5 and 14.1): its USDC account, the vault share mint (a
/// standard SPL token), the account holding shares in withdrawal requests, and the account holding
/// relayer, resolver and dispute bonds apart from LP money. Every address is fixed, so anyone can
/// pay for it once the protocol exists.
pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bump = ctx.bumps.vault;
    let accounts = ctx.accounts;
    let vault = Vault {
        usdc_mint: accounts.usdc_mint.key(),
        tokens: accounts.vault_tokens.key(),
        share_mint: accounts.share_mint.key(),
        locked_shares: accounts.locked_shares.key(),
        lp_capital: 0,
        protocol_fees: 0,
        positions_worst_case: 0,
        borrow_index: 0,
        borrow_rolled_at: now,
        starting_capacity_used: 0,
        marks: MarkTotals::default(),
        queue: WithdrawalQueue::default(),
        bump,
    };
    accounts.vault.set_inner(vault);
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteRoleChange<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, close = admin)]
    pub change: Box<Account<'info, Change>>,
}

/// Section 17.1: replaces a role holder after the timelock. A new guardian clears any cancelled
/// guardian-seat change, since the re-queue rule limits the guardian that cancelled it.
pub fn execute_role_change(ctx: Context<ExecuteRoleChange>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    run(&accounts.change, now)?;
    let protocol = &mut accounts.protocol;
    match &accounts.change.action {
        ChangeAction::SetAdmin(key) => protocol.admin = *key,
        ChangeAction::SetGuardian(key) => {
            protocol.guardian = *key;
            protocol.cancelled_guardian = None;
        }
        ChangeAction::SetCouncil(key) => protocol.council = *key,
        ChangeAction::SetListingSigner(key) => protocol.listing_signer = *key,
        ChangeAction::SetVolatilityPublisher(key) => protocol.volatility_publisher = *key,
        _ => return err!(CalderError::InvalidAccount),
    }
    Ok(())
}

#[derive(Accounts)]
pub struct CollectProtocolFees<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump, has_one = admin @ CalderError::Unauthorized)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.usdc_mint)]
    pub destination: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Section 12.2: pays out the protocol's 10% of fees, which accrue in the vault until collected.
pub fn collect_protocol_fees(ctx: Context<CollectProtocolFees>) -> Result<()> {
    let accounts = ctx.accounts;
    let amount = accounts.vault.protocol_fees;
    require!(amount > 0, CalderError::InvalidAmount);
    accounts.vault.protocol_fees = 0;
    pay_from_vault(
        &accounts.token_program.to_account_info(),
        &accounts.vault,
        &accounts.vault_tokens.to_account_info(),
        &accounts.destination.to_account_info(),
        amount,
    )?;
    emit!(ProtocolFeesCollected { amount, to: accounts.destination.key() });
    Ok(())
}
