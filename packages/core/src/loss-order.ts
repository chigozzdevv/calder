import { claimPayout } from "./claim-pricing.ts";
import { splitFees } from "./fees.ts";
import { PROTOCOL } from "./tiers.ts";
import type { MarkResults } from "./types.ts";
import { SCALE, max, min, mulDiv, mulDivUp } from "./units.ts";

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

export function reduceOnlyAfter(backing: bigint, wasReduceOnly: boolean, startingCapacity: boolean): boolean {
  if (startingCapacity) return false;
  if (backing === 0n) return true;
  return wasReduceOnly && backing <= PROTOCOL.minBackingToLeaveReduceOnly;
}

export interface ClaimSale {
  premiumReleased: bigint;
  costRemaining: bigint;
  tradingLoss: bigint;
  tradingGain: bigint;
}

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

export function proRataHaircut(owed: bigint, available: bigint): bigint {
  if (owed <= 0n || available >= owed) return 0n;
  if (available <= 0n) return SCALE;
  return SCALE - mulDiv(available, SCALE, owed);
}

export function afterHaircut(amount: bigint, haircut: bigint): bigint {
  return amount - mulDivUp(amount, haircut, SCALE);
}

export interface ClaimSettlementInput {
  yesShares: bigint;
  noShares: bigint;
  yesFraction: bigint;
  premiums: bigint;
  backing: bigint;
  feeReserve: bigint;
  sharedReserve: bigint;
}

export interface ClaimSettlement {
  owed: bigint;
  haircut: bigint;
  paid: bigint;
  tradingGain: bigint;
  tradingLoss: bigint;
}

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
  backingLayer: bigint;
  cut: bigint;
  feeReserve: bigint;
  feeReserveLimit: bigint;
  feeCut: bigint;
}

export interface PoolMark {
  value: bigint;
  withdraw: bigint;
  deposit: bigint;
}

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
