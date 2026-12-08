"use client";

import React from "react";
import type { OrderBookSnapshot } from "@/lib/types";
import { formatPrice, formatUsd } from "@/lib/format";
import { DepthChart } from "./depth-chart";

interface OrderBookPanelProps {
  orderBook: OrderBookSnapshot;
  mode: "perp" | "event";
  view?: "book" | "depth";
}

export function OrderBookPanel({ orderBook, mode, view = "book" }: OrderBookPanelProps) {
  if (view === "depth") {
    return (
      <div className="flex flex-1 flex-col bg-[#0f0f1b] p-2">
        <DepthChart orderBook={orderBook} mode={mode} height={420} />
      </div>
    );
  }

  const asksToDisplay = [...orderBook.asks].slice(0, 10).reverse();
  const bidsToDisplay = orderBook.bids.slice(0, 10);
  const totalDepth = Math.max(orderBook.bidDepthUsd + orderBook.askDepthUsd, 1);
  const bidSharePct = Math.round((orderBook.bidDepthUsd / totalDepth) * 100);

  return (
    <div className="flex flex-1 flex-col bg-[#0f0f1b] pb-1.5">
      <div className="grid grid-cols-3 px-3.5 pt-2.5 pb-1.5 text-[10px] font-medium uppercase tracking-[0.04em] text-[#637082]">
        <span>Price</span>
        <span className="text-right">{mode === "event" ? "Shares" : "Size"}</span>
        <span className="text-right">Total</span>
      </div>

      <div className="flex flex-1 flex-col justify-end">
        {asksToDisplay.map((level, idx) => (
          <div
            key={`ask-${idx}-${level.price}`}
            className="relative grid grid-cols-3 items-center px-3.5 py-[3.5px] text-[11px] tabular-nums transition-colors hover:bg-white/[0.03]"
          >
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-[#EF5350]/[0.11]"
              style={{ width: `${level.widthPct}%` }}
            />
            <span className="relative z-10 text-[#EF5350]">{formatPrice(level.price, mode)}</span>
            <span className="relative z-10 text-right text-[#D8E0EB]">
              {mode === "event" ? level.size.toFixed(0) : formatUsd(level.size, { compact: true })}
            </span>
            <span className="relative z-10 text-right text-[#8A97AA]">
              {formatUsd(level.total, { compact: true })}
            </span>
          </div>
        ))}
      </div>

      <div className="my-1 border-y border-white/[0.07] bg-white/[0.02] px-3.5 py-2">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <strong className="font-semibold text-[#F3F5F8]">{formatPrice(orderBook.midPrice, mode)}</strong>
          <span className="text-[11px] text-[#637082]">Spread {orderBook.spreadBps.toFixed(1)} bps</span>
        </div>
        <div className="mt-1.5 flex h-1 overflow-hidden rounded-full bg-[#EF5350]/30">
          <div className="h-full bg-[#26A69A]" style={{ width: `${bidSharePct}%` }} />
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-start">
        {bidsToDisplay.map((level, idx) => (
          <div
            key={`bid-${idx}-${level.price}`}
            className="relative grid grid-cols-3 items-center px-3.5 py-[3.5px] text-[11px] tabular-nums transition-colors hover:bg-white/[0.03]"
          >
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-[#26A69A]/[0.11]"
              style={{ width: `${level.widthPct}%` }}
            />
            <span className="relative z-10 text-[#26A69A]">{formatPrice(level.price, mode)}</span>
            <span className="relative z-10 text-right text-[#D8E0EB]">
              {mode === "event" ? level.size.toFixed(0) : formatUsd(level.size, { compact: true })}
            </span>
            <span className="relative z-10 text-right text-[#8A97AA]">
              {formatUsd(level.total, { compact: true })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
