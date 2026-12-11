/**
 * Everything that CHANGES stored data goes through these functions, so the rules
 * (snapshots of nutrients, one weigh-in per day, goal history...) live in one place.
 * Screens read data with live queries (see hooks.ts) and write through here.
 */

import { db as defaultDb, type TrackerDB } from './db';
import type { DayRecord, Food, GoalPeriod, LogEntry, Profile, ServingSize, WeighIn } from './types';
import type { ISODate } from '../core/dates';
import type { DayTag } from '../core/tdee';
import { scaleNutrients, type Nutrients, type NutrientId } from '../core/nutrients';
import type { GoalType } from '../core/goals';

export class Repo {
  constructor(private db: TrackerDB = defaultDb) {}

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
      name: food.brand ? `${food.name} (${food.brand})` : food.name,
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

export const repo = new Repo();
