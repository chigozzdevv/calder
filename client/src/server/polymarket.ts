import { createHash, createPrivateKey, sign } from "node:crypto";
import { BN } from "@coral-xyz/anchor";
import { loadCalderProgram } from "@calder/bindings";
import type { VenueUpdate } from "@calder/sdk";
import type { Keypair } from "@solana/web3.js";
import type { BookLevel, CandleInterval, CandlePoint, OrderBookSnapshot } from "@/lib/types";
import { intervalSeconds } from "@/lib/chart-range";
import { getRelayerKeypair, getServerConfig } from "./env";
import { fetchJson, getRpcConnection, resilientFetch } from "./net";

const POLYMARKET_SCALE = 1_000_000n;
const QUOTE_DEPTH = 500n * POLYMARKET_SCALE * POLYMARKET_SCALE;

interface RawBookEntry {
  price: string;
  size: string;
}

export interface PolymarketLiveSnapshot {
  id: string;
  conditionId: string;
  question: string;
  rules: string;
  resolutionSource: string;
  tokenId: string;
  yesIndex: number;
  endTime: number;
  closed: boolean;
  open: boolean;
  outcomePrices: number[];
  bid: number;
  ask: number;
  bidUnits: bigint;
  askUnits: bigint;
  bidDepthUsd: number;
  askDepthUsd: number;
  bidDepthUnits: bigint;
  askDepthUnits: bigint;
  readAt: number;
  orderBook: OrderBookSnapshot;
}

function toUnits(value: string): bigint {
  const match = /^(\d{1,32})(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match?.[1]) throw new Error(`Unsupported Polymarket decimal: ${value}`);
  return BigInt(match[1]) * POLYMARKET_SCALE + BigInt((match[2] ?? "").padEnd(6, "0"));
}

function depthAverage(levels: Array<{ price: bigint; size: bigint }>, isBid: boolean) {
  let cost = 0n;
  let shares = 0n;
  for (const { price, size } of levels) {
    const remaining = QUOTE_DEPTH - cost;
    const levelCost = price * size;
    if (levelCost >= remaining) {
      const divisor = shares * price + remaining;
      const numerator = QUOTE_DEPTH * price;
      return { price: (numerator + (isBid ? 0n : divisor - 1n)) / divisor, depth: QUOTE_DEPTH / POLYMARKET_SCALE };
    }
    cost += levelCost;
    shares += size;
  }
  const price = shares ? (cost + (isBid ? 0n : shares - 1n)) / shares : isBid ? 0n : POLYMARKET_SCALE;
  return { price, depth: cost / POLYMARKET_SCALE };
}

function buildUiBookLevels(
  levels: Array<{ price: bigint; size: bigint }>,
  limit = 12,
): BookLevel[] {
  const sliced = levels.slice(0, limit);
  let cumulativeUsd = 0;
  const rows = sliced.map((entry) => {
    const price = Number(entry.price) / Number(POLYMARKET_SCALE);
    const shares = Number(entry.size) / Number(POLYMARKET_SCALE);
    const notionalUsd = price * shares;
    cumulativeUsd += notionalUsd;
    return {
      price,
      size: shares,
      total: cumulativeUsd,
      widthPct: 0,
    };
  });
  const maxTotal = rows[rows.length - 1]?.total ?? 0;
  return rows.map((row) => ({
    ...row,
    widthPct: maxTotal > 0 ? Math.max(4, Math.min(100, (row.total / maxTotal) * 100)) : 0,
  }));
}

const gammaCache = new Map<string, { data: Record<string, unknown>; expiresAt: number }>();
const historyCache = new Map<string, { candles: CandlePoint[]; source: string; expiresAt: number }>();

export interface PolymarketMetaSnapshot {
  id: string;
  conditionId: string;
  question: string;
  rules: string;
  resolutionSource: string;
  tokenId: string;
  yesIndex: number;
  endTime: number;
  closed: boolean;
  open: boolean;
  // The Calder relayer only quotes Polymarket v1 markets.
  supported: boolean;
  outcomePrices: number[];
}

async function fetchGammaMarketCached(marketId: string): Promise<Record<string, unknown>> {
  const hit = gammaCache.get(marketId);
  if (hit && hit.expiresAt > Date.now()) return hit.data;
  const metaUrl = new URL(`/markets/${marketId}`, "https://gamma-api.polymarket.com");
  const data = await fetchJson<Record<string, unknown>>(metaUrl, { timeoutMs: 6_000 });
  gammaCache.set(marketId, { data, expiresAt: Date.now() + 60_000 });
  return data;
}

export async function fetchPolymarketQuestion(marketId: string): Promise<string | null> {
  try {
    const meta = await fetchGammaMarketCached(marketId);
    const q = typeof meta.question === "string" ? meta.question.trim() : "";
    return q || null;
  } catch {
    return null;
  }
}

export async function fetchPolymarketMeta(marketId: string): Promise<PolymarketMetaSnapshot> {
  const meta = await fetchGammaMarketCached(marketId);
  const conditionId = String(meta.conditionId ?? "").toLowerCase();
  const outcomesRaw = typeof meta.outcomes === "string" ? (JSON.parse(meta.outcomes) as string[]) : (meta.outcomes as string[]);
  const tokensRaw = typeof meta.clobTokenIds === "string" ? (JSON.parse(meta.clobTokenIds) as string[]) : (meta.clobTokenIds as string[]);
  const pricesRaw = meta.outcomePrices
    ? typeof meta.outcomePrices === "string"
      ? (JSON.parse(meta.outcomePrices) as string[])
      : (meta.outcomePrices as string[])
    : [];

  const outcomes = (outcomesRaw ?? []).map((o) => String(o).toLowerCase());
  const yesIndex = Math.max(0, outcomes.indexOf("yes"));
  const tokenId = String(tokensRaw?.[yesIndex] ?? "");
  const outcomePrices = pricesRaw.map((p) => Number(p) || 0);

  return {
    id: marketId,
    conditionId,
    question: String(meta.question ?? `Polymarket #${marketId}`),
    rules: String(meta.description ?? ""),
    resolutionSource: String(meta.resolutionSource ?? "Official league & consensus resolution"),
    tokenId,
    yesIndex,
    endTime: Math.floor(Date.parse(String(meta.endDate ?? "")) / 1000) || 0,
    closed: meta.closed === true,
    open: meta.closed === false && meta.enableOrderBook === true && meta.acceptingOrders === true,
    supported: meta.version === "v1",
    outcomePrices,
  };
}

export async function fetchPolymarketSnapshot(marketId: string): Promise<PolymarketLiveSnapshot> {
  const meta = await fetchPolymarketMeta(marketId);
  const { tokenId, yesIndex, outcomePrices } = meta;

  const bookUrl = new URL("https://clob.polymarket.com/book");
  bookUrl.searchParams.set("token_id", tokenId);
  const bookResponse = await resilientFetch(bookUrl, { timeoutMs: 6_000 });
  const receivedAt = Math.floor(Date.now() / 1000);
  if (!bookResponse.ok) {
    throw new Error(`Polymarket CLOB returned HTTP ${bookResponse.status}`);
  }
  const cacheStatus = bookResponse.headers.get("cf-cache-status")?.toUpperCase();
  if (cacheStatus === "HIT") {
    throw new Error("Polymarket CLOB returned a cached book response");
  }
  const dateHeader = bookResponse.headers.get("date");
  let readAt = receivedAt;
  if (dateHeader) {
    const parsedDate = Math.floor(Date.parse(dateHeader) / 1000);
    if (Number.isSafeInteger(parsedDate) && parsedDate > 0) {
      readAt = Math.min(receivedAt, parsedDate);
    }
  }

  const bookJson = (await bookResponse.json()) as {
    bids?: RawBookEntry[];
    asks?: RawBookEntry[];
  };

  const parsedBids = (bookJson.bids ?? [])
    .map((entry) => ({ price: toUnits(entry.price), size: toUnits(entry.size) }))
    .filter((l) => l.price > 0n && l.price < POLYMARKET_SCALE && l.size > 0n)
    .sort((a, b) => Number(b.price - a.price));

  const parsedAsks = (bookJson.asks ?? [])
    .map((entry) => ({ price: toUnits(entry.price), size: toUnits(entry.size) }))
    .filter((l) => l.price > 0n && l.price < POLYMARKET_SCALE && l.size > 0n)
    .sort((a, b) => Number(a.price - b.price));

  const depthBid = depthAverage(parsedBids, true);
  const depthAsk = depthAverage(parsedAsks, false);
  const bid = Number(depthBid.price) / Number(POLYMARKET_SCALE);
  const ask = Number(depthAsk.price) / Number(POLYMARKET_SCALE);
  const midPrice = bid > 0 && ask > 0 ? (bid + ask) / 2 : Number(outcomePrices[yesIndex] ?? 0.5);
  const spreadAbs = Math.max(0, ask - bid);
  const spreadBps = midPrice > 0 ? (spreadAbs / midPrice) * 10_000 : 0;

  return {
    ...meta,
    bid,
    ask,
    bidUnits: depthBid.price,
    askUnits: depthAsk.price,
    bidDepthUsd: Number(depthBid.depth) / Number(POLYMARKET_SCALE),
    askDepthUsd: Number(depthAsk.depth) / Number(POLYMARKET_SCALE),
    bidDepthUnits: depthBid.depth,
    askDepthUnits: depthAsk.depth,
    readAt,
    orderBook: {
      asks: buildUiBookLevels(parsedAsks, 12),
      bids: buildUiBookLevels(parsedBids, 12),
      spreadAbs,
      spreadBps,
      midPrice,
      referenceBid: bid,
      referenceAsk: ask,
      bidDepthUsd: Number(depthBid.depth) / Number(POLYMARKET_SCALE),
      askDepthUsd: Number(depthAsk.depth) / Number(POLYMARKET_SCALE),
      sourceLabel: "Polymarket ($500 depth-avg)",
      updatedAt: readAt,
    },
  };
}

function bucketTicksToCandles(
  ticks: Array<{ t: number; p: number }>,
  stepSec: number,
  limit: number,
): CandlePoint[] {
  const buckets = new Map<number, number[]>();
  for (const pt of ticks) {
    if (!Number.isFinite(pt.t) || !Number.isFinite(pt.p) || pt.p <= 0) continue;
    const clamped = Math.min(0.999, Math.max(0.001, pt.p));
    const key = Math.floor(pt.t / stepSec) * stepSec;
    const list = buckets.get(key);
    if (list) list.push(clamped);
    else buckets.set(key, [clamped]);
  }
  const times = [...buckets.keys()].sort((a, b) => a - b);
  const candles: CandlePoint[] = [];
  for (const bucketTime of times) {
    const pts = buckets.get(bucketTime)!;
    const prevClose = candles[candles.length - 1]?.close;
    const open = prevClose ?? pts[0]!;
    const close = pts[pts.length - 1]!;
    let high = Math.max(open, close);
    let low = Math.min(open, close);
    for (const v of pts) {
      if (v > high) high = v;
      if (v < low) low = v;
    }
    candles.push({
      time: bucketTime,
      open,
      high: Math.min(0.999, high),
      low: Math.max(0.001, low),
      close,
    });
  }
  return candles.slice(-limit);
}

export async function fetchPolymarketCandles(
  tokenId: string,
  interval: CandleInterval = "1h",
  limit = 1_000,
): Promise<{ candles: CandlePoint[]; source: string }> {
  if (!tokenId) return { candles: [], source: "Polymarket" };
  const cacheKey = `${tokenId}:${interval}:${limit}`;
  const cached = historyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { candles: cached.candles, source: cached.source };
  }

  const useMinuteGranularity = interval === "1m" || interval === "5m";
  const historyUrl = new URL("https://clob.polymarket.com/prices-history");
  historyUrl.searchParams.set("market", tokenId);
  historyUrl.searchParams.set("interval", useMinuteGranularity ? "1d" : "max");
  historyUrl.searchParams.set("fidelity", useMinuteGranularity ? "1" : "10");

  try {
    const json = await fetchJson<{ history?: Array<{ t: number; p: number }> }>(historyUrl, { timeoutMs: 6_000 });
    const raw = (json.history ?? [])
      .filter((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.p))
      .sort((a, b) => a.t - b.t);
    if (raw.length >= 2) {
      const candles = bucketTicksToCandles(raw, intervalSeconds(interval), limit);
      if (candles.length > 0) {
        const res = { candles, source: `Polymarket ${interval}` };
        historyCache.set(cacheKey, { ...res, expiresAt: Date.now() + 12_000 });
        return res;
      }
    }
  } catch {
    if (cached) return { candles: cached.candles, source: cached.source };
  }

  const nowHour = Math.floor(Date.now() / 3_600_000) * 3_600;
  return {
    candles: [
      { time: nowHour - 3_600, open: 0.05, high: 0.052, low: 0.048, close: 0.05 },
      { time: nowHour, open: 0.05, high: 0.052, low: 0.048, close: 0.05 },
    ],
    source: "Polymarket live quote",
  };
}

export async function signVenueUpdate(
  snapshot: PolymarketLiveSnapshot,
  relayerOverride?: Keypair,
): Promise<VenueUpdate> {
  const relayer = relayerOverride ?? getRelayerKeypair();
  if (!relayer) {
    throw new Error("CALDER_RELAYER_KEYPAIR is not configured on the server");
  }
  const cfg = getServerConfig();
  const dummyWallet = {
    publicKey: relayer.publicKey,
    signTransaction: async <T>(tx: T) => tx,
    signAllTransactions: async <T>(txs: T[]) => txs,
  };
  const { AnchorProvider } = await import("@coral-xyz/anchor");
  const provider = new AnchorProvider(getRpcConnection(), dummyWallet, { commitment: "confirmed" });
  const program = await loadCalderProgram(provider);

  const update = {
    venue: "polymarket",
    venueMarket: snapshot.id,
    bid: Number(snapshot.bidUnits),
    ask: Number(snapshot.askUnits),
    bidDepth: Number(snapshot.bidDepthUnits),
    askDepth: Number(snapshot.askDepthUnits),
    readAt: snapshot.readAt,
  };

  const encoded = program.coder.types.encode("signedUpdate", {
    venue: update.venue,
    venueMarket: update.venueMarket,
    bid: new BN(update.bid),
    ask: new BN(update.ask),
    bidDepth: new BN(update.bidDepth),
    askDepth: new BN(update.askDepth),
    readAt: new BN(update.readAt),
  });
  const message = Buffer.concat([
    Buffer.from(`calder.markets/${cfg.network}/update`),
    createHash("sha256").update(encoded).digest(),
  ]);
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privateKey = createPrivateKey({
    type: "pkcs8",
    format: "der",
    key: Buffer.concat([pkcs8Prefix, relayer.secretKey.subarray(0, 32)]),
  });
  const signature = sign(null, message, privateKey);

  return {
    update,
    signer: relayer.publicKey.toBase58(),
    message: message.toString("base64"),
    signature: signature.toString("base64"),
  };
}
