/** Preact hooks for reading live data from the database. */
import { useEffect, useState } from 'preact/hooks';
import { liveQuery } from 'dexie';
import { db } from './data/db';
import { DEFAULT_SETTINGS, type Settings } from './data/types';
import { addDays, ageOn, logicalDate, type ISODate } from './core/dates';
import { dailyReferences, personalTargets, type NutrientTarget } from './core/drv';
import { sumNutrients, type NutrientId } from './core/nutrients';
import { computeTrend, trendOn } from './core/trend';

/**
 * Runs a database query and re-runs it automatically whenever the data it read changes.
 * Returns `initial` until the first result arrives.
 */
export function useLive<T>(query: () => Promise<T> | T, deps: unknown[], initial: T): T {
  // The result is stored with the inputs it was read for. When the inputs change (for
  // example opening a different food), the old result is never handed back for the new
  // inputs: `initial` is returned until the new query answers. Without this, a screen
  // could briefly receive the previous item and build its form from the wrong data.
  const [state, setState] = useState<{ deps: unknown[]; value: T }>(() => ({ deps, value: initial }));
  useEffect(() => {
    const sub = liveQuery(query).subscribe({
      next: (v) => setState({ deps, value: v }),
      error: (e) => console.error('Live query failed', e),
    });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return sameDeps(state.deps, deps) ? state.value : initial;
}

function sameDeps(a: unknown[], b: unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/** Settings (undefined while loading). */
export function useSettings(): Settings | undefined {
  return useLive<Settings | undefined>(() => db.getSettings(), [], undefined);
}

/** Today's diary date, honouring the day-start hour, and updating when it rolls over. */
export function useToday(dayStartHour = DEFAULT_SETTINGS.dayStartHour): ISODate {
  const [today, setToday] = useState(() => logicalDate(new Date(), dayStartHour));
  useEffect(() => {
    const update = () => setToday(logicalDate(new Date(), dayStartHour));
    update();
    const timer = setInterval(update, 60_000);
    // Phones pause timers while an app is in the background, so also check the moment
    // it's reopened: otherwise yesterday's diary could show for up to a minute.
    const onVisible = () => document.visibilityState === 'visible' && update();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', update);
    };
  }, [dayStartHour]);
  return today;
}

export type DailyTargets = Partial<Record<NutrientId, NutrientTarget>>;

/**
 * Your daily target (or limit) for each nutrient, for showing a food's "% of your day".
 * The same targets as the vitamins report: your sex, age and trend weight, with thiamin,
 * niacin and B6 scaled to what you've eaten over the last two weeks.
 */
export function useDailyTargets(): DailyTargets | undefined {
  const settings = useSettings();
  const today = useToday(settings?.dayStartHour);
  return useLive(async () => {
    const profile = settings?.profile;
    if (!profile) return undefined;
    const from = addDays(today, -13);
    const [entries, records, weighIns] = await Promise.all([
      db.entries.where('date').between(from, today, true, true).toArray(),
      db.days.where('date').between(from, today, true, true).toArray(),
      db.weighIns.toArray(),
    ]);
    const complete = new Set(records.filter((r) => r.complete).map((r) => r.date));
    const byDate = new Map<string, typeof entries>();
    for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
    let days = [...byDate.entries()].filter(([d]) => complete.has(d));
    if (days.length === 0) days = [...byDate.entries()];
    const totals = days.map(([, es]) => sumNutrients(es.map((e) => e.nutrients)));
    const avg = (k: 'kcal' | 'protein') => (totals.length ? totals.reduce((s, t) => s + (t[k] ?? 0), 0) / totals.length : undefined);
    return dailyReferences(personalTargets({
      sex: profile.sex,
      age: ageOn(profile.birthDate, today),
      weightKg: trendOn(computeTrend(weighIns), today) ?? profile.startWeightKg,
      kcalPerDay: avg('kcal'),
      proteinPerDay: avg('protein'),
    }));
  }, [settings, today], undefined);
}
