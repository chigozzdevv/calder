"use client";

import React, { useMemo, useState } from "react";
import type { OrderBookSnapshot } from "@/lib/types";
import { formatPrice, formatUsd } from "@/lib/format";

interface DepthChartProps {
  orderBook: OrderBookSnapshot;
  mode: "perp" | "event";
  height?: number;
}

export function DepthChart({ orderBook, mode, height = 430 }: DepthChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartData = useMemo(() => {
    const bidsAsc = [...orderBook.bids].sort((a, b) => a.price - b.price);
    const asksAsc = [...orderBook.asks].sort((a, b) => a.price - b.price);

    const pts: Array<{ price: number; depth: number; side: "bid" | "ask" }> = [];
    for (const b of bidsAsc) pts.push({ price: b.price, depth: b.total, side: "bid" });
    for (const a of asksAsc) pts.push({ price: a.price, depth: a.total, side: "ask" });

    if (pts.length < 2) return null;

    const minPrice = pts[0]!.price;
    const maxPrice = pts[pts.length - 1]!.price;
    const priceSpan = maxPrice - minPrice || 1;
    const maxDepth = Math.max(...pts.map((p) => p.depth), 1);

    const bidPoints = pts.filter((p) => p.side === "bid");
    const askPoints = pts.filter((p) => p.side === "ask");

    const width = 320;
    const padX = 8;
    const padTop = 18;
    const padBottom = 26;
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    const toX = (p: number) => padX + ((p - minPrice) / priceSpan) * usableW;
    const toY = (d: number) => padTop + usableH - (d / maxDepth) * usableH;

    const buildArea = (sidePts: typeof pts) => {
      if (!sidePts.length) return { line: "", area: "" };
      const coords = sidePts.map((pt) => `${toX(pt.price).toFixed(1)},${toY(pt.depth).toFixed(1)}`);
      const firstX = toX(sidePts[0]!.price).toFixed(1);
      const lastX = toX(sidePts[sidePts.length - 1]!.price).toFixed(1);
      const baseY = (padTop + usableH).toFixed(1);
      return {
        line: coords.join(" "),
        area: `${firstX},${baseY} ${coords.join(" ")} ${lastX},${baseY}`,
      };
    };

    return {
      width,
      height,
      padTop,
      usableH,
      pts,
      bidSvg: buildArea(bidPoints),
      askSvg: buildArea(askPoints),
      midX: toX(orderBook.midPrice),
      toX,
      toY,
      minPrice,
      maxPrice,
    };
  }, [height, orderBook]);

  if (!chartData) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-[#637082]">
        No depth levels available.
      </div>
    );
  }

  const hovered = hoverIdx !== null ? chartData.pts[hoverIdx] : null;

  return (
    <div className="flex h-full flex-col justify-between p-3 select-none">
      <div className="flex items-center justify-between text-[11px]">
        {hovered ? (
          <span className="font-mono-num text-[#F3F5F8]">
            <strong className={hovered.side === "bid" ? "text-[#10B981]" : "text-[#F43F5E]"}>
              {hovered.side === "bid" ? "Bid" : "Ask"} {formatPrice(hovered.price, mode)}
            </strong>{" "}
            · {formatUsd(hovered.depth, { compact: true })}
          </span>
        ) : (
          <span className="font-mono-num text-[#8A97AA]">Mid {formatPrice(orderBook.midPrice, mode)}</span>
        )}
        <span className="font-mono-num text-[#637082]">
          {formatUsd(orderBook.bidDepthUsd + orderBook.askDepthUsd, { compact: true })}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chartData.width} ${chartData.height}`}
        className="w-full flex-1 overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chartData.width;
          let bestIdx = 0;
          let bestDist = Infinity;
          chartData.pts.forEach((pt, idx) => {
            const dist = Math.abs(chartData.toX(pt.price) - relX);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = idx;
            }
          });
          setHoverIdx(bestIdx);
        }}
      >
        <defs>
          <linearGradient id="calderBidFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="calderAskFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {chartData.bidSvg.area && <polygon points={chartData.bidSvg.area} fill="url(#calderBidFill)" />}
        {chartData.bidSvg.line && (
          <polyline fill="none" stroke="#10B981" strokeWidth="1.75" points={chartData.bidSvg.line} />
        )}

        {chartData.askSvg.area && <polygon points={chartData.askSvg.area} fill="url(#calderAskFill)" />}
        {chartData.askSvg.line && (
          <polyline fill="none" stroke="#F43F5E" strokeWidth="1.75" points={chartData.askSvg.line} />
        )}

        <line
          x1={chartData.midX}
          y1={chartData.padTop}
          x2={chartData.midX}
          y2={chartData.padTop + chartData.usableH}
          stroke="#4E5B6E"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {hovered && (
          <circle
            cx={chartData.toX(hovered.price)}
            cy={chartData.toY(hovered.depth)}
            r="3.5"
            fill={hovered.side === "bid" ? "#10B981" : "#F43F5E"}
            stroke="#0f0f1b"
            strokeWidth="1.5"
          />
        )}

        <text x="8" y={chartData.height - 6} fill="#637082" fontSize="10" className="font-mono-num">
          {formatPrice(chartData.minPrice, mode)}
        </text>
        <text
          x={chartData.width / 2}
          y={chartData.height - 6}
          textAnchor="middle"
          fill="#8A97AA"
          fontSize="10"
          className="font-mono-num"
        >
          {formatPrice(orderBook.midPrice, mode)}
        </text>
        <text
          x={chartData.width - 8}
          y={chartData.height - 6}
          textAnchor="end"
          fill="#637082"
          fontSize="10"
          className="font-mono-num"
        >
          {formatPrice(chartData.maxPrice, mode)}
        </text>
      </svg>
    </div>
  );
}
