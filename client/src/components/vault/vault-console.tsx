"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { XCircle } from "lucide-react";
import {
  formatBps,
  formatDateTime,
  formatPercent,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import type { AppOverviewItem } from "@/lib/types";
import { useWallet } from "@/components/wallet-provider";
import { Select } from "@/components/ui/select";
import { FundingNotice } from "@/components/funding-notice";

function VaultAppsCard({
  apps,
  selectedAddress,
  backingMode,
  onSelect,
}: {
  apps: AppOverviewItem[];
  selectedAddress: string;
  backingMode: boolean;
  onSelect: (address: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#2b2b42] bg-[#171725]">
      <div className="flex items-center justify-between gap-3 border-b border-[#2b2b42] px-5 py-4">
        <h2 className="text-base font-medium text-[#F3F4F8]">Apps using the vault</h2>
      </div>
      <div className="divide-y divide-[#2b2b42]">
        {apps.map((app) => {
          const selected = backingMode && selectedAddress === app.address;
          const idle = app.marketsCount === 0 && app.backingUsd === 0;
          const statusLabel = app.paused ? "Paused" : idle ? "Idle" : app.onStartingCapacity ? "Starter" : "Backed";
          const statusTone = app.paused
            ? "bg-[#352000] text-[#ffb000]"
            : idle
              ? "bg-[#252438] text-[#9c9cb4]"
              : "bg-[#10271f] text-[#55c596]";

          return (
            <div
              key={app.address}
              className={`px-4 py-3.5 transition-colors hover:bg-[#202031] sm:px-5 ${
                selected ? "bg-[#242238]" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(app.address)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-[#F3F4F8]">{app.name}</span>
                  <span className="mt-0.5 block truncate font-mono-num text-[10px] text-[#74748d]">
                    #{app.id} · {shortenAddress(app.address, 4, 4)}
                  </span>
                </span>
                <span className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-medium ${statusTone}`}>
                  {statusLabel}
                </span>
              </button>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                <div>
                  <dt className="text-[9px] text-[#74748d]">Markets</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-[#d6d6e6]">{app.marketsCount}</dd>
                </div>
                <div>
                  <dt className="text-[9px] text-[#74748d]">App backing</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-[#d6d6e6]">{formatUsd(app.backingUsd)}</dd>
                </div>
                <div>
                  <dt className="text-[9px] text-[#74748d]">Capacity used</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-[#d6d6e6]">{formatUsd(app.capacityUsedUsd)}</dd>
                </div>
                <div>
                  <dt className="text-[9px] text-[#74748d]">Fee</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-[#d6d6e6]">{formatBps(app.feeBps)}</dd>
                </div>
              </dl>
            </div>
          );
        })}
        {apps.length === 0 && (
          <p className="px-5 py-8 text-center text-xs text-[#74748d]">Loading registered apps...</p>
        )}
      </div>
    </div>
  );
}

export function VaultConsole() {
  const searchParams = useSearchParams();
  const initialAppAddress = searchParams.get("app") ?? undefined;
  const { overview, portfolio, walletAddress, setModalOpen, executePreparedTx, pushToast } = useWallet();

  // Apps with no markets and no backing are registrations, not venues worth showing.
  const apps = useMemo(
    () => (overview?.apps ?? []).filter((app) => app.marketsCount > 0 || app.backingUsd > 0 || app.address === initialAppAddress),
    [overview?.apps, initialAppAddress],
  );
  const stats = overview?.stats;

  const [poolTab, setPoolTab] = useState<"lp" | "backing">(initialAppAddress ? "backing" : "lp");
  const [actionMode, setActionMode] = useState<"deposit" | "withdraw">("deposit");
  const [amountInput, setAmountInput] = useState("");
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

  const selectedAppObj = apps.find((a) => a.address === selectedApp) ?? apps[0];
  const userBackingBalance =
    portfolio?.backingTokens.find((b) => b.appAddress === selectedAppObj?.address)?.balance ?? 0;
  const totalBackingTokens =
    portfolio?.backingTokens.reduce((sum, item) => sum + item.balance, 0) ?? 0;

  const maxAvailable =
    actionMode === "deposit"
      ? portfolio?.usdcBalance ?? 0
      : poolTab === "lp"
        ? portfolio?.vaultShares ?? 0
        : userBackingBalance;

  const numericAmount = Math.max(0, Number(amountInput) || 0);
  const sharePrice = stats && stats.sharePriceUsd > 0 ? stats.sharePriceUsd : 1;
  const estShares = numericAmount / sharePrice;
  const utilizationWidthPct = stats ? Math.min(100, Math.max(stats.utilizationPct > 0 ? 1.5 : 0, stats.utilizationPct)) : 0;

  const unitLabel = actionMode === "deposit" ? "USDC" : poolTab === "lp" ? "CALP" : "BACK";

  const handleSetMax = () => {
    if (maxAvailable <= 0) {
      setAmountInput("0");
      return;
    }
    const decimals = actionMode === "deposit" ? 6 : 4;
    const floored = Math.floor(maxAvailable * 10 ** decimals) / 10 ** decimals;
    setAmountInput(floored.toString());
  };

  const handleSetFraction = (pct: number) => {
    if (maxAvailable <= 0) {
      setAmountInput("0");
      return;
    }
    const raw = (maxAvailable * pct) / 100;
    const decimals = actionMode === "deposit" ? 6 : 4;
    const floored = Math.floor(raw * 10 ** decimals) / 10 ** decimals;
    setAmountInput(floored.toString());
  };

  const handleSubmit = async () => {
    if (!walletAddress) {
      setModalOpen(true);
      return;
    }
    if (numericAmount <= 0) {
      pushToast({ kind: "error", title: "Enter a positive amount" });
      return;
    }
    if (numericAmount > maxAvailable + 1e-9) {
      pushToast({ kind: "error", title: "Amount is more than you hold" });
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

  const totalAppBackingUsd = Math.max(0, (stats?.vaultTvlUsd ?? 0) - (stats?.lpCapitalUsd ?? 0));

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-6 px-4 py-7 sm:px-6 lg:px-10">
      <header className="flex flex-col justify-between gap-5 border-b border-[#232336] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-heading text-[30px] leading-tight font-medium tracking-[-0.03em] text-[#F3F4F8] sm:text-[38px]">Shared liquidity vault</h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#9c9cb4]">USDC liquidity for shared markets and app backing.</p>
        </div>
        {walletAddress ? (
          <div className="flex items-center gap-3 rounded-xl border border-[#2b2b42] bg-[#171725] px-4 py-2.5">
            <span className="text-xs text-[#8f8fa8]">Wallet USDC</span><span className="font-mono-num text-sm font-medium text-[#F3F4F8]">{portfolio ? formatUsd(portfolio.usdcBalance) : "—"}</span>
          </div>
        ) : null}
      </header>

      <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(390px,0.92fr)]">
        <div className="space-y-5">
          <div className="relative overflow-hidden rounded-2xl border border-[#2b2b42] bg-[#171725] p-5 sm:p-7">
            <div className="mt-7 grid gap-6 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-end">
              <div>
                <p className="text-xs text-[#8f8fa8]">Total vault value</p>
                <p className="mt-2 font-mono-num text-[36px] leading-none font-medium tracking-[-0.04em] text-[#F3F4F8] sm:text-[44px]">
                  {stats ? formatUsd(stats.vaultTvlUsd) : "—"}
                </p>
              </div>
              <dl className="space-y-3 border-t border-[#2b2b42] pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <dt className="text-[#8f8fa8]">Shared LP</dt>
                  <dd className="font-mono-num text-[#d6d6e6]">{stats ? formatUsd(stats.lpCapitalUsd) : "—"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <dt className="text-[#8f8fa8]">App backing</dt>
                  <dd className="font-mono-num text-[#d6d6e6]">{stats ? formatUsd(totalAppBackingUsd) : "—"}</dd>
                </div>
              </dl>
            </div>
            <div className="mt-7 border-t border-[#2b2b42] pt-5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="text-[#8f8fa8]">Available liquidity</span>
                <span className="font-mono-num font-medium text-[#F3F4F8]">{stats ? formatUsd(stats.freeLiquidityUsd) : "—"}</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#29283d]">
                <div className="h-full rounded-full bg-[#EA6A32] transition-all duration-300" style={{ width: `${utilizationWidthPct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-[10px] text-[#74748d]">
                <span>{stats ? `${formatPercent(stats.utilizationPct)} utilized` : "Loading utilization"}</span>
                <span>{stats ? `${formatPercent(Math.max(0, 100 - stats.utilizationPct))} available` : "—"}</span>
              </div>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-y-4 border-t border-[#2b2b42] pt-5 sm:grid-cols-4 sm:gap-y-0">
              <div>
                <dt className="text-[10px] text-[#7c7c98]">CALP price</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-[#F3F4F8]">{stats ? formatUsd(sharePrice, { decimals: 4 }) : "—"}</dd>
              </div>
              <div className="sm:border-l sm:border-[#2b2b42] sm:pl-6">
                <dt className="text-[10px] text-[#7c7c98]">Borrow APR</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-[#F3F4F8]">{stats ? formatPercent(stats.borrowAprPct) : "—"}</dd>
              </div>
              <div className="border-t border-[#2b2b42] pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <dt className="text-[10px] text-[#7c7c98]">Active markets</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-[#F3F4F8]">{stats ? stats.activeMarketsCount : "—"}</dd>
              </div>
              <div className="border-t border-[#2b2b42] pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <dt className="text-[10px] text-[#7c7c98]">Your position</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-[#F3F4F8]">
                  {walletAddress ? portfolio ? formatUsd(portfolio.vaultShareValueUsd) : "Loading…" : "Connect wallet"}
                </dd>
                {walletAddress && portfolio && (
                  <dd className="mt-1 text-[10px] text-[#74748d]">
                    {portfolio.vaultShares.toFixed(4)} CALP · {totalBackingTokens.toFixed(4)} backing
                  </dd>
                )}
              </div>
            </dl>
          </div>
          <VaultAppsCard
            apps={apps}
            selectedAddress={selectedApp}
            backingMode={poolTab === "backing"}
            onSelect={(address) => {
              setSelectedApp(address);
              setPoolTab("backing");
            }}
          />
        </div>

        <div className="rounded-2xl border border-[#2b2b42] bg-[#171725] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-medium text-[#F3F4F8]">
              {actionMode === "deposit" ? "Add to the vault" : "Withdraw from the vault"}
            </h2>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-[#10101b] p-1">
            <button
              type="button"
              onClick={() => setPoolTab("lp")}
              className={poolTab === "lp" ? "rounded-lg bg-[#29283d] px-3 py-2.5 text-xs font-medium text-[#F3F4F8] shadow-sm" : "rounded-lg px-3 py-2.5 text-xs font-medium text-[#8f8fa8] hover:text-[#F3F4F8]"}
            >
              Shared vault
            </button>
            <button
              type="button"
              onClick={() => setPoolTab("backing")}
              className={poolTab === "backing" ? "rounded-lg bg-[#29283d] px-3 py-2.5 text-xs font-medium text-[#F3F4F8] shadow-sm" : "rounded-lg px-3 py-2.5 text-xs font-medium text-[#8f8fa8] hover:text-[#F3F4F8]"}
            >
              App backing
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-[#29283d] p-1">
            <button
              type="button"
              onClick={() => setActionMode("deposit")}
              className={actionMode === "deposit" ? "rounded-lg bg-[#EA6A32]/15 px-3 py-2 text-xs font-medium text-[#F3F4F8]" : "rounded-lg px-3 py-2 text-xs font-medium text-[#8f8fa8] hover:text-[#F3F4F8]"}
            >
              Deposit
            </button>
            <button
              type="button"
              onClick={() => setActionMode("withdraw")}
              className={actionMode === "withdraw" ? "rounded-lg bg-[#EA6A32]/15 px-3 py-2 text-xs font-medium text-[#F3F4F8]" : "rounded-lg px-3 py-2 text-xs font-medium text-[#8f8fa8] hover:text-[#F3F4F8]"}
            >
              Withdraw
            </button>
          </div>

          <p className="mt-3 text-[11px] leading-4 text-[#74748d]">
            {poolTab === "lp"
              ? "Deposit USDC for CALP shares."
              : "Add first-loss USDC to the selected app."}
          </p>
          {poolTab === "backing" && (
            <div className="mt-4">
              <label className="mb-1.5 block text-[11px] text-[#8f8fa8]">Choose app</label>
              <Select
                ariaLabel="Select App"
                value={selectedAppObj?.address ?? ""}
                onChange={setSelectedApp}
                options={apps.map((app) => ({
                  value: app.address,
                  label: `#${app.id} · ${app.name} · ${formatUsd(app.backingUsd)} backed`,
                }))}
                wrapperClassName="w-full"
                className="h-10 w-full rounded-[10px] border border-[#2b2b42] bg-[#10101b] text-xs text-[#F3F4F8] hover:border-[#3e3e5c]"
              />
            </div>
          )}

          <div className="mt-4 rounded-xl border border-[#32324a] bg-[#10101b] p-4 focus-within:border-[#EA6A32]/70">
            <div className="flex items-center justify-between gap-3 text-[11px]">
              <label htmlFor="vault-amount" className="text-[#8f8fa8]">
                {actionMode === "deposit" ? "You deposit" : poolTab === "lp" ? "Shares to withdraw" : "Backing to withdraw"}
              </label>
              <span className="flex items-center gap-2 text-[#74748d]">
                {walletAddress
                  ? actionMode === "deposit"
                    ? `Available ${formatUsd(maxAvailable)}`
                    : `Available ${maxAvailable.toFixed(4)} ${unitLabel}`
                  : "Connect wallet to view balance"}
                {walletAddress && maxAvailable > 0 && (
                  <button type="button" onClick={handleSetMax} className="font-semibold text-[#EA6A32] hover:text-[#F27B47]">
                    Max
                  </button>
                )}
              </span>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <input
                id="vault-amount"
                type="number"
                min="0"
                step="any"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className="w-full min-w-0 border-0 bg-transparent font-mono-num text-[32px] font-medium tracking-[-0.03em] text-[#F3F4F8] placeholder:text-[#4e4e6a] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="rounded-lg border border-[#32324a] px-2.5 py-1.5 text-xs font-medium text-[#c4c4d8]">{unitLabel}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleSetFraction(pct)}
                  className="rounded-md bg-[#1b1b2b] px-2.5 py-1.5 text-[10px] text-[#8f8fa8] transition-colors hover:text-[#F3F5F8]"
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-b border-[#2b2b42] pb-3 text-xs">
            <span className="text-[#8f8fa8]">
              {poolTab === "lp"
                ? actionMode === "deposit" ? "Estimated CALP received" : "Estimated USDC"
                : actionMode === "deposit" ? "Current app backing" : "Current app capacity"}
            </span>
            <span className="font-mono-num font-medium text-[#F3F4F8]">
              {poolTab === "lp"
                ? actionMode === "deposit" ? `${estShares.toFixed(4)} CALP` : formatUsd(numericAmount * sharePrice)
                : actionMode === "deposit" ? formatUsd(selectedAppObj?.backingUsd ?? 0) : formatUsd(selectedAppObj?.capacityUsedUsd ?? 0)}
            </span>
          </div>
          {poolTab === "lp" && (
            <p className="mt-3 text-[10px] text-[#74748d]">
              1 CALP = {formatUsd(sharePrice, { decimals: 4 })}
            </p>
          )}
          {actionMode === "withdraw" && (
            <p className="mt-3 text-[10px] text-[#74748d]">
              Withdrawals wait {poolTab === "lp" ? "5 minutes" : "30 minutes"}, then pay out to your wallet automatically.
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="mt-5 w-full rounded-xl bg-[#EA6A32] py-3 text-xs font-semibold text-white transition-colors hover:bg-[#F27B47] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy
              ? "Submitting..."
              : !walletAddress
                ? "Connect wallet to continue"
                : actionMode === "deposit"
                  ? poolTab === "lp" ? `Deposit ${formatUsd(numericAmount)}` : `Add ${formatUsd(numericAmount)} app backing`
                  : "Queue withdrawal"}
          </button>
          {actionMode === "deposit" && (
            <div className="mt-3">
              <FundingNotice />
            </div>
          )}
        </div>
      </section>

      {portfolio && portfolio.withdrawals.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-[#2b2b42] bg-[#171725]">
          <div className="flex items-center justify-between gap-3 border-b border-[#2b2b42] px-5 py-4">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#8f8fa8]">Queue</p>
              <h2 className="mt-1 text-base font-medium text-[#F3F4F8]">Pending withdrawals</h2>
            </div>
            <span className="font-mono-num text-xs text-[#8f8fa8]">{portfolio.withdrawals.length} pending</span>
          </div>
          <div className="divide-y divide-[#2b2b42]">
            {portfolio.withdrawals.map((req) => (
              <div key={req.address} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <div className="text-xs font-medium text-[#F3F4F8]">
                    {req.poolLabel} · {req.shares.toFixed(4)} shares · {formatUsd(req.estimatedUsd)}
                  </div>
                  <div className="mt-1 font-mono-num text-[10px] text-[#74748d]">Pays out after {formatDateTime(req.readyAt)}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelWithdrawal(req.kind, req.address, req.pool)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F43F5E]/30 px-3 py-2 text-[11px] font-medium text-[#F43F5E] transition-colors hover:bg-[#F43F5E]/10 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel request
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

    </div>
  );
}
