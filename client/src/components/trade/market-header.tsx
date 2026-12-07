"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { EventMarketDetailResponse, MarketExplorerItem, PerpMarketDetailResponse } from "@/lib/types";
import { formatBps, formatDateTime, formatPercent, formatPrice, formatUsd } from "@/lib/format";

interface MarketHeaderProps {
  markets: MarketExplorerItem[];
  selectedMarketId: string;
  onSelectMarket: (marketId: string) => void;
  perpDetail: PerpMarketDetailResponse | null;
  eventDetail: EventMarketDetailResponse | null;
}

interface MetricCell {
  label: string;
  value: string;
  tone?: "positive" | "negative" | "muted";
}

export function MarketHeader({
  markets,
  selectedMarketId,
  onSelectMarket,
  perpDetail,
  eventDetail,
}: MarketHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [filterKind, setFilterKind] = useState<"all" | "perp" | "event">("all");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentSummary = markets.find((m) => m.id === selectedMarketId) ?? markets[0];
  const isPerp = Boolean(perpDetail && (!eventDetail || currentSummary?.kind === "perp"));

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const filteredMarkets = useMemo(() => {
    if (filterKind === "all") return markets;
    return markets.filter((m) => m.kind === filterKind);
  }, [filterKind, markets]);

  const primaryTitle = isPerp
    ? perpDetail?.market.symbol ?? currentSummary?.symbol ?? "SOL/USD Perp"
    : eventDetail?.market.question ?? currentSummary?.symbol ?? "Prediction Market";

  const markPrice = isPerp
    ? perpDetail?.oracle.price ?? currentSummary?.markPrice ?? 0
    : eventDetail
      ? (eventDetail.market.bidPrice + eventDetail.market.askPrice) / 2 || eventDetail.market.yesPrice
      : currentSummary?.markPrice ?? 0;

  const metrics: MetricCell[] = useMemo(() => {
    if (isPerp && perpDetail) {
      const ds = perpDetail.dayStats;
      return [
        {
          label: "24h Change",
          value: ds?.change24hPct != null ? formatPercent(ds.change24hPct, { signed: true }) : "—",
          tone:
            ds?.change24hPct != null
              ? ds.change24hPct > 0
                ? "positive"
                : ds.change24hPct < 0
                  ? "negative"
                  : undefined
              : "muted",
        },
        {
          label: "24h High",
          value: ds && ds.high24h > 0 ? formatPrice(ds.high24h, "perp") : "—",
        },
        {
          label: "24h Low",
          value: ds && ds.low24h > 0 ? formatPrice(ds.low24h, "perp") : "—",
        },
        {
          label: "Open Interest",
          value: formatUsd(perpDetail.market.longSizeUsd + perpDetail.market.shortSizeUsd),
        },
        {
          label: "Borrow / h",
          value: `${perpDetail.market.borrowRateBpsPerHour.toFixed(4)} bps`,
        },
        {
          label: "Fee",
          value: formatBps(perpDetail.market.calderFeeBps + perpDetail.market.appFeeBps),
        },
      ];
    }

    if (eventDetail) {
      return [
        {
          label: "Bid / Ask",
          value: `${formatPrice(eventDetail.market.bidPrice, "event")} / ${formatPrice(eventDetail.market.askPrice, "event")}`,
        },
        {
          label: "Reserved",
          value: formatUsd(eventDetail.market.yesSharesUsd + eventDetail.market.noSharesUsd),
        },
        {
          label: "Available",
          value: `${eventDetail.market.availableSharesUsd.toFixed(2)} shares`,
        },
        {
          label: "Cutoff",
          value: formatDateTime(eventDetail.market.closesAt),
        },
        {
          label: "Fee",
          value: formatBps(eventDetail.market.calderFeeBps + eventDetail.market.appFeeBps),
        },
      ];
    }

    return [];
  }, [eventDetail, isPerp, perpDetail]);

  return (
    <section
      aria-label="Market summary"
      className="flex min-h-[52px] flex-wrap items-stretch border-b border-[#232336] bg-[#0f0f1b] lg:flex-nowrap"
    >
      {/* Market selector cell (Phoenix single-line identity + leverage badge) */}
      <div
        ref={dropdownRef}
        className="relative flex min-h-[52px] min-w-0 items-center border-b border-white/[0.07] px-4 py-1.5 lg:max-w-[300px] lg:shrink-0 lg:border-r lg:border-b-0"
      >
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className="flex min-w-0 items-center gap-2 text-left transition-opacity hover:opacity-85"
          title={primaryTitle}
        >
          {isPerp ? (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#171725] ring-1 ring-[#32324a]">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
                <defs>
                  <linearGradient id="sol-mark" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#9945FF" />
                    <stop offset="100%" stopColor="#14F195" />
                  </linearGradient>
                </defs>
                <path
                  fill="url(#sol-mark)"
                  d="M5.5 16.2h11.3l1.7 1.8H7.2l-1.7-1.8Zm0-5.1h13l-1.7 1.8H3.8l1.7-1.8Zm1.7-5.1h11.3l-1.7 1.8H5.5L7.2 6Z"
                />
              </svg>
            </span>
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#26A69A]/15 text-[10px] font-semibold text-[#26A69A] ring-1 ring-[#26A69A]/30">
              %
            </span>
          )}
          <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[#F3F5F8]">
            {primaryTitle}
          </span>
          {isPerp && perpDetail && (
            <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[#9AA6B8]">
              {perpDetail.market.maxLeverage}x
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#8A97AA] transition-transform ${
              menuOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {menuOpen && (
          <div className="absolute left-2 top-full z-40 mt-1 w-[min(390px,calc(100vw-24px))] rounded-lg border border-[#2d2d45] bg-[#171725] p-1.5 shadow-2xl">
            <div className="mb-1.5 flex items-center gap-1 border-b border-white/[0.07] px-1 pb-1.5 text-[11px]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "perp", label: "Perps" },
                  { id: "event", label: "Predictions" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterKind(tab.id)}
                  className={`rounded px-2 py-1 font-medium transition-colors ${
                    filterKind === tab.id
                      ? "bg-white/[0.08] text-[#F3F5F8]"
                      : "text-[#8A97AA] hover:text-[#F3F5F8]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="max-h-72 overflow-y-auto">
              {filteredMarkets.map((m) => {
                const active = m.id === selectedMarketId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelectMarket(m.id);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                      active
                        ? "bg-white/[0.07] text-[#F3F5F8]"
                        : "text-[#8A97AA] hover:bg-white/[0.04] hover:text-[#F3F5F8]"
                    }`}
                  >
                    <div className="min-w-0 pr-3">
                      <div className="truncate font-medium text-[#F3F5F8]">{m.symbol}</div>
                      <div className="truncate text-[10px] text-[#637082]">{m.subtitle}</div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-medium text-[#F3F5F8]">
                        {m.markPrice > 0 ? formatPrice(m.markPrice, m.kind) : "—"}
                      </div>
                      {m.change24hPct !== null ? (
                        <div
                          className={`text-[10px] ${
                            m.change24hPct >= 0 ? "text-[#26A69A]" : "text-[#EF5350]"
                          }`}
                        >
                          {formatPercent(m.change24hPct, { signed: true })}
                        </div>
                      ) : (
                        <div className="text-[10px] capitalize text-[#637082]">{m.status}</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Mark Price + Compact Phoenix metric strip */}
      <div className="flex min-w-0 flex-1 items-center gap-6 overflow-x-auto px-4 py-1.5 [scrollbar-width:none]">
        <div className="flex shrink-0 flex-col justify-center">
          <span className="text-[11px] text-[#637082]">{isPerp ? "Mark" : "Mid"}</span>
          <strong className="text-[13px] font-semibold tabular-nums text-[#F3F5F8]">
            {markPrice > 0 ? formatPrice(markPrice, isPerp ? "perp" : "event") : "—"}
          </strong>
        </div>

        {metrics.length > 0 ? (
          metrics.map((stat) => (
            <div key={stat.label} className="flex shrink-0 flex-col justify-center">
              <span className="text-[11px] text-[#637082]">{stat.label}</span>
              <strong
                className={`text-[12px] font-medium tabular-nums ${
                  stat.tone === "positive"
                    ? "text-[#26A69A]"
                    : stat.tone === "negative"
                      ? "text-[#EF5350]"
                      : stat.tone === "muted"
                        ? "text-[#8A97AA]"
                        : "text-[#F3F5F8]"
                }`}
              >
                {stat.value}
              </strong>
            </div>
          ))
        ) : (
          <div className="flex items-center gap-5">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-6 w-16 animate-pulse rounded bg-white/[0.04]" />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
