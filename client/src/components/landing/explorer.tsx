"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleX,
  Clock,
  Copy,
  Filter,
  ShieldEllipsis,
  type LucideIcon,
} from "lucide-react";
import type { OrderExplorerItem, OrdersResponse, OverviewResponse } from "@/lib/types";
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatBps,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import { Sparkline } from "@/components/sparkline";
import { Select } from "@/components/ui/select";

type ExplorerTab = "all" | "perp" | "event" | "orders";
type MarketSortKey = "price" | "liquidity" | "oi" | "fee";

const PAGE_SIZE = 12;

const GREEN_PILL = "border-[#087940] bg-[#082619] text-[#10B981]";
const BLUE_PILL = "border-[#2d5a92] bg-[#101f32] text-[#7eb5ff]";
const AMBER_PILL = "border-[#9c4c00] bg-[#352000] text-[#ffb000]";
const RED_PILL = "border-[#8a3643] bg-[#30181d] text-[#ff7581]";
const NEUTRAL_PILL = "border-[#34334c] bg-[#201f33] text-[#a8a8be]";

const STATUS_STYLE: Record<string, [string, LucideIcon, string]> = {
  active: [GREEN_PILL, CircleCheck, "Active"],
  open: [GREEN_PILL, CircleCheck, "Open"],
  closed: [GREEN_PILL, CheckCheck, "Closed"],
  redeemed: [GREEN_PILL, CheckCheck, "Redeemed"],
  capped: [BLUE_PILL, ShieldEllipsis, "Capped"],
  settled: [NEUTRAL_PILL, Clock, "Settled"],
  paused: [AMBER_PILL, CirclePause, "Paused"],
  liquidated: [RED_PILL, CircleX, "Liquidated"],
};

function StatusPill({ status }: { status: string }) {
  const [tone, Icon, label] = STATUS_STYLE[status] ?? [
    NEUTRAL_PILL,
    CircleDashed,
    status.charAt(0).toUpperCase() + status.slice(1),
  ];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-2xl border px-[8px] py-[2px] text-xs font-normal leading-[1.2] whitespace-nowrap ${tone}`}
    >
      <Icon aria-hidden="true" size={12} strokeWidth={1.9} />
      <span>{label}</span>
    </span>
  );
}

function IdentifierCell({
  value,
  href,
  external,
  square,
  copied,
  onCopy,
}: {
  value: string;
  href?: string;
  external?: boolean;
  square?: boolean;
  copied: boolean;
  onCopy: (e: React.MouseEvent, text: string) => void;
}) {
  const inner = (
    <>
      {square && (
        <span
          aria-hidden="true"
          className="inline-block size-[13px] shrink-0 rounded-[3px] bg-gradient-to-br from-[#596270] to-[#b0a1c7]"
        />
      )}
      <span className="underline decoration-[#7a8082] underline-offset-4">{shortenAddress(value, 4, 4)}</span>
    </>
  );

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      {href ? (
        <Link
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noreferrer" : undefined}
          onClick={(e) => e.stopPropagation()}
          title={value}
          className="inline-flex items-center gap-2 text-xs text-[#d6d6e6] hover:text-[#F3F4F8]"
        >
          {inner}
        </Link>
      ) : (
        <span title={value} className="inline-flex items-center gap-2 text-xs text-[#d6d6e6]">
          {inner}
        </span>
      )}
      <button
        type="button"
        title="Copy address"
        onClick={(e) => onCopy(e, value)}
        className="rounded p-1 text-[#7c7c98] transition-colors hover:bg-white/[0.06] hover:text-[#F3F4F8]"
      >
        {copied ? <Check className="h-3 w-3 text-[#10B981]" /> : <Copy className="h-3 w-3" />}
      </button>
    </span>
  );
}

export function MarketExplorer({
  overview,
  orders,
}: {
  overview: OverviewResponse | null;
  orders: OrdersResponse | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ExplorerTab>("all");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<MarketSortKey | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [page, setPage] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const markets = overview?.markets ?? [];
  const orderItems = orders?.orders ?? [];
  const stats = overview?.stats;

  const handleTabChange = (next: ExplorerTab) => {
    setTab(next);
    setStatusFilter("all");
    setPage(0);
  };

  const handleSort = (key: MarketSortKey) => {
    setPage(0);
    if (sortKey === key) {
      setSortDir((d) => (d === -1 ? 1 : -1));
    } else {
      setSortKey(key);
      setSortDir(-1);
    }
  };

  const handleCopy = (e: React.MouseEvent, text: string) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(text);
    setCopiedId(text);
    window.setTimeout(() => setCopiedId((cur) => (cur === text ? null : cur)), 1_500);
  };

  const filteredMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (tab === "perp" && m.kind !== "perp") return false;
      if (tab === "event" && m.kind !== "event") return false;
      if (statusFilter !== "all" && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.symbol.toLowerCase().includes(q) ||
        m.appName.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q) ||
        m.oracleLabel.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q)
      );
    });

    if (!sortKey) return list;

    return [...list].sort((a, b) => {
      const val = (item: (typeof list)[number]) => {
        if (sortKey === "price") return item.markPrice;
        if (sortKey === "liquidity") return item.liquidityUsd;
        if (sortKey === "oi") return item.openInterestUsd;
        return item.feeBps;
      };
      return (val(a) - val(b)) * sortDir;
    });
  }, [markets, query, sortDir, sortKey, statusFilter, tab]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orderItems.filter((o) => {
      if (statusFilter !== "all" && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.marketSymbol.toLowerCase().includes(q) ||
        (o.owner?.toLowerCase().includes(q) ?? false) ||
        o.sideLabel.toLowerCase().includes(q) ||
        (o.txSignature?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [orderItems, query, statusFilter]);

  const totalCount = tab === "orders" ? filteredOrders.length : filteredMarkets.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const start = currentPage * PAGE_SIZE;

  const pagedMarkets = filteredMarkets.slice(start, start + PAGE_SIZE);
  const pagedOrders = filteredOrders.slice(start, start + PAGE_SIZE);

  const sortIcon = (key: MarketSortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === -1 ? <ArrowDown className="h-3 w-3 text-[#F3F4F8]" /> : <ArrowUp className="h-3 w-3 text-[#F3F4F8]" />;
  };

  const renderOrderRow = (order: OrderExplorerItem) => (
    <tr
      key={order.id}
      onClick={() => router.push(order.marketHref)}
      className="cursor-pointer transition-colors hover:bg-[#1e1e31]"
    >
      <td className="h-[42px] border-b border-[#232336] px-3 py-2 pl-5 whitespace-nowrap">
        <IdentifierCell
          value={order.id}
          href={order.txSignature ? explorerTxUrl(order.txSignature, overview?.network) : undefined}
          external={Boolean(order.txSignature)}
          square
          copied={copiedId === order.id}
          onCopy={handleCopy}
        />
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 whitespace-nowrap">
        <span className="block max-w-[260px] truncate text-xs font-medium text-[#F3F4F8]">{order.marketSymbol}</span>
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 whitespace-nowrap">
        <span
          className={`text-xs font-semibold ${
            order.sideLabel === "Long" || order.sideLabel === "YES" ? "text-[#10B981]" : "text-[#EF5350]"
          }`}
        >
          {order.sideLabel}
        </span>
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 whitespace-nowrap">
        <StatusPill status={order.status} />
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 text-xs tabular-nums text-[#d6d6e6] whitespace-nowrap">
        {order.kind === "event" ? `${order.sizeUsd.toFixed(2)} shares` : formatUsd(order.sizeUsd)}
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 text-xs tabular-nums text-[#9c9cb4] whitespace-nowrap">
        {order.collateralUsd !== null ? formatUsd(order.collateralUsd) : "—"}
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 text-xs tabular-nums text-[#d6d6e6] whitespace-nowrap">
        {order.entryPrice !== null ? formatPrice(order.entryPrice, order.kind) : "—"}
        {order.exitPrice !== null && (
          <span className="text-[#9c9cb4]"> → {formatPrice(order.exitPrice, order.kind)}</span>
        )}
      </td>

      <td
        className={`h-[42px] border-b border-[#232336] px-3 py-2 text-xs font-medium tabular-nums whitespace-nowrap ${
          order.pnlUsd === null
            ? "text-[#7c7c98]"
            : order.pnlUsd >= 0
              ? "text-[#10B981]"
              : "text-[#EF5350]"
        }`}
      >
        {order.pnlUsd !== null ? formatUsd(order.pnlUsd, { signed: true }) : "—"}
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 whitespace-nowrap">
        {order.owner ? (
          <IdentifierCell
            value={order.owner}
            href={explorerAddressUrl(order.owner, overview?.network)}
            external
            copied={copiedId === order.owner}
            onCopy={handleCopy}
          />
        ) : (
          <span className="text-xs text-[#7c7c98]">—</span>
        )}
      </td>

      <td className="h-[42px] border-b border-[#232336] px-3 py-2 pr-5 text-xs tabular-nums text-[#9c9cb4] whitespace-nowrap">
        {order.timestamp ? formatRelativeTime(order.timestamp) : "—"}
      </td>
    </tr>
  );

  return (
    <section>
      {/* Termbook 3-column toolbar: Search+count | Centered Tabs | Status+Pagination */}
      <div className="mb-3.5 grid grid-cols-1 items-center gap-3 lg:grid-cols-[minmax(220px,1fr)_auto_minmax(0,1fr)] lg:gap-4">
        {/* Search bar with inline result count pill (Meteora #242436 input tone) */}
        <label className="m-0 flex h-[38px] w-full items-center gap-2.5 rounded-[10px] border border-[#32324a] bg-[#242436] px-3 focus-within:border-[#EA6A32]/75">
          <Filter aria-hidden="true" size={16} className="shrink-0 text-[#8f8fa8]" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={tab === "orders" ? "Filter orders" : "Filter markets"}
            className="h-6 w-full min-w-0 border-0 bg-transparent text-sm leading-6 text-[#F3F4F8] placeholder:text-[#8f8fa8] outline-none"
          />
          <span className="min-w-[82px] shrink-0 rounded-md bg-[#34344d] px-2.5 py-1 text-center text-xs leading-[1.2] tabular-nums text-[#c4c4d8]">
            {(tab === "orders" ? !orders : !overview)
              ? "—"
              : `${totalCount} result${totalCount === 1 ? "" : "s"}`}
          </span>
        </label>

        {/* Centered tabs (Meteora orange active tab) */}
        <div role="tablist" aria-label="Explore Calder" className="flex flex-wrap items-center justify-center gap-6 lg:justify-self-center">
          {(
            [
              { id: "all", label: "All markets", count: overview ? markets.length : undefined },
              {
                id: "perp",
                label: "Perps",
                count: overview ? markets.filter((m) => m.kind === "perp").length : undefined,
              },
              {
                id: "event",
                label: "Predictions",
                count: overview ? markets.filter((m) => m.kind === "event").length : undefined,
              },
              { id: "orders", label: "Orders", count: orders ? orderItems.length : undefined },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(item.id)}
                className={`flex min-h-[38px] items-center gap-2 border-0 bg-transparent py-1 text-[15px] transition-colors ${
                  active ? "font-medium text-[#EA6A32]" : "text-[#9c9cb4] hover:text-[#F3F4F8]"
                }`}
              >
                <span>{item.label}</span>
                <span className="rounded-[5px] bg-[#232336] px-[5px] py-[2px] text-[11px] leading-none tabular-nums text-[#9c9cb4]">
                  {item.count ?? "—"}
                </span>
              </button>
            );
          })}
        </div>

        {/* Status dropdown + 4-button pagination */}
        <div className="flex items-center justify-between gap-3 lg:justify-end">
          <Select
            ariaLabel="Filter by status"
            value={statusFilter}
            onChange={(nextStatus) => {
              setStatusFilter(nextStatus);
              setPage(0);
            }}
            options={
              tab === "orders"
                ? [
                    { value: "all", label: "All statuses" },
                    { value: "open", label: "Open" },
                    { value: "closed", label: "Closed" },
                    { value: "capped", label: "Capped" },
                    { value: "redeemed", label: "Redeemed" },
                    { value: "liquidated", label: "Liquidated" },
                  ]
                : [
                    { value: "all", label: "All statuses" },
                    { value: "active", label: "Active" },
                    { value: "settled", label: "Settled" },
                  ]
            }
            className="h-[38px] rounded-[9px] border border-[#2b2b42] bg-[#171725] text-[13px] leading-[1.3] text-[#c4c4d8] hover:border-[#3e3e5c] hover:text-[#F3F4F8] focus-visible:border-[#535275]"
          />

          <div className="flex shrink-0 gap-2" aria-label="Pagination">
            {[
              { label: "First page", Icon: ChevronsLeft, target: 0, disabled: currentPage === 0 },
              { label: "Previous page", Icon: ChevronLeft, target: currentPage - 1, disabled: currentPage === 0 },
              { label: "Next page", Icon: ChevronRight, target: currentPage + 1, disabled: currentPage >= totalPages - 1 },
              { label: "Last page", Icon: ChevronsRight, target: totalPages - 1, disabled: currentPage >= totalPages - 1 },
            ].map(({ label, Icon, target, disabled }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                disabled={disabled}
                onClick={() => setPage(target)}
                className="grid h-[38px] w-[50px] place-items-center rounded-[10px] border border-[#2b2b42] bg-[#171725] text-[#d6d6e6] transition-colors hover:border-[#3e3e5c] hover:bg-[#212135] disabled:opacity-32"
              >
                <Icon aria-hidden="true" size={16} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Meteora #171725 table card with #0f0f1b header band */}
      <div className="overflow-x-auto rounded-[16px] border border-[#26263b] bg-[#171725]">
        {tab === "orders" ? (
          <table className="w-full min-w-[980px] border-collapse text-left text-xs leading-[1.4]">
            <thead className="bg-[#121221]">
              <tr className="border-b border-[#232336] text-[13px] font-medium text-[#8f8fa8]">
                <th className="px-3 py-3 pl-5 font-medium whitespace-nowrap">Order</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Market</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Side</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Size</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Collateral</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Price</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">PnL</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Trader</th>
                <th className="px-3 py-3 pr-5 font-medium whitespace-nowrap">Created</th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {pagedOrders.map(renderOrderRow)}
              {pagedOrders.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-10 text-center text-xs text-[#7c7c98]">
                    {orders ? "No matching orders." : "Loading orders…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[920px] border-collapse text-left text-xs leading-[1.4]">
            <thead className="bg-[#121221]">
              <tr className="border-b border-[#232336] text-[13px] font-medium text-[#8f8fa8]">
                <th className="px-3 py-3 pl-5 font-medium whitespace-nowrap">Market</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Feed</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Trend</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("price")}
                    className="inline-flex items-center gap-1 hover:text-[#F3F4F8]"
                  >
                    <span>Price</span>
                    {sortIcon("price")}
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("liquidity")}
                    className="inline-flex items-center gap-1 hover:text-[#F3F4F8]"
                  >
                    <span>Liquidity</span>
                    {sortIcon("liquidity")}
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("oi")}
                    className="inline-flex items-center gap-1 hover:text-[#F3F4F8]"
                  >
                    <span>Open Interest</span>
                    {sortIcon("oi")}
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("fee")}
                    className="inline-flex items-center gap-1 hover:text-[#F3F4F8]"
                  >
                    <span>Fee</span>
                    {sortIcon("fee")}
                  </button>
                </th>
                <th className="px-3 py-3 pr-5 text-right font-medium whitespace-nowrap" />
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {pagedMarkets.map((market) => {
                const positiveTrend =
                  market.change24hPct !== null
                    ? market.change24hPct >= 0
                    : market.sparkline.length >= 2
                      ? market.sparkline[market.sparkline.length - 1]! >= market.sparkline[0]!
                      : true;

                return (
                  <tr
                    key={market.id}
                    onClick={() => router.push(market.href)}
                    className="group cursor-pointer transition-colors hover:bg-[#1e1e31]"
                  >
                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 pl-5 whitespace-nowrap">
                      <div className="max-w-[340px]">
                        <div className="truncate text-[13px] font-medium text-[#F3F4F8]">{market.symbol}</div>
                        <div className="truncate text-[11px] text-[#7c7c98]">{market.subtitle}</div>
                      </div>
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex rounded-2xl border border-[#32314a] bg-[#1f1e32] px-[7px] py-[2px] text-[11px] leading-[1.2] text-[#b4b4c8]">
                        {market.oracleLabel}
                      </span>
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 whitespace-nowrap">
                      <Sparkline values={market.sparkline} positive={positiveTrend} />
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 whitespace-nowrap">
                      <StatusPill status={market.status} />
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                      <div className="text-[13px] font-medium leading-[1.25] text-[#F3F4F8]">
                        {market.markPrice > 0 ? formatPrice(market.markPrice, market.kind) : "—"}
                      </div>
                      {market.change24hPct !== null && (
                        <div
                          className={`mt-0.5 text-[11px] leading-none ${
                            market.change24hPct >= 0 ? "text-[#10B981]" : "text-[#EF5350]"
                          }`}
                        >
                          {formatPercent(market.change24hPct, { signed: true })}
                        </div>
                      )}
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 text-right tabular-nums text-[13px] font-medium text-[#F3F4F8] whitespace-nowrap">
                      {formatUsd(market.liquidityUsd)}
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 text-right tabular-nums text-[13px] font-medium text-[#F3F4F8] whitespace-nowrap">
                      {formatUsd(market.openInterestUsd)}
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                      <div className="text-[13px] font-medium leading-[1.25] text-[#F3F4F8]">
                        {formatBps(market.feeBps)}
                      </div>
                      {market.borrowAprPct !== null && (
                        <div className="mt-0.5 text-[11px] leading-none text-[#7c7c98]">
                          {market.borrowAprPct.toFixed(1)}% borrow
                        </div>
                      )}
                    </td>

                    <td className="h-[58px] border-b border-[#232336] px-3 py-2.5 pr-5 text-right whitespace-nowrap">
                      <Link
                        href={market.href}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex h-8 items-center rounded-lg border border-[#35344e] bg-[#22203a] px-3.5 text-xs font-medium text-[#F3F4F8] transition-colors group-hover:border-[#EA6A32] group-hover:bg-[#EA6A32]/15 group-hover:text-[#EA6A32]"
                      >
                        {market.status === "active" ? "Trade" : "View"}
                      </Link>
                    </td>
                  </tr>
                );
              })}

              {pagedMarkets.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-xs text-[#7c7c98]">
                    {overview ? "No matching markets." : "Loading markets…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Caption row underneath the table */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#7c7c98] tabular-nums">
        <span>
          {totalCount > 0
            ? `${start + 1}–${Math.min(start + PAGE_SIZE, totalCount)} of ${totalCount} ${
                tab === "orders" ? "Orders" : "Markets"
              }`
            : `0 ${tab === "orders" ? "Orders" : "Markets"}`}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          {stats && (
            <span>
              Vault TVL {formatUsd(stats.vaultTvlUsd)} · Free {formatUsd(stats.freeLiquidityUsd)}
            </span>
          )}
          {overview?.updatedAt && <span>Updated {formatRelativeTime(overview.updatedAt)}</span>}
        </div>
      </div>
    </section>
  );
}
