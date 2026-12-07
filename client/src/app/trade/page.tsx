import React, { Suspense } from "react";
import { TradingWorkspace } from "@/components/trade/trading-workspace";

export default function TradePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[calc(100vh-5.75rem)] w-full items-center justify-center bg-[#0f0f1b] text-xs text-[#7c7c98]">
          Loading terminal…
        </div>
      }
    >
      <TradingWorkspace />
    </Suspense>
  );
}
