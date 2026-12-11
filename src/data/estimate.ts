/**
 * Gathers stored data and runs the maintenance algorithm for a given day (or every day
 * in a range, for charts), then works out the daily target from the goal.
 *
 * WEEKLY TARGET: the maintenance estimate wobbles by ~50 kcal from day to day as new
 * weigh-ins arrive (that's normal statistical noise, well inside its range). To keep your
 * target steady, it's recalculated once a week, on Monday, from that day's estimate,
 * or on the day you change your goal.
 */

import type { TrackerDB } from './db';
import { addDays, ageOn, startOfWeek, type ISODate } from '../core/dates';
import { formulaTdee, FORMULA_SD_KCAL } from '../core/bmr';
import { estimateTdee, type DayData, type TdeeEstimate } from '../core/tdee';
import { computeTrend, trendOn, type TrendPoint } from '../core/trend';
import { dailyTarget, type DailyTarget } from '../core/goals';
import type { GoalPeriod, Profile, Settings, WeighIn } from './types';

export interface Snapshot {
  asOf: ISODate;
  estimate: TdeeEstimate;
  /** Body weight used: latest trend weight, or the setup weight if there are no weigh-ins yet. */
  weightKg: number;
  /** True if `weightKg` comes from weigh-ins (false = setup weight). */
  weightFromTrend: boolean;
  goal?: GoalPeriod;
  target?: DailyTarget;
  /** The day whose estimate the target was calculated from (Monday, or the goal's start). */
  targetBasisDate?: ISODate;
  targetBasisKcal?: number;
}

/** Everything the calculation needs, loaded once. */
export interface LoadedData {
  settings: Settings & { profile: Profile };
  days: DayData[];
  weighIns: WeighIn[];
  goals: GoalPeriod[];
  trend: TrendPoint[];
}

/** Loads data needed for snapshots between `from` and `to`. */
export async function loadData(db: TrackerDB, from: ISODate, to: ISODate, settings?: Settings): Promise<LoadedData | undefined> {
  settings ??= await db.getSettings();
  if (!settings.profile) return undefined;
  // Enough history before `from` for the window, the settle days and a previous period.
  const start = addDays(from, -(2 * settings.windowDays + settings.settleDays + 14));
  const [days, weighIns, goals] = await Promise.all([
    db.dayData(start, to),
    db.weighIns.where('date').between(start, to, true, true).toArray(),
    db.goals.orderBy('startDate').toArray(),
  ]);
  return { settings: settings as LoadedData['settings'], days, weighIns, goals, trend: computeTrend(weighIns) };
}

/** Pure calculation of the estimate on one day. */
function estimateOn(data: LoadedData, asOf: ISODate): { estimate: TdeeEstimate; weightKg: number; fromTrend: boolean } {
  const { settings, days, weighIns, goals, trend } = data;
  const profile = settings.profile;
  const trendWeight = trendOn(trend, asOf);
  const weightKg = trendWeight ?? profile.startWeightKg;
  const formula = formulaTdee(
    { sex: profile.sex, weightKg, heightCm: profile.heightCm, ageYears: ageOn(profile.birthDate, asOf) },
    profile.activityFactor,
  );
  const estimate = estimateTdee({
    asOf,
    days,
    weighIns,
    phaseStarts: goals.map((g) => g.startDate),
    formulaKcal: formula,
    formulaSd: FORMULA_SD_KCAL,
    config: { windowDays: settings.windowDays, energyPerKg: settings.energyPerKg, settleDays: settings.settleDays },
  });
  return { estimate, weightKg, fromTrend: trendWeight !== undefined };
}

/** Pure calculation of the full snapshot (estimate + weekly target) on one day. */
export function snapshotFrom(data: LoadedData, asOf: ISODate): Snapshot {
  const { settings, goals } = data;
  const { estimate, weightKg, fromTrend } = estimateOn(data, asOf);
  const goal = goals.filter((g) => g.startDate <= asOf).pop();

  let target: DailyTarget | undefined;
  let targetBasisDate: ISODate | undefined;
  let targetBasisKcal: number | undefined;
  if (goal) {
    const monday = startOfWeek(asOf);
    targetBasisDate = goal.startDate > monday ? goal.startDate : monday;
    const basis = targetBasisDate === asOf ? { estimate, weightKg } : estimateOn(data, targetBasisDate);
    targetBasisKcal = basis.estimate.kcal;
    target = dailyTarget(
      basis.estimate.kcal,
      { type: goal.type, weeklyRateKg: goal.weeklyRateKg, proteinGPerKg: settings.proteinGPerKg },
      weightKg, // protein follows today's weight
      settings.energyPerKg,
    );
  }
  return { asOf, estimate, weightKg, weightFromTrend: fromTrend, goal, target, targetBasisDate, targetBasisKcal };
}

export async function computeSnapshot(db: TrackerDB, asOf: ISODate, settings?: Settings): Promise<Snapshot | undefined> {
  const data = await loadData(db, asOf, asOf, settings);
  return data && snapshotFrom(data, asOf);
}

/** Snapshots for every day from `from` to `to` (for charts and weekly summaries). */
export async function computeHistory(db: TrackerDB, from: ISODate, to: ISODate, settings?: Settings): Promise<{ data: LoadedData; snapshots: Snapshot[] } | undefined> {
  const data = await loadData(db, from, to, settings);
  if (!data) return undefined;
  const snapshots: Snapshot[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) snapshots.push(snapshotFrom(data, d));
  return { data, snapshots };
}
