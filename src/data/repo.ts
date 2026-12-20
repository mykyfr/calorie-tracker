/**
 * Everything that CHANGES stored data goes through these functions, so the rules
 * (snapshots of nutrients, one weigh-in per day, goal history...) live in one place.
 * Screens read data with live queries (see hooks.ts) and write through here.
 */

import { db as defaultDb, type TrackerDB } from './db';
import type { DayRecord, Food, GoalPeriod, LogEntry, Profile, Recipe, SavedMeal, SavedMealItem, ServingSize, WeighIn } from './types';
import type { OffFood } from './off';
import type { ISODate } from '../core/dates';
import type { DayTag } from '../core/tdee';
import { scaleNutrients, sumNutrients, type Nutrients, type NutrientId } from '../core/nutrients';
import type { GoalType } from '../core/goals';

/** Core diary, food, weight and goal actions (stage 2). Extended by `Repo` below. */
export class CoreRepo {
  constructor(protected db: TrackerDB = defaultDb) {}

  // ── Foods ────────────────────────────────────────────────────────────────

  /** Creates or updates a food. Returns its id. */
  async saveFood(food: Omit<Food, 'createdAt' | 'updatedAt'> & Partial<Pick<Food, 'createdAt'>>): Promise<number> {
    const now = Date.now();
    const record: Food = { ...food, createdAt: food.createdAt ?? now, updatedAt: now };
    return this.db.foods.put(record);
  }

  async deleteFood(id: number): Promise<void> {
    // Diary entries keep their own nutrient copy, so past days are unaffected.
    await this.db.foods.delete(id);
  }

  async toggleFavourite(id: number): Promise<void> {
    const food = await this.db.foods.get(id);
    if (food) await this.db.foods.update(id, { favourite: !food.favourite });
  }

  // ── Diary ────────────────────────────────────────────────────────────────

  /**
   * Logs a food. Give either grams, or a serving (label + grams each) and a count.
   */
  async logFood(
    food: Food,
    date: ISODate,
    meal: string,
    amount: { grams: number } | { serving: ServingSize; count: number },
  ): Promise<number> {
    const grams = 'grams' in amount ? amount.grams : amount.serving.grams * amount.count;
    const entry: LogEntry = {
      date,
      meal,
      kind: 'food',
      refId: food.id,
      name: entryName(food),
      amount: 'grams' in amount ? amount.grams : amount.count,
      unit: 'grams' in amount ? 'g' : 'serving',
      servingLabel: 'serving' in amount ? amount.serving.label : undefined,
      grams,
      nutrients: scaleNutrients(food.per100g, grams),
      createdAt: Date.now(),
    };
    if (food.id !== undefined) await this.db.foods.update(food.id, { lastUsedAt: Date.now() });
    return this.db.entries.add(entry);
  }

  /** Quick-add plain calories (and optional macros). */
  async quickAdd(date: ISODate, meal: string, nutrients: Nutrients, name = 'Quick add'): Promise<number> {
    return this.db.entries.add({
      date,
      meal,
      kind: 'quick',
      name: name.trim() || 'Quick add',
      amount: 1,
      unit: 'portion',
      nutrients: cleanNutrients(nutrients),
      createdAt: Date.now(),
    });
  }

  /**
   * Scales an entry by a factor (e.g. 0.9 = "I had 10% less"): every nutrient, the amount,
   * the grams, and a "(150 g)" weight in a quick entry's name.
   */
  async scaleEntry(id: number, factor: number): Promise<void> {
    const e = await this.db.entries.get(id);
    if (!e || !(factor > 0) || !Number.isFinite(factor)) return;
    const named = gramsFromName(e.name);
    await this.db.entries.update(id, {
      amount: e.kind === 'quick' ? e.amount : e.amount * factor,
      grams: e.grams !== undefined ? e.grams * factor : undefined,
      name: e.kind === 'quick' && named ? withGrams(named.base, named.grams * factor) : e.name,
      nutrients: scaleBy(e.nutrients, factor),
    });
  }

  /**
   * Turns a quick entry into a food entry: saves the food per 100 g, so from then on changing
   * the grams rescales every nutrient. The weight is `grams`, or the one at the end of the
   * name, e.g. "Chicken curry (350 g)" (as AI estimates used to be logged). Returns the
   * food id, or undefined if no weight is known.
   */
  async makeEntryAdjustable(id: number, grams?: number): Promise<number | undefined> {
    const e = await this.db.entries.get(id);
    if (!e || e.kind !== 'quick') return undefined;
    const named = gramsFromName(e.name);
    const g = grams ?? named?.grams;
    if (!g || !(g > 0)) return undefined;
    const base = named?.base ?? e.name;
    const foodId = await this.saveEstimatedFood(base, g, e.nutrients);
    await this.db.entries.update(id, { kind: 'food', refId: foodId, name: base, amount: g, unit: 'g', grams: g });
    return foodId;
  }

  /**
   * Saves an estimate for `grams` of a food (e.g. from an AI) as a food per 100 g, brand
   * "AI estimate". A food with the same name from an earlier estimate is updated (its
   * newest numbers win); past diary entries keep their own copies.
   */
  async saveEstimatedFood(name: string, grams: number, nutrients: Nutrients): Promise<number> {
    const per100g = cleanNutrients(scaleBy(nutrients, 100 / grams));
    const existing = await this.db.foods
      .filter((f) => f.brand === AI_BRAND && f.name.toLowerCase() === name.trim().toLowerCase())
      .first();
    return this.saveFood({
      ...(existing ?? { source: 'custom' as const, favourite: false, servings: [] }),
      name: name.trim(),
      brand: AI_BRAND,
      per100g,
    });
  }

  /**
   * Changes the amount of a food entry and rescales its nutrients proportionally.
   * Proportional rescaling works even if the original food has since been deleted.
   */
  async updateEntryAmount(id: number, amount: number): Promise<void> {
    const e = await this.db.entries.get(id);
    if (!e || !(amount > 0)) return;
    const factor = amount / e.amount;
    const scaled: Nutrients = {};
    for (const [k, v] of Object.entries(e.nutrients) as [NutrientId, number][]) scaled[k] = v * factor;
    await this.db.entries.update(id, {
      amount,
      grams: e.grams !== undefined ? e.grams * factor : undefined,
      nutrients: scaled,
    });
  }

  /**
   * Sets a food entry's amount in grams, whatever it was logged in (e.g. "1 × scoop" -> 35 g).
   * Every nutrient rescales.
   */
  async setEntryGrams(id: number, grams: number): Promise<void> {
    const e = await this.db.entries.get(id);
    if (!e || !(grams > 0) || !e.grams) return;
    await this.db.entries.update(id, {
      amount: grams,
      unit: 'g',
      grams,
      servingLabel: undefined,
      nutrients: scaleBy(e.nutrients, grams / e.grams),
    });
  }

  async updateEntry(id: number, patch: Partial<Pick<LogEntry, 'meal' | 'name' | 'nutrients' | 'date'>>): Promise<void> {
    if (patch.nutrients) patch = { ...patch, nutrients: cleanNutrients(patch.nutrients) };
    await this.db.entries.update(id, patch);
  }

  async deleteEntry(id: number): Promise<void> {
    await this.db.entries.delete(id);
  }

  // ── Days ─────────────────────────────────────────────────────────────────

  async getDay(date: ISODate): Promise<DayRecord> {
    return (await this.db.days.get(date)) ?? { date, complete: false, tags: [] };
  }

  async setComplete(date: ISODate, complete: boolean): Promise<void> {
    const day = await this.getDay(date);
    await this.db.days.put({ ...day, complete });
  }

  async toggleTag(date: ISODate, tag: DayTag): Promise<void> {
    const day = await this.getDay(date);
    const tags = day.tags.includes(tag) ? day.tags.filter((t) => t !== tag) : [...day.tags, tag];
    await this.db.days.put({ ...day, tags });
  }

  async setDayNote(date: ISODate, note: string): Promise<void> {
    const day = await this.getDay(date);
    await this.db.days.put({ ...day, note: note.trim() || undefined });
  }

  // ── Weight ───────────────────────────────────────────────────────────────

  /** Saves the weigh-in for a date (replacing any existing one for that date). */
  async saveWeighIn(w: WeighIn): Promise<void> {
    if (!(w.kg > 20 && w.kg < 400)) throw new Error('That weight looks wrong. Check the number.');
    await this.db.weighIns.put({ ...w, kg: Math.round(w.kg * 100) / 100 });
  }

  async deleteWeighIn(date: ISODate): Promise<void> {
    await this.db.weighIns.delete(date);
  }

  // ── Profile & goals ──────────────────────────────────────────────────────

  async saveProfile(profile: Profile): Promise<void> {
    await this.db.saveSettings({ profile });
  }

  /**
   * Sets the goal from `startDate` onwards. A change on the same date replaces that
   * day's goal. A different goal type (e.g. maintain -> gain) or rate starts a new phase,
   * which the maintenance algorithm treats as a change of plan.
   */
  async setGoal(startDate: ISODate, type: GoalType, weeklyRateKg: number): Promise<void> {
    const current = await this.goalOn(startDate);
    if (current && current.type === type && current.weeklyRateKg === weeklyRateKg) return; // no change
    await this.db.goals.put({ startDate, type, weeklyRateKg: type === 'maintain' ? 0 : weeklyRateKg });
  }

  /** The goal in force on a date. */
  async goalOn(date: ISODate): Promise<GoalPeriod | undefined> {
    return this.db.goals.where('startDate').belowOrEqual(date).last();
  }
}

/** Drops empty / invalid nutrient values. */
function cleanNutrients(n: Nutrients): Nutrients {
  const out: Nutrients = {};
  for (const [k, v] of Object.entries(n) as [NutrientId, number][]) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  return out;
}


// ── Stage 3: online foods, recipes, saved meals ─────────────────────────────


/** Total nutrients of a recipe, plus any ingredients whose food no longer exists. */
export async function recipeTotals(
  db: TrackerDB,
  recipe: Pick<Recipe, 'ingredients'>,
): Promise<{ total: Nutrients; totalGrams: number; missing: number }> {
  const foods = await db.foods.bulkGet(recipe.ingredients.map((i) => i.foodId));
  const parts: Nutrients[] = [];
  let missing = 0;
  let totalGrams = 0;
  recipe.ingredients.forEach((ing, i) => {
    const f = foods[i];
    totalGrams += ing.grams;
    if (f) parts.push(scaleNutrients(f.per100g, ing.grams));
    else missing++;
  });
  return { total: sumNutrients(parts), totalGrams, missing };
}

function scaleBy(n: Nutrients, factor: number): Nutrients {
  const out: Nutrients = {};
  for (const [k, v] of Object.entries(n) as [NutrientId, number][]) out[k] = v * factor;
  return out;
}

/** All data actions: the core ones plus online foods, recipes and saved meals. */
export class Repo extends CoreRepo {
  /**
   * Saves a food from Open Food Facts locally and returns its id. If a food with the
   * same barcode is already saved, that one is reused (keeping any corrections you made).
   */
  async saveOffFood(food: OffFood): Promise<number> {
    if (food.barcode) {
      const existing = await this.findByBarcode(food.barcode);
      if (existing?.id !== undefined) return existing.id;
    }
    return this.saveFood(food);
  }

  /** Saves a food picked from the UK food database (or reuses the copy saved before). */
  async saveCofidFood(food: Omit<Food, 'id' | 'createdAt' | 'updatedAt'>): Promise<number> {
    const existing = await this.db.foods.filter((f) => f.cofidCode === food.cofidCode).first();
    if (existing?.id !== undefined) return existing.id;
    return this.saveFood(food);
  }

  async findByBarcode(barcode: string): Promise<Food | undefined> {
    const clean = barcode.replace(/\D/g, '');
    return clean ? this.db.foods.where('barcode').equals(clean).first() : undefined;
  }

  // Recipes

  async saveRecipe(recipe: Omit<Recipe, 'createdAt' | 'updatedAt'> & Partial<Pick<Recipe, 'createdAt'>>): Promise<number> {
    const now = Date.now();
    return this.db.recipes.put({ ...recipe, createdAt: recipe.createdAt ?? now, updatedAt: now });
  }

  async deleteRecipe(id: number): Promise<void> {
    await this.db.recipes.delete(id);
  }

  /** Logs a recipe by portions, or by grams of the finished dish (needs cookedWeightG). */
  async logRecipe(recipe: Recipe, date: ISODate, meal: string, amount: { portions: number } | { grams: number }): Promise<number> {
    const { total } = await recipeTotals(this.db, recipe);
    let factor: number;
    let entryAmount: number;
    let unit: LogEntry['unit'];
    if ('portions' in amount) {
      factor = amount.portions / recipe.servings;
      entryAmount = amount.portions;
      unit = 'portion';
    } else {
      if (!recipe.cookedWeightG) throw new Error('Set the cooked weight to log this recipe by grams.');
      factor = amount.grams / recipe.cookedWeightG;
      entryAmount = amount.grams;
      unit = 'g';
    }
    if (recipe.id !== undefined) await this.db.recipes.update(recipe.id, { lastUsedAt: Date.now() });
    return this.db.entries.add({
      date,
      meal,
      kind: 'recipe',
      refId: recipe.id,
      name: recipe.name,
      amount: entryAmount,
      unit,
      grams: 'grams' in amount ? amount.grams : undefined,
      nutrients: scaleBy(total, factor),
      createdAt: Date.now(),
    });
  }

  // Keeping logged days in step with a food you edit

  /** How many diary entries use this food (directly, or in a logged recipe), and since when. */
  async loggedUses(foodId: number): Promise<{ count: number; first?: ISODate }> {
    const direct = await this.db.entries.where('refId').equals(foodId).filter((e) => e.kind === 'food').toArray();
    const recipeIds = (await this.db.recipes.filter((r) => r.ingredients.some((i) => i.foodId === foodId)).toArray()).map((r) => r.id!);
    const inRecipes = recipeIds.length
      ? await this.db.entries.where('refId').anyOf(recipeIds).filter((e) => e.kind === 'recipe').toArray()
      : [];
    const all = [...direct, ...inRecipes];
    const first = all.reduce<ISODate | undefined>((m, e) => (m === undefined || e.date < m ? e.date : m), undefined);
    return { count: all.length, first };
  }

  /**
   * After a food is edited: brings every diary entry that used it up to date (and the copies
   * kept in saved meals). Entries logged by serving follow a changed serving weight ("1 scoop"
   * stays 1 scoop). Logged recipes change only by this food's part, using the numbers it had
   * before (`before`), so other changes to the recipe don't rewrite past days.
   * Returns how many diary entries changed.
   */
  async updateLoggedFromFood(foodId: number, before: Nutrients): Promise<number> {
    const food = await this.db.foods.get(foodId);
    if (!food) return 0;
    let changed = 0;
    await this.db.transaction('rw', [this.db.entries, this.db.recipes, this.db.savedMeals], async () => {
      const direct = await this.db.entries.where('refId').equals(foodId).filter((e) => e.kind === 'food').toArray();
      for (const e of direct) {
        if (e.grams === undefined) continue;
        const serving = e.unit === 'serving' && e.servingLabel ? food.servings.find((s) => s.label === e.servingLabel) : undefined;
        const grams = serving ? serving.grams * e.amount : e.grams;
        await this.db.entries.update(e.id!, {
          grams,
          name: entryName(food),
          nutrients: scaleNutrients(food.per100g, grams),
        });
        changed++;
      }
      const recipes = await this.db.recipes.filter((r) => r.ingredients.some((i) => i.foodId === foodId)).toArray();
      for (const r of recipes) {
        const grams = r.ingredients.filter((i) => i.foodId === foodId).reduce((s, i) => s + i.grams, 0);
        const entries = await this.db.entries.where('refId').equals(r.id!).filter((e) => e.kind === 'recipe').toArray();
        for (const e of entries) {
          const share = e.unit === 'portion' ? e.amount / r.servings : r.cookedWeightG && e.grams ? e.grams / r.cookedWeightG : undefined;
          if (!(share !== undefined && share > 0)) continue;
          const factor = (grams / 100) * share;
          const n: Nutrients = { ...e.nutrients };
          const keys = new Set([...Object.keys(before), ...Object.keys(food.per100g)]) as Set<NutrientId>;
          for (const k of keys) {
            const v = (n[k] ?? 0) + ((food.per100g[k] ?? 0) - (before[k] ?? 0)) * factor;
            if (food.per100g[k] === undefined && Math.abs(v) < 1e-9) delete n[k];
            else n[k] = Math.max(0, v);
          }
          await this.db.entries.update(e.id!, { nutrients: n });
          changed++;
        }
      }
      // Saved meals use the food's current numbers when logged; keep their backup copy in step too.
      const meals = await this.db.savedMeals.filter((m) => m.items.some((i) => i.kind === 'food' && i.foodId === foodId)).toArray();
      for (const m of meals) {
        await this.db.savedMeals.update(m.id!, {
          items: m.items.map((i) => (i.kind === 'food' && i.foodId === foodId ? { ...i, nutrients: scaleNutrients(food.per100g, i.grams) } : i)),
        });
      }
    });
    return changed;
  }

  // Saved meals

  /** Turns diary entries into saved-meal items. */
  entriesToItems(entries: LogEntry[]): SavedMealItem[] {
    return entries.map((e): SavedMealItem => {
      if (e.kind === 'food' && e.refId !== undefined && e.grams !== undefined) {
        return {
          kind: 'food',
          foodId: e.refId,
          grams: e.grams,
          servingLabel: e.unit === 'serving' ? e.servingLabel : undefined,
          servingCount: e.unit === 'serving' ? e.amount : undefined,
          name: e.name,
          nutrients: e.nutrients,
        };
      }
      if (e.kind === 'recipe' && e.refId !== undefined && e.unit === 'portion') {
        return { kind: 'recipe', recipeId: e.refId, portions: e.amount, name: e.name, nutrients: e.nutrients };
      }
      return { kind: 'quick', name: e.name, nutrients: e.nutrients };
    });
  }

  async saveMeal(meal: Omit<SavedMeal, 'createdAt' | 'updatedAt'> & Partial<Pick<SavedMeal, 'createdAt'>>): Promise<number> {
    const now = Date.now();
    return this.db.savedMeals.put({ ...meal, createdAt: meal.createdAt ?? now, updatedAt: now });
  }

  async deleteSavedMeal(id: number): Promise<void> {
    await this.db.savedMeals.delete(id);
  }

  /**
   * Logs every item of a saved meal. Foods and recipes use their CURRENT nutrition
   * (so corrections apply); if one was deleted, its saved copy is used instead.
   */
  async logSavedMeal(saved: SavedMeal, date: ISODate, meal: string): Promise<void> {
    await this.db.transaction('rw', [this.db.entries, this.db.foods, this.db.recipes, this.db.savedMeals], async () => {
      for (const item of saved.items) await this.logItem(item, date, meal);
      if (saved.id !== undefined) await this.db.savedMeals.update(saved.id, { lastUsedAt: Date.now() });
    });
  }

  /** Copies diary entries (e.g. yesterday's breakfast) to another date/meal. */
  async copyEntries(entries: LogEntry[], date: ISODate, meal: string): Promise<void> {
    const now = Date.now();
    await this.db.entries.bulkAdd(
      entries.map(({ id: _id, ...e }, i) => ({ ...e, date, meal, createdAt: now + i })),
    );
  }

  private async logItem(item: SavedMealItem, date: ISODate, meal: string): Promise<void> {
    if (item.kind === 'food') {
      const food = await this.db.foods.get(item.foodId);
      if (food) {
        const serving = item.servingLabel ? food.servings.find((s) => s.label === item.servingLabel) : undefined;
        await this.logFood(food, date, meal, serving && item.servingCount ? { serving, count: item.servingCount } : { grams: item.grams });
        return;
      }
    } else if (item.kind === 'recipe') {
      const recipe = await this.db.recipes.get(item.recipeId);
      if (recipe) {
        await this.logRecipe(recipe, date, meal, { portions: item.portions });
        return;
      }
    }
    await this.quickAdd(date, meal, item.nutrients, item.name);
  }
}

export const AI_BRAND = 'AI estimate';

/** "Chicken curry (350 g)" -> { base: 'Chicken curry', grams: 350 }. */
export function gramsFromName(name: string): { base: string; grams: number } | undefined {
  const m = /^(.*\S)\s*\((\d+(?:\.\d+)?)\s?g\)$/.exec(name.trim());
  const grams = m ? Number(m[2]) : NaN;
  return m && grams > 0 ? { base: m[1]!, grams } : undefined;
}

export function withGrams(base: string, grams: number): string {
  return `${base} (${Math.round(grams)} g)`;
}

/** The app's data actions. */
export const repo = new Repo();

/** A food's name in the diary: "Oats (Tesco)"; AI-estimated foods just use their name. */
export function entryName(food: Pick<Food, 'name' | 'brand'>): string {
  return food.brand && food.brand !== AI_BRAND ? `${food.name} (${food.brand})` : food.name;
}
