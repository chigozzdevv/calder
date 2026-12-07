import type { CandleInterval } from "@/lib/types";
import { getCalderCandleStream } from "@/server/candle-stream";

export const dynamic = "force-dynamic";

const ALLOWED_INTERVALS = new Set<CandleInterval>(["1m", "5m", "15m", "1h", "4h", "1d"]);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const coin = (searchParams.get("symbol")?.trim() || "SOL").replace(/[^A-Za-z0-9]/g, "") || "SOL";
  const intervalRaw = searchParams.get("interval") ?? "1h";
  const interval: CandleInterval = ALLOWED_INTERVALS.has(intervalRaw as CandleInterval)
    ? (intervalRaw as CandleInterval)
    : "1h";

  return getCalderCandleStream().stream(coin, interval, request.signal);
}
