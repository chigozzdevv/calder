import type { Side } from "./types.ts";
import { SCALE, max, min, mulDiv, mulDivUp, positivePart } from "./units.ts";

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

export function longsOwedAt(state: FeedNetting, price: bigint): bigint {
  if (state.longQuantity === 0n) return 0n;
  return min(state.longReserves, mulDivUp(state.longQuantity, positivePart(price - state.lowestLongEntry), SCALE));
}

export function shortsOwedAt(state: FeedNetting, price: bigint): bigint {
  if (state.shortQuantity === 0n) return 0n;
  return min(state.shortReserves, mulDivUp(state.shortQuantity, positivePart(state.highestShortEntry - price), SCALE));
}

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

export function vaultReserves(netWorstCases: readonly bigint[], sharedReserve: bigint, lock: bigint): bigint {
  return netWorstCases.reduce((sum, value) => sum + value, 0n) + max(sharedReserve, lock);
}
