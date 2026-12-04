/**
 * Integer conventions shared by packages/core and the program's math/ modules.
 *
 * - USDC amounts are base units (USDC = 1,000,000 base units = 1 USDC). Claim shares use the
 *   same 6 decimals, so a claim's payout in base units equals its shares.
 * - Claim prices and relayed bid and ask are USDC per share at PRICE_SCALE.
 * - Asset prices are Pyth mantissas; every price in one computation shares its feed's exponent.
 * - Fee rates, spreads, caps and max moves are whole basis points (BPS).
 * - Ratios, rates, odds, volatility, the borrow index and quantities are fixed point at SCALE (1e18).
 * - Times are Unix seconds; a year is 365 days.
 *
 * Every division rounds explicitly: what a trader pays rounds up, what a trader receives
 * rounds down, reserves, locks and capacity used round up, caps round down.
 * Bigint division truncates toward zero, exactly like Rust's integer division.
 * Products inside mulDiv are exact (the Rust port computes them in 256 bits) and results fit 128 bits.
 */

export const USDC_DECIMALS = 6;
export const USDC = 1_000_000n;
export const PRICE_SCALE = 1_000_000n;
export const BPS = 10_000n;
export const SCALE = 1_000_000_000_000_000_000n;
export const HALF_SCALE = SCALE / 2n;
export const PRICE_TO_SCALE = SCALE / PRICE_SCALE;

export const SECONDS_PER_MINUTE = 60n;
export const SECONDS_PER_HOUR = 3_600n;
export const SECONDS_PER_DAY = 86_400n;
export const SECONDS_PER_YEAR = 31_536_000n;

/** floor(ln 2 × 1e18) */
export const LN2 = 693_147_180_559_945_309n;
/** floor(1 ÷ √(2π) × 1e18) */
export const INV_SQRT_2PI = 398_942_280_401_432_677n;
/** ceil(√(2 ÷ π) × 1e18) */
export const SQRT_2_OVER_PI = 797_884_560_802_865_356n;

/** expNeg returns 0 from here on: e^−42 × 1e18 < 1. */
const EXP_NEG_ZERO_FROM = 42n * SCALE;
/** normalTail uses the Taylor series up to here and the Mills ratio continued fraction above. */
const TAIL_SERIES_LIMIT = 3n * SCALE;
/** normalTail returns 0 from here on: P(Z > 9) × 1e18 < 1. */
const TAIL_ZERO_FROM = 9n * SCALE;
const MILLS_DEPTH = 60n;

function requireNonNegative(value: bigint, name: string): void {
  if (value < 0n) throw new RangeError(`${name} must not be negative`);
}

function requirePositive(value: bigint, name: string): void {
  if (value <= 0n) throw new RangeError(`${name} must be positive`);
}

export function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export function max(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

export function abs(a: bigint): bigint {
  return a < 0n ? -a : a;
}

export function clamp(value: bigint, low: bigint, high: bigint): bigint {
  return value < low ? low : value > high ? high : value;
}

export function positivePart(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

/** ceil(a ÷ d) for a ≥ 0, d > 0. */
export function divUp(a: bigint, d: bigint): bigint {
  requireNonNegative(a, "dividend");
  requirePositive(d, "divisor");
  return (a + d - 1n) / d;
}

/** floor(a ÷ d) for any a and d > 0. */
export function divFloor(a: bigint, d: bigint): bigint {
  requirePositive(d, "divisor");
  const q = a / d;
  return a < 0n && q * d !== a ? q - 1n : q;
}

/** ceil(a ÷ d) for any a and d > 0. */
export function divCeil(a: bigint, d: bigint): bigint {
  return -divFloor(-a, d);
}

/** floor(a × b ÷ d) for a, b ≥ 0 and d > 0. */
export function mulDiv(a: bigint, b: bigint, d: bigint): bigint {
  requireNonNegative(a, "a");
  requireNonNegative(b, "b");
  requirePositive(d, "divisor");
  return (a * b) / d;
}

/** ceil(a × b ÷ d) for a, b ≥ 0 and d > 0. */
export function mulDivUp(a: bigint, b: bigint, d: bigint): bigint {
  requireNonNegative(a, "a");
  requireNonNegative(b, "b");
  requirePositive(d, "divisor");
  return (a * b + d - 1n) / d;
}

/** floor(a × b ÷ d) for any a, b ≥ 0 and d > 0, rounding toward −∞. */
export function mulDivFloor(a: bigint, b: bigint, d: bigint): bigint {
  return a < 0n ? -mulDivUp(-a, b, d) : mulDiv(a, b, d);
}

/** floor(√n) */
export function sqrt(n: bigint): bigint {
  requireNonNegative(n, "radicand");
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

/** ceil(√n) */
export function sqrtUp(n: bigint): bigint {
  const root = sqrt(n);
  return root * root === n ? root : root + 1n;
}

/** floor(√x) of a SCALE value, as a SCALE value. */
export function sqrtScaled(x: bigint): bigint {
  return sqrt(x * SCALE);
}

/** ceil(√x) of a SCALE value, as a SCALE value. */
export function sqrtScaledUp(x: bigint): bigint {
  return sqrtUp(x * SCALE);
}

/**
 * e^−x for x ≥ 0 at SCALE. x = k ln 2 + r with |r| ≤ ln 2 ÷ 2, e^−r from its Taylor series
 * (terms truncated toward zero, summed until a term is zero), then shifted right by k.
 * Absolute error below 1e−16.
 */
export function expNeg(x: bigint): bigint {
  requireNonNegative(x, "exponent");
  if (x >= EXP_NEG_ZERO_FROM) return 0n;
  const k = (x + LN2 / 2n) / LN2;
  const r = x - k * LN2;
  let term = SCALE;
  let sum = SCALE;
  for (let n = 1n; term !== 0n; n += 1n) {
    term = (term * -r) / (n * SCALE);
    sum += term;
  }
  return sum >> k;
}

/**
 * ln(x) for x > 0 at SCALE, signed. x = 2^k × y with y in [1, 2), then
 * ln y = 2 atanh(z), z = (y − 1) ÷ (y + 1), from its series summed until a term is zero.
 * Absolute error below 1e−16 for x within 2^±64.
 */
export function ln(x: bigint): bigint {
  requirePositive(x, "logarithm argument");
  let k = 0n;
  let y = x;
  while (y >= 2n * SCALE) {
    y >>= 1n;
    k += 1n;
  }
  while (y < SCALE) {
    y <<= 1n;
    k -= 1n;
  }
  const z = ((y - SCALE) * SCALE) / (y + SCALE);
  const z2 = (z * z) / SCALE;
  let term = z;
  let sum = z;
  for (let n = 3n; term !== 0n; n += 2n) {
    term = (term * z2) / SCALE;
    sum += term / n;
  }
  return k * LN2 + 2n * sum;
}

/** Standard normal density φ(x) at SCALE. Absolute error below 1e−16. */
export function normalDensity(x: bigint): bigint {
  const t = abs(x);
  return mulDiv(expNeg(mulDiv(t, t, 2n * SCALE)), INV_SQRT_2PI, SCALE);
}

/**
 * P(Z > t) for t ≥ 0 at SCALE. Up to t = 3: 1/2 − φ(t) × Σ t^(2n+1) ÷ (2n+1)!!.
 * Above: φ(t) × the Mills ratio from its continued fraction t + 1/(t + 2/(t + 3/(t + ...))),
 * evaluated from depth 60 back to 1. Absolute error below 1e−15.
 */
export function normalTail(t: bigint): bigint {
  requireNonNegative(t, "tail point");
  if (t >= TAIL_ZERO_FROM) return 0n;
  const density = normalDensity(t);
  if (t <= TAIL_SERIES_LIMIT) {
    const t2 = (t * t) / SCALE;
    let term = t;
    let sum = t;
    for (let n = 3n; term !== 0n; n += 2n) {
      term = (term * t2) / (n * SCALE);
      sum += term;
    }
    return positivePart(HALF_SCALE - mulDiv(density, sum, SCALE));
  }
  let fraction = t;
  for (let n = MILLS_DEPTH; n >= 1n; n -= 1n) {
    fraction = t + (n * SCALE * SCALE) / fraction;
  }
  return mulDiv(density, SCALE, fraction);
}

/** Standard normal distribution function N(x) at SCALE, with N(−x) = SCALE − N(x) exactly. */
export function normalCdf(x: bigint): bigint {
  const tail = normalTail(abs(x));
  return x >= 0n ? SCALE - tail : tail;
}

export function priceToScaled(price: bigint): bigint {
  return price * PRICE_TO_SCALE;
}

export function scaledToPriceUp(value: bigint): bigint {
  return divUp(value, PRICE_TO_SCALE);
}

export function scaledToPriceDown(value: bigint): bigint {
  requireNonNegative(value, "price");
  return value / PRICE_TO_SCALE;
}

/** amount × bps ÷ 10,000, rounded up. */
export function bpsOfUp(amount: bigint, bps: bigint): bigint {
  return mulDivUp(amount, bps, BPS);
}

/** amount × bps ÷ 10,000, rounded down. */
export function bpsOf(amount: bigint, bps: bigint): bigint {
  return mulDiv(amount, bps, BPS);
}

const DECIMAL = /^\d+(\.\d+)?$/;

/** Parses a non-negative decimal string (or number) into an integer with `decimals` decimals. */
export function parseUnits(value: string | number, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError("decimals must be a whole number");
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!DECIMAL.test(text)) throw new RangeError(`not a non-negative decimal: ${text}`);
  const [whole = "0", fraction = ""] = text.split(".");
  const significant = fraction.replace(/0+$/, "");
  if (significant.length > decimals) throw new RangeError(`${text} has more than ${decimals} decimals`);
  return BigInt(whole + significant.padEnd(decimals, "0"));
}

/** Formats an integer with `decimals` decimals as a decimal string, without trailing zeros. */
export function formatUnits(value: bigint, decimals: number, minDecimals = 0): string {
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError("decimals must be a whole number");
  const sign = value < 0n ? "-" : "";
  const digits = abs(value).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  let fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  if (fraction.length < minDecimals) fraction = fraction.padEnd(minDecimals, "0");
  return fraction.length > 0 ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

export function parseUsdc(value: string | number): bigint {
  return parseUnits(value, USDC_DECIMALS);
}

export function formatUsdc(value: bigint): string {
  return formatUnits(value, USDC_DECIMALS);
}

/** A claim price, bid or ask, in USDC per share. */
export function parseClaimPrice(value: string | number): bigint {
  return parseUnits(value, USDC_DECIMALS);
}

/** An asset price in its feed's precision: a Pyth exponent of −8 means 8 decimals. */
export function parsePythPrice(value: string | number, exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent > 0) throw new RangeError("Pyth exponent must be a whole number at most 0");
  return parseUnits(value, -exponent);
}

export function formatPythPrice(mantissa: bigint, exponent: number): string {
  if (!Number.isInteger(exponent) || exponent > 0) throw new RangeError("Pyth exponent must be a whole number at most 0");
  return formatUnits(mantissa, -exponent);
}

/** A percent string ("50" is 50%) as whole basis points. */
export function parsePercent(value: string | number): bigint {
  return parseUnits(value, 2);
}

export function formatPercent(bps: bigint): string {
  return formatUnits(bps, 2);
}

/** feeBps and slippageBps inputs: whole, non-negative basis points. */
export function parseBps(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${value} is not a whole number of basis points`);
  return BigInt(value);
}

/** A SCALE value as basis points with decimals, for outputs such as borrowRateBpsPerHour. */
export function formatScaledAsBps(value: bigint): string {
  return formatUnits(value * BPS, 18);
}

export function parseScaled(value: string | number): bigint {
  return parseUnits(value, 18);
}

export function formatScaled(value: bigint): string {
  return formatUnits(value, 18);
}
