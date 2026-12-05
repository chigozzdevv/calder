import { tradingFee } from "./fees.ts";
import { capPrice, pnl, reserveOf, sizeOf } from "./reserve.ts";
import { PROTOCOL } from "./tiers.ts";
import type { Checked, Side } from "./types.ts";
import { BPS, mulDivUp } from "./units.ts";

export interface RenewalInput {
  side: Side;
  size: bigint;
  quantity: bigint;
  collateral: bigint;
  entryPrice: bigint;
  reserve: bigint;
  closingPrice: bigint;
  maxMoveBps: bigint;
  maxLeverage: bigint;
  borrowOwed: bigint;
  calderFeeBps: bigint;
  appFeeBps: bigint;
  feeMultiplier: bigint;
  keeperReward: bigint;
}

export interface Renewal {
  pnl: bigint;
  size: bigint;
  entryPrice: bigint;
  quantity: bigint;
  collateral: bigint;
  collateralTopUp: bigint;
  collateralReleased: bigint;
  reserve: bigint;
  capPrice: bigint;
  calderFee: bigint;
  appFee: bigint;
  borrowFees: bigint;
  keeperReward: bigint;
  payout: bigint;
}

export function renew(input: RenewalInput): Checked<Renewal> {
  if (input.size > input.maxLeverage * input.collateral) return { ok: false, reason: "LeverageTooHigh" };
  const profit = pnl(input.side, input.quantity, input.entryPrice, input.closingPrice, input.reserve);
  const size = sizeOf(input.quantity, input.closingPrice);
  const collateral = mulDivUp(size, input.collateral, input.size);
  const collateralTopUp = collateral > input.collateral ? collateral - input.collateral : 0n;
  const collateralReleased = collateral < input.collateral ? input.collateral - collateral : 0n;
  const calderFee = tradingFee(size, input.calderFeeBps, input.feeMultiplier);
  const appFee = tradingFee(size, input.appFeeBps);
  const costs = collateralTopUp + input.borrowOwed + calderFee + appFee + input.keeperReward;
  if (profit <= 0n || profit < costs) return { ok: false, reason: "NotProfitable" };
  return {
    ok: true,
    value: {
      pnl: profit,
      size,
      entryPrice: input.closingPrice,
      quantity: input.quantity,
      collateral,
      collateralTopUp,
      collateralReleased,
      reserve: reserveOf(size, input.maxMoveBps),
      capPrice: capPrice(input.side, input.closingPrice, input.maxMoveBps),
      calderFee,
      appFee,
      borrowFees: input.borrowOwed,
      keeperReward: input.keeperReward,
      payout: profit - costs + collateralReleased,
    },
  };
}

export function autoRenewPrice(side: Side, entryPrice: bigint, cap: bigint): bigint {
  const distance = side === "long" ? cap - entryPrice : entryPrice - cap;
  const trigger = mulDivUp(distance, PROTOCOL.autoRenewTriggerBps, BPS);
  return side === "long" ? entryPrice + trigger : entryPrice - trigger;
}

export function autoRenewDue(side: Side, entryPrice: bigint, cap: bigint, closingPrice: bigint): boolean {
  const trigger = autoRenewPrice(side, entryPrice, cap);
  return side === "long" ? closingPrice >= trigger : closingPrice <= trigger;
}
