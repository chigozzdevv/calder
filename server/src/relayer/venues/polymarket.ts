import { createHash } from "node:crypto";

export const VENUE = "polymarket";
const SCALE = 1_000_000n;
const QUOTE_DEPTH = 500n * SCALE * SCALE;

interface Level {
  price: bigint;
  size: bigint;
}

export interface Market {
  id: string;
  version: "v1" | "v2";
  conditionId: string;
  question: string;
  rules: string;
  resolutionSource: string;
  endTime: number;
  gameStartTime: number | null;
  tokenId: string;
  yesIndex: number;
  outcomePrices: string[];
  closed: boolean;
  open: boolean;
  resultStatus: unknown;
}

export class MarketUnavailable extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid Polymarket response object");
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid Polymarket response string");
  return value;
}

function strings(value: unknown): string[] {
  const values: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(values)) throw new Error("Invalid Polymarket response array");
  return values.map(string);
}

function unixTime(value: unknown): number {
  const seconds = Math.floor(Date.parse(string(value)) / 1_000);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error("Invalid Polymarket market time");
  return seconds;
}

function units(value: unknown): bigint {
  const match = /^(\d{1,32})(?:\.(\d{1,6}))?$/.exec(string(value));
  if (!match?.[1]) throw new Error("Unsupported Polymarket decimal precision");
  return BigInt(match[1]) * SCALE + BigInt((match[2] ?? "").padEnd(6, "0"));
}

function side(value: unknown, isBid: boolean): Level[] {
  if (!Array.isArray(value)) throw new Error("Invalid Polymarket order book");
  return value.map((entry) => {
    const { price, size } = object(entry);
    const level = { price: units(price), size: units(size) };
    if (level.price <= 0n || level.price >= SCALE || level.size <= 0n) throw new Error("Invalid Polymarket order level");
    return level;
  }).sort((left, right) => Number(isBid ? right.price - left.price : left.price - right.price));
}

function depthAverage(levels: Level[], isBid: boolean) {
  let cost = 0n;
  let shares = 0n;
  for (const { price, size } of levels) {
    const remaining = QUOTE_DEPTH - cost;
    const levelCost = price * size;
    if (levelCost >= remaining) {
      // Keep the partial last level exact until rounding the quote.
      const divisor = shares * price + remaining;
      const numerator = QUOTE_DEPTH * price;
      return { price: (numerator + (isBid ? 0n : divisor - 1n)) / divisor, depth: QUOTE_DEPTH / SCALE };
    }
    cost += levelCost;
    shares += size;
  }
  const price = shares ? (cost + (isBid ? 0n : shares - 1n)) / shares : isBid ? 0n : SCALE;
  return { price, depth: cost / SCALE };
}

export function fingerprint(market: Market): string {
  const { conditionId, question, rules, resolutionSource, endTime, gameStartTime } = market;
  return createHash("sha256").update(JSON.stringify([conditionId, question, rules, resolutionSource, endTime, gameStartTime])).digest("hex");
}

export class Polymarket {
  private readonly fetch: typeof fetch;

  constructor(fetcher = fetch) {
    this.fetch = fetcher;
  }

  private async readResponse(url: URL): Promise<{ data: Record<string, unknown>; headers: Headers; receivedAt: number }> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await this.fetch(url, { signal: AbortSignal.timeout(5_000), redirect: "error", cache: "no-store" });
        const receivedAt = Math.floor(Date.now() / 1_000);
        if (response.status === 404) throw new MarketUnavailable("Polymarket market or order book was not found");
        if (response.ok) return { data: object(await response.json()), headers: response.headers, receivedAt };
        const error = new Error(`Polymarket ${url.hostname} returned HTTP ${response.status}`);
        if (response.status !== 429 && response.status < 500) throw error;
        lastError = error;
      } catch (error) {
        if (!(error instanceof TypeError) && !(error instanceof DOMException && error.name === "TimeoutError")) throw error;
        lastError = error;
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Polymarket ${url.hostname} is unavailable`, { cause: lastError });
  }

  private async read(url: URL): Promise<Record<string, unknown>> {
    return (await this.readResponse(url)).data;
  }

  // Quotes, marks and listings use v1 markets only. Reading a final result (forResult) also accepts v2 markets,
  // which report their status in resolutionStatus instead of umaResolutionStatus.
  async market(id: string, { forResult = false } = {}): Promise<Market> {
    if (!/^[1-9][0-9]{0,31}$/.test(id)) throw new MarketUnavailable("Expected a numeric Polymarket market ID");
    const data = await this.read(new URL(`/markets/${id}`, "https://gamma-api.polymarket.com"));
    const conditionId = string(data.conditionId).toLowerCase();
    if (data.id !== id || !/^0x[0-9a-f]{64}$/.test(conditionId)) throw new Error("Polymarket returned a different market");
    const reported = data.version;
    const version = reported === "v1" || (forResult && reported === "v2") ? reported : null;
    if (!version) throw new MarketUnavailable("Unsupported Polymarket market version");
    const outcomes = strings(data.outcomes).map((outcome) => outcome.toLowerCase());
    const tokens = strings(data.clobTokenIds);
    if (outcomes.length !== 2 || !outcomes.includes("yes") || !outcomes.includes("no") || tokens.length !== 2) {
      throw new MarketUnavailable("Expected a two-outcome Yes/No market");
    }
    const yesIndex = outcomes.indexOf("yes");
    const tokenId = tokens[yesIndex];
    if (!tokenId || !/^[0-9]{1,78}$/.test(tokenId)) throw new Error("Invalid Polymarket token ID");
    return {
      id, version, conditionId, tokenId, yesIndex, question: string(data.question), rules: string(data.description),
      resolutionSource: typeof data.resolutionSource === "string" ? data.resolutionSource : "",
      endTime: unixTime(data.endDate), gameStartTime: data.gameStartTime ? unixTime(data.gameStartTime) : null,
      closed: data.closed === true, open: data.closed === false && data.enableOrderBook === true && data.acceptingOrders === true,
      outcomePrices: data.outcomePrices ? strings(data.outcomePrices) : [],
      resultStatus: version === "v1" ? data.umaResolutionStatus : data.resolutionStatus,
    };
  }

  async orderBook(market: Market) {
    const url = new URL("https://clob.polymarket.com/book");
    url.searchParams.set("token_id", market.tokenId);
    const { data: book, headers, receivedAt } = await this.readResponse(url);
    if (book.market !== market.conditionId || book.asset_id !== market.tokenId) throw new Error("Polymarket returned a different order book");
    if (headers.get("cf-cache-status")?.toUpperCase() === "HIT") {
      throw new MarketUnavailable("Polymarket order book response was served from cache");
    }
    const cacheAge = headers.get("age");
    if (cacheAge !== null && (!/^\d+$/.test(cacheAge) || Number(cacheAge) > 4)) {
      throw new MarketUnavailable("Polymarket order book response exceeded cache age limit");
    }
    const bids = side(book.bids, true);
    const asks = side(book.asks, false);
    if (bids[0] && asks[0] && bids[0].price > asks[0].price) throw new Error("Crossed Polymarket order book");
    const bid = depthAverage(bids, true);
    const ask = depthAverage(asks, false);
    const timestamp = string(book.timestamp);
    if (!/^\d{10}(?:\d{3})?$/.test(timestamp)) throw new Error("Invalid Polymarket order book timestamp");
    const bookTimestamp = Math.floor(Number(timestamp) / (timestamp.length === 13 ? 1_000 : 1));
    if (bookTimestamp > receivedAt + 5) throw new Error("Polymarket order book timestamp is in the future");
    const dateHeader = headers.get("date");
    let readAt = receivedAt;
    if (dateHeader) {
      const parsedDate = Math.floor(Date.parse(dateHeader) / 1_000);
      if (!Number.isSafeInteger(parsedDate) || parsedDate <= 0) throw new Error("Invalid Polymarket response Date header");
      readAt = Math.min(receivedAt, parsedDate);
    }
    return { bid: bid.price, ask: ask.price, bidDepth: bid.depth, askDepth: ask.depth, readAt };
  }

  async finalResult(market: Market): Promise<bigint | null> {
    if (!market.closed || market.resultStatus !== "resolved") return null;
    const url = new URL("https://data-api.polymarket.com/v2/resolutions");
    url.searchParams.set("condition", market.conditionId);
    const { data } = await this.read(url);
    if (!Array.isArray(data)) throw new Error("Invalid Polymarket resolution response");
    if (!data.length) return null;
    if (data.length !== 1) throw new Error("Ambiguous Polymarket resolution response");
    const resolution = object(data[0]);
    if (resolution.condition_id !== market.conditionId) throw new Error("Polymarket returned a resolution for a different market");
    if (resolution.status !== "resolved") return null;
    const payouts: unknown = resolution.payouts;
    if (!Array.isArray(payouts) || payouts.length !== 2 ||
        !payouts.every((amount) => Number.isSafeInteger(amount) && amount >= 0 && amount <= Number(SCALE))) {
      throw new Error("Invalid Polymarket payout amounts");
    }
    const yesFraction = BigInt(payouts[market.yesIndex]);
    const noFraction = BigInt(payouts[1 - market.yesIndex]);
    if (yesFraction + noFraction !== SCALE || market.outcomePrices.length !== 2 ||
        units(market.outcomePrices[market.yesIndex]) !== yesFraction ||
        units(market.outcomePrices[1 - market.yesIndex]) !== noFraction) {
      throw new Error("Polymarket payout differs from the market record or is not representable");
    }
    return yesFraction;
  }
}
