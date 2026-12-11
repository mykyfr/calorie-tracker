/**
 * Vitamins and minerals over several days: averages against your personal targets,
 * days met, where each came from, and what to focus on.
 *
 * WHY AVERAGES: the body stores most vitamins and minerals (vitamin A, D and B12 for
 * months; iron and calcium in tissues), and UK targets are meant as long-term averages.
 * A low day doesn't matter; a low week or month does.
 *
 * DATA COVERAGE: a food only counts towards a nutrient if its data lists it. Foods from
 * the UK food database list nearly everything; branded products usually only list what's
 * on the label. So for each nutrient we work out what share of your calories came from
 * foods that had a value for it. Below 50% there isn't enough information to judge.
 */
import { toDisplay, type NutrientId, type Nutrients } from './nutrients';
import type { NutrientTarget } from './drv';

export interface ReportDay {
  date: string;
  complete: boolean;
  entries: { name: string; nutrients: Nutrients }[];
}

export type Status = 'low' | 'under' | 'ok' | 'over' | 'unknown';

export interface NutrientLine {
  id: NutrientId;
  target: NutrientTarget;
  /** Average per day, in display units. */
  average: number;
  /** average ÷ target. */
  ratio: number;
  /** Share of calories from foods with a value for this nutrient (0–1). */
  coverage: number;
  daysMet: number;
  days: number;
  status: Status;
  /** Biggest contributors, with their share of the total. */
  sources: { name: string; share: number }[];
}

export interface NutrientReportResult {
  /** The days used (complete days, or all logged days if there are no complete ones). */
  days: ReportDay[];
  usedIncompleteDays: boolean;
  lines: NutrientLine[];
  /** Up to 3 nutrients to focus on: the lowest with enough data. */
  focus: NutrientLine[];
  /** Limits you're over on average. */
  over: NutrientLine[];
}

const MIN_COVERAGE = 0.5;
const LOW = 2 / 3;

export function nutrientReport(allDays: ReportDay[], targets: Partial<Record<NutrientId, NutrientTarget>>): NutrientReportResult {
  const logged = allDays.filter((d) => d.entries.length > 0);
  const complete = logged.filter((d) => d.complete);
  const days = complete.length > 0 ? complete : logged;
  const n = days.length;

  const lines: NutrientLine[] = [];
  for (const [id, target] of Object.entries(targets) as [NutrientId, NutrientTarget][]) {
    let total = 0;
    let kcalAll = 0;
    let kcalKnown = 0;
    let daysMet = 0;
    const bySource = new Map<string, number>();
    for (const day of days) {
      let dayTotal = 0;
      for (const e of day.entries) {
        const kcal = e.nutrients.kcal ?? 0;
        kcalAll += kcal;
        const v = e.nutrients[id];
        if (v === undefined) continue;
        kcalKnown += kcal;
        const display = toDisplay(id, v);
        dayTotal += display;
        if (display > 0) bySource.set(e.name, (bySource.get(e.name) ?? 0) + display);
      }
      total += dayTotal;
      if (target.kind === 'max' ? dayTotal <= target.amount : dayTotal >= target.amount) daysMet++;
    }
    const average = n ? total / n : 0;
    const ratio = average / target.amount;
    const coverage = kcalAll > 0 ? kcalKnown / kcalAll : 0;
    let status: Status;
    if (target.kind === 'max') status = ratio > 1 ? 'over' : coverage < MIN_COVERAGE ? 'unknown' : 'ok';
    else if (coverage < MIN_COVERAGE) status = 'unknown';
    else status = ratio < LOW ? 'low' : ratio < 1 ? 'under' : 'ok';
    const sources = [...bySource.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, v]) => ({ name, share: total > 0 ? v / total : 0 }));
    lines.push({ id, target, average, ratio, coverage, daysMet, days: n, status, sources });
  }

  const focus = lines
    .filter((l) => l.status === 'low' || l.status === 'under')
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, 3);
  const over = lines.filter((l) => l.status === 'over').sort((a, b) => b.ratio - a.ratio);
  return { days, usedIncompleteDays: complete.length === 0 && logged.length > 0, lines, focus, over };
}
