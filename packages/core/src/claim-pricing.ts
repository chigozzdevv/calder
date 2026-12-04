import { d2, fairOdds, type DigitalInput } from "./digital-odds.ts";
import { exposureSpread, lagSpread } from "./spread.ts";
import { PROTOCOL, TIMING } from "./tiers.ts";
import type { Checked, Direction, Outcome, Refusal, TradeSide } from "./types.ts";
import {
  BPS,
  PRICE_SCALE,
  SCALE,
  bpsOf,
  divUp,
  max,
  min,
  mulDiv,
  mulDivUp,
  normalCdf,
  priceToScaled,
  scaledToPriceDown,
  scaledToPriceUp,
} from "./units.ts";

/** Section 8.4: min(max(1¢, 2% of fair odds), (1 − fair odds) ÷ 2), at SCALE per share, rounded up. */
export function markup(fair: bigint): bigint {
  const floor = max(PROTOCOL.claimMarkupMin, mulDivUp(fair, PROTOCOL.claimMarkupBps, BPS));
  return min(floor, (SCALE - fair + 1n) / 2n);
}

export interface ClaimPrice {
  /** Fair odds for a binary, or the buy-side price for an event buy, at SCALE. */
  fairOdds: bigint;
  markup: bigint;
  exposureSpread: bigint;
  lagSpread: bigint;
  /** USDC per share at PRICE_SCALE: rounded up on a buy and down on a sale, never below 0. */
  price: bigint;
}

function buy(fair: bigint, exposure: bigint, lag: bigint): ClaimPrice {
  const up = markup(fair);
  return { fairOdds: fair, markup: up, exposureSpread: exposure, lagSpread: lag, price: scaledToPriceUp(fair + up + exposure + lag) };
}

function sell(fair: bigint, exposure: bigint, lag: bigint): ClaimPrice {
  const value = fair - exposure - lag;
  return { fairOdds: fair, markup: 0n, exposureSpread: exposure, lagSpread: lag, price: value > 0n ? scaledToPriceDown(value) : 0n };
}

export interface BinaryPriceInput extends DigitalInput {
  trade: TradeSide;
  direction: Direction;
  outcome: Outcome;
  maxPriceAgeSeconds: bigint;
  /** LP allocation of all binaries on the feed, and the per-feed binary cap. */
  exposure: bigint;
  exposureCap: bigint;
}

/** Sections 8.4 and 8.10: fair odds + markup + exposure spread + lag spread on a buy; fair odds − exposure − lag on a sale. */
export function binaryClaimPrice(input: BinaryPriceInput): ClaimPrice {
  const d = d2(input);
  const odds = fairOdds(input.direction, input.outcome, normalCdf(d));
  const exposure = exposureSpread(input.exposure, input.exposureCap);
  const lag = lagSpread(d, input.maxPriceAgeSeconds, input.secondsToExpiry);
  return input.trade === "buy" ? buy(odds, exposure, lag) : sell(odds, exposure, lag);
}

/** The buy-side price of an event outcome at PRICE_SCALE: the ask for `yes`, 1 − bid for `no` (section 9.4). */
export function eventBuySidePrice(outcome: Outcome, bid: bigint, ask: bigint): bigint {
  return outcome === "yes" ? ask : PRICE_SCALE - bid;
}

/** The sell-side price of an event outcome at PRICE_SCALE: the bid for `yes`, 1 − ask for `no`. */
export function eventSellSidePrice(outcome: Outcome, bid: bigint, ask: bigint): bigint {
  return outcome === "yes" ? bid : PRICE_SCALE - ask;
}

export interface EventPriceInput {
  trade: TradeSide;
  outcome: Outcome;
  bid: bigint;
  ask: bigint;
  /** LP allocation on the market's correlation tag, and the tag cap. */
  exposure: bigint;
  exposureCap: bigint;
}

/** Section 9.4: buy-side price + markup + exposure spread on a buy; sell-side price − exposure spread on a sale. */
export function eventClaimPrice(input: EventPriceInput): ClaimPrice {
  const exposure = exposureSpread(input.exposure, input.exposureCap);
  return input.trade === "buy"
    ? buy(priceToScaled(eventBuySidePrice(input.outcome, input.bid, input.ask)), exposure, 0n)
    : sell(priceToScaled(eventSellSidePrice(input.outcome, input.bid, input.ask)), exposure, 0n);
}

/** Shares × price, rounded up: what a buyer pays before fees. */
export function claimCost(shares: bigint, price: bigint): bigint {
  return mulDivUp(shares, price, PRICE_SCALE);
}

/** Shares × price, rounded down: what a seller receives before fees. */
export function claimProceeds(shares: bigint, price: bigint): bigint {
  return mulDiv(shares, price, PRICE_SCALE);
}

/**
 * Sections 8.1, 9.7 and 9.9: what shares of an outcome pay at settlement before any pro-rata cut, rounded down.
 * Each `yes` share pays yesFraction at PRICE_SCALE (1 USDC on a `yes` result, 0 on `no`, the fraction of a split)
 * and each `no` share the rest.
 */
export function claimPayout(outcome: Outcome, shares: bigint, yesFraction: bigint): bigint {
  if (yesFraction < 0n || yesFraction > PRICE_SCALE) throw new RangeError("yesFraction must be between 0 and 1 USDC per share");
  return mulDiv(shares, outcome === "yes" ? yesFraction : PRICE_SCALE - yesFraction, PRICE_SCALE);
}

/** A quote's maxCost: cost plus slippageBps of it, rounded down. */
export function maxCost(cost: bigint, slippageBps: bigint): bigint {
  return cost + bpsOf(cost, slippageBps);
}

/**
 * Section 12.7: what a claim market's shares are worth at `yesValue` and `noValue` per share, at SCALE,
 * rounded up: a binary's fair odds, or an event market's buy-side prices.
 */
export function claimsOwed(yesShares: bigint, noShares: bigint, yesValue: bigint, noValue: bigint): bigint {
  return divUp(yesShares * yesValue + noShares * noValue, SCALE);
}

/** Section 8.9: binds and sells on a binary stop 5 minutes before expiry. */
export function tradingCutoffRefusal(now: bigint, expiresAt: bigint): Refusal | null {
  return now >= expiresAt - TIMING.preExpiryCutoffSeconds ? "TradingCutoff" : null;
}

/** Section 8.9: a binary's expiry is at least 15 minutes after the market is created. */
export function binaryExpiryRefusal(createdAt: bigint, expiresAt: bigint): Refusal | null {
  return expiresAt - createdAt < TIMING.minBinaryDurationSeconds ? "ExpiryTooSoon" : null;
}

/**
 * Section 8.9: the window a TWAP update can settle a binary on. It must be 60 seconds long, end at
 * the expiry or a whole number k of 60-second steps after it, and have a down_slots_ratio of at most
 * 100,000 of 1,000,000. Returns k: 0 for the window ending at expiry, k ≥ 1 for a fallback window.
 */
export function settlementWindow(expiresAt: bigint, startTime: bigint, endTime: bigint, downSlotsRatio: bigint): Checked<bigint> {
  const afterExpiry = endTime - expiresAt;
  const valid =
    endTime - startTime === TIMING.twapWindowSeconds &&
    downSlotsRatio <= TIMING.maxDownSlotsRatio &&
    afterExpiry >= 0n &&
    afterExpiry % TIMING.twapWindowSeconds === 0n;
  return valid ? { ok: true, value: afterExpiry / TIMING.twapWindowSeconds } : { ok: false, reason: "StaleOracle" };
}

/**
 * Sections 8.9 and 24.3: what each `yes` share of a binary pays on its settlement price, at
 * PRICE_SCALE: all of 1 USDC above the strike for "above" and below it for "below", nothing
 * otherwise. A price exactly at the strike pays `no`.
 */
export function binaryYesFraction(direction: Direction, price: bigint, strike: bigint): bigint {
  const yes = direction === "above" ? price > strike : price < strike;
  return yes ? PRICE_SCALE : 0n;
}

/** Section 9.5: buys and sells on an event market stop at its trading close. */
export function eventTradingRefusal(now: bigint, closesAt: bigint): Refusal | null {
  return now >= closesAt ? "MarketClosed" : null;
}
