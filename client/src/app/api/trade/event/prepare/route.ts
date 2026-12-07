import { NextResponse } from "next/server";
import { isDemoExecutionAllowed } from "@/server/env";
import { prepareBindEventClaimTx, prepareRedeemClaimTx } from "@/server/tx-builder";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const executeDemo = body.executeDemo === true;
    if (executeDemo && !isDemoExecutionAllowed(request)) {
      return NextResponse.json(
        { error: "Server-signed demo execution is restricted to localhost or authorized environments." },
        { status: 403 },
      );
    }

    if (body.action === "redeem") {
      const ownerStr = String(body.owner ?? "");
      const claimStr = String(body.claim ?? "");
      if (!ownerStr || !claimStr) {
        return NextResponse.json({ error: "Missing owner or claim address" }, { status: 400 });
      }
      const res = await prepareRedeemClaimTx({ ownerStr, claimStr, executeDemo });
      return NextResponse.json(res);
    }

    const ownerStr = String(body.owner ?? "");
    const marketStr = String(body.market ?? "");
    const outcome = body.outcome === "no" ? "no" : "yes";
    const sharesUsd = Number(body.sharesUsd ?? 0);
    const slippageBps = body.slippageBps ? Number(body.slippageBps) : 350;

    if (!ownerStr || !marketStr || !Number.isFinite(sharesUsd) || sharesUsd < 0.01) {
      return NextResponse.json({ error: "Minimum prediction claim size is 0.01 shares ($0.01 payout)" }, { status: 400 });
    }
    const res = await prepareBindEventClaimTx({
      ownerStr,
      marketStr,
      outcome,
      sharesUsd,
      slippageBps,
      executeDemo,
    });
    return NextResponse.json(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to prepare event claim";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
