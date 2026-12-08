import { NextResponse } from "next/server";
import { prepareAdjustPerpTx, prepareClosePerpTx, prepareOpenPerpTx } from "@/server/tx-builder";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.action === "close" || body.action === "adjust") {
      const ownerStr = String(body.owner ?? "");
      const positionStr = String(body.position ?? "");
      if (!ownerStr || !positionStr) {
        return NextResponse.json({ error: "Missing owner or position address" }, { status: 400 });
      }
      if (body.action === "adjust") {
        const amountUsd = Number(body.amountUsd ?? 0);
        if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
          return NextResponse.json({ error: "Enter an amount" }, { status: 400 });
        }
        const adjustment = body.adjustment === "remove" ? "remove" : "add";
        return NextResponse.json(await prepareAdjustPerpTx({ ownerStr, positionStr, adjustment, amountUsd }));
      }
      const sizeUsd = body.sizeUsd ? Number(body.sizeUsd) : undefined;
      if (sizeUsd !== undefined && (!Number.isFinite(sizeUsd) || sizeUsd <= 0)) {
        return NextResponse.json({ error: "Enter a size to close" }, { status: 400 });
      }
      const res = await prepareClosePerpTx({ ownerStr, positionStr, sizeUsd });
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
    });
    return NextResponse.json(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to prepare perp trade";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
