/**
 * Built-in UK food database: McCance and Widdowson's "The Composition of Foods
 * Integrated Dataset" (CoFID 2019), published by Public Health England under the Open
 * Government Licence v3.0. About 2,900 everyday foods (raw and cooked meats, fish, eggs,
 * dairy, fruit, veg, grains, dishes...) with full vitamins and minerals, measured in
 * laboratories. It's the reference dataset behind UK nutrition science.
 *
 * It's bundled with the app (built by scripts/build-cofid.py), so it works offline and
 * searches instantly. It's loaded the first time you search, not at start-up.
 */
import { fromDisplay, type NutrientId, type Nutrients } from '../core/nutrients';
import type { Food } from './types';

export const COFID_SOURCE =
  "McCance and Widdowson's The Composition of Foods Integrated Dataset (CoFID), Public Health England. Open Government Licence v3.0.";

export interface CofidFood {
  code: string;
  name: string;
  per100g: Nutrients;
  /** Lower-case words of the name, for searching. */
  words: string[];
}

let cache: Promise<CofidFood[]> | undefined;

/** Loads the database once (it's a separate file, fetched on first use and cached offline). */
export function loadCofid(): Promise<CofidFood[]> {
  cache ??= import('./cofid-data.json').then(({ default: data }) => {
    const fields = data.fields as NutrientId[];
    return (data.foods as (string | number | null)[][]).map((row) => {
      const [code, name, ...values] = row as [string, string, ...(number | null)[]];
      const per100g: Nutrients = {};
      values.forEach((v, i) => {
        if (v !== null && v !== undefined) per100g[fields[i]!] = fromDisplay(fields[i]!, v);
      });
      if (per100g.sodium !== undefined) per100g.salt = per100g.sodium * 2.5;
      return { code, name, per100g, words: name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) };
    });
  });
  return cache;
}

/** Everyday foods that should come first when they match (otherwise "egg" finds "Egg fu yung" first). */
const STAPLES = new Set([
  'Eggs, chicken, whole, raw', 'Eggs, chicken, whole, boiled', 'Eggs, chicken, whole, poached',
  'Eggs, chicken, whole, fried in sunflower oil', 'Chicken, light meat, raw', 'Chicken, meat, average, raw',
  'Chicken, breast, grilled without skin, meat only', 'Rice, white, basmati, boiled in unsalted water',
  'Rice, white, basmati, raw', 'Rice, brown, wholegrain, boiled in unsalted water', 'Porridge oats, unfortified',
  'Milk, semi-skimmed, pasteurised, average', 'Milk, skimmed, pasteurised, average', 'Milk, whole, pasteurised, average',
  'Potatoes, old, baked, flesh and skin', 'Potatoes, old, boiled in unsalted water, flesh only',
  'Potatoes, new and salad, boiled in unsalted water, flesh and skin', 'Bread, white, average',
  'Bread, wholemeal, average', 'Bread, brown, average', 'Pasta, white, dried, raw',
  'Pasta, white, dried, boiled in unsalted water', 'Yogurt, Greek style, plain', 'Cheese, Cheddar, English',
  'Beef, mince, raw', 'Beef, mince, raw, extra lean', 'Salmon, farmed, flesh only, raw', 'Tuna, canned in brine, drained',
  'Broccoli, green, raw', 'Broccoli, green, boiled in unsalted water', 'Butter, salted', 'Avocado, Hass, flesh only',
  'Peanuts, kernel only, plain, unsalted', 'Almonds, whole kernels', 'Peanut butter, smooth',
  'Lentils, red, split, dried, boiled in unsalted water', 'Sweet potato, baked', 'Turkey, light meat, raw',
  'Bananas, flesh only', 'Oranges, flesh only', 'Sugar, white', 'Honey', 'Orange juice, chilled',
  'Tomatoes, standard, raw', 'Onions, raw', 'Carrots, old, raw', 'Peas, frozen, boiled in unsalted water',
  'Strawberries, raw', 'Blueberries', 'Spinach, mature, raw', 'Breakfast cereal, wheat biscuits, Weetabix type, fortified',
]);

/** British/American spellings and common names that differ from the dataset's. */
const SYNONYMS: Record<string, string> = { yoghurt: 'yogurt', yoghurts: 'yogurt', yogurts: 'yogurt', weetabix: 'wheat biscuits' };

/** Words that describe preparation: a food that is plain/raw/cooked simply ranks first. */
const SIMPLE = ['raw', 'boiled', 'grilled', 'flesh only', 'average', 'meat only', 'whole'];

/**
 * Searches the database. Every word you type must match the start of a word in the
 * name ("chick brea" finds "Chicken, breast..."). Shorter, simpler names rank first,
 * as do names that start with your first word.
 */
export function searchCofid(foods: CofidFood[], query: string, limit = 25): CofidFood[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .flatMap((t) => (SYNONYMS[t] ?? t).split(' '))
    .filter(Boolean);
  if (terms.length === 0) return [];
  const scored: { f: CofidFood; score: number }[] = [];
  for (const f of foods) {
    if (!terms.every((t) => f.words.some((w) => w.startsWith(t) || (t.length > 3 && t.endsWith('s') && w.startsWith(t.slice(0, -1)))))) continue;
    let score = f.name.length;
    if (f.words[0]?.startsWith(terms[0]!) || f.words[0]?.startsWith(terms[0]!.replace(/s$/, ''))) score -= 40;
    const lower = f.name.toLowerCase();
    if (SIMPLE.some((s) => lower.includes(s))) score -= 10;
    if (/weighed with|takeaway|retail|homemade/.test(lower)) score += 15;
    if (STAPLES.has(f.name)) score -= 60;
    scored.push({ f, score });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((s) => s.f);
}

/** The shape saved to your foods when you pick one. */
export function cofidToFood(f: CofidFood): Omit<Food, 'id' | 'createdAt' | 'updatedAt'> {
  return { source: 'cofid', cofidCode: f.code, name: f.name, per100g: { ...f.per100g }, servings: [], favourite: false };
}
