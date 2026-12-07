"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
} from "lightweight-charts";
import { Activity, Check, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import {
  computeBollinger,
  computeEma,
  computeMacd,
  computeRsi,
  computeSma,
  computeVwap,
  type ChartIndicatorId,
  type IndicatorPoint,
} from "@/lib/chart-indicators";
import {
  DEFAULT_BAR_SPACING,
  MAX_BAR_SPACING,
  MIN_BAR_SPACING,
  RIGHT_OFFSET_BARS,
  isFollowingLatest,
  latestLogicalRange,
  preserveLogicalRange,
  zoomLogicalRange,
} from "@/lib/chart-range";
import type { CandleInterval, CandlePoint } from "@/lib/types";
import { formatPercent, formatPrice } from "@/lib/format";

interface OverlayLine {
  title: string;
  price: number;
  color: string;
}

interface PriceChartProps {
  marketKey: string;
  mode: "perp" | "event";
  candles: CandlePoint[];
  sourceLabel: string;
  interval?: CandleInterval;
  onIntervalChange?: (interval: CandleInterval) => void;
  onLoadOlder?: () => Promise<void>;
  hasMore?: boolean;
  loading?: boolean;
  loadingMore?: boolean;
  overlayLines?: OverlayLine[];
}

interface ChartSeriesBundle {
  candles: ISeriesApi<"Candlestick">;
  volume?: ISeriesApi<"Histogram">;
  sma?: ISeriesApi<"Line">;
  ema?: ISeriesApi<"Line">;
  bollingerUpper?: ISeriesApi<"Line">;
  bollingerMiddle?: ISeriesApi<"Line">;
  bollingerLower?: ISeriesApi<"Line">;
  vwap?: ISeriesApi<"Line">;
  rsi?: ISeriesApi<"Line">;
  macd?: ISeriesApi<"Line">;
  macdSignal?: ISeriesApi<"Line">;
  macdHistogram?: ISeriesApi<"Histogram">;
}

const INTERVALS: CandleInterval[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
const AVAILABLE_INDICATORS: Array<{ id: ChartIndicatorId; label: string; pane: string }> = [
  { id: "sma", label: "SMA 20", pane: "Price" },
  { id: "ema", label: "EMA 20", pane: "Price" },
  { id: "bollinger", label: "Bollinger Bands", pane: "Price" },
  { id: "vwap", label: "VWAP", pane: "Price" },
  { id: "rsi", label: "RSI 14", pane: "Oscillator" },
  { id: "macd", label: "MACD 12 26 9", pane: "Oscillator" },
];
const LOAD_MORE_THRESHOLD = 40;

function toLineData(points: IndicatorPoint[]): LineData<UTCTimestamp>[] {
  return points.map((pt) => ({
    time: pt.time as UTCTimestamp,
    value: pt.value,
  }));
}

function lineOpts(color: string, title: string, lineWidth: 1 | 2 = 2) {
  return {
    color,
    crosshairMarkerVisible: false,
    lastValueVisible: false,
    lineWidth,
    priceLineVisible: false,
    title,
  } as const;
}

function sameCandle(a: CandlePoint | undefined, b: CandlePoint | undefined): boolean {
  return Boolean(
    a &&
      b &&
      a.time === b.time &&
      a.open === b.open &&
      a.high === b.high &&
      a.low === b.low &&
      a.close === b.close &&
      (a.volume ?? 0) === (b.volume ?? 0),
  );
}

function formatChartPrice(price: number, mode: "perp" | "event"): string {
  if (mode === "event") {
    const cents = price * 100;
    return `${cents.toFixed(cents < 15 ? 2 : 1)}¢`;
  }
  return formatPrice(price, "perp");
}

export function PriceChart({
  marketKey,
  mode,
  candles,
  sourceLabel,
  interval = "1h",
  onIntervalChange,
  onLoadOlder,
  hasMore = false,
  loading = false,
  loadingMore = false,
  overlayLines = [],
}: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ChartSeriesBundle | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const fittedKeyRef = useRef<string>("");
  const renderedCandlesRef = useRef<CandlePoint[]>([]);
  const loadOlderRef = useRef(onLoadOlder);
  const hasMoreRef = useRef(hasMore);
  const historyPendingRef = useRef(false);
  const indicatorMenuRef = useRef<HTMLDivElement>(null);

  loadOlderRef.current = onLoadOlder;
  hasMoreRef.current = hasMore;

  const [hoverCandle, setHoverCandle] = useState<CandlePoint | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [indicators, setIndicators] = useState<ChartIndicatorId[]>([]);

  const indicatorKey = useMemo(() => [...indicators].sort().join(","), [indicators]);

  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!indicatorMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (indicatorMenuRef.current && !indicatorMenuRef.current.contains(e.target as Node)) {
        setIndicatorMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndicatorMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [indicatorMenuOpen]);

  // Build chart instance once per mode; volume sits inside pane 0 like PNLX so candles keep full height
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    fittedKeyRef.current = "";
    renderedCandlesRef.current = [];
    historyPendingRef.current = false;
    const computedFont = getComputedStyle(container).fontFamily || "ui-sans-serif, system-ui, sans-serif";

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 520,
      layout: {
        background: { type: ColorType.Solid, color: "#0f0f1b" },
        textColor: "#8A97AA",
        fontFamily: computedFont,
        fontSize: container.clientWidth < 600 ? 11 : 12,
        panes: {
          separatorColor: "rgba(255, 255, 255, 0.08)",
          separatorHoverColor: "rgba(255, 255, 255, 0.16)",
          enableResize: false,
        },
      },
      grid: {
        vertLines: { color: "rgba(160, 160, 210, 0.06)" },
        horzLines: { color: "rgba(160, 160, 210, 0.06)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#686886", labelBackgroundColor: "#25253a" },
        horzLine: { color: "#686886", labelBackgroundColor: "#25253a" },
      },
      handleScale: {
        axisDoubleClickReset: true,
        axisPressedMouseMove: { price: true, time: true },
        mouseWheel: false,
        pinch: true,
      },
      handleScroll: {
        horzTouchDrag: true,
        mouseWheel: false,
        pressedMouseMove: true,
        vertTouchDrag: false,
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        minimumWidth: container.clientWidth < 600 ? 64 : 76,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        timeVisible: true,
        secondsVisible: false,
        shiftVisibleRangeOnNewBar: false,
        rightOffset: RIGHT_OFFSET_BARS,
        barSpacing: DEFAULT_BAR_SPACING,
        minBarSpacing: MIN_BAR_SPACING,
        maxBarSpacing: MAX_BAR_SPACING,
      },
      localization: {
        priceFormatter: (price: number) => formatChartPrice(price, mode),
      },
    });

    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        title: "Last",
        upColor: "#26A69A",
        downColor: "#EF5350",
        borderUpColor: "#26A69A",
        borderDownColor: "#EF5350",
        wickUpColor: "#26A69A",
        wickDownColor: "#EF5350",
        priceLineStyle: LineStyle.Dashed,
        priceFormat:
          mode === "event"
            ? { type: "custom", minMove: 0.0001, formatter: (p: number) => formatChartPrice(p, "event") }
            : { type: "price", precision: 3, minMove: 0.001 },
      },
      0,
    );

    const bundle: ChartSeriesBundle = { candles: candleSeries };

    const handleWheel = (event: WheelEvent) => {
      const scale = chart.timeScale();
      const range = scale.getVisibleLogicalRange();
      if (!range) return;
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientWidth : 1;
      const horizontalPan = !event.ctrlKey && !event.metaKey && Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (!horizontalPan) {
        const width = scale.width();
        if (width <= 0) return;
        const x = event.clientX - container.getBoundingClientRect().left;
        scale.setVisibleLogicalRange(
          zoomLogicalRange(range, Math.exp(event.deltaY * multiplier * 0.002), x / width, width),
        );
      } else {
        scale.scrollToPosition(scale.scrollPosition() + (event.deltaX * multiplier) / scale.options().barSpacing, false);
      }
    };
    container.addEventListener("wheel", handleWheel, { passive: false });

    const handleVisibleRange = () => {
      const loader = loadOlderRef.current;
      if (!loader || !hasMoreRef.current || historyPendingRef.current) return;
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range) return;
      const info = candleSeries.barsInLogicalRange(range);
      if (!info || info.barsBefore >= LOAD_MORE_THRESHOLD) return;
      historyPendingRef.current = true;
      void loader().finally(() => {
        historyPendingRef.current = false;
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleRange);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverCandle(null);
        return;
      }
      const datum = param.seriesData.get(candleSeries) as CandlestickData<UTCTimestamp> | undefined;
      if (datum && typeof datum.open === "number") {
        setHoverCandle({
          time: Number(datum.time),
          open: datum.open,
          high: datum.high,
          low: datum.low,
          close: datum.close,
        });
      }
    });

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0) return;
      const w = Math.floor(rect.width);
      const h = Math.max(240, Math.floor(rect.height || 520));
      const following =
        renderedCandlesRef.current.length > 0 &&
        isFollowingLatest(chart.timeScale().getVisibleLogicalRange(), renderedCandlesRef.current.length);
      chart.applyOptions({
        layout: { fontSize: w < 600 ? 11 : 12 },
        rightPriceScale: { minimumWidth: w < 600 ? 64 : 76 },
      });
      chart.resize(w, h, true);
      if (following) chart.timeScale().scrollToPosition(RIGHT_OFFSET_BARS, false);
    });
    observer.observe(container);
    const refreshFont = () => {
      chart.applyOptions({
        layout: { fontFamily: getComputedStyle(container).fontFamily || computedFont },
      });
    };
    document.fonts.addEventListener("loadingdone", refreshFont);

    chartRef.current = chart;
    seriesRef.current = bundle;

    return () => {
      document.fonts.removeEventListener("loadingdone", refreshFont);
      container.removeEventListener("wheel", handleWheel);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleRange);
      observer.disconnect();
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [mode]);

  const sortedCandles = useMemo(() => {
    const deduped = new Map<number, CandlePoint>();
    for (const c of candles) {
      if (Number.isFinite(c.time) && Number.isFinite(c.close)) {
        deduped.set(c.time, c);
      }
    }
    return [...deduped.values()].sort((a, b) => a.time - b.time);
  }, [candles]);

  // Configure technical indicator series & oscillator panes cleanly
  useEffect(() => {
    const chart = chartRef.current;
    const bundle = seriesRef.current;
    if (!chart || !bundle) return;

    const removeIfPresent = <T extends "Line" | "Histogram">(s?: ISeriesApi<T>) => {
      if (s) chart.removeSeries(s);
    };

    removeIfPresent(bundle.sma);
    removeIfPresent(bundle.ema);
    removeIfPresent(bundle.bollingerUpper);
    removeIfPresent(bundle.bollingerMiddle);
    removeIfPresent(bundle.bollingerLower);
    removeIfPresent(bundle.vwap);
    removeIfPresent(bundle.rsi);
    removeIfPresent(bundle.macd);
    removeIfPresent(bundle.macdSignal);
    removeIfPresent(bundle.macdHistogram);

    bundle.sma = undefined;
    bundle.ema = undefined;
    bundle.bollingerUpper = undefined;
    bundle.bollingerMiddle = undefined;
    bundle.bollingerLower = undefined;
    bundle.vwap = undefined;
    bundle.rsi = undefined;
    bundle.macd = undefined;
    bundle.macdSignal = undefined;
    bundle.macdHistogram = undefined;

    if (indicators.includes("sma")) {
      bundle.sma = chart.addSeries(LineSeries, lineOpts("#A985FF", "SMA 20"), 0);
    }
    if (indicators.includes("ema")) {
      bundle.ema = chart.addSeries(LineSeries, lineOpts("#FFAD5C", "EMA 20"), 0);
    }
    if (indicators.includes("bollinger")) {
      bundle.bollingerUpper = chart.addSeries(LineSeries, lineOpts("rgba(115, 157, 255, 0.85)", "BB Upper", 1), 0);
      bundle.bollingerMiddle = chart.addSeries(LineSeries, lineOpts("rgba(115, 157, 255, 0.45)", "BB Mid", 1), 0);
      bundle.bollingerLower = chart.addSeries(LineSeries, lineOpts("rgba(115, 157, 255, 0.85)", "BB Lower", 1), 0);
    }
    if (indicators.includes("vwap")) {
      bundle.vwap = chart.addSeries(LineSeries, lineOpts("#4DC5EE", "VWAP"), 0);
    }

    let nextPane = 1;
    if (indicators.includes("rsi")) {
      bundle.rsi = chart.addSeries(LineSeries, lineOpts("#C993FF", "RSI 14", 2), nextPane);
      bundle.rsi.createPriceLine({
        axisLabelVisible: true,
        color: "rgba(239, 83, 80, 0.4)",
        lineWidth: 1,
        price: 70,
        title: "70",
      });
      bundle.rsi.createPriceLine({
        axisLabelVisible: true,
        color: "rgba(38, 166, 154, 0.4)",
        lineWidth: 1,
        price: 30,
        title: "30",
      });
      nextPane += 1;
    }
    if (indicators.includes("macd")) {
      bundle.macd = chart.addSeries(LineSeries, lineOpts("#65A7FF", "MACD", 2), nextPane);
      bundle.macdSignal = chart.addSeries(LineSeries, lineOpts("#FFAD5C", "Signal", 2), nextPane);
      bundle.macdHistogram = chart.addSeries(
        HistogramSeries,
        {
          priceLineVisible: false,
          lastValueVisible: false,
          title: "Hist",
        },
        nextPane,
      );
    }

    const panes = chart.panes();
    if (panes[0]) panes[0].setStretchFactor(panes.length > 2 ? 3.5 : 4);
    for (let i = 1; i < panes.length; i += 1) {
      panes[i]?.setStretchFactor(1);
    }
  }, [indicatorKey, mode, indicators]);

  // Populate candles cleanly using incremental update() on live ticks & range preservation on history loads
  useEffect(() => {
    const chart = chartRef.current;
    const bundle = seriesRef.current;
    if (!chart || !bundle) return;

    const previous = renderedCandlesRef.current;
    const key = `${marketKey}:${interval}:${mode}`;
    const scopeChanged = fittedKeyRef.current !== key;
    const logicalRange = chart.timeScale().getVisibleLogicalRange();
    const preservedRange =
      !scopeChanged && previous.length > 0
        ? preserveLogicalRange(logicalRange, previous, sortedCandles, isFollowingLatest(logicalRange, previous.length))
        : undefined;

    const canIncrementallyUpdate =
      !scopeChanged &&
      previous.length > 0 &&
      sortedCandles.length >= previous.length &&
      sortedCandles.length <= previous.length + 1 &&
      previous.slice(0, -1).every((c, idx) => sameCandle(c, sortedCandles[idx])) &&
      previous[previous.length - 1]?.time === sortedCandles[previous.length - 1]?.time;

    if (canIncrementallyUpdate) {
      const updatedPrev = sortedCandles[previous.length - 1]!;
      bundle.candles.update({
        time: updatedPrev.time as UTCTimestamp,
        open: updatedPrev.open,
        high: updatedPrev.high,
        low: updatedPrev.low,
        close: updatedPrev.close,
      });
      if (sortedCandles.length > previous.length) {
        const added = sortedCandles[sortedCandles.length - 1]!;
        bundle.candles.update({
          time: added.time as UTCTimestamp,
          open: added.open,
          high: added.high,
          low: added.low,
          close: added.close,
        });
      }
    } else {
      bundle.candles.setData(
        sortedCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    }

    // Volume overlaid smoothly at the bottom 22% of pane 0 when non-zero volume exists
    const hasVolume = sortedCandles.some((c) => (c.volume ?? 0) > 0);
    if (hasVolume) {
      if (!bundle.volume) {
        bundle.volume = chart.addSeries(
          HistogramSeries,
          {
            base: 0,
            lastValueVisible: false,
            priceFormat: { type: "volume" },
            priceLineVisible: false,
            priceScaleId: "volume",
            title: "Volume",
          },
          0,
        );
        bundle.volume.priceScale().applyOptions({
          borderVisible: false,
          scaleMargins: { bottom: 0.02, top: 0.78 },
          visible: false,
        });
      }
      bundle.candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.25 } });
      bundle.volume.setData(
        sortedCandles.map(
          (c): HistogramData<UTCTimestamp> => ({
            time: c.time as UTCTimestamp,
            value: Math.max(0, c.volume ?? 0),
            color:
              (c.volume ?? 0) <= 0
                ? "rgba(0,0,0,0)"
                : c.close >= c.open
                  ? "rgba(38, 166, 154, 0.42)"
                  : "rgba(239, 83, 80, 0.42)",
          }),
        ),
      );
    } else {
      if (bundle.volume) {
        chart.removeSeries(bundle.volume);
        bundle.volume = undefined;
      }
      bundle.candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
    }

    if (bundle.sma) bundle.sma.setData(toLineData(computeSma(sortedCandles)));
    if (bundle.ema) bundle.ema.setData(toLineData(computeEma(sortedCandles)));
    if (bundle.bollingerUpper || bundle.bollingerMiddle || bundle.bollingerLower) {
      const bands = computeBollinger(sortedCandles);
      bundle.bollingerUpper?.setData(toLineData(bands.upper));
      bundle.bollingerMiddle?.setData(toLineData(bands.middle));
      bundle.bollingerLower?.setData(toLineData(bands.lower));
    }
    if (bundle.vwap) bundle.vwap.setData(toLineData(computeVwap(sortedCandles)));
    if (bundle.rsi) bundle.rsi.setData(toLineData(computeRsi(sortedCandles)));
    if (bundle.macd || bundle.macdSignal || bundle.macdHistogram) {
      const m = computeMacd(sortedCandles);
      bundle.macd?.setData(toLineData(m.macd));
      bundle.macdSignal?.setData(toLineData(m.signal));
      bundle.macdHistogram?.setData(
        m.histogram.map(
          (pt): HistogramData<UTCTimestamp> => ({
            time: pt.time as UTCTimestamp,
            value: pt.value,
            color: pt.value >= 0 ? "rgba(38, 166, 154, 0.55)" : "rgba(239, 83, 80, 0.55)",
          }),
        ),
      );
    }

    renderedCandlesRef.current = sortedCandles;

    if (scopeChanged && sortedCandles.length > 0) {
      const range = latestLogicalRange(sortedCandles.length, chart.timeScale().width());
      if (range) chart.timeScale().setVisibleLogicalRange(range);
      fittedKeyRef.current = key;
    } else if (preservedRange && !canIncrementallyUpdate) {
      chart.timeScale().setVisibleLogicalRange(preservedRange);
    }
  }, [indicatorKey, interval, marketKey, mode, sortedCandles]);

  // Overlay entry / cap / liquidation price lines from order ticket
  useEffect(() => {
    const candleSeries = seriesRef.current?.candles;
    if (!candleSeries) return;
    for (const old of priceLinesRef.current) {
      candleSeries.removePriceLine(old);
    }
    priceLinesRef.current = overlayLines
      .filter((l) => Number.isFinite(l.price) && l.price > 0)
      .map((line) =>
        candleSeries.createPriceLine({
          price: line.price,
          color: line.color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: line.title,
        }),
      );
  }, [overlayLines]);

  const handleReset = () => {
    const chart = chartRef.current;
    if (!chart) return;
    seriesRef.current?.candles.priceScale().setAutoScale(true);
    const total = renderedCandlesRef.current.length;
    const range = latestLogicalRange(total, chart.timeScale().width());
    if (range) chart.timeScale().setVisibleLogicalRange(range);
  };

  const toggleIndicator = (id: ChartIndicatorId) => {
    setIndicators((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const latestCandle = sortedCandles[sortedCandles.length - 1] ?? null;
  const shown = hoverCandle ?? latestCandle;
  const candleDeltaPct =
    shown && shown.open > 0 ? ((shown.close - shown.open) / shown.open) * 100 : null;

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-[#0f0f1b]"
          : "flex flex-col bg-[#0f0f1b]"
      }
    >
      {/* PNLX-style Chart Toolbar */}
      <div className="flex h-10 items-center justify-between border-b border-white/[0.07] px-3.5">
        <div className="flex items-center gap-0.5">
          {onIntervalChange ? (
            INTERVALS.map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={interval === tf}
                onClick={() => onIntervalChange(tf)}
                className={`rounded px-2 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                  interval === tf
                    ? "bg-white/[0.08] text-[#F3F5F8]"
                    : "text-[#8A97AA] hover:text-[#F3F5F8]"
                }`}
              >
                {tf}
              </button>
            ))
          ) : (
            <span className="px-1 text-[11px] font-medium text-[#8A97AA]">{interval}</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {(loading || loadingMore) && (
            <span className="text-[10px] text-[#637082]">
              {loadingMore ? "Loading history…" : "Loading…"}
            </span>
          )}

          {/* Technical Indicators Popover */}
          <div ref={indicatorMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIndicatorMenuOpen((v) => !v)}
              className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                indicators.length > 0 || indicatorMenuOpen
                  ? "bg-white/[0.08] text-[#F3F5F8]"
                  : "text-[#8A97AA] hover:bg-white/[0.04] hover:text-[#F3F5F8]"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Indicators</span>
              {indicators.length > 0 && (
                <span className="rounded bg-[#EA6A32]/20 px-1 text-[10px] font-semibold text-[#EA6A32]">
                  {indicators.length}
                </span>
              )}
            </button>

            {indicatorMenuOpen && (
              <div className="absolute right-0 top-full z-40 mt-1 w-56 rounded-lg border border-[#2d2d45] bg-[#171725] p-1.5 shadow-2xl">
                <div className="mb-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#637082]">
                  Indicators
                </div>
                {AVAILABLE_INDICATORS.map((ind) => {
                  const active = indicators.includes(ind.id);
                  return (
                    <button
                      key={ind.id}
                      type="button"
                      onClick={() => toggleIndicator(ind.id)}
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.05]"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                            active
                              ? "border-[#EA6A32] bg-[#EA6A32] text-[#0f0f1b]"
                              : "border-white/[0.2]"
                          }`}
                        >
                          {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <span className={active ? "font-medium text-[#F3F5F8]" : "text-[#D8E0EB]"}>
                          {ind.label}
                        </span>
                      </span>
                      <span className="text-[10px] text-[#637082]">{ind.pane}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            title="Reset chart view"
            onClick={handleReset}
            className="rounded p-1.5 text-[#8A97AA] transition-colors hover:bg-white/[0.05] hover:text-[#F3F5F8]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={fullscreen ? "Exit fullscreen" : "Fullscreen chart"}
            onClick={() => setFullscreen((v) => !v)}
            className="rounded p-1.5 text-[#8A97AA] transition-colors hover:bg-white/[0.05] hover:text-[#F3F5F8]"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Chart canvas + OHLC legend */}
      <div className="relative flex flex-1 flex-col">
        {shown && (
          <div
            title={sourceLabel || undefined}
            className="pointer-events-none absolute left-3.5 top-2 z-10 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums"
          >
            <span className="text-[#8A97AA]">
              O <strong className="font-medium text-[#F3F5F8]">{formatChartPrice(shown.open, mode)}</strong>
            </span>
            <span className="text-[#8A97AA]">
              H <strong className="font-medium text-[#26A69A]">{formatChartPrice(shown.high, mode)}</strong>
            </span>
            <span className="text-[#8A97AA]">
              L <strong className="font-medium text-[#EF5350]">{formatChartPrice(shown.low, mode)}</strong>
            </span>
            <span className="text-[#8A97AA]">
              C <strong className="font-medium text-[#F3F5F8]">{formatChartPrice(shown.close, mode)}</strong>
            </span>
            {candleDeltaPct !== null && (
              <span className={candleDeltaPct >= 0 ? "text-[#26A69A]" : "text-[#EF5350]"}>
                {formatPercent(candleDeltaPct, { signed: true })}
              </span>
            )}
          </div>
        )}
        <div
          ref={containerRef}
          className={`w-full ${fullscreen ? "flex-1 min-h-[420px]" : "h-[460px] lg:h-[520px]"}`}
        />
      </div>
    </div>
  );
}
