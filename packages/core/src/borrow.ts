import { SCALE, SECONDS_PER_HOUR, divUp, min, mulDivUp } from "./units.ts";

/** 0.002% per hour, at SCALE. */
export const BASE_BORROW_RATE = (2n * SCALE) / 100_000n;
/** 0.018% per hour, at SCALE, reached on top of the base at the 50% utilization cap. */
export const UTILIZATION_BORROW_RATE = (18n * SCALE) / 100_000n;
const UTILIZATION_CAP = SCALE / 2n;

/**
 * Vault reserves ÷ vault value at SCALE, rounded up and at most 100%.
 * An empty vault with reserves counts as fully used.
 */
export function utilization(vaultReserves: bigint, vaultValue: bigint): bigint {
  if (vaultReserves <= 0n) return 0n;
  if (vaultValue <= 0n) return SCALE;
  return min(mulDivUp(vaultReserves, SCALE, vaultValue), SCALE);
}

/** Section 7.5: 0.002% + 0.018% × utilization ÷ 50%, per hour, at SCALE, rounded up. */
export function borrowRatePerHour(utilizationScaled: bigint): bigint {
  return BASE_BORROW_RATE + mulDivUp(UTILIZATION_BORROW_RATE, utilizationScaled, UTILIZATION_CAP);
}

/** Rolls the borrow index forward by the rate × the hours since its last update, rounded up. */
export function rollIndex(index: bigint, ratePerHour: bigint, elapsedSeconds: bigint): bigint {
  if (elapsedSeconds <= 0n) return index;
  return index + mulDivUp(ratePerHour, elapsedSeconds, SECONDS_PER_HOUR);
}

/** A position's borrow fees owed: reserve × (index now − its stored index), rounded up. */
export function borrowFeesOwed(reserve: bigint, index: bigint, storedIndex: bigint): bigint {
  if (index <= storedIndex) return 0n;
  return mulDivUp(reserve, index - storedIndex, SCALE);
}

/**
 * A market's borrow fees owed for marks (section 24.3): index × Σ reserve − Σ (reserve × stored index),
 * where reserveIndexSum is Σ (reserve × stored index) at SCALE.
 */
export function marketBorrowFeesOwed(index: bigint, reserveSum: bigint, reserveIndexSum: bigint): bigint {
  const owed = index * reserveSum - reserveIndexSum;
  return owed > 0n ? divUp(owed, SCALE) : 0n;
}
