"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { CandleInterval, EventMarketDetailResponse, PerpMarketDetailResponse } from "@/lib/types";
import { useMarketCandles } from "@/lib/use-market-candles";
import { api } from "@/lib/api";
import { useWallet } from "@/components/wallet-provider";
import { MarketHeader } from "./market-header";
import { PriceChart } from "./price-chart";
import { OrderBookPanel } from "./order-book";
import { OrderTicket } from "./order-ticket";
import { PositionsPanel } from "./positions-panel";

type RightRailTab = "trade" | "book" | "depth";

export function TradingWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { overview, prefetchedPerp, prefetchedEvent } = useWallet();

  const urlMarketId = searchParams.get("market");
  const markets = overview?.markets ?? [];
  const defaultPerpId = prefetchedPerp?.market.address || markets.find((m) => m.kind === "perp")?.id || "";
  const selectedMarketId = urlMarketId || defaultPerpId || markets[0]?.id || "";
  const selectedMeta = markets.find((m) => m.id === selectedMarketId);

  const [interval, setInterval] = useState<CandleInterval>("1h");
  const [railTab, setRailTab] = useState<RightRailTab>("trade");
  const [desktopBookView, setDesktopBookView] = useState<"book" | "depth">("book");
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [rulesOverflow, setRulesOverflow] = useState(false);
  const rulesTextRef = useRef<HTMLParagraphElement | null>(null);
  const [perpDetail, setPerpDetail] = useState<PerpMarketDetailResponse | null>(null);
  const [eventDetail, setEventDetail] = useState<EventMarketDetailResponse | null>(null);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [overlayLines, setOverlayLines] = useState<Array<{ title: string; price: number; color: string }>>([]);

  const resolvedMode: "perp" | "event" =
    selectedMeta?.kind ??
    (urlMarketId && prefetchedEvent?.market.address === urlMarketId
      ? "event"
      : eventDetail && eventDetail.market.address === selectedMarketId
        ? "event"
        : "perp");

  const activePerp =
    perpDetail?.market.address === selectedMarketId
      ? perpDetail
      : resolvedMode === "perp" && (!selectedMarketId || prefetchedPerp?.market.address === selectedMarketId)
        ? prefetchedPerp
        : null;

  const activeEvent =
    eventDetail?.market.address === selectedMarketId
      ? eventDetail
      : resolvedMode === "event" && prefetchedEvent?.market.address === selectedMarketId
        ? prefetchedEvent
        : null;

  const loadMarketDetail = useCallback(
    async (marketId: string, kind: "perp" | "event", tf: CandleInterval, silent = false) => {
      if (!silent) setLoadingMarket(true);
      try {
        const res =
          kind === "perp"
            ? await fetch(api(`/api/markets/perp?${marketId ? `market=${encodeURIComponent(marketId)}&` : ""}interval=${tf}`), { cache: "no-store" })
            : await fetch(api(`/api/markets/event${marketId ? `?market=${encodeURIComponent(marketId)}` : ""}`), { cache: "no-store" });
        if (!res.ok) {
          setDetailError(res.status === 404 ? "Market not found." : "Market data is unavailable. Retrying…");
          return;
        }
        setDetailError(null);
        if (kind === "perp") {
          setPerpDetail((await res.json()) as PerpMarketDetailResponse);
          setEventDetail(null);
        } else {
          setEventDetail((await res.json()) as EventMarketDetailResponse);
          setPerpDetail(null);
        }
      } catch {
        setDetailError("Market data is unavailable. Retrying…");
      } finally {
        if (!silent) setLoadingMarket(false);
      }
    },
    [],
  );

  const loadedKey = useRef<string | null>(null);
  useEffect(() => {
    // Until the market list arrives, a linked address could be either kind.
    const kindKnown = Boolean(selectedMeta) || overview !== null || activePerp || activeEvent;
    if (urlMarketId && !kindKnown) return;
    const key = `${resolvedMode}:${selectedMarketId}:${interval}`;
    const missing = resolvedMode === "perp" ? !activePerp : !activeEvent;
    if (loadedKey.current === key && !missing) return;
    loadedKey.current = key;
    void loadMarketDetail(selectedMarketId, resolvedMode, interval);
  }, [activeEvent, activePerp, interval, loadMarketDetail, overview, resolvedMode, selectedMarketId, selectedMeta, urlMarketId]);

  const handleSelectMarket = useCallback(
    (marketId: string) => {
      setRulesExpanded(false);
      router.replace(`/trade?market=${encodeURIComponent(marketId)}`, { scroll: false });
    },
    [router],
  );

  const handleIntervalChange = useCallback((nextTf: CandleInterval) => {
    setInterval(nextTf);
  }, []);

  // Measure whether prediction rules actually overflow 2 lines before showing Read more
  useEffect(() => {
    const el = rulesTextRef.current;
    if (!el || resolvedMode !== "event") {
      setRulesOverflow(false);
      return;
    }
    const measure = () => {
      if (!rulesExpanded) {
        setRulesOverflow(el.scrollHeight > el.clientHeight + 2);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeEvent?.market.address, activeEvent?.market.rules, resolvedMode, rulesExpanded]);

  // Refresh the book, depth and mark every 3 s while the page is visible.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void loadMarketDetail(selectedMarketId, resolvedMode, interval, true);
    }, 3_000);
    return () => window.clearInterval(id);
  }, [interval, loadMarketDetail, resolvedMode, selectedMarketId]);

  const handleAfterTrade = useCallback(async () => {
    await loadMarketDetail(selectedMarketId, resolvedMode, interval, true);
  }, [interval, loadMarketDetail, resolvedMode, selectedMarketId]);

  const initialCandles = resolvedMode === "perp" ? activePerp?.candles : activeEvent?.candles;
  const initialSource = resolvedMode === "perp" ? activePerp?.candleSource : activeEvent?.candleSource;
  const orderBook = resolvedMode === "perp" ? activePerp?.orderBook : activeEvent?.orderBook;
  const effectiveMarketId = selectedMarketId || activePerp?.market.address || activeEvent?.market.address || "";

  const candleFeed = useMarketCandles({
    marketId: effectiveMarketId,
    mode: resolvedMode,
    interval,
    symbol: activePerp?.market.symbol ?? selectedMeta?.symbol,
    venueMarket: activeEvent?.market.venueMarket,
    tokenId: activeEvent?.market.tokenId,
    initialCandles,
    initialSource,
    livePrice: resolvedMode === "perp" ? activePerp?.oracle.price : activeEvent?.market.yesPrice,
  });

  return (
    <div className="min-h-[calc(100vh-5.75rem)] w-full bg-void tabular-nums">
      {/* Keep chart + right rail side-by-side down to 768px; dock OrderBook in middle on xl+ */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_324px] md:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_336px]">
        {/* Left top: Market Header spanning Chart + (xl+) Middle Order Book */}
        <section className="flex min-w-0 flex-col border-b border-line md:col-start-1 md:row-start-1">
          <MarketHeader
            markets={markets}
            selectedMarketId={effectiveMarketId}
            onSelectMarket={handleSelectMarket}
            perpDetail={activePerp}
            eventDetail={activeEvent}
          />

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_264px]">
            <div className="flex min-w-0 flex-col">
              <PriceChart
                marketKey={effectiveMarketId}
                mode={resolvedMode}
                candles={candleFeed.candles}
                sourceLabel={candleFeed.source || initialSource || ""}
                interval={interval}
                onIntervalChange={handleIntervalChange}
                onLoadOlder={candleFeed.loadOlder}
                hasMore={candleFeed.hasMore}
                loading={candleFeed.loading}
                loadingMore={candleFeed.loadingMore}
                overlayLines={resolvedMode === "perp" ? overlayLines : []}
              />

              {resolvedMode === "event" && activeEvent && (
                <div className="border-t border-line bg-void px-4 py-2.5 text-xs">
                  <div className="font-medium text-fg">
                    Resolution rules · #{activeEvent.market.venueMarket}
                  </div>
                  <div className="mt-1 flex items-end justify-between gap-3">
                    <p
                      ref={rulesTextRef}
                      className={`min-w-0 flex-1 leading-relaxed text-fg-secondary ${
                        rulesExpanded ? "whitespace-pre-line" : "line-clamp-2"
                      }`}
                    >
                      {activeEvent.market.rules}
                    </p>
                    {(rulesOverflow || rulesExpanded) && (
                      <button
                        type="button"
                        onClick={() => setRulesExpanded((v) => !v)}
                        className="inline-flex shrink-0 items-center gap-1 pb-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:text-fg"
                      >
                        <span>{rulesExpanded ? "Show less" : "Read more"}</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${rulesExpanded ? "rotate-180" : ""}`}
                        />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Middle Order Book column visible on wide screens (xl+ >= 1280px) */}
            <div className="hidden xl:flex xl:flex-col xl:border-l xl:border-white/[0.07]">
              <div className="flex h-10 items-center gap-5 border-b border-white/[0.07] px-3.5 text-xs">
                {(
                  [
                    { id: "book", label: "Order Book" },
                    { id: "depth", label: "Depth" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDesktopBookView(item.id)}
                    className={`relative h-full font-medium transition-colors ${
                      desktopBookView === item.id
                        ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-fg"
                        : "text-fg-secondary hover:text-fg"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {orderBook ? (
                <OrderBookPanel orderBook={orderBook} mode={resolvedMode} view={desktopBookView} />
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-fg-muted">
                  {detailError ?? (loadingMarket ? "Loading book…" : "Loading…")}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right rail: shows [Trade | Order Book | Depth] below xl, and pure Order Ticket on xl+ */}
        <aside className="mx-auto w-full max-w-[440px] border-b border-line bg-void md:col-start-2 md:row-span-2 md:row-start-1 md:max-w-none md:border-b-0 md:border-l md:border-line">
          <div className="flex flex-col md:sticky md:top-14">
            <div className="flex h-10 items-center gap-6 border-b border-white/[0.07] px-4 text-xs xl:hidden">
              {(
                [
                  { id: "trade", label: "Trade" },
                  { id: "book", label: "Order Book" },
                  { id: "depth", label: "Depth" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRailTab(tab.id)}
                  className={`relative h-full font-medium transition-colors ${
                    railTab === tab.id
                      ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-fg"
                      : "text-fg-secondary hover:text-fg"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className={railTab === "trade" ? "block" : "hidden xl:block"}>
              {detailError && !(resolvedMode === "perp" ? activePerp : activeEvent) ? (
                <div className="flex h-64 items-center justify-center px-6 text-center text-xs text-fg-secondary">{detailError}</div>
              ) : (
                <OrderTicket
                  mode={resolvedMode}
                  perpDetail={activePerp}
                  eventDetail={activeEvent}
                  onTradeSuccess={handleAfterTrade}
                  onPreviewLinesChange={setOverlayLines}
                />
              )}
            </div>

            {railTab !== "trade" && (
              <div className="xl:hidden">
                {orderBook ? (
                  <OrderBookPanel
                    orderBook={orderBook}
                    mode={resolvedMode}
                    view={railTab === "depth" ? "depth" : "book"}
                  />
                ) : (
                  <div className="flex h-[420px] items-center justify-center text-xs text-fg-muted">
                    {detailError ?? (loadingMarket ? "Loading book…" : "Loading…")}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Left bottom: Positions / Claims / Activity */}
        <section className="min-w-0 md:col-start-1 md:row-start-2">
          <PositionsPanel onActionComplete={handleAfterTrade} />
        </section>
      </div>
    </div>
  );
}
