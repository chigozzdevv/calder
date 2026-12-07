export type MarketKind = "perp" | "event";
export type CandleInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface BookLevel {
  price: number;
  size: number;
  total: number;
  widthPct: number;
}

export interface OrderBookSnapshot {
  asks: BookLevel[];
  bids: BookLevel[];
  spreadAbs: number;
  spreadBps: number;
  midPrice: number;
  referenceBid: number;
  referenceAsk: number;
  bidDepthUsd: number;
  askDepthUsd: number;
  sourceLabel: string;
  updatedAt: number;
}

export interface MarketExplorerItem {
  id: string;
  kind: MarketKind;
  symbol: string;
  subtitle: string;
  appName: string;
  appAddress: string;
  status: "active" | "settled" | "paused";
  markPrice: number;
  change24hPct: number | null;
  feeBps: number;
  openInterestUsd: number;
  capacityUsedUsd: number;
  capacityLimitUsd: number;
  liquidityUsd: number;
  lpAllocationUsd: number;
  fills: number;
  oracleLabel: string;
  scheduleLabel: string;
  borrowAprPct: number | null;
  bidPrice?: number;
  askPrice?: number;
  sparkline: number[];
  href: string;
}

export interface AppOverviewItem {
  address: string;
  id: string;
  name: string;
  authority: string;
  signer: string | null;
  feeBps: number;
  paused: boolean;
  reduceOnly: boolean;
  onStartingCapacity: boolean;
  backingUsd: number;
  backingUsedUsd: number;
  lpAllocationUsd: number;
  capacityUsedUsd: number;
  startingCapacityUsedUsd: number;
  weightedCapacityUsd: number;
  fills: number;
  marketsCount: number;
  feesOwedUsd: number;
  backingMint: string;
  backingAddress: string;
  queuedWithdrawals: number;
}

export interface OverviewResponse {
  network: "devnet" | "mainnet" | "testnet";
  programId: string;
  usdcMint: string;
  rpcEndpointLabel: string;
  updatedAt: number;
  stats: {
    vaultTvlUsd: number;
    freeLiquidityUsd: number;
    underwrittenExposureUsd: number;
    sharedReserveLockedUsd: number;
    sharedReserveAmountUsd: number;
    positionsWorstCaseUsd: number;
    utilizationPct: number;
    borrowAprPct: number;
    activeMarketsCount: number;
    registeredAppsCount: number;
    sharePriceUsd: number;
    shareSupply: number;
    queuedWithdrawals: number;
    protocolFeesUsd: number;
    lpCapitalUsd: number;
  };
  vault: {
    address: string;
    tokens: string;
    shareMint: string;
    lockedShares: string;
    sharedReserve: string;
  };
  markets: MarketExplorerItem[];
  apps: AppOverviewItem[];
  demoWalletPubkey: string | null;
  demoEnabled: boolean;
}

export interface PerpMarketDetailResponse {
  market: {
    address: string;
    appAddress: string;
    appName: string;
    feedAddress: string;
    pythFeedId: string;
    pythPriceAccount: string;
    symbol: string;
    tier: 1 | 2 | 3;
    maxLeverage: number;
    maxMoveBps: number;
    appFeeBps: number;
    calderFeeBps: number;
    maxSkewSpreadBps: number;
    feedNetCapUsd: number;
    netSizeUsd: number;
    fills: number;
    capacityUsedUsd: number;
    backingUsedUsd: number;
    lpAllocationUsd: number;
    longSizeUsd: number;
    shortSizeUsd: number;
    longPositions: number;
    shortPositions: number;
    borrowRateBpsPerHour: number;
    borrowIndex: string;
    availableNotionalUsd: number;
    updatedAt: number;
  };
  oracle: {
    price: number;
    conf: number;
    publishTime: number;
    ageSeconds: number;
    account: string;
    status: "live" | "stale" | "unavailable";
    exponent: number;
  };
  candles: CandlePoint[];
  candleSource: string;
  dayStats?: {
    change24hPct: number | null;
    high24h: number;
    low24h: number;
  };
  orderBook: OrderBookSnapshot;
}

export interface EventMarketDetailResponse {
  market: {
    address: string;
    appAddress: string;
    appName: string;
    venueMarket: string;
    tokenId?: string;
    question: string;
    rules: string;
    resolutionSource: string;
    phase: "listed" | "posted" | "disputed" | "settled" | "void";
    closesAt: number;
    venueClosesAt: number;
    yesSharesUsd: number;
    noSharesUsd: number;
    premiumsUsd: number;
    appFeeBps: number;
    calderFeeBps: number;
    fills: number;
    capacityUsedUsd: number;
    capacityLimitUsd: number;
    availableSharesUsd: number;
    lpAllocationUsd: number;
    backingUsedUsd: number;
    groupLabel: string;
    yesPrice: number;
    noPrice: number;
    bidPrice: number;
    askPrice: number;
    bidDepthUsd: number;
    askDepthUsd: number;
    bookReadAt: number;
    outcomePrices: number[];
    resolutionYesFraction: number | null;
  };
  candles: CandlePoint[];
  candleSource: string;
  orderBook: OrderBookSnapshot;
  relayerPubkey: string;
}

export interface PositionItem {
  address: string;
  app: string;
  appName: string;
  market: string;
  feed: string;
  nonce: string;
  side: "long" | "short";
  sizeUsd: number;
  collateralUsd: number;
  reserveUsd: number;
  entryPrice: number;
  markPrice: number;
  capPrice: number;
  liquidationPrice: number;
  unrealizedPnlUsd: number;
  borrowOwedUsd: number;
  equityUsd: number;
  openedAt: number;
  autoRenew: boolean;
  maxMoveBps: number;
}

export interface ClaimItem {
  address: string;
  app: string;
  appName: string;
  market: string;
  venueMarket: string;
  question: string;
  phase: "listed" | "posted" | "disputed" | "settled" | "void";
  nonce: string;
  outcome: "yes" | "no";
  sharesUsd: number;
  costUsd: number;
  markValueUsd: number;
  openedAt: number;
  redeemable: boolean;
  payoutUsd: number;
}

export interface WithdrawalRequestItem {
  address: string;
  pool: string;
  poolLabel: string;
  kind: "vault" | "backing";
  id: string;
  shares: number;
  estimatedUsd: number;
  requestedAt: number;
  readyAt: number;
  minAmountUsd: number | null;
}

export interface ActivityItem {
  signature: string;
  slot: number;
  blockTime: number | null;
  status: "confirmed" | "failed";
}

export interface PortfolioResponse {
  owner: string | null;
  solBalance: number;
  usdcBalance: number;
  vaultShares: number;
  vaultShareValueUsd: number;
  backingTokens: Array<{
    appAddress: string;
    appName: string;
    mint: string;
    balance: number;
    valueUsd: number;
  }>;
  positions: PositionItem[];
  claims: ClaimItem[];
  withdrawals: WithdrawalRequestItem[];
  recentActivity: ActivityItem[];
}

export interface OrderExplorerItem {
  id: string;
  kind: MarketKind;
  marketAddress: string;
  marketSymbol: string;
  marketHref: string;
  owner: string | null;
  sideLabel: "Long" | "Short" | "YES" | "NO";
  status: "open" | "closed" | "capped" | "liquidated" | "redeemed";
  sizeUsd: number;
  collateralUsd: number | null;
  entryPrice: number | null;
  exitPrice: number | null;
  pnlUsd: number | null;
  feeUsd: number;
  txSignature: string | null;
  timestamp: number | null;
}

export interface OrdersResponse {
  updatedAt: number;
  orders: OrderExplorerItem[];
}

export type PrepareTxResponse =
  | {
      mode: "wallet";
      transactionBase64: string;
      summary: Record<string, string | number>;
      targetAddress?: string;
      nonce?: string;
      blockhash: string;
      lastValidBlockHeight: number;
      pythPublished?: boolean;
      pythSignatures?: string[];
    }
  | {
      mode: "demo";
      signature: string;
      summary: Record<string, string | number>;
      targetAddress?: string;
      nonce?: string;
      pythPublished?: boolean;
      pythSignatures?: string[];
    };
