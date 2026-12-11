/** Display helpers shared by screens. */
import { NUTRIENT_BY_ID, toDisplay, type NutrientId } from '../core/nutrients';

/** Parses user-typed numbers; accepts a comma as decimal point. Returns NaN for blank/invalid. */
export function parseNum(text: string): number {
  const t = text.trim().replace(',', '.');
  return t === '' ? NaN : Number(t);
}

/** Formats a stored nutrient value in its display unit, e.g. '80 mg'. */
export function fmtNutrient(id: NutrientId, stored: number | undefined): string {
  if (stored === undefined) return '–';
  const def = NUTRIENT_BY_ID[id];
  const v = toDisplay(id, stored);
  const decimals = def.displayUnit === 'kcal' ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : v >= 1 ? 1 : 2;
  return `${v.toFixed(decimals)}${def.displayUnit === 'kcal' ? ' kcal' : ' ' + def.displayUnit}`;
}

/** Whole kcal with thousands separator: '2,875'. */
export function kcal(n: number | undefined): string {
  return n === undefined || !Number.isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB');
}

/** Grams to 0 or 1 decimal. */
export function grams(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '–';
  return n >= 10 ? `${Math.round(n)}` : n.toFixed(1);
}
