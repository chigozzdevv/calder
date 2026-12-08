"use client";

import React from "react";
import { useWallet } from "@/components/wallet-provider";
import { LandingHero } from "./hero";
import { MarketExplorer } from "./explorer";

export function LandingClient() {
  const { overview, orders } = useWallet();

  return (
    <div className="flex min-h-0 flex-1 flex-col text-[#F3F4F8]">
      <LandingHero />
      <div className="flex min-h-0 flex-1 flex-col px-14 pb-0 max-[740px]:px-8 max-[430px]:px-6">
        <MarketExplorer overview={overview} orders={orders} />
      </div>
    </div>
  );
}
