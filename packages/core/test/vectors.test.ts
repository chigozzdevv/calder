import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";
import * as core from "../src/index.ts";
import type { AssetClass, BidAsk, Direction, Outcome, RelayerUpdate, Side, TradeSide } from "../src/index.ts";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Input = Record<string, any>;
type Adapter = (input: Input) => Json;

interface SpecFigure {
  field: string;
  figure: string;
  scale: number;
  tolerance?: string;
}

interface VectorCase {
  name: string;
  source: string;
  function: string;
  input: Input;
  expected: Json;
  specFigures?: SpecFigure[];
}

interface VectorFile {
  module: string;
  description: string;
  cases: VectorCase[];
}

const B = (value: string): bigint => BigInt(value);
const optional = (value: string | null | undefined): bigint | null => (value === null || value === undefined ? null : BigInt(value));

function toJson(value: unknown): Json {
  if (typeof value === "bigint") return value.toString();
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, toJson(inner)]));
  return value as Json;
}

function update(input: Input): RelayerUpdate {
  return { bid: B(input.bid), ask: B(input.ask), bidDepth: B(input.bidDepth), askDepth: B(input.askDepth), readAt: B(input.readAt), key: input.key };
}

function bidAsk(input: Input | null): BidAsk | null {
  return input === null ? null : { bid: B(input.bid), ask: B(input.ask) };
}

function relayState(input: Input): core.RelayState {
  return { reference: bidAsk(input.reference), readAt: optional(input.readAt), bound: bidAsk(input.bound), candidate: input.candidate === null ? null : update(input.candidate) };
}

function uses(input: Input[]): core.CapacityUse[] {
  return input.map((use) => ({ capacity: B(use.capacity), ratio: B(use.ratio) }));
}

function ledger(input: Input): core.AppLedger {
  return {
    backing: B(input.backing),
    feeReserve: B(input.feeReserve),
    backingCovered: B(input.backingCovered),
    feeReserveCovered: B(input.feeReserveCovered),
    lpCovered: B(input.lpCovered),
  };
}

function feed(positions: Input[]): core.FeedNetting {
  return positions.reduce<core.FeedNetting>((state, position) => {
    const size = B(position.size);
    const entry = B(position.entryPrice);
    return core.addToFeed(state, position.side as Side, core.quantityOf(size, entry), core.reserveOf(size, B(position.maxMoveBps)), entry);
  }, core.EMPTY_FEED_NETTING);
}

function perpSide(input: Input): core.PerpSideSums {
  return input.positions.reduce(
    (sums: core.PerpSideSums, position: Input) => {
      const size = B(position.size);
      const entry = B(position.entryPrice);
      const quantity = core.quantityOf(size, entry);
      return {
        quantity: sums.quantity + quantity,
        quantityEntry: sums.quantityEntry + quantity * entry,
        collateral: sums.collateral + B(position.collateral),
        reserve: sums.reserve + core.reserveOf(size, B(position.maxMoveBps)),
        feesOwed: sums.feesOwed,
      };
    },
    { quantity: 0n, quantityEntry: 0n, collateral: 0n, reserve: 0n, feesOwed: B(input.feesOwed) },
  );
}

function markResults(input: Input): core.MarkResults {
  return { value: B(input.value), withdraw: B(input.withdraw), deposit: B(input.deposit), fees: B(input.fees) };
}

function book(input: Input): core.ClaimBook {
  return {
    premiumsHeld: B(input.premiumsHeld),
    events: input.events.map((market: Input) => ({
      id: market.id,
      group: market.group,
      yesShares: B(market.yesShares),
      noShares: B(market.noShares),
      bid: B(market.bid),
      ask: B(market.ask),
    })),
    binaries: input.binaries.map((market: Input) => ({
      id: market.id,
      assetClass: market.assetClass as AssetClass,
      feed: market.feed,
      expiresAt: B(market.expiresAt),
      strike: B(market.strike),
      direction: market.direction as Direction,
      yesShares: B(market.yesShares),
      noShares: B(market.noShares),
      aboveOdds: B(market.aboveOdds),
    })),
  };
}

function checked<T>(result: core.Checked<T>): Json {
  return result.ok ? { ok: true, value: toJson(result.value) } : { ok: false, reason: result.reason };
}

function riskSummary(risk: core.BookRisk, withMarkets: boolean): Json {
  const { markets, ...totals } = risk;
  const perShare = (value: bigint) => (risk.totalPayout === 0n ? 0n : (value * core.SCALE) / risk.totalPayout);
  return toJson({
    ...totals,
    boundPerShare: perShare(risk.bound),
    lockPerShare: perShare(risk.lock),
    claimsPerReserveDollar: risk.lock === 0n ? null : (risk.totalPayout * core.SCALE) / risk.lock,
    ...(withMarkets ? { markets } : {}),
  });
}

const adapters: Record<string, Record<string, Adapter>> = {
  fees: {
    tradingFee: (i) => ({ fee: toJson(core.tradingFee(B(i.base), B(i.feeBps), i.multiplier === undefined ? core.SCALE : B(i.multiplier))) }),
    backersCut: (i) => {
      const cut = core.backersCut(B(i.ratio), i.startingCapacity);
      return toJson({ backersCut: cut, lpsCut: core.SCALE - cut });
    },
    feeReserveLimit: (i) =>
      toJson({
        weightedRatio: core.weightedRatio(uses(i.uses), B(i.fallbackRatio)),
        limit: core.feeReserveLimit(B(i.backing), uses(i.uses), B(i.fallbackRatio)),
      }),
    blendedCut: (i) => toJson({ cut: core.blendedCut(uses(i.uses), B(i.fallbackRatio), i.startingCapacity) }),
    splitFees: (i) => toJson(core.splitFees(B(i.fees), B(i.feeReserveHeld), B(i.limit), B(i.cut))),
  },
  borrow: {
    utilization: (i) => toJson({ utilization: core.utilization(B(i.vaultReserves), B(i.vaultValue)) }),
    borrowRatePerHour: (i) => {
      const rate = core.borrowRatePerHour(B(i.utilization));
      return toJson({ ratePerHour: rate, bpsPerHour: core.formatScaledAsBps(rate) });
    },
    rollIndex: (i) => toJson({ index: core.rollIndex(B(i.index), B(i.ratePerHour), B(i.elapsedSeconds)) }),
    borrowFeesOwed: (i) => toJson({ owed: core.borrowFeesOwed(B(i.reserve), B(i.index), B(i.storedIndex)) }),
    marketBorrowFeesOwed: (i) => {
      const positions = i.positions.map((p: Input) => ({ reserve: B(p.reserve), storedIndex: B(p.storedIndex) }));
      const reserveSum = positions.reduce((sum: bigint, p: { reserve: bigint }) => sum + p.reserve, 0n);
      const reserveIndexSum = positions.reduce((sum: bigint, p: { reserve: bigint; storedIndex: bigint }) => sum + p.reserve * p.storedIndex, 0n);
      return toJson({ owed: core.marketBorrowFeesOwed(B(i.index), reserveSum, reserveIndexSum) });
    },
  },
  spread: {
    skewSpread: (i) => toJson({ spread: core.skewSpread(B(i.price), B(i.maxSkewSpreadBps), B(i.netBefore), B(i.netAfter), B(i.feedNetCap)) }),
    feedNetCapRefusal: (i) => ({ refusal: core.feedNetCapRefusal(B(i.netBefore), B(i.netAfter), B(i.feedNetCap)) }),
    perpPrices: (i) => {
      const [price, conf, skew] = [B(i.price), B(i.conf), B(i.skew)];
      return toJson({
        openLong: core.openPrice("long", price, conf, skew),
        openShort: core.openPrice("short", price, conf, skew),
        closeLong: core.closePrice("long", price, conf, skew),
        closeShort: core.closePrice("short", price, conf, skew),
      });
    },
    exposureSpread: (i) => toJson({ spread: core.exposureSpread(B(i.exposure), B(i.cap)) }),
    lagSpread: (i) => toJson({ spread: core.lagSpread(B(i.d2), B(i.maxPriceAgeSeconds), B(i.secondsToExpiry)) }),
    worstFillPrice: (i) => toJson({ worstPrice: core.worstFillPrice(i.side as TradeSide, B(i.price), B(i.slippageBps)) }),
    slippageRefusal: (i) => ({ refusal: core.slippageRefusal(i.side as TradeSide, B(i.fillPrice), B(i.worstPrice)) }),
  },
  reserve: {
    reserveOf: (i) => toJson({ reserve: core.reserveOf(B(i.size), B(i.maxMoveBps)) }),
    capPrice: (i) => toJson({ capPrice: core.capPrice(i.side, B(i.entryPrice), B(i.maxMoveBps)) }),
    capReached: (i) => ({ reached: core.capReached(i.side, B(i.capPrice), B(i.closingPrice)) }),
    maxMoveLimitBps: (i) => toJson({ limitBps: core.maxMoveLimitBps(B(i.typicalDailyMoveBps)) }),
    typicalDailyMoveUpdateAllowed: (i) => ({ allowed: core.typicalDailyMoveUpdateAllowed(B(i.previousBps), B(i.nextBps)) }),
    perpMarketRefusal: (i) => ({ refusal: core.perpMarketRefusal(B(i.maxMoveBps), B(i.limitBps), B(i.maxLeverage), i.tier) }),
    perpBindRefusal: (i) => ({ refusal: core.perpBindRefusal(B(i.size), B(i.collateral), B(i.maxLeverage)) }),
    pnl: (i) => {
      const quantity = core.quantityOf(B(i.size), B(i.entryPrice));
      return toJson({ quantity, pnl: core.pnl(i.side, quantity, B(i.entryPrice), B(i.exitPrice), B(i.reserve)) });
    },
    liquidationPrice: (i) => {
      const size = B(i.size);
      const quantity = core.quantityOf(size, B(i.entryPrice));
      return toJson({
        liquidationPrice: core.liquidationPrice(i.side, B(i.entryPrice), quantity, B(i.collateral), B(i.borrowOwed), size, B(i.maintenanceMarginBps)),
      });
    },
    isLiquidatable: (i) => {
      const size = B(i.size);
      const quantity = core.quantityOf(size, B(i.entryPrice));
      const profit = core.pnl(i.side, quantity, B(i.entryPrice), B(i.closingPrice), core.reserveOf(size, B(i.maxMoveBps)));
      const value = core.equity(B(i.collateral), profit, B(i.borrowOwed));
      return toJson({ equity: value, liquidatable: core.isLiquidatable(value, size, B(i.maintenanceMarginBps)) });
    },
    settlePosition: (i) =>
      toJson(core.settlePosition(B(i.collateral), B(i.pnl), B(i.borrowOwed), { calder: B(i.calderFee), app: B(i.appFee) }, B(i.reward))),
    liquidate: (i) => toJson(core.liquidate(B(i.collateral), B(i.pnl), B(i.borrowOwed), B(i.size))),
    removeCollateralRefusal: (i) =>
      ({ refusal: core.removeCollateralRefusal(B(i.size), B(i.collateralAfter), B(i.pnl), B(i.borrowOwed), B(i.maxLeverage)) }),
    closedPortion: (i) =>
      toJson(core.closedPortion({ size: B(i.size), quantity: B(i.quantity), collateral: B(i.collateral), reserve: B(i.reserve) }, B(i.closeSize))),
    perpMarkResults: (i) => toJson(core.perpMarkResults(perpSide(i.longs), perpSide(i.shorts), i.prices.map(B))),
    gapPrices: (i) => toJson({ prices: core.gapPrices(B(i.price), B(i.gapBufferBps)) }),
  },
  capacity: {
    capacity: (i) => toJson({ lpAllocation: core.lpAllocation(B(i.backing), B(i.ratio)), capacity: core.capacity(B(i.backing), B(i.ratio)) }),
    effectiveRatio: (i) => toJson({ ratio: core.effectiveRatio(B(i.ratio), B(i.flowMultiplier)) }),
    backingUsedFor: (i) =>
      toJson({ backingUsed: core.backingUsedFor(B(i.capacityUsed), B(i.ratio)), lpAllocationUsed: core.lpAllocationUsedFor(B(i.capacityUsed), B(i.ratio)) }),
    splitClaimShare: (i) => toJson(core.splitClaimShare(B(i.share), B(i.ratio), B(i.availableBacking))),
    backingRefusal: (i) => ({ refusal: core.backingRefusal(B(i.backing), core.backingUsed(uses(i.uses))) }),
    lpCapRefusal: (i) =>
      ({
        refusal: core.lpCapRefusal({
          vaultValue: B(i.vaultValue),
          lpAdded: B(i.lpAdded),
          market: { lpAllocation: B(i.market.lpAllocation), capBps: B(i.market.capBps) },
          app: { lpAllocation: B(i.app.lpAllocation) },
          ...(i.feedBinaries ? { feedBinaries: { lpAllocation: B(i.feedBinaries.lpAllocation), capBps: B(i.feedBinaries.capBps) } } : {}),
          ...(i.tags ? { tags: i.tags.map(B) } : {}),
        }),
      }),
    vaultReservesRefusal: (i) => ({ refusal: core.vaultReservesRefusal(B(i.vaultReserves), B(i.vaultValue)) }),
    startingCapacityRefusal: (i) =>
      ({
        refusal: core.startingCapacityRefusal({
          marketType: i.marketType,
          tier: i.tier,
          added: B(i.added),
          appUsed: B(i.appUsed),
          allAppsUsed: B(i.allAppsUsed),
          vaultValue: B(i.vaultValue),
        }),
      }),
    perMarketRefusal: (i) =>
      ({
        refusal: core.perMarketRefusal({
          yesPayout: B(i.yesPayout),
          noPayout: B(i.noPayout),
          premiums: B(i.premiums),
          availableBacking: B(i.availableBacking),
          lpCap: B(i.lpCap),
        }),
      }),
    flowScoreActive: (i) => ({ active: core.flowScoreActive(B(i.historyDays), B(i.fills)) }),
    perpMarkout: (i) => {
      const quantity = core.quantityOf(B(i.size), B(i.fillPrice));
      return toJson({ markout: core.perpMarkout(i.side as TradeSide, B(i.fillPrice), B(i.laterPrice), quantity, B(i.size)) });
    },
    claimMarkout: (i) => toJson({ markout: core.claimMarkout(i.side as TradeSide, B(i.fillValue), B(i.laterValue), B(i.shares), B(i.cost)) }),
    eventFairValue: (i) => toJson({ value: core.eventFairValue(i.outcome as Outcome, B(i.bid), B(i.ask)) }),
    flowLine: (i) => {
      const position = core.flowPosition(i.fills.map((fill: Input) => ({ markout: B(fill.markout), feeBps: B(fill.feeBps) })));
      return toJson({ position, capacityMultiplier: core.flowCapacityMultiplier(position), feeMultiplier: core.flowFeeMultiplier(position) });
    },
  },
  netting: {
    netWorstCase: (i) => {
      const state = feed(i.positions);
      return toJson({ ...state, netWorstCase: core.netWorstCase(state) });
    },
    owedAt: (i) => {
      const state = feed(i.positions);
      return i.prices.map((price: string) => {
        const longs = core.longsOwedAt(state, B(price));
        const shorts = core.shortsOwedAt(state, B(price));
        return toJson({ price, longs, shorts, total: longs + shorts });
      });
    },
    removeFromFeed: (i) => {
      const state = feed(i.positions);
      const removed = i.remove.reduce((current: core.FeedNetting, position: Input) => {
        const size = B(position.size);
        const entry = B(position.entryPrice);
        return core.removeFromFeed(current, position.side, core.quantityOf(size, entry), core.reserveOf(size, B(position.maxMoveBps)));
      }, state);
      return toJson({ ...removed, netWorstCase: core.netWorstCase(removed) });
    },
    vaultReserves: (i) => toJson({ vaultReserves: core.vaultReserves(i.netWorstCases.map(B), B(i.sharedReserve), B(i.lock)) }),
  },
  renewal: {
    renew: (i) => {
      const size = B(i.size);
      const entry = B(i.entryPrice);
      const maxMove = B(i.maxMoveBps);
      return checked(
        core.renew({
          side: i.side,
          size,
          quantity: core.quantityOf(size, entry),
          collateral: B(i.collateral),
          entryPrice: entry,
          reserve: core.reserveOf(size, maxMove),
          closingPrice: B(i.closingPrice),
          maxMoveBps: maxMove,
          maxLeverage: B(i.maxLeverage),
          borrowOwed: B(i.borrowOwed),
          calderFeeBps: B(i.calderFeeBps),
          appFeeBps: B(i.appFeeBps),
          feeMultiplier: B(i.feeMultiplier),
          keeperReward: B(i.keeperReward),
        }),
      );
    },
    autoRenewPrice: (i) => toJson({ trigger: core.autoRenewPrice(i.side, B(i.entryPrice), B(i.capPrice)) }),
  },
  "loss-order": {
    ledger: (i) => {
      let state = ledger(i.ledger);
      const steps = i.steps.map((step: Input) => {
        if (step.loss !== undefined) {
          const result = core.applyLoss(state, B(step.loss));
          state = result.ledger;
          return toJson({ paid: result.paid, ledger: state });
        }
        const result = core.applyGain(state, B(step.gain), B(step.cut));
        state = result.ledger;
        return toJson({ use: result.use, ledger: state });
      });
      return steps;
    },
    claimSale: (i) => toJson(core.claimSale(B(i.cost), B(i.shares), B(i.sharesSold), B(i.proceeds))),
    haircut: (i) => {
      const haircut = core.proRataHaircut(B(i.owed), B(i.available));
      const paid = i.claims.map((claim: string) => core.afterHaircut(B(claim), haircut));
      return toJson({ haircut, paid, totalPaid: paid.reduce((sum: bigint, value: bigint) => sum + value, 0n) });
    },
    settleClaims: (i) =>
      toJson(
        core.settleClaims({
          yesShares: B(i.yesShares),
          noShares: B(i.noShares),
          yesFraction: B(i.yesFraction),
          premiums: B(i.premiums),
          backing: B(i.backing),
          feeReserve: B(i.feeReserve),
          sharedReserve: B(i.sharedReserve),
        }),
      ),
    reduceOnlyAfter: (i) => ({ reduceOnly: core.reduceOnlyAfter(B(i.backing), i.wasReduceOnly, i.startingCapacity) }),
    claimMarkResults: (i) => toJson(core.claimMarkResults(B(i.premiums), B(i.yesShares), B(i.noShares), i.owed.map(B))),
    markShares: (i) => toJson(core.markShares(B(i.result), B(i.backingLayer), B(i.cut))),
    markValues: (i) =>
      toJson(
        core.markValues({
          results: markResults(i.results),
          backingLayer: B(i.backingLayer),
          cut: B(i.cut),
          feeReserve: B(i.feeReserve),
          feeReserveLimit: B(i.feeReserveLimit),
          feeCut: B(i.feeCut),
        }),
      ),
  },
  "digital-odds": {
    sqrt: (i) => toJson({ floor: core.sqrt(B(i.n)), ceil: core.sqrtUp(B(i.n)) }),
    sqrtScaled: (i) => toJson({ floor: core.sqrtScaled(B(i.x)), ceil: core.sqrtScaledUp(B(i.x)) }),
    ln: (i) => toJson({ value: core.ln(B(i.x)) }),
    expNeg: (i) => toJson({ value: core.expNeg(B(i.x)) }),
    normalDensity: (i) => toJson({ value: core.normalDensity(B(i.x)) }),
    normalCdf: (i) => toJson({ value: core.normalCdf(B(i.x)) }),
    d2: (i) => {
      const input = { price: B(i.price), strike: B(i.strike), volatility: B(i.volatility), secondsToExpiry: B(i.secondsToExpiry) };
      const d = core.d2(input);
      const above = core.normalCdf(d);
      return toJson({
        d2: d,
        aboveYes: core.fairOdds("above", "yes", above),
        aboveNo: core.fairOdds("above", "no", above),
        belowYes: core.fairOdds("below", "yes", above),
        belowNo: core.fairOdds("below", "no", above),
      });
    },
    volatilityUpdateAllowed: (i) =>
      ({ allowed: core.volatilityUpdateAllowed(B(i.next), B(i.previous), B(i.dayAgo), B(i.lowest), B(i.highest)) }),
  },
  "claim-pricing": {
    markup: (i) => toJson({ markup: core.markup(B(i.fairOdds)) }),
    eventClaimPrice: (i) =>
      toJson(core.eventClaimPrice({ trade: i.trade, outcome: i.outcome, bid: B(i.bid), ask: B(i.ask), exposure: B(i.exposure), exposureCap: B(i.exposureCap) })),
    binaryClaimPrice: (i) =>
      toJson(
        core.binaryClaimPrice({
          trade: i.trade,
          direction: i.direction,
          outcome: i.outcome,
          price: B(i.price),
          strike: B(i.strike),
          volatility: B(i.volatility),
          secondsToExpiry: B(i.secondsToExpiry),
          maxPriceAgeSeconds: B(i.maxPriceAgeSeconds),
          exposure: B(i.exposure),
          exposureCap: B(i.exposureCap),
        }),
      ),
    claimAmounts: (i) => {
      const cost = core.claimCost(B(i.shares), B(i.price));
      return toJson({ cost, proceeds: core.claimProceeds(B(i.shares), B(i.price)), maxCost: core.maxCost(cost, B(i.slippageBps)) });
    },
    claimPayout: (i) => {
      const payout = core.claimPayout(i.outcome, B(i.shares), B(i.yesFraction));
      return toJson({ payout, paid: core.afterHaircut(payout, B(i.haircut)) });
    },
    tradingCutoffRefusal: (i) => ({ refusal: core.tradingCutoffRefusal(B(i.now), B(i.expiresAt)) }),
    binaryExpiryRefusal: (i) => ({ refusal: core.binaryExpiryRefusal(B(i.createdAt), B(i.expiresAt)) }),
    settlementWindow: (i) => checked(core.settlementWindow(B(i.expiresAt), B(i.startTime), B(i.endTime), B(i.downSlotsRatio))),
    binaryYesFraction: (i) => toJson({ yesFraction: core.binaryYesFraction(i.direction as Direction, B(i.price), B(i.strike)) }),
    claimsOwed: (i) => toJson({ owed: core.claimsOwed(B(i.yesShares), B(i.noShares), B(i.yesValue), B(i.noValue)) }),
  },
  "tail-risk": {
    bookRisk: (i) => riskSummary(core.bookRisk(book(i)), true),
    lockTable: (i) => {
      const shares = B(i.shares);
      const count = Number(i.markets);
      const events = Array.from({ length: count }, (_, k) => ({
        id: `m${k}`,
        group: { kind: "tag" as const, id: `t${k}` },
        yesShares: shares,
        noShares: 0n,
        bid: B(i.bid),
        ask: B(i.ask),
      }));
      const premiumsHeld = core.claimCost(shares, B(i.price)) * BigInt(count);
      return riskSummary(core.bookRisk({ events, binaries: [], premiumsHeld }), false);
    },
    shortfallChance: (i) => toJson({ chance: core.shortfallChance(core.bookRisk(book(i.book)), B(i.sharedReserve)) }),
    mergeTagGroups: (i) => Object.fromEntries(core.mergeTagGroups(i.markets)),
  },
  "relay-limits": {
    band: (i) => {
      const term = core.timeTermSeconds(B(i.storedReadAt), B(i.readAt));
      return toJson({ timeTerm: term, band: core.relayerBand(term), step: core.referenceStep(term) });
    },
    sequence: (i) => {
      let state = relayState(i.state);
      return i.steps.map((step: Input) => {
        const now = B(step.now);
        if (step.kind === "trade") {
          const result = core.applyTradeUpdate(state, update(step.update), now);
          if (result.ok) state = result.value;
          return result.ok ? toJson({ ok: true, state }) : { ok: false, reason: result.reason };
        }
        const result = core.applyMarkUpdates(state, step.updates.map(update), now);
        if (result.ok) state = result.value.state;
        return result.ok ? toJson({ ok: true, stale: result.value.stale, state }) : { ok: false, reason: result.reason };
      });
    },
    depthAdjusted: (i) => toJson({ adjusted: core.depthAdjusted(update(i.update)), bound: core.boundBidAsk(bidAsk(i.reference)!, update(i.update)) }),
    markout: (i) => {
      const fill = { bid: B(i.fill.bid), ask: B(i.fill.ask), readAt: B(i.fill.readAt) };
      const markoutUpdate = update(i.update);
      const held = core.markoutBidAsk(fill, markoutUpdate);
      return toJson({
        timeValid: core.markoutTimeValid(fill.readAt, B(i.horizon), markoutUpdate.readAt),
        held,
        yesValueAtFill: core.eventFairValue("yes", fill.bid, fill.ask),
        yesValueLater: core.eventFairValue("yes", held.bid, held.ask),
      });
    },
    markoutReplaces: (i) => ({ replaces: core.markoutReplaces(B(i.fillTime), B(i.horizon), B(i.recordedTime), B(i.candidateTime)) }),
    relayerBondTrigger: (i) =>
      ({
        cut: core.relayerBondTrigger(
          { bid: B(i.bid), ask: B(i.ask) },
          i.trades === null ? null : { highest: B(i.trades.highest), lowest: B(i.trades.lowest) },
        ),
      }),
  },
};

function digits(text: string): { value: bigint; decimals: number } {
  const negative = text.startsWith("-");
  const [whole = "0", fraction = ""] = (negative ? text.slice(1) : text).split(".");
  const value = BigInt(whole + fraction);
  return { value: negative ? -value : value, decimals: fraction.length };
}

function field(expected: Json, path: string): string {
  const value = path.split(".").reduce<Json>((node, key) => {
    if (node === null || typeof node !== "object") throw new Error(`no field ${path}`);
    return Array.isArray(node) ? node[Number(key)]! : node[key]!;
  }, expected);
  if (typeof value !== "string") throw new Error(`field ${path} is not an integer string`);
  return value;
}

/** The exact value, read at `scale` decimals, is within the tolerance (by default half a unit of the figure's last digit) of the spec's figure. */
function roundsToFigure(exact: bigint, figure: SpecFigure): boolean {
  const target = digits(figure.figure);
  const tolerance = figure.tolerance === undefined ? null : digits(figure.tolerance);
  const decimals = Math.max(target.decimals, tolerance?.decimals ?? 0);
  const lift = (value: { value: bigint; decimals: number }) => value.value * 10n ** BigInt(decimals - value.decimals);
  const exactScaled = exact * 10n ** BigInt(decimals);
  const unit = 10n ** BigInt(figure.scale);
  const difference = core.abs(exactScaled - lift(target) * unit);
  const allowed = tolerance === null ? unit / 2n : lift(tolerance) * unit;
  return difference <= allowed;
}

const vectorsDir = new URL("../../../vectors/", import.meta.url);
const files = readdirSync(vectorsDir).filter((name) => name.endsWith(".json")).sort();

test("every module in section 25 has a vector file", () => {
  assert.deepEqual(
    files,
    ["borrow", "capacity", "claim-pricing", "digital-odds", "fees", "loss-order", "netting", "relay-limits", "renewal", "reserve", "spread", "tail-risk"].map(
      (name) => `${name}.json`,
    ),
  );
});

for (const file of files) {
  const vectors = JSON.parse(readFileSync(new URL(file, vectorsDir), "utf8")) as VectorFile;
  describe(`vectors/${file}`, () => {
    const moduleAdapters = adapters[vectors.module];
    test("names a known module", () => assert.ok(moduleAdapters, `no adapters for ${vectors.module}`));
    for (const vector of vectors.cases) {
      test(vector.name, () => {
        const adapter = moduleAdapters?.[vector.function];
        assert.ok(adapter, `no adapter for ${vectors.module}.${vector.function}`);
        assert.deepEqual(adapter(vector.input), vector.expected);
        for (const figure of vector.specFigures ?? []) {
          const exact = BigInt(field(vector.expected, figure.field));
          assert.ok(roundsToFigure(exact, figure), `${figure.field} = ${exact} at 1e${figure.scale} does not round to ${figure.figure}`);
        }
      });
    }
  });
}
