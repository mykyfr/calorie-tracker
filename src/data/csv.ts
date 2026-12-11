/**
 * CSV export (for spreadsheets) and weigh-in import.
 *
 * Dates are written as DD/MM/YYYY (UK Excel and Google Sheets read these as dates).
 * Text cells that start with = + - @ get a leading apostrophe, so a food name can
 * never run as a spreadsheet formula.
 */
import { formatUK, parseUK, type ISODate } from '../core/dates';
import { NUTRIENT_BY_ID, toDisplay, type NutrientId } from '../core/nutrients';
import type { DayData } from '../core/tdee';
import type { TrendPoint } from '../core/trend';
import { KG_PER_LB } from '../core/units';
import type { DayRecord, LogEntry, WeighIn } from './types';

type Cell = string | number | boolean | undefined | null;

function cell(v: Cell): string {
  if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return String(+v.toFixed(3));
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Cell[][]): string {
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const ENTRY_NUTRIENTS: NutrientId[] = ['kcal', 'protein', 'carbs', 'sugars', 'fat', 'saturatedFat', 'fibre', 'salt'];
const header = (id: NutrientId) => {
  const label = NUTRIENT_BY_ID[id].label.replace(/^of which /, '');
  return `${label[0]!.toUpperCase()}${label.slice(1)} (${NUTRIENT_BY_ID[id].displayUnit})`;
};
const round2 = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 100) / 100);
const nv = (n: LogEntry['nutrients'], id: NutrientId) => (n[id] === undefined ? undefined : toDisplay(id, n[id]!));

/** Every diary entry, one row each. */
export function entriesCsv(entries: LogEntry[], mealName: (id: string) => string): string {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));
  return toCsv([
    ['Date', 'Meal', 'Food', 'Amount', 'Unit', 'Grams', ...ENTRY_NUTRIENTS.map(header)],
    ...sorted.map((e) => [
      formatUK(e.date),
      mealName(e.meal),
      e.name,
      e.amount,
      e.unit === 'serving' ? e.servingLabel ?? 'serving' : e.unit,
      e.grams,
      ...ENTRY_NUTRIENTS.map((id) => nv(e.nutrients, id)),
    ]),
  ]);
}

export interface DailyRow {
  day: DayData & { carbs?: number; fat?: number };
  record?: DayRecord;
  weighIn?: WeighIn;
  trendKg?: number;
  maintenance?: number;
  target?: number;
}

/** One row per day: totals, complete flag, tags, weight, trend, estimate and target. */
export function dailyCsv(rows: DailyRow[]): string {
  return toCsv([
    ['Date', 'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Complete', 'Tags', 'Weight (kg)', 'Trend (kg)', 'Maintenance estimate (kcal)', 'Target (kcal)', 'Note'],
    ...rows.map((r) => [
      formatUK(r.day.date),
      r.day.kcal,
      r.day.protein,
      r.day.carbs,
      r.day.fat,
      r.day.complete,
      (r.record?.tags ?? []).join(' '),
      r.weighIn?.kg,
      round2(r.trendKg),
      r.maintenance !== undefined ? Math.round(r.maintenance) : undefined,
      r.target !== undefined ? Math.round(r.target) : undefined,
      r.record?.note,
    ]),
  ]);
}

export function weighInsCsv(weighIns: WeighIn[], trend: TrendPoint[]): string {
  const t = new Map(trend.map((p) => [p.date, p.trend]));
  return toCsv([
    ['Date', 'Time', 'Weight (kg)', 'Trend (kg)'],
    ...[...weighIns].sort((a, b) => (a.date < b.date ? -1 : 1)).map((w) => [formatUK(w.date), w.time, w.kg, round2(t.get(w.date))]),
  ]);
}

export interface WeighInImport {
  weighIns: WeighIn[];
  skipped: { line: number; text: string; reason: string }[];
}

/**
 * Reads weigh-ins from CSV text: a date column (DD/MM/YYYY or YYYY-MM-DD) and a weight
 * column. A header row is optional. If the header mentions "lb" or "pounds", weights are
 * converted from pounds. Commas, semicolons or tabs all work as separators.
 */
export function parseWeighInsCsv(text: string): WeighInImport {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const sep = [',', ';', '\t'].find((s) => lines[0]?.includes(s)) ?? ',';
  let pounds = false;
  let dateCol = 0;
  let weightCol = 1;
  const weighIns = new Map<ISODate, WeighIn>();
  const skipped: WeighInImport['skipped'] = [];

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    // Header row: find the date and weight columns.
    if (i === 0 && !parseDate(cols[0] ?? '') && cols.some((c) => /[a-z]/i.test(c))) {
      const lower = cols.map((c) => c.toLowerCase());
      const d = lower.findIndex((c) => c.includes('date'));
      const w = lower.findIndex((c) => /weight|kg|lb|pound/.test(c) && !c.includes('trend'));
      if (d >= 0) dateCol = d;
      if (w >= 0) weightCol = w;
      pounds = /\blbs?\b|pound/.test(lower[weightCol] ?? '');
      return;
    }
    const date = parseDate(cols[dateCol] ?? '');
    const value = Number((cols[weightCol] ?? '').replace(',', '.'));
    if (!date) return skipped.push({ line: i + 1, text: line, reason: 'date not recognised' });
    if (!Number.isFinite(value)) return skipped.push({ line: i + 1, text: line, reason: 'weight not a number' });
    const kg = pounds ? value * KG_PER_LB : value;
    if (kg <= 20 || kg >= 400) return skipped.push({ line: i + 1, text: line, reason: 'weight out of range' });
    weighIns.set(date, { date, kg: Math.round(kg * 100) / 100 });
  });
  return { weighIns: [...weighIns.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), skipped };
}

function parseDate(s: string): ISODate | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return parseUK(`${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`);
  return parseUK(s);
}
