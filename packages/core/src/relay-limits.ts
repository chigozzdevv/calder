import { TIMING } from "./tiers.ts";
import type { BidAsk, Checked, RelayerUpdate } from "./types.ts";
import { PRICE_SCALE, USDC, abs, clamp, divUp, max, min, mulDiv } from "./units.ts";

/** Section 9.4 (proposed values). Prices are USDC per share at PRICE_SCALE, depths USDC base units, times Unix seconds. */
export const RELAY = {
  setDepth: 500n * USDC,
  bandBase: 30_000n,
  stepPerMinute: 50_000n,
  timeTermCapSeconds: 120n,
  maxAgeSeconds: 5n,
  maxAheadSeconds: 1n,
  firstPriceTolerance: 10_000n,
  firstPriceWindowSeconds: 60n,
  bondTriggerTolerance: 20_000n,
  bondTriggerWindowSeconds: 300n,
} as const;

/** One event market's relayer state. */
export interface RelayState {
  reference: BidAsk | null;
  /** readAt of the newest valid update seen on the market, other than markouts. */
  readAt: bigint | null;
  /** The newest update's bid and ask combined with the reference, for the tail-risk bound. */
  bound: BidAsk | null;
  /** Until the first price is set: the newest update at the set depth and its key. */
  candidate: RelayerUpdate | null;
}

export const NEW_RELAY_STATE: RelayState = { reference: null, readAt: null, bound: null, candidate: null };

/** The range checks every update must pass: each price between 0 and 1 USDC, the bid at or below the ask. */
export function isValidUpdate(update: RelayerUpdate): boolean {
  return (
    update.bid >= 0n &&
    update.ask <= PRICE_SCALE &&
    update.bid <= update.ask &&
    update.bidDepth >= 0n &&
    update.askDepth >= 0n
  );
}

/** Either side below the set depth makes an update thin. */
export function isThin(update: RelayerUpdate): boolean {
  return update.bidDepth < RELAY.setDepth || update.askDepth < RELAY.setDepth;
}

/** readAt at most 5 seconds before the clock and at most 1 second after it. */
export function isFresh(readAt: bigint, now: bigint): boolean {
  return readAt >= now - RELAY.maxAgeSeconds && readAt <= now + RELAY.maxAheadSeconds;
}

/** min(seconds from the stored readAt to the update's, 2 minutes). */
export function timeTermSeconds(storedReadAt: bigint, readAt: bigint): bigint {
  return clamp(readAt - storedReadAt, 0n, RELAY.timeTermCapSeconds);
}

/** 3¢ + 5¢ per minute × time term, rounded down: at most 13¢. */
export function relayerBand(timeTerm: bigint): bigint {
  return RELAY.bandBase + referenceStep(timeTerm);
}

/** 5¢ per minute × time term, rounded down: at most 10¢. */
export function referenceStep(timeTerm: bigint): bigint {
  return mulDiv(RELAY.stepPerMinute, timeTerm, 60n);
}

export function withinBand(prices: BidAsk, center: BidAsk, band: bigint): boolean {
  return abs(prices.bid - center.bid) <= band && abs(prices.ask - center.ask) <= band;
}

function toward(from: bigint, to: bigint, step: bigint): bigint {
  return from + clamp(to - from, -step, step);
}

/** Each side at the set depth moves toward the update's by at most the step; a thinner side stays. */
export function moveReference(reference: BidAsk, update: RelayerUpdate, step: bigint): BidAsk {
  return {
    bid: update.bidDepth >= RELAY.setDepth ? toward(reference.bid, update.bid, step) : reference.bid,
    ask: update.askDepth >= RELAY.setDepth ? toward(reference.ask, update.ask, step) : reference.ask,
  };
}

/** Section 12.7: missing depth counted at the worst price, 1 USDC on the ask and 0 on the bid, weighted by depth. */
export function depthAdjusted(update: RelayerUpdate): BidAsk {
  const bidDepth = min(update.bidDepth, RELAY.setDepth);
  const askDepth = min(update.askDepth, RELAY.setDepth);
  return {
    bid: mulDiv(update.bid, bidDepth, RELAY.setDepth),
    ask: divUp(update.ask * askDepth + PRICE_SCALE * (RELAY.setDepth - askDepth), RELAY.setDepth),
  };
}

/** Section 9.4: bound ask = max(reference ask, newest ask), bound bid = min(reference bid, newest bid), the newest depth-adjusted. */
export function boundBidAsk(reference: BidAsk, update: RelayerUpdate): BidAsk {
  const adjusted = depthAdjusted(update);
  return { bid: min(reference.bid, adjusted.bid), ask: max(reference.ask, adjusted.ask) };
}

function timeRefusal(state: RelayState, update: RelayerUpdate, now: bigint): "SourceStale" | null {
  if (!isValidUpdate(update) || !isFresh(update.readAt, now)) return "SourceStale";
  if (state.readAt !== null && update.readAt < state.readAt) return "SourceStale";
  return null;
}

function advance(state: RelayState & { reference: BidAsk; readAt: bigint }, update: RelayerUpdate): RelayState {
  const reference = moveReference(state.reference, update, referenceStep(timeTermSeconds(state.readAt, update.readAt)));
  return { reference, readAt: update.readAt, bound: boundBidAsk(reference, update), candidate: null };
}

function referenceSet(state: RelayState): state is RelayState & { reference: BidAsk; readAt: bigint } {
  return state.reference !== null && state.readAt !== null;
}

/**
 * A bind or sale (section 9.4): the update must be valid, at most 5 seconds old and at most 1 second
 * ahead, at least as new as the stored readAt, at the set depth, and within the relayer band of the
 * reference as it stood before it. On success it moves the reference; on refusal nothing changes.
 */
export function applyTradeUpdate(state: RelayState, update: RelayerUpdate, now: bigint): Checked<RelayState> {
  const stale = timeRefusal(state, update, now);
  if (stale) return { ok: false, reason: stale };
  if (!referenceSet(state)) return { ok: false, reason: "SourceStale" };
  if (isThin(update)) return { ok: false, reason: "DepthTooThin" };
  if (!withinBand(update, state.reference, relayerBand(timeTermSeconds(state.readAt, update.readAt)))) {
    return { ok: false, reason: "SourceStale" };
  }
  return { ok: true, value: advance(state, update) };
}

function agrees(candidate: RelayerUpdate, update: RelayerUpdate): boolean {
  return (
    candidate.key !== update.key &&
    abs(candidate.bid - update.bid) <= RELAY.firstPriceTolerance &&
    abs(candidate.ask - update.ask) <= RELAY.firstPriceTolerance &&
    update.readAt - candidate.readAt <= RELAY.firstPriceWindowSeconds
  );
}

function firstPrice(state: RelayState, update: RelayerUpdate): RelayState {
  if (isThin(update)) return { ...state, readAt: update.readAt, bound: depthAdjusted(update) };
  if (state.candidate !== null && agrees(state.candidate, update)) {
    const reference = { bid: update.bid, ask: update.ask };
    return { reference, readAt: update.readAt, bound: boundBidAsk(reference, update), candidate: null };
  }
  return { reference: null, readAt: update.readAt, bound: depthAdjusted(update), candidate: update };
}

export interface MarkResult {
  state: RelayState;
  /** Stale for the share price: no first price yet, or the newest update thin or outside the band (section 12.7). */
  stale: boolean;
}

/**
 * A mark (sections 9.4 and 12.7) applies its updates in readAt order. A valid, fresh update that is
 * thin or outside the band still moves the reference on each side at the set depth, sets the stored
 * readAt and the bound bid and ask, and makes the mark stale. Before the first price, two agreeing
 * updates at the set depth from different keys set the reference.
 */
export function applyMarkUpdates(state: RelayState, updates: readonly RelayerUpdate[], now: bigint): Checked<MarkResult> {
  if (updates.length === 0) return { ok: false, reason: "SourceStale" };
  const ordered = [...updates].sort((x, y) => (x.readAt < y.readAt ? -1 : x.readAt > y.readAt ? 1 : 0));
  let current = state;
  let stale = true;
  for (const update of ordered) {
    const refusal = timeRefusal(current, update, now);
    if (refusal) return { ok: false, reason: refusal };
    if (referenceSet(current)) {
      const band = relayerBand(timeTermSeconds(current.readAt, update.readAt));
      stale = isThin(update) || !withinBand(update, current.reference, band);
      current = advance(current, update);
    } else {
      current = firstPrice(current, update);
      stale = current.reference === null;
    }
  }
  return { ok: true, value: { state: current, stale } };
}

/** Section 11.6: a markout's price time is at or after the fill's price time plus the horizon, and at most 1 second later. */
export function markoutTimeValid(fillTime: bigint, horizon: bigint, updateTime: bigint): boolean {
  return updateTime >= fillTime + horizon && updateTime <= fillTime + horizon + TIMING.markoutToleranceSeconds;
}

/** Markouts can be posted or replaced until 10 minutes after the fill's price time plus the horizon. */
export function markoutOpen(now: bigint, fillTime: bigint, horizon: bigint): boolean {
  return now <= fillTime + horizon + TIMING.markoutWindowSeconds;
}

/** A markout replaces the recorded one only if its update is strictly closer to the fill's price time plus the horizon. */
export function markoutReplaces(fillTime: bigint, horizon: bigint, recordedTime: bigint, candidateTime: bigint): boolean {
  const target = fillTime + horizon;
  return abs(candidateTime - target) < abs(recordedTime - target);
}

/**
 * Section 11.6: an event markout takes each side at its signed price, a side with no orders at its
 * value at the fill, then holds each to the band around the fill's own update. It never moves the
 * reference or the stored readAt.
 */
export function markoutBidAsk(fill: BidAsk & { readAt: bigint }, update: RelayerUpdate): BidAsk {
  const band = relayerBand(timeTermSeconds(fill.readAt, update.readAt));
  const bid = update.bidDepth === 0n ? fill.bid : update.bid;
  const ask = update.askDepth === 0n ? fill.ask : update.ask;
  return {
    bid: clamp(bid, max(fill.bid - band, 0n), min(fill.bid + band, PRICE_SCALE)),
    ask: clamp(ask, max(fill.ask - band, 0n), min(fill.ask + band, PRICE_SCALE)),
  };
}

/** The highest and lowest prices the venue traded at within 5 minutes either side of an update's readAt. */
export interface VenueTrades {
  highest: bigint;
  lowest: bigint;
}

/**
 * Sections 9.7 and 16: a relayer's bond is cut only if its signed bid is more than 2¢ above the
 * highest price the venue traded at, or its signed ask more than 2¢ below the lowest, within 5
 * minutes either side of the update's readAt. With no venue trades in that window there is no cut.
 */
export function relayerBondTrigger(update: BidAsk, trades: VenueTrades | null): boolean {
  if (trades === null) return false;
  return update.bid > trades.highest + RELAY.bondTriggerTolerance || update.ask + RELAY.bondTriggerTolerance < trades.lowest;
}
