import { backingUsed, capacityUsed, type CapacityUse } from "./capacity.ts";
import { EVENT_LIMITS, PROTOCOL, TIERS } from "./tiers.ts";
import type { MarketType, Tier } from "./types.ts";
import { BPS, SCALE, bpsOf, min, mulDiv, mulDivUp } from "./units.ts";

export function tradingFee(base: bigint, feeBps: bigint, multiplier: bigint = SCALE): bigint {
  return mulDivUp(base * feeBps, multiplier, BPS * SCALE);
}

export function calderFeeBps(marketType: MarketType, tier: Tier | null): bigint {
  if (marketType === "event") return EVENT_LIMITS.tradingFeeBps;
  if (tier === null) throw new RangeError("perps and binaries need a tier");
  return TIERS[tier].tradingFeeBps;
}

export function backersCut(ratio: bigint, startingCapacity = false): bigint {
  if (startingCapacity) return 0n;
  return min(PROTOCOL.maxBackersCut, mulDiv(PROTOCOL.firstLossBonus, SCALE, SCALE + ratio));
}

export function weightedRatio(uses: readonly CapacityUse[], fallbackRatio: bigint): bigint {
  const used = capacityUsed(uses);
  if (used === 0n) return fallbackRatio;
  const weighted = uses.reduce((sum, use) => sum + use.capacity * use.ratio, 0n);
  return weighted / used;
}

export function feeReserveLimit(backing: bigint, uses: readonly CapacityUse[], fallbackRatio: bigint): bigint {
  return mulDiv(backing * PROTOCOL.feeReserveLimitBps, weightedRatio(uses, fallbackRatio), BPS * SCALE);
}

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

export function splitFees(fees: bigint, feeReserveHeld: bigint, limit: bigint, cut: bigint): FeeSplit {
  const protocol = bpsOf(fees, PROTOCOL.protocolFeeBps);
  const room = limit > feeReserveHeld ? limit - feeReserveHeld : 0n;
  const feeReserve = min(bpsOf(fees, PROTOCOL.feeReserveShareBps), room);
  const remainder = fees - protocol - feeReserve;
  const backers = mulDiv(remainder, cut, SCALE);
  return { protocol, feeReserve, backers, lps: remainder - backers };
}
