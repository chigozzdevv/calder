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
import { api } from "@/lib/api";

export function PositionsPanel({ onActionComplete }: { onActionComplete: () => Promise<void> }) {
  const { overview, portfolio, walletAddress, executePreparedTx, pushToast, setModalOpen } = useWallet();
  const [tab, setTab] = useState<"positions" | "claims" | "activity">("positions");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [managing, setManaging] = useState<string | null>(null);

  const submit = async (id: string, path: string, body: Record<string, unknown>, failure: string) => {
    if (!walletAddress) return false;
    setBusyId(id);
    try {
      await executePreparedTx(
        fetch(api(path), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ owner: walletAddress, ...body }),
        }),
      );
      await onActionComplete();
      return true;
    } catch (error) {
      pushToast({ kind: "error", title: failure, detail: error instanceof Error ? error.message : "Transaction error" });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleClosePosition = (position: string) =>
    void submit(position, "/api/trade/perp/prepare", { action: "close", position }, "Close failed");

  const handleRedeemClaim = (claim: string) =>
    void submit(claim, "/api/trade/event/prepare", { action: "redeem", claim }, "Redeem failed");

  const handlePositionAction = async (position: string, action: PositionAction, amount: number) => {
    const body =
      action === "reduce"
        ? { action: "close", position, sizeUsd: amount }
        : { action: "adjust", position, adjustment: action, amountUsd: amount };
    const failure = action === "reduce" ? "Reduce failed" : action === "add" ? "Add margin failed" : "Remove margin failed";
    if (await submit(position, "/api/trade/perp/prepare", body, failure)) setManaging(null);
  };

  const handleSellClaim = async (claim: string, shares: number, all: boolean) => {
    const body = all ? { action: "sell", claim } : { action: "sell", claim, sharesUsd: shares };
    if (await submit(claim, "/api/trade/event/prepare", body, "Sell failed")) setManaging(null);
  };

  const positions = portfolio?.positions ?? [];
  const claims = portfolio?.claims ?? [];
  const activity = portfolio?.recentActivity ?? [];

  return (
    <div className="bg-void">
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
                  ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-fg"
                  : "text-fg-secondary hover:text-fg"
              }`}
            >
              <span>{item.label}</span>
              {walletAddress && <span className="text-[11px] text-fg-muted">({item.count})</span>}
            </button>
          ))}
        </div>
      </div>

      {!walletAddress ? (
        <div className="px-4 py-10 text-center text-xs text-fg-muted">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="font-medium text-fg underline decoration-white/30 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
          >
            Connect wallet
          </button>{" "}
          to see {tab}.
        </div>
      ) : !portfolio ? (
        <div className="px-4 py-10 text-center text-xs text-fg-muted">Loading {tab}…</div>
      ) : tab === "positions" ? (
        <>
          {positions.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-fg-muted">No open positions.</div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-semibold uppercase tracking-[0.05em] text-fg-muted">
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
                  <React.Fragment key={pos.address}>
                  <tr className="transition-colors hover:bg-white/[0.025]">
                    <td className="px-4 py-3">
                      <span
                        className={`mr-2 text-[11px] font-semibold uppercase ${
                          pos.side === "long" ? "text-long" : "text-short"
                        }`}
                      >
                        {pos.side}
                      </span>
                      <span className="font-medium text-fg">{formatUsd(pos.sizeUsd)}</span>
                      <a
                        href={pos.txSignature
                          ? explorerTxUrl(pos.txSignature, overview?.network)
                          : explorerAddressUrl(pos.address, overview?.network)}
                        target="_blank"
                        rel="noreferrer"
                        title={pos.txSignature ? "View position transaction on Explorer" : "View position account on Explorer"}
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-fg-muted transition-colors hover:text-fg"
                      >
                        <span>{pos.txSignature ? shortenAddress(pos.txSignature, 5, 5) : shortenAddress(pos.address, 5, 5)}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-right text-fg">{formatUsd(pos.collateralUsd)}</td>
                    <td className="px-4 py-3 text-right text-fg">
                      {formatPrice(pos.entryPrice, "perp")} → {formatPrice(pos.markPrice, "perp")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-short">{formatPrice(pos.liquidationPrice, "perp")}</span>
                      <span className="mx-1 text-fg-muted">/</span>
                      <span className="text-long">{formatPrice(pos.capPrice, "perp")}</span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium ${
                        pos.unrealizedPnlUsd >= 0 ? "text-long" : "text-short"
                      }`}
                    >
                      {formatUsd(pos.unrealizedPnlUsd, { signed: true })}
                    </td>
                    <td className="px-4 py-3 text-right text-fg-secondary">{formatUsd(pos.borrowOwedUsd)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === pos.address}
                          onClick={() => setManaging(managing === pos.address ? null : pos.address)}
                          className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                            managing === pos.address
                              ? "border-white/30 bg-white/[0.06] text-fg"
                              : "border-white/[0.12] text-fg-soft hover:border-white/30 hover:text-fg"
                          }`}
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          disabled={busyId === pos.address}
                          onClick={() => handleClosePosition(pos.address)}
                          className="rounded border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
                        >
                          {busyId === pos.address && managing !== pos.address ? "Closing…" : "Close"}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {managing === pos.address && (
                    <tr className="bg-white/[0.02]">
                      <td colSpan={7} className="px-4 py-3">
                        <PositionManager
                          sizeUsd={pos.sizeUsd}
                          collateralUsd={pos.collateralUsd}
                          walletUsd={portfolio.usdcBalance}
                          busy={busyId === pos.address}
                          onSubmit={(action, amount) => void handlePositionAction(pos.address, action, amount)}
                        />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      ) : tab === "claims" ? (
        claims.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-fg-muted">No bound prediction claims.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-semibold uppercase tracking-[0.05em] text-fg-muted">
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
                  <React.Fragment key={claim.address}>
                  <tr className="transition-colors hover:bg-white/[0.025]">
                    <td className="px-4 py-3">
                      <span
                        className={`mr-2 text-[11px] font-semibold uppercase ${
                          claim.outcome === "yes" ? "text-long" : "text-short"
                        }`}
                      >
                        {claim.outcome}
                      </span>
                      <span className="font-medium text-fg">{claim.question}</span>
                      <div className="text-[10px] text-fg-muted">{formatDateTime(claim.openedAt)}</div>
                    </td>
                    <td className="px-4 py-3 text-right text-fg">{formatUsd(claim.sharesUsd)}</td>
                    <td className="px-4 py-3 text-right text-fg-secondary">{formatUsd(claim.costUsd)}</td>
                    <td className="px-4 py-3 text-right text-long">{formatUsd(claim.markValueUsd)}</td>
                    <td className="px-4 py-3 text-right uppercase text-fg-secondary">{claim.phase}</td>
                    <td className="px-4 py-3 text-right">
                      {claim.redeemable ? (
                        <button
                          type="button"
                          disabled={busyId === claim.address}
                          onClick={() => void handleRedeemClaim(claim.address)}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                            claim.payoutUsd > 0
                              ? "bg-long text-[#051513] hover:bg-[#31B8AC]"
                              : "border border-white/15 text-fg-soft hover:bg-white/[0.06]"
                          }`}
                        >
                          {busyId === claim.address
                            ? "Submitting…"
                            : claim.payoutUsd > 0
                              ? `Redeem ${formatUsd(claim.payoutUsd)}`
                              : "Close"}
                        </button>
                      ) : claim.sellable ? (
                        <button
                          type="button"
                          disabled={busyId === claim.address}
                          onClick={() => setManaging(managing === claim.address ? null : claim.address)}
                          className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                            managing === claim.address
                              ? "border-white/30 bg-white/[0.06] text-fg"
                              : "border-white/[0.12] text-fg hover:border-accent hover:text-accent"
                          }`}
                        >
                          Sell
                        </button>
                      ) : (
                        <span className="text-[11px] text-fg-muted">
                          {claim.phase === "listed" && Date.now() / 1000 < claim.closesAt ? "Quote unavailable" : "Awaiting result"}
                        </span>
                      )}
                    </td>
                  </tr>
                  {managing === claim.address && claim.sellable && (
                    <tr className="bg-white/[0.02]">
                      <td colSpan={6} className="px-4 py-3">
                        <ClaimSeller
                          sharesUsd={claim.sharesUsd}
                          unitValue={claim.sharesUsd > 0 ? claim.markValueUsd / claim.sharesUsd : 0}
                          busy={busyId === claim.address}
                          onSubmit={(shares, all) => void handleSellClaim(claim.address, shares, all)}
                        />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : activity.length === 0 ? (
        <div className="px-4 py-10 text-center text-xs text-fg-muted">No recent wallet activity.</div>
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
                    item.status === "confirmed" ? "bg-long" : "bg-short"
                  }`}
                />
                <div>
                  <div className="font-medium text-fg">{shortenAddress(item.signature, 8, 8)}</div>
                  <div className="text-[11px] text-fg-muted">
                    Slot {item.slot.toLocaleString("en-US")} ·{" "}
                    {item.blockTime ? formatRelativeTime(item.blockTime) : "—"} · {item.status}
                  </div>
                </div>
              </div>
              <a
                href={explorerTxUrl(item.signature, overview?.network)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[11px] text-fg-secondary hover:text-fg"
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

type PositionAction = "add" | "remove" | "reduce";

const POSITION_ACTIONS: { id: PositionAction; label: string }[] = [
  { id: "add", label: "Add margin" },
  { id: "remove", label: "Remove margin" },
  { id: "reduce", label: "Reduce size" },
];

function AmountField({ value, onChange, unit }: { value: string; onChange: (value: string) => void; unit: string }) {
  return (
    <label className="flex h-8 w-40 items-center rounded border border-white/[0.12] bg-black/20 px-2.5 focus-within:border-white/30">
      <input
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^0-9.]/g, ""))}
        placeholder="0.00"
        className="w-full bg-transparent text-xs text-fg outline-none placeholder:text-[#4A5568]"
      />
      <span className="text-[10px] font-medium text-fg-muted">{unit}</span>
    </label>
  );
}

function PositionManager({
  sizeUsd,
  collateralUsd,
  walletUsd,
  busy,
  onSubmit,
}: {
  sizeUsd: number;
  collateralUsd: number;
  walletUsd: number;
  busy: boolean;
  onSubmit: (action: PositionAction, amount: number) => void;
}) {
  const [action, setAction] = useState<PositionAction>("add");
  const [input, setInput] = useState("");
  const amount = Number(input);
  const limit = action === "add" ? walletUsd : action === "remove" ? collateralUsd : sizeUsd;
  const block = !(amount > 0)
    ? "Enter an amount"
    : action === "add" && amount > walletUsd + 1e-9
      ? "Not enough USDC"
      : action === "remove" && amount >= collateralUsd
        ? "Leave some margin, or close the position"
        : action === "reduce" && amount >= sizeUsd
          ? "Use Close to exit the whole position"
          : null;
  const after =
    action === "add"
      ? `Margin ${formatUsd(collateralUsd)} → ${formatUsd(collateralUsd + (amount || 0))}`
      : action === "remove"
        ? `Margin ${formatUsd(collateralUsd)} → ${formatUsd(Math.max(0, collateralUsd - (amount || 0)))}`
        : `Size ${formatUsd(sizeUsd)} → ${formatUsd(Math.max(0, sizeUsd - (amount || 0)))}`;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex rounded border border-white/[0.08] p-0.5">
        {POSITION_ACTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setAction(item.id);
              setInput("");
            }}
            className={`rounded-[3px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
              action === item.id ? "bg-white/[0.08] text-fg" : "text-fg-secondary hover:text-fg"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <AmountField value={input} onChange={setInput} unit="USDC" />
      <button
        type="button"
        onClick={() => setInput(String(Math.floor(limit * (action === "add" ? 1 : 0.5) * 100) / 100))}
        className="text-[11px] text-fg-secondary underline-offset-4 hover:text-fg hover:underline"
      >
        {action === "add" ? "Max" : "Half"}
      </button>
      <span className="text-[11px] text-fg-secondary">{after}</span>
      <button
        type="button"
        disabled={busy || Boolean(block)}
        onClick={() => onSubmit(action, amount)}
        className="ml-auto rounded bg-accent px-3 py-1.5 text-[11px] font-semibold text-[#160a04] transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-fg-muted"
      >
        {busy ? "Submitting…" : block ?? POSITION_ACTIONS.find((item) => item.id === action)?.label}
      </button>
    </div>
  );
}

function ClaimSeller({
  sharesUsd,
  unitValue,
  busy,
  onSubmit,
}: {
  sharesUsd: number;
  unitValue: number;
  busy: boolean;
  onSubmit: (shares: number, all: boolean) => void;
}) {
  const [input, setInput] = useState(String(sharesUsd));
  const shares = Number(input);
  const all = Math.abs(shares - sharesUsd) < 1e-9;
  const block = !(shares > 0) ? "Enter shares" : shares > sharesUsd + 1e-9 ? "More than you hold" : null;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[11px] text-fg-secondary">Shares to sell</span>
      <AmountField value={input} onChange={setInput} unit="SHARES" />
      <button
        type="button"
        onClick={() => setInput(String(sharesUsd))}
        className="text-[11px] text-fg-secondary underline-offset-4 hover:text-fg hover:underline"
      >
        All
      </button>
      <span className="text-[11px] text-fg-secondary">Est. {formatUsd((shares || 0) * unitValue)} before fees</span>
      <button
        type="button"
        disabled={busy || Boolean(block)}
        onClick={() => onSubmit(shares, all)}
        className="ml-auto rounded bg-accent px-3 py-1.5 text-[11px] font-semibold text-[#160a04] transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-fg-muted"
      >
        {busy ? "Submitting…" : block ?? (all ? "Sell all" : `Sell ${shares} shares`)}
      </button>
    </div>
  );
}
