import { EVENT_LIMITS, PROTOCOL, TIERS } from "./tiers.ts";
import type { MarketType, Refusal, Tier, TradeSide } from "./types.ts";
import { BPS, PRICE_TO_SCALE, SCALE, bpsOf, clamp, divCeil, max, min, mulDiv, mulDivUp } from "./units.ts";

/** Capacity one cover or claim market uses (a reserve or a share of the lock) and its market's effective ratio. */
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

/** The tier ratio times the app's flow multiplier once its flow score is active (section 11.1). */
export function effectiveRatio(ratio: bigint, flowMultiplier: bigint = SCALE): bigint {
  return mulDiv(ratio, flowMultiplier, SCALE);
}

export function lpAllocation(backing: bigint, ratio: bigint): bigint {
  return mulDiv(backing, ratio, SCALE);
}

export function capacity(backing: bigint, ratio: bigint): bigint {
  return backing + lpAllocation(backing, ratio);
}

/** The backing a dollar of capacity takes: 1 ÷ (1 + ratio), rounded up. */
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

/** A cap of the vault in basis points, rounded down. */
export function capOf(vaultValue: bigint, capBps: bigint): bigint {
  return bpsOf(vaultValue, capBps);
}

/**
 * Splits a claim market's share of the lock (section 8.7): the backing part is share ÷ (1 + ratio),
 * at most the app's backing not used by its other covers, and the rest is LP allocation.
 * An app on starting capacity has no backing, so its shares are all LP allocation.
 */
export function splitClaimShare(share: bigint, ratio: bigint, availableBacking: bigint): { backingUsed: bigint; lpAllocation: bigint } {
  const backing = min(backingUsedFor(share, ratio), max(availableBacking, 0n));
  return { backingUsed: backing, lpAllocation: share - backing };
}

/** Section 11.1: the backing used by every cover after a bind or renewal must fit the app's backing. */
export function backingRefusal(backing: bigint, backingUsedAfter: bigint): Refusal | null {
  return backingUsedAfter > backing ? "CapacityExceeded" : null;
}

export interface LpCapCheck {
  vaultValue: bigint;
  /** LP allocation the bind or renewal adds. */
  lpAdded: bigint;
  market: { lpAllocation: bigint; capBps: bigint };
  app: { lpAllocation: bigint };
  /** Binaries: all binaries on the feed, across every app, capped at the tier's per-market cap. */
  feedBinaries?: { lpAllocation: bigint; capBps: bigint };
  /** Event markets: each of the market's correlation tags, across every app. */
  tags?: readonly bigint[];
}

/** Section 11.3: the per-market, per-feed binary, per-tag and per-app caps on LP allocation. */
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

/** Section 11.3: vault reserves, each feed's net worst case plus the shared reserve at no less than the lock, at most 50% of the vault. */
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

/** Section 11.2: Tier 1 perps and binaries only, 2,000 USDC per app, 0.5% of the vault across all such apps. */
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

/** Section 8.7: the market's largest payout minus its premiums fits its app's available backing plus its LP cap. */
export function perMarketRefusal(check: PerMarketCheck): Refusal | null {
  const largest = max(check.yesPayout, check.noPayout);
  return largest - check.premiums > max(check.availableBacking, 0n) + check.lpCap ? "TailRiskLimit" : null;
}

export function flowScoreActive(historyDays: bigint, fills: bigint): boolean {
  return historyDays >= PROTOCOL.flowScoreMinDays && fills >= PROTOCOL.flowScoreMinFills;
}

/** Section 11.6: price move in the trader's favor × quantity ÷ size, at SCALE, rounded up. */
export function perpMarkout(side: TradeSide, fillPrice: bigint, laterPrice: bigint, quantity: bigint, size: bigint): bigint {
  const move = side === "buy" ? laterPrice - fillPrice : fillPrice - laterPrice;
  return divCeil(move * quantity, size);
}

/** Section 11.6: fair value move per share in the trader's favor × shares ÷ cost, at SCALE, rounded up. */
export function claimMarkout(side: TradeSide, fillValue: bigint, laterValue: bigint, shares: bigint, cost: bigint): bigint {
  const move = side === "buy" ? laterValue - fillValue : fillValue - laterValue;
  return divCeil(move * shares, cost);
}

/** An event claim's fair value for markouts: the midpoint of a bid and ask, and 1 minus it for `no`, at SCALE. */
export function eventFairValue(outcome: "yes" | "no", bid: bigint, ask: bigint): bigint {
  const mid = ((bid + ask) * PRICE_TO_SCALE) / 2n;
  return outcome === "yes" ? mid : SCALE - mid;
}

/**
 * Where an app's flow falls on the flow score's line, from 0 to SCALE: the average of each
 * 60-second markout divided by its market's fee rate (section 11.6), rounded up.
 */
export function flowPosition(fills: readonly { markout: bigint; feeBps: bigint }[]): bigint {
  if (fills.length === 0) return 0n;
  const total = fills.reduce((sum, fill) => sum + divCeil(fill.markout * BPS, fill.feeBps), 0n);
  return clamp(divCeil(total, BigInt(fills.length)), 0n, SCALE);
}

/** The capacity multiplier on the tier ratio: 1.5× at position 0 down to 0.5× at position 1. */
export function flowCapacityMultiplier(position: bigint): bigint {
  return (3n * SCALE) / 2n - clamp(position, 0n, SCALE);
}

/** The multiplier on Calder's trading fee: 0.75× (−25%) at position 0 up to 1.5× (+50%) at position 1. */
export function flowFeeMultiplier(position: bigint): bigint {
  return (3n * SCALE) / 4n + mulDivUp(clamp(position, 0n, SCALE), 3n, 4n);
}
