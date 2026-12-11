/**
 * Gathers stored data and runs the maintenance algorithm for a given day,
 * then works out the daily target from the goal.
 */

import type { TrackerDB } from './db';
import { addDays, ageOn, type ISODate } from '../core/dates';
import { formulaTdee, FORMULA_SD_KCAL } from '../core/bmr';
import { estimateTdee, type TdeeEstimate } from '../core/tdee';
import { computeTrend, trendOn } from '../core/trend';
import { dailyTarget, type DailyTarget } from '../core/goals';
import type { GoalPeriod, Settings } from './types';

export interface Snapshot {
  asOf: ISODate;
  estimate: TdeeEstimate;
  /** Body weight used: latest trend weight, or the setup weight if there are no weigh-ins yet. */
  weightKg: number;
  /** True if `weightKg` comes from weigh-ins (false = setup weight). */
  weightFromTrend: boolean;
  goal?: GoalPeriod;
  target?: DailyTarget;
}

export async function computeSnapshot(db: TrackerDB, asOf: ISODate, settings?: Settings): Promise<Snapshot | undefined> {
  settings ??= await db.getSettings();
  const profile = settings.profile;
  if (!profile) return undefined;

  // Enough history for the window, the settle days and a previous period.
  const from = addDays(asOf, -(2 * settings.windowDays + settings.settleDays + 7));
  const [days, weighIns, goals] = await Promise.all([
    db.dayData(from, asOf),
    db.weighIns.where('date').between(from, asOf, true, true).toArray(),
    db.goals.toArray(),
  ]);

  const trendWeight = trendOn(computeTrend(weighIns), asOf);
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

  const goal = goals.filter((g) => g.startDate <= asOf).sort((a, b) => (a.startDate < b.startDate ? -1 : 1)).pop();
  const target = goal
    ? dailyTarget(
        estimate.kcal,
        { type: goal.type, weeklyRateKg: goal.weeklyRateKg, proteinGPerKg: settings.proteinGPerKg },
        weightKg,
        settings.energyPerKg,
      )
    : undefined;

  return { asOf, estimate, weightKg, weightFromTrend: trendWeight !== undefined, goal, target };
}
