/** Open Food Facts parsing (with sample API responses), recipes and saved meals. */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupBarcode, parseOffProduct, searchFoods, OffError } from '../src/data/off';
import { TrackerDB } from '../src/data/db';
import { Repo } from '../src/data/repo';

/** Shaped like a real OFF v2 product response (values as OFF stores them: grams per 100 g). */
const OATS_PRODUCT = {
  code: '5000000000017',
  product_name: 'Porridge Oats',
  brands: 'Quaker, PepsiCo',
  serving_size: '40 g',
  serving_quantity: 40,
  product_quantity: '1000',
  quantity: '1kg',
  nutriments: {
    'energy-kcal_100g': 374,
    'energy-kj_100g': 1569,
    proteins_100g: 11,
    carbohydrates_100g: 60,
    sugars_100g: 1.1,
    fat_100g: 8,
    'saturated-fat_100g': 1.5,
    fiber_100g: 9,
    salt_100g: 0.01,
    sodium_100g: 0.004,
    iron_100g: 0.0039, // 3.9 mg
    'vitamin-b1_100g': 0.00045, // 0.45 mg
  },
};

describe('Open Food Facts parsing', () => {
  it('maps nutrients (grams per 100 g), servings and brand', () => {
    const f = parseOffProduct(OATS_PRODUCT)!;
    expect(f.name).toBe('Porridge Oats');
    expect(f.brand).toBe('Quaker');
    expect(f.barcode).toBe('5000000000017');
    expect(f.source).toBe('off');
    expect(f.per100g).toMatchObject({ kcal: 374, protein: 11, carbs: 60, fat: 8, fibre: 9, salt: 0.01, iron: 0.0039, thiamin: 0.00045 });
    expect(f.servings).toEqual([
      { label: '1 serving (40 g)', grams: 40 },
      { label: 'whole pack (1kg)', grams: 1000 },
    ]);
  });

  it('converts kJ when kcal is missing, and works out salt from sodium', () => {
    const f = parseOffProduct({ product_name: 'Thing', nutriments: { 'energy-kj_100g': 418.4, sodium_100g: 0.4 } })!;
    expect(f.per100g.kcal).toBeCloseTo(100);
    expect(f.per100g.salt).toBeCloseTo(1);
  });

  it('accepts numbers sent as strings', () => {
    const f = parseOffProduct({ product_name: 'X', serving_quantity: '30', nutriments: { 'energy-kcal_100g': '250' } })!;
    expect(f.per100g.kcal).toBe(250);
    expect(f.servings[0]!.grams).toBe(30);
  });

  it('rejects products with no name or no energy', () => {
    expect(parseOffProduct({ nutriments: { 'energy-kcal_100g': 100 } })).toBeUndefined();
    expect(parseOffProduct({ product_name: 'No numbers', nutriments: {} })).toBeUndefined();
  });

  it('ignores nonsense values', () => {
    const f = parseOffProduct({ product_name: 'X', nutriments: { 'energy-kcal_100g': 100, proteins_100g: -5, fat_100g: 'abc' } })!;
    expect(f.per100g.protein).toBeUndefined();
    expect(f.per100g.fat).toBeUndefined();
  });
});

describe('Open Food Facts requests', () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (body: unknown, status = 200) =>
    vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });

  it('barcode lookup builds the right URL and parses the product', async () => {
    const fetchMock = respond({ status: 1, product: OATS_PRODUCT });
    vi.stubGlobal('fetch', fetchMock);
    const f = await lookupBarcode('5000000000017');
    expect(f!.name).toBe('Porridge Oats');
    expect(fetchMock.mock.calls[0]![0]).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/5000000000017\.json\?fields=/);
  });

  it('unknown barcode: undefined; 12-digit UPC retried with a leading zero', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 0 }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await lookupBarcode('012345678905')).toBeUndefined();
    expect(fetchMock.mock.calls[1]![0]).toContain('/product/0012345678905.json');
  });

  it('search uses the UK site by default and worldwide on request', async () => {
    const fetchMock = respond({ products: [OATS_PRODUCT, { product_name: 'junk' }] });
    vi.stubGlobal('fetch', fetchMock);
    const results = await searchFoods('porridge oats');
    expect(results).toHaveLength(1); // the product with no energy is dropped
    expect(fetchMock.mock.calls[0]![0]).toMatch(/^https:\/\/uk\.openfoodfacts\.org\/cgi\/search\.pl\?.*search_terms=porridge\+oats/);
    await searchFoods('porridge oats', false);
    expect(fetchMock.mock.calls[1]![0]).toMatch(/^https:\/\/world\.openfoodfacts\.org/);
  });

  it('falls back to the new search service when the old one fails (e.g. 503)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          hits: [{ code: '5000000000017', product_name: { en: 'Porridge Oats', main: 'Porridge Oats' }, brands: ['tesco'],
            nutriments: { 'energy-kcal_100g': 375, proteins_100g: 11, carbohydrates_100g: 60, fat_100g: 8 } }],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const results = await searchFoods('porridge oats');
    expect(results.map((r) => [r.name, r.brand, r.per100g.kcal])).toEqual([['Porridge Oats', 'tesco', 375]]);
    const url = decodeURIComponent(fetchMock.mock.calls[1]![0] as string);
    expect(url).toMatch(/^https:\/\/search\.openfoodfacts\.org\/search\?/);
    expect(url).toContain('countries:"en:united-kingdom"');
  });

  it('says clearly when both searches are down', async () => {
    vi.stubGlobal('fetch', respond({}, 503));
    await expect(searchFoods('chicken')).rejects.toThrow(/search isn't working right now \(error 503\).*barcode/);
  });

  it('friendly errors for rate limits and no connection', async () => {
    vi.stubGlobal('fetch', respond({}, 429));
    await expect(searchFoods('beans')).rejects.toThrow(/Too many searches/);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(lookupBarcode('123456789')).rejects.toBeInstanceOf(OffError);
  });
});

function fresh() {
  const db = new TrackerDB('test-' + Math.random());
  return { db, repo: new Repo(db) };
}

describe('saving online foods', () => {
  it('reuses a food already saved with the same barcode (keeping your edits)', async () => {
    const { db, repo } = fresh();
    const off = parseOffProduct(OATS_PRODUCT)!;
    const id1 = await repo.saveOffFood(off);
    await db.foods.update(id1, { name: 'My oats' });
    const id2 = await repo.saveOffFood(off);
    expect(id2).toBe(id1);
    expect((await repo.findByBarcode('5000000000017'))!.name).toBe('My oats');
    expect(await db.foods.count()).toBe(1);
  });
});

describe('recipes', () => {
  it('logs by portion and by cooked grams', async () => {
    const { db, repo } = fresh();
    const pasta = await repo.saveFood({ source: 'custom', name: 'Pasta', per100g: { kcal: 350, protein: 12 }, servings: [], favourite: false });
    const chicken = await repo.saveFood({ source: 'custom', name: 'Chicken', per100g: { kcal: 110, protein: 23 }, servings: [], favourite: false });
    const id = await repo.saveRecipe({
      name: 'Chicken pasta',
      ingredients: [{ foodId: pasta, grams: 400 }, { foodId: chicken, grams: 600 }], // 1400 + 660 = 2060 kcal
      servings: 4,
      cookedWeightG: 1600,
      favourite: false,
    });
    const recipe = (await db.recipes.get(id))!;
    const e1 = (await db.entries.get(await repo.logRecipe(recipe, '2026-12-12', 'dinner', { portions: 1 })))!;
    expect(e1.nutrients.kcal).toBeCloseTo(515);
    expect(e1.nutrients.protein).toBeCloseTo((48 + 138) / 4);
    const e2 = (await db.entries.get(await repo.logRecipe(recipe, '2026-12-12', 'dinner', { grams: 400 })))!;
    expect(e2.nutrients.kcal).toBeCloseTo(515); // 400/1600 of the dish
    expect(e2.unit).toBe('g');
  });
});

describe('saved meals and copying', () => {
  it('saves a logged meal and logs it again (by serving, with current food data)', async () => {
    const { db, repo } = fresh();
    const oatsId = await repo.saveFood({ source: 'custom', name: 'Oats', per100g: { kcal: 375 }, servings: [{ label: '1 bowl', grams: 50 }], favourite: false });
    const oats = (await db.foods.get(oatsId))!;
    await repo.logFood(oats, '2026-12-12', 'breakfast', { serving: oats.servings[0]!, count: 2 });
    await repo.quickAdd('2026-12-12', 'breakfast', { kcal: 120 }, 'Coffee');
    const entries = await db.entries.where('date').equals('2026-12-12').sortBy('createdAt');
    const mealId = await repo.saveMeal({ name: 'Usual breakfast', items: repo.entriesToItems(entries) });

    await repo.logSavedMeal((await db.savedMeals.get(mealId))!, '2026-12-13', 'breakfast');
    const next = await db.entries.where('date').equals('2026-12-13').sortBy('createdAt');
    expect(next.map((e) => [e.name, Math.round(e.nutrients.kcal!), e.unit])).toEqual([
      ['Oats', 375, 'serving'],
      ['Coffee', 120, 'portion'],
    ]);
  });

  it('falls back to the saved copy when a food was deleted', async () => {
    const { db, repo } = fresh();
    const id = await repo.saveFood({ source: 'custom', name: 'Bagel', per100g: { kcal: 250 }, servings: [], favourite: false });
    await repo.logFood((await db.foods.get(id))!, '2026-12-12', 'lunch', { grams: 100 });
    const items = repo.entriesToItems(await db.entries.toArray());
    await repo.deleteFood(id);
    await repo.logSavedMeal({ name: 'x', items, createdAt: 0, updatedAt: 0 }, '2026-12-13', 'lunch');
    const e = (await db.entries.where('date').equals('2026-12-13').first())!;
    expect(e.kind).toBe('quick');
    expect(e.nutrients.kcal).toBe(250);
  });

  it("copies yesterday's meal to today", async () => {
    const { db, repo } = fresh();
    await repo.quickAdd('2026-12-12', 'lunch', { kcal: 600 }, 'Wrap');
    await repo.copyEntries(await db.entries.toArray(), '2026-12-13', 'dinner');
    const copied = (await db.entries.where('date').equals('2026-12-13').toArray())[0]!;
    expect([copied.meal, copied.name, copied.nutrients.kcal]).toEqual(['dinner', 'Wrap', 600]);
    expect(await db.entries.count()).toBe(2);
  });
});

describe('energy sanity check on Open Food Facts data', async () => {
  const { checkEnergy, parseOffProduct } = await import('../src/data/off');
  it('fixes kJ typed into the kcal box', () => {
    // Oats: 11 g protein, 60 g carbs, 8 g fat ≈ 356 kcal; someone entered 1570 (the kJ figure).
    expect(checkEnergy({ kcal: 1570, protein: 11, carbs: 60, fat: 8 })).toBeCloseTo(375.2, 1);
    expect(checkEnergy({ kcal: 1490, protein: 11, carbs: 60, fat: 8 })).toBeCloseTo(356.1, 1);
  });
  it('leaves correct values alone', () => {
    expect(checkEnergy({ kcal: 375, protein: 11, carbs: 60, fat: 8 })).toBe(375);
    expect(checkEnergy({ kcal: 0.5, protein: 0, carbs: 0, fat: 0 })).toBe(0.5); // diet cola
    expect(checkEnergy({ kcal: 884, protein: 0, carbs: 0, fat: 100 })).toBe(884); // oil
  });
  it('works out kcal from the macros if missing', () => {
    expect(checkEnergy({ protein: 10, carbs: 50, fat: 5, fibre: 5 })).toBe(295);
    expect(checkEnergy({ protein: 10 })).toBeUndefined();
  });
  it('converts alcohol from % vol to grams', () => {
    const f = parseOffProduct({ product_name: 'Lager', nutriments: { 'energy-kcal_100g': 41, alcohol_100g: 4 } });
    expect(f!.per100g.alcohol).toBeCloseTo(3.156, 3);
  });
});
