use anchor_lang::prelude::*;

use super::fees::split_fees;
use super::odds::claim_payout;
use super::{add, bps_of_up, mul_div, mul_div_up, signed, signed_add, signed_sub, sub, MathResult, Outcome, SCALE};
use crate::constants::{LIQUIDATION_FEE_BPS, MIN_BACKING_TO_LEAVE_REDUCE_ONLY};
use crate::errors::CalderError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct AppLedger {
    pub backing: u128,
    pub fee_reserve: u128,
    pub backing_covered: u128,
    pub fee_reserve_covered: u128,
    pub lp_covered: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GainUse {
    pub lp_repaid: u128,
    pub fee_reserve_refilled: u128,
    pub backers_repaid: u128,
    pub backers: u128,
    pub lps: u128,
}

pub fn apply_gain(ledger: &AppLedger, gain: u128, cut: u128) -> MathResult<(AppLedger, GainUse)> {
    let mut rest = gain;
    let lp_repaid = rest.min(ledger.lp_covered);
    rest -= lp_repaid;
    let fee_reserve_refilled = rest.min(ledger.fee_reserve_covered);
    rest -= fee_reserve_refilled;
    let backers_repaid = rest.min(ledger.backing_covered);
    rest -= backers_repaid;
    let backers = mul_div(rest, cut, SCALE)?;
    let lps = sub(rest, backers)?;
    let next = AppLedger {
        backing: add(add(ledger.backing, backers_repaid)?, backers)?,
        fee_reserve: add(ledger.fee_reserve, fee_reserve_refilled)?,
        backing_covered: ledger.backing_covered - backers_repaid,
        fee_reserve_covered: ledger.fee_reserve_covered - fee_reserve_refilled,
        lp_covered: ledger.lp_covered - lp_repaid,
    };
    Ok((next, GainUse { lp_repaid, fee_reserve_refilled, backers_repaid, backers, lps }))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LossPaid {
    pub backing: u128,
    pub fee_reserve: u128,
    pub lps: u128,
}

pub fn apply_loss(ledger: &AppLedger, loss: u128) -> MathResult<(AppLedger, LossPaid)> {
    let backing = loss.min(ledger.backing);
    let fee_reserve = (loss - backing).min(ledger.fee_reserve);
    let lps = loss - backing - fee_reserve;
    let next = AppLedger {
        backing: ledger.backing - backing,
        fee_reserve: ledger.fee_reserve - fee_reserve,
        backing_covered: add(ledger.backing_covered, backing)?,
        fee_reserve_covered: add(ledger.fee_reserve_covered, fee_reserve)?,
        lp_covered: add(ledger.lp_covered, lps)?,
    };
    Ok((next, LossPaid { backing, fee_reserve, lps }))
}

pub fn reduce_only_after(backing: u128, was_reduce_only: bool, starting_capacity: bool) -> bool {
    if starting_capacity {
        return false;
    }
    if backing == 0 {
        return true;
    }
    was_reduce_only && backing <= MIN_BACKING_TO_LEAVE_REDUCE_ONLY
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimSale {
    pub premium_released: u128,
    pub cost_remaining: u128,
    pub trading_loss: u128,
    pub trading_gain: u128,
}

pub fn claim_sale(cost: u128, shares: u128, shares_sold: u128, proceeds: u128) -> MathResult<ClaimSale> {
    if shares_sold == 0 || shares_sold > shares {
        return Err(CalderError::InvalidAmount);
    }
    let premium_released = if shares_sold == shares { cost } else { mul_div(cost, shares_sold, shares)? };
    Ok(ClaimSale {
        premium_released,
        cost_remaining: sub(cost, premium_released)?,
        trading_loss: proceeds.saturating_sub(premium_released),
        trading_gain: premium_released.saturating_sub(proceeds),
    })
}

pub fn pro_rata_haircut(owed: u128, available: u128) -> MathResult<u128> {
    if owed == 0 || available >= owed {
        return Ok(0);
    }
    if available == 0 {
        return Ok(SCALE);
    }
    sub(SCALE, mul_div(available, SCALE, owed)?)
}

pub fn after_haircut(amount: u128, haircut: u128) -> MathResult<u128> {
    sub(amount, mul_div_up(amount, haircut, SCALE)?)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimSettlementInput {
    pub yes_shares: u128,
    pub no_shares: u128,
    pub yes_fraction: u128,
    pub premiums: u128,
    pub backing: u128,
    pub fee_reserve: u128,
    pub shared_reserve: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimSettlement {
    pub owed: u128,
    pub haircut: u128,
    pub paid: u128,
    pub trading_gain: u128,
    pub trading_loss: u128,
}

pub fn settle_claims(input: &ClaimSettlementInput) -> MathResult<ClaimSettlement> {
    let owed_yes = claim_payout(Outcome::Yes, input.yes_shares, input.yes_fraction)?;
    let owed_no = claim_payout(Outcome::No, input.no_shares, input.yes_fraction)?;
    let owed = add(owed_yes, owed_no)?;
    let available = add(add(add(input.premiums, input.backing)?, input.fee_reserve)?, input.shared_reserve)?;
    let haircut = pro_rata_haircut(owed, available)?;
    let paid = add(after_haircut(owed_yes, haircut)?, after_haircut(owed_no, haircut)?)?;
    Ok(ClaimSettlement {
        owed,
        haircut,
        paid,
        trading_gain: input.premiums.saturating_sub(paid),
        trading_loss: paid.saturating_sub(input.premiums),
    })
}

// Mark results are in USDC base units. A positive result is a gain for the vault.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkResults {
    pub value: i128,
    pub withdraw: i128,
    pub deposit: i128,
    pub fees: u128,
}

pub fn claim_mark_results(premiums: u128, yes_shares: u128, no_shares: u128, owed: &[u128]) -> MathResult<MarkResults> {
    let largest = yes_shares.max(no_shares);
    let worth = owed.iter().copied().max().ok_or(CalderError::InvalidAmount)?.min(largest);
    let premiums = signed(premiums)?;
    Ok(MarkResults {
        value: signed_sub(premiums, signed(worth)?)?,
        withdraw: signed_sub(premiums, signed(largest)?)?,
        deposit: premiums,
        fees: 0,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkShares {
    pub lps: i128,
    pub backers: i128,
}

// Omit historical loss repayments from marks to avoid counting them once per market.
pub fn mark_shares(result: i128, backing_layer: u128, cut: u128) -> MathResult<MarkShares> {
    if result < 0 {
        let backers = signed(result.unsigned_abs().min(backing_layer))?;
        return Ok(MarkShares { lps: signed_add(result, backers)?, backers: -backers });
    }
    let backers = signed(mul_div(result.unsigned_abs(), cut, SCALE)?)?;
    Ok(MarkShares { lps: signed_sub(result, backers)?, backers })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkInput {
    pub results: MarkResults,
    pub backing_layer: u128,
    pub cut: u128,
    pub fee_reserve: u128,
    pub fee_reserve_limit: u128,
    pub fee_cut: u128,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PoolMark {
    pub value: i128,
    pub withdraw: i128,
    pub deposit: i128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkSplit {
    pub lps: PoolMark,
    pub backers: PoolMark,
}

pub fn mark_values(input: &MarkInput) -> MathResult<MarkSplit> {
    let fees = split_fees(input.results.fees, input.fee_reserve, input.fee_reserve_limit, input.fee_cut)?;
    let (lp_fees, backer_fees) = (signed(fees.lps)?, signed(fees.backers)?);
    let value = mark_shares(input.results.value, input.backing_layer, input.cut)?;
    let withdraw = mark_shares(input.results.withdraw, input.backing_layer, input.cut)?;
    let deposit = mark_shares(input.results.deposit, input.backing_layer, input.cut)?;
    Ok(MarkSplit {
        lps: PoolMark {
            value: signed_add(value.lps, lp_fees)?,
            withdraw: signed_add(withdraw.lps, lp_fees)?,
            deposit: signed_add(deposit.lps, lp_fees)?,
        },
        backers: PoolMark {
            value: signed_add(value.backers, backer_fees)?,
            withdraw: signed_add(withdraw.backers, backer_fees)?,
            deposit: signed_add(deposit.backers, backer_fees)?,
        },
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Settlement {
    pub borrow_fees_paid: u128,
    pub loss_collected: u128,
    pub shortfall: u128,
    pub trader_win: u128,
    pub calder_fee_paid: u128,
    pub app_fee_paid: u128,
    pub reward_paid: u128,
    pub to_owner: u128,
}

// Charge borrow fees before P&L, then closing fees and any keeper reward.
pub fn settle_position(
    collateral: u128,
    pnl_at_close: i128,
    borrow_owed: u128,
    calder_fee: u128,
    app_fee: u128,
    reward: u128,
) -> MathResult<Settlement> {
    let borrow_fees_paid = borrow_owed.min(collateral);
    let mut remaining = collateral - borrow_fees_paid;
    let mut loss_collected = 0;
    let mut shortfall = 0;
    let mut trader_win = 0;
    if pnl_at_close < 0 {
        let loss = pnl_at_close.unsigned_abs();
        loss_collected = loss.min(remaining);
        shortfall = loss - loss_collected;
        remaining -= loss_collected;
    } else {
        trader_win = pnl_at_close.unsigned_abs();
        remaining = add(remaining, trader_win)?;
    }
    let calder_fee_paid = calder_fee.min(remaining);
    remaining -= calder_fee_paid;
    let app_fee_paid = app_fee.min(remaining);
    remaining -= app_fee_paid;
    let reward_paid = reward.min(remaining);
    Ok(Settlement {
        borrow_fees_paid,
        loss_collected,
        shortfall,
        trader_win,
        calder_fee_paid,
        app_fee_paid,
        reward_paid,
        to_owner: remaining - reward_paid,
    })
}

pub fn liquidate(collateral: u128, pnl_at_close: i128, borrow_owed: u128, size: u128) -> MathResult<Settlement> {
    settle_position(collateral, pnl_at_close, borrow_owed, 0, 0, bps_of_up(size, LIQUIDATION_FEE_BPS)?)
}
