/** Builds the CSV files from stored data. */
import type { TrackerDB } from './db';
import { computeHistory } from './estimate';
import { dailyCsv, entriesCsv, weighInsCsv, type DailyRow } from './csv';
import { sumNutrients } from '../core/nutrients';
import { computeTrend } from '../core/trend';
import { addDays, type ISODate } from '../core/dates';
import type { LogEntry } from './types';

export async function buildEntriesCsv(db: TrackerDB): Promise<string> {
  const [entries, settings] = await Promise.all([db.entries.toArray(), db.getSettings()]);
  return entriesCsv(entries, (id) => settings.meals.find((m) => m.id === id)?.name ?? id);
}

export async function buildWeighInsCsv(db: TrackerDB): Promise<string> {
  const weighIns = await db.weighIns.toArray();
  return weighInsCsv(weighIns, computeTrend(weighIns));
}

export async function buildDailyCsv(db: TrackerDB, today: ISODate): Promise<string> {
  const [entries, records, weighIns, firstGoal] = await Promise.all([
    db.entries.toArray(),
    db.days.toArray(),
    db.weighIns.toArray(),
    db.goals.orderBy('startDate').first(),
  ]);
  const dates = [...entries.map((e) => e.date), ...records.map((r) => r.date), ...weighIns.map((w) => w.date)].sort();
  const first = firstGoal?.startDate && (!dates[0] || firstGoal.startDate < dates[0]) ? firstGoal.startDate : dates[0];
  if (!first) return dailyCsv([]);
  const last = dates[dates.length - 1]! > today ? dates[dates.length - 1]! : today;

  const hist = await computeHistory(db, first, last);
  const snap = new Map(hist?.snapshots.map((s) => [s.asOf, s]));
  const trend = new Map(computeTrend(weighIns).map((p) => [p.date, p.trend]));
  const byDate = new Map<ISODate, LogEntry[]>();
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const recBy = new Map(records.map((r) => [r.date, r]));
  const wBy = new Map(weighIns.map((w) => [w.date, w]));

  const rows: DailyRow[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const list = byDate.get(d) ?? [];
    const rec = recBy.get(d);
    if (!list.length && !rec && !wBy.has(d)) continue;
    const t = sumNutrients(list.map((e) => e.nutrients));
    const s = snap.get(d);
    rows.push({
      day: { date: d, kcal: Math.round(t.kcal ?? 0), protein: t.protein, carbs: t.carbs, fat: t.fat, complete: rec?.complete ?? false },
      record: rec,
      weighIn: wBy.get(d),
      trendKg: trend.get(d) !== undefined ? Math.round(trend.get(d)! * 100) / 100 : undefined,
      maintenance: s?.estimate.kcal,
      target: s?.target?.kcal,
    });
  }
  return dailyCsv(rows);
}
