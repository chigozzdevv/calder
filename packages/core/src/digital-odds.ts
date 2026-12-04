import { PROTOCOL } from "./tiers.ts";
import type { Direction, Outcome } from "./types.ts";
import { BPS, SCALE, SECONDS_PER_YEAR, abs, ln, mulDiv, normalCdf, sqrt } from "./units.ts";

export interface DigitalInput {
  /** Pyth price and strike in the feed's precision. */
  price: bigint;
  strike: bigint;
  /** Annualized volatility σ at SCALE. */
  volatility: bigint;
  secondsToExpiry: bigint;
}

/**
 * Section 8.2: d2 = (ln(S ÷ K) − σ²T ÷ 2) ÷ (σ√T), at SCALE, with T in years of 365 days.
 * Divisions truncate toward zero.
 */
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

/** P(above K at T) = N(d2) at SCALE. */
export function aboveOdds(input: DigitalInput): bigint {
  return normalCdf(d2(input));
}

/**
 * Fair odds of a binary outcome at SCALE: N(d2) for `yes` on "above", N(−d2) for `yes` on "below",
 * and 1 minus those for `no`. All four come from one N(d2), so they add up exactly.
 */
export function fairOdds(direction: Direction, outcome: Outcome, above: bigint): bigint {
  const yes = direction === "above" ? above : SCALE - above;
  return outcome === "yes" ? yes : SCALE - yes;
}

/** Section 8.3: within the feed's bounds, at most 20% from the previous σ and 50% from σ 24 hours earlier. */
export function volatilityUpdateAllowed(next: bigint, previous: bigint, dayAgo: bigint, lowest: bigint, highest: bigint): boolean {
  if (next < lowest || next > highest) return false;
  if (abs(next - previous) * BPS > PROTOCOL.volatilityUpdateBps * previous) return false;
  return abs(next - dayAgo) * BPS <= PROTOCOL.volatilityDailyBps * dayAgo;
}
