import { claimPayout } from "./claim-pricing.ts";
import { PROTOCOL } from "./tiers.ts";
import { SCALE, min, mulDiv, mulDivUp } from "./units.ts";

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
