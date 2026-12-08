import { TIMING } from "./tiers.ts";
import type { BidAsk, Checked, RelayerUpdate } from "./types.ts";
import { PRICE_SCALE, USDC, abs, clamp, divUp, max, min, mulDiv } from "./units.ts";

export const RELAY = {
  setDepth: 500n * USDC,
  bandBase: 30_000n,
  stepPerMinute: 50_000n,
  timeTermCapSeconds: 120n,
  maxAgeSeconds: 30n,
  maxAheadSeconds: 1n,
  firstPriceTolerance: 10_000n,
  firstPriceWindowSeconds: 60n,
  bondTriggerTolerance: 20_000n,
  bondTriggerWindowSeconds: 300n,
} as const;

export interface RelayState {
  reference: BidAsk | null;
  readAt: bigint | null;
  bound: BidAsk | null;
  candidate: RelayerUpdate | null;
}

export const NEW_RELAY_STATE: RelayState = { reference: null, readAt: null, bound: null, candidate: null };

export function isValidUpdate(update: RelayerUpdate): boolean {
  return (
    update.bid >= 0n &&
    update.ask <= PRICE_SCALE &&
    update.bid <= update.ask &&
    update.bidDepth >= 0n &&
    update.askDepth >= 0n
  );
}

export function isThin(update: RelayerUpdate): boolean {
  return update.bidDepth < RELAY.setDepth || update.askDepth < RELAY.setDepth;
}

export function isFresh(readAt: bigint, now: bigint): boolean {
  return readAt >= now - RELAY.maxAgeSeconds && readAt <= now + RELAY.maxAheadSeconds;
}

export function timeTermSeconds(storedReadAt: bigint, readAt: bigint): bigint {
  return clamp(readAt - storedReadAt, 0n, RELAY.timeTermCapSeconds);
}

export function relayerBand(timeTerm: bigint): bigint {
  return RELAY.bandBase + referenceStep(timeTerm);
}

export function referenceStep(timeTerm: bigint): bigint {
  return mulDiv(RELAY.stepPerMinute, timeTerm, 60n);
}

export function withinBand(prices: BidAsk, center: BidAsk, band: bigint): boolean {
  return abs(prices.bid - center.bid) <= band && abs(prices.ask - center.ask) <= band;
}

function toward(from: bigint, to: bigint, step: bigint): bigint {
  return from + clamp(to - from, -step, step);
}

export function moveReference(reference: BidAsk, update: RelayerUpdate, step: bigint): BidAsk {
  return {
    bid: update.bidDepth >= RELAY.setDepth ? toward(reference.bid, update.bid, step) : reference.bid,
    ask: update.askDepth >= RELAY.setDepth ? toward(reference.ask, update.ask, step) : reference.ask,
  };
}

export function depthAdjusted(update: RelayerUpdate): BidAsk {
  const bidDepth = min(update.bidDepth, RELAY.setDepth);
  const askDepth = min(update.askDepth, RELAY.setDepth);
  return {
    bid: mulDiv(update.bid, bidDepth, RELAY.setDepth),
    ask: divUp(update.ask * askDepth + PRICE_SCALE * (RELAY.setDepth - askDepth), RELAY.setDepth),
  };
}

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
  stale: boolean;
}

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

export function markoutTimeValid(fillTime: bigint, horizon: bigint, updateTime: bigint): boolean {
  return updateTime >= fillTime + horizon && updateTime <= fillTime + horizon + TIMING.markoutToleranceSeconds;
}

export function markoutOpen(now: bigint, fillTime: bigint, horizon: bigint): boolean {
  return now <= fillTime + horizon + TIMING.markoutWindowSeconds;
}

export function markoutReplaces(fillTime: bigint, horizon: bigint, recordedTime: bigint, candidateTime: bigint): boolean {
  const target = fillTime + horizon;
  return abs(candidateTime - target) < abs(recordedTime - target);
}

export function markoutBidAsk(fill: BidAsk & { readAt: bigint }, update: RelayerUpdate): BidAsk {
  const band = relayerBand(timeTermSeconds(fill.readAt, update.readAt));
  const bid = update.bidDepth === 0n ? fill.bid : update.bid;
  const ask = update.askDepth === 0n ? fill.ask : update.ask;
  return {
    bid: clamp(bid, max(fill.bid - band, 0n), min(fill.bid + band, PRICE_SCALE)),
    ask: clamp(ask, max(fill.ask - band, 0n), min(fill.ask + band, PRICE_SCALE)),
  };
}

export interface VenueTrades {
  highest: bigint;
  lowest: bigint;
}

export function relayerBondTrigger(update: BidAsk, trades: VenueTrades | null): boolean {
  if (trades === null) return false;
  return update.bid > trades.highest + RELAY.bondTriggerTolerance || update.ask + RELAY.bondTriggerTolerance < trades.lowest;
}
