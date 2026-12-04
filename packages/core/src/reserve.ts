import { PROTOCOL, TIERS } from "./tiers.ts";
import type { MarkResults, Refusal, Side, Tier } from "./types.ts";
import { BPS, SCALE, abs, bpsOfUp, clamp, divFloor, max, min, mulDiv, mulDivFloor, mulDivUp } from "./units.ts";

/** Quantity = size ÷ entry price, at SCALE: USDC base units per unit of the feed's price mantissa. */
export function quantityOf(size: bigint, entryPrice: bigint): bigint {
  return mulDiv(size, SCALE, entryPrice);
}

/** Size = quantity × price, rounded up. */
export function sizeOf(quantity: bigint, price: bigint): bigint {
  return mulDivUp(quantity, price, SCALE);
}

/** Section 7.2: size × max move, rounded up. */
export function reserveOf(size: bigint, maxMoveBps: bigint): bigint {
  return bpsOfUp(size, maxMoveBps);
}

/** Entry × (1 + max move) for a long, rounded up, and entry × (1 − max move) for a short, rounded down. */
export function capPrice(side: Side, entryPrice: bigint, maxMoveBps: bigint): bigint {
  return side === "long"
    ? mulDivUp(entryPrice, BPS + maxMoveBps, BPS)
    : mulDiv(entryPrice, BPS - min(maxMoveBps, BPS), BPS);
}

/** Section 7.2: the position closes at its cap once its closing price reaches the cap price. */
export function capReached(side: Side, cap: bigint, closingPrice: bigint): boolean {
  return side === "long" ? closingPrice >= cap : closingPrice <= cap;
}

/** Section 7.2: min(10 × typical daily move rounded down to a whole percent, 100%). */
export function maxMoveLimitBps(typicalDailyMoveBps: bigint): bigint {
  const tenfold = typicalDailyMoveBps * PROTOCOL.maxMoveLimitMultiple;
  return min(tenfold - (tenfold % 100n), PROTOCOL.maxMoveCeilingBps);
}

/** A market's max move for new positions: at most the feed's current limit. */
export function effectiveMaxMoveBps(marketMaxMoveBps: bigint, limitBps: bigint): bigint {
  return min(marketMaxMoveBps, limitBps);
}

/** Each weekly update of the typical daily move can move it by at most 25% (section 7.2). */
export function typicalDailyMoveUpdateAllowed(previousBps: bigint, nextBps: bigint): boolean {
  return abs(nextBps - previousBps) * BPS <= PROTOCOL.typicalDailyMoveUpdateBps * previousBps;
}

/** Market creation (section 6.5): max move within the feed's limit and leverage within the tier's. */
export function perpMarketRefusal(maxMoveBps: bigint, limitBps: bigint, maxLeverage: bigint, tier: Tier): Refusal | null {
  if (maxMoveBps > limitBps) return "MaxMoveTooHigh";
  if (maxLeverage < 1n || maxLeverage > TIERS[tier].maxLeverage) return "LeverageTooHigh";
  return null;
}

/** Section 7.2: collateral of at least the minimum, and size ÷ collateral within the market's max leverage. */
export function perpBindRefusal(size: bigint, collateral: bigint, maxLeverage: bigint): Refusal | null {
  if (collateral < PROTOCOL.minCollateral) return "BelowMinCollateral";
  if (size > maxLeverage * collateral) return "LeverageTooHigh";
  return null;
}

/**
 * Sections 7.1 and 7.2: quantity × (exit − entry) for a long, quantity × (entry − exit) for a short,
 * rounded toward −∞, and never more than the reserve.
 */
export function pnl(side: Side, quantity: bigint, entryPrice: bigint, exitPrice: bigint, reserve: bigint): bigint {
  const move = side === "long" ? exitPrice - entryPrice : entryPrice - exitPrice;
  return min(mulDivFloor(move, quantity, SCALE), reserve);
}

export function equity(collateral: bigint, pnlAtClose: bigint, borrowOwed: bigint): bigint {
  return collateral + pnlAtClose - borrowOwed;
}

export function maintenanceMargin(size: bigint, maintenanceMarginBps: bigint): bigint {
  return bpsOfUp(size, maintenanceMarginBps);
}

/** Section 7.4: liquidatable when equity ≤ maintenance margin × size. */
export function isLiquidatable(equityValue: bigint, size: bigint, maintenanceMarginBps: bigint): boolean {
  return equityValue <= maintenanceMargin(size, maintenanceMarginBps);
}

/** The closing price at which equity reaches maintenance margin, rounded toward entry for safety: up for a long, down for a short. */
export function liquidationPrice(
  side: Side,
  entryPrice: bigint,
  quantity: bigint,
  collateral: bigint,
  borrowOwed: bigint,
  size: bigint,
  maintenanceMarginBps: bigint,
): bigint {
  const cushion = collateral - borrowOwed - maintenanceMargin(size, maintenanceMarginBps);
  const distance = divFloor(cushion * SCALE, quantity);
  return side === "long" ? max(entryPrice - distance, 0n) : entryPrice + distance;
}

/**
 * Section 7.3: size ÷ (collateral after the removal + min(0, PnL) − borrow fees owed) within max leverage.
 * At every tier max leverage leaves more than maintenance margin, so this check also keeps the position above it.
 */
export function removeCollateralRefusal(
  size: bigint,
  collateralAfter: bigint,
  pnlAtClose: bigint,
  borrowOwed: bigint,
  maxLeverage: bigint,
): Refusal | null {
  const denominator = collateralAfter + min(0n, pnlAtClose) - borrowOwed;
  if (denominator <= 0n || size > maxLeverage * denominator) return "LeverageTooHigh";
  return null;
}

export interface PositionPortion {
  size: bigint;
  quantity: bigint;
  collateral: bigint;
  reserve: bigint;
}

/** Section 7.3: closing part of the size releases the same fraction of quantity, collateral and reserve, rounded down. */
export function closedPortion(position: PositionPortion, closeSize: bigint): PositionPortion {
  if (closeSize <= 0n || closeSize > position.size) throw new RangeError("close size must be positive and at most the size");
  if (closeSize === position.size) return { ...position };
  return {
    size: closeSize,
    quantity: mulDiv(position.quantity, closeSize, position.size),
    collateral: mulDiv(position.collateral, closeSize, position.size),
    reserve: mulDiv(position.reserve, closeSize, position.size),
  };
}

export interface Settlement {
  borrowFeesPaid: bigint;
  /** The trader's loss collected from collateral: a trading gain for the app ledger. */
  lossCollected: bigint;
  /** A loss beyond the collateral: income that never arrived (section 12.5). */
  shortfall: bigint;
  /** The trader's profit: a trading loss for the app ledger. */
  traderWin: bigint;
  calderFeePaid: bigint;
  appFeePaid: bigint;
  rewardPaid: bigint;
  toOwner: bigint;
}

/**
 * Settles a closing position: borrow fees from collateral first, then PnL, then closing fees
 * (Calder's, then the app's), then any keeper or liquidator reward, each capped by what is left.
 */
export function settlePosition(
  collateral: bigint,
  pnlAtClose: bigint,
  borrowOwed: bigint,
  fees: { calder: bigint; app: bigint },
  reward: bigint,
): Settlement {
  const borrowFeesPaid = min(borrowOwed, collateral);
  let remaining = collateral - borrowFeesPaid;
  let lossCollected = 0n;
  let shortfall = 0n;
  let traderWin = 0n;
  if (pnlAtClose < 0n) {
    lossCollected = min(-pnlAtClose, remaining);
    shortfall = -pnlAtClose - lossCollected;
    remaining -= lossCollected;
  } else {
    traderWin = pnlAtClose;
    remaining += traderWin;
  }
  const calderFeePaid = min(fees.calder, remaining);
  remaining -= calderFeePaid;
  const appFeePaid = min(fees.app, remaining);
  remaining -= appFeePaid;
  const rewardPaid = min(reward, remaining);
  return { borrowFeesPaid, lossCollected, shortfall, traderWin, calderFeePaid, appFeePaid, rewardPaid, toOwner: remaining - rewardPaid };
}

/** Section 7.4: 0.5% of size, capped at the collateral left after the loss; it replaces the closing fees. */
export function liquidate(collateral: bigint, pnlAtClose: bigint, borrowOwed: bigint, size: bigint): Settlement {
  return settlePosition(collateral, pnlAtClose, borrowOwed, { calder: 0n, app: 0n }, bpsOfUp(size, PROTOCOL.liquidationFeeBps));
}

/**
 * One side of a perp market as its sums keep it (section 7.5): Σ quantity at SCALE, Σ quantity × entry
 * price, Σ collateral and Σ reserve, with the side's borrow fees owed.
 */
export interface PerpSideSums {
  quantity: bigint;
  quantityEntry: bigint;
  collateral: bigint;
  reserve: bigint;
  feesOwed: bigint;
}

/**
 * Section 12.7: what one side's open positions win at `price`, negative when they lose, from its sums:
 * Σ PnL rounded toward −∞, at most Σ reserve and at least the loss of all the collateral left after
 * borrow fees.
 */
export function perpSideResult(side: Side, sums: PerpSideSums, price: bigint): bigint {
  const total = price * sums.quantity;
  const move = side === "long" ? total - sums.quantityEntry : sums.quantityEntry - total;
  const left = sums.collateral - min(sums.feesOwed, sums.collateral);
  return clamp(divFloor(move, SCALE), -left, sums.reserve);
}

/**
 * Section 12.7: a perp market's results for its mark: its open positions at the lowest value over
 * `prices`, every position owed its full reserve (withdrawals), and every position losing all its
 * collateral (deposits), with the borrow fees owed counted in all three.
 */
export function perpMarkResults(longs: PerpSideSums, shorts: PerpSideSums, prices: readonly bigint[]): MarkResults {
  if (prices.length === 0) throw new RangeError("a mark needs a price");
  const values = prices.map((price) => -(perpSideResult("long", longs, price) + perpSideResult("short", shorts, price)));
  const longFees = min(longs.feesOwed, longs.collateral);
  const shortFees = min(shorts.feesOwed, shorts.collateral);
  return {
    value: values.reduce((lowest, value) => min(lowest, value)),
    withdraw: -(longs.reserve + shorts.reserve),
    deposit: longs.collateral - longFees + shorts.collateral - shortFees,
    fees: longFees + shortFees,
  };
}

/** Section 12.7: a closed market's last price moved by its tier's gap buffer each way, rounded away from it. */
export function gapPrices(price: bigint, gapBufferBps: bigint): bigint[] {
  const gap = bpsOfUp(price, gapBufferBps);
  return [price - gap, price + gap];
}
