"use client";

import React from "react";
import { ChevronDown, LogOut, Wallet as WalletIcon, X } from "lucide-react";
import { formatUsd, shortenAddress } from "@/lib/format";
import { useWallet } from "./wallet-provider";

export function WalletButton() {
  const {
    overview,
    portfolio,
    walletAddress,
    walletKind,
    connecting,
    modalOpen,
    availableBrowserWallets,
    setModalOpen,
    connectBrowserWallet,
    connectDemoWallet,
    disconnect,
  } = useWallet();

  return (
    <>
      {walletAddress ? (
        <div className="flex items-center gap-2">
          {portfolio && (
            <div className="hidden items-center gap-1.5 rounded-md border border-[#2a2a42] bg-[#171725] px-2.5 py-1.5 text-xs md:flex">
              <span className="text-[#637082]">USDC</span>
              <span className="font-mono-num font-medium text-[#F3F5F8]">
                {formatUsd(portfolio.usdcBalance)}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-md border border-[#34344e] bg-[#212036] px-3 py-1.5 text-xs font-medium text-[#F3F4F8] transition-colors hover:border-[#49486c]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            <span className="font-mono-num">{shortenAddress(walletAddress, 4, 4)}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#8A97AA]" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-md bg-[#EA6A32] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#F27B47]"
        >
          <WalletIcon className="h-3.5 w-3.5" />
          <span>Connect wallet</span>
        </button>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#323248] bg-[#171725] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#232336] pb-3">
              <h2 className="text-sm font-semibold text-[#F3F5F8]">
                {walletAddress ? "Account" : "Connect wallet"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-[#637082] hover:text-[#F3F5F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {walletAddress ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-[#252538] bg-[#0f0f1b] p-3">
                  <div className="text-[11px] text-[#7c7c98]">
                    {walletKind === "demo" ? "Devnet demo keypair" : walletKind}
                  </div>
                  <div className="mt-1 break-all font-mono-num text-xs text-[#F3F4F8]">{walletAddress}</div>
                  {portfolio && (
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#232336] pt-3 text-xs">
                      <div>
                        <div className="text-[#637082]">SOL</div>
                        <div className="font-mono-num font-medium">{portfolio.solBalance.toFixed(3)}</div>
                      </div>
                      <div>
                        <div className="text-[#637082]">USDC</div>
                        <div className="font-mono-num font-medium">{formatUsd(portfolio.usdcBalance)}</div>
                      </div>
                      <div>
                        <div className="text-[#637082]">Vault LP</div>
                        <div className="font-mono-num font-medium">{formatUsd(portfolio.vaultShareValueUsd)}</div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={disconnect}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-4 py-2 text-xs font-medium text-[#F43F5E] transition-colors hover:bg-[#F43F5E]/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                {(["phantom", "solflare", "backpack"] as const).map((kind) => {
                  const detected = availableBrowserWallets.some((w) => w.kind === kind);
                  const title = kind.charAt(0).toUpperCase() + kind.slice(1);
                  return (
                    <button
                      key={kind}
                      type="button"
                      disabled={connecting}
                      onClick={() => void connectBrowserWallet(kind)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#282840] bg-[#212036] px-3.5 py-2.5 text-left transition-colors hover:border-[#3b3b5a]"
                    >
                      <span className="text-xs font-medium text-[#F3F5F8]">{title}</span>
                      <span className={`text-[11px] ${detected ? "text-[#10B981]" : "text-[#637082]"}`}>
                        {detected ? "Detected" : "Not detected"}
                      </span>
                    </button>
                  );
                })}

                {overview?.demoEnabled && overview.demoWalletPubkey && (
                  <button
                    type="button"
                    onClick={() => void connectDemoWallet()}
                    className="mt-2 flex w-full items-center justify-between rounded-lg border border-[#EA6A32]/35 bg-[#EA6A32]/10 px-3.5 py-2.5 text-left transition-colors hover:bg-[#EA6A32]/18"
                  >
                    <div>
                      <div className="text-xs font-medium text-[#F3F5F8]">Devnet demo wallet</div>
                      <div className="font-mono-num text-[11px] text-[#8A97AA]">
                        {shortenAddress(overview.demoWalletPubkey, 6, 6)}
                      </div>
                    </div>
                    <span className="text-xs font-medium text-[#EA6A32]">Use →</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
