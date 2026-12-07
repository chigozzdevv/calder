"use client";

import React, { useId } from "react";

interface SparklineProps {
  values: number[];
  positive?: boolean;
  width?: number;
  height?: number;
}

/**
 * Computes Fritsch-Carlson monotone cubic Bezier SVG path segments so smooth
 * sparklines never overshoot local extrema across sharp probability moves.
 */
function buildSmoothPaths(points: Array<{ x: number; y: number }>, height: number) {
  const n = points.length;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1]!.x - points[i]!.x || 1;
    slopes.push((points[i + 1]!.y - points[i]!.y) / dx);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0] ?? 0;
  tangents[n - 1] = slopes[n - 2] ?? 0;

  for (let i = 1; i < n - 1; i++) {
    const prev = slopes[i - 1]!;
    const next = slopes[i]!;
    tangents[i] = prev * next <= 0 ? 0 : (2 * prev * next) / (prev + next);
  }

  const first = points[0]!;
  let linePath = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;

  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = p0.y + tangents[i]! * dx;
    const cp2x = p1.x - dx;
    const cp2y = p1.y - tangents[i + 1]! * dx;
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  const last = points[n - 1]!;
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height.toFixed(2)} L ${first.x.toFixed(2)} ${height.toFixed(2)} Z`;
  return { linePath, areaPath };
}

export function Sparkline({ values, positive = true, width = 112, height = 32 }: SparklineProps) {
  const rawId = useId();
  const gradientId = `spark-fill-${rawId.replace(/:/g, "")}`;

  if (!values.length) {
    return (
      <div
        className="flex items-center text-xs text-[#6e6d88]"
        style={{ width, height }}
      >
        —
      </div>
    );
  }

  const safe = values.length === 1 ? [values[0]!, values[0]!] : values;
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min;
  const padY = 4;
  const plotHeight = Math.max(1, height - padY * 2);
  const stepX = width / (safe.length - 1);

  const points = safe.map((v, idx) => ({
    x: idx * stepX,
    y: span === 0 ? height / 2 : height - padY - ((v - min) / span) * plotHeight,
  }));

  const { linePath, areaPath } = buildSmoothPaths(points, height);
  const stroke = positive ? "#10B981" : "#F43F5E";

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.24" />
          <stop offset="65%" stopColor={stroke} stopOpacity="0.06" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
