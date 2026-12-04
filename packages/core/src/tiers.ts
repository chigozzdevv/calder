import type { Network, PythPrice, Refusal, Tier } from "./types.ts";
import { BPS, SCALE, USDC } from "./units.ts";

export interface TierLimits {
  maxLeverage: bigint;
  maintenanceMarginBps: bigint;
  maxSkewSpreadBps: bigint;
  maxPriceAgeSeconds: bigint;
  maxConfidenceBps: bigint;
  tradingFeeBps: bigint;
  perMarketCapBps: bigint;
  /** LP allocation per dollar of backing, at SCALE. */
  ratio: bigint;
  /** Proposed ceiling on a feed's net cap, of the vault. */
  feedNetCapMaxBps: bigint;
  /** Proposed valuation buffer for a market outside trading hours. */
  gapBufferBps: bigint;
  startingCapacity: boolean;
}

export const TIERS: Readonly<Record<Tier, TierLimits>> = {
  1: {
    maxLeverage: 20n,
    maintenanceMarginBps: 250n,
    maxSkewSpreadBps: 10n,
    maxPriceAgeSeconds: 5n,
    maxConfidenceBps: 20n,
    tradingFeeBps: 6n,
    perMarketCapBps: 200n,
    ratio: 2n * SCALE,
    feedNetCapMaxBps: 1_000n,
    gapBufferBps: 300n,
    startingCapacity: true,
  },
  2: {
    maxLeverage: 10n,
    maintenanceMarginBps: 750n,
    maxSkewSpreadBps: 20n,
    maxPriceAgeSeconds: 5n,
    maxConfidenceBps: 50n,
    tradingFeeBps: 8n,
    perMarketCapBps: 100n,
    ratio: SCALE,
    feedNetCapMaxBps: 500n,
    gapBufferBps: 700n,
    startingCapacity: false,
  },
  3: {
    maxLeverage: 5n,
    maintenanceMarginBps: 1_000n,
    maxSkewSpreadBps: 40n,
    maxPriceAgeSeconds: 5n,
    maxConfidenceBps: 100n,
    tradingFeeBps: 12n,
    perMarketCapBps: 25n,
    ratio: SCALE / 2n,
    feedNetCapMaxBps: 100n,
    gapBufferBps: 1_500n,
    startingCapacity: false,
  },
};

export const EVENT_LIMITS = {
  ratio: SCALE / 2n,
  perMarketCapBps: 25n,
  tagCapBps: 100n,
  tradingFeeBps: 50n,
} as const;

export const PROTOCOL = {
  perAppCapBps: 1_000n,
  vaultReservesCapBps: 5_000n,
  startingCapacityPerApp: 2_000n * USDC,
  startingCapacityCeilingBps: 50n,
  minCollateral: 10n * USDC,
  minBackingToLeaveReduceOnly: 1_000n * USDC,
  liquidationFeeBps: 50n,
  capCloseReward: USDC / 4n,
  autoRenewReward: USDC / 4n,
  autoRenewTriggerBps: 8_000n,
  maxMoveLimitMultiple: 10n,
  maxMoveCeilingBps: 10_000n,
  typicalDailyMoveUpdateBps: 2_500n,
  volatilityUpdateBps: 2_000n,
  volatilityDailyBps: 5_000n,
  protocolFeeBps: 1_000n,
  feeReserveShareBps: 1_000n,
  feeReserveLimitBps: 500n,
  firstLossBonus: (5n * SCALE) / 4n,
  maxBackersCut: (9n * SCALE) / 10n,
  claimMarkupMin: SCALE / 100n,
  claimMarkupBps: 200n,
  claimExposureSpreadMax: SCALE / 100n,
  defaultSlippageBps: 50n,
  flowScoreMinDays: 30n,
  flowScoreMinFills: 1_000n,
} as const;

export const TIMING = {
  maxPriceAgeSeconds: 5n,
  minBinaryDurationSeconds: 900n,
  preExpiryCutoffSeconds: 300n,
  twapWindowSeconds: 60n,
  maxDownSlotsRatio: 100_000n,
  downSlotsRatioScale: 1_000_000n,
  markFreshSeconds: 120n,
  markoutHorizonsSeconds: [1n, 10n, 60n],
  markoutToleranceSeconds: 1n,
  markoutWindowSeconds: 600n,
  authorizationExpirySeconds: 30n,
  volatilityIntervalSeconds: 300n,
} as const;

export interface NetworkDurations {
  timelockSeconds: bigint;
  guardianRequeueSeconds: bigint;
  lpWithdrawalWaitSeconds: bigint;
  backingWithdrawalWaitSeconds: bigint;
  disputeWindowSeconds: bigint;
  councilDecisionSeconds: bigint;
  councilResultAfterSeconds: bigint;
  voidAfterSeconds: bigint;
  fallbackChallengeSeconds: bigint;
}

const MAINNET_DURATIONS: NetworkDurations = {
  timelockSeconds: 3n * 86_400n,
  guardianRequeueSeconds: 7n * 86_400n,
  lpWithdrawalWaitSeconds: 86_400n,
  backingWithdrawalWaitSeconds: 7n * 86_400n,
  disputeWindowSeconds: 86_400n,
  councilDecisionSeconds: 72n * 3_600n,
  councilResultAfterSeconds: 7n * 86_400n,
  voidAfterSeconds: 60n * 86_400n,
  fallbackChallengeSeconds: 3_600n,
};

const TEST_NETWORK_DURATIONS: NetworkDurations = {
  timelockSeconds: 600n,
  guardianRequeueSeconds: 1_800n,
  lpWithdrawalWaitSeconds: 300n,
  backingWithdrawalWaitSeconds: 1_800n,
  disputeWindowSeconds: 1_800n,
  councilDecisionSeconds: 3_600n,
  councilResultAfterSeconds: 3_600n,
  voidAfterSeconds: 86_400n,
  fallbackChallengeSeconds: 300n,
};

export const NETWORK_DURATIONS: Readonly<Record<Network, NetworkDurations>> = {
  mainnet: MAINNET_DURATIONS,
  devnet: TEST_NETWORK_DURATIONS,
  testnet: TEST_NETWORK_DURATIONS,
};

/** A Pyth price is valid for a trade when fresh, at least as new as the last one used, and within the confidence limit (section 10.1). */
export function pythPriceRefusal(price: PythPrice, tier: Tier, now: bigint, lastPublishTime: bigint): Refusal | null {
  const limits = TIERS[tier];
  if (price.price <= 0n) return "StaleOracle";
  if (price.publishTime < lastPublishTime) return "StaleOracle";
  if (now - price.publishTime > limits.maxPriceAgeSeconds) return "StaleOracle";
  if (price.conf * BPS > limits.maxConfidenceBps * price.price) return "StaleOracle";
  return null;
}
