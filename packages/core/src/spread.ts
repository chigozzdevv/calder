import { PROTOCOL } from "./tiers.ts";
import type { CalderErrorCode, Refusal, Side, TradeSide } from "./types.ts";
import { BPS, SCALE, SQRT_2_OVER_PI, abs, bpsOf, divUp, max, mulDivUp, normalDensity, sqrtUp } from "./units.ts";

export function skewSpread(price: bigint, maxSkewSpreadBps: bigint, netBefore: bigint, netAfter: bigint, feedNetCap: bigint): bigint {
  const after = abs(netAfter);
  if (after === 0n || after < abs(netBefore)) return 0n;
  if (feedNetCap <= 0n) throw new RangeError("feed net cap must be positive");
  return mulDivUp(price * maxSkewSpreadBps, after, feedNetCap * BPS);
}

export function feedNetCapRefusal(netBefore: bigint, netAfter: bigint, feedNetCap: bigint): Refusal | null {
  const after = abs(netAfter);
  return after > feedNetCap && after >= abs(netBefore) ? "CapacityExceeded" : null;
}

export function buyPrice(price: bigint, conf: bigint, skew: bigint): bigint {
  return price + conf + skew;
}

export function sellPrice(price: bigint, conf: bigint, skew: bigint): bigint {
  return price - conf - skew;
}

export function openPrice(side: Side, price: bigint, conf: bigint, skew: bigint): bigint {
  return side === "long" ? buyPrice(price, conf, skew) : sellPrice(price, conf, skew);
}

export function closePrice(side: Side, price: bigint, conf: bigint, skew: bigint): bigint {
  return side === "long" ? sellPrice(price, conf, skew) : buyPrice(price, conf, skew);
}

export function worstFillPrice(side: TradeSide, price: bigint, slippageBps: bigint): bigint {
  const slippage = bpsOf(price, slippageBps);
  return side === "buy" ? price + slippage : max(price - slippage, 0n);
}

export function slippageRefusal(side: TradeSide, fillPrice: bigint, worstPrice: bigint): CalderErrorCode | null {
  const past = side === "buy" ? fillPrice > worstPrice : fillPrice < worstPrice;
  return past ? "SlippageExceeded" : null;
}

export function exposureSpread(exposure: bigint, cap: bigint): bigint {
  if (exposure <= 0n) return 0n;
  if (cap <= 0n || exposure >= cap) return PROTOCOL.claimExposureSpreadMax;
  return mulDivUp(PROTOCOL.claimExposureSpreadMax, exposure, cap);
}

export function lagSpread(d2: bigint, maxPriceAgeSeconds: bigint, secondsToExpiry: bigint): bigint {
  if (secondsToExpiry <= 0n) throw new RangeError("time to expiry must be positive");
  const timeRoot = sqrtUp(divUp(maxPriceAgeSeconds * SCALE * SCALE, secondsToExpiry));
  return mulDivUp(mulDivUp(normalDensity(d2), SQRT_2_OVER_PI, SCALE), timeRoot, SCALE);
}
