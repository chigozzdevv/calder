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

// Pyth price and confidence are mantissas in the same exponent.
export interface PythPrice {
  price: bigint;
  conf: bigint;
  publishTime: bigint;
}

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

// Mark results use USDC base units. Positive values are gains for the vault.
export interface MarkResults {
  value: bigint;
  withdraw: bigint;
  deposit: bigint;
  fees: bigint;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: Refusal | CalderErrorCode };
