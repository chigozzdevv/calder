"use client";

import React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LogOut, Wallet as WalletIcon, X } from "lucide-react";
import { formatUsd, shortenAddress } from "@/lib/format";
import { useWallet } from "./wallet-provider";

function WalletLogo({ label, icon }: { label: string; icon?: string }) {
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#34344e] bg-[#171725]">
      <WalletIcon className="absolute h-4 w-4 text-[#8A97AA]" aria-hidden="true" />
      {icon && (
        <img
          src={icon}
          alt={`${label} logo`}
          className="relative h-full w-full rounded-[inherit] object-contain p-1.5"
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      )}
    </span>
  );
}

export function WalletButton() {
  const {
    portfolio,
    walletAddress,
    walletKind,
    connecting,
    modalOpen,
    availableBrowserWallets,
    walletDiscoveryComplete,
    setModalOpen,
    connectBrowserWallet,
    disconnect,
  } = useWallet();
  const activeWallet = availableBrowserWallets.find((wallet) => wallet.kind === walletKind);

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

      {modalOpen && createPortal(
        <div
          className="fixed inset-0 z-[100] grid min-h-dvh place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-dialog-title"
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-xl border border-[#323248] bg-[#171725] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#232336] pb-3">
              <h2 id="wallet-dialog-title" className="text-sm font-semibold text-[#F3F5F8]">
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
                  <div className="flex items-center gap-2 text-[11px] text-[#7c7c98]">
                    {activeWallet && <WalletLogo label={activeWallet.label} icon={activeWallet.icon} />}
                    <span>{activeWallet?.label ?? (walletKind?.startsWith("standard:") ? walletKind.slice("standard:".length) : walletKind)}</span>
                  </div>
                  <div className="mt-2 break-all font-mono-num text-xs text-[#F3F4F8]">{walletAddress}</div>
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
                {availableBrowserWallets.length > 0 ? availableBrowserWallets.map((wallet) => (
                    <button
                      key={wallet.kind}
                      type="button"
                      disabled={connecting}
                      onClick={() => void connectBrowserWallet(wallet.kind)}
                      className="flex w-full items-center gap-3 rounded-lg border border-[#282840] bg-[#212036] px-3.5 py-2.5 text-left transition-colors hover:border-[#3b3b5a]"
                    >
                      <WalletLogo label={wallet.label} icon={wallet.icon} />
                      <span className="text-xs font-medium text-[#F3F5F8]">{wallet.label}</span>
                    </button>
                  )) : (
                    <p className="rounded-lg border border-[#282840] bg-[#212036] px-3.5 py-3 text-xs text-[#8A97AA]">
                      {walletDiscoveryComplete ? "No Solana wallet detected" : "Detecting wallets…"}
                    </p>
                  )}
                <p className="pt-1 text-[11px] leading-relaxed text-[#8A97AA]">
                  Calder runs on Solana devnet. Switch your wallet to devnet before trading.
                </p>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
