/**
 * Every nutrient the app knows about.
 *
 * STORAGE CONVENTION (same as Open Food Facts):
 *   energy in kcal, everything else in GRAMS, always per 100 g of food.
 *   A food with 80 mg of vitamin C per 100 g stores vitaminC = 0.08.
 * `displayUnit` and `factor` convert grams to the unit shown on screen.
 *
 * `ri` = UK adult Reference Intake / Nutrient Reference Value (the "% RI" on UK
 * labels), in display units. Fibre uses the UK SACN recommendation of 30 g.
 * These are label reference values, not personal targets.
 */

export type NutrientGroup = 'main' | 'detail' | 'vitamin' | 'mineral' | 'other';

export interface NutrientDef {
  id: string;
  label: string;
  group: NutrientGroup;
  displayUnit: 'kcal' | 'g' | 'mg' | 'µg';
  /** Multiply the stored value (g) by this to get display units. */
  factor: number;
  /** Open Food Facts field name (without the `_100g` suffix). */
  off: string;
  ri?: number;
}

const g = 1, mg = 1000, ug = 1_000_000;

const NUTRIENT_LIST = [
  // Main: shown everywhere
  { id: 'kcal', label: 'Energy', group: 'main', displayUnit: 'kcal', factor: 1, off: 'energy-kcal', ri: 2000 },
  { id: 'protein', label: 'Protein', group: 'main', displayUnit: 'g', factor: g, off: 'proteins', ri: 50 },
  { id: 'carbs', label: 'Carbohydrate', group: 'main', displayUnit: 'g', factor: g, off: 'carbohydrates', ri: 260 },
  { id: 'fat', label: 'Fat', group: 'main', displayUnit: 'g', factor: g, off: 'fat', ri: 70 },
  // Label details
  { id: 'sugars', label: 'of which sugars', group: 'detail', displayUnit: 'g', factor: g, off: 'sugars', ri: 90 },
  { id: 'saturatedFat', label: 'of which saturates', group: 'detail', displayUnit: 'g', factor: g, off: 'saturated-fat', ri: 20 },
  { id: 'monounsaturatedFat', label: 'Monounsaturated fat', group: 'detail', displayUnit: 'g', factor: g, off: 'monounsaturated-fat' },
  { id: 'polyunsaturatedFat', label: 'Polyunsaturated fat', group: 'detail', displayUnit: 'g', factor: g, off: 'polyunsaturated-fat' },
  { id: 'omega3', label: 'Omega-3', group: 'detail', displayUnit: 'g', factor: g, off: 'omega-3-fat' },
  { id: 'transFat', label: 'Trans fat', group: 'detail', displayUnit: 'g', factor: g, off: 'trans-fat' },
  { id: 'cholesterol', label: 'Cholesterol', group: 'detail', displayUnit: 'mg', factor: mg, off: 'cholesterol' },
  { id: 'fibre', label: 'Fibre', group: 'detail', displayUnit: 'g', factor: g, off: 'fiber', ri: 30 },
  { id: 'salt', label: 'Salt', group: 'detail', displayUnit: 'g', factor: g, off: 'salt', ri: 6 },
  // Vitamins
  { id: 'vitaminA', label: 'Vitamin A', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'vitamin-a', ri: 800 },
  { id: 'vitaminD', label: 'Vitamin D', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'vitamin-d', ri: 5 },
  { id: 'vitaminE', label: 'Vitamin E', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-e', ri: 12 },
  { id: 'vitaminK', label: 'Vitamin K', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'vitamin-k', ri: 75 },
  { id: 'vitaminC', label: 'Vitamin C', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-c', ri: 80 },
  { id: 'thiamin', label: 'Thiamin (B1)', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-b1', ri: 1.1 },
  { id: 'riboflavin', label: 'Riboflavin (B2)', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-b2', ri: 1.4 },
  { id: 'niacin', label: 'Niacin (B3)', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-pp', ri: 16 },
  { id: 'pantothenicAcid', label: 'Pantothenic acid (B5)', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'pantothenic-acid', ri: 6 },
  { id: 'vitaminB6', label: 'Vitamin B6', group: 'vitamin', displayUnit: 'mg', factor: mg, off: 'vitamin-b6', ri: 1.4 },
  { id: 'biotin', label: 'Biotin (B7)', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'biotin', ri: 50 },
  { id: 'folate', label: 'Folate (B9)', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'vitamin-b9', ri: 200 },
  { id: 'vitaminB12', label: 'Vitamin B12', group: 'vitamin', displayUnit: 'µg', factor: ug, off: 'vitamin-b12', ri: 2.5 },
  // Minerals
  { id: 'sodium', label: 'Sodium', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'sodium' },
  { id: 'potassium', label: 'Potassium', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'potassium', ri: 2000 },
  { id: 'chloride', label: 'Chloride', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'chloride', ri: 800 },
  { id: 'calcium', label: 'Calcium', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'calcium', ri: 800 },
  { id: 'phosphorus', label: 'Phosphorus', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'phosphorus', ri: 700 },
  { id: 'magnesium', label: 'Magnesium', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'magnesium', ri: 375 },
  { id: 'iron', label: 'Iron', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'iron', ri: 14 },
  { id: 'zinc', label: 'Zinc', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'zinc', ri: 10 },
  { id: 'copper', label: 'Copper', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'copper', ri: 1 },
  { id: 'manganese', label: 'Manganese', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'manganese', ri: 2 },
  { id: 'selenium', label: 'Selenium', group: 'mineral', displayUnit: 'µg', factor: ug, off: 'selenium', ri: 55 },
  { id: 'iodine', label: 'Iodine', group: 'mineral', displayUnit: 'µg', factor: ug, off: 'iodine', ri: 150 },
  { id: 'chromium', label: 'Chromium', group: 'mineral', displayUnit: 'µg', factor: ug, off: 'chromium', ri: 40 },
  { id: 'molybdenum', label: 'Molybdenum', group: 'mineral', displayUnit: 'µg', factor: ug, off: 'molybdenum', ri: 50 },
  { id: 'fluoride', label: 'Fluoride', group: 'mineral', displayUnit: 'mg', factor: mg, off: 'fluoride', ri: 3.5 },
  // Other
  { id: 'caffeine', label: 'Caffeine', group: 'other', displayUnit: 'mg', factor: mg, off: 'caffeine' },
  { id: 'alcohol', label: 'Alcohol', group: 'other', displayUnit: 'g', factor: g, off: 'alcohol' },
  { id: 'water', label: 'Water', group: 'other', displayUnit: 'g', factor: g, off: 'water' },
] as const satisfies readonly NutrientDef[];

export type NutrientId = (typeof NUTRIENT_LIST)[number]['id'];

/** All nutrients, in display order. */
export const NUTRIENTS: readonly (NutrientDef & { id: NutrientId })[] = NUTRIENT_LIST;

/** Nutrient amounts. Missing keys mean "unknown", not zero. */
export type Nutrients = Partial<Record<NutrientId, number>>;

export const NUTRIENT_BY_ID: Record<NutrientId, NutrientDef> = Object.fromEntries(
  NUTRIENTS.map((n) => [n.id, n]),
) as Record<NutrientId, NutrientDef>;

/** Scales per-100 g values to an amount in grams. */
export function scaleNutrients(per100g: Nutrients, grams: number): Nutrients {
  const out: Nutrients = {};
  const f = grams / 100;
  for (const [id, v] of Object.entries(per100g) as [NutrientId, number][]) {
    if (Number.isFinite(v)) out[id] = v * f;
  }
  return out;
}

/** Adds nutrient sets. A nutrient is present in the result if any input has it. */
export function sumNutrients(list: Nutrients[]): Nutrients {
  const out: Nutrients = {};
  for (const n of list) {
    for (const [id, v] of Object.entries(n) as [NutrientId, number][]) {
      if (Number.isFinite(v)) out[id] = (out[id] ?? 0) + v;
    }
  }
  return out;
}

/** Stored value -> display value, e.g. 0.08 g vitamin C -> 80 (mg). */
export function toDisplay(id: NutrientId, stored: number): number {
  return stored * NUTRIENT_BY_ID[id].factor;
}

/** Display value -> stored value. */
export function fromDisplay(id: NutrientId, display: number): number {
  return display / NUTRIENT_BY_ID[id].factor;
}
