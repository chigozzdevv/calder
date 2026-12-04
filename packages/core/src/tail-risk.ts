import type { AssetClass, Direction } from "./types.ts";
import { PRICE_SCALE, SCALE, abs, clamp, divUp, min, mulDiv, mulDivUp, positivePart, sqrtUp } from "./units.ts";

/** ceil(√((1 − α) ÷ α) × 1e18) for α = 1%: √99. */
export const BOUND_MULTIPLIER = 9_949_874_371_066_199_548n;

/** Section 8.6: price binaries join their asset class; event markets join their tag group, or an asset class when about a listed asset's price. */
export type RiskGroup = { kind: "assetClass"; assetClass: AssetClass } | { kind: "tag"; id: string };

/** One event market's claims, with its bound bid and ask (section 9.4) at PRICE_SCALE. */
export interface EventClaims {
  id: string;
  group: RiskGroup;
  yesShares: bigint;
  noShares: bigint;
  bid: bigint;
  ask: bigint;
}

/** One binary market's claims, with P(price above strike at expiry) at SCALE. */
export interface BinaryClaims {
  id: string;
  assetClass: AssetClass;
  feed: string;
  expiresAt: bigint;
  strike: bigint;
  direction: Direction;
  yesShares: bigint;
  noShares: bigint;
  aboveOdds: bigint;
}

export interface ClaimBook {
  events: readonly EventClaims[];
  binaries: readonly BinaryClaims[];
  premiumsHeld: bigint;
}

export interface MarketRisk {
  id: string;
  mean: bigint;
  contribution: bigint;
  share: bigint;
}

export interface BookRisk {
  mean: bigint;
  variance: bigint;
  deviation: bigint;
  bound: bigint;
  totalPayout: bigint;
  premiumsHeld: bigint;
  lock: bigint;
  fullyLocked: boolean;
  markets: MarketRisk[];
}

/** Payouts that combine exactly: one event market, or every binary on one feed with one expiry. */
interface RiskUnit {
  group: string;
  assetClass: boolean;
  variance: bigint;
  deviation: bigint;
  members: { id: string; mean: bigint; covariance: bigint }[];
}

function groupKey(group: RiskGroup): string {
  return group.kind === "assetClass" ? `class:${group.assetClass}` : `tag:${group.id}`;
}

function truncatingMulDiv(a: bigint, b: bigint, d: bigint): bigint {
  return a < 0n ? -mulDiv(-a, b, d) : mulDiv(a, b, d);
}

/**
 * Section 8.7, `yes` and `no` in one event market: μ = q_yes × ask + q_no × (1 − bid) and
 * var = (q_yes − q_no)² × p × (1 − p), with p the value between bid and ask closest to 50%.
 */
function eventUnit(market: EventClaims): RiskUnit {
  const half = PRICE_SCALE / 2n;
  const p = clamp(half, market.bid, market.ask);
  const mean = divUp(market.yesShares * market.ask + market.noShares * (PRICE_SCALE - market.bid), PRICE_SCALE);
  const net = abs(market.yesShares - market.noShares);
  const variance = mulDivUp(net * net, p * (PRICE_SCALE - p), PRICE_SCALE * PRICE_SCALE);
  return {
    group: groupKey(market.group),
    assetClass: market.group.kind === "assetClass",
    variance,
    deviation: sqrtUp(variance),
    members: [{ id: market.id, mean, covariance: variance }],
  };
}

/**
 * Sections 8.6 and 8.7: binaries on one feed with one expiry combine exactly. Their payout is a step
 * function of the settlement price, constant between strikes, so its mean, variance and each market's
 * covariance with it come from the probability of each interval. Odds must come from one price, so
 * P(above) cannot rise with the strike; a later strike's odds are held to the earlier one's.
 */
function binaryUnit(markets: readonly BinaryClaims[]): RiskUnit {
  const strikes = [...new Set(markets.map((market) => market.strike))].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const above: bigint[] = [];
  for (const strike of strikes) {
    const odds = markets.filter((market) => market.strike === strike).map((market) => market.aboveOdds);
    const first = odds[0] ?? 0n;
    if (odds.some((value) => value !== first)) throw new RangeError("binaries on one strike must share their odds");
    above.push(min(clamp(first, 0n, SCALE), above.at(-1) ?? SCALE));
  }
  const intervals = strikes.length + 1;
  const probability = Array.from({ length: intervals }, (_, i) => (i === 0 ? SCALE : above[i - 1]!) - (i === strikes.length ? 0n : above[i]!));
  const payouts = markets.map((market) => {
    const index = strikes.indexOf(market.strike);
    return Array.from({ length: intervals }, (_, i) => {
      const yes = market.direction === "above" ? i > index : i <= index;
      return yes ? market.yesShares : market.noShares;
    });
  });
  const meanOf = (values: readonly bigint[]) => divUp(values.reduce((sum, value, i) => sum + value * probability[i]!, 0n), SCALE);
  const total = Array.from({ length: intervals }, (_, i) => payouts.reduce((sum, values) => sum + values[i]!, 0n));
  const totalMean = meanOf(total);
  const variance = total.reduce((sum, value, i) => sum + mulDivUp((value - totalMean) ** 2n, probability[i]!, SCALE), 0n);
  return {
    group: groupKey({ kind: "assetClass", assetClass: markets[0]!.assetClass }),
    assetClass: true,
    variance,
    deviation: sqrtUp(variance),
    members: markets.map((market, m) => {
      const values = payouts[m]!;
      const mean = meanOf(values);
      const covariance = values.reduce(
        (sum, value, i) => sum + truncatingMulDiv((value - mean) * (total[i]! - totalMean), probability[i]!, SCALE),
        0n,
      );
      return { id: market.id, mean, covariance };
    }),
  };
}

function binaryUnits(binaries: readonly BinaryClaims[]): RiskUnit[] {
  const byExpiry = new Map<string, BinaryClaims[]>();
  for (const market of binaries) {
    const key = `${market.feed}:${market.expiresAt}`;
    const list = byExpiry.get(key);
    if (list) {
      if (list[0]!.assetClass !== market.assetClass) throw new RangeError("binaries on one feed must share an asset class");
      list.push(market);
    } else {
      byExpiry.set(key, [market]);
    }
  }
  return [...byExpiry.values()].map(binaryUnit);
}

/**
 * Section 8.7: units within a group are perfectly correlated (their deviations add), asset-class
 * groups carry a 0.5 × sd_g × sd_h term for each ordered pair, and tag groups are independent.
 * bound = μ + √99 × sd, lock = max(0, min(bound, Σ q) − premiums held), and each market's share of
 * the lock is proportional to its contribution μₘ + √99 × covₘ ÷ sd, negative contributions zeroed.
 * Every rounding that sizes the lock rounds up.
 */
export function bookRisk(book: ClaimBook): BookRisk {
  const units = [...book.events.map(eventUnit), ...binaryUnits(book.binaries)];
  const groups = new Map<string, { deviation: bigint; assetClass: boolean }>();
  for (const unit of units) {
    const group = groups.get(unit.group) ?? { deviation: 0n, assetClass: unit.assetClass };
    group.deviation += unit.deviation;
    groups.set(unit.group, group);
  }
  let squares = 0n;
  let classSum = 0n;
  let classSquares = 0n;
  for (const group of groups.values()) {
    squares += group.deviation * group.deviation;
    if (group.assetClass) {
      classSum += group.deviation;
      classSquares += group.deviation * group.deviation;
    }
  }
  const variance = squares + divUp(classSum * classSum - classSquares, 2n);
  const deviation = sqrtUp(variance);
  const mean = units.reduce((sum, unit) => sum + unit.members.reduce((inner, member) => inner + member.mean, 0n), 0n);
  const bound = mean + mulDivUp(deviation, BOUND_MULTIPLIER, SCALE);
  const totalPayout = [...book.events, ...book.binaries].reduce((sum, market) => sum + market.yesShares + market.noShares, 0n);
  const lock = positivePart(min(bound, totalPayout) - book.premiumsHeld);

  const contributions = units.flatMap((unit) => {
    const group = groups.get(unit.group)!;
    const withBook = group.assetClass ? group.deviation + (classSum - group.deviation) / 2n : group.deviation;
    return unit.members.map((member) => {
      if (unit.deviation === 0n || deviation === 0n) return { id: member.id, mean: member.mean, contribution: member.mean };
      const perDeviation = member.covariance / unit.deviation;
      const bookCovarianceOverDeviation = truncatingMulDiv(perDeviation, withBook, deviation);
      return { id: member.id, mean: member.mean, contribution: member.mean + truncatingMulDiv(bookCovarianceOverDeviation, BOUND_MULTIPLIER, SCALE) };
    });
  });
  const positiveTotal = contributions.reduce((sum, market) => sum + positivePart(market.contribution), 0n);
  const markets = contributions.map((market) => ({
    ...market,
    share: positiveTotal === 0n ? 0n : mulDivUp(lock, positivePart(market.contribution), positiveTotal),
  }));
  return {
    mean,
    variance,
    deviation,
    bound,
    totalPayout,
    premiumsHeld: book.premiumsHeld,
    lock,
    fullyLocked: lock === positivePart(totalPayout - book.premiumsHeld),
    markets,
  };
}

/**
 * The chance the book's winners are paid less than in full (section 8.5), by Cantelli's inequality
 * from what the book holds (premiums plus the shared reserve), at SCALE, rounded up:
 * 0 when the holdings cover the total payout, otherwise var ÷ (var + (holdings − μ)²).
 */
export function shortfallChance(risk: BookRisk, sharedReserve: bigint): bigint {
  const holdings = risk.premiumsHeld + sharedReserve;
  if (holdings >= risk.totalPayout) return 0n;
  const margin = holdings - risk.mean;
  if (margin <= 0n) return SCALE;
  return mulDivUp(risk.variance, SCALE, risk.variance + margin * margin);
}

/** Section 9.3: a market with more than one tag joins those tags into one group; the group's key is its smallest tag. */
export function mergeTagGroups(markets: readonly { id: string; tags: readonly string[] }[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (tag: string): string => {
    let root = tag;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(tag, root);
    return root;
  };
  for (const { tags } of markets) {
    for (const tag of tags) if (!parent.has(tag)) parent.set(tag, tag);
    const [first, ...rest] = tags;
    if (first === undefined) throw new RangeError("an event market needs at least one tag");
    for (const tag of rest) {
      const a = find(first);
      const b = find(tag);
      if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
  }
  return new Map(markets.map(({ id, tags }) => [id, find(tags[0]!)]));
}
