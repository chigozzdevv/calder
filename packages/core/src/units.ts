// Match the program’s fixed-point arithmetic and rounding.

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

export const LN2 = 693_147_180_559_945_309n;
export const INV_SQRT_2PI = 398_942_280_401_432_677n;
export const SQRT_2_OVER_PI = 797_884_560_802_865_356n;

const EXP_NEG_ZERO_FROM = 42n * SCALE;
const TAIL_SERIES_LIMIT = 3n * SCALE;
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

export function divUp(a: bigint, d: bigint): bigint {
  requireNonNegative(a, "dividend");
  requirePositive(d, "divisor");
  return (a + d - 1n) / d;
}

export function divFloor(a: bigint, d: bigint): bigint {
  requirePositive(d, "divisor");
  const q = a / d;
  return a < 0n && q * d !== a ? q - 1n : q;
}

export function divCeil(a: bigint, d: bigint): bigint {
  return -divFloor(-a, d);
}

export function mulDiv(a: bigint, b: bigint, d: bigint): bigint {
  requireNonNegative(a, "a");
  requireNonNegative(b, "b");
  requirePositive(d, "divisor");
  return (a * b) / d;
}

export function mulDivUp(a: bigint, b: bigint, d: bigint): bigint {
  requireNonNegative(a, "a");
  requireNonNegative(b, "b");
  requirePositive(d, "divisor");
  return (a * b + d - 1n) / d;
}

export function mulDivFloor(a: bigint, b: bigint, d: bigint): bigint {
  return a < 0n ? -mulDivUp(-a, b, d) : mulDiv(a, b, d);
}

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

export function sqrtUp(n: bigint): bigint {
  const root = sqrt(n);
  return root * root === n ? root : root + 1n;
}

export function sqrtScaled(x: bigint): bigint {
  return sqrt(x * SCALE);
}

export function sqrtScaledUp(x: bigint): bigint {
  return sqrtUp(x * SCALE);
}

// Reduce x by multiples of ln 2 before evaluating the exponential series.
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

// Reduce x to [1, 2) before applying the inverse hyperbolic tangent series.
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

export function normalDensity(x: bigint): bigint {
  const t = abs(x);
  return mulDiv(expNeg(mulDiv(t, t, 2n * SCALE)), INV_SQRT_2PI, SCALE);
}

// Use the Taylor series through t = 3 and the Mills ratio continued fraction above it.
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

// Enforce N(−x) = 1 − N(x) exactly.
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

export function bpsOfUp(amount: bigint, bps: bigint): bigint {
  return mulDivUp(amount, bps, BPS);
}

export function bpsOf(amount: bigint, bps: bigint): bigint {
  return mulDiv(amount, bps, BPS);
}

const DECIMAL = /^\d+(\.\d+)?$/;

export function parseUnits(value: string | number, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError("decimals must be a whole number");
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!DECIMAL.test(text)) throw new RangeError(`not a non-negative decimal: ${text}`);
  const [whole = "0", fraction = ""] = text.split(".");
  const significant = fraction.replace(/0+$/, "");
  if (significant.length > decimals) throw new RangeError(`${text} has more than ${decimals} decimals`);
  return BigInt(whole + significant.padEnd(decimals, "0"));
}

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

// Claim prices use USDC per share.
export function parseClaimPrice(value: string | number): bigint {
  return parseUnits(value, USDC_DECIMALS);
}

// Asset prices use the Pyth feed’s exponent.
export function parsePythPrice(value: string | number, exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent > 0) throw new RangeError("Pyth exponent must be a whole number at most 0");
  return parseUnits(value, -exponent);
}

export function formatPythPrice(mantissa: bigint, exponent: number): string {
  if (!Number.isInteger(exponent) || exponent > 0) throw new RangeError("Pyth exponent must be a whole number at most 0");
  return formatUnits(mantissa, -exponent);
}

export function parsePercent(value: string | number): bigint {
  return parseUnits(value, 2);
}

export function formatPercent(bps: bigint): string {
  return formatUnits(bps, 2);
}

export function parseBps(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${value} is not a whole number of basis points`);
  return BigInt(value);
}

export function formatScaledAsBps(value: bigint): string {
  return formatUnits(value * BPS, 18);
}

export function parseScaled(value: string | number): bigint {
  return parseUnits(value, 18);
}

export function formatScaled(value: bigint): string {
  return formatUnits(value, 18);
}
