import { NextResponse } from "next/server";
import { broadcastSignedClientTx } from "@/server/tx-builder";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      signedTransactionBase64?: string;
      minContextSlot?: number;
      lastValidBlockHeight?: number;
    };
    if (!body.signedTransactionBase64) {
      return NextResponse.json({ error: "Missing signedTransactionBase64" }, { status: 400 });
    }
    const result = await broadcastSignedClientTx(
      body.signedTransactionBase64,
      body.minContextSlot,
      body.lastValidBlockHeight,
    );
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transaction broadcast failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
