/** Display helpers shared by screens. */
import { NUTRIENT_BY_ID, toDisplay, type NutrientId } from '../core/nutrients';

/**
 * Parses user-typed numbers. Returns NaN for blank/invalid.
 * Commas: "1,000" or "12,500.5" are thousands separators (UK style); a single comma that
 * isn't followed by exactly 3 digits is a decimal point ("1,5" = 1.5).
 */
export function parseNum(text: string): number {
  let t = text.trim().replace(/\s/g, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  return t === '' ? NaN : Number(t);
}

/** Formats a stored nutrient value in its display unit, e.g. '80 mg'. */
export function fmtNutrient(id: NutrientId, stored: number | undefined): string {
  if (stored === undefined) return '–';
  const def = NUTRIENT_BY_ID[id];
  const v = toDisplay(id, stored);
  const decimals = def.displayUnit === 'kcal' ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : v >= 1 ? 1 : 2;
  const text = v >= 1000 ? Math.round(v).toLocaleString('en-GB') : v.toFixed(decimals);
  return `${text}${def.displayUnit === 'kcal' ? ' kcal' : ' ' + def.displayUnit}`;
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

/** "117 kcal / 1 scoop" for foods with a serving size, else "380 /100 g". */
export function kcalPer(food: { per100g: { kcal?: number }; servings: { label: string; grams: number }[] }): string {
  const s = food.servings[0];
  if (s) return `${kcal(((food.per100g.kcal ?? 0) * s.grams) / 100)} / ${s.label}`;
  return `${kcal(food.per100g.kcal)} /100 g`;
}
