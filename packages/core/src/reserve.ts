import { PROTOCOL, TIERS } from "./tiers.ts";
import type { MarkResults, Refusal, Side, Tier } from "./types.ts";
import { BPS, SCALE, abs, bpsOfUp, clamp, divFloor, max, min, mulDiv, mulDivFloor, mulDivUp } from "./units.ts";

export function quantityOf(size: bigint, entryPrice: bigint): bigint {
  return mulDiv(size, SCALE, entryPrice);
}

export function sizeOf(quantity: bigint, price: bigint): bigint {
  return mulDivUp(quantity, price, SCALE);
}

export function reserveOf(size: bigint, maxMoveBps: bigint): bigint {
  return bpsOfUp(size, maxMoveBps);
}

export function capPrice(side: Side, entryPrice: bigint, maxMoveBps: bigint): bigint {
  return side === "long"
    ? mulDivUp(entryPrice, BPS + maxMoveBps, BPS)
    : mulDiv(entryPrice, BPS - min(maxMoveBps, BPS), BPS);
}

export function capReached(side: Side, cap: bigint, closingPrice: bigint): boolean {
  return side === "long" ? closingPrice >= cap : closingPrice <= cap;
}

export function maxMoveLimitBps(typicalDailyMoveBps: bigint): bigint {
  const tenfold = typicalDailyMoveBps * PROTOCOL.maxMoveLimitMultiple;
  return min(tenfold - (tenfold % 100n), PROTOCOL.maxMoveCeilingBps);
}

export function effectiveMaxMoveBps(marketMaxMoveBps: bigint, limitBps: bigint): bigint {
  return min(marketMaxMoveBps, limitBps);
}

export function typicalDailyMoveUpdateAllowed(previousBps: bigint, nextBps: bigint): boolean {
  return abs(nextBps - previousBps) * BPS <= PROTOCOL.typicalDailyMoveUpdateBps * previousBps;
}

export function perpMarketRefusal(maxMoveBps: bigint, limitBps: bigint, maxLeverage: bigint, tier: Tier): Refusal | null {
  if (maxMoveBps > limitBps) return "MaxMoveTooHigh";
  if (maxLeverage < 1n || maxLeverage > TIERS[tier].maxLeverage) return "LeverageTooHigh";
  return null;
}

export function perpBindRefusal(size: bigint, collateral: bigint, maxLeverage: bigint): Refusal | null {
  if (collateral < PROTOCOL.minCollateral) return "BelowMinCollateral";
  if (size > maxLeverage * collateral) return "LeverageTooHigh";
  return null;
}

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

export function isLiquidatable(equityValue: bigint, size: bigint, maintenanceMarginBps: bigint): boolean {
  return equityValue <= maintenanceMargin(size, maintenanceMarginBps);
}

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
  lossCollected: bigint;
  shortfall: bigint;
  traderWin: bigint;
  calderFeePaid: bigint;
  appFeePaid: bigint;
  rewardPaid: bigint;
  toOwner: bigint;
}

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

export function liquidate(collateral: bigint, pnlAtClose: bigint, borrowOwed: bigint, size: bigint): Settlement {
  return settlePosition(collateral, pnlAtClose, borrowOwed, { calder: 0n, app: 0n }, bpsOfUp(size, PROTOCOL.liquidationFeeBps));
}

export interface PerpSideSums {
  quantity: bigint;
  quantityEntry: bigint;
  collateral: bigint;
  reserve: bigint;
  feesOwed: bigint;
}

export function perpSideResult(side: Side, sums: PerpSideSums, price: bigint): bigint {
  const total = price * sums.quantity;
  const move = side === "long" ? total - sums.quantityEntry : sums.quantityEntry - total;
  const left = sums.collateral - min(sums.feesOwed, sums.collateral);
  return clamp(divFloor(move, SCALE), -left, sums.reserve);
}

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

export function gapPrices(price: bigint, gapBufferBps: bigint): bigint[] {
  const gap = bpsOfUp(price, gapBufferBps);
  return [price - gap, price + gap];
}
