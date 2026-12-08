"use client";

import React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LogOut, Wallet as WalletIcon, X } from "lucide-react";
import { formatUsd, shortenAddress } from "@/lib/format";
import { useWallet } from "./wallet-provider";

function WalletLogo({ label, icon }: { label: string; icon?: string }) {
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-surface">
      <WalletIcon className="absolute h-4 w-4 text-fg-secondary" aria-hidden="true" />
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
            <div className="hidden items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs md:flex">
              <span className="text-fg-muted">USDC</span>
              <span className="font-mono-num font-medium text-fg">
                {formatUsd(portfolio.usdcBalance)}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-md border border-line-strong bg-elevated px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-line-hover"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-long" />
            <span className="font-mono-num">{shortenAddress(walletAddress, 4, 4)}</span>
            <ChevronDown className="h-3.5 w-3.5 text-fg-secondary" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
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
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-xl border border-line-strong bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 id="wallet-dialog-title" className="text-sm font-semibold text-fg">
                {walletAddress ? "Account" : "Connect wallet"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-fg-muted hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {walletAddress ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-line-strong bg-void p-3">
                  <div className="flex items-center gap-2 text-[11px] text-fg-muted">
                    {activeWallet && <WalletLogo label={activeWallet.label} icon={activeWallet.icon} />}
                    <span>{activeWallet?.label ?? (walletKind?.startsWith("standard:") ? walletKind.slice("standard:".length) : walletKind)}</span>
                  </div>
                  <div className="mt-2 break-all font-mono-num text-xs text-fg">{walletAddress}</div>
                  {portfolio && (
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-xs">
                      <div>
                        <div className="text-fg-muted">SOL</div>
                        <div className="font-mono-num font-medium">{portfolio.solBalance.toFixed(3)}</div>
                      </div>
                      <div>
                        <div className="text-fg-muted">USDC</div>
                        <div className="font-mono-num font-medium">{formatUsd(portfolio.usdcBalance)}</div>
                      </div>
                      <div>
                        <div className="text-fg-muted">Vault LP</div>
                        <div className="font-mono-num font-medium">{formatUsd(portfolio.vaultShareValueUsd)}</div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={disconnect}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-short/30 bg-short/10 px-4 py-2 text-xs font-medium text-short transition-colors hover:bg-short/20"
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
                      className="flex w-full items-center gap-3 rounded-lg border border-line-strong bg-elevated px-3.5 py-2.5 text-left transition-colors hover:border-line-hover"
                    >
                      <WalletLogo label={wallet.label} icon={wallet.icon} />
                      <span className="text-xs font-medium text-fg">{wallet.label}</span>
                    </button>
                  )) : (
                    <p className="rounded-lg border border-line-strong bg-elevated px-3.5 py-3 text-xs text-fg-secondary">
                      {walletDiscoveryComplete ? "No Solana wallet detected" : "Detecting wallets…"}
                    </p>
                  )}
                <p className="pt-1 text-[11px] leading-relaxed text-fg-secondary">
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
