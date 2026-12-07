"use client";

import React from "react";
import { useWallet } from "@/components/wallet-provider";
import { LandingHero } from "./hero";
import { MarketExplorer } from "./explorer";

export function LandingClient() {
  const { overview, orders } = useWallet();

  return (
    <div className="text-[#F3F4F8]">
      <LandingHero />
      <div className="px-14 pb-10 max-[740px]:px-8 max-[430px]:px-6">
        <MarketExplorer overview={overview} orders={orders} />
      </div>
    </div>
  );
}
