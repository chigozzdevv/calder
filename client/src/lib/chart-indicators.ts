import type { CandlePoint } from "@/lib/types";

export type ChartIndicatorId = "sma" | "ema" | "bollinger" | "vwap" | "rsi" | "macd";

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface BollingerResult {
  lower: IndicatorPoint[];
  middle: IndicatorPoint[];
  upper: IndicatorPoint[];
}

export interface MacdResult {
  histogram: IndicatorPoint[];
  macd: IndicatorPoint[];
  signal: IndicatorPoint[];
}

function simpleMovingAverage(points: IndicatorPoint[], period: number): IndicatorPoint[] {
  if (period < 1 || points.length < period) return [];
  const result: IndicatorPoint[] = [];
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    sum += points[index]!.value;
    if (index >= period) sum -= points[index - period]!.value;
    if (index >= period - 1) result.push({ time: points[index]!.time, value: sum / period });
  }
  return result;
}

function exponentialMovingAverage(points: IndicatorPoint[], period: number): IndicatorPoint[] {
  if (period < 1 || points.length < period) return [];
  const result: IndicatorPoint[] = [];
  const multiplier = 2 / (period + 1);
  let current = points.slice(0, period).reduce((total, point) => total + point.value, 0) / period;
  result.push({ time: points[period - 1]!.time, value: current });
  for (let index = period; index < points.length; index += 1) {
    current = (points[index]!.value - current) * multiplier + current;
    result.push({ time: points[index]!.time, value: current });
  }
  return result;
}

function relativeStrength(averageGain: number, averageLoss: number): number {
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  const rs = averageGain / averageLoss;
  return 100 - 100 / (1 + rs);
}

/** 20-period simple moving average over candle closes. */
export function computeSma(candles: CandlePoint[], period = 20): IndicatorPoint[] {
  return simpleMovingAverage(
    candles.map(({ close, time }) => ({ time, value: close })),
    period,
  );
}

/** 20-period exponential moving average over candle closes. */
export function computeEma(candles: CandlePoint[], period = 20): IndicatorPoint[] {
  return exponentialMovingAverage(
    candles.map(({ close, time }) => ({ time, value: close })),
    period,
  );
}

/** Bollinger Bands (20, 2) over candle closes. */
export function computeBollinger(
  candles: CandlePoint[],
  period = 20,
  standardDeviations = 2,
): BollingerResult {
  const result: BollingerResult = { lower: [], middle: [], upper: [] };
  if (period < 1 || candles.length < period) return result;
  for (let index = period - 1; index < candles.length; index += 1) {
    const window = candles.slice(index - period + 1, index + 1);
    const mean = window.reduce((total, candle) => total + candle.close, 0) / period;
    const variance = window.reduce((total, candle) => total + (candle.close - mean) ** 2, 0) / period;
    const deviation = Math.sqrt(variance) * standardDeviations;
    const time = candles[index]!.time;
    result.middle.push({ time, value: mean });
    result.upper.push({ time, value: mean + deviation });
    result.lower.push({ time, value: mean - deviation });
  }
  return result;
}

/** Cumulative volume-weighted average price over the loaded window. */
export function computeVwap(candles: CandlePoint[]): IndicatorPoint[] {
  const result: IndicatorPoint[] = [];
  let cumulativePv = 0;
  let cumulativeVol = 0;
  for (const candle of candles) {
    if (!candle.volume || !Number.isFinite(candle.volume) || candle.volume <= 0) continue;
    const typical = (candle.high + candle.low + candle.close) / 3;
    cumulativePv += typical * candle.volume;
    cumulativeVol += candle.volume;
    result.push({ time: candle.time, value: cumulativePv / cumulativeVol });
  }
  return result;
}

/** 14-period Wilder RSI over candle closes. */
export function computeRsi(candles: CandlePoint[], period = 14): IndicatorPoint[] {
  if (period < 1 || candles.length <= period) return [];
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const delta = candles[i]!.close - candles[i - 1]!.close;
    avgGain += Math.max(delta, 0);
    avgLoss += Math.max(-delta, 0);
  }
  avgGain /= period;
  avgLoss /= period;

  const result: IndicatorPoint[] = [
    { time: candles[period]!.time, value: relativeStrength(avgGain, avgLoss) },
  ];
  for (let i = period + 1; i < candles.length; i += 1) {
    const delta = candles[i]!.close - candles[i - 1]!.close;
    avgGain = (avgGain * (period - 1) + Math.max(delta, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-delta, 0)) / period;
    result.push({ time: candles[i]!.time, value: relativeStrength(avgGain, avgLoss) });
  }
  return result;
}

/** MACD (12, 26, 9) over candle closes. */
export function computeMacd(
  candles: CandlePoint[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdResult {
  const prices = candles.map(({ close, time }) => ({ time, value: close }));
  const fast = new Map(exponentialMovingAverage(prices, fastPeriod).map((p) => [p.time, p.value]));
  const slow = exponentialMovingAverage(prices, slowPeriod);
  const macdLine = slow.flatMap((p) => {
    const f = fast.get(p.time);
    return f === undefined ? [] : [{ time: p.time, value: f - p.value }];
  });
  const signalLine = exponentialMovingAverage(macdLine, signalPeriod);
  const signalByTime = new Map(signalLine.map((p) => [p.time, p.value]));
  const histogram = macdLine.flatMap((p) => {
    const s = signalByTime.get(p.time);
    return s === undefined ? [] : [{ time: p.time, value: p.value - s }];
  });
  return { histogram, macd: macdLine, signal: signalLine };
}
