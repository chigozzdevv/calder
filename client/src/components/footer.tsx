"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useWallet } from "./wallet-provider";
import { explorerAddressUrl, formatUsd } from "@/lib/format";

export function Footer() {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const isTrade = pathname.startsWith("/trade");
  const { overview } = useWallet();
  const network = overview?.network ?? "devnet";
  const programId = overview?.programId ?? "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1";

  return (
    <footer className="sticky bottom-0 z-30 border-t border-[#232336] bg-[#0f0f1b]/95 py-2 text-[11px] text-[#7a7a96] backdrop-blur-md">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${
          isLanding
            ? "px-14 max-[740px]:px-8 max-[430px]:px-6"
            : isTrade
              ? "w-full px-4 sm:px-6"
              : "mx-auto max-w-[1440px] px-4 sm:px-6"
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 font-medium text-[#8A97AA]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            <span>Solana {network}</span>
          </span>
          <span className="hidden text-[#2C3646] sm:inline">|</span>
          <span>
            Market data: <span className="text-[#8A97AA]">Pyth Core &amp; Polymarket</span>
          </span>
          {overview?.rpcEndpointLabel && (
            <>
              <span className="hidden text-[#2C3646] md:inline">|</span>
              <span className="hidden md:inline">
                RPC: <span className="text-[#8A97AA]">{overview.rpcEndpointLabel}</span>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
          {overview && (
            <>
              <span className="hidden sm:inline">
                Vault TVL <strong className="font-medium text-[#F3F5F8]">{formatUsd(overview.stats.vaultTvlUsd)}</strong>
              </span>
              <span className="hidden md:inline">
                Free <strong className="font-medium text-[#10B981]">{formatUsd(overview.stats.freeLiquidityUsd)}</strong>
              </span>
            </>
          )}
          <a
            href={explorerAddressUrl(programId, network)}
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-[#F3F5F8]"
          >
            Program 9aoA…S7m1 ↗
          </a>
        </div>
      </div>
    </footer>
  );
}
