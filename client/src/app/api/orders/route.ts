import { NextResponse } from "next/server";
import { getGlobalOrdersData } from "@/server/calder";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await getGlobalOrdersData();
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load orders";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
