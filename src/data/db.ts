/**
 * The on-device database (IndexedDB, through Dexie).
 *
 * The strings in `stores()` list each table's key and indexed fields:
 *   '++id'          auto-incrementing number key
 *   'date'          the field itself is the key (one record per date)
 *   '[date+meal]'   compound index for fast "this meal on this day" lookups
 * Other fields are stored but not indexed.
 *
 * CHANGING THE SCHEMA LATER: never edit version(1). Add `this.version(2).stores({...})`
 * with an `.upgrade()` function if existing data needs converting. Dexie runs
 * upgrades automatically, so your existing data is kept.
 */

import Dexie, { type Table } from 'dexie';
import type { DayRecord, Food, GoalPeriod, LogEntry, Recipe, SavedMeal, Settings, WeighIn } from './types';
import { DEFAULT_SETTINGS } from './types';
import type { DayData } from '../core/tdee';
import { sumNutrients } from '../core/nutrients';

export class TrackerDB extends Dexie {
  foods!: Table<Food, number>;
  recipes!: Table<Recipe, number>;
  savedMeals!: Table<SavedMeal, number>;
  entries!: Table<LogEntry, number>;
  days!: Table<DayRecord, string>;
  weighIns!: Table<WeighIn, string>;
  goals!: Table<GoalPeriod, string>;
  settings!: Table<Settings, string>;

  constructor(name = 'calorie-tracker') {
    super(name);
    this.version(1).stores({
      foods: '++id, barcode, name, source, lastUsedAt, favourite',
      recipes: '++id, name, lastUsedAt',
      savedMeals: '++id, name, lastUsedAt',
      entries: '++id, date, [date+meal], refId',
      days: 'date',
      weighIns: 'date',
      goals: 'startDate',
      settings: 'id',
    });
  }

  /** Settings, falling back to defaults for anything not yet saved. */
  async getSettings(): Promise<Settings> {
    const stored = await this.settings.get('settings');
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    const current = await this.getSettings();
    await this.settings.put({ ...current, ...patch, id: 'settings' });
  }

  /**
   * Daily totals plus complete flags and tags, ready for the maintenance algorithm.
   * Includes every date that has entries OR a day record.
   */
  async dayData(from: string, to: string): Promise<DayData[]> {
    const [entries, days] = await Promise.all([
      this.entries.where('date').between(from, to, true, true).toArray(),
      this.days.where('date').between(from, to, true, true).toArray(),
    ]);
    const byDate = new Map<string, DayData>();
    for (const d of days) byDate.set(d.date, { date: d.date, kcal: 0, complete: d.complete, tags: d.tags });
    const grouped = new Map<string, LogEntry[]>();
    for (const e of entries) grouped.set(e.date, [...(grouped.get(e.date) ?? []), e]);
    for (const [date, list] of grouped) {
      const totals = sumNutrients(list.map((e) => e.nutrients));
      const existing = byDate.get(date);
      byDate.set(date, {
        date,
        kcal: totals.kcal ?? 0,
        protein: totals.protein ?? 0,
        complete: existing?.complete ?? false,
        tags: existing?.tags ?? [],
      });
    }
    return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }
}

/** The app's single database instance. */
export const db = new TrackerDB();
