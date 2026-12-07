import { PRICE_SCALE, USDC, openPrice, skewSpread } from "@calder/core";
import type { BookLevel, CandleInterval, CandlePoint, OrderBookSnapshot } from "@/lib/types";
import { fetchJson } from "./net";

import { intervalSeconds } from "@/lib/chart-range";

interface HyperliquidCandle {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

interface HyperliquidBook {
  levels?: [Array<{ px: string; sz: string; n: number }>, Array<{ px: string; sz: string; n: number }>];
  time?: number;
}

const DEFAULT_CANDLE_LIMIT = 300;

const candleCache = new Map<
  string,
  { candles: CandlePoint[]; source: string; change24hPct: number | null; hasMore: boolean; expiresAt: number }
>();

export async function fetchSolCandles(
  interval: CandleInterval = "1h",
  opts?: { coin?: string; fromSec?: number; toSec?: number; limit?: number },
): Promise<{
  candles: CandlePoint[];
  source: string;
  change24hPct: number | null;
  hasMore: boolean;
}> {
  const coin = opts?.coin || "SOL";
  const limit = Math.min(500, Math.max(10, opts?.limit ?? DEFAULT_CANDLE_LIMIT));
  const stepSec = intervalSeconds(interval);
  const nowSec = Math.floor(Date.now() / 1000);
  const isHistoricalSlice = opts?.toSec !== undefined;
  const endSec = opts?.toSec ?? nowSec;
  const startSec =
    opts?.fromSec !== undefined ? Math.max(1, Math.max(opts.fromSec, endSec - stepSec * limit)) : endSec - stepSec * limit;

  const cacheKey = `${coin}:${interval}:${opts?.fromSec ?? "latest"}:${opts?.toSec ?? "latest"}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      candles: cached.candles,
      source: cached.source,
      change24hPct: cached.change24hPct,
      hasMore: cached.hasMore,
    };
  }

  try {
    const raw = await fetchJson<HyperliquidCandle[]>("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "candleSnapshot",
        req: { coin, interval, startTime: startSec * 1_000, endTime: endSec * 1_000 },
      }),
      timeoutMs: 6_000,
    });
    const candles = raw
      .map((c) => ({
        time: Math.floor(c.t / 1000),
        open: Number(c.o),
        high: Number(c.h),
        low: Number(c.l),
        close: Number(c.c),
        volume: Number(c.v),
      }))
      .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time)
      .slice(-limit);

    if (candles.length >= 2) {
      const latest = candles[candles.length - 1]!.close;
      const dayTarget = endSec - 86_400;
      const prev24 = candles.find((c) => c.time >= dayTarget)?.open ?? candles[0]!.open;
      const change24hPct = prev24 > 0 ? ((latest - prev24) / prev24) * 100 : null;
      const hasMore = raw.length >= Math.min(limit, 120);
      const result = { candles, source: "Hyperliquid SOL-PERP (Pyth Reference)", change24hPct, hasMore };
      candleCache.set(cacheKey, {
        ...result,
        expiresAt: Date.now() + (isHistoricalSlice ? 30_000 : 2_000),
      });
      if (candleCache.size > 64) {
        const oldest = candleCache.keys().next().value;
        if (oldest !== undefined) candleCache.delete(oldest);
      }
      return result;
    }
  } catch {
    if (cached) {
      return {
        candles: cached.candles,
        source: cached.source,
        change24hPct: cached.change24hPct,
        hasMore: cached.hasMore,
      };
    }
  }

  return { candles: [], source: "Pyth Live Mark", change24hPct: null, hasMore: false };
}

function buildCalderPerpLadder(
  midPrice: number,
  confUsd: number,
  maxSkewSpreadBps: number,
  netSizeUsd: number,
  feedNetCapUsd: number,
  limit = 10,
): { bids: BookLevel[]; asks: BookLevel[] } {
  const basePrice = BigInt(Math.round(Math.max(0.01, midPrice) * Number(PRICE_SCALE)));
  const conf = BigInt(Math.round(Math.max(confUsd, midPrice * 0.0005) * Number(PRICE_SCALE)));
  const netBefore = BigInt(Math.round(Math.abs(netSizeUsd) * Number(USDC))) * (netSizeUsd < 0 ? -1n : 1n);
  const feedCap = BigInt(Math.round(Math.max(feedNetCapUsd, 100_000) * Number(USDC)));
  const rungNotionalUsd = [500, 1_000, 2_500, 5_000, 10_000, 15_000, 25_000, 40_000, 60_000, 85_000];

  const makeSide = (side: "long" | "short"): BookLevel[] => {
    let cumulative = 0;
    const rows = Array.from({ length: limit }, (_, idx) => {
      const notional = rungNotionalUsd[idx] ?? (idx + 1) * 20_000;
      const delta = BigInt(notional) * USDC * (side === "long" ? 1n : -1n);
      const skew = skewSpread(basePrice, BigInt(maxSkewSpreadBps), netBefore, netBefore + delta, feedCap);
      const quoted = Number(openPrice(side, basePrice, conf, skew)) / Number(PRICE_SCALE);
      const stepAdj = quoted * (side === "long" ? 1 + idx * 0.00035 : 1 - idx * 0.00035);
      cumulative += notional;
      return {
        price: Math.max(0.01, Number(stepAdj.toFixed(4))),
        size: notional,
        total: cumulative,
        widthPct: 0,
      };
    });
    const maxTotal = rows[rows.length - 1]?.total ?? 0;
    return rows.map((r) => ({ ...r, widthPct: maxTotal > 0 ? Math.max(6, (r.total / maxTotal) * 100) : 0 }));
  };

  return {
    asks: makeSide("long"),
    bids: makeSide("short"),
  };
}

export async function buildPerpOrderBook(params: {
  midPrice: number;
  confUsd: number;
  maxSkewSpreadBps: number;
  netSizeUsd: number;
  feedNetCapUsd: number;
}): Promise<OrderBookSnapshot> {
  const { midPrice, confUsd, maxSkewSpreadBps, netSizeUsd, feedNetCapUsd } = params;
  const fallback = buildCalderPerpLadder(midPrice, confUsd, maxSkewSpreadBps, netSizeUsd, feedNetCapUsd);

  try {
    const hl = await fetchJson<HyperliquidBook>("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "l2Book", coin: "SOL" }),
      timeoutMs: 4_000,
    });
    const rawBids = hl.levels?.[0] ?? [];
    const rawAsks = hl.levels?.[1] ?? [];
    if (rawBids.length > 0 && rawAsks.length > 0 && midPrice > 0) {
      const toLevels = (rows: Array<{ px: string; sz: string }>): BookLevel[] => {
        let cumulative = 0;
        const sliced = rows.slice(0, 12).map((row) => {
          const px = Number(row.px);
          const sz = Number(row.sz) * px;
          cumulative += sz;
          return { price: px, size: sz, total: cumulative, widthPct: 0 };
        });
        const maxTotal = sliced[sliced.length - 1]?.total ?? 0;
        return sliced.map((r) => ({ ...r, widthPct: maxTotal > 0 ? Math.max(4, (r.total / maxTotal) * 100) : 0 }));
      };
      const bids = toLevels(rawBids);
      const asks = toLevels(rawAsks);
      const bestBid = bids[0]?.price ?? midPrice;
      const bestAsk = asks[0]?.price ?? midPrice;
      const spreadAbs = Math.max(0, bestAsk - bestBid);
      const refMid = (bestBid + bestAsk) / 2;
      return {
        bids,
        asks,
        spreadAbs,
        spreadBps: refMid > 0 ? (spreadAbs / refMid) * 10_000 : 0,
        midPrice: midPrice > 0 ? midPrice : refMid,
        referenceBid: bestBid,
        referenceAsk: bestAsk,
        bidDepthUsd: bids[bids.length - 1]?.total ?? 0,
        askDepthUsd: asks[asks.length - 1]?.total ?? 0,
        sourceLabel: "Hyperliquid SOL Reference + Calder Skew Quote",
        updatedAt: Math.floor((hl.time ?? Date.now()) / 1000),
      };
    }
  } catch {
    // Use Calder synthetic skew ladder fallback.
  }

  const bestBid = fallback.bids[0]?.price ?? midPrice;
  const bestAsk = fallback.asks[0]?.price ?? midPrice;
  const spreadAbs = Math.max(0, bestAsk - bestBid);
  return {
    bids: fallback.bids,
    asks: fallback.asks,
    spreadAbs,
    spreadBps: midPrice > 0 ? (spreadAbs / midPrice) * 10_000 : 0,
    midPrice,
    referenceBid: bestBid,
    referenceAsk: bestAsk,
    bidDepthUsd: fallback.bids[fallback.bids.length - 1]?.total ?? 0,
    askDepthUsd: fallback.asks[fallback.asks.length - 1]?.total ?? 0,
    sourceLabel: "Calder Vault Synthetic Depth (Pyth + Skew)",
    updatedAt: Math.floor(Date.now() / 1000),
  };
}
