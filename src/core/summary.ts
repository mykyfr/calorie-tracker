/**
 * Weekly summaries (Monday–Sunday): averages, rate of change and how many days you logged.
 */
import { addDays, daysBetween, startOfWeek, type ISODate } from './dates';
import { mean } from './stats';
import type { DayData } from './tdee';
import { trendOn, type TrendPoint, type WeighInPoint } from './trend';

export interface WeekSummary {
  weekStart: ISODate;
  /** Last day counted: Sunday, or today for the current week. */
  weekEnd: ISODate;
  /** Days of the week so far (7 for finished weeks). */
  daysElapsed: number;
  completeDays: number;
  /** Average kcal on complete days (undefined if none). */
  avgIntake?: number;
  avgProtein?: number;
  /** Average daily target over the days elapsed. */
  avgTarget?: number;
  weighIns: number;
  /** Trend weight at the end of the week. */
  trendEnd?: number;
  /** Change in trend weight since the end of the previous week (kg). */
  trendChangeKg?: number;
  /** Maintenance estimate at the end of the week. */
  maintenance?: number;
}

export function weeklySummaries(opts: {
  today: ISODate;
  weeks: number;
  days: DayData[];
  weighIns: WeighInPoint[];
  trend: TrendPoint[];
  /** Target and maintenance estimate for a date, if known. */
  dayInfo: (date: ISODate) => { target?: number; maintenance?: number } | undefined;
}): WeekSummary[] {
  const { today, days, weighIns, trend, dayInfo } = opts;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out: WeekSummary[] = [];
  const firstMonday = startOfWeek(today);

  for (let w = 0; w < opts.weeks; w++) {
    const weekStart = addDays(firstMonday, -7 * w);
    const sunday = addDays(weekStart, 6);
    const weekEnd = sunday < today ? sunday : today;
    const daysElapsed = daysBetween(weekStart, weekEnd) + 1;

    const complete: DayData[] = [];
    const targets: number[] = [];
    for (let d = weekStart; d <= weekEnd; d = addDays(d, 1)) {
      const day = byDate.get(d);
      if (day?.complete) complete.push(day);
      const t = dayInfo(d)?.target;
      if (t !== undefined) targets.push(t);
    }
    const weekWeighIns = weighIns.filter((x) => x.date >= weekStart && x.date <= weekEnd).length;
    const trendEnd = trendOn(trend, weekEnd);
    const trendBefore = trendOn(trend, addDays(weekStart, -1)) ?? trend.find((p) => p.date >= weekStart && p.date <= weekEnd)?.trend;

    out.push({
      weekStart,
      weekEnd,
      daysElapsed,
      completeDays: complete.length,
      avgIntake: complete.length ? mean(complete.map((d) => d.kcal)) : undefined,
      avgProtein: complete.length ? mean(complete.map((d) => d.protein ?? 0)) : undefined,
      avgTarget: targets.length ? mean(targets) : undefined,
      weighIns: weekWeighIns,
      trendEnd: weekWeighIns || trendEnd !== undefined ? trendEnd : undefined,
      trendChangeKg: trendEnd !== undefined && trendBefore !== undefined ? trendEnd - trendBefore : undefined,
      maintenance: dayInfo(weekEnd)?.maintenance,
    });
  }
  // Drop weeks entirely before you started (no data at all).
  while (out.length > 1) {
    const last = out[out.length - 1]!;
    if (last.completeDays === 0 && last.weighIns === 0 && !days.some((d) => d.date >= last.weekStart && d.date <= last.weekEnd)) out.pop();
    else break;
  }
  return out;
}

export interface WeekPace {
  /** Complete days counted so far this week (before today). */
  daysCounted: number;
  /** Average intake on those days. */
  avg: number;
  /** Days left in the week, including today. */
  daysLeft: number;
  /** Suggested daily intake for the rest of the week to average the target (capped). */
  suggested: number;
  /** True when the suggestion hit the ±20% cap. */
  capped: boolean;
  /** Within 50 kcal/day of the target: nothing to change. */
  onTrack: boolean;
}

/**
 * How this week is going against a steady daily target, and what to eat for the rest of
 * the week to still average the target. Only complete days before today count; incomplete
 * or unlogged days are treated as unknown (not as zero), so a forgotten day never tells
 * you to eat double. The change is capped at ±20% of the target per day.
 */
export function weekPace(opts: {
  today: ISODate;
  /** First day the current target applies from (Monday, or a goal start later in the week). */
  from: ISODate;
  target: number;
  days: DayData[];
}): WeekPace | undefined {
  const { today, from, target } = opts;
  const sunday = addDays(startOfWeek(today), 6);
  const counted = opts.days.filter((d) => d.date >= from && d.date < today && d.complete && d.kcal > 0);
  if (!counted.length || !(target > 0)) return undefined;
  const daysLeft = daysBetween(today, sunday) + 1;
  const shortfall = counted.reduce((s, d) => s + (target - d.kcal), 0);
  const raw = shortfall / daysLeft;
  const cap = target * 0.2;
  const adj = Math.max(-cap, Math.min(cap, raw));
  return {
    daysCounted: counted.length,
    avg: mean(counted.map((d) => d.kcal)),
    daysLeft,
    suggested: target + adj,
    capped: adj !== raw,
    onTrack: Math.abs(raw) < 50,
  };
}
