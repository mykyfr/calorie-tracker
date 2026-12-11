/**
 * Starting maintenance estimate (used only until your own data takes over).
 *
 * Mifflin-St Jeor (1990) estimates resting energy use (BMR). Multiplying by an
 * activity factor gives total daily energy expenditure (TDEE). For individuals the
 * formula is typically within about ±10% (roughly ±250 kcal), which is why
 * the adaptive algorithm treats it as an uncertain first guess.
 */

export type Sex = 'male' | 'female';

export interface BodyStats {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  ageYears: number;
}

/** Mifflin-St Jeor BMR, in kcal/day. */
export function mifflinStJeor({ sex, weightKg, heightCm, ageYears }: BodyStats): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  return sex === 'male' ? base + 5 : base - 161;
}

export interface ActivityLevel {
  id: string;
  factor: number;
  label: string;
  description: string;
}

/** Standard activity multipliers. */
export const ACTIVITY_LEVELS: ActivityLevel[] = [
  { id: 'sedentary', factor: 1.2, label: 'Sedentary', description: 'Desk job, little exercise' },
  { id: 'light', factor: 1.375, label: 'Lightly active', description: 'Light exercise 1–3 days/week' },
  { id: 'moderate', factor: 1.55, label: 'Moderately active', description: 'Hard training 3–5 days/week' },
  { id: 'very', factor: 1.725, label: 'Very active', description: 'Hard training 6–7 days/week, or active job' },
  { id: 'extra', factor: 1.9, label: 'Extremely active', description: 'Physical job plus hard training' },
];

/** Typical individual error of the formula estimate (1 standard deviation), in kcal. */
export const FORMULA_SD_KCAL = 300;

/** BMR × activity factor = starting TDEE estimate. */
export function formulaTdee(stats: BodyStats, activityFactor: number): number {
  return mifflinStJeor(stats) * activityFactor;
}
