export type Refusal =
  | "CapacityExceeded"
  | "ReduceOnly"
  | "MarketClosed"
  | "TradingCutoff"
  | "Paused"
  | "StaleOracle"
  | "SourceStale"
  | "DepthTooThin"
  | "LeverageTooHigh"
  | "BelowMinCollateral"
  | "TailRiskLimit"
  | "ExpiryTooSoon"
  | "ExpiryOutsideHours"
  | "MaxMoveTooHigh"
  | "FeedNotApproved"
  | "EventNotApproved";

export type CalderErrorCode =
  | "SlippageExceeded"
  | "QuoteExpired"
  | "NotOwner"
  | "NotProfitable"
  | "WithdrawalNotReady"
  | "InsufficientFunds"
  | "Unauthorized"
  | "ProgramAlreadyRegistered";

export type Network = "mainnet" | "devnet" | "testnet";

export type Tier = 1 | 2 | 3;

export type AssetClass = "crypto" | "metals" | "fx" | "equities";

export type MarketType = "perp" | "binary" | "event";

export type MarketStatus = "open" | "closed" | "reduceOnly" | "expired" | "disputed" | "settled" | "void";

export type Side = "long" | "short";

export type Direction = "above" | "below";

export type Outcome = "yes" | "no";

export type TradeSide = "buy" | "sell";

/** A Pyth price: mantissa and confidence in the feed's precision. */
export interface PythPrice {
  price: bigint;
  conf: bigint;
  publishTime: bigint;
}

/** A relayer's signed update for one event market (section 9.4). */
export interface RelayerUpdate {
  bid: bigint;
  ask: bigint;
  bidDepth: bigint;
  askDepth: bigint;
  readAt: bigint;
  key: string;
}

export interface BidAsk {
  bid: bigint;
  ask: bigint;
}

/**
 * A market's results in a mark (section 12.7), from the vault's side in USDC base units, a gain
 * positive: at the mark's prices, at its largest possible loss (for withdrawals) and at its largest
 * possible gain (for deposits), and the fees its covers owe, counted in all three.
 */
export interface MarkResults {
  value: bigint;
  withdraw: bigint;
  deposit: bigint;
  fees: bigint;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: Refusal | CalderErrorCode };
