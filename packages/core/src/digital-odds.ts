import { PROTOCOL } from "./tiers.ts";
import type { Direction, Outcome } from "./types.ts";
import { BPS, SCALE, SECONDS_PER_YEAR, abs, ln, mulDiv, normalCdf, sqrt } from "./units.ts";

export interface DigitalInput {
  price: bigint;
  strike: bigint;
  volatility: bigint;
  secondsToExpiry: bigint;
}

export function d2(input: DigitalInput): bigint {
  const { price, strike, volatility, secondsToExpiry } = input;
  if (price <= 0n || strike <= 0n) throw new RangeError("price and strike must be positive");
  if (volatility <= 0n || secondsToExpiry <= 0n) throw new RangeError("volatility and time to expiry must be positive");
  const varianceTime = mulDiv(volatility * volatility, secondsToExpiry, SCALE * SECONDS_PER_YEAR);
  const deviation = sqrt(mulDiv(volatility * volatility, secondsToExpiry, SECONDS_PER_YEAR));
  if (deviation === 0n) throw new RangeError("σ√T is below the fixed-point resolution");
  const logRatio = ln(mulDiv(price, SCALE, strike));
  return ((logRatio - varianceTime / 2n) * SCALE) / deviation;
}

export function aboveOdds(input: DigitalInput): bigint {
  return normalCdf(d2(input));
}

export function fairOdds(direction: Direction, outcome: Outcome, above: bigint): bigint {
  const yes = direction === "above" ? above : SCALE - above;
  return outcome === "yes" ? yes : SCALE - yes;
}

export function volatilityUpdateAllowed(next: bigint, previous: bigint, dayAgo: bigint, lowest: bigint, highest: bigint): boolean {
  if (next < lowest || next > highest) return false;
  if (abs(next - previous) * BPS > PROTOCOL.volatilityUpdateBps * previous) return false;
  return abs(next - dayAgo) * BPS <= PROTOCOL.volatilityDailyBps * dayAgo;
}
