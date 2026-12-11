/**
 * Trend weight: an exponentially weighted moving average (EWMA) of your weigh-ins.
 *
 * WHY THE TREND MATTERS MORE THAN TODAY'S NUMBER
 * Your scale weight swings by 0.5–1.5 kg from day to day because of water, salt,
 * carbs (glycogen holds about 3 g of water per gram), food still in your gut and
 * training soreness. None of that is fat or muscle. Real tissue changes slowly:
 * a 300 kcal/day surplus adds roughly 0.25–0.3 kg a WEEK. The trend smooths away
 * the noise so you can see the slow real change underneath.
 *
 * HOW IT WORKS
 *   trend_today = trend_yesterday + α × (scale_today − trend_yesterday)
 * With α = 0.1 (the classic "Hacker's Diet" value), each weigh-in moves the trend
 * 10% of the way towards itself.
 *
 * GAPS: if you skip days, the trend catches up as if it had seen the same value on
 * each missed day: α_eff = 1 − (1 − α)^gapDays. Missing days never crash or freeze it.
 *
 * START-UP: with α = 0.1 alone, the very first reading would anchor the trend for
 * weeks (if your first morning happened to be a 0.8 kg water-heavy day, so would the
 * trend be). So for the first 10 weigh-ins the trend is the plain average of the
 * readings so far (α = 1/n), handing over smoothly to the 10% rule at the 10th.
 */

import { daysBetween, type ISODate } from './dates';

export interface WeighInPoint {
  date: ISODate;
  kg: number;
}

export interface TrendPoint {
  date: ISODate;
  /** The scale reading. */
  raw: number;
  /** Smoothed trend weight on this date. */
  trend: number;
}

export const DEFAULT_TREND_ALPHA = 0.1;

/**
 * Sorts weigh-ins by date and removes invalid values and duplicate dates (the last one wins).
 */
export function cleanWeighIns(weighIns: WeighInPoint[]): WeighInPoint[] {
  const byDate = new Map<ISODate, number>();
  for (const w of weighIns) {
    if (Number.isFinite(w.kg) && w.kg > 20 && w.kg < 400) byDate.set(w.date, w.kg);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, kg]) => ({ date, kg }));
}

/** Computes the trend at each weigh-in. The first trend value equals the first reading. */
export function computeTrend(weighIns: WeighInPoint[], alpha = DEFAULT_TREND_ALPHA): TrendPoint[] {
  const clean = cleanWeighIns(weighIns);
  const out: TrendPoint[] = [];
  let prev: TrendPoint | undefined;
  let n = 0;
  for (const w of clean) {
    n++;
    if (!prev) {
      prev = { date: w.date, raw: w.kg, trend: w.kg };
    } else {
      const gap = Math.max(1, daysBetween(prev.date, w.date));
      const a = Math.max(1 - (1 - alpha) ** gap, 1 / n);
      prev = { date: w.date, raw: w.kg, trend: prev.trend + a * (w.kg - prev.trend) };
    }
    out.push(prev);
  }
  return out;
}

/** The latest trend value on or before `date`, or undefined if there's none yet. */
export function trendOn(trend: TrendPoint[], date: ISODate): number | undefined {
  let value: number | undefined;
  for (const p of trend) {
    if (p.date > date) break;
    value = p.trend;
  }
  return value;
}
