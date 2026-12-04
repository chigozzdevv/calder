import type { Side } from "./types.ts";
import { SCALE, max, min, mulDiv, mulDivUp, positivePart } from "./units.ts";

/** A feed's netting state (section 11.5). An entry price is 0 while its side is empty. */
export interface FeedNetting {
  longQuantity: bigint;
  shortQuantity: bigint;
  lowestLongEntry: bigint;
  highestShortEntry: bigint;
  longReserves: bigint;
  shortReserves: bigint;
}

export const EMPTY_FEED_NETTING: FeedNetting = {
  longQuantity: 0n,
  shortQuantity: 0n,
  lowestLongEntry: 0n,
  highestShortEntry: 0n,
  longReserves: 0n,
  shortReserves: 0n,
};

/** A bind or a renewal's new terms: the sums grow, a only moves down and b only up. */
export function addToFeed(state: FeedNetting, side: Side, quantity: bigint, reserve: bigint, entryPrice: bigint): FeedNetting {
  if (side === "long") {
    return {
      ...state,
      longQuantity: state.longQuantity + quantity,
      longReserves: state.longReserves + reserve,
      lowestLongEntry: state.longQuantity === 0n ? entryPrice : min(state.lowestLongEntry, entryPrice),
    };
  }
  return {
    ...state,
    shortQuantity: state.shortQuantity + quantity,
    shortReserves: state.shortReserves + reserve,
    highestShortEntry: state.shortQuantity === 0n ? entryPrice : max(state.highestShortEntry, entryPrice),
  };
}

/** A close, partial close, cap close, liquidation or a renewal's old terms; an entry resets when its side empties. */
export function removeFromFeed(state: FeedNetting, side: Side, quantity: bigint, reserve: bigint): FeedNetting {
  if (side === "long") {
    if (quantity > state.longQuantity || reserve > state.longReserves) throw new RangeError("removing more than the feed's longs hold");
    const longQuantity = state.longQuantity - quantity;
    return {
      ...state,
      longQuantity,
      longReserves: state.longReserves - reserve,
      lowestLongEntry: longQuantity === 0n ? 0n : state.lowestLongEntry,
    };
  }
  if (quantity > state.shortQuantity || reserve > state.shortReserves) throw new RangeError("removing more than the feed's shorts hold");
  const shortQuantity = state.shortQuantity - quantity;
  return {
    ...state,
    shortQuantity,
    shortReserves: state.shortReserves - reserve,
    highestShortEntry: shortQuantity === 0n ? 0n : state.highestShortEntry,
  };
}

/** min(R_L, Q_L × (P − a)⁺), rounded up. */
export function longsOwedAt(state: FeedNetting, price: bigint): bigint {
  if (state.longQuantity === 0n) return 0n;
  return min(state.longReserves, mulDivUp(state.longQuantity, positivePart(price - state.lowestLongEntry), SCALE));
}

/** min(R_S, Q_S × (b − P)⁺), rounded up. */
export function shortsOwedAt(state: FeedNetting, price: bigint): bigint {
  if (state.shortQuantity === 0n) return 0n;
  return min(state.shortReserves, mulDivUp(state.shortQuantity, positivePart(state.highestShortEntry - price), SCALE));
}

/**
 * Section 11.5: the largest of longs owed plus shorts owed at P = a, a + R_L ÷ Q_L, b − R_S ÷ Q_S and b.
 * At the two inner prices the capped side is counted at its full reserves and the other side at
 * the breakpoint rounded in its favor, so the result never understates the exact maximum.
 */
export function netWorstCase(state: FeedNetting): bigint {
  const { longQuantity, shortQuantity, lowestLongEntry: a, highestShortEntry: b, longReserves, shortReserves } = state;
  if (shortQuantity === 0n) return longQuantity === 0n ? 0n : longReserves;
  if (longQuantity === 0n) return shortReserves;
  const atLongCap = a + mulDiv(longReserves, SCALE, longQuantity);
  const atShortCap = b - mulDiv(shortReserves, SCALE, shortQuantity);
  return [
    longsOwedAt(state, a) + shortsOwedAt(state, a),
    longReserves + shortsOwedAt(state, atLongCap),
    longsOwedAt(state, atShortCap) + shortReserves,
    longsOwedAt(state, b) + shortsOwedAt(state, b),
  ].reduce(max);
}

/** Σ over feeds of the net worst case + max(shared reserve, lock), positions and claims never netted. */
export function vaultReserves(netWorstCases: readonly bigint[], sharedReserve: bigint, lock: bigint): bigint {
  return netWorstCases.reduce((sum, value) => sum + value, 0n) + max(sharedReserve, lock);
}
