"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CandleInterval, CandlePoint } from "@/lib/types";
import { intervalSeconds } from "@/lib/chart-range";
import { api } from "@/lib/api";

export interface CandlesResponse {
  candles: CandlePoint[];
  source: string;
  interval: CandleInterval;
  hasMore: boolean;
  fetchedAt: number;
}

export interface StreamCandlePayload {
  candle: CandlePoint;
  checkedAt: number;
  interval: CandleInterval;
  symbol: string;
}

const MAX_RETAINED_CANDLES = 5_000;
const BATCH_LIMIT = 300;

function isValidCandle(c: CandlePoint): boolean {
  return (
    Number.isFinite(c.time) &&
    c.time > 0 &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.open > 0 &&
    c.close > 0 &&
    c.high > 0 &&
    c.low > 0
  );
}

export function mergeCandles(base: CandlePoint[], updates: CandlePoint[]): CandlePoint[] {
  const map = new Map<number, CandlePoint>();
  for (const item of base) {
    if (isValidCandle(item)) map.set(item.time, item);
  }
  for (const item of updates) {
    if (!isValidCandle(item)) continue;
    const prev = map.get(item.time);
    map.set(item.time, {
      ...item,
      volume:
        item.volume !== undefined || prev?.volume !== undefined
          ? Math.max(prev?.volume ?? 0, item.volume ?? 0)
          : undefined,
    });
  }
  return [...map.values()].sort((a, b) => a.time - b.time).slice(-MAX_RETAINED_CANDLES);
}

interface UseMarketCandlesOptions {
  marketId: string;
  mode: "perp" | "event";
  interval: CandleInterval;
  symbol?: string;
  venueMarket?: string;
  tokenId?: string;
  initialCandles?: CandlePoint[];
  initialSource?: string;
  livePrice?: number;
}

/** Manages fast candle loading, live SSE bar ticks, and left-pan history pagination. */
export function useMarketCandles({
  marketId,
  mode,
  interval,
  symbol,
  venueMarket,
  tokenId,
  initialCandles,
  initialSource,
  livePrice,
}: UseMarketCandlesOptions) {
  const scope = `${mode}:${marketId}:${interval}`;
  const coin = (symbol ?? "SOL").replace(/\s*Perp$/i, "").split("/")[0]?.trim() || "SOL";

  const [state, setState] = useState<{
    scope: string;
    candles: CandlePoint[];
    source: string;
    hasMore: boolean;
    loading: boolean;
    loadingMore: boolean;
    streamLive: boolean;
  }>(() => ({
    scope,
    candles: initialCandles && initialCandles.length > 0 ? mergeCandles([], initialCandles) : [],
    source: initialSource ?? "",
    hasMore: mode === "perp",
    loading: !initialCandles?.length,
    loadingMore: false,
    streamLive: false,
  }));

  const scopeRef = useRef(scope);
  const loadingMoreRef = useRef(false);
  scopeRef.current = scope;

  if (state.scope !== scope) {
    loadingMoreRef.current = false;
    setState({
      scope,
      candles:
        interval === "1h" && initialCandles && initialCandles.length > 0
          ? mergeCandles([], initialCandles)
          : [],
      source: initialSource ?? "",
      hasMore: mode === "perp",
      loading: !(interval === "1h" && initialCandles && initialCandles.length > 0),
      loadingMore: false,
      streamLive: false,
    });
  }

  // Seed initial candles immediately once parent finishes its first detail fetch
  useEffect(() => {
    if (interval !== "1h" || !initialCandles || initialCandles.length === 0) return;
    setState((curr) => {
      if (curr.scope !== scope) return curr;
      const merged = mergeCandles(curr.candles, initialCandles);
      return {
        ...curr,
        candles: merged,
        source: initialSource || curr.source,
        loading: false,
      };
    });
  }, [initialCandles, initialSource, interval, scope]);

  // Fetch fast dedicated candle snapshots + subscribe to live Perp SSE stream
  useEffect(() => {
    if (!marketId && mode === "event") return;
    const activeScope = scope;
    let cancelled = false;
    const controller = new AbortController();
    let es: EventSource | null = null;
    let pollId: number | null = null;

    const buildQuery = (extra = "") => {
      const qs = new URLSearchParams({
        mode,
        interval,
        limit: String(BATCH_LIMIT),
      });
      if (mode === "perp") {
        qs.set("symbol", coin);
      } else {
        if (venueMarket) qs.set("venueMarket", venueMarket);
        if (tokenId) qs.set("tokenId", tokenId);
      }
      return api(`/api/markets/candles?${qs.toString()}${extra}`);
    };

    const loadSnapshot = async () => {
      try {
        const res = await fetch(buildQuery(), {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || cancelled || scopeRef.current !== activeScope) return;
        const data = (await res.json()) as CandlesResponse;
        if (cancelled || scopeRef.current !== activeScope) return;
        setState((curr) => {
          if (curr.scope !== activeScope) return curr;
          const merged = mergeCandles(curr.candles, data.candles);
          return {
            ...curr,
            candles: merged,
            source: data.source || curr.source,
            hasMore: curr.hasMore && merged.length < MAX_RETAINED_CANDLES ? data.hasMore : curr.hasMore,
            loading: false,
          };
        });
      } catch {
        if (!cancelled && scopeRef.current === activeScope) {
          setState((curr) => (curr.scope === activeScope ? { ...curr, loading: false } : curr));
        }
      }
    };

    void loadSnapshot();

    if (mode === "perp" && typeof EventSource !== "undefined") {
      es = new EventSource(
        api(`/api/markets/candles/stream?symbol=${encodeURIComponent(coin)}&interval=${encodeURIComponent(interval)}`),
      );
      es.addEventListener("candle", (event) => {
        if (cancelled || scopeRef.current !== activeScope || !(event instanceof MessageEvent)) return;
        try {
          const payload = JSON.parse(event.data) as StreamCandlePayload;
          if (payload.interval !== interval || !isValidCandle(payload.candle)) return;
          setState((curr) => {
            if (curr.scope !== activeScope) return curr;
            return {
              ...curr,
              candles: mergeCandles(curr.candles, [payload.candle]),
              loading: false,
              streamLive: true,
            };
          });
        } catch {
          // Ignore malformed stream frames.
        }
      });
      es.addEventListener("health", (event) => {
        if (cancelled || scopeRef.current !== activeScope || !(event instanceof MessageEvent)) return;
        try {
          const h = JSON.parse(event.data) as { available?: boolean };
          if (typeof h.available === "boolean") {
            setState((curr) => (curr.scope === activeScope ? { ...curr, streamLive: Boolean(h.available) } : curr));
          }
        } catch {
          // Ignore malformed health frames.
        }
      });
    }

    // Light snapshot reconciliation every 8s (perp) or 12s (event)
    pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadSnapshot();
    }, mode === "perp" ? 8_000 : 12_000);

    return () => {
      cancelled = true;
      controller.abort();
      es?.close();
      if (pollId !== null) window.clearInterval(pollId);
    };
  }, [coin, interval, marketId, mode, scope, tokenId, venueMarket]);

  // Load older candles when the user pans close to the left edge
  const loadOlder = useCallback(async () => {
    if (
      mode !== "perp" ||
      loadingMoreRef.current ||
      !state.hasMore ||
      state.candles.length === 0 ||
      state.candles.length >= MAX_RETAINED_CANDLES
    ) {
      return;
    }
    const activeScope = scope;
    const earliest = state.candles[0]?.time;
    if (!earliest || !Number.isFinite(earliest)) return;

    const step = intervalSeconds(interval);
    const to = earliest - 1;
    const from = Math.max(1, to - step * BATCH_LIMIT);
    loadingMoreRef.current = true;
    setState((curr) => (curr.scope === activeScope ? { ...curr, loadingMore: true } : curr));

    try {
      const qs = new URLSearchParams({
        mode: "perp",
        symbol: coin,
        interval,
        limit: String(BATCH_LIMIT),
        from: String(from),
        to: String(to),
      });
      const res = await fetch(api(`/api/markets/candles?${qs.toString()}`), {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok || scopeRef.current !== activeScope) return;
      const data = (await res.json()) as CandlesResponse;
      if (scopeRef.current !== activeScope) return;

      setState((curr) => {
        if (curr.scope !== activeScope) return curr;
        const older = data.candles.filter((c) => c.time < earliest);
        const merged = mergeCandles(older, curr.candles);
        const progressed = merged.length > 0 && merged[0]!.time < earliest;
        return {
          ...curr,
          candles: merged,
          hasMore: progressed && merged.length < MAX_RETAINED_CANDLES && data.hasMore,
          loadingMore: false,
        };
      });
    } catch {
      if (scopeRef.current === activeScope) {
        setState((curr) => (curr.scope === activeScope ? { ...curr, loadingMore: false } : curr));
      }
    } finally {
      loadingMoreRef.current = false;
      if (scopeRef.current === activeScope) {
        setState((curr) => (curr.scope === activeScope && curr.loadingMore ? { ...curr, loadingMore: false } : curr));
      }
    }
  }, [coin, interval, mode, scope, state.candles, state.hasMore]);

  // Keep the latest bar synced with live poll mid only when SSE stream is not actively streaming
  const liveSyncedCandles = useMemo(() => {
    if (
      state.streamLive ||
      !livePrice ||
      !Number.isFinite(livePrice) ||
      livePrice <= 0 ||
      state.candles.length === 0
    ) {
      return state.candles;
    }
    const step = intervalSeconds(interval);
    const nowBucket = Math.floor(Date.now() / 1000 / step) * step;
    const last = state.candles[state.candles.length - 1]!;
    if (nowBucket > last.time) {
      return [
        ...state.candles,
        {
          time: nowBucket,
          open: last.close,
          high: Math.max(last.close, livePrice),
          low: Math.min(last.close, livePrice),
          close: livePrice,
          volume: 0,
        },
      ];
    }
    if (nowBucket === last.time && Math.abs(last.close - livePrice) > 1e-9) {
      return [
        ...state.candles.slice(0, -1),
        {
          ...last,
          high: Math.max(last.high, livePrice),
          low: Math.min(last.low, livePrice),
          close: livePrice,
        },
      ];
    }
    return state.candles;
  }, [interval, livePrice, state.candles]);

  return {
    candles: liveSyncedCandles,
    source: state.source,
    hasMore: state.hasMore,
    loading: state.loading,
    loadingMore: state.loadingMore,
    streamLive: state.streamLive,
    loadOlder,
  };
}
