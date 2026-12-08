"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { EventMarketDetailResponse, PerpMarketDetailResponse } from "@/lib/types";
import { previewEventOrder, previewPerpOrder } from "@/lib/preview";
import { formatPercent, formatPrice, formatUsd } from "@/lib/format";
import { useWallet } from "@/components/wallet-provider";
import { FundingNotice } from "@/components/funding-notice";

interface OrderTicketProps {
  mode: "perp" | "event";
  perpDetail: PerpMarketDetailResponse | null;
  eventDetail: EventMarketDetailResponse | null;
  onTradeSuccess: () => Promise<void>;
  onPreviewLinesChange?: (lines: Array<{ title: string; price: number; color: string }>) => void;
}

export function OrderTicket({
  mode,
  perpDetail,
  eventDetail,
  onTradeSuccess,
  onPreviewLinesChange,
}: OrderTicketProps) {
  const { walletAddress, portfolio, setModalOpen, executePreparedTx, pushToast } = useWallet();

  const [perpSide, setPerpSide] = useState<"long" | "short">("long");
  const [marginInput, setMarginInput] = useState("10");
  const [leverage, setLeverage] = useState(2);
  const [autoRenew, setAutoRenew] = useState(true);
  const [perpSlippageBps, setPerpSlippageBps] = useState(200);

  const [eventOutcome, setEventOutcome] = useState<"yes" | "no">("yes");
  const [sharesInput, setSharesInput] = useState("10");
  const [eventSlippageBps, setEventSlippageBps] = useState(350);

  const [submitting, setSubmitting] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);

  const syncedPerpRef = useRef<string>("");
  const syncedEventRef = useRef<string>("");

  useEffect(() => {
    if (!perpDetail || syncedPerpRef.current === perpDetail.market.address) return;
    syncedPerpRef.current = perpDetail.market.address;
    setMarginInput("10");
    setLeverage(Math.min(perpDetail.market.maxLeverage, 2));
    setTicketError(null);
  }, [perpDetail]);

  useEffect(() => {
    if (!eventDetail || syncedEventRef.current === eventDetail.market.address) return;
    syncedEventRef.current = eventDetail.market.address;
    setSharesInput("10");
    setTicketError(null);
  }, [eventDetail]);

  const marginNum = Number(marginInput) || 0;
  const computedSizeUsd = marginNum * leverage;
  const sharesNum = Number(sharesInput) || 0;

  useEffect(() => {
    setTicketError(null);
  }, [eventOutcome, leverage, marginInput, mode, perpSide, sharesInput]);

  const perpPreview = useMemo(() => {
    if (mode !== "perp" || !perpDetail) return null;
    return previewPerpOrder(perpDetail, perpSide, marginNum, computedSizeUsd, perpSlippageBps);
  }, [computedSizeUsd, marginNum, mode, perpDetail, perpSide, perpSlippageBps]);

  const eventPreview = useMemo(() => {
    if (mode !== "event" || !eventDetail) return null;
    return previewEventOrder(eventDetail, eventOutcome, sharesNum, eventSlippageBps);
  }, [eventDetail, eventOutcome, eventSlippageBps, mode, sharesNum]);

  useEffect(() => {
    if (!onPreviewLinesChange) return;
    if (
      mode === "perp" &&
      perpDetail &&
      perpPreview &&
      perpPreview.entryPrice > 0 &&
      marginNum >= 10 &&
      computedSizeUsd >= 0.1
    ) {
      onPreviewLinesChange([
        { title: "Entry", price: perpPreview.entryPrice, color: "#EA6A32" },
        { title: "Cap", price: perpPreview.capPrice, color: "#26A69A" },
        { title: "Liq", price: perpPreview.liquidationPrice, color: "#EF5350" },
      ]);
    } else {
      onPreviewLinesChange([]);
    }
  }, [computedSizeUsd, marginNum, mode, onPreviewLinesChange, perpDetail, perpPreview]);

  const handleSubmit = async () => {
    if (!walletAddress) {
      setModalOpen(true);
      return;
    }
    setTicketError(null);

    if (mode === "perp" && perpDetail && perpPreview) {
      if (!perpPreview.valid) {
        setTicketError(perpPreview.reason ?? "Order cannot be filled right now");
        return;
      }
      if (portfolio && perpPreview.totalPayUsd > portfolio.usdcBalance) {
        setTicketError(`Insufficient USDC (${formatUsd(portfolio.usdcBalance)} available)`);
        return;
      }
    }

    if (mode === "event" && eventDetail && eventPreview) {
      if (!eventPreview.valid) {
        setTicketError(eventPreview.reason ?? "Order cannot be filled right now");
        return;
      }
      if (portfolio && eventPreview.totalCostUsd > portfolio.usdcBalance) {
        setTicketError(`Insufficient USDC (${formatUsd(portfolio.usdcBalance)} available)`);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "perp" && perpDetail && perpPreview?.valid) {
        await executePreparedTx(
          fetch("/api/trade/perp/prepare", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action: "open",
              owner: walletAddress,
              market: perpDetail.market.address,
              side: perpSide,
              collateralUsd: marginNum,
              sizeUsd: computedSizeUsd,
              slippageBps: perpSlippageBps,
              autoRenew,
            }),
          }),
        );
      } else if (mode === "event" && eventDetail && eventPreview?.valid) {
        await executePreparedTx(
          fetch("/api/trade/event/prepare", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action: "bind",
              owner: walletAddress,
              market: eventDetail.market.address,
              outcome: eventOutcome,
              sharesUsd: sharesNum,
              slippageBps: eventSlippageBps,
            }),
          }),
        );
      }
      void onTradeSuccess();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not submit order";
      setTicketError(msg);
      pushToast({ kind: "error", title: "Order failed", detail: msg });
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === "perp" && perpDetail && perpPreview) {
    const maxLev = perpDetail.market.maxLeverage;
    const baseAsset = perpDetail.market.symbol.replace(/\s*\/.*$|\s+Perp$/i, "");
    const positionQty = perpPreview.entryPrice > 0 ? perpPreview.sizeUsd / perpPreview.entryPrice : 0;
    // Margin plus the open fee on margin × leverage has to fit in the wallet.
    const feeFactor = 1 + (leverage * (perpDetail.market.calderFeeBps + perpDetail.market.appFeeBps)) / 10_000;
    const spendable = portfolio ? portfolio.usdcBalance / feeFactor : 0;
    const marginPresets =
      walletAddress && portfolio && spendable >= 10
        ? [
            { label: "25%", val: Math.max(10, Math.floor(spendable * 0.25)) },
            { label: "50%", val: Math.max(10, Math.floor(spendable * 0.5)) },
            { label: "75%", val: Math.max(10, Math.floor(spendable * 0.75)) },
            { label: "Max", val: Math.floor(spendable) },
          ]
        : [
            { label: "$10", val: 10 },
            { label: "$25", val: 25 },
            { label: "$50", val: 50 },
            { label: "$100", val: 100 },
          ];
    const levPresets = [...new Set([1, 2, 5, maxLev])].filter((x) => x <= maxLev);
    const block = !walletAddress
      ? null
      : !perpPreview.valid
        ? perpPreview.reason ?? "Order cannot be filled right now"
        : portfolio && perpPreview.totalPayUsd > portfolio.usdcBalance
          ? `Insufficient USDC (${formatUsd(portfolio.usdcBalance)} available)`
          : null;

    return (
      <div className="flex flex-col gap-3 bg-[#0f0f1b] p-3.5">
        {/* Buy / Long | Sell / Short */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#25253a] bg-[#171725] p-1">
          <button
            type="button"
            onClick={() => setPerpSide("long")}
            className={`h-8 rounded-md text-xs font-semibold transition-colors ${
              perpSide === "long" ? "bg-[#26A69A] text-[#051513]" : "text-[#8A97AA] hover:text-[#F3F5F8]"
            }`}
          >
            Buy / Long
          </button>
          <button
            type="button"
            onClick={() => setPerpSide("short")}
            className={`h-8 rounded-md text-xs font-semibold transition-colors ${
              perpSide === "short" ? "bg-[#EF5350] text-white" : "text-[#8A97AA] hover:text-[#F3F5F8]"
            }`}
          >
            Sell / Short
          </button>
        </div>

        {/* Margin input */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="ticket-margin" className="text-[#8A97AA]">
              Margin
            </label>
            <span className="tabular-nums text-[#637082]">
              {walletAddress && portfolio ? `Avail ${formatUsd(portfolio.usdcBalance)}` : "Min $10"}
            </span>
          </div>
          <div className="flex h-10 items-center justify-between gap-2 rounded-md border border-[#2d2d45] bg-[#0a0a14] px-3 transition-colors focus-within:border-[#EA6A32]/75">
            <input
              id="ticket-margin"
              type="number"
              min="10"
              step="1"
              value={marginInput}
              onChange={(e) => setMarginInput(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold tabular-nums text-[#F3F5F8] outline-none"
            />
            <span className="shrink-0 text-[11px] font-medium text-[#8A97AA]">USDC</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-[10px] tabular-nums">
            {marginPresets.map((item) => {
              const active = Math.abs(marginNum - item.val) < 0.01;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setMarginInput(item.val.toString())}
                  className={`rounded border py-1 font-medium transition-colors ${
                    active
                      ? "border-[#EA6A32]/60 bg-[#EA6A32]/15 text-[#F3F5F8]"
                      : "border-[#2a2a42] bg-[#171725] text-[#9c9cb4] hover:border-[#3e3e5c] hover:text-[#F3F4F8]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Leverage Control */}
        <div className="space-y-2 border-y border-white/[0.07] py-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8A97AA]">Leverage</span>
            <span className="rounded border border-[#2e2e46] bg-[#171725] px-2 py-0.5 font-semibold tabular-nums text-[#F3F4F8]">
              {leverage.toFixed(1)}x
            </span>
          </div>
          <input
            aria-label="Leverage"
            type="range"
            min={1}
            max={maxLev}
            step={0.5}
            value={leverage}
            onChange={(e) => setLeverage(Math.min(maxLev, Math.max(1, Number(e.target.value))))}
            className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/[0.14] accent-[#EA6A32]"
          />
          <div className="grid grid-cols-4 gap-1.5 text-[10px] tabular-nums">
            {levPresets.map((lev) => {
              const active = Math.abs(leverage - lev) < 0.05;
              return (
                <button
                  key={lev}
                  type="button"
                  onClick={() => setLeverage(lev)}
                  className={`rounded border py-1 font-medium transition-colors ${
                    active
                      ? "border-[#EA6A32]/60 bg-[#EA6A32]/15 text-[#F3F5F8]"
                      : "border-[#2a2a42] bg-[#171725] text-[#9c9cb4] hover:border-[#3e3e5c] hover:text-[#F3F4F8]"
                  }`}
                >
                  {lev}x
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Settings */}
        <div className="flex items-center justify-between px-0.5 text-[11px]">
          <label
            className="flex cursor-pointer items-center gap-2 text-[#8A97AA] hover:text-[#F3F5F8]"
            title="Automatically renew profit cap before reaching max gain"
          >
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={(e) => setAutoRenew(e.target.checked)}
              className="rounded accent-[#EA6A32]"
            />
            <span>Auto-renew</span>
          </label>
          <div className="flex items-center gap-1 tabular-nums">
            <span className="text-[#637082]">Slippage</span>
            {[100, 200, 350].map((bps) => (
              <button
                key={bps}
                type="button"
                onClick={() => setPerpSlippageBps(bps)}
                className={`rounded px-1.5 py-0.5 ${
                  perpSlippageBps === bps ? "bg-white/[0.08] text-[#F3F5F8]" : "text-[#637082] hover:text-[#8A97AA]"
                }`}
              >
                {bps / 100}%
              </button>
            ))}
          </div>
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          disabled={submitting || Boolean(block)}
          onClick={() => void handleSubmit()}
          className={`h-10 w-full rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 ${
            !walletAddress
              ? "border border-[#EA6A32]/80 bg-[#0f0f1b] text-[#F3F4F8] hover:bg-[#EA6A32] hover:text-white"
              : perpSide === "long"
                ? "bg-[#26A69A] text-[#051513] hover:bg-[#31B8AC]"
                : "bg-[#EF5350] text-white hover:bg-[#F36B68]"
          }`}
        >
          {submitting
            ? "Submitting…"
            : !walletAddress
              ? "Connect wallet"
              : `${perpSide === "long" ? "Buy / Long" : "Sell / Short"} ${baseAsset}`}
        </button>

        {(ticketError ?? block) && (
          <p className="text-[11px] text-[#EF5350]" role="alert">
            {ticketError ?? block}
          </p>
        )}
        <FundingNotice />

        {/* Order Preview (derived automatically from Margin × Leverage) */}
        <dl className="divide-y divide-[#232336] rounded-lg border border-[#252538] bg-[#171725] px-3 text-[11px] tabular-nums">
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Position size</dt>
            <dd className="font-medium text-[#F3F5F8]">
              {formatUsd(perpPreview.sizeUsd)}{" "}
              <span className="text-[#637082]">
                ({positionQty.toFixed(positionQty < 1 ? 3 : 2)} {baseAsset})
              </span>
            </dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Entry price</dt>
            <dd className="font-medium text-[#F3F5F8]">{formatPrice(perpPreview.entryPrice, "perp")}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Est. liquidation</dt>
            <dd className="font-medium text-[#EF5350]">{formatPrice(perpPreview.liquidationPrice, "perp")}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Max profit cap</dt>
            <dd className="font-medium text-[#26A69A]">{formatPrice(perpPreview.capPrice, "perp")}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Est. fee</dt>
            <dd className="font-medium text-[#F3F5F8]">{formatUsd(perpPreview.totalFeeUsd)}</dd>
          </div>
        </dl>
      </div>
    );
  }

  if (mode === "event" && eventDetail && eventPreview) {
    const block = !walletAddress
      ? null
      : !eventPreview.valid
        ? eventPreview.reason ?? "Order cannot be filled right now"
        : portfolio && eventPreview.totalCostUsd > portfolio.usdcBalance
          ? `Insufficient USDC (${formatUsd(portfolio.usdcBalance)} available)`
          : null;
    const sharePresets = ["5", "10", "25", "100"];

    return (
      <div className="flex flex-col gap-3 bg-[#0f0f1b] p-3.5">
        {/* YES / NO Pill */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#25253a] bg-[#171725] p-1">
          <button
            type="button"
            onClick={() => setEventOutcome("yes")}
            className={`h-8 rounded-md text-xs font-semibold tabular-nums transition-colors ${
              eventOutcome === "yes" ? "bg-[#26A69A] text-[#051513]" : "text-[#8A97AA] hover:text-[#F3F5F8]"
            }`}
          >
            YES · {formatPrice(eventDetail.market.askPrice, "event")}
          </button>
          <button
            type="button"
            onClick={() => setEventOutcome("no")}
            className={`h-8 rounded-md text-xs font-semibold tabular-nums transition-colors ${
              eventOutcome === "no" ? "bg-[#EF5350] text-white" : "text-[#8A97AA] hover:text-[#F3F5F8]"
            }`}
          >
            NO · {formatPrice(Math.max(0.001, 1 - eventDetail.market.bidPrice), "event")}
          </button>
        </div>

        {/* Shares Input */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="ticket-shares" className="text-[#8A97AA]">
              Shares ($1 payout)
            </label>
            <span className="tabular-nums text-[#637082]">
              {walletAddress && portfolio ? `Avail ${formatUsd(portfolio.usdcBalance)}` : "Min 0.01"}
            </span>
          </div>
          <div className="flex h-10 items-center justify-between gap-2 rounded-md border border-[#2d2d45] bg-[#0a0a14] px-3 transition-colors focus-within:border-[#EA6A32]/75">
            <input
              id="ticket-shares"
              type="number"
              min="0.01"
              step="1"
              value={sharesInput}
              onChange={(e) => setSharesInput(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold tabular-nums text-[#F3F5F8] outline-none"
            />
            <span className="shrink-0 text-[11px] font-medium text-[#8A97AA]">SHARES</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-[10px] tabular-nums">
            {sharePresets.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setSharesInput(val)}
                className={`rounded border py-1 font-medium transition-colors ${
                  sharesInput === val
                    ? "border-[#EA6A32]/60 bg-[#EA6A32]/15 text-[#F3F4F8]"
                    : "border-[#2a2a42] bg-[#171725] text-[#9c9cb4] hover:border-[#3e3e5c] hover:text-[#F3F4F8]"
                }`}
              >
                {val}
              </button>
            ))}
          </div>
        </div>

        {/* Slippage */}
        <div className="flex items-center justify-between px-0.5 text-[11px]">
          <span className="text-[#8A97AA]">Slippage</span>
          <div className="flex items-center gap-1 tabular-nums">
            {[200, 350, 500].map((bps) => (
              <button
                key={bps}
                type="button"
                onClick={() => setEventSlippageBps(bps)}
                className={`rounded px-1.5 py-0.5 ${
                  eventSlippageBps === bps ? "bg-white/[0.08] text-[#F3F5F8]" : "text-[#637082] hover:text-[#8A97AA]"
                }`}
              >
                {bps / 100}%
              </button>
            ))}
          </div>
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          disabled={submitting || Boolean(block)}
          onClick={() => void handleSubmit()}
          className={`h-10 w-full rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 ${
            !walletAddress
              ? "border border-[#EA6A32]/80 bg-[#0f0f1b] text-[#F3F4F8] hover:bg-[#EA6A32] hover:text-white"
              : eventOutcome === "yes"
                ? "bg-[#26A69A] text-[#051513] hover:bg-[#31B8AC]"
                : "bg-[#EF5350] text-white hover:bg-[#F36B68]"
          }`}
        >
          {submitting
            ? "Submitting…"
            : !walletAddress
              ? "Connect wallet"
              : `Buy ${eventOutcome.toUpperCase()} (${formatUsd(eventPreview.totalCostUsd)})`}
        </button>

        {(ticketError ?? block) && (
          <p className="text-[11px] text-[#EF5350]" role="alert">
            {ticketError ?? block}
          </p>
        )}
        <FundingNotice />

        {/* Order Preview */}
        <dl className="divide-y divide-[#232336] rounded-lg border border-[#252538] bg-[#171725] px-3 text-[11px] tabular-nums">
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Claim price</dt>
            <dd className="font-medium text-[#F3F5F8]">{formatPrice(eventPreview.calderClaimPrice, "event")}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Est. cost</dt>
            <dd className="font-medium text-[#F3F5F8]">{formatUsd(eventPreview.totalCostUsd)}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Max payout</dt>
            <dd className="font-medium text-[#26A69A]">{formatUsd(eventPreview.maxPayoutUsd)}</dd>
          </div>
          <div className="flex items-center justify-between py-2">
            <dt className="text-[#8A97AA]">Spread + fee</dt>
            <dd className="font-medium text-[#8A97AA]">
              {formatPercent(eventPreview.markupPct + eventPreview.exposureSpreadPct)}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <div className="flex h-64 items-center justify-center bg-[#0f0f1b] text-xs text-[#7c7c98]">
      Loading ticket…
    </div>
  );
}
