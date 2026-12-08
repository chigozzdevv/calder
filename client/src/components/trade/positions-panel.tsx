"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  explorerTxUrl,
  explorerAddressUrl,
  formatDateTime,
  formatPrice,
  formatRelativeTime,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import { useWallet } from "@/components/wallet-provider";

export function PositionsPanel({ onActionComplete }: { onActionComplete: () => Promise<void> }) {
  const { overview, portfolio, walletAddress, executePreparedTx, pushToast, setModalOpen } = useWallet();
  const [tab, setTab] = useState<"positions" | "claims" | "activity">("positions");
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleClosePosition = async (positionAddress: string) => {
    if (!walletAddress) return;
    setBusyId(positionAddress);
    try {
      await executePreparedTx(
        fetch("/api/trade/perp/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "close",
            owner: walletAddress,
            position: positionAddress,
          }),
        }),
      );
      await onActionComplete();
    } catch (error) {
      pushToast({
        kind: "error",
        title: "Failed to close position",
        detail: error instanceof Error ? error.message : "Transaction error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRedeemClaim = async (claimAddress: string) => {
    if (!walletAddress) return;
    setBusyId(claimAddress);
    try {
      await executePreparedTx(
        fetch("/api/trade/event/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "redeem",
            owner: walletAddress,
            claim: claimAddress,
          }),
        }),
      );
      await onActionComplete();
    } catch (error) {
      pushToast({
        kind: "error",
        title: "Redeem failed",
        detail: error instanceof Error ? error.message : "Transaction error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const positions = portfolio?.positions ?? [];
  const claims = portfolio?.claims ?? [];
  const activity = portfolio?.recentActivity ?? [];

  return (
    <div className="bg-[#0f0f1b]">
      <div className="flex h-11 items-center border-b border-white/[0.07] px-4">
        <div className="flex h-full items-center gap-6 text-xs">
          {(
            [
              { id: "positions", label: "Positions", count: positions.length },
              { id: "claims", label: "Claims", count: claims.length },
              { id: "activity", label: "Activity", count: activity.length },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex h-full items-center gap-1.5 font-medium transition-colors ${
                tab === item.id
                  ? "text-[#F3F5F8] after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-[#F3F5F8]"
                  : "text-[#8A97AA] hover:text-[#F3F5F8]"
              }`}
            >
              <span>{item.label}</span>
              {walletAddress && <span className="text-[11px] text-[#637082]">({item.count})</span>}
            </button>
          ))}
        </div>
      </div>

      {!walletAddress ? (
        <div className="px-4 py-10 text-center text-xs text-[#637082]">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="font-medium text-[#F3F5F8] underline decoration-white/30 underline-offset-4 transition-colors hover:text-[#EA6A32] hover:decoration-[#EA6A32]"
          >
            Connect wallet
          </button>{" "}
          to see {tab}.
        </div>
      ) : !portfolio ? (
        <div className="px-4 py-10 text-center text-xs text-[#637082]">Loading {tab}…</div>
      ) : tab === "positions" ? (
        <>
          {positions.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[#637082]">No open positions.</div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-semibold uppercase tracking-[0.05em] text-[#637082]">
                  <th className="px-4 py-2.5">Side / Size</th>
                  <th className="px-4 py-2.5 text-right">Collateral</th>
                  <th className="px-4 py-2.5 text-right">Entry → Mark</th>
                  <th className="px-4 py-2.5 text-right">Liq / Cap</th>
                  <th className="px-4 py-2.5 text-right">PnL</th>
                  <th className="px-4 py-2.5 text-right">Borrow</th>
                  <th className="px-4 py-2.5 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {positions.map((pos) => (
                  <tr key={pos.address} className="transition-colors hover:bg-white/[0.025]">
                    <td className="px-4 py-3">
                      <span
                        className={`mr-2 text-[11px] font-semibold uppercase ${
                          pos.side === "long" ? "text-[#26A69A]" : "text-[#EF5350]"
                        }`}
                      >
                        {pos.side}
                      </span>
                      <span className="font-medium text-[#F3F5F8]">{formatUsd(pos.sizeUsd)}</span>
                      <a
                        href={pos.txSignature
                          ? explorerTxUrl(pos.txSignature, overview?.network)
                          : explorerAddressUrl(pos.address, overview?.network)}
                        target="_blank"
                        rel="noreferrer"
                        title={pos.txSignature ? "View position transaction on Explorer" : "View position account on Explorer"}
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#637082] transition-colors hover:text-[#F3F5F8]"
                      >
                        <span>{pos.txSignature ? shortenAddress(pos.txSignature, 5, 5) : shortenAddress(pos.address, 5, 5)}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-right text-[#F3F5F8]">{formatUsd(pos.collateralUsd)}</td>
                    <td className="px-4 py-3 text-right text-[#F3F5F8]">
                      {formatPrice(pos.entryPrice, "perp")} → {formatPrice(pos.markPrice, "perp")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-[#EF5350]">{formatPrice(pos.liquidationPrice, "perp")}</span>
                      <span className="mx-1 text-[#637082]">/</span>
                      <span className="text-[#26A69A]">{formatPrice(pos.capPrice, "perp")}</span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium ${
                        pos.unrealizedPnlUsd >= 0 ? "text-[#26A69A]" : "text-[#EF5350]"
                      }`}
                    >
                      {formatUsd(pos.unrealizedPnlUsd, { signed: true })}
                    </td>
                    <td className="px-4 py-3 text-right text-[#8A97AA]">{formatUsd(pos.borrowOwedUsd)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={busyId === pos.address}
                        onClick={() => void handleClosePosition(pos.address)}
                        className="rounded border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-[#F3F5F8] transition-colors hover:border-[#EA6A32] hover:text-[#EA6A32] disabled:opacity-50"
                      >
                        {busyId === pos.address ? "Closing…" : "Close"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      ) : tab === "claims" ? (
        claims.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[#637082]">No bound prediction claims.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-semibold uppercase tracking-[0.05em] text-[#637082]">
                  <th className="px-4 py-2.5">Claim</th>
                  <th className="px-4 py-2.5 text-right">Shares</th>
                  <th className="px-4 py-2.5 text-right">Cost</th>
                  <th className="px-4 py-2.5 text-right">Value</th>
                  <th className="px-4 py-2.5 text-right">Phase</th>
                  <th className="px-4 py-2.5 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {claims.map((claim) => (
                  <tr key={claim.address} className="transition-colors hover:bg-white/[0.025]">
                    <td className="px-4 py-3">
                      <span
                        className={`mr-2 text-[11px] font-semibold uppercase ${
                          claim.outcome === "yes" ? "text-[#26A69A]" : "text-[#EF5350]"
                        }`}
                      >
                        {claim.outcome}
                      </span>
                      <span className="font-medium text-[#F3F5F8]">{claim.question}</span>
                      <div className="text-[10px] text-[#637082]">{formatDateTime(claim.openedAt)}</div>
                    </td>
                    <td className="px-4 py-3 text-right text-[#F3F5F8]">{formatUsd(claim.sharesUsd)}</td>
                    <td className="px-4 py-3 text-right text-[#8A97AA]">{formatUsd(claim.costUsd)}</td>
                    <td className="px-4 py-3 text-right text-[#26A69A]">{formatUsd(claim.markValueUsd)}</td>
                    <td className="px-4 py-3 text-right uppercase text-[#8A97AA]">{claim.phase}</td>
                    <td className="px-4 py-3 text-right">
                      {claim.redeemable ? (
                        <button
                          type="button"
                          disabled={busyId === claim.address}
                          onClick={() => void handleRedeemClaim(claim.address)}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                            claim.payoutUsd > 0
                              ? "bg-[#26A69A] text-[#051513] hover:bg-[#31B8AC]"
                              : "border border-white/15 text-[#D8E0EB] hover:bg-white/[0.06]"
                          }`}
                        >
                          {busyId === claim.address
                            ? "Submitting…"
                            : claim.payoutUsd > 0
                              ? `Redeem ${formatUsd(claim.payoutUsd)}`
                              : "Close"}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#637082]">Awaiting result</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : activity.length === 0 ? (
        <div className="px-4 py-10 text-center text-xs text-[#637082]">No recent wallet activity.</div>
      ) : (
        <div className="divide-y divide-white/[0.05]">
          {activity.map((item) => (
            <div
              key={item.signature}
              className="flex items-center justify-between px-4 py-3 text-xs tabular-nums transition-colors hover:bg-white/[0.025]"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.status === "confirmed" ? "bg-[#26A69A]" : "bg-[#EF5350]"
                  }`}
                />
                <div>
                  <div className="font-medium text-[#F3F5F8]">{shortenAddress(item.signature, 8, 8)}</div>
                  <div className="text-[11px] text-[#637082]">
                    Slot {item.slot.toLocaleString("en-US")} ·{" "}
                    {item.blockTime ? formatRelativeTime(item.blockTime) : "—"} · {item.status}
                  </div>
                </div>
              </div>
              <a
                href={explorerTxUrl(item.signature, overview?.network)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[11px] text-[#8A97AA] hover:text-[#F3F5F8]"
              >
                <span>Explorer</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
