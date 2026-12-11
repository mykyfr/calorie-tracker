/**
 * Turning a maintenance estimate and a goal into a daily calorie target.
 *
 *   daily target = maintenance + (weekly rate × energy per kg ÷ 7)
 *
 * e.g. maintenance 2,600, gaining 0.25 kg/week: 2,600 + 0.25 × 7,700 / 7 ≈ 2,875 kcal.
 */

export type GoalType = 'maintain' | 'lose' | 'gain';

export interface Goal {
  type: GoalType;
  /** Size of the weekly change in kg (always positive; `type` gives the direction). */
  weeklyRateKg: number;
  /** Optional protein target, grams per kg of body weight. */
  proteinGPerKg?: number;
}

export type WarningLevel = 'info' | 'warning' | 'danger';

export interface GoalWarning {
  level: WarningLevel;
  message: string;
}

export interface DailyTarget {
  kcal: number;
  /** Planned surplus (+) or deficit (−) per day. */
  dailyDelta: number;
  proteinG?: number;
  warnings: GoalWarning[];
}

/** Lowest daily target we'll suggest without a loud warning. */
export const MIN_SAFE_TARGET_KCAL = 1200;

export function dailyTarget(
  maintenanceKcal: number,
  goal: Goal,
  bodyWeightKg: number,
  energyPerKg = 7700,
): DailyTarget {
  const rate = goal.type === 'maintain' ? 0 : Math.abs(goal.weeklyRateKg);
  const sign = goal.type === 'lose' ? -1 : goal.type === 'gain' ? 1 : 0;
  const dailyDelta = (sign * rate * energyPerKg) / 7;
  const kcal = maintenanceKcal + dailyDelta;
  const warnings: GoalWarning[] = [];
  const pctPerWeek = (rate / bodyWeightKg) * 100;

  if (goal.type === 'lose') {
    if (pctPerWeek > 1) {
      warnings.push({
        level: 'danger',
        message: `Losing ${rate.toFixed(2)} kg/week is over 1% of your body weight a week. That risks losing muscle and is hard to sustain.`,
      });
    }
    if (-dailyDelta > 0.25 * maintenanceKcal) {
      warnings.push({
        level: 'warning',
        message: `That's a deficit of over 25% of maintenance (${Math.round(-dailyDelta)} kcal/day). Consider a slower rate.`,
      });
    }
    if (kcal < MIN_SAFE_TARGET_KCAL) {
      warnings.push({
        level: 'danger',
        message: `A target under ${MIN_SAFE_TARGET_KCAL} kcal/day is very low. It makes getting enough nutrition hard and should be medically supervised.`,
      });
    }
  }

  if (goal.type === 'gain') {
    if (pctPerWeek > 1) {
      warnings.push({
        level: 'warning',
        message: `Gaining ${rate.toFixed(2)} kg/week (over 1% of body weight) will mostly add fat, not muscle.`,
      });
    } else if (pctPerWeek > 0.5) {
      warnings.push({
        level: 'info',
        message: `${rate.toFixed(2)} kg/week is a fast bulk. About 0.25–0.5% of body weight a week (${(bodyWeightKg * 0.0025).toFixed(2)}–${(bodyWeightKg * 0.005).toFixed(2)} kg) keeps fat gain lower.`,
      });
    }
  }

  const proteinG = goal.proteinGPerKg ? goal.proteinGPerKg * bodyWeightKg : undefined;
  return { kcal, dailyDelta, proteinG, warnings };
}

export interface GoalEta {
  /** Signed kg still to go (positive = to gain). */
  toGoKg: number;
  reached: boolean;
  /** Weeks to go at `rateKgPerWeek`, if you're heading the right way. */
  weeks?: number;
  rateKgPerWeek?: number;
  /** Which rate the estimate uses. */
  basis?: 'recent' | 'planned';
}

/**
 * How far you are from a goal weight and roughly when you'll get there.
 * Uses your recent trend rate when it's heading the right way (at least 0.03 kg/week),
 * otherwise the planned weekly rate from your goal.
 */
export function goalEta(opts: { currentKg: number; goalKg: number; recentRateKg?: number; plannedRateKg?: number }): GoalEta {
  const toGoKg = opts.goalKg - opts.currentKg;
  if (Math.abs(toGoKg) < 0.1) return { toGoKg, reached: true };
  const dir = Math.sign(toGoKg);
  const recent = opts.recentRateKg;
  let rate: number | undefined;
  let basis: GoalEta['basis'];
  if (recent !== undefined && Math.sign(recent) === dir && Math.abs(recent) >= 0.03) {
    rate = Math.abs(recent);
    basis = 'recent';
  } else if (opts.plannedRateKg && opts.plannedRateKg > 0) {
    rate = opts.plannedRateKg;
    basis = 'planned';
  }
  return { toGoKg, reached: false, ...(rate ? { weeks: Math.abs(toGoKg) / rate, rateKgPerWeek: rate * dir, basis } : {}) };
}
