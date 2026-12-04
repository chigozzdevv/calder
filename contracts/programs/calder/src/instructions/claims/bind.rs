use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;
use anchor_spl::token::{Token, TokenAccount};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::{
    add_claims, binary_price, binary_trading, bind_refusal, claim_approval, event_price, event_trading,
    move_allocation, move_share, move_tag_allocations, refresh_binary_market, refresh_event_market, set_aside,
    trade_update, unit_shares, ClaimCaps, ClaimFees, ClaimFill, ClaimOrder, ClaimRates, ClaimTokens, ShareUse,
    UnitPricing,
};
use crate::errors::CalderError;
use crate::events::ClaimBound;
use crate::instructions::apps::tags::Groups;
use crate::instructions::{require_app_approval, SignedUpdate, SignerApproval};
use crate::math::odds::{claim_cost, ClaimPrice};
use crate::math::risk::GroupKey;
use crate::math::spread::slippage_refusal;
use crate::math::{add, add_u64, to_u64, TradeSide};
use crate::state::{
    App, BinaryMarket, BinaryUnit, Claim, EventMarket, Feed, Fill, FillTerms, MarketKind, Protocol, Relayer,
    RiskGroup, SharedReserve, Vault, COVER_SEED,
};

/// Sections 15 and 17.1: a bind adds risk, so it waits while the emergency pause is on or the app
/// is reduce-only. It needs at least one share and an unused cover address: a cover already at the
/// nonce's address means its authorization was used.
fn bind_allowed(protocol: &Protocol, app: &App, claim: &Claim, order: &ClaimOrder) -> Result<()> {
    require!(!protocol.paused, CalderError::Paused);
    require!(!app.is_reduce_only(), CalderError::ReduceOnly);
    require_keys_eq!(claim.owner, Pubkey::default(), CalderError::Unauthorized);
    require!(order.shares > 0, CalderError::InvalidAmount);
    Ok(())
}

/// What a bind pays (sections 8.4, 13 and 15): the claim's cost, refused above the order's max
/// cost, and the fees on top, which the owner's USDC must cover with it.
fn bind_payment(
    order: &ClaimOrder,
    price: &ClaimPrice,
    rates: &ClaimRates,
    app: &App,
    balance: u64,
) -> Result<(u128, ClaimFees)> {
    let cost = claim_cost(u128::from(order.shares), price.price)?;
    slippage_refusal(TradeSide::Buy, cost, u128::from(order.max_cost))?;
    let fees = rates.fees(cost, app)?;
    require!(u128::from(balance) >= add(cost, fees.total()?)?, CalderError::InsufficientFunds);
    Ok((cost, fees))
}

fn new_claim(
    owner: Pubkey,
    app: Pubkey,
    market: Pubkey,
    order: &ClaimOrder,
    cost: u128,
    now: i64,
    bump: u8,
) -> Result<Claim> {
    Ok(Claim {
        owner,
        app,
        market,
        nonce: order.nonce,
        outcome: order.outcome,
        shares: order.shares,
        cost: to_u64(cost)?,
        opened_at: now,
        bump,
    })
}

#[derive(Accounts)]
#[instruction(order: ClaimOrder)]
pub struct BindBinaryClaim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// A program-id app's app address, which approves the bind by signing it (section 15).
    pub app_address: Option<Signer<'info>>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Box<Account<'info, Protocol>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(
        mut,
        has_one = app @ CalderError::InvalidAccount,
        has_one = feed @ CalderError::InvalidAccount,
        has_one = unit @ CalderError::InvalidAccount
    )]
    pub market: Box<Account<'info, BinaryMarket>>,
    #[account(mut)]
    pub feed: Box<Account<'info, Feed>>,
    #[account(mut)]
    pub unit: Box<Account<'info, BinaryUnit>>,
    /// The claim book group of the unit's asset class.
    #[account(mut, constraint = group.key == GroupKey::AssetClass(unit.asset_class) @ CalderError::InvalidAccount)]
    pub group: Box<Account<'info, RiskGroup>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// Created here; an existing cover at this address means its authorization was already used.
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Claim::INIT_SPACE,
        seeds = [COVER_SEED, app.key().as_ref(), owner.key().as_ref(), order.nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub claim: Box<Account<'info, Claim>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    /// CHECK: the instructions sysvar, read for a backend-signer app's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 8.4, 8.7 and 15: binds a binary claim. It prices the claim on-chain from Pyth and the
/// feed's published σ, refreshes every strike of the market's unit from that one price, adds the
/// claim to the claim book and sets aside what it adds to the lock, then checks the book's bound,
/// the per-market check and every cap before the owner pays the cost and fees into the vault.
pub fn bind_binary_claim(
    ctx: Context<BindBinaryClaim>,
    order: ClaimOrder,
    approval: Option<SignerApproval>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let (claim_bump, fill_bump) = (ctx.bumps.claim, ctx.bumps.fill);
    let accounts = ctx.accounts;
    bind_allowed(&accounts.protocol, &accounts.app, &accounts.claim, &order)?;
    binary_trading(&accounts.market, &accounts.feed, now)?;
    let signed = claim_approval(&accounts.app, accounts.owner.key(), accounts.market.key(), &order, approval)?;
    require_app_approval(&accounts.app, accounts.app_address.as_deref(), &accounts.instructions, signed, now)?;

    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let oracle = accounts.feed.use_price(&accounts.price_update, now)?;
    let pricing = UnitPricing::new(&accounts.market, &accounts.feed, &oracle, now)?;
    let vault_value = accounts.vault.value(now)?;
    let price = binary_price(&accounts.market, &accounts.feed, &pricing, TradeSide::Buy, order.outcome, vault_value)?;
    let tier = accounts.feed.tier;
    let rates = ClaimRates::of(&accounts.app, MarketKind::Binary, Some(tier), now)?;
    let (cost, fees) = bind_payment(&order, &price, &rates, &accounts.app, accounts.owner_usdc.amount)?;

    let shares = u128::from(order.shares);
    let deficit_before = accounts.shared_reserve.deficit();
    let previous = ShareUse::of_binary(&accounts.market);
    add_claims(&mut accounts.market.claims, &mut accounts.shared_reserve, order.outcome, shares, cost)?;
    let held = unit_shares(&mut accounts.unit, &accounts.market, order.outcome)?;
    *held = add_u64(*held, shares)?;
    let share = refresh_binary_market(
        &mut accounts.market,
        &mut accounts.unit,
        &mut accounts.group,
        &mut accounts.shared_reserve,
        &pricing,
    )?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, rates.ratio)?;
    accounts.market.capacity = next.capacity;
    accounts.market.starting_capacity = next.starting_capacity;
    accounts.feed.binary_lp_allocation = move_allocation(accounts.feed.binary_lp_allocation, &previous, &next)?;
    fees.credit(&mut accounts.app, &mut accounts.vault, rates.ratio)?;
    set_aside(&accounts.vault, &mut accounts.shared_reserve, deficit_before)?;
    let caps = ClaimCaps {
        kind: MarketKind::Binary,
        tier: Some(tier),
        vault_value,
        feed_binaries: Some(u128::from(accounts.feed.binary_lp_allocation)),
        tags: &[],
    };
    bind_refusal(&accounts.app, &accounts.vault, &accounts.shared_reserve, &accounts.market.claims, &next, &caps)?;

    let tokens = ClaimTokens {
        token_program: accounts.token_program.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    tokens.pay_in(&accounts.owner.to_account_info(), add(cost, fees.total()?)?)?;
    let (owner, app, market) = (accounts.owner.key(), accounts.app.key(), accounts.market.key());
    accounts.claim.set_inner(new_claim(owner, app, market, &order, cost, now, claim_bump)?);
    let terms = FillTerms::Binary {
        outcome: order.outcome,
        fair_value: to_u64(price.fair_odds)?,
        volatility: pricing.volatility,
        shares: order.shares,
        base: to_u64(cost)?,
    };
    let fill = ClaimFill {
        market,
        app,
        payer: owner,
        side: TradeSide::Buy,
        price_time: oracle.publish_time,
        fee_bps: rates.fee_bps,
        terms,
    }
    .record(&mut accounts.market.fills, &mut accounts.app, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(ClaimBound {
        claim: accounts.claim.key(),
        market,
        owner,
        outcome: order.outcome,
        shares: order.shares,
        price: to_u64(price.price)?,
        cost: to_u64(cost)?,
        calder_fee: to_u64(fees.calder)?,
        app_fee: to_u64(fees.app)?,
        fill: fill_index,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(order: ClaimOrder)]
pub struct BindEventClaim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// A program-id app's app address, which approves the bind by signing it (section 15).
    pub app_address: Option<Signer<'info>>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Box<Account<'info, Protocol>>,
    #[account(mut)]
    pub app: Box<Account<'info, App>>,
    #[account(mut, has_one = app @ CalderError::InvalidAccount)]
    pub market: Box<Account<'info, EventMarket>>,
    /// The registry record of the relayer key that signed the update.
    pub relayer: Box<Account<'info, Relayer>>,
    #[account(mut, seeds = [Vault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    /// Created here; an existing cover at this address means its authorization was already used.
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Claim::INIT_SPACE,
        seeds = [COVER_SEED, app.key().as_ref(), owner.key().as_ref(), order.nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub claim: Box<Account<'info, Claim>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Fill::INIT_SPACE,
        seeds = [Fill::SEED, market.key().as_ref(), market.fills.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Box<Account<'info, Fill>>,
    #[account(mut, token::mint = vault.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = vault.tokens @ CalderError::InvalidAccount)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    /// CHECK: the instructions sysvar, read for the relayer's and a backend-signer app's Ed25519
    /// signatures.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Sections 8.7, 9.4, 9.6 and 15: binds an event claim. It prices the claim on-chain from the
/// relayer's signed update, which must pass the trade rules and moves the market's reference, adds
/// the claim to the claim book at the market's bound bid and ask and sets aside what it adds to the
/// lock, then checks the book's bound, the per-market check and every cap before the owner pays the
/// cost and fees into the vault. A market whose venue changed it after listing is reduce-only. The
/// remaining accounts are the claim book groups of the market's tags and every group they lead to,
/// as for `Groups`.
pub fn bind_event_claim<'info>(
    ctx: Context<'_, '_, '_, 'info, BindEventClaim<'info>>,
    order: ClaimOrder,
    update: SignedUpdate,
    approval: Option<SignerApproval>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let (claim_bump, fill_bump) = (ctx.bumps.claim, ctx.bumps.fill);
    let accounts = &mut *ctx.accounts;
    bind_allowed(&accounts.protocol, &accounts.app, &accounts.claim, &order)?;
    require!(!accounts.market.venue_changed, CalderError::ReduceOnly);
    event_trading(&accounts.market, now)?;
    let signed = claim_approval(&accounts.app, accounts.owner.key(), accounts.market.key(), &order, approval)?;
    require_app_approval(&accounts.app, accounts.app_address.as_deref(), &accounts.instructions, signed, now)?;

    accounts.vault.roll_borrow_index(&accounts.shared_reserve, now)?;
    let relayed = trade_update(&mut accounts.market, &accounts.relayer, &accounts.instructions, &update, now)?;
    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let vault_value = accounts.vault.value(now)?;
    let price = event_price(&accounts.market, &groups, &relayed, TradeSide::Buy, order.outcome, vault_value)?;
    let rates = ClaimRates::of(&accounts.app, MarketKind::Event, None, now)?;
    let (cost, fees) = bind_payment(&order, &price, &rates, &accounts.app, accounts.owner_usdc.amount)?;

    let shares = u128::from(order.shares);
    let deficit_before = accounts.shared_reserve.deficit();
    let previous = ShareUse::of_event(&accounts.market);
    add_claims(&mut accounts.market.claims, &mut accounts.shared_reserve, order.outcome, shares, cost)?;
    let share = refresh_event_market(&mut accounts.market, &mut groups, &mut accounts.shared_reserve)?;
    let next = move_share(&mut accounts.app, &mut accounts.vault, &previous, share, rates.ratio)?;
    accounts.market.capacity = next.capacity;
    let tags = move_tag_allocations(&accounts.market, &mut groups, &previous, &next)?;
    fees.credit(&mut accounts.app, &mut accounts.vault, rates.ratio)?;
    set_aside(&accounts.vault, &mut accounts.shared_reserve, deficit_before)?;
    let caps = ClaimCaps { kind: MarketKind::Event, tier: None, vault_value, feed_binaries: None, tags: &tags };
    bind_refusal(&accounts.app, &accounts.vault, &accounts.shared_reserve, &accounts.market.claims, &next, &caps)?;
    groups.save()?;

    let tokens = ClaimTokens {
        token_program: accounts.token_program.to_account_info(),
        vault_tokens: accounts.vault_tokens.to_account_info(),
        owner_usdc: accounts.owner_usdc.to_account_info(),
    };
    tokens.pay_in(&accounts.owner.to_account_info(), add(cost, fees.total()?)?)?;
    let (owner, app, market) = (accounts.owner.key(), accounts.app.key(), accounts.market.key());
    accounts.claim.set_inner(new_claim(owner, app, market, &order, cost, now, claim_bump)?);
    let terms = FillTerms::Event {
        outcome: order.outcome,
        update: relayed.prices(),
        shares: order.shares,
        base: to_u64(cost)?,
    };
    let fill = ClaimFill {
        market,
        app,
        payer: owner,
        side: TradeSide::Buy,
        price_time: relayed.read_at,
        fee_bps: rates.fee_bps,
        terms,
    }
    .record(&mut accounts.market.fills, &mut accounts.app, now, fill_bump)?;
    let fill_index = fill.index;
    accounts.fill.set_inner(fill);

    emit!(ClaimBound {
        claim: accounts.claim.key(),
        market,
        owner,
        outcome: order.outcome,
        shares: order.shares,
        price: to_u64(price.price)?,
        cost: to_u64(cost)?,
        calder_fee: to_u64(fees.calder)?,
        app_fee: to_u64(fees.app)?,
        fill: fill_index,
    });
    Ok(())
}
