import {
  BPS,
  PRICE_SCALE,
  TIERS,
  USDC,
  capPrice,
  claimCost,
  eventClaimPrice,
  liquidationPrice,
  openPrice,
  quantityOf,
  reserveOf,
  skewSpread,
  tradingFee,
} from "@calder/core";
import type { EventMarketDetailResponse, PerpMarketDetailResponse } from "./types";

function toUsdcUnits(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) return 0n;
  return BigInt(Math.round(usd * Number(USDC)));
}

function toPriceUnits(price: number): bigint {
  if (!Number.isFinite(price) || price <= 0) return 0n;
  return BigInt(Math.round(price * Number(PRICE_SCALE)));
}

export interface PerpOrderPreview {
  valid: boolean;
  reason?: string;
  sizeUsd: number;
  collateralUsd: number;
  leverage: number;
  entryPrice: number;
  worstAcceptedPrice: number;
  liquidationPrice: number;
  capPrice: number;
  reserveUsd: number;
  calderFeeUsd: number;
  appFeeUsd: number;
  totalFeeUsd: number;
  totalPayUsd: number;
  borrowHourlyPct: number;
}

export function previewPerpOrder(
  detail: PerpMarketDetailResponse,
  side: "long" | "short",
  collateralUsd: number,
  sizeUsdInput: number,
  slippageBps = 200,
): PerpOrderPreview {
  const midPrice = detail.oracle.price > 0 ? detail.oracle.price : detail.orderBook.midPrice;
  const sizeUsd = Math.max(0, sizeUsdInput);
  const leverage = collateralUsd > 0 ? sizeUsd / collateralUsd : 0;
  const empty: PerpOrderPreview = {
    valid: false,
    sizeUsd,
    collateralUsd,
    leverage,
    entryPrice: midPrice,
    worstAcceptedPrice: midPrice,
    liquidationPrice: 0,
    capPrice: 0,
    reserveUsd: 0,
    calderFeeUsd: 0,
    appFeeUsd: 0,
    totalFeeUsd: 0,
    totalPayUsd: collateralUsd,
    borrowHourlyPct: detail.market.borrowRateBpsPerHour / 100,
  };

  if (midPrice <= 0) return { ...empty, reason: "Waiting for oracle price" };
  if (collateralUsd < 10) return { ...empty, reason: "Minimum collateral is $10.00 USDC" };
  if (sizeUsd < 0.1) return { ...empty, reason: "Minimum position size is $0.10" };
  if (sizeUsd > collateralUsd * detail.market.maxLeverage) {
    return { ...empty, reason: `Leverage cannot exceed ${detail.market.maxLeverage}x` };
  }
  if (detail.market.feedNetCapUsd <= 0) {
    return { ...empty, reason: "Feed risk capacity is unavailable" };
  }
  const capacityReason =
    sizeUsd > detail.market.availableNotionalUsd + 0.001
      ? detail.market.availableNotionalUsd < 0.1
        ? "Vault capacity is currently full"
        : `Max ${detail.market.availableNotionalUsd.toFixed(2)} USD available on this market`
      : undefined;

  const size = toUsdcUnits(sizeUsd);
  const collateral = toUsdcUnits(collateralUsd);
  const basePrice = toPriceUnits(midPrice);
  const conf = toPriceUnits(Math.max(detail.oracle.conf, midPrice * 0.0005));

  const netBefore = toUsdcUnits(Math.abs(detail.market.netSizeUsd)) * (detail.market.netSizeUsd < 0 ? -1n : 1n);
  const delta = side === "long" ? size : -size;
  const netAfter = netBefore + delta;
  const feedCap = toUsdcUnits(detail.market.feedNetCapUsd);
  const skew = skewSpread(basePrice, BigInt(detail.market.maxSkewSpreadBps), netBefore, netAfter, feedCap);
  const entry = openPrice(side, basePrice, conf, skew);
  const quantity = quantityOf(size, entry);
  const reserve = reserveOf(size, BigInt(detail.market.maxMoveBps));
  const cap = capPrice(side, entry, BigInt(detail.market.maxMoveBps));
  const tierSpec = TIERS[detail.market.tier];
  const liq = liquidationPrice(side, entry, quantity, collateral, 0n, size, tierSpec.maintenanceMarginBps);
  const calderFee = tradingFee(size, BigInt(detail.market.calderFeeBps));
  const appFee = tradingFee(size, BigInt(detail.market.appFeeBps));
  const totalFee = calderFee + appFee;

  const entryNum = Number(entry) / Number(PRICE_SCALE);
  const worstAcceptedPrice =
    side === "long"
      ? entryNum * (1 + slippageBps / Number(BPS))
      : Math.max(0.01, entryNum * (1 - slippageBps / Number(BPS)));

  return {
    valid: !capacityReason,
    reason: capacityReason,
    sizeUsd,
    collateralUsd,
    leverage,
    entryPrice: entryNum,
    worstAcceptedPrice,
    liquidationPrice: Number(liq) / Number(PRICE_SCALE),
    capPrice: Number(cap) / Number(PRICE_SCALE),
    reserveUsd: Number(reserve) / Number(USDC),
    calderFeeUsd: Number(calderFee) / Number(USDC),
    appFeeUsd: Number(appFee) / Number(USDC),
    totalFeeUsd: Number(totalFee) / Number(USDC),
    totalPayUsd: collateralUsd + Number(totalFee) / Number(USDC),
    borrowHourlyPct: detail.market.borrowRateBpsPerHour / 100,
  };
}

export interface EventOrderPreview {
  valid: boolean;
  reason?: string;
  sharesUsd: number;
  fairOddsPct: number;
  calderClaimPrice: number;
  markupPct: number;
  exposureSpreadPct: number;
  estimatedCostUsd: number;
  calderFeeUsd: number;
  appFeeUsd: number;
  totalFeeUsd: number;
  totalCostUsd: number;
  maxPayoutUsd: number;
  netProfitIfWinUsd: number;
}

export function previewEventOrder(
  detail: EventMarketDetailResponse,
  outcome: "yes" | "no",
  sharesUsd: number,
  slippageBps = 250,
): EventOrderPreview {
  const shares = toUsdcUnits(sharesUsd);
  const bid = toPriceUnits(Math.max(0.001, Math.min(0.998, detail.market.bidPrice)));
  const ask = toPriceUnits(Math.max(0.002, Math.min(0.999, detail.market.askPrice)));
  const cap = toUsdcUnits(Math.max(detail.market.capacityLimitUsd, 100));
  const used = toUsdcUnits(detail.market.capacityUsedUsd);
  const quoted = eventClaimPrice({
    trade: "buy",
    outcome,
    bid,
    ask,
    exposure: used,
    exposureCap: cap,
  });

  const baseCost = claimCost(shares, quoted.price);
  const calderFee = tradingFee(baseCost, BigInt(detail.market.calderFeeBps));
  const appFee = tradingFee(baseCost, BigInt(detail.market.appFeeBps));
  const totalFee = calderFee + appFee;
  const maxAllowed = baseCost + (baseCost * BigInt(slippageBps)) / BPS;
  const estimatedCostUsd = Number(baseCost) / Number(USDC);
  const totalCostUsd = estimatedCostUsd + Number(totalFee) / Number(USDC);
  const invalidReason =
    detail.market.phase !== "listed"
      ? `Market is currently ${detail.market.phase}`
      : !detail.market.venueTradeable
        ? "Polymarket isn't quoting this market right now"
        : sharesUsd < 0.01
        ? "Minimum claim is 0.01 shares"
        : sharesUsd > detail.market.availableSharesUsd + 0.001
          ? detail.market.availableSharesUsd < 0.01
            ? "Vault capacity is currently full"
            : `Max ${detail.market.availableSharesUsd.toFixed(2)} shares available under Vault cap`
          : totalCostUsd > sharesUsd
            ? "Cost exceeds $1.00 payout"
            : undefined;

  return {
    valid: !invalidReason && Number(maxAllowed) > 0,
    reason: invalidReason,
    sharesUsd,
    fairOddsPct: (Number(quoted.fairOdds) / 1e18) * 100,
    calderClaimPrice: Number(quoted.price) / Number(PRICE_SCALE),
    markupPct: (Number(quoted.markup) / 1e18) * 100,
    exposureSpreadPct: (Number(quoted.exposureSpread) / 1e18) * 100,
    estimatedCostUsd,
    calderFeeUsd: Number(calderFee) / Number(USDC),
    appFeeUsd: Number(appFee) / Number(USDC),
    totalFeeUsd: Number(totalFee) / Number(USDC),
    totalCostUsd,
    maxPayoutUsd: sharesUsd,
    netProfitIfWinUsd: Math.max(0, sharesUsd - totalCostUsd),
  };
}
