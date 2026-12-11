import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { cofidToFood, loadCofid, searchCofid } from '../src/data/cofid';
import { TrackerDB } from '../src/data/db';
import { Repo } from '../src/data/repo';

describe('UK food database (CoFID)', async () => {
  const foods = await loadCofid();

  it('loads ~2,900 foods with energy values', () => {
    expect(foods.length).toBeGreaterThan(2800);
    expect(foods.every((f) => typeof f.per100g.kcal === 'number')).toBe(true);
  });

  it('matches the published values, in storage units (grams)', () => {
    const egg = foods.find((f) => f.name === 'Eggs, chicken, whole, raw')!;
    expect(egg.per100g.kcal).toBe(131);
    expect(egg.per100g.protein).toBe(12.6);
    expect(egg.per100g.vitaminD).toBeCloseTo(3.2e-6, 12); // 3.2 µg
    expect(egg.per100g.vitaminB12).toBeCloseTo(2.7e-6, 12);
    expect(egg.per100g.iron).toBeCloseTo(0.00172, 8); // 1.72 mg
    expect(egg.per100g.salt).toBeCloseTo(0.154 * 2.5, 8); // from sodium 154 mg
    const orange = foods.find((f) => f.name === 'Oranges, flesh only')!;
    expect(orange.per100g.vitaminC).toBeCloseTo(0.052, 8); // 52 mg
  });

  it('puts everyday foods first', () => {
    expect(searchCofid(foods, 'egg')[0]!.name).toBe('Eggs, chicken, whole, raw');
    expect(searchCofid(foods, 'chicken breast')[0]!.name).toBe('Chicken, breast, grilled without skin, meat only');
    expect(searchCofid(foods, 'milk')!.slice(0, 3).map((f) => f.name)).toContain('Milk, semi-skimmed, pasteurised, average');
    expect(searchCofid(foods, 'greek yoghurt')[0]!.name).toBe('Yogurt, Greek style, plain'); // British spelling
    expect(searchCofid(foods, 'chick brea').length).toBeGreaterThan(0); // word starts
    expect(searchCofid(foods, 'zzzz')).toEqual([]);
  });

  it('saves a picked food once and reuses it', async () => {
    const db = new TrackerDB('cofid-' + Math.random());
    const repo = new Repo(db);
    const egg = foods.find((f) => f.name === 'Eggs, chicken, whole, raw')!;
    const a = await repo.saveCofidFood(cofidToFood(egg));
    const b = await repo.saveCofidFood(cofidToFood(egg));
    expect(a).toBe(b);
    expect((await db.foods.get(a))!.source).toBe('cofid');
  });
});
