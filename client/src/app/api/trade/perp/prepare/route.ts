import { NextResponse } from "next/server";
import { isDemoExecutionAllowed } from "@/server/env";
import { prepareClosePerpTx, prepareOpenPerpTx } from "@/server/tx-builder";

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

    if (body.action === "close") {
      const ownerStr = String(body.owner ?? "");
      const positionStr = String(body.position ?? "");
      if (!ownerStr || !positionStr) {
        return NextResponse.json({ error: "Missing owner or position address" }, { status: 400 });
      }
      const res = await prepareClosePerpTx({ ownerStr, positionStr, executeDemo });
      return NextResponse.json(res);
    }

    const ownerStr = String(body.owner ?? "");
    const marketStr = String(body.market ?? "");
    const side = body.side === "short" ? "short" : "long";
    const collateralUsd = Number(body.collateralUsd ?? 0);
    const sizeUsd = body.sizeUsd ? Number(body.sizeUsd) : undefined;
    const leverage = body.leverage ? Number(body.leverage) : undefined;
    const slippageBps = body.slippageBps ? Number(body.slippageBps) : 200;
    const autoRenew = body.autoRenew !== false;

    const effectiveSize = sizeUsd && sizeUsd > 0 ? sizeUsd : collateralUsd * (leverage ?? 1);
    if (!ownerStr || !marketStr || !Number.isFinite(collateralUsd) || collateralUsd < 10 || effectiveSize <= 0) {
      return NextResponse.json({ error: "Minimum perp collateral is $10.00 USDC" }, { status: 400 });
    }
    const res = await prepareOpenPerpTx({
      ownerStr,
      marketStr,
      side,
      collateralUsd,
      sizeUsd,
      leverage,
      slippageBps,
      autoRenew,
      executeDemo,
    });
    return NextResponse.json(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to prepare perp trade";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
