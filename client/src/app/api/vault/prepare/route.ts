import { NextResponse } from "next/server";
import { prepareVaultActionTx } from "@/server/tx-builder";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? "") as
      | "deposit_lp"
      | "request_lp_withdraw"
      | "cancel_lp_withdraw"
      | "deposit_backing"
      | "request_backing_withdraw"
      | "cancel_backing_withdraw";
    const ownerStr = String(body.owner ?? "");
    if (!ownerStr || !action) {
      return NextResponse.json({ error: "Missing owner or vault action" }, { status: 400 });
    }

    const res = await prepareVaultActionTx({
      action,
      ownerStr,
      amountUsd: body.amountUsd ? Number(body.amountUsd) : undefined,
      shares: body.shares ? Number(body.shares) : undefined,
      minAmountUsd: body.minAmountUsd ? Number(body.minAmountUsd) : null,
      appAddressStr: body.appAddress ? String(body.appAddress) : undefined,
      requestAddressStr: body.requestAddress ? String(body.requestAddress) : undefined,
    });
    return NextResponse.json(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to prepare vault transaction";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
