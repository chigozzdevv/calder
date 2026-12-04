import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  EMPTY_FEED_NETTING,
  SCALE,
  USDC,
  addToFeed,
  autoRenewDue,
  autoRenewPrice,
  capPrice,
  liquidationPrice,
  parsePythPrice,
  quantityOf,
  removeFromFeed,
  renew,
  reserveOf,
  type RenewalInput,
  type Side,
} from "../src/index.ts";

const price = (value: string) => parsePythPrice(value, -8);

function position(side: Side, size: bigint, collateral: bigint, entry: string, closing: string, overrides: Partial<RenewalInput> = {}): RenewalInput {
  const entryPrice = price(entry);
  return {
    side,
    size,
    quantity: quantityOf(size, entryPrice),
    collateral,
    entryPrice,
    reserve: reserveOf(size, 5_000n),
    closingPrice: price(closing),
    maxMoveBps: 5_000n,
    maxLeverage: 10n,
    borrowOwed: 0n,
    calderFeeBps: 6n,
    appFeeBps: 5n,
    feeMultiplier: SCALE,
    keeperReward: USDC / 4n,
    ...overrides,
  };
}

function renewed(input: RenewalInput) {
  const result = renew(input);
  assert.ok(result.ok, `expected a renewal, got ${result.ok ? "" : result.reason}`);
  return result.value;
}

describe("renewal keeps quantity and leverage", () => {
  const cases: [Side, string, string][] = [
    ["long", "100", "140"],
    ["long", "100", "123.45678901"],
    ["long", "37.5", "51.25"],
    ["short", "100", "60"],
    ["short", "200", "113.33333333"],
  ];
  for (const [side, entry, closing] of cases) {
    for (const [size, collateral] of [
      [2_500n * USDC, 500n * USDC],
      [2_500n * USDC, 625n * USDC],
      [1_000n * USDC, 101n * USDC],
    ] as const) {
      test(`${side} ${size / USDC} on ${collateral / USDC} from $${entry} to $${closing}`, () => {
        const input = position(side, size, collateral, entry, closing);
        const value = renewed(input);
        assert.equal(value.quantity, input.quantity);
        assert.equal(value.entryPrice, input.closingPrice);
        assert.equal(value.reserve, reserveOf(value.size, input.maxMoveBps));
        assert.equal(value.capPrice, capPrice(side, value.entryPrice, input.maxMoveBps));
        assert.ok(value.collateral * input.size >= value.size * input.collateral, "leverage never rises");
        assert.ok((value.collateral - 1n) * input.size < value.size * input.collateral, "leverage falls by at most one base unit of collateral");
        const costs = value.collateralTopUp + value.borrowFees + value.calderFee + value.appFee + value.keeperReward;
        assert.equal(value.payout, value.pnl - costs + value.collateralReleased);
        if (side === "long") assert.equal(value.collateralReleased, 0n);
        else assert.equal(value.collateralTopUp, 0n);
      });
    }
  }
});

describe("who can renew", () => {
  test("a profit that exactly covers its costs renews with nothing paid out", () => {
    const base = position("long", 2_500n * USDC, 500n * USDC, "100", "140", { keeperReward: 0n });
    const first = renewed(base);
    const exact = renewed({ ...base, keeperReward: first.payout });
    assert.equal(exact.payout, 0n);
    const short = renew({ ...base, keeperReward: first.payout + 1n });
    assert.deepEqual(short, { ok: false, reason: "NotProfitable" });
  });

  test("a long at 1x or less can't renew", () => {
    assert.deepEqual(renew(position("long", 1_000n * USDC, 1_000n * USDC, "100", "140")), { ok: false, reason: "NotProfitable" });
    assert.deepEqual(renew(position("long", 1_000n * USDC, 1_200n * USDC, "100", "140")), { ok: false, reason: "NotProfitable" });
  });

  test("borrow fees owed come out of the profit", () => {
    const withoutFees = renewed(position("long", 2_500n * USDC, 500n * USDC, "100", "140"));
    const withFees = renewed(position("long", 2_500n * USDC, 500n * USDC, "100", "140", { borrowOwed: 2_500_000n }));
    assert.equal(withoutFees.payout - withFees.payout, 2_500_000n);
  });

  test("a renewal uses a lowered max move for its new reserve and cap", () => {
    const value = renewed(position("long", 2_500n * USDC, 500n * USDC, "100", "140", { maxMoveBps: 3_000n }));
    assert.equal(value.reserve, 1_050n * USDC);
    assert.equal(value.capPrice, price("182"));
  });

  test("the liquidation price stays 17.5% below entry, as at bind", () => {
    const input = position("long", 2_500n * USDC, 500n * USDC, "100", "140");
    const value = renewed(input);
    const before = liquidationPrice("long", input.entryPrice, input.quantity, input.collateral, 0n, input.size, 250n);
    const after = liquidationPrice("long", value.entryPrice, value.quantity, value.collateral, 0n, value.size, 250n);
    assert.equal(before, price("82.5"));
    assert.equal(after, price("115.5"));
    assert.equal((input.entryPrice - before) * value.entryPrice, (value.entryPrice - after) * input.entryPrice);
  });
});

describe("auto-renewal trigger", () => {
  test("a long renews at 80% of the way to its cap, not a cent before", () => {
    assert.equal(autoRenewPrice("long", price("100"), price("150")), price("140"));
    assert.ok(autoRenewDue("long", price("100"), price("150"), price("140")));
    assert.ok(!autoRenewDue("long", price("100"), price("150"), price("139.99")));
  });

  test("a short renews at 80% of the way down to its cap", () => {
    assert.ok(autoRenewDue("short", price("100"), price("50"), price("60")));
    assert.ok(!autoRenewDue("short", price("100"), price("50"), price("60.01")));
  });

  test("an uneven distance rounds the trigger away from entry", () => {
    assert.equal(autoRenewPrice("long", 1_000n, 1_001n), 1_001n);
    assert.equal(autoRenewPrice("short", 1_000n, 999n), 999n);
  });
});

describe("renewal on the feed's netting state", () => {
  test("replacing the old terms with the new keeps the quantity and moves the reserve", () => {
    const input = position("long", 2_500n * USDC, 500n * USDC, "100", "140");
    const value = renewed(input);
    const bound = addToFeed(EMPTY_FEED_NETTING, "long", input.quantity, input.reserve, input.entryPrice);
    const after = addToFeed(removeFromFeed(bound, "long", input.quantity, input.reserve), "long", value.quantity, value.reserve, value.entryPrice);
    assert.equal(after.longQuantity, input.quantity);
    assert.equal(after.longReserves, value.reserve);
    assert.equal(after.lowestLongEntry, value.entryPrice);
  });
});
