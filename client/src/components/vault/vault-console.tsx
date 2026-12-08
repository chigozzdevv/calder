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
import { api } from "@/lib/api";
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
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="text-base font-medium text-fg">Apps using the vault</h2>
      </div>
      <div className="divide-y divide-line">
        {apps.map((app) => {
          const selected = backingMode && selectedAddress === app.address;
          const idle = app.marketsCount === 0 && app.backingUsd === 0;
          const statusLabel = app.paused ? "Paused" : idle ? "Idle" : app.onStartingCapacity ? "Starter" : "Backed";
          const statusTone = app.paused
            ? "bg-amber/10 text-amber"
            : idle
              ? "bg-raised text-fg-secondary"
              : "bg-long/10 text-long";

          return (
            <div
              key={app.address}
              className={`px-4 py-3.5 transition-colors hover:bg-elevated/60 sm:px-5 ${
                selected ? "bg-elevated" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(app.address)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-fg">{app.name}</span>
                  <span className="mt-0.5 block truncate font-mono-num text-[10px] text-fg-muted">
                    #{app.id} · {shortenAddress(app.address, 4, 4)}
                  </span>
                </span>
                <span className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-medium ${statusTone}`}>
                  {statusLabel}
                </span>
              </button>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                <div>
                  <dt className="text-[10px] text-fg-muted">Markets</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-fg-soft">{app.marketsCount}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-fg-muted">App backing</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-fg-soft">{formatUsd(app.backingUsd)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-fg-muted">Capacity used</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-fg-soft">{formatUsd(app.capacityUsedUsd)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-fg-muted">Fee</dt>
                  <dd className="mt-0.5 font-mono-num text-[11px] text-fg-soft">{formatBps(app.feeBps)}</dd>
                </div>
              </dl>
            </div>
          );
        })}
        {apps.length === 0 && (
          <p className="px-5 py-8 text-center text-xs text-fg-muted">Loading registered apps...</p>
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
        fetch(api("/api/vault/prepare"), {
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
        fetch(api("/api/vault/prepare"), {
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
      <header className="flex flex-col justify-between gap-5 border-b border-line pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-heading text-[30px] leading-tight font-medium tracking-[-0.03em] text-fg sm:text-[38px]">Shared liquidity vault</h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-fg-secondary">USDC liquidity for shared markets and app backing.</p>
        </div>
        {walletAddress ? (
          <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5">
            <span className="text-xs text-fg-secondary">Wallet USDC</span><span className="font-mono-num text-sm font-medium text-fg">{portfolio ? formatUsd(portfolio.usdcBalance) : "—"}</span>
          </div>
        ) : null}
      </header>

      <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(390px,0.92fr)]">
        <div className="space-y-5">
          <div className="relative overflow-hidden rounded-2xl border border-line bg-surface p-5 sm:p-7">
            <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-end">
              <div>
                <p className="text-xs text-fg-secondary">Total vault value</p>
                <p className="mt-2 font-mono-num text-[36px] leading-none font-medium tracking-[-0.04em] text-fg sm:text-[44px]">
                  {stats ? formatUsd(stats.vaultTvlUsd) : "—"}
                </p>
              </div>
              <dl className="space-y-3 border-t border-line pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <dt className="text-fg-secondary">Shared LP</dt>
                  <dd className="font-mono-num text-fg-soft">{stats ? formatUsd(stats.lpCapitalUsd) : "—"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <dt className="text-fg-secondary">App backing</dt>
                  <dd className="font-mono-num text-fg-soft">{stats ? formatUsd(totalAppBackingUsd) : "—"}</dd>
                </div>
              </dl>
            </div>
            <div className="mt-7 border-t border-line pt-5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="text-fg-secondary">Available liquidity</span>
                <span className="font-mono-num font-medium text-fg">{stats ? formatUsd(stats.freeLiquidityUsd) : "—"}</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-raised">
                <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${utilizationWidthPct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-[10px] text-fg-muted">
                <span>{stats ? `${formatPercent(stats.utilizationPct)} utilized` : "Loading utilization"}</span>
                <span>{stats ? `${formatPercent(Math.max(0, 100 - stats.utilizationPct))} available` : "—"}</span>
              </div>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-y-4 border-t border-line pt-5 sm:grid-cols-4 sm:gap-y-0">
              <div>
                <dt className="text-[11px] text-fg-muted">CALP price</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-fg">{stats ? formatUsd(sharePrice, { decimals: 4 }) : "—"}</dd>
              </div>
              <div className="sm:border-l sm:border-line sm:pl-6">
                <dt className="text-[11px] text-fg-muted">Borrow APR</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-fg">{stats ? formatPercent(stats.borrowAprPct) : "—"}</dd>
              </div>
              <div className="border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <dt className="text-[11px] text-fg-muted">Active markets</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-fg">{stats ? stats.activeMarketsCount : "—"}</dd>
              </div>
              <div className="border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <dt className="text-[11px] text-fg-muted">Your position</dt>
                <dd className="mt-1 font-mono-num text-sm font-medium text-fg">
                  {walletAddress ? portfolio ? formatUsd(portfolio.vaultShareValueUsd) : "Loading…" : "Connect wallet"}
                </dd>
                {walletAddress && portfolio && (
                  <dd className="mt-1 text-[10px] text-fg-muted">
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

        <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-medium text-fg">
              {actionMode === "deposit" ? "Add to the vault" : "Withdraw from the vault"}
            </h2>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
            <button
              type="button"
              onClick={() => setPoolTab("lp")}
              className={poolTab === "lp" ? "rounded-lg bg-raised px-3 py-2.5 text-xs font-medium text-fg shadow-sm" : "rounded-lg px-3 py-2.5 text-xs font-medium text-fg-secondary hover:text-fg"}
            >
              Shared vault
            </button>
            <button
              type="button"
              onClick={() => setPoolTab("backing")}
              className={poolTab === "backing" ? "rounded-lg bg-raised px-3 py-2.5 text-xs font-medium text-fg shadow-sm" : "rounded-lg px-3 py-2.5 text-xs font-medium text-fg-secondary hover:text-fg"}
            >
              App backing
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line-strong p-1">
            <button
              type="button"
              onClick={() => setActionMode("deposit")}
              className={actionMode === "deposit" ? "rounded-lg bg-accent/15 px-3 py-2 text-xs font-medium text-fg" : "rounded-lg px-3 py-2 text-xs font-medium text-fg-secondary hover:text-fg"}
            >
              Deposit
            </button>
            <button
              type="button"
              onClick={() => setActionMode("withdraw")}
              className={actionMode === "withdraw" ? "rounded-lg bg-accent/15 px-3 py-2 text-xs font-medium text-fg" : "rounded-lg px-3 py-2 text-xs font-medium text-fg-secondary hover:text-fg"}
            >
              Withdraw
            </button>
          </div>

          <p className="mt-3 text-[11px] leading-4 text-fg-muted">
            {poolTab === "lp"
              ? "Deposit USDC for CALP shares."
              : "Add first-loss USDC to the selected app."}
          </p>
          {poolTab === "backing" && (
            <div className="mt-4">
              <label className="mb-1.5 block text-[11px] text-fg-secondary">Choose app</label>
              <Select
                ariaLabel="Select App"
                value={selectedAppObj?.address ?? ""}
                onChange={setSelectedApp}
                options={apps.map((app) => ({
                  value: app.address,
                  label: `#${app.id} · ${app.name} · ${formatUsd(app.backingUsd)} backed`,
                }))}
                wrapperClassName="w-full"
                className="h-10 w-full rounded-[10px] border border-line bg-inset text-xs text-fg hover:border-line-hover"
              />
            </div>
          )}

          <div className="mt-4 rounded-xl border border-line-strong bg-inset p-4 transition-colors focus-within:border-accent/70">
            <div className="flex items-center justify-between gap-3 text-[11px]">
              <label htmlFor="vault-amount" className="text-fg-secondary">
                {actionMode === "deposit" ? "You deposit" : poolTab === "lp" ? "Shares to withdraw" : "Backing to withdraw"}
              </label>
              <span className="flex items-center gap-2 text-fg-muted">
                {walletAddress
                  ? actionMode === "deposit"
                    ? `Available ${formatUsd(maxAvailable)}`
                    : `Available ${maxAvailable.toFixed(4)} ${unitLabel}`
                  : "Connect wallet to view balance"}
                {walletAddress && maxAvailable > 0 && (
                  <button type="button" onClick={handleSetMax} className="font-semibold text-accent hover:text-accent-hover">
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
                className="w-full min-w-0 border-0 bg-transparent font-mono-num text-[32px] font-medium tracking-[-0.03em] text-fg placeholder:text-fg-muted/60 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="rounded-lg border border-line-strong px-2.5 py-1.5 text-xs font-medium text-fg-soft">{unitLabel}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleSetFraction(pct)}
                  className="rounded-md bg-elevated px-2.5 py-1.5 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-raised hover:text-fg"
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-b border-line pb-3 text-xs">
            <span className="text-fg-secondary">
              {poolTab === "lp"
                ? actionMode === "deposit" ? "Estimated CALP received" : "Estimated USDC"
                : actionMode === "deposit" ? "Current app backing" : "Current app capacity"}
            </span>
            <span className="font-mono-num font-medium text-fg">
              {poolTab === "lp"
                ? actionMode === "deposit" ? `${estShares.toFixed(4)} CALP` : formatUsd(numericAmount * sharePrice)
                : actionMode === "deposit" ? formatUsd(selectedAppObj?.backingUsd ?? 0) : formatUsd(selectedAppObj?.capacityUsedUsd ?? 0)}
            </span>
          </div>
          {poolTab === "lp" && (
            <p className="mt-3 text-[10px] text-fg-muted">
              1 CALP = {formatUsd(sharePrice, { decimals: 4 })}
            </p>
          )}
          {actionMode === "withdraw" && (
            <p className="mt-3 text-[10px] text-fg-muted">
              Withdrawals wait {poolTab === "lp" ? "5 minutes" : "30 minutes"}, then pay out to your wallet automatically.
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="mt-5 w-full rounded-xl bg-accent py-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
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
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-fg-secondary">Queue</p>
              <h2 className="mt-1 text-base font-medium text-fg">Pending withdrawals</h2>
            </div>
            <span className="font-mono-num text-xs text-fg-secondary">{portfolio.withdrawals.length} pending</span>
          </div>
          <div className="divide-y divide-line">
            {portfolio.withdrawals.map((req) => (
              <div key={req.address} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <div className="text-xs font-medium text-fg">
                    {req.poolLabel} · {req.shares.toFixed(4)} shares · {formatUsd(req.estimatedUsd)}
                  </div>
                  <div className="mt-1 font-mono-num text-[10px] text-fg-muted">Pays out after {formatDateTime(req.readyAt)}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelWithdrawal(req.kind, req.address, req.pool)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-short/30 px-3 py-2 text-[11px] font-medium text-short transition-colors hover:bg-short/10 disabled:opacity-50"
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
