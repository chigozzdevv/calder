import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BOUND_MULTIPLIER,
  INV_SQRT_2PI,
  LN2,
  PRICE_SCALE,
  SCALE,
  SECONDS_PER_YEAR,
  SQRT_2_OVER_PI,
  abs,
  aboveOdds,
  binaryClaimPrice,
  claimCost,
  claimProceeds,
  eventClaimPrice,
  expNeg,
  fairOdds,
  lagSpread,
  ln,
  markup,
  normalCdf,
  normalDensity,
  parsePythPrice,
  parseScaled,
  priceToScaled,
  type Outcome,
} from "../src/index.ts";

/** A 60-digit reference, independent of units.ts: Machin's π, Taylor series for e^x, Marsaglia's series for N. */
const REF = 10n ** 60n;
const TO_REF = REF / SCALE;

function refSqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

function refArctanInverse(k: bigint): bigint {
  let sum = 0n;
  let term = REF / k;
  let sign = 1n;
  for (let n = 1n; term !== 0n; n += 2n, sign = -sign) {
    sum += (sign * term) / n;
    term /= k * k;
  }
  return sum;
}

const REF_PI = 16n * refArctanInverse(5n) - 4n * refArctanInverse(239n);
const REF_INV_SQRT_2PI = refSqrt((REF * REF * REF) / (2n * REF_PI));
const REF_LN2 = Array.from({ length: 220 }, (_, i) => BigInt(i + 1)).reduce((sum, k) => sum + REF / (k * (1n << k)), 0n);

function refExp(x: bigint): bigint {
  let term = REF;
  let sum = REF;
  for (let n = 1n; term !== 0n; n += 1n) {
    term = (term * x) / (n * REF);
    sum += term;
  }
  return sum;
}

const refExpNeg = (x: bigint) => (REF * REF) / refExp(x);
const refDensity = (t: bigint) => (refExpNeg((t * t) / (2n * REF)) * REF_INV_SQRT_2PI) / REF;

function refCdf(x: bigint): bigint {
  const t = abs(x);
  const t2 = (t * t) / REF;
  let term = t;
  let sum = t;
  for (let n = 3n; term !== 0n; n += 2n) {
    term = (term * t2) / (n * REF);
    sum += term;
  }
  const upper = REF / 2n + (refDensity(t) * sum) / REF;
  return x >= 0n ? upper : REF - upper;
}

function refLn(x: bigint): bigint {
  let k = 0n;
  let y = x;
  while (y >= 2n * REF) {
    y /= 2n;
    k += 1n;
  }
  while (y < REF) {
    y *= 2n;
    k -= 1n;
  }
  const z = ((y - REF) * REF) / (y + REF);
  const z2 = (z * z) / REF;
  let term = z;
  let sum = z;
  for (let n = 3n; term !== 0n; n += 2n) {
    term = (term * z2) / REF;
    sum += term / n;
  }
  return k * REF_LN2 + 2n * sum;
}

/** |value at 1e18 − reference at 1e60| in units of 1e−18. */
const error = (value: bigint, reference: bigint) => Number(abs(value * TO_REF - reference)) / Number(TO_REF);

describe("integer algorithms against the 60-digit reference", () => {
  const points = Array.from({ length: 461 }, (_, i) => BigInt(i - 230) * 4n * 10n ** 16n + 7_654_321n);

  test("the constants are the documented roundings of ln 2, 1/√(2π), √(2/π) and √99", () => {
    assert.equal(LN2, REF_LN2 / TO_REF);
    assert.equal(INV_SQRT_2PI, REF_INV_SQRT_2PI / TO_REF);
    assert.equal(SQRT_2_OVER_PI, refSqrt((2n * REF * REF * REF) / REF_PI) / TO_REF + 1n);
    assert.equal(BOUND_MULTIPLIER, refSqrt(99n * REF * REF) / TO_REF + 1n);
  });

  test("N(x) is within 1e-15 from -9.2 to 9.2", () => {
    for (const x of points) assert.ok(error(normalCdf(x), refCdf(x * TO_REF)) < 1_000, `N(${x})`);
  });

  test("φ(x) is within 1e-16", () => {
    for (const x of points) assert.ok(error(normalDensity(x), refDensity(abs(x) * TO_REF)) < 100, `φ(${x})`);
  });

  test("e^-x is within 1e-16 from 0 to 45", () => {
    for (let i = 0n; i <= 450n; i += 3n) {
      const x = i * 10n ** 17n + 13_579n;
      assert.ok(error(expNeg(x), refExpNeg(x * TO_REF)) < 100, `e^-${x}`);
    }
  });

  test("ln x is within 1e-16 from 1e-9 to 1e9", () => {
    for (let exponent = -9; exponent <= 9; exponent += 1) {
      for (const mantissa of [1n, 2n, 3n, 5n, 7n]) {
        const x = exponent >= 0 ? mantissa * SCALE * 10n ** BigInt(exponent) + 12_345n : (mantissa * SCALE) / 10n ** BigInt(-exponent) + 12_345n;
        assert.ok(error(ln(x), refLn(x * TO_REF)) < 100, `ln ${x}`);
      }
    }
  });

  test("N is antisymmetric exactly: N(x) + N(-x) = 1", () => {
    for (const x of points) assert.equal(normalCdf(x) + normalCdf(-x), SCALE);
  });

  test("N is non-decreasing on a fine grid", () => {
    let previous = 0n;
    for (let i = -6_000n; i <= 6_000n; i += 1n) {
      const value = normalCdf(i * 10n ** 15n);
      assert.ok(value >= previous, `N falls at ${i}e-3`);
      previous = value;
    }
  });

  test("binary fair odds N(d2) are within 1e-14 of the reference", () => {
    for (const strike of ["100", "135", "149.5", "150", "151", "170", "250"]) {
      for (const volatility of ["0.1", "0.5", "0.8", "2"]) {
        for (const seconds of [900n, 3_600n, 86_400n, 2_592_000n]) {
          const input = { price: parsePythPrice("150", -8), strike: parsePythPrice(strike, -8), volatility: parseScaled(volatility), secondsToExpiry: seconds };
          const sigma = input.volatility * TO_REF;
          const varianceTime = (sigma * sigma * seconds) / (REF * SECONDS_PER_YEAR);
          const deviation = refSqrt((sigma * sigma * seconds) / SECONDS_PER_YEAR);
          const d2 = ((refLn((input.price * REF) / input.strike) - varianceTime / 2n) * REF) / deviation;
          if (abs(d2) > 9n * REF) {
            assert.equal(aboveOdds(input), d2 > 0n ? SCALE : 0n);
            continue;
          }
          assert.ok(error(aboveOdds(input), refCdf(d2)) < 10_000, `N(d2) for K=${strike} σ=${volatility} T=${seconds}`);
        }
      }
    }
  });
});

describe("claim prices", () => {
  const odds = Array.from({ length: 199 }, (_, i) => BigInt(i + 1) * 5_000n);

  test("the markup is at least 1¢ or 2% of fair odds unless capped at half of 1 − fair odds", () => {
    for (const price of odds) {
      const fair = priceToScaled(price);
      const value = markup(fair);
      const cap = (SCALE - fair + 1n) / 2n;
      const floor = fair / 50n > SCALE / 100n ? fair / 50n : SCALE / 100n;
      assert.ok(value <= cap);
      assert.ok(value === cap || value >= floor);
    }
  });

  test("an event buy is never below the venue's buy-side price and at most 1 USDC", () => {
    for (const ask of odds) {
      for (const outcome of ["yes", "no"] as Outcome[]) {
        const bid = ask - 5_000n;
        const quote = eventClaimPrice({ trade: "buy", outcome, bid, ask, exposure: 0n, exposureCap: 1n });
        const venue = outcome === "yes" ? ask : PRICE_SCALE - bid;
        assert.ok(quote.price >= venue, `buy ${outcome} at ${ask}`);
        assert.ok(quote.price <= PRICE_SCALE);
      }
    }
  });

  test("an event sale is never above the venue's sell-side price", () => {
    for (const ask of odds) {
      const bid = ask - 5_000n;
      assert.ok(eventClaimPrice({ trade: "sell", outcome: "yes", bid, ask, exposure: 1n, exposureCap: 2n }).price <= bid);
      assert.ok(eventClaimPrice({ trade: "sell", outcome: "no", bid, ask, exposure: 1n, exposureCap: 2n }).price <= PRICE_SCALE - ask);
    }
  });

  test("a buy at the markup's 1¢ floor costs 1¢ more than its fair odds", () => {
    assert.equal(eventClaimPrice({ trade: "buy", outcome: "yes", bid: 40_000n, ask: 50_000n, exposure: 0n, exposureCap: 1n }).price, 60_000n);
  });

  test("binary buys are at least fair odds plus the lag spread and sales at most fair odds minus it", () => {
    const base = { price: parsePythPrice("150", -8), volatility: parseScaled("0.8"), maxPriceAgeSeconds: 5n, exposure: 0n, exposureCap: 1n };
    for (const strike of ["120", "140", "150", "160", "180"]) {
      for (const secondsToExpiry of [300n, 900n, 3_600n, 86_400n]) {
        for (const direction of ["above", "below"] as const) {
          for (const outcome of ["yes", "no"] as Outcome[]) {
            const input = { ...base, strike: parsePythPrice(strike, -8), secondsToExpiry, direction, outcome };
            const buy = binaryClaimPrice({ ...input, trade: "buy" });
            const sell = binaryClaimPrice({ ...input, trade: "sell" });
            assert.ok(priceToScaled(buy.price) >= buy.fairOdds + buy.lagSpread);
            assert.ok(priceToScaled(sell.price) <= sell.fairOdds);
            assert.ok(sell.price <= buy.price);
          }
        }
      }
    }
  });

  test("the four binary outcomes add up exactly", () => {
    const above = normalCdf(parseScaled("0.37"));
    assert.equal(fairOdds("above", "yes", above) + fairOdds("above", "no", above), SCALE);
    assert.equal(fairOdds("above", "yes", above), fairOdds("below", "no", above));
    assert.equal(fairOdds("below", "yes", above) + fairOdds("below", "no", above), SCALE);
  });

  test("at the strike the lag spread is (1/π) × √(age ÷ time to expiry) to within 1e-17", () => {
    for (const seconds of [300n, 900n, 3_600n, 86_400n]) {
      const exact = refSqrt(((5n * REF) / seconds) * REF);
      const expected = (exact * REF) / REF_PI;
      assert.ok(error(lagSpread(0n, 5n, seconds), expected) < 10, `lag at ${seconds}s`);
    }
  });

  test("cost rounds up and proceeds round down", () => {
    assert.equal(claimCost(1_000_001n, 60_000n), 60_001n);
    assert.equal(claimProceeds(1_000_001n, 60_000n), 60_000n);
  });
});
