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

export function markup(fair: bigint): bigint {
  const floor = max(PROTOCOL.claimMarkupMin, mulDivUp(fair, PROTOCOL.claimMarkupBps, BPS));
  return min(floor, (SCALE - fair + 1n) / 2n);
}

export interface ClaimPrice {
  fairOdds: bigint;
  markup: bigint;
  exposureSpread: bigint;
  lagSpread: bigint;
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
  exposure: bigint;
  exposureCap: bigint;
}

export function binaryClaimPrice(input: BinaryPriceInput): ClaimPrice {
  const d = d2(input);
  const odds = fairOdds(input.direction, input.outcome, normalCdf(d));
  const exposure = exposureSpread(input.exposure, input.exposureCap);
  const lag = lagSpread(d, input.maxPriceAgeSeconds, input.secondsToExpiry);
  return input.trade === "buy" ? buy(odds, exposure, lag) : sell(odds, exposure, lag);
}

export function eventBuySidePrice(outcome: Outcome, bid: bigint, ask: bigint): bigint {
  return outcome === "yes" ? ask : PRICE_SCALE - bid;
}

export function eventSellSidePrice(outcome: Outcome, bid: bigint, ask: bigint): bigint {
  return outcome === "yes" ? bid : PRICE_SCALE - ask;
}

export interface EventPriceInput {
  trade: TradeSide;
  outcome: Outcome;
  bid: bigint;
  ask: bigint;
  exposure: bigint;
  exposureCap: bigint;
}

export function eventClaimPrice(input: EventPriceInput): ClaimPrice {
  const exposure = exposureSpread(input.exposure, input.exposureCap);
  return input.trade === "buy"
    ? buy(priceToScaled(eventBuySidePrice(input.outcome, input.bid, input.ask)), exposure, 0n)
    : sell(priceToScaled(eventSellSidePrice(input.outcome, input.bid, input.ask)), exposure, 0n);
}

export function claimCost(shares: bigint, price: bigint): bigint {
  return mulDivUp(shares, price, PRICE_SCALE);
}

export function claimProceeds(shares: bigint, price: bigint): bigint {
  return mulDiv(shares, price, PRICE_SCALE);
}

export function claimPayout(outcome: Outcome, shares: bigint, yesFraction: bigint): bigint {
  if (yesFraction < 0n || yesFraction > PRICE_SCALE) throw new RangeError("yesFraction must be between 0 and 1 USDC per share");
  return mulDiv(shares, outcome === "yes" ? yesFraction : PRICE_SCALE - yesFraction, PRICE_SCALE);
}

export function maxCost(cost: bigint, slippageBps: bigint): bigint {
  return cost + bpsOf(cost, slippageBps);
}

export function claimsOwed(yesShares: bigint, noShares: bigint, yesValue: bigint, noValue: bigint): bigint {
  return divUp(yesShares * yesValue + noShares * noValue, SCALE);
}

export function tradingCutoffRefusal(now: bigint, expiresAt: bigint): Refusal | null {
  return now >= expiresAt - TIMING.preExpiryCutoffSeconds ? "TradingCutoff" : null;
}

export function binaryExpiryRefusal(createdAt: bigint, expiresAt: bigint): Refusal | null {
  return expiresAt - createdAt < TIMING.minBinaryDurationSeconds ? "ExpiryTooSoon" : null;
}

export function settlementWindow(expiresAt: bigint, startTime: bigint, endTime: bigint, downSlotsRatio: bigint): Checked<bigint> {
  const afterExpiry = endTime - expiresAt;
  const valid =
    endTime - startTime === TIMING.twapWindowSeconds &&
    downSlotsRatio <= TIMING.maxDownSlotsRatio &&
    afterExpiry >= 0n &&
    afterExpiry % TIMING.twapWindowSeconds === 0n;
  return valid ? { ok: true, value: afterExpiry / TIMING.twapWindowSeconds } : { ok: false, reason: "StaleOracle" };
}

export function binaryYesFraction(direction: Direction, price: bigint, strike: bigint): bigint {
  const yes = direction === "above" ? price > strike : price < strike;
  return yes ? PRICE_SCALE : 0n;
}

export function eventTradingRefusal(now: bigint, closesAt: bigint): Refusal | null {
  return now >= closesAt ? "MarketClosed" : null;
}
