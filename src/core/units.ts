/**
 * Unit conversions. Everything is stored in metric (kg, cm, kcal);
 * imperial units are only for display and input.
 */

export const KG_PER_LB = 0.45359237;
export const LB_PER_STONE = 14;
export const CM_PER_INCH = 2.54;

export type WeightUnit = 'kg' | 'st-lb';

export function stLbToKg(stone: number, pounds: number): number {
  return (stone * LB_PER_STONE + pounds) * KG_PER_LB;
}

/** Splits kg into whole stone plus pounds (rounded to 0.1 lb). */
export function kgToStLb(kg: number): { stone: number; pounds: number } {
  const totalLb = kg / KG_PER_LB;
  let stone = Math.floor(totalLb / LB_PER_STONE);
  let pounds = Math.round((totalLb - stone * LB_PER_STONE) * 10) / 10;
  if (pounds >= LB_PER_STONE) {
    stone += 1;
    pounds = 0;
  }
  return { stone, pounds };
}

export function feetInchesToCm(feet: number, inches: number): number {
  return (feet * 12 + inches) * CM_PER_INCH;
}

/** '63.4 kg' or '9 st 13.8 lb' */
export function formatWeight(kg: number, unit: WeightUnit, decimals = 1): string {
  if (unit === 'kg') return `${kg.toFixed(decimals)} kg`;
  const { stone, pounds } = kgToStLb(kg);
  return `${stone} st ${pounds.toFixed(1)} lb`;
}

/** Formats a weight change, always signed: '+0.25 kg' / '−0.3 kg'. */
export function formatWeightChange(kg: number, unit: WeightUnit, decimals = 2): string {
  const sign = kg > 0 ? '+' : kg < 0 ? '−' : '±';
  const abs = Math.abs(kg);
  if (unit === 'kg') return `${sign}${abs.toFixed(decimals)} kg`;
  return `${sign}${(abs / KG_PER_LB).toFixed(1)} lb`;
}

/** Rounds kcal to the nearest 10 for display: estimates are never more precise than that. */
export function roundKcal(kcal: number): number {
  return Math.round(kcal / 10) * 10;
}
