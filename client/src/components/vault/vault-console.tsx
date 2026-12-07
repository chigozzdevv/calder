"use client";

import React, { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { XCircle } from "lucide-react";
import {
  formatBps,
  formatDateTime,
  formatPercent,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import { useWallet } from "@/components/wallet-provider";
import { Select } from "@/components/ui/select";

export function VaultConsole() {
  const searchParams = useSearchParams();
  const initialAppAddress = searchParams.get("app") ?? undefined;
  const { overview, portfolio, walletAddress, walletKind, setModalOpen, executePreparedTx, pushToast } = useWallet();

  const apps = overview?.apps ?? [];
  const stats = overview?.stats;

  const [poolTab, setPoolTab] = useState<"lp" | "backing">(initialAppAddress ? "backing" : "lp");
  const [actionMode, setActionMode] = useState<"deposit" | "withdraw">("deposit");
  const [amountInput, setAmountInput] = useState("10");
  const [selectedApp, setSelectedApp] = useState(initialAppAddress ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialAppAddress && apps.some((a) => a.address === initialAppAddress)) {
      setSelectedApp(initialAppAddress);
      setPoolTab("backing");
    } else if (!selectedApp && apps[0]) {
      setSelectedApp(apps[0].address);
    }
  }, [apps, initialAppAddress, selectedApp]);

  const numericAmount = Number(amountInput) || 0;
  const sharePrice = stats && stats.sharePriceUsd > 0 ? stats.sharePriceUsd : 1;
  const estShares = numericAmount / sharePrice;
  const selectedAppObj = apps.find((a) => a.address === selectedApp) ?? apps[0];

  const handleSubmit = async () => {
    if (!walletAddress) {
      setModalOpen(true);
      return;
    }
    if (numericAmount <= 0) {
      pushToast({ kind: "error", title: "Enter a positive amount" });
      return;
    }
    setBusy(true);
    try {
      const action =
        poolTab === "lp"
          ? actionMode === "deposit"
            ? "deposit_lp"
            : "request_lp_withdraw"
          : actionMode === "deposit"
            ? "deposit_backing"
            : "request_backing_withdraw";

      await executePreparedTx(
        fetch("/api/vault/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            owner: walletAddress,
            amountUsd: actionMode === "deposit" ? numericAmount : undefined,
            shares: actionMode === "withdraw" ? numericAmount : undefined,
            appAddress: poolTab === "backing" ? selectedAppObj?.address : undefined,
            executeDemo: walletKind === "demo",
          }),
        }),
      );
    } catch (error) {
      pushToast({
        kind: "error",
        title: "Vault transaction failed",
        detail: error instanceof Error ? error.message : "Transaction error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelWithdrawal = async (kind: "vault" | "backing", requestAddress: string, pool: string) => {
    if (!walletAddress) return;
    setBusy(true);
    try {
      const appMatch = apps.find((a) => a.backingAddress === pool)?.address;
      await executePreparedTx(
        fetch("/api/vault/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: kind === "vault" ? "cancel_lp_withdraw" : "cancel_backing_withdraw",
            owner: walletAddress,
            requestAddress,
            appAddress: appMatch,
            executeDemo: walletKind === "demo",
          }),
        }),
      );
    } catch (error) {
      pushToast({
        kind: "error",
        title: "Cancel failed",
        detail: error instanceof Error ? error.message : "Transaction error",
      });
    } finally {
      setBusy(false);
    }
  };

  const userBackingBalance =
    portfolio?.backingTokens.find((b) => b.appAddress === selectedAppObj?.address)?.balance ?? 0;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#232336] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-medium tracking-[-0.02em] text-[#F3F5F8] sm:text-3xl">
            Provide Liquidity
          </h1>
          <p className="mt-1 text-sm text-[#8A97AA]">
            Deposit USDC into the Shared Vault or post first-loss backing for registered apps.
          </p>
        </div>

        <div className="flex gap-6 font-mono-num text-xs">
          <div>
            <span className="text-[#637082]">Vault </span>
            <span className="text-[#F3F5F8]">
              {overview ? shortenAddress(overview.vault.address, 5, 5) : "—"}
            </span>
          </div>
          <div>
            <span className="text-[#637082]">Wallet USDC </span>
            <span className="text-[#F3F5F8]">{portfolio ? formatUsd(portfolio.usdcBalance) : "—"}</span>
          </div>
        </div>
      </div>

      <div className="grid divide-y divide-[#232336] rounded-lg border border-[#252538] bg-[#171725] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-4">
          <div className="text-xs text-[#637082]">Shared Vault TVL</div>
          <div className="mt-1 font-mono-num text-2xl font-medium text-[#F3F5F8]">
            {stats ? formatUsd(stats.vaultTvlUsd) : "—"}
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] text-[#8A97AA]">
            {stats ? `LP Capital ${formatUsd(stats.lpCapitalUsd)}` : "Loading"}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#637082]">Reserved Payouts</div>
          <div className="mt-1 font-mono-num text-2xl font-medium text-[#F3F5F8]">
            {stats ? formatUsd(stats.underwrittenExposureUsd) : "—"}
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] text-[#8A97AA]">
            {stats
              ? `Perps ${formatUsd(stats.positionsWorstCaseUsd)} · Events ${formatUsd(stats.sharedReserveLockedUsd)}`
              : "—"}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#637082]">Free Liquidity</div>
          <div className="mt-1 font-mono-num text-2xl font-medium text-[#10B981]">
            {stats ? formatUsd(stats.freeLiquidityUsd) : "—"}
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] text-[#8A97AA]">
            {stats ? `${formatPercent(stats.utilizationPct)} utilized` : "—"}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#637082]">Share Price / Borrow APR</div>
          <div className="mt-1 font-mono-num text-2xl font-medium text-[#F3F5F8]">
            {stats ? formatUsd(sharePrice, { decimals: 4 }) : "—"}
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] text-[#EA6A32]">
            {stats ? `${formatPercent(stats.borrowAprPct)} APR` : "—"}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#252538] bg-[#171725] p-5 lg:col-span-5">
          <div className="grid grid-cols-2 border-b border-[#232336] text-xs">
            <button
              type="button"
              onClick={() => setPoolTab("lp")}
              className={`border-b-2 pb-2.5 font-medium transition-colors ${
                poolTab === "lp" ? "border-[#EA6A32] text-[#F3F5F8]" : "border-transparent text-[#8A97AA]"
              }`}
            >
              Shared Vault LP
            </button>
            <button
              type="button"
              onClick={() => setPoolTab("backing")}
              className={`border-b-2 pb-2.5 font-medium transition-colors ${
                poolTab === "backing" ? "border-[#EA6A32] text-[#F3F5F8]" : "border-transparent text-[#8A97AA]"
              }`}
            >
              App Backing
            </button>
          </div>

          <div className="mt-4 flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => setActionMode("deposit")}
              className={`rounded-md border px-3 py-1.5 font-medium ${
                actionMode === "deposit"
                  ? "border-[#10B981]/35 bg-[#10B981]/15 text-[#10B981]"
                  : "border-[#2a2a42] text-[#9c9cb4]"
              }`}
            >
              Deposit
            </button>
            <button
              type="button"
              onClick={() => setActionMode("withdraw")}
              className={`rounded-md border px-3 py-1.5 font-medium ${
                actionMode === "withdraw"
                  ? "border-[#EA6A32]/35 bg-[#EA6A32]/15 text-[#EA6A32]"
                  : "border-[#2a2a42] text-[#9c9cb4]"
              }`}
            >
              Queue withdraw
            </button>
          </div>

          <div className="mt-4 space-y-4">
            {poolTab === "backing" && (
              <div>
                <label className="mb-1.5 block text-xs text-[#8A97AA]">App</label>
                <Select
                  ariaLabel="Select App"
                  value={selectedAppObj?.address ?? ""}
                  onChange={setSelectedApp}
                  options={apps.map((app) => ({
                    value: app.address,
                    label: `#${app.id} · ${app.name} (${formatUsd(app.backingUsd)})`,
                  }))}
                  wrapperClassName="w-full"
                  className="w-full rounded-md border border-[#2d2d45] bg-[#0a0a14] text-xs text-[#F3F4F8] hover:border-[#3e3e5c]"
                />
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-[#8A97AA]">
                  {actionMode === "deposit"
                    ? "Amount (USDC)"
                    : poolTab === "lp"
                      ? "Vault shares"
                      : "Backing tokens"}
                </span>
                <span className="font-mono-num text-[11px] text-[#637082]">
                  {actionMode === "deposit"
                    ? portfolio
                      ? formatUsd(portfolio.usdcBalance)
                      : "—"
                    : poolTab === "lp"
                      ? `${(portfolio?.vaultShares ?? 0).toFixed(4)} shares`
                      : `${userBackingBalance.toFixed(4)} tokens`}
                </span>
              </div>
              <input
                type="number"
                min="0"
                step="0.5"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-md border border-[#2d2d45] bg-[#0a0a14] px-3 py-2 font-mono-num text-sm font-medium text-[#F3F4F8] outline-none focus:border-[#EA6A32]/75"
              />
              <div className="mt-1.5 grid grid-cols-4 gap-1.5 font-mono-num text-[11px]">
                {["5", "10", "25", "100"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(preset)}
                    className="rounded border border-[#2a2a42] bg-[#212036] py-1 text-[#9c9cb4] hover:text-[#F3F4F8]"
                  >
                    {actionMode === "deposit" ? `$${preset}` : preset}
                  </button>
                ))}
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-y-2 border-t border-[#232336] pt-3 text-xs">
              {poolTab === "lp" ? (
                <>
                  <dt className="text-[#637082]">Your shares</dt>
                  <dd className="text-right font-mono-num text-[#F3F5F8]">
                    {portfolio ? `${portfolio.vaultShares.toFixed(4)} (${formatUsd(portfolio.vaultShareValueUsd)})` : "—"}
                  </dd>
                  <dt className="text-[#637082]">
                    {actionMode === "deposit" ? "Est. shares" : "Est. payout"}
                  </dt>
                  <dd className="text-right font-mono-num text-[#10B981]">
                    {actionMode === "deposit" ? `${estShares.toFixed(4)} CALP` : formatUsd(numericAmount * sharePrice)}
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-[#637082]">Current backing</dt>
                  <dd className="text-right font-mono-num text-[#F3F5F8]">
                    {formatUsd(selectedAppObj?.backingUsd ?? 0)}
                  </dd>
                  <dt className="text-[#637082]">Backing locked</dt>
                  <dd className="text-right font-mono-num text-[#8A97AA]">
                    {formatUsd(selectedAppObj?.backingUsedUsd ?? 0)}
                  </dd>
                </>
              )}
            </dl>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSubmit()}
              className="w-full rounded-md bg-[#EA6A32] py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#F27B47] disabled:opacity-50"
            >
              {busy
                ? "Submitting…"
                : !walletAddress
                  ? "Connect wallet"
                  : actionMode === "deposit"
                    ? poolTab === "lp"
                      ? `Deposit ${formatUsd(numericAmount)}`
                      : `Post ${formatUsd(numericAmount)} Backing`
                    : "Queue Withdrawal"}
            </button>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-lg border border-[#252538] bg-[#171725] p-5">
            <h2 className="text-sm font-medium text-[#F3F4F8]">Loss Waterfall</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              {[
                ["1. Trader Margin", "Collateral and position caps absorb initial loss."],
                ["2. App Backing", "First-loss stake absorbs deficits for that app."],
                ["3. Fee Reserve", "Accumulated reserve buffer absorbs tail risk."],
                ["4. Shared Vault", "Diversified LP tranche backs residual exposure."],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-md border border-[#252538] bg-[#0f0f1b] p-3">
                  <div className="text-xs font-medium text-[#F3F4F8]">{title}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#9c9cb4]">{desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-[#252538] bg-[#171725]">
            <div className="border-b border-[#232336] bg-[#0f0f1b] px-4 py-3 text-sm font-medium text-[#F3F4F8]">
              App Registry
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0f0f1b]">
                  <tr className="border-b border-[#232336] text-[11px] text-[#8f8fa8]">
                    <th className="px-4 py-2.5">App</th>
                    <th className="px-4 py-2.5 text-right">Backing</th>
                    <th className="px-4 py-2.5 text-right">LP Alloc</th>
                    <th className="px-4 py-2.5 text-right">Capacity Used</th>
                    <th className="px-4 py-2.5 text-right">Fills</th>
                    <th className="px-4 py-2.5 text-right">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232336]">
                  {apps.map((app) => (
                    <tr key={app.address} className="hover:bg-[#1e1e31]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#F3F5F8]">{app.name}</div>
                        <div className="font-mono-num text-[10px] text-[#637082]">
                          #{app.id} · {shortenAddress(app.address, 5, 5)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#F3F5F8]">
                        {formatUsd(app.backingUsd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#F3F5F8]">
                        {formatUsd(app.lpAllocationUsd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#8A97AA]">
                        {formatUsd(app.capacityUsedUsd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#8A97AA]">{app.fills}</td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#8A97AA]">{formatBps(app.feeBps)}</td>
                    </tr>
                  ))}
                  {apps.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-[#637082]">
                        Loading apps…
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {portfolio && portfolio.withdrawals.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-[#252538] bg-[#171725]">
              <div className="border-b border-[#232336] px-4 py-3 text-xs font-medium text-[#F3F4F8]">
                Queued Withdrawals
              </div>
              <div className="divide-y divide-[#232336]">
                {portfolio.withdrawals.map((req) => (
                  <div key={req.address} className="flex items-center justify-between px-4 py-3 text-xs">
                    <div>
                      <div className="font-medium text-[#F3F5F8]">
                        {req.poolLabel} · {req.shares.toFixed(4)} shares (~{formatUsd(req.estimatedUsd)})
                      </div>
                      <div className="font-mono-num text-[10px] text-[#637082]">
                        Ready {formatDateTime(req.readyAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancelWithdrawal(req.kind, req.address, req.pool)}
                      className="inline-flex items-center gap-1 rounded border border-[#F43F5E]/30 px-2.5 py-1 text-[11px] text-[#F43F5E] hover:bg-[#F43F5E]/15"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
