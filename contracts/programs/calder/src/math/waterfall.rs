//! Where money goes: a closing position's collateral (sections 7.3, 7.4 and 24.3), the app
//! ledger's gains and loss order (sections 12.3 and 12.4), claim sales, claim settlements,
//! pro-rata cuts, and how a mark splits a market's open result between LPs and backers (section
//! 12.7).

use anchor_lang::prelude::*;

use super::fees::split_fees;
use super::odds::claim_payout;
use super::{add, bps_of_up, mul_div, mul_div_up, signed, signed_add, signed_sub, sub, MathResult, Outcome, SCALE};
use crate::constants::{LIQUIDATION_FEE_BPS, MIN_BACKING_TO_LEAVE_REDUCE_ONLY};
use crate::errors::CalderError;

/// One app's ledger across all its markets (section 12): its layers and the past losses each one
/// covered, in USDC base units.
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

/// Section 12.3: a trading gain repays LPs, refills the fee reserve, repays backers, and the rest
/// is split by the blended cut. Backers' repayments and share accrue to the app's backing.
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

/// Section 12.4, steps 2 to 4: what the losing traders' margin didn't cover is paid by the app's
/// backing, then its fee reserve, then LPs (from positions' reserves or the shared reserve).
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

/// Section 11.4: an app's markets become reduce-only when its backing is used up, and leave it once
/// backing is back above 1,000 USDC. Apps on starting capacity are exempt.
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
    /// Proceeds above the released premium, paid through the loss order.
    pub trading_loss: u128,
    /// Released premium above the proceeds.
    pub trading_gain: u128,
}

/// Section 12.4: a sale is paid first from the sold shares' own premium, released pro rata to the
/// shares sold (rounded down, so the shares still held keep at least their cost).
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

/// Section 12.4, step 5: the fraction cut from every winner when the claim book can pay only
/// `available` of `owed`, at SCALE, rounded up.
pub fn pro_rata_haircut(owed: u128, available: u128) -> MathResult<u128> {
    if owed == 0 || available >= owed {
        return Ok(0);
    }
    if available == 0 {
        return Ok(SCALE);
    }
    sub(SCALE, mul_div(available, SCALE, owed)?)
}

/// What a winner owed `amount` receives after the haircut, rounded down.
pub fn after_haircut(amount: u128, haircut: u128) -> MathResult<u128> {
    sub(amount, mul_div_up(amount, haircut, SCALE)?)
}

/// One claim market at settlement, in USDC base units and shares.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimSettlementInput {
    pub yes_shares: u128,
    pub no_shares: u128,
    /// What each `yes` share pays at PRICE_SCALE; each `no` share pays the rest.
    pub yes_fraction: u128,
    /// The market's held premiums.
    pub premiums: u128,
    /// What can pay beyond the premiums: the app's backing and fee reserve, and the claim book's
    /// shared reserve.
    pub backing: u128,
    pub fee_reserve: u128,
    pub shared_reserve: u128,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClaimSettlement {
    /// What the market's claims pay before any cut.
    pub owed: u128,
    /// The pro-rata cut at SCALE.
    pub haircut: u128,
    /// What the claims are paid after the cut, each side rounded down.
    pub paid: u128,
    pub trading_gain: u128,
    pub trading_loss: u128,
}

/// Sections 8.5, 12.3 and 12.4 at a claim market's settlement: its premiums pay its winners first,
/// then the app's backing, its fee reserve and LPs from the shared reserve, and only beyond all of
/// them is every winner cut pro rata (step 5). Premiums above what is paid are a trading gain, and
/// what is paid above the premiums a trading loss.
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

/// A market's results in a mark (section 12.7), from the vault's side in USDC base units, a gain
/// positive: at the mark's prices, at its largest possible loss (for withdrawals) and at its
/// largest possible gain (for deposits), and the fees its covers owe, counted in all three.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MarkResults {
    pub value: i128,
    pub withdraw: i128,
    pub deposit: i128,
    pub fees: u128,
}

/// Section 12.7: a claim market's results for its mark: its premiums less what its claims are worth
/// at the largest of `owed`, never more than its larger side pays, since only one side wins; its
/// larger side paid in full less its premiums (withdrawals); and its premiums kept with nothing
/// owed (deposits). Claims owe no borrow fees.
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

/// Section 12.7: how one market's result in a mark falls to LPs and to its app's backers. A loss
/// takes the backing layer first, the backing the market's own covers use and at most the app's
/// backing, so the marks of an app's markets never count its backing twice, and LPs pay the rest. A
/// gain is split by the blended cut, the backers' part rounded down. Repayments of earlier losses
/// (section 12.3) aren't counted, since every market of the app would count them.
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
    /// The backing the market's own covers use, at most the app's backing.
    pub backing_layer: u128,
    /// The app's blended cut (section 12.2).
    pub cut: u128,
    /// The app's fee reserve, its limit and the backers' cut of the market's fees (section 12.2).
    pub fee_reserve: u128,
    pub fee_reserve_limit: u128,
    pub fee_cut: u128,
}

/// One pool's part of a market's mark: at the mark's prices, for withdrawals and for deposits.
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

/// Section 12.7: a market's mark for the vault's LPs and for its app's backers: each result through
/// `mark_shares`, plus each pool's part of the fees owed as section 12.2 splits them.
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
    /// The trader's loss collected from collateral: a trading gain for the app ledger.
    pub loss_collected: u128,
    /// A loss beyond the collateral: income that never arrived (section 12.5).
    pub shortfall: u128,
    /// The trader's profit: a trading loss for the app ledger.
    pub trader_win: u128,
    pub calder_fee_paid: u128,
    pub app_fee_paid: u128,
    pub reward_paid: u128,
    pub to_owner: u128,
}

/// Settles a closing position: borrow fees from collateral first, then PnL, then closing fees
/// (Calder's, then the app's), then any keeper or liquidator reward, each capped by what is left.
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

/// Section 7.4: the liquidator receives 0.5% of size, capped at the collateral left after the
/// loss; it replaces the closing fees.
pub fn liquidate(collateral: u128, pnl_at_close: i128, borrow_owed: u128, size: u128) -> MathResult<Settlement> {
    settle_position(collateral, pnl_at_close, borrow_owed, 0, 0, bps_of_up(size, LIQUIDATION_FEE_BPS)?)
}
