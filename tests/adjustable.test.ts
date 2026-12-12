/** Tests for scaling entries and turning AI estimates into adjustable foods. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { TrackerDB } from '../src/data/db';
import { AI_BRAND, gramsFromName, Repo, withGrams } from '../src/data/repo';
import { foodPrompt, parseAiReply } from '../src/data/aiImport';

let n = 0;
const fresh = () => {
  const db = new TrackerDB(`adjustable-${n++}`);
  return { db, repo: new Repo(db) };
};

describe('gramsFromName', () => {
  it('reads a weight at the end of a name', () => {
    expect(gramsFromName('Chicken curry (350 g)')).toEqual({ base: 'Chicken curry', grams: 350 });
    expect(gramsFromName('Rice (12.5g)')).toEqual({ base: 'Rice', grams: 12.5 });
    expect(gramsFromName('Quick add')).toBeUndefined();
    expect(gramsFromName('Thing (0 g)')).toBeUndefined();
    expect(withGrams('Rice', 149.6)).toBe('Rice (150 g)');
  });
});

describe('scaleEntry', () => {
  it('scales every nutrient and the weight in the name', async () => {
    const { db, repo } = fresh();
    const id = await repo.quickAdd('2026-12-18', 'lunch', { kcal: 500, protein: 40, vitaminC: 0.02, iron: 0.004 }, 'Chicken curry (400 g)');
    await repo.scaleEntry(id, 0.95);
    const e = (await db.entries.get(id))!;
    expect(e.name).toBe('Chicken curry (380 g)');
    expect(e.nutrients.kcal).toBeCloseTo(475);
    expect(e.nutrients.vitaminC).toBeCloseTo(0.019);
    expect(e.nutrients.iron).toBeCloseTo(0.0038);
  });
  it('scales food entries by grams', async () => {
    const { db, repo } = fresh();
    const foodId = await repo.saveFood({ source: 'custom', favourite: false, name: 'Oats', per100g: { kcal: 380, iron: 0.004 }, servings: [] });
    const id = await repo.logFood((await db.foods.get(foodId))!, '2026-12-18', 'breakfast', { grams: 80 });
    await repo.scaleEntry(id, 0.5);
    const e = (await db.entries.get(id))!;
    expect(e.amount).toBe(40);
    expect(e.grams).toBe(40);
    expect(e.nutrients.kcal).toBeCloseTo(152);
  });
});

describe('AI estimates as foods', () => {
  it('saves per 100 g and logging the same grams gives the same numbers', async () => {
    const { db, repo } = fresh();
    const foodId = await repo.saveEstimatedFood('Chicken curry', 400, { kcal: 600, protein: 48, vitaminA: 0.0002 });
    const food = (await db.foods.get(foodId))!;
    expect(food.brand).toBe(AI_BRAND);
    expect(food.per100g.kcal).toBeCloseTo(150);
    expect(food.per100g.vitaminA).toBeCloseTo(0.00005);
    const id = await repo.logFood(food, '2026-12-18', 'dinner', { grams: 400 });
    expect((await db.entries.get(id))!.nutrients.kcal).toBeCloseTo(600);
    // Changing the grams scales everything, vitamins included.
    await repo.updateEntryAmount(id, 300);
    const e = (await db.entries.get(id))!;
    expect(e.nutrients.kcal).toBeCloseTo(450);
    expect(e.nutrients.vitaminA).toBeCloseTo(0.00015);
  });
  it('updates an earlier estimate with the same name instead of duplicating it', async () => {
    const { db, repo } = fresh();
    const a = await repo.saveEstimatedFood('Chicken curry', 400, { kcal: 600 });
    const b = await repo.saveEstimatedFood('chicken curry', 200, { kcal: 320 });
    expect(b).toBe(a);
    expect((await db.foods.get(a))!.per100g.kcal).toBeCloseTo(160);
    expect(await db.foods.count()).toBe(1);
  });
  it('turns an old quick entry into a food entry', async () => {
    const { db, repo } = fresh();
    const id = await repo.quickAdd('2026-12-18', 'lunch', { kcal: 330, protein: 50, zinc: 0.003 }, 'Grilled chicken (220 g)');
    const foodId = await repo.makeEntryAdjustable(id);
    const e = (await db.entries.get(id))!;
    expect(e).toMatchObject({ kind: 'food', refId: foodId, name: 'Grilled chicken', amount: 220, unit: 'g', grams: 220 });
    expect(e.nutrients.kcal).toBeCloseTo(330);
    expect((await db.foods.get(foodId!))!.per100g.kcal).toBeCloseTo(150);
    // Without a weight in the name, one must be given.
    const q = await repo.quickAdd('2026-12-18', 'lunch', { kcal: 200 }, 'Mystery');
    expect(await repo.makeEntryAdjustable(q)).toBeUndefined();
    expect(await repo.makeEntryAdjustable(q, 250)).toBeDefined();
    expect((await db.entries.get(q))!.grams).toBe(250);
  });
});

describe('foodPrompt', () => {
  it('includes the name and label values, and its example parses', () => {
    const p = foodPrompt('High protein milk', 'Arla', { kcal: 52, protein: 6, calcium: 0.16 });
    expect(p).toContain('"High protein milk" (Arla)');
    expect(p).toContain('kcal: 52 kcal');
    expect(p).toContain('protein: 6 g');
    expect(p).toContain('calcium: 160 mg');
    expect(parseAiReply(p).items[0]!.grams).toBe(100);
  });
});

import { matchesWords } from '../src/ui/FoodPicker';
describe('matchesWords', () => {
  it('matches word starts in any order', () => {
    expect(matchesWords('Milk, semi-skimmed, pasteurised, average', 'milk semi')).toBe(true);
    expect(matchesWords('Milk, semi-skimmed, pasteurised, average', 'semi milk')).toBe(true);
    expect(matchesWords('Milk, semi-skimmed', 'skimmed')).toBe(true);
    expect(matchesWords('High protein milk Arla', 'arla milk')).toBe(true);
    expect(matchesWords('Bananas, flesh only', 'milk')).toBe(false);
    expect(matchesWords('Anything', '')).toBe(true);
  });
});

import { kcalPer } from '../src/ui/format';
describe('kcalPer', () => {
  it('shows per serving when a food has one, else per 100 g', () => {
    expect(kcalPer({ per100g: { kcal: 366.67 }, servings: [{ label: '1 bar', grams: 60 }] })).toBe('220 / 1 bar');
    expect(kcalPer({ per100g: { kcal: 380 }, servings: [] })).toBe('380 /100 g');
  });
});

describe('setEntryGrams', () => {
  it('turns a serving entry into grams and rescales', async () => {
    const { db, repo } = fresh();
    const foodId = await repo.saveFood({ source: 'custom', favourite: false, name: 'Whey', per100g: { kcal: 400, calcium: 0.5 }, servings: [{ label: '1 scoop', grams: 30 }] });
    const food = (await db.foods.get(foodId))!;
    const id = await repo.logFood(food, '2026-12-18', 'snacks', { serving: food.servings[0]!, count: 1 });
    await repo.setEntryGrams(id, 35);
    const e = (await db.entries.get(id))!;
    expect(e).toMatchObject({ unit: 'g', amount: 35, grams: 35 });
    expect(e.servingLabel).toBeUndefined();
    expect(e.nutrients.kcal).toBeCloseTo(140);
    expect(e.nutrients.calcium).toBeCloseTo(0.175);
  });
});

import { nutrientsFromText, nutrientText, rescaleText } from '../src/ui/NutrientFields';
describe('rescaleText (per 100 g <-> per serving)', () => {
  it('converts every filled box and round-trips', () => {
    const per100 = { kcal: '400', protein: '80', calcium: '500', vitaminD: '' };
    const scoop = rescaleText(per100, 0.3);
    expect(scoop).toEqual({ kcal: '120', protein: '24', calcium: '150' });
    expect(rescaleText(scoop, 100 / 30)).toEqual({ kcal: '400', protein: '80', calcium: '500' });
    // Stored the same either way (save divides by the basis).
    const a = nutrientsFromText(per100);
    const b = nutrientsFromText(scoop, 100 / 30);
    for (const k of ['kcal', 'protein', 'calcium'] as const) expect(b[k]).toBeCloseTo(a[k]!);
  });
  it('round-trips awkward numbers closely', () => {
    const bar = { kcal: '220', protein: '20', fat: '7.5' };
    const per100 = rescaleText(bar, 100 / 60);
    expect(per100.kcal).toBe('366.7');
    const back = rescaleText(per100, 60 / 100);
    expect(Number(back.kcal)).toBeCloseTo(220, 1);
    expect(Number(back.fat)).toBeCloseTo(7.5, 2);
  });
  it('stores vitamins and minerals typed per serving in the right units per 100 g', () => {
    // A 30 g scoop label: 12 mg vitamin C, 1.5 µg vitamin B12, 4.2 mg iron.
    const scoop = { kcal: '120', vitaminC: '12', vitaminB12: '1.5', iron: '4.2' };
    const stored = nutrientsFromText(scoop, 100 / 30);
    // Storage is grams per 100 g.
    expect(stored.vitaminC!).toBeCloseTo(0.04, 10); // 40 mg
    expect(stored.vitaminB12!).toBeCloseTo(0.000005, 12); // 5 µg
    expect(stored.iron!).toBeCloseTo(0.014, 10); // 14 mg
    // Shown per 100 g it reads 40 mg / 5 µg / 14 mg, and per scoop it reads the label again.
    expect(rescaleText(scoop, 100 / 30)).toEqual({ kcal: '400', vitaminC: '40', vitaminB12: '5', iron: '14' });
    expect(nutrientText(stored, 0.3)).toEqual({ kcal: '120', vitaminC: '12', vitaminB12: '1.5', iron: '4.2' });
  });
});

describe('editing a food updates what was logged with it', () => {
  it('rescales food entries, recipe entries (by the food\'s part only) and saved-meal copies', async () => {
    const { db, repo } = fresh();
    const before = { kcal: 25, vitaminC: 0.04, vitaminK: 0.0001 }; // rocket per 100 g (wrong vitamin C)
    const rocketId = await repo.saveFood({ source: 'custom', favourite: false, name: 'Wild rocket', per100g: before, servings: [{ label: '1 handful', grams: 20 }] });
    const oilId = await repo.saveFood({ source: 'custom', favourite: false, name: 'Olive oil', per100g: { kcal: 900, vitaminE: 0.005 }, servings: [] });
    const rocket = (await db.foods.get(rocketId))!;
    const byGrams = await repo.logFood(rocket, '2026-12-01', 'lunch', { grams: 50 });
    const byServing = await repo.logFood(rocket, '2026-12-02', 'lunch', { serving: rocket.servings[0]!, count: 2 });
    const quick = await repo.quickAdd('2026-12-02', 'lunch', { kcal: 300 }, 'Sandwich');
    const recipeId = await repo.saveRecipe({ name: 'Salad', servings: 2, favourite: false,
      ingredients: [{ foodId: rocketId, grams: 100 }, { foodId: oilId, grams: 20 }] });
    const recipeEntry = await repo.logRecipe((await db.recipes.get(recipeId))!, '2026-12-03', 'dinner', { portions: 1 });
    const mealId = await repo.saveMeal({ name: 'Lunch', items: repo.entriesToItems([(await db.entries.get(byGrams))!]) });

    expect(await repo.loggedUses(rocketId)).toEqual({ count: 3, first: '2026-12-01' });

    // Correct the food: vitamin C was 0.04 g (40 mg), really 15 mg; add folate; handful is 25 g.
    await repo.saveFood({ ...rocket, per100g: { kcal: 25, vitaminC: 0.015, vitaminK: 0.0001, folate: 0.0001 },
      servings: [{ label: '1 handful', grams: 25 }] });
    expect(await repo.updateLoggedFromFood(rocketId, before)).toBe(3);

    const g = (await db.entries.get(byGrams))!;
    expect(g.grams).toBe(50);
    expect(g.nutrients.vitaminC).toBeCloseTo(0.0075, 10);
    expect(g.nutrients.folate).toBeCloseTo(0.00005, 10);
    const s = (await db.entries.get(byServing))!;
    expect(s).toMatchObject({ unit: 'serving', amount: 2, grams: 50 }); // 2 handfuls, now 25 g each
    expect(s.nutrients.kcal).toBeCloseTo(12.5, 6);
    // Recipe: 1 of 2 portions = 50 g rocket + 10 g oil. Only rocket's part changes.
    const r = (await db.entries.get(recipeEntry))!;
    expect(r.nutrients.kcal).toBeCloseTo(12.5 + 90, 6);
    expect(r.nutrients.vitaminC).toBeCloseTo(0.0075, 10);
    expect(r.nutrients.vitaminE).toBeCloseTo(0.0005, 10);
    expect(r.nutrients.folate).toBeCloseTo(0.00005, 10);
    // Untouched: the quick add. Saved meal copy updated.
    expect((await db.entries.get(quick))!.nutrients).toEqual({ kcal: 300 });
    const m = (await db.savedMeals.get(mealId))!;
    expect(m.items[0]!.nutrients.vitaminC).toBeCloseTo(0.0075, 10);
  });

  it('removing a value from the food removes it from entries that only had it from that food', async () => {
    const { db, repo } = fresh();
    const before = { kcal: 100, iodine: 0.0001 };
    const id = await repo.saveFood({ source: 'custom', favourite: false, name: 'Thing', per100g: before, servings: [] });
    const e = await repo.logFood((await db.foods.get(id))!, '2026-12-01', 'lunch', { grams: 100 });
    await repo.saveFood({ ...(await db.foods.get(id))!, per100g: { kcal: 100 } });
    await repo.updateLoggedFromFood(id, before);
    expect((await db.entries.get(e))!.nutrients).toEqual({ kcal: 100 });
  });
});
