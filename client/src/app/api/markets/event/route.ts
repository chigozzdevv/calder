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
    // A wrong or non-matching address is a missing market, not a server fault.
    const missing = /does not exist|has no data|discriminator|Invalid public key|Non-base58/i.test(message);
    return NextResponse.json({ error: missing ? "Market not found" : message }, { status: missing ? 404 : 500 });
  }
}
