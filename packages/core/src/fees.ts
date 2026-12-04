import { backingUsed, capacityUsed, type CapacityUse } from "./capacity.ts";
import { EVENT_LIMITS, PROTOCOL, TIERS } from "./tiers.ts";
import type { MarketType, Tier } from "./types.ts";
import { BPS, SCALE, bpsOf, min, mulDiv, mulDivUp } from "./units.ts";

/** A fee of `feeBps` on `base` (a size, a cost or proceeds), times an optional flow fee multiplier, rounded up. */
export function tradingFee(base: bigint, feeBps: bigint, multiplier: bigint = SCALE): bigint {
  return mulDivUp(base * feeBps, multiplier, BPS * SCALE);
}

/** Calder's fee rate for a market: the tier's trading fee, applied to size for perps and to cost or proceeds for binaries, or the event fee. */
export function calderFeeBps(marketType: MarketType, tier: Tier | null): bigint {
  if (marketType === "event") return EVENT_LIMITS.tradingFeeBps;
  if (tier === null) throw new RangeError("perps and binaries need a tier");
  return TIERS[tier].tradingFeeBps;
}

/** Backers' cut for a market: min(90%, first-loss bonus ÷ (1 + ratio)), and 0 for an app on starting capacity (section 12.2). */
export function backersCut(ratio: bigint, startingCapacity = false): bigint {
  if (startingCapacity) return 0n;
  return min(PROTOCOL.maxBackersCut, mulDiv(PROTOCOL.firstLossBonus, SCALE, SCALE + ratio));
}

/** Σ (capacity used × ratio) ÷ Σ capacity used, or the earning market's ratio when nothing is used. */
export function weightedRatio(uses: readonly CapacityUse[], fallbackRatio: bigint): bigint {
  const used = capacityUsed(uses);
  if (used === 0n) return fallbackRatio;
  const weighted = uses.reduce((sum, use) => sum + use.capacity * use.ratio, 0n);
  return weighted / used;
}

/** 5% × the app's backing × the weighted ratio (section 12.2). */
export function feeReserveLimit(backing: bigint, uses: readonly CapacityUse[], fallbackRatio: bigint): bigint {
  return mulDiv(backing * PROTOCOL.feeReserveLimitBps, weightedRatio(uses, fallbackRatio), BPS * SCALE);
}

/**
 * min(90%, first-loss bonus × backing used ÷ capacity used) over the covers counted, or the
 * fallback (the tier cut of the market where the result arose) when they use no capacity.
 */
export function blendedCut(uses: readonly CapacityUse[], fallbackRatio: bigint, startingCapacity = false): bigint {
  if (startingCapacity) return 0n;
  const used = capacityUsed(uses);
  if (used === 0n) return backersCut(fallbackRatio);
  return min(PROTOCOL.maxBackersCut, mulDiv(PROTOCOL.firstLossBonus, backingUsed(uses), used));
}

export interface FeeSplit {
  protocol: bigint;
  feeReserve: bigint;
  backers: bigint;
  lps: bigint;
}

/**
 * Section 12.2: 10% to the protocol, 10% to the fee reserve until it holds its limit, and the
 * remainder split by backers' cut. Rounding leaves every residue with LPs.
 */
export function splitFees(fees: bigint, feeReserveHeld: bigint, limit: bigint, cut: bigint): FeeSplit {
  const protocol = bpsOf(fees, PROTOCOL.protocolFeeBps);
  const room = limit > feeReserveHeld ? limit - feeReserveHeld : 0n;
  const feeReserve = min(bpsOf(fees, PROTOCOL.feeReserveShareBps), room);
  const remainder = fees - protocol - feeReserve;
  const backers = mulDiv(remainder, cut, SCALE);
  return { protocol, feeReserve, backers, lps: remainder - backers };
}
