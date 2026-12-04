import { PROTOCOL } from "./tiers.ts";
import type { CalderErrorCode, Refusal, Side, TradeSide } from "./types.ts";
import { BPS, SCALE, SQRT_2_OVER_PI, abs, bpsOf, divUp, max, mulDivUp, normalDensity, sqrtUp } from "./units.ts";

/**
 * Section 7.1: price × maxSkewSpreadBps × |net size after the trade| ÷ feed net cap, in the feed's
 * precision, rounded up. A trade that reduces the vault's net exposure pays none.
 * Net sizes are signed: longs minus shorts across every app.
 */
export function skewSpread(price: bigint, maxSkewSpreadBps: bigint, netBefore: bigint, netAfter: bigint, feedNetCap: bigint): bigint {
  const after = abs(netAfter);
  if (after === 0n || after < abs(netBefore)) return 0n;
  if (feedNetCap <= 0n) throw new RangeError("feed net cap must be positive");
  return mulDivUp(price * maxSkewSpreadBps, after, feedNetCap * BPS);
}

/** A trade may not push the net size past the feed net cap; one that reduces it is always allowed. */
export function feedNetCapRefusal(netBefore: bigint, netAfter: bigint, feedNetCap: bigint): Refusal | null {
  const after = abs(netAfter);
  return after > feedNetCap && after >= abs(netBefore) ? "CapacityExceeded" : null;
}

/** Buying (opening a long, closing a short) pays the price plus confidence plus skew spread. */
export function buyPrice(price: bigint, conf: bigint, skew: bigint): bigint {
  return price + conf + skew;
}

/** Selling (opening a short, closing a long) receives the price minus confidence minus skew spread. */
export function sellPrice(price: bigint, conf: bigint, skew: bigint): bigint {
  return price - conf - skew;
}

export function openPrice(side: Side, price: bigint, conf: bigint, skew: bigint): bigint {
  return side === "long" ? buyPrice(price, conf, skew) : sellPrice(price, conf, skew);
}

/** The closing price: closing a long is a sale and closing a short a purchase. */
export function closePrice(side: Side, price: bigint, conf: bigint, skew: bigint): bigint {
  return side === "long" ? sellPrice(price, conf, skew) : buyPrice(price, conf, skew);
}

/**
 * Sections 18.1 and 19: the worst fill price an order accepts, the quoted price moved against the
 * trader by slippageBps and rounded toward the quote. A buy accepts at most it, a sale at least it.
 */
export function worstFillPrice(side: TradeSide, price: bigint, slippageBps: bigint): bigint {
  const slippage = bpsOf(price, slippageBps);
  return side === "buy" ? price + slippage : max(price - slippage, 0n);
}

/** A buy filled above its worst price, or a sale below it, is refused (section 18.6). */
export function slippageRefusal(side: TradeSide, fillPrice: bigint, worstPrice: bigint): CalderErrorCode | null {
  const past = side === "buy" ? fillPrice > worstPrice : fillPrice < worstPrice;
  return past ? "SlippageExceeded" : null;
}

/**
 * Sections 8.4 and 9.4: rises linearly from 0 to 1¢ per share as exposure (LP allocation on the
 * feed's binaries, or on the event market's tag) approaches its cap. At SCALE per share, rounded up.
 */
export function exposureSpread(exposure: bigint, cap: bigint): bigint {
  if (exposure <= 0n) return 0n;
  if (cap <= 0n || exposure >= cap) return PROTOCOL.claimExposureSpreadMax;
  return mulDivUp(PROTOCOL.claimExposureSpreadMax, exposure, cap);
}

/** Section 8.4: φ(d2) × √(2/π) × √(max price age ÷ time to expiry) per share, at SCALE, rounded up. */
export function lagSpread(d2: bigint, maxPriceAgeSeconds: bigint, secondsToExpiry: bigint): bigint {
  if (secondsToExpiry <= 0n) throw new RangeError("time to expiry must be positive");
  const timeRoot = sqrtUp(divUp(maxPriceAgeSeconds * SCALE * SCALE, secondsToExpiry));
  return mulDivUp(mulDivUp(normalDensity(d2), SQRT_2_OVER_PI, SCALE), timeRoot, SCALE);
}
