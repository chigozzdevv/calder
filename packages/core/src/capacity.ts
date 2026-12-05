import { EVENT_LIMITS, PROTOCOL, TIERS } from "./tiers.ts";
import type { MarketType, Refusal, Tier, TradeSide } from "./types.ts";
import { BPS, PRICE_TO_SCALE, SCALE, bpsOf, clamp, divCeil, max, min, mulDiv, mulDivUp } from "./units.ts";

export interface CapacityUse {
  capacity: bigint;
  ratio: bigint;
}

export function tierRatio(marketType: MarketType, tier: Tier | null): bigint {
  if (marketType === "event") return EVENT_LIMITS.ratio;
  if (tier === null) throw new RangeError("perps and binaries need a tier");
  return TIERS[tier].ratio;
}

export function perMarketCapBps(marketType: MarketType, tier: Tier | null): bigint {
  if (marketType === "event") return EVENT_LIMITS.perMarketCapBps;
  if (tier === null) throw new RangeError("perps and binaries need a tier");
  return TIERS[tier].perMarketCapBps;
}

export function effectiveRatio(ratio: bigint, flowMultiplier: bigint = SCALE): bigint {
  return mulDiv(ratio, flowMultiplier, SCALE);
}

export function lpAllocation(backing: bigint, ratio: bigint): bigint {
  return mulDiv(backing, ratio, SCALE);
}

export function capacity(backing: bigint, ratio: bigint): bigint {
  return backing + lpAllocation(backing, ratio);
}

export function backingUsedFor(capacityUsed: bigint, ratio: bigint): bigint {
  return mulDivUp(capacityUsed, SCALE, SCALE + ratio);
}

export function lpAllocationUsedFor(capacityUsed: bigint, ratio: bigint): bigint {
  return capacityUsed - backingUsedFor(capacityUsed, ratio);
}

export function backingUsed(uses: readonly CapacityUse[]): bigint {
  return uses.reduce((sum, use) => sum + backingUsedFor(use.capacity, use.ratio), 0n);
}

export function capacityUsed(uses: readonly CapacityUse[]): bigint {
  return uses.reduce((sum, use) => sum + use.capacity, 0n);
}

export function capOf(vaultValue: bigint, capBps: bigint): bigint {
  return bpsOf(vaultValue, capBps);
}

export function splitClaimShare(share: bigint, ratio: bigint, availableBacking: bigint): { backingUsed: bigint; lpAllocation: bigint } {
  const backing = min(backingUsedFor(share, ratio), max(availableBacking, 0n));
  return { backingUsed: backing, lpAllocation: share - backing };
}

export function backingRefusal(backing: bigint, backingUsedAfter: bigint): Refusal | null {
  return backingUsedAfter > backing ? "CapacityExceeded" : null;
}

export interface LpCapCheck {
  vaultValue: bigint;
  lpAdded: bigint;
  market: { lpAllocation: bigint; capBps: bigint };
  app: { lpAllocation: bigint };
  feedBinaries?: { lpAllocation: bigint; capBps: bigint };
  tags?: readonly bigint[];
}

export function lpCapRefusal(check: LpCapCheck): Refusal | null {
  const { vaultValue, lpAdded } = check;
  if (check.market.lpAllocation + lpAdded > capOf(vaultValue, check.market.capBps)) return "CapacityExceeded";
  if (check.app.lpAllocation + lpAdded > capOf(vaultValue, PROTOCOL.perAppCapBps)) return "CapacityExceeded";
  if (check.feedBinaries && check.feedBinaries.lpAllocation + lpAdded > capOf(vaultValue, check.feedBinaries.capBps)) {
    return "CapacityExceeded";
  }
  const tagCap = capOf(vaultValue, EVENT_LIMITS.tagCapBps);
  if (check.tags?.some((tagLpAllocation) => tagLpAllocation + lpAdded > tagCap)) return "CapacityExceeded";
  return null;
}

export function vaultReservesRefusal(vaultReservesAfter: bigint, vaultValue: bigint): Refusal | null {
  return vaultReservesAfter > capOf(vaultValue, PROTOCOL.vaultReservesCapBps) ? "CapacityExceeded" : null;
}

export interface StartingCapacityCheck {
  marketType: MarketType;
  tier: Tier | null;
  added: bigint;
  appUsed: bigint;
  allAppsUsed: bigint;
  vaultValue: bigint;
}

export function startingCapacityRefusal(check: StartingCapacityCheck): Refusal | null {
  if (check.marketType === "event" || check.tier === null || !TIERS[check.tier].startingCapacity) return "CapacityExceeded";
  if (check.appUsed + check.added > PROTOCOL.startingCapacityPerApp) return "CapacityExceeded";
  if (check.allAppsUsed + check.added > capOf(check.vaultValue, PROTOCOL.startingCapacityCeilingBps)) return "CapacityExceeded";
  return null;
}

export interface PerMarketCheck {
  yesPayout: bigint;
  noPayout: bigint;
  premiums: bigint;
  availableBacking: bigint;
  lpCap: bigint;
}

export function perMarketRefusal(check: PerMarketCheck): Refusal | null {
  const largest = max(check.yesPayout, check.noPayout);
  return largest - check.premiums > max(check.availableBacking, 0n) + check.lpCap ? "TailRiskLimit" : null;
}

export function flowScoreActive(historyDays: bigint, fills: bigint): boolean {
  return historyDays >= PROTOCOL.flowScoreMinDays && fills >= PROTOCOL.flowScoreMinFills;
}

export function perpMarkout(side: TradeSide, fillPrice: bigint, laterPrice: bigint, quantity: bigint, size: bigint): bigint {
  const move = side === "buy" ? laterPrice - fillPrice : fillPrice - laterPrice;
  return divCeil(move * quantity, size);
}

export function claimMarkout(side: TradeSide, fillValue: bigint, laterValue: bigint, shares: bigint, cost: bigint): bigint {
  const move = side === "buy" ? laterValue - fillValue : fillValue - laterValue;
  return divCeil(move * shares, cost);
}

export function eventFairValue(outcome: "yes" | "no", bid: bigint, ask: bigint): bigint {
  const mid = ((bid + ask) * PRICE_TO_SCALE) / 2n;
  return outcome === "yes" ? mid : SCALE - mid;
}

export function flowPosition(fills: readonly { markout: bigint; feeBps: bigint }[]): bigint {
  if (fills.length === 0) return 0n;
  const total = fills.reduce((sum, fill) => sum + divCeil(fill.markout * BPS, fill.feeBps), 0n);
  return clamp(divCeil(total, BigInt(fills.length)), 0n, SCALE);
}

export function flowCapacityMultiplier(position: bigint): bigint {
  return (3n * SCALE) / 2n - clamp(position, 0n, SCALE);
}

export function flowFeeMultiplier(position: bigint): bigint {
  return (3n * SCALE) / 4n + mulDivUp(clamp(position, 0n, SCALE), 3n, 4n);
}
