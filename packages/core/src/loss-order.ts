import { claimPayout } from "./claim-pricing.ts";
import { splitFees } from "./fees.ts";
import { PROTOCOL } from "./tiers.ts";
import type { MarkResults } from "./types.ts";
import { SCALE, max, min, mulDiv, mulDivUp } from "./units.ts";

/** One app's ledger across all its markets (section 12): its layers and the past losses each one covered. */
export interface AppLedger {
  backing: bigint;
  feeReserve: bigint;
  backingCovered: bigint;
  feeReserveCovered: bigint;
  lpCovered: bigint;
}

export interface GainUse {
  lpRepaid: bigint;
  feeReserveRefilled: bigint;
  backersRepaid: bigint;
  backers: bigint;
  lps: bigint;
}

/**
 * Section 12.3: a trading gain repays LPs, refills the fee reserve, repays backers, and the rest is
 * split by the blended cut. Backers' repayments and share accrue to the app's backing.
 */
export function applyGain(ledger: AppLedger, gain: bigint, cut: bigint): { ledger: AppLedger; use: GainUse } {
  if (gain < 0n) throw new RangeError("a gain must not be negative");
  let rest = gain;
  const lpRepaid = min(rest, ledger.lpCovered);
  rest -= lpRepaid;
  const feeReserveRefilled = min(rest, ledger.feeReserveCovered);
  rest -= feeReserveRefilled;
  const backersRepaid = min(rest, ledger.backingCovered);
  rest -= backersRepaid;
  const backers = mulDiv(rest, cut, SCALE);
  const lps = rest - backers;
  return {
    ledger: {
      backing: ledger.backing + backersRepaid + backers,
      feeReserve: ledger.feeReserve + feeReserveRefilled,
      backingCovered: ledger.backingCovered - backersRepaid,
      feeReserveCovered: ledger.feeReserveCovered - feeReserveRefilled,
      lpCovered: ledger.lpCovered - lpRepaid,
    },
    use: { lpRepaid, feeReserveRefilled, backersRepaid, backers, lps },
  };
}

export interface LossPaid {
  backing: bigint;
  feeReserve: bigint;
  lps: bigint;
}

/**
 * Section 12.4, steps 2 to 4: what the losing traders' margin didn't cover is paid by the app's
 * backing, then its fee reserve, then LPs (from positions' reserves or the shared reserve).
 */
export function applyLoss(ledger: AppLedger, loss: bigint): { ledger: AppLedger; paid: LossPaid } {
  if (loss < 0n) throw new RangeError("a loss must not be negative");
  const backing = min(loss, ledger.backing);
  const feeReserve = min(loss - backing, ledger.feeReserve);
  const lps = loss - backing - feeReserve;
  return {
    ledger: {
      backing: ledger.backing - backing,
      feeReserve: ledger.feeReserve - feeReserve,
      backingCovered: ledger.backingCovered + backing,
      feeReserveCovered: ledger.feeReserveCovered + feeReserve,
      lpCovered: ledger.lpCovered + lps,
    },
    paid: { backing, feeReserve, lps },
  };
}

/**
 * Section 11.4: an app's markets become reduce-only when its backing is used up, and leave it once
 * backing is back above 1,000 USDC. Apps on starting capacity are exempt.
 */
export function reduceOnlyAfter(backing: bigint, wasReduceOnly: boolean, startingCapacity: boolean): boolean {
  if (startingCapacity) return false;
  if (backing === 0n) return true;
  return wasReduceOnly && backing <= PROTOCOL.minBackingToLeaveReduceOnly;
}

export interface ClaimSale {
  premiumReleased: bigint;
  costRemaining: bigint;
  /** Proceeds above the released premium, paid through the loss order. */
  tradingLoss: bigint;
  /** Released premium above the proceeds. */
  tradingGain: bigint;
}

/**
 * Section 12.4: a sale is paid first from the sold shares' own premium, released pro rata to the
 * shares sold (rounded down, so the shares still held keep at least their cost).
 */
export function claimSale(cost: bigint, shares: bigint, sharesSold: bigint, proceeds: bigint): ClaimSale {
  if (sharesSold <= 0n || sharesSold > shares) throw new RangeError("shares sold must be positive and at most the shares held");
  const premiumReleased = sharesSold === shares ? cost : mulDiv(cost, sharesSold, shares);
  return {
    premiumReleased,
    costRemaining: cost - premiumReleased,
    tradingLoss: proceeds > premiumReleased ? proceeds - premiumReleased : 0n,
    tradingGain: premiumReleased > proceeds ? premiumReleased - proceeds : 0n,
  };
}

/** Section 12.4, step 5: the fraction cut from every winner when the claim book can pay only `available` of `owed`, at SCALE, rounded up. */
export function proRataHaircut(owed: bigint, available: bigint): bigint {
  if (owed <= 0n || available >= owed) return 0n;
  if (available <= 0n) return SCALE;
  return SCALE - mulDiv(available, SCALE, owed);
}

/** What a winner owed `amount` receives after the haircut, rounded down. */
export function afterHaircut(amount: bigint, haircut: bigint): bigint {
  return amount - mulDivUp(amount, haircut, SCALE);
}

export interface ClaimSettlementInput {
  yesShares: bigint;
  noShares: bigint;
  /** What each `yes` share pays at PRICE_SCALE; each `no` share pays the rest. */
  yesFraction: bigint;
  /** The market's held premiums. */
  premiums: bigint;
  /** What can pay beyond the premiums: the app's backing and fee reserve, and the claim book's shared reserve. */
  backing: bigint;
  feeReserve: bigint;
  sharedReserve: bigint;
}

export interface ClaimSettlement {
  /** What the market's claims pay before any cut. */
  owed: bigint;
  /** The pro-rata cut at SCALE. */
  haircut: bigint;
  /** What the claims are paid after the cut, each side rounded down. */
  paid: bigint;
  tradingGain: bigint;
  tradingLoss: bigint;
}

/**
 * Sections 8.5, 12.3 and 12.4 at a claim market's settlement: its premiums pay its winners first,
 * then the app's backing, its fee reserve and LPs from the shared reserve, and only beyond all of
 * them is every winner cut pro rata (step 5). Premiums above what is paid are a trading gain, and
 * what is paid above the premiums a trading loss.
 */
export function settleClaims(input: ClaimSettlementInput): ClaimSettlement {
  const owedYes = claimPayout("yes", input.yesShares, input.yesFraction);
  const owedNo = claimPayout("no", input.noShares, input.yesFraction);
  const owed = owedYes + owedNo;
  const haircut = proRataHaircut(owed, input.premiums + input.backing + input.feeReserve + input.sharedReserve);
  const paid = afterHaircut(owedYes, haircut) + afterHaircut(owedNo, haircut);
  return {
    owed,
    haircut,
    paid,
    tradingGain: input.premiums > paid ? input.premiums - paid : 0n,
    tradingLoss: paid > input.premiums ? paid - input.premiums : 0n,
  };
}

/**
 * Section 12.7: a claim market's results for its mark: its premiums less what its claims are worth
 * at the largest of `owed`, never more than its larger side pays, since only one side wins; its
 * larger side paid in full less its premiums (withdrawals); and its premiums kept with nothing owed
 * (deposits). Claims owe no borrow fees.
 */
export function claimMarkResults(premiums: bigint, yesShares: bigint, noShares: bigint, owed: readonly bigint[]): MarkResults {
  if (owed.length === 0) throw new RangeError("a mark needs a value");
  const largest = max(yesShares, noShares);
  const worth = min(owed.reduce((most, value) => max(most, value)), largest);
  return { value: premiums - worth, withdraw: premiums - largest, deposit: premiums, fees: 0n };
}

export interface MarkShares {
  lps: bigint;
  backers: bigint;
}

/**
 * Section 12.7: how one market's result in a mark falls to LPs and to its app's backers. A loss takes
 * the backing layer first, the backing the market's own covers use and at most the app's backing,
 * so the marks of an app's markets never count its backing twice, and LPs pay the rest. A gain is
 * split by the blended cut, the backers' part rounded down. Repayments of earlier losses (section
 * 12.3) aren't counted, since every market of the app would count them.
 */
export function markShares(result: bigint, backingLayer: bigint, cut: bigint): MarkShares {
  if (result < 0n) {
    const backers = min(-result, backingLayer);
    return { lps: result + backers, backers: -backers };
  }
  const backers = mulDiv(result, cut, SCALE);
  return { lps: result - backers, backers };
}

export interface MarkInput {
  results: MarkResults;
  /** The backing the market's own covers use, at most the app's backing. */
  backingLayer: bigint;
  /** The app's blended cut (section 12.2). */
  cut: bigint;
  /** The app's fee reserve, its limit and the backers' cut of the market's fees (section 12.2). */
  feeReserve: bigint;
  feeReserveLimit: bigint;
  feeCut: bigint;
}

/** One pool's part of a market's mark: at the mark's prices, for withdrawals and for deposits. */
export interface PoolMark {
  value: bigint;
  withdraw: bigint;
  deposit: bigint;
}

/**
 * Section 12.7: a market's mark for the vault's LPs and for its app's backers: each result through
 * markShares, plus each pool's part of the fees owed as section 12.2 splits them.
 */
export function markValues(input: MarkInput): { lps: PoolMark; backers: PoolMark } {
  const fees = splitFees(input.results.fees, input.feeReserve, input.feeReserveLimit, input.feeCut);
  const value = markShares(input.results.value, input.backingLayer, input.cut);
  const withdraw = markShares(input.results.withdraw, input.backingLayer, input.cut);
  const deposit = markShares(input.results.deposit, input.backingLayer, input.cut);
  return {
    lps: { value: value.lps + fees.lps, withdraw: withdraw.lps + fees.lps, deposit: deposit.lps + fees.lps },
    backers: { value: value.backers + fees.backers, withdraw: withdraw.backers + fees.backers, deposit: deposit.backers + fees.backers },
  };
}
