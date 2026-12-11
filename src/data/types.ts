/**
 * The shapes of everything stored on the device (IndexedDB).
 *
 * Conventions:
 *  - Dates are 'YYYY-MM-DD' strings (see core/dates.ts).
 *  - Timestamps (createdAt etc.) are milliseconds since 1970 (Date.now()).
 *  - Weights in kg, energy in kcal, nutrients per core/nutrients.ts.
 */

import type { ISODate } from '../core/dates';
import type { Nutrients } from '../core/nutrients';
import type { DayTag } from '../core/tdee';
import type { GoalType } from '../core/goals';
import type { Sex } from '../core/bmr';
import type { WeightUnit } from '../core/units';

export interface ServingSize {
  /** e.g. '1 slice', '1 pot', '1 scoop' */
  label: string;
  grams: number;
}

export interface Food {
  id?: number;
  /** off = Open Food Facts; cofid = built-in UK food database; custom = entered by you. */
  source: 'off' | 'custom' | 'cofid';
  /** EAN/UPC barcode, if known. */
  barcode?: string;
  /** Food code in the UK food database (CoFID), for foods picked from it. */
  cofidCode?: string;
  name: string;
  brand?: string;
  /** Nutrition per 100 g (or per 100 ml, treated as grams). */
  per100g: Nutrients;
  servings: ServingSize[];
  /**
   * If you typed the label per serving: that serving's weight in grams, so the editor shows
   * the values per serving again. Storage is always per 100 g either way.
   */
  labelBasisG?: number;
  favourite: boolean;
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface RecipeIngredient {
  foodId: number;
  grams: number;
}

export interface Recipe {
  id?: number;
  name: string;
  ingredients: RecipeIngredient[];
  /** How many portions the recipe makes. */
  servings: number;
  /** Optional: weight of the finished dish, so you can log it by grams. */
  cookedWeightG?: number;
  favourite: boolean;
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * One item of a saved meal ("usual breakfast"). Food and recipe items keep a copy of
 * their name and nutrients, used if the food/recipe is later deleted.
 */
export type SavedMealItem =
  | { kind: 'food'; foodId: number; grams: number; servingLabel?: string; servingCount?: number; name: string; nutrients: Nutrients }
  | { kind: 'recipe'; recipeId: number; portions: number; name: string; nutrients: Nutrients }
  | { kind: 'quick'; name: string; nutrients: Nutrients };

export interface SavedMeal {
  id?: number;
  name: string;
  items: SavedMealItem[];
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * One line in the food diary.
 *
 * `nutrients` is a COPY of the totals at the time of logging. Editing the food later
 * doesn't silently rewrite your history (which would also change past estimates).
 */
export interface LogEntry {
  id?: number;
  date: ISODate;
  /** Meal id from settings.meals, e.g. 'breakfast'. */
  meal: string;
  kind: 'food' | 'recipe' | 'quick';
  /** Food or recipe id (not set for quick-add). */
  refId?: number;
  name: string;
  /** Amount in grams, portions or servings (see `unit`). */
  amount: number;
  unit: 'g' | 'portion' | 'serving';
  /** For unit 'serving': which serving size was used. */
  servingLabel?: string;
  /** Total weight in grams, when known (used to rescale when you edit the amount). */
  grams?: number;
  /** Total nutrients for this entry (already scaled to the amount). */
  nutrients: Nutrients;
  createdAt: number;
}

export interface DayRecord {
  date: ISODate;
  /** Marked as fully logged, so it's used for the maintenance maths. */
  complete: boolean;
  tags: DayTag[];
  note?: string;
}

export interface WeighIn {
  /** One weigh-in per day: the date is the key. */
  date: ISODate;
  kg: number;
  /** 'HH:MM', when it was taken. */
  time?: string;
  note?: string;
}

/** A goal that applies from `startDate` until the next goal starts. */
export interface GoalPeriod {
  startDate: ISODate;
  type: GoalType;
  weeklyRateKg: number;
}

export interface MealDef {
  id: string;
  name: string;
}

export interface Profile {
  sex: Sex;
  birthDate: ISODate;
  heightCm: number;
  activityFactor: number;
  /** Weight entered at setup, used by the formula until there are weigh-ins. */
  startWeightKg: number;
}

export interface Settings {
  id: 'settings';
  profile?: Profile;
  weightUnit: WeightUnit;
  /** Hour (0–23) at which a new diary day starts. 4 = food eaten before 04:00 counts as yesterday. */
  dayStartHour: number;
  energyPerKg: number;
  windowDays: number;
  settleDays: number;
  /** Protein target in g per kg of body weight (unset = no protein target). */
  proteinGPerKg?: number;
  /** Optional goal weight in kg, for the progress and "when will I get there" estimate. */
  goalWeightKg?: number;
  meals: MealDef[];
  lastBackupAt?: number;
  /** Days between backup reminders (0 = never remind). */
  backupReminderDays: number;
  /** "Remind me later": no reminder before this time. */
  backupSnoozedUntil?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings',
  weightUnit: 'kg',
  dayStartHour: 4,
  energyPerKg: 7700,
  windowDays: 21,
  settleDays: 7,
  meals: [
    { id: 'breakfast', name: 'Breakfast' },
    { id: 'lunch', name: 'Lunch' },
    { id: 'dinner', name: 'Dinner' },
    { id: 'snacks', name: 'Snacks' },
  ],
  backupReminderDays: 14,
};
