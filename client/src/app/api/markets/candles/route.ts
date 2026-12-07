import { NextResponse } from "next/server";
import type { CandleInterval } from "@/lib/types";
import { fetchSolCandles } from "@/server/market-data";
import { fetchPolymarketCandles, fetchPolymarketMeta } from "@/server/polymarket";

export const dynamic = "force-dynamic";

const ALLOWED_INTERVALS = new Set<CandleInterval>(["1m", "5m", "15m", "1h", "4h", "1d"]);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") === "event" ? "event" : "perp";
    const intervalRaw = searchParams.get("interval") ?? "1h";
    const interval: CandleInterval = ALLOWED_INTERVALS.has(intervalRaw as CandleInterval)
      ? (intervalRaw as CandleInterval)
      : "1h";

    const limitParam = Number(searchParams.get("limit") ?? "300");
    const limit = Number.isFinite(limitParam) ? Math.min(1000, Math.max(10, Math.floor(limitParam))) : 300;

    if (mode === "event") {
      let tokenId = searchParams.get("tokenId")?.trim() || "";
      const venueMarket = searchParams.get("venueMarket")?.trim() || "";
      if (!tokenId && venueMarket) {
        const meta = await fetchPolymarketMeta(venueMarket);
        tokenId = meta.tokenId;
      }
      const res = await fetchPolymarketCandles(tokenId, interval, Math.max(limit, 600));
      return NextResponse.json({
        candles: res.candles,
        source: res.source,
        interval,
        hasMore: false,
        fetchedAt: Date.now(),
      });
    }

    const coin = (searchParams.get("symbol")?.trim() || "SOL").replace(/[^A-Za-z0-9]/g, "") || "SOL";
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const fromSec = fromParam !== null && Number.isFinite(Number(fromParam)) ? Number(fromParam) : undefined;
    const toSec = toParam !== null && Number.isFinite(Number(toParam)) ? Number(toParam) : undefined;

    const res = await fetchSolCandles(interval, { coin, fromSec, toSec, limit });
    return NextResponse.json({
      candles: res.candles,
      source: res.source,
      interval,
      hasMore: res.hasMore,
      fetchedAt: Date.now(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch candles" },
      { status: 500 },
    );
  }
}
