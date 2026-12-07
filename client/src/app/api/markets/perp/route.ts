import { NextResponse } from "next/server";
import type { CandleInterval } from "@/lib/types";
import { getPerpMarketDetail } from "@/server/calder";

export const dynamic = "force-dynamic";

const VALID_INTERVALS = new Set<CandleInterval>(["1m", "5m", "15m", "1h", "4h", "1d"]);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const market = searchParams.get("market");
    const rawInterval = searchParams.get("interval") as CandleInterval | null;
    const interval: CandleInterval = rawInterval && VALID_INTERVALS.has(rawInterval) ? rawInterval : "1h";
    const data = await getPerpMarketDetail(market, interval);
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load perp market";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
