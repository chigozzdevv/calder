import { AnchorProvider, BN, EventParser } from "@coral-xyz/anchor";
import type { IdlAccounts } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import { loadCalderProgram } from "@calder/bindings";
import {
  EVENT_LIMITS,
  PRICE_SCALE,
  PROTOCOL,
  SCALE,
  TIERS,
  USDC,
  borrowFeesOwed,
  borrowRatePerHour,
  calderFeeBps,
  equity,
  liquidationPrice,
  pnl,
  rollIndex,
  utilization,
} from "@calder/core";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import type {
  ActivityItem,
  AppOverviewItem,
  CandleInterval,
  ClaimItem,
  EventMarketDetailResponse,
  MarketExplorerItem,
  OrderExplorerItem,
  OrdersResponse,
  OverviewResponse,
  PerpMarketDetailResponse,
  PortfolioResponse,
  PositionItem,
  WithdrawalRequestItem,
} from "@/lib/types";
import {
  CALDER_PROGRAM_ID,
  DEVNET_USDC_MINT,
  getDemoTraderKeypair,
  getRelayerKeypair,
  getServerConfig,
} from "./env";
import { buildPerpOrderBook, fetchSolCandles } from "./market-data";
import { getRpcConnection } from "./net";
import {
  fetchPolymarketCandles,
  fetchPolymarketMeta,
  fetchPolymarketQuestion,
  fetchPolymarketSnapshot,
  type PolymarketMetaSnapshot,
} from "./polymarket";
import { readLivePythOracle } from "./pyth";

type AppAccount = IdlAccounts<Calder>["app"];
type BackingAccount = IdlAccounts<Calder>["backing"];
type EventMarketAccount = IdlAccounts<Calder>["eventMarket"];
type FeedAccount = IdlAccounts<Calder>["feed"];
type PerpMarketAccount = IdlAccounts<Calder>["perpMarket"];

export function derivePda(seed: string, ...parts: Uint8Array[]): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from(seed), ...parts], CALDER_PROGRAM_ID)[0];
}

export function u64Le(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value);
  return buf;
}

export function getReadOnlyWallet(): Wallet {
  const keypair = Keypair.generate();
  return {
    publicKey: keypair.publicKey,
    signTransaction: async <T>(tx: T) => tx,
    signAllTransactions: async <T>(txs: T[]) => txs,
  } as Wallet;
}

let cachedReadOnlyProgram: Promise<Awaited<ReturnType<typeof loadCalderProgram>>> | null = null;

export async function getCalderProgram(wallet?: Wallet) {
  if (!wallet) {
    if (!cachedReadOnlyProgram) {
      const connection = getRpcConnection("confirmed");
      const provider = new AnchorProvider(connection, getReadOnlyWallet(), {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      });
      cachedReadOnlyProgram = loadCalderProgram(provider).catch((err) => {
        cachedReadOnlyProgram = null;
        throw err;
      });
    }
    return cachedReadOnlyProgram;
  }
  const connection = getRpcConnection("confirmed");
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  return loadCalderProgram(provider);
}

interface SwrEntry<T> {
  value: T;
  fetchedAt: number;
}

const swrData = new Map<string, SwrEntry<unknown>>();
const swrInFlight = new Map<string, Promise<unknown>>();

export function invalidateReadCaches(): void {
  swrData.clear();
}

async function withSwrCache<T>(
  key: string,
  freshMs: number,
  staleMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const entry = swrData.get(key) as SwrEntry<T> | undefined;

  const triggerRefresh = () => {
    const running = swrInFlight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const promise = loader()
      .then((value) => {
        swrData.set(key, { value, fetchedAt: Date.now() });
        return value;
      })
      .finally(() => {
        swrInFlight.delete(key);
      });
    swrInFlight.set(key, promise);
    return promise;
  };

  if (entry) {
    const age = now - entry.fetchedAt;
    if (age < freshMs) return entry.value;
    if (age < staleMs) {
      void triggerRefresh().catch(() => undefined);
      return entry.value;
    }
  }
  return triggerRefresh();
}

function parseTier(tierObj: Record<string, unknown>): 1 | 2 | 3 {
  if ("one" in tierObj || "tier1" in tierObj) return 1;
  if ("two" in tierObj || "tier2" in tierObj) return 2;
  if ("three" in tierObj || "tier3" in tierObj) return 3;
  return 1;
}

function parseEventPhase(phaseObj: Record<string, unknown>): EventMarketDetailResponse["market"]["phase"] {
  if ("listed" in phaseObj) return "listed";
  if ("posted" in phaseObj) return "posted";
  if ("disputed" in phaseObj) return "disputed";
  if ("settled" in phaseObj) return "settled";
  return "void";
}

function decodeLabelBytes(bytes: number[] | Uint8Array): string {
  const clean = Buffer.from(bytes).toString("utf8").replace(/\0/g, "").trim();
  return clean || "event";
}

function decodeGroupLabel(group: Record<string, unknown>): string {
  if ("tag" in group && Array.isArray(group.tag) && group.tag[0]) {
    return decodeLabelBytes(group.tag[0] as number[]);
  }
  if ("assetClass" in group && Array.isArray(group.assetClass) && group.assetClass[0]) {
    const key = Object.keys(group.assetClass[0] as Record<string, unknown>)[0];
    if (key) return key;
  }
  return "sports";
}

function bnToBigInt(value: BN | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  return BigInt(value.toString());
}

function usdcToUsd(raw: BN | number | bigint): number {
  return Number(bnToBigInt(raw)) / Number(USDC);
}

function u128ToUsd(raw: BN | number | bigint): number {
  return Number(bnToBigInt(raw)) / Number(USDC);
}

export async function getOverviewData(): Promise<OverviewResponse> {
  return withSwrCache("overview", 8_000, 30_000, fetchOverviewUncached);
}

async function fetchOverviewUncached(): Promise<OverviewResponse> {
  const cfg = getServerConfig();
  const program = await getCalderProgram();
  const connection = program.provider.connection;

  const protocolPda = derivePda("protocol");
  const vaultPda = derivePda("vault");
  const sharedReservePda = derivePda("shared-reserve");

  const [vaultState, sharedReserve, protocolState, apps, backings, perpMarkets, eventMarkets, feeds] = await Promise.all([
    program.account.vault.fetch(vaultPda),
    program.account.sharedReserve.fetch(sharedReservePda),
    program.account.protocol.fetch(protocolPda),
    program.account.app.all(),
    program.account.backing.all(),
    program.account.perpMarket.all(),
    program.account.eventMarket.all(),
    program.account.feed.all(),
  ]);

  const [shareSupplyRes, vaultTokensRes] = await Promise.allSettled([
    connection.getTokenSupply(vaultState.shareMint),
    connection.getTokenAccountBalance(vaultState.tokens),
  ]);

  const feedByKey = new Map<string, { publicKey: PublicKey; account: FeedAccount }>(
    feeds.map((f) => [f.publicKey.toBase58(), f]),
  );
  const appByKey = new Map<string, { publicKey: PublicKey; account: AppAccount }>(
    apps.map((a) => [a.publicKey.toBase58(), a]),
  );
  const backingByApp = new Map<string, { publicKey: PublicKey; account: BackingAccount }>(
    backings.map((b) => [b.account.app.toBase58(), b]),
  );

  const primaryPerp = perpMarkets[0];
  const primaryFeed = primaryPerp ? feedByKey.get(primaryPerp.account.feed.toBase58()) : feeds[0];
  const primaryFeedHex = primaryFeed ? Buffer.from(primaryFeed.account.pythFeedId).toString("hex") : cfg.pythFeedId;

  const activeEvent = eventMarkets.find((m) => parseEventPhase(m.account.phase as Record<string, unknown>) === "listed");

  const otherEvents = eventMarkets.filter((m) => !activeEvent || !m.publicKey.equals(activeEvent.publicKey));

  const [pythReading, solCandlesRes, polymarketLive, otherEventsRes] = await Promise.allSettled([
    readLivePythOracle(primaryFeed?.account.exponent ?? -8, primaryFeedHex),
    fetchSolCandles("1h"),
    activeEvent ? fetchPolymarketSnapshot(activeEvent.account.venueMarket) : Promise.reject(new Error("no active event")),
    Promise.allSettled(
      otherEvents.map(async (m) => {
        const id = m.publicKey.toBase58();
        try {
          const meta = await fetchPolymarketMeta(m.account.venueMarket);
          let sparkline: number[] = [];
          if (meta.tokenId) {
            const history = await fetchPolymarketCandles(meta.tokenId, "1h");
            if (history.source !== "Polymarket live quote" && history.candles.length >= 2) {
              sparkline = history.candles.slice(-24).map((c) => c.close);
            }
          }
          return {
            id,
            question: meta.question || null,
            sparkline,
          };
        } catch {
          return {
            id,
            question: await fetchPolymarketQuestion(m.account.venueMarket),
            sparkline: [] as number[],
          };
        }
      }),
    ),
  ]);

  const otherEventInfo = new Map<string, { question: string | null; sparkline: number[] }>();
  if (otherEventsRes.status === "fulfilled") {
    for (const item of otherEventsRes.value) {
      if (item.status === "fulfilled") {
        otherEventInfo.set(item.value.id, {
          question: item.value.question,
          sparkline: item.value.sparkline,
        });
      }
    }
  }

  let polySpark: number[] = [];
  if (polymarketLive.status === "fulfilled") {
    try {
      const candles = await fetchPolymarketCandles(polymarketLive.value.tokenId);
      polySpark =
        candles.source !== "Polymarket live quote" && candles.candles.length >= 2
          ? candles.candles.slice(-24).map((c) => c.close)
          : [polymarketLive.value.bid, polymarketLive.value.ask];
    } catch {
      polySpark = [polymarketLive.value.bid, polymarketLive.value.ask];
    }
  }

  const solSeries = solCandlesRes.status === "fulfilled" ? solCandlesRes.value : { candles: [], source: "", change24hPct: null };
  const solSpark = solSeries.candles.slice(-24).map((c) => c.close);
  const solPrice =
    pythReading.status === "fulfilled" && pythReading.value.price > 0
      ? pythReading.value.price
      : solSpark[solSpark.length - 1] ?? 0;

  const lpCapitalBig = bnToBigInt(vaultState.lpCapital);
  const lpCapitalUsd = Number(lpCapitalBig) / Number(USDC);
  const totalBackingUsd = apps.reduce((sum, item) => sum + u128ToUsd(item.account.ledger.backing), 0);
  const actualTokensUsd =
    vaultTokensRes.status === "fulfilled" ? Number(vaultTokensRes.value.value.uiAmount ?? 0) : lpCapitalUsd + totalBackingUsd;
  const vaultTvlUsd = Math.max(lpCapitalUsd + totalBackingUsd, actualTokensUsd);

  const positionsWorstCaseBig = bnToBigInt(vaultState.positionsWorstCase);
  const sharedReserveAmountBig = bnToBigInt(sharedReserve.amount);
  const sharedReserveLockBig = bnToBigInt(sharedReserve.lock);
  const countedSharedBig = sharedReserveAmountBig > sharedReserveLockBig ? sharedReserveAmountBig : sharedReserveLockBig;
  const reservesBig = positionsWorstCaseBig + countedSharedBig;
  const freeLiquidityBig = lpCapitalBig > positionsWorstCaseBig + sharedReserveAmountBig
    ? lpCapitalBig - positionsWorstCaseBig - sharedReserveAmountBig
    : 0n;

  const utilScaled = utilization(reservesBig, lpCapitalBig > 0n ? lpCapitalBig : 1n);
  const ratePerHour = borrowRatePerHour(utilScaled);
  const utilizationPct = (Number(utilScaled) / Number(SCALE)) * 100;
  const borrowAprPct = (Number(ratePerHour) / Number(SCALE)) * 24 * 365 * 100;

  const shareSupply =
    shareSupplyRes.status === "fulfilled" ? Number(shareSupplyRes.value.value.uiAmount ?? 0) : 0;
  const sharePriceUsd = shareSupply > 0 ? lpCapitalUsd / shareSupply : 1;

  const marketsCountByApp = new Map<string, number>();
  for (const m of perpMarkets) {
    const k = m.account.app.toBase58();
    marketsCountByApp.set(k, (marketsCountByApp.get(k) ?? 0) + 1);
  }
  for (const m of eventMarkets) {
    const k = m.account.app.toBase58();
    marketsCountByApp.set(k, (marketsCountByApp.get(k) ?? 0) + 1);
  }

  const appItems: AppOverviewItem[] = apps.map(({ publicKey, account }) => {
    const key = publicKey.toBase58();
    const backingEntry = backingByApp.get(key);
    const signer =
      account.authorization && "signer" in account.authorization && Array.isArray(account.authorization.signer)
        ? (account.authorization.signer[0] as PublicKey).toBase58()
        : null;
    return {
      address: key,
      id: account.id.toString(),
      name: account.name,
      authority: account.authority.toBase58(),
      signer,
      feeBps: Number(account.feeBps),
      paused: account.paused,
      reduceOnly: account.reduceOnly,
      onStartingCapacity: !account.backed,
      backingUsd: u128ToUsd(account.ledger.backing),
      backingUsedUsd: u128ToUsd(account.capacity.backingUsed),
      lpAllocationUsd: u128ToUsd(account.capacity.lpAllocation),
      capacityUsedUsd: u128ToUsd(account.capacity.capacityUsed),
      startingCapacityUsedUsd: u128ToUsd(account.capacity.startingCapacityUsed),
      weightedCapacityUsd: u128ToUsd(account.capacity.weightedCapacity),
      fills: Number(account.flow.fills),
      marketsCount: marketsCountByApp.get(key) ?? 0,
      feesOwedUsd: usdcToUsd(account.feesOwed),
      backingMint: backingEntry?.account.mint.toBase58() ?? "",
      backingAddress: backingEntry?.publicKey.toBase58() ?? "",
      queuedWithdrawals: backingEntry ? Number(backingEntry.account.queue.queued) : 0,
    };
  });

  appItems.sort((a, b) => Number(a.id) - Number(b.id));

  const explorerMarkets: MarketExplorerItem[] = [];

  for (const { publicKey, account } of perpMarkets) {
    const app = appByKey.get(account.app.toBase58());
    const feed = feedByKey.get(account.feed.toBase58());
    const tier = feed ? parseTier(feed.account.tier as Record<string, unknown>) : 1;
    const protocolFee = Number(calderFeeBps("perp", tier));
    const appFee = app ? Number(app.account.feeBps) : 0;
    const appBacking = app ? u128ToUsd(app.account.ledger.backing) : 0;
    const perMarketCapUsd =
      appBacking > 0
        ? appBacking * (1 + Number(TIERS[tier].ratio) / Number(SCALE))
        : Number(PROTOCOL.startingCapacityPerApp) / Number(USDC);

    explorerMarkets.push({
      id: publicKey.toBase58(),
      kind: "perp",
      symbol: feed ? `${feed.account.symbol} Perp` : "SOL/USD Perp",
      subtitle: `Tier ${tier} · ${account.maxLeverage.toString()}x max`,
      appName: app?.account.name ?? "Calder Perps",
      appAddress: account.app.toBase58(),
      status: app?.account.paused ? "paused" : "active",
      markPrice: solPrice,
      change24hPct: solSeries.change24hPct,
      feeBps: protocolFee + appFee,
      openInterestUsd: usdcToUsd(account.longs.size) + usdcToUsd(account.shorts.size),
      capacityUsedUsd: usdcToUsd(account.capacity.capacityUsed),
      capacityLimitUsd: perMarketCapUsd,
      liquidityUsd: appBacking + usdcToUsd(account.capacity.lpAllocation),
      lpAllocationUsd: usdcToUsd(account.capacity.lpAllocation),
      fills: Number(account.fills),
      oracleLabel: "Pyth Core",
      scheduleLabel: "24/7 perpetual",
      borrowAprPct,
      sparkline: solSpark,
      href: `/trade?market=${publicKey.toBase58()}`,
    });
  }

  for (const { publicKey, account } of eventMarkets) {
    const app = appByKey.get(account.app.toBase58());
    const phase = parseEventPhase(account.phase as Record<string, unknown>);
    const isPrimary = activeEvent?.publicKey.equals(publicKey) && polymarketLive.status === "fulfilled";
    const appFee = app ? Number(app.account.feeBps) : 0;
    const calderFee = Number(calderFeeBps("event", null));
    const markPrice = isPrimary
      ? (polymarketLive.value.bid + polymarketLive.value.ask) / 2 || polymarketLive.value.outcomePrices[0] || 0.05
      : account.resolution
        ? Number(account.resolution.yesFraction) / Number(PRICE_SCALE)
        : 0;
    const eventInfo = otherEventInfo.get(publicKey.toBase58());
    const question = isPrimary
      ? polymarketLive.value.question
      : eventInfo?.question ?? `Polymarket #${account.venueMarket}`;
    const appBacking = app ? u128ToUsd(app.account.ledger.backing) : 0;
    const capLimit =
      appBacking > 0
        ? appBacking * 1.5
        : Number(PROTOCOL.startingCapacityPerApp) / Number(USDC);

    explorerMarkets.push({
      id: publicKey.toBase58(),
      kind: "event",
      symbol: question,
      subtitle: `Polymarket #${account.venueMarket} · ${decodeGroupLabel(account.group as Record<string, unknown>)}`,
      appName: app?.account.name ?? "Calder Predictions",
      appAddress: account.app.toBase58(),
      status: phase === "listed" ? "active" : "settled",
      markPrice,
      change24hPct: null,
      feeBps: calderFee + appFee,
      openInterestUsd: usdcToUsd(account.claims.yesShares) + usdcToUsd(account.claims.noShares),
      capacityUsedUsd: usdcToUsd(account.capacity.capacityUsed),
      capacityLimitUsd: capLimit,
      liquidityUsd: appBacking + usdcToUsd(account.capacity.lpAllocation),
      lpAllocationUsd: usdcToUsd(account.capacity.lpAllocation),
      fills: Number(account.fills),
      oracleLabel: "Polymarket",
      scheduleLabel: phase === "listed" ? "Live order book" : "Resolved outcome",
      borrowAprPct: null,
      bidPrice: isPrimary ? polymarketLive.value.bid : undefined,
      askPrice: isPrimary ? polymarketLive.value.ask : undefined,
      sparkline: isPrimary ? polySpark : eventInfo?.sparkline ?? [],
      href: `/trade?market=${publicKey.toBase58()}`,
    });
  }

  explorerMarkets.sort((a, b) => {
    if (a.status === "active" && b.status !== "active") return -1;
    if (a.status !== "active" && b.status === "active") return 1;
    return b.openInterestUsd - a.openInterestUsd;
  });

  const demoTrader = getDemoTraderKeypair();
  void protocolState;

  return {
    network: cfg.network,
    programId: CALDER_PROGRAM_ID.toBase58(),
    usdcMint: vaultState.usdcMint.toBase58() || DEVNET_USDC_MINT.toBase58(),
    rpcEndpointLabel: cfg.rpcLabel,
    updatedAt: Math.floor(Date.now() / 1000),
    stats: {
      vaultTvlUsd,
      freeLiquidityUsd: Number(freeLiquidityBig) / Number(USDC),
      underwrittenExposureUsd: Number(reservesBig) / Number(USDC),
      sharedReserveLockedUsd: usdcToUsd(sharedReserve.lock),
      sharedReserveAmountUsd: usdcToUsd(sharedReserve.amount),
      positionsWorstCaseUsd: usdcToUsd(vaultState.positionsWorstCase),
      utilizationPct,
      borrowAprPct,
      activeMarketsCount: explorerMarkets.filter((m) => m.status === "active").length,
      registeredAppsCount: apps.length,
      sharePriceUsd,
      shareSupply,
      queuedWithdrawals: Number(vaultState.queue.queued),
      protocolFeesUsd: usdcToUsd(vaultState.protocolFees),
      lpCapitalUsd,
    },
    vault: {
      address: vaultPda.toBase58(),
      tokens: vaultState.tokens.toBase58(),
      shareMint: vaultState.shareMint.toBase58(),
      lockedShares: vaultState.lockedShares.toBase58(),
      sharedReserve: sharedReservePda.toBase58(),
    },
    markets: explorerMarkets,
    apps: appItems,
    demoWalletPubkey: demoTrader ? demoTrader.publicKey.toBase58() : null,
    demoEnabled: cfg.demoEnabled,
  };
}

export async function getPerpMarketDetail(
  marketAddressStr?: string | null,
  interval: CandleInterval = "1h",
): Promise<PerpMarketDetailResponse> {
  const key = `perp:${marketAddressStr || "default"}:${interval}`;
  return withSwrCache(key, 1_500, 10_000, () => fetchPerpMarketDetailUncached(marketAddressStr, interval));
}

async function fetchPerpMarketDetailUncached(
  marketAddressStr?: string | null,
  interval: CandleInterval = "1h",
): Promise<PerpMarketDetailResponse> {
  const program = await getCalderProgram();
  let perpEntry: { publicKey: PublicKey; account: PerpMarketAccount } | undefined;

  if (marketAddressStr) {
    const pubkey = new PublicKey(marketAddressStr);
    const fetched = await program.account.perpMarket.fetch(pubkey);
    perpEntry = { publicKey: pubkey, account: fetched };
  } else {
    const all = await program.account.perpMarket.all();
    perpEntry = all[0];
  }
  if (!perpEntry) {
    throw new Error("No Calder PerpMarket found on Devnet");
  }

  const vaultPda = derivePda("vault");
  const sharedReservePda = derivePda("shared-reserve");

  const [app, feed, vaultState, sharedReserve] = await Promise.all([
    program.account.app.fetch(perpEntry.account.app),
    program.account.feed.fetch(perpEntry.account.feed),
    program.account.vault.fetch(vaultPda),
    program.account.sharedReserve.fetch(sharedReservePda),
  ]);

  const feedIdHex = Buffer.from(feed.pythFeedId).toString("hex");
  const tier = parseTier(feed.tier as Record<string, unknown>);
  const tierSpec = TIERS[tier];

  const [oracle, candleRes, hourlyRes] = await Promise.all([
    readLivePythOracle(feed.exponent, feedIdHex),
    fetchSolCandles(interval),
    interval === "1h" ? Promise.resolve(null) : fetchSolCandles("1h"),
  ]);

  const longSizeUsd = usdcToUsd(perpEntry.account.longs.size);
  const shortSizeUsd = usdcToUsd(perpEntry.account.shorts.size);
  const netSizeUsd = longSizeUsd - shortSizeUsd;
  const lpCapitalBig = bnToBigInt(vaultState.lpCapital);
  const feedNetCapUsd = (Number(lpCapitalBig) / Number(USDC)) * (Number(feed.feedNetCapBps) / 10_000);

  const reservesBig = bnToBigInt(vaultState.positionsWorstCase) +
    (bnToBigInt(sharedReserve.amount) > bnToBigInt(sharedReserve.lock)
      ? bnToBigInt(sharedReserve.amount)
      : bnToBigInt(sharedReserve.lock));
  const utilScaled = utilization(reservesBig, lpCapitalBig > 0n ? lpCapitalBig : 1n);
  const ratePerHour = borrowRatePerHour(utilScaled);
  const borrowRateBpsPerHour = (Number(ratePerHour) / Number(SCALE)) * 10_000;

  const lpCapUsd = Number(lpCapitalBig) / Number(USDC);
  const marketMaxLpUsd = (lpCapUsd * Number(tierSpec.perMarketCapBps)) / 10_000;
  const remMarketLpUsd = Math.max(0, marketMaxLpUsd - usdcToUsd(perpEntry.account.capacity.lpAllocation));
  const remAppLpUsd = Math.max(0, (lpCapUsd * Number(PROTOCOL.perAppCapBps)) / 10_000 - u128ToUsd(app.capacity.lpAllocation));
  const ratioFactor = Number(tierSpec.ratio) / Number(SCALE);
  const lpShareOfReserve = ratioFactor / (1 + ratioFactor);
  const remVaultReserveRoomUsd = Math.max(0, lpCapUsd * 0.5 - Number(reservesBig) / Number(USDC));
  const remAppBackingUsd = Math.max(0, u128ToUsd(app.ledger.backing) - u128ToUsd(app.capacity.backingUsed));
  const maxReserveByBacking = remAppBackingUsd * (1 + ratioFactor);
  const maxReserveByLp = lpShareOfReserve > 0 ? Math.min(remMarketLpUsd, remAppLpUsd) / lpShareOfReserve : remAppBackingUsd;
  const maxReserveUsd = Math.max(0, Math.min(remVaultReserveRoomUsd, maxReserveByBacking, maxReserveByLp));
  const maxNotionalByReserve =
    perpEntry.account.maxMoveBps.toNumber() > 0
      ? maxReserveUsd / (perpEntry.account.maxMoveBps.toNumber() / 10_000)
      : 0;
  const remFeedNetUsd = Math.max(0, feedNetCapUsd - Math.abs(netSizeUsd));
  const availableNotionalUsd = Math.max(0, Math.min(maxNotionalByReserve, remFeedNetUsd));

  const markPrice = oracle.price > 0 ? oracle.price : candleRes.candles[candleRes.candles.length - 1]?.close ?? 0;
  const orderBook = await buildPerpOrderBook({
    midPrice: markPrice,
    confUsd: oracle.conf,
    maxSkewSpreadBps: Number(tierSpec.maxSkewSpreadBps),
    netSizeUsd,
    feedNetCapUsd,
  });

  const candles =
    candleRes.candles.length > 0
      ? candleRes.candles
      : markPrice > 0
        ? [
            { time: Math.floor(Date.now() / 1000) - 3_600, open: markPrice, high: markPrice, low: markPrice, close: markPrice },
            { time: Math.floor(Date.now() / 1000), open: markPrice, high: markPrice, low: markPrice, close: markPrice },
          ]
        : [];

  const dayBase = hourlyRes ?? candleRes;
  const dayCutoff = Math.floor(Date.now() / 1000) - 86_400;
  const dayCandles = dayBase.candles.filter((c) => c.time >= dayCutoff);
  const high24h = dayCandles.length > 0 ? Math.max(...dayCandles.map((c) => c.high)) : markPrice;
  const low24h = dayCandles.length > 0 ? Math.min(...dayCandles.map((c) => c.low)) : markPrice;

  return {
    market: {
      address: perpEntry.publicKey.toBase58(),
      appAddress: perpEntry.account.app.toBase58(),
      appName: app.name,
      feedAddress: perpEntry.account.feed.toBase58(),
      pythFeedId: `0x${feedIdHex}`,
      pythPriceAccount: oracle.account,
      symbol: `${feed.symbol} Perp`,
      tier,
      maxLeverage: Number(perpEntry.account.maxLeverage),
      maxMoveBps: Number(perpEntry.account.maxMoveBps),
      appFeeBps: Number(app.feeBps),
      calderFeeBps: Number(calderFeeBps("perp", tier)),
      maxSkewSpreadBps: Number(tierSpec.maxSkewSpreadBps),
      feedNetCapUsd,
      netSizeUsd,
      fills: Number(perpEntry.account.fills),
      capacityUsedUsd: usdcToUsd(perpEntry.account.capacity.capacityUsed),
      backingUsedUsd: usdcToUsd(perpEntry.account.capacity.backingUsed),
      lpAllocationUsd: usdcToUsd(perpEntry.account.capacity.lpAllocation),
      longSizeUsd,
      shortSizeUsd,
      longPositions: perpEntry.account.longs.positions,
      shortPositions: perpEntry.account.shorts.positions,
      borrowRateBpsPerHour,
      borrowIndex: bnToBigInt(vaultState.borrowIndex).toString(),
      availableNotionalUsd,
      updatedAt: Math.floor(Date.now() / 1000),
    },
    oracle: {
      price: markPrice,
      conf: oracle.conf,
      publishTime: oracle.publishTime,
      ageSeconds: oracle.ageSeconds,
      account: oracle.account,
      status: oracle.status,
      exponent: oracle.exponent,
    },
    candles,
    candleSource: candleRes.source,
    dayStats: {
      change24hPct: dayBase.change24hPct,
      high24h,
      low24h,
    },
    orderBook,
  };
}

export async function getEventMarketDetail(marketAddressStr?: string | null): Promise<EventMarketDetailResponse> {
  const key = `event:${marketAddressStr || "default"}`;
  return withSwrCache(key, 1_500, 10_000, () => fetchEventMarketDetailUncached(marketAddressStr));
}

async function fetchEventMarketDetailUncached(marketAddressStr?: string | null): Promise<EventMarketDetailResponse> {
  const program = await getCalderProgram();
  let eventEntry: { publicKey: PublicKey; account: EventMarketAccount } | undefined;

  if (marketAddressStr) {
    const pubkey = new PublicKey(marketAddressStr);
    const fetched = await program.account.eventMarket.fetch(pubkey);
    eventEntry = { publicKey: pubkey, account: fetched };
  } else {
    const all = await program.account.eventMarket.all();
    eventEntry =
      all.find((m) => parseEventPhase(m.account.phase as Record<string, unknown>) === "listed") ?? all[0];
  }
  if (!eventEntry) {
    throw new Error("No Calder EventMarket found on Devnet");
  }

  const vaultPda = derivePda("vault");
  const sharedReservePda = derivePda("shared-reserve");
  const [app, vaultState, sharedReserve] = await Promise.all([
    program.account.app.fetch(eventEntry.account.app),
    program.account.vault.fetch(vaultPda),
    program.account.sharedReserve.fetch(sharedReservePda),
  ]);
  const lpCapUsd = usdcToUsd(vaultState.lpCapital);
  const marketMaxLpUsd = (lpCapUsd * Number(EVENT_LIMITS.perMarketCapBps)) / 10_000;
  const remMarketLpUsd = Math.max(0, marketMaxLpUsd - usdcToUsd(eventEntry.account.capacity.lpAllocation));
  const remBackingUsd = Math.max(0, u128ToUsd(app.ledger.backing) - u128ToUsd(app.capacity.backingUsed));
  const ratioFactor = Number(EVENT_LIMITS.ratio) / Number(SCALE);
  const lpShare = ratioFactor / (1 + ratioFactor);
  const remVaultRoomUsd = Math.max(
    0,
    lpCapUsd * 0.5 - (usdcToUsd(vaultState.positionsWorstCase) + Math.max(usdcToUsd(sharedReserve.amount), usdcToUsd(sharedReserve.lock))),
  );
  const availableSharesUsd = Math.max(
    0,
    Math.min(
      remVaultRoomUsd,
      remBackingUsd * (1 + ratioFactor),
      lpShare > 0 ? remMarketLpUsd / lpShare : remBackingUsd,
    ),
  );
  const phase = parseEventPhase(eventEntry.account.phase as Record<string, unknown>);
  const relayer = getRelayerKeypair();

  let polyMeta: PolymarketMetaSnapshot | null = null;
  let polySnap: Awaited<ReturnType<typeof fetchPolymarketSnapshot>> | null = null;
  let candleRes: { candles: EventMarketDetailResponse["candles"]; source: string } = {
    candles: [],
    source: "Settled on-chain outcome",
  };

  try {
    polyMeta = await fetchPolymarketMeta(eventEntry.account.venueMarket);
    const [snapOutcome, histOutcome] = await Promise.allSettled([
      fetchPolymarketSnapshot(eventEntry.account.venueMarket),
      fetchPolymarketCandles(polyMeta.tokenId, "1h"),
    ]);
    if (snapOutcome.status === "fulfilled") polySnap = snapOutcome.value;
    if (histOutcome.status === "fulfilled") candleRes = histOutcome.value;
  } catch {
    polyMeta = null;
  }

  const resolvedYes = eventEntry.account.resolution
    ? Number(eventEntry.account.resolution.yesFraction) / Number(PRICE_SCALE)
    : null;
  const fallbackPrice = resolvedYes ?? polyMeta?.outcomePrices[polyMeta.yesIndex] ?? 0.5;
  const bidPrice = polySnap?.bid ?? fallbackPrice;
  const askPrice = polySnap?.ask ?? fallbackPrice;
  const mid = (bidPrice + askPrice) / 2;
  const appBacking = u128ToUsd(app.ledger.backing);
  const capacityLimitUsd =
    appBacking > 0
      ? (appBacking * 1.5 * Number(EVENT_LIMITS.perMarketCapBps)) / 10_000
      : Number(PROTOCOL.startingCapacityPerApp) / Number(USDC);

  return {
    market: {
      address: eventEntry.publicKey.toBase58(),
      appAddress: eventEntry.account.app.toBase58(),
      appName: app.name,
      venueMarket: eventEntry.account.venueMarket,
      tokenId: polyMeta?.tokenId || undefined,
      question: polyMeta?.question ?? `Polymarket #${eventEntry.account.venueMarket}`,
      rules: polyMeta?.rules || "Binary prediction claim settled via Polymarket official resolution.",
      resolutionSource: polyMeta?.resolutionSource ?? "Polymarket UMA / Official Consensus",
      phase,
      closesAt: Number(eventEntry.account.closesAt),
      venueClosesAt: Number(eventEntry.account.venueClosesAt),
      yesSharesUsd: usdcToUsd(eventEntry.account.claims.yesShares),
      noSharesUsd: usdcToUsd(eventEntry.account.claims.noShares),
      premiumsUsd: usdcToUsd(eventEntry.account.claims.premiums),
      appFeeBps: Number(app.feeBps),
      calderFeeBps: Number(calderFeeBps("event", null)),
      fills: Number(eventEntry.account.fills),
      capacityUsedUsd: usdcToUsd(eventEntry.account.capacity.capacityUsed),
      capacityLimitUsd,
      availableSharesUsd,
      lpAllocationUsd: usdcToUsd(eventEntry.account.capacity.lpAllocation),
      backingUsedUsd: usdcToUsd(eventEntry.account.capacity.backingUsed),
      groupLabel: decodeGroupLabel(eventEntry.account.group as Record<string, unknown>),
      yesPrice: polySnap?.outcomePrices[polySnap.yesIndex] ?? mid,
      noPrice: polySnap?.outcomePrices[1 - (polySnap?.yesIndex ?? 0)] ?? 1 - mid,
      bidPrice,
      askPrice,
      bidDepthUsd: polySnap?.bidDepthUsd ?? 0,
      askDepthUsd: polySnap?.askDepthUsd ?? 0,
      bookReadAt: polySnap?.readAt ?? Math.floor(Date.now() / 1000),
      outcomePrices: polySnap?.outcomePrices ?? [mid, 1 - mid],
      resolutionYesFraction: resolvedYes,
    },
    candles: candleRes.candles,
    candleSource: candleRes.source,
    orderBook: polySnap?.orderBook ?? {
      asks: [],
      bids: [],
      spreadAbs: 0,
      spreadBps: 0,
      midPrice: mid,
      referenceBid: bidPrice,
      referenceAsk: askPrice,
      bidDepthUsd: 0,
      askDepthUsd: 0,
      sourceLabel: "Market closed / settled",
      updatedAt: Math.floor(Date.now() / 1000),
    },
    relayerPubkey: relayer?.publicKey.toBase58() ?? "",
  };
}

export async function getPortfolioData(ownerStr?: string | null): Promise<PortfolioResponse> {
  if (!ownerStr) {
    return {
      owner: null,
      solBalance: 0,
      usdcBalance: 0,
      vaultShares: 0,
      vaultShareValueUsd: 0,
      backingTokens: [],
      positions: [],
      claims: [],
      withdrawals: [],
      recentActivity: [],
    };
  }

  const owner = new PublicKey(ownerStr);
  const program = await getCalderProgram();
  const connection = program.provider.connection;
  const vaultPda = derivePda("vault");
  const sharedReservePda = derivePda("shared-reserve");

  const [
    lamports,
    tokenAccounts,
    vaultState,
    sharedReserve,
    apps,
    backings,
    feeds,
    eventMarkets,
    positions,
    claims,
    withdrawals,
    signatures,
  ] = await Promise.all([
    connection.getBalance(owner),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
    program.account.vault.fetch(vaultPda),
    program.account.sharedReserve.fetch(sharedReservePda),
    program.account.app.all(),
    program.account.backing.all(),
    program.account.feed.all(),
    program.account.eventMarket.all(),
    program.account.position.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]),
    program.account.claim.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]),
    program.account.withdrawalRequest.all(),
    connection.getSignaturesForAddress(owner, { limit: 12 }),
  ]);
  const shareSupplyRes = await connection.getTokenSupply(vaultState.shareMint);

  const tokenBalancesByMint = new Map<string, number>();
  for (const item of tokenAccounts.value) {
    const parsed = item.account.data.parsed as { info?: { mint?: string; tokenAmount?: { uiAmount?: number } } };
    const mint = parsed.info?.mint;
    const uiAmount = Number(parsed.info?.tokenAmount?.uiAmount ?? 0);
    if (mint) tokenBalancesByMint.set(mint, (tokenBalancesByMint.get(mint) ?? 0) + uiAmount);
  }

  const appByKey = new Map(apps.map((a) => [a.publicKey.toBase58(), a.account]));
  const eventByKey = new Map(eventMarkets.map((e) => [e.publicKey.toBase58(), e.account]));
  const primaryFeed = feeds[0];
  const liveOracle = primaryFeed
    ? await readLivePythOracle(primaryFeed.account.exponent, Buffer.from(primaryFeed.account.pythFeedId).toString("hex"))
    : null;

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const lpCapitalBig = bnToBigInt(vaultState.lpCapital);
  const reservesBig =
    bnToBigInt(vaultState.positionsWorstCase) +
    (bnToBigInt(sharedReserve.amount) > bnToBigInt(sharedReserve.lock)
      ? bnToBigInt(sharedReserve.amount)
      : bnToBigInt(sharedReserve.lock));
  const utilScaled = utilization(reservesBig, lpCapitalBig > 0n ? lpCapitalBig : 1n);
  const rolledIndex = rollIndex(
    bnToBigInt(vaultState.borrowIndex),
    borrowRatePerHour(utilScaled),
    nowSec - bnToBigInt(vaultState.borrowRolledAt),
  );

  const usdcBalance = tokenBalancesByMint.get(vaultState.usdcMint.toBase58()) ?? 0;
  const vaultShares = tokenBalancesByMint.get(vaultState.shareMint.toBase58()) ?? 0;
  const shareSupply = Number(shareSupplyRes.value.uiAmount ?? 0);
  const sharePriceUsd = shareSupply > 0 ? (Number(lpCapitalBig) / Number(USDC)) / shareSupply : 1;
  const vaultShareValueUsd = vaultShares * sharePriceUsd;

  const backingSupplyMap = new Map<string, number>();
  const backingMintSettled = await Promise.allSettled(
    backings.map(async (b) => {
      const supply = await connection.getTokenSupply(b.account.mint);
      return { mint: b.account.mint.toBase58(), supply: Number(supply.value.uiAmount ?? 0) };
    }),
  );
  for (const res of backingMintSettled) {
    if (res.status === "fulfilled") backingSupplyMap.set(res.value.mint, res.value.supply);
  }

  const backingTokens = backings
    .map((b) => {
      const mint = b.account.mint.toBase58();
      const bal = tokenBalancesByMint.get(mint) ?? 0;
      const appAcc = appByKey.get(b.account.app.toBase58());
      const appBackingUsd = appAcc ? u128ToUsd(appAcc.ledger.backing) : 0;
      const totalSupply = backingSupplyMap.get(mint) ?? 0;
      const unitVal = totalSupply > 0 ? appBackingUsd / totalSupply : 1;
      return {
        appAddress: b.account.app.toBase58(),
        appName: appAcc?.name ?? "Calder App",
        mint,
        balance: bal,
        valueUsd: bal * unitVal,
      };
    })
    .filter((item) => item.balance > 0);

  const markPriceUsd = liveOracle?.price && liveOracle.price > 0 ? liveOracle.price : 0;
  const markPriceScaled = BigInt(Math.round(markPriceUsd * Number(PRICE_SCALE)));

  const mappedPositions: PositionItem[] = positions.map(({ publicKey, account }) => {
    const side: "long" | "short" = "long" in (account.side as Record<string, unknown>) ? "long" : "short";
    const size = bnToBigInt(account.size);
    const quantity = bnToBigInt(account.quantity);
    const collateral = bnToBigInt(account.collateral);
    const reserve = bnToBigInt(account.reserve);
    const entryPrice = bnToBigInt(account.entryPrice);
    const storedIndex = bnToBigInt(account.storedIndex);
    const borrowOwed = borrowFeesOwed(reserve, rolledIndex, storedIndex);
    const exitPrice = markPriceScaled > 0n ? markPriceScaled : entryPrice;
    const unrealized = pnl(side, quantity, entryPrice, exitPrice, reserve);
    const eq = equity(collateral, unrealized, borrowOwed);
    const feedAcc = feeds.find((f) => f.publicKey.equals(account.feed))?.account;
    const tier = feedAcc ? parseTier(feedAcc.tier as Record<string, unknown>) : 1;
    const liq = liquidationPrice(
      side,
      entryPrice,
      quantity,
      collateral,
      borrowOwed,
      size,
      TIERS[tier].maintenanceMarginBps,
    );

    return {
      address: publicKey.toBase58(),
      app: account.app.toBase58(),
      appName: appByKey.get(account.app.toBase58())?.name ?? "Calder Perps",
      market: account.market.toBase58(),
      feed: account.feed.toBase58(),
      nonce: account.nonce.toString(),
      side,
      sizeUsd: Number(size) / Number(USDC),
      collateralUsd: Number(collateral) / Number(USDC),
      reserveUsd: Number(reserve) / Number(USDC),
      entryPrice: Number(entryPrice) / Number(PRICE_SCALE),
      markPrice: markPriceUsd || Number(entryPrice) / Number(PRICE_SCALE),
      capPrice: Number(bnToBigInt(account.capPrice)) / Number(PRICE_SCALE),
      liquidationPrice: Number(liq) / Number(PRICE_SCALE),
      unrealizedPnlUsd: Number(unrealized) / Number(USDC),
      borrowOwedUsd: Number(borrowOwed) / Number(USDC),
      equityUsd: Number(eq) / Number(USDC),
      openedAt: Number(account.openedAt),
      autoRenew: account.autoRenew,
      maxMoveBps: Number(account.maxMoveBps),
    };
  });

  const activeVenuePrices = new Map<string, number>();
  for (const m of eventMarkets) {
    if (parseEventPhase(m.account.phase as Record<string, unknown>) === "listed") {
      try {
        const snap = await fetchPolymarketSnapshot(m.account.venueMarket);
        activeVenuePrices.set(m.publicKey.toBase58(), snap.bid || snap.outcomePrices[snap.yesIndex] || 0.5);
      } catch {
        // Ignore transient CLOB failure in portfolio view.
      }
    }
  }

  const mappedClaims: ClaimItem[] = claims.map(({ publicKey, account }) => {
    const marketAcc = eventByKey.get(account.market.toBase58());
    const phase = marketAcc ? parseEventPhase(marketAcc.phase as Record<string, unknown>) : "listed";
    const outcome: "yes" | "no" = "yes" in (account.outcome as Record<string, unknown>) ? "yes" : "no";
    const sharesUsd = usdcToUsd(account.shares);
    const costUsd = usdcToUsd(account.cost);
    let yesFraction = activeVenuePrices.get(account.market.toBase58()) ?? 0.5;
    let redeemable = false;
    let payoutUsd = 0;

    if (marketAcc?.resolution) {
      yesFraction = Number(marketAcc.resolution.yesFraction) / Number(PRICE_SCALE);
      redeemable = true;
      const frac = outcome === "yes" ? yesFraction : 1 - yesFraction;
      payoutUsd = sharesUsd * frac;
    } else if (phase === "void") {
      redeemable = true;
      payoutUsd = costUsd;
    }

    const markUnit = outcome === "yes" ? yesFraction : 1 - yesFraction;

    return {
      address: publicKey.toBase58(),
      app: account.app.toBase58(),
      appName: appByKey.get(account.app.toBase58())?.name ?? "Calder Predictions",
      market: account.market.toBase58(),
      venueMarket: marketAcc?.venueMarket ?? "",
      question: marketAcc ? `Polymarket #${marketAcc.venueMarket}` : "Prediction Claim",
      phase,
      nonce: account.nonce.toString(),
      outcome,
      sharesUsd,
      costUsd,
      markValueUsd: redeemable ? payoutUsd : sharesUsd * markUnit,
      openedAt: Number(account.openedAt),
      redeemable,
      payoutUsd,
    };
  });

  const mappedWithdrawals: WithdrawalRequestItem[] = withdrawals
    .filter(({ account }) => account.owner.equals(owner))
    .map(({ publicKey, account }) => {
      const isVault = account.pool.equals(vaultPda);
      const backingEntry = backings.find((b) => b.publicKey.equals(account.pool));
      const appName = backingEntry ? appByKey.get(backingEntry.account.app.toBase58())?.name : undefined;
      const shares = Number(bnToBigInt(account.amount)) / 1e6;
      return {
        address: publicKey.toBase58(),
        pool: account.pool.toBase58(),
        poolLabel: isVault ? "Shared LP Vault" : `${appName ?? "App"} Backing`,
        kind: isVault ? "vault" : "backing",
        id: account.id.toString(),
        shares,
        estimatedUsd: isVault ? shares * sharePriceUsd : shares,
        requestedAt: Number(account.requestedAt),
        readyAt: Number(account.readyAt),
        minAmountUsd: account.minAmount ? Number(bnToBigInt(account.minAmount)) / Number(USDC) : null,
      };
    });

  const recentActivity: ActivityItem[] = signatures.map((sig) => ({
    signature: sig.signature,
    slot: sig.slot,
    blockTime: sig.blockTime ?? null,
    status: sig.err ? "failed" : "confirmed",
  }));

  void getAssociatedTokenAddressSync;

  return {
    owner: owner.toBase58(),
    solBalance: lamports / 1e9,
    usdcBalance,
    vaultShares,
    vaultShareValueUsd,
    backingTokens,
    positions: mappedPositions,
    claims: mappedClaims,
    withdrawals: mappedWithdrawals,
    recentActivity,
  };
}

function readEventField<T = unknown>(data: Record<string, unknown>, ...keys: string[]): T | undefined {
  for (const key of keys) {
    if (key in data && data[key] !== undefined) return data[key] as T;
  }
  return undefined;
}

function toPubkeyStr(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (val instanceof PublicKey) return val.toBase58();
  if (typeof val === "object" && "toBase58" in val && typeof (val as { toBase58: () => string }).toBase58 === "function") {
    return (val as { toBase58: () => string }).toBase58();
  }
  return null;
}

function hasEnumVariant(val: unknown, target: string): boolean {
  if (!val || typeof val !== "object") return false;
  return Object.keys(val as Record<string, unknown>).some((k) => k.toLowerCase() === target.toLowerCase());
}

export async function getGlobalOrdersData(): Promise<OrdersResponse> {
  return withSwrCache("orders", 15_000, 45_000, fetchGlobalOrdersUncached);
}

async function fetchGlobalOrdersUncached(): Promise<OrdersResponse> {
  const program = await getCalderProgram();
  const connection = program.provider.connection;

  const [perpMarkets, eventMarkets, feeds, openPositions, openClaims, signatures] = await Promise.all([
    program.account.perpMarket.all(),
    program.account.eventMarket.all(),
    program.account.feed.all(),
    program.account.position.all(),
    program.account.claim.all(),
    connection.getSignaturesForAddress(CALDER_PROGRAM_ID, { limit: 40 }),
  ]);

  const validSigs = signatures.filter((s) => !s.err).map((s) => s.signature);
  const [txs, eventQuestionsRes] = await Promise.all([
    validSigs.length > 0
      ? connection.getTransactions(validSigs, { maxSupportedTransactionVersion: 0, commitment: "confirmed" })
      : Promise.resolve([]),
    Promise.allSettled(
      eventMarkets.map(async (m) => ({
        id: m.publicKey.toBase58(),
        question: await fetchPolymarketQuestion(m.account.venueMarket),
      })),
    ),
  ]);

  const feedByKey = new Map(feeds.map((f) => [f.publicKey.toBase58(), f.account]));
  const eventQuestions = new Map<string, string>();
  for (const res of eventQuestionsRes) {
    if (res.status === "fulfilled" && res.value.question) {
      eventQuestions.set(res.value.id, res.value.question);
    }
  }

  const marketMeta = new Map<
    string,
    { kind: "perp" | "event"; symbol: string; href: string; priceScale: number }
  >();
  for (const p of perpMarkets) {
    const feedAcc = feedByKey.get(p.account.feed.toBase58());
    const scale = 10 ** Math.abs(feedAcc?.exponent ?? -8);
    const id = p.publicKey.toBase58();
    marketMeta.set(id, {
      kind: "perp",
      symbol: feedAcc ? `${feedAcc.symbol} Perp` : "SOL/USD Perp",
      href: `/trade?market=${id}`,
      priceScale: scale,
    });
  }
  for (const e of eventMarkets) {
    const id = e.publicKey.toBase58();
    marketMeta.set(id, {
      kind: "event",
      symbol: eventQuestions.get(id) ?? `Polymarket #${e.account.venueMarket}`,
      href: `/trade?market=${id}`,
      priceScale: Number(PRICE_SCALE),
    });
  }

  const defaultPerpMeta = [...marketMeta.values()].find((m) => m.kind === "perp") ?? {
    kind: "perp" as const,
    symbol: "SOL/USD Perp",
    href: "/trade",
    priceScale: 1e8,
  };
  const defaultEventMeta = [...marketMeta.values()].find((m) => m.kind === "event") ?? {
    kind: "event" as const,
    symbol: "Prediction Market",
    href: "/trade",
    priceScale: Number(PRICE_SCALE),
  };

  const parser = new EventParser(CALDER_PROGRAM_ID, program.coder);
  const orderMap = new Map<string, OrderExplorerItem>();

  // Process chronologically (oldest -> newest) so close/cap/liq/redeem enrich open events
  const chronologicalTxs = [...txs].reverse();
  for (const tx of chronologicalTxs) {
    if (!tx?.meta?.logMessages) continue;
    const sig = tx.transaction.signatures[0] ?? null;
    const ts = tx.blockTime ?? null;

    let decodedEvents: Array<{ name: string; data: unknown }> = [];
    try {
      decodedEvents = [...parser.parseLogs(tx.meta.logMessages)];
    } catch {
      continue;
    }

    for (const ev of decodedEvents) {
      const data = ev.data as Record<string, unknown>;
      if (ev.name === "PositionBound") {
        const id = toPubkeyStr(readEventField(data, "position"));
        const marketId = toPubkeyStr(readEventField(data, "market")) ?? "";
        if (!id) continue;
        const meta = marketMeta.get(marketId) ?? defaultPerpMeta;
        const sizeUsd = usdcToUsd(readEventField(data, "size") as BN);
        const collateralUsd = usdcToUsd(readEventField(data, "collateral") as BN);
        const entryRaw = bnToBigInt(readEventField(data, "entryPrice", "entry_price") as BN);
        const calderFee = usdcToUsd(readEventField(data, "calderFee", "calder_fee") as BN);
        const appFee = usdcToUsd(readEventField(data, "appFee", "app_fee") as BN);
        orderMap.set(id, {
          id,
          kind: "perp",
          marketAddress: marketId,
          marketSymbol: meta.symbol,
          marketHref: meta.href,
          owner: toPubkeyStr(readEventField(data, "owner")),
          sideLabel: hasEnumVariant(readEventField(data, "side"), "long") ? "Long" : "Short",
          status: "open",
          sizeUsd,
          collateralUsd,
          entryPrice: Number(entryRaw) / meta.priceScale,
          exitPrice: null,
          pnlUsd: null,
          feeUsd: calderFee + appFee,
          txSignature: sig,
          timestamp: ts,
        });
      } else if (ev.name === "PositionClosed" || ev.name === "PositionCapped" || ev.name === "PositionLiquidated") {
        const id = toPubkeyStr(readEventField(data, "position"));
        if (!id) continue;
        const prev = orderMap.get(id);
        const meta = (prev?.marketAddress && marketMeta.get(prev.marketAddress)) || defaultPerpMeta;
        const exitRaw = bnToBigInt(readEventField(data, "exitPrice", "exit_price") as BN);
        const exitPrice = Number(exitRaw) / meta.priceScale;
        const pnlRaw = readEventField(data, "pnl", "profit") as BN | undefined;
        const pnlUsd = pnlRaw !== undefined ? Number(bnToBigInt(pnlRaw)) / Number(USDC) : null;
        const calderFee = Number(readEventField<BN>(data, "calderFee", "calder_fee") ?? 0) / Number(USDC);
        const appFee = Number(readEventField<BN>(data, "appFee", "app_fee") ?? 0) / Number(USDC);
        const liqFee = Number(readEventField<BN>(data, "liquidationFee", "liquidation_fee") ?? 0) / Number(USDC);
        const sizeLeft = readEventField<BN>(data, "sizeLeft", "size_left");
        const isPartial = ev.name === "PositionClosed" && sizeLeft !== undefined && bnToBigInt(sizeLeft) > 0n;
        const status: OrderExplorerItem["status"] =
          ev.name === "PositionLiquidated"
            ? "liquidated"
            : ev.name === "PositionCapped"
              ? "capped"
              : isPartial
                ? "open"
                : "closed";
        const closedSize = readEventField<BN>(data, "sizeClosed", "size_closed");

        orderMap.set(id, {
          id,
          kind: "perp",
          marketAddress: prev?.marketAddress ?? "",
          marketSymbol: prev?.marketSymbol ?? meta.symbol,
          marketHref: prev?.marketHref ?? meta.href,
          owner: prev?.owner ?? null,
          sideLabel: prev?.sideLabel ?? "Long",
          status,
          sizeUsd: prev?.sizeUsd ?? (closedSize ? usdcToUsd(closedSize) : 0),
          collateralUsd: prev?.collateralUsd ?? null,
          entryPrice: prev?.entryPrice ?? null,
          exitPrice,
          pnlUsd,
          feeUsd: (prev?.feeUsd ?? 0) + calderFee + appFee + liqFee,
          txSignature: sig ?? prev?.txSignature ?? null,
          timestamp: ts ?? prev?.timestamp ?? null,
        });
      } else if (ev.name === "ClaimBound") {
        const id = toPubkeyStr(readEventField(data, "claim"));
        const marketId = toPubkeyStr(readEventField(data, "market")) ?? "";
        if (!id) continue;
        const meta = marketMeta.get(marketId) ?? defaultEventMeta;
        const sharesUsd = usdcToUsd(readEventField(data, "shares") as BN);
        const costUsd = usdcToUsd(readEventField(data, "cost") as BN);
        const priceRaw = bnToBigInt(readEventField(data, "price") as BN);
        const calderFee = usdcToUsd(readEventField(data, "calderFee", "calder_fee") as BN);
        const appFee = usdcToUsd(readEventField(data, "appFee", "app_fee") as BN);
        orderMap.set(id, {
          id,
          kind: "event",
          marketAddress: marketId,
          marketSymbol: meta.symbol,
          marketHref: meta.href,
          owner: toPubkeyStr(readEventField(data, "owner")),
          sideLabel: hasEnumVariant(readEventField(data, "outcome"), "yes") ? "YES" : "NO",
          status: "open",
          sizeUsd: sharesUsd,
          collateralUsd: costUsd,
          entryPrice: Number(priceRaw) / Number(PRICE_SCALE),
          exitPrice: null,
          pnlUsd: null,
          feeUsd: calderFee + appFee,
          txSignature: sig,
          timestamp: ts,
        });
      } else if (ev.name === "ClaimSold" || ev.name === "ClaimRedeemed") {
        const id = toPubkeyStr(readEventField(data, "claim"));
        if (!id) continue;
        const prev = orderMap.get(id);
        const calderFee = Number(readEventField<BN>(data, "calderFee", "calder_fee") ?? 0) / Number(USDC);
        const appFee = Number(readEventField<BN>(data, "appFee", "app_fee") ?? 0) / Number(USDC);
        const proceedsOrPaid = readEventField<BN>(data, "proceeds", "paid");
        const paidUsd = proceedsOrPaid !== undefined ? usdcToUsd(proceedsOrPaid) : null;
        const pnlUsd =
          paidUsd !== null && prev?.collateralUsd !== null && prev?.collateralUsd !== undefined
            ? paidUsd - prev.collateralUsd
            : paidUsd;
        const priceRaw = readEventField<BN>(data, "price");
        const exitPrice = priceRaw !== undefined ? Number(bnToBigInt(priceRaw)) / Number(PRICE_SCALE) : null;
        const sharesLeft = readEventField<BN>(data, "sharesLeft", "shares_left");
        const status: OrderExplorerItem["status"] =
          ev.name === "ClaimRedeemed"
            ? "redeemed"
            : sharesLeft !== undefined && bnToBigInt(sharesLeft) > 0n
              ? "open"
              : "closed";

        orderMap.set(id, {
          id,
          kind: "event",
          marketAddress: prev?.marketAddress ?? "",
          marketSymbol: prev?.marketSymbol ?? defaultEventMeta.symbol,
          marketHref: prev?.marketHref ?? defaultEventMeta.href,
          owner: prev?.owner ?? null,
          sideLabel: prev?.sideLabel ?? "YES",
          status,
          sizeUsd: prev?.sizeUsd ?? usdcToUsd(readEventField(data, "shares") as BN),
          collateralUsd: prev?.collateralUsd ?? null,
          entryPrice: prev?.entryPrice ?? null,
          exitPrice,
          pnlUsd,
          feeUsd: (prev?.feeUsd ?? 0) + calderFee + appFee,
          txSignature: sig ?? prev?.txSignature ?? null,
          timestamp: ts ?? prev?.timestamp ?? null,
        });
      }
    }
  }

  // Ensure any still-open on-chain PDAs created earlier than the tx window appear
  for (const { publicKey, account } of openPositions) {
    const id = publicKey.toBase58();
    if (orderMap.has(id)) continue;
    const marketId = account.market.toBase58();
    const meta = marketMeta.get(marketId) ?? defaultPerpMeta;
    orderMap.set(id, {
      id,
      kind: "perp",
      marketAddress: marketId,
      marketSymbol: meta.symbol,
      marketHref: meta.href,
      owner: account.owner.toBase58(),
      sideLabel: "long" in (account.side as Record<string, unknown>) ? "Long" : "Short",
      status: "open",
      sizeUsd: usdcToUsd(account.size),
      collateralUsd: usdcToUsd(account.collateral),
      entryPrice: Number(bnToBigInt(account.entryPrice)) / meta.priceScale,
      exitPrice: null,
      pnlUsd: null,
      feeUsd: 0,
      txSignature: null,
      timestamp: Number(account.openedAt) || null,
    });
  }

  for (const { publicKey, account } of openClaims) {
    const id = publicKey.toBase58();
    if (orderMap.has(id)) continue;
    const marketId = account.market.toBase58();
    const meta = marketMeta.get(marketId) ?? defaultEventMeta;
    const sharesUsd = usdcToUsd(account.shares);
    const costUsd = usdcToUsd(account.cost);
    orderMap.set(id, {
      id,
      kind: "event",
      marketAddress: marketId,
      marketSymbol: meta.symbol,
      marketHref: meta.href,
      owner: account.owner.toBase58(),
      sideLabel: "yes" in (account.outcome as Record<string, unknown>) ? "YES" : "NO",
      status: "open",
      sizeUsd: sharesUsd,
      collateralUsd: costUsd,
      entryPrice: sharesUsd > 0 ? costUsd / sharesUsd : null,
      exitPrice: null,
      pnlUsd: null,
      feeUsd: 0,
      txSignature: null,
      timestamp: Number(account.openedAt) || null,
    });
  }

  const orders = [...orderMap.values()].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  return {
    updatedAt: Math.floor(Date.now() / 1000),
    orders,
  };
}
