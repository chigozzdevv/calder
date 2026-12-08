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

// Each level is the all-in Calder open price for a trade of that cumulative size.
function buildCalderPerpLadder(
  midPrice: number,
  confUsd: number,
  maxSkewSpreadBps: number,
  netSizeUsd: number,
  feedNetCapUsd: number,
): { bids: BookLevel[]; asks: BookLevel[] } {
  const basePrice = BigInt(Math.round(Math.max(0.01, midPrice) * Number(PRICE_SCALE)));
  const conf = BigInt(Math.round(Math.max(confUsd, midPrice * 0.0005) * Number(PRICE_SCALE)));
  const netBefore = BigInt(Math.round(Math.abs(netSizeUsd) * Number(USDC))) * (netSizeUsd < 0 ? -1n : 1n);
  const feedCap = BigInt(Math.round(feedNetCapUsd * Number(USDC)));
  if (feedCap <= 0n) return { bids: [], asks: [] };
  // Levels step up to the feed's net cap, the most Calder will take on one side.
  const cumulativeUsd = [0.02, 0.05, 0.1, 0.15, 0.25, 0.35, 0.5, 0.65, 0.8, 1]
    .map((fraction) => Math.floor(feedNetCapUsd * fraction))
    .filter((total, idx, all) => total > 0 && total !== all[idx - 1]);

  const makeSide = (side: "long" | "short"): BookLevel[] => {
    const rows = cumulativeUsd.map((total, idx) => {
      const delta = BigInt(total) * USDC * (side === "long" ? 1n : -1n);
      const skew = skewSpread(basePrice, BigInt(maxSkewSpreadBps), netBefore, netBefore + delta, feedCap);
      const price = Number(openPrice(side, basePrice, conf, skew)) / Number(PRICE_SCALE);
      return { price: Math.max(0.01, price), size: total - (cumulativeUsd[idx - 1] ?? 0), total, widthPct: 0 };
    });
    const maxTotal = rows[rows.length - 1]?.total ?? 0;
    return rows.map((r) => ({ ...r, widthPct: maxTotal > 0 ? Math.max(6, (r.total / maxTotal) * 100) : 0 }));
  };

  return { asks: makeSide("long"), bids: makeSide("short") };
}

export async function buildPerpOrderBook(params: {
  midPrice: number;
  confUsd: number;
  maxSkewSpreadBps: number;
  netSizeUsd: number;
  feedNetCapUsd: number;
}): Promise<OrderBookSnapshot> {
  const { midPrice, confUsd, maxSkewSpreadBps, netSizeUsd, feedNetCapUsd } = params;
  const { bids, asks } = buildCalderPerpLadder(midPrice, confUsd, maxSkewSpreadBps, netSizeUsd, feedNetCapUsd);
  const bestBid = bids[0]?.price ?? midPrice;
  const bestAsk = asks[0]?.price ?? midPrice;
  const spreadAbs = Math.max(0, bestAsk - bestBid);
  return {
    bids,
    asks,
    spreadAbs,
    spreadBps: midPrice > 0 ? (spreadAbs / midPrice) * 10_000 : 0,
    midPrice,
    referenceBid: bestBid,
    referenceAsk: bestAsk,
    bidDepthUsd: bids[bids.length - 1]?.total ?? 0,
    askDepthUsd: asks[asks.length - 1]?.total ?? 0,
    sourceLabel: "Calder vault quotes",
    updatedAt: Math.floor(Date.now() / 1000),
  };
}
