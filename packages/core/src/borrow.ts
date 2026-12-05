import { SCALE, SECONDS_PER_HOUR, divUp, min, mulDivUp } from "./units.ts";

export const BASE_BORROW_RATE = (2n * SCALE) / 100_000n;
export const UTILIZATION_BORROW_RATE = (18n * SCALE) / 100_000n;
const UTILIZATION_CAP = SCALE / 2n;

export function utilization(vaultReserves: bigint, vaultValue: bigint): bigint {
  if (vaultReserves <= 0n) return 0n;
  if (vaultValue <= 0n) return SCALE;
  return min(mulDivUp(vaultReserves, SCALE, vaultValue), SCALE);
}

export function borrowRatePerHour(utilizationScaled: bigint): bigint {
  return BASE_BORROW_RATE + mulDivUp(UTILIZATION_BORROW_RATE, utilizationScaled, UTILIZATION_CAP);
}

export function rollIndex(index: bigint, ratePerHour: bigint, elapsedSeconds: bigint): bigint {
  if (elapsedSeconds <= 0n) return index;
  return index + mulDivUp(ratePerHour, elapsedSeconds, SECONDS_PER_HOUR);
}

export function borrowFeesOwed(reserve: bigint, index: bigint, storedIndex: bigint): bigint {
  if (index <= storedIndex) return 0n;
  return mulDivUp(reserve, index - storedIndex, SCALE);
}

export function marketBorrowFeesOwed(index: bigint, reserveSum: bigint, reserveIndexSum: bigint): bigint {
  const owed = index * reserveSum - reserveIndexSum;
  return owed > 0n ? divUp(owed, SCALE) : 0n;
}
