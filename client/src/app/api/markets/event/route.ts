import { NextResponse } from "next/server";
import { getEventMarketDetail } from "@/server/calder";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const market = searchParams.get("market");
    const data = await getEventMarketDetail(market);
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load prediction market";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
