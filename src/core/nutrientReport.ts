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
 *
 * MISSING DATA IS NOT ZERO: a food with no value for a nutrient almost always has some of
 * it, the label just doesn't say. Counting it as zero would make you look short when you
 * aren't. So the calories without data are filled in at the same rate per calorie as the
 * food that did have data (over the whole period, so one odd day doesn't swing it). The
 * recorded amount is kept too: it's a firm minimum. A nutrient is only called low when the
 * estimate is low, and always counts as met when the recorded amount alone meets it.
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
  /** Best estimate of the average per day, in display units: recorded, plus the food
   *  without data filled in at the same rate per calorie. Equals `recorded` at full coverage. */
  average: number;
  /** Average per day from foods that listed it only: a firm minimum (display units). */
  recorded: number;
  /** True when part of the average is filled in (more than 5% of calories had no data). */
  estimated: boolean;
  /** average ÷ target. */
  ratio: number;
  /** Share of calories from foods with a value for this nutrient (0–1). */
  coverage: number;
  /** Days meeting the target (or under the limit), using the estimate for each day. */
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
    const perDay: { known: number; unknownKcal: number }[] = [];
    const bySource = new Map<string, number>();
    for (const day of days) {
      let known = 0;
      let unknownKcal = 0;
      for (const e of day.entries) {
        const kcal = e.nutrients.kcal ?? 0;
        kcalAll += kcal;
        const v = e.nutrients[id];
        if (v === undefined) {
          unknownKcal += kcal;
          continue;
        }
        kcalKnown += kcal;
        const display = toDisplay(id, v);
        known += display;
        if (display > 0) bySource.set(e.name, (bySource.get(e.name) ?? 0) + display);
      }
      total += known;
      perDay.push({ known, unknownKcal });
    }
    const coverage = kcalAll > 0 ? kcalKnown / kcalAll : 0;
    // Amount per kcal in the food that had data, used for the food that didn't.
    const perKcal = kcalKnown > 0 ? total / kcalKnown : 0;
    const dayEstimates = perDay.map((d) => d.known + d.unknownKcal * perKcal);
    const recorded = n ? total / n : 0;
    const average = n ? dayEstimates.reduce((a, b) => a + b, 0) / n : 0;
    const ratio = average / target.amount;
    const isMax = target.kind === 'max';
    const daysMet = dayEstimates.filter((v) => (isMax ? v <= target.amount : v >= target.amount)).length;

    let status: Status;
    if (isMax) {
      // Over on what's recorded alone is certain; otherwise it needs enough data to say.
      if (recorded > target.amount) status = 'over';
      else if (coverage < MIN_COVERAGE) status = 'unknown';
      else status = ratio > 1 ? 'over' : 'ok';
    } else if (recorded >= target.amount) {
      status = 'ok'; // met even without counting the food that had no data
    } else if (coverage < MIN_COVERAGE) {
      status = 'unknown';
    } else {
      status = ratio < LOW ? 'low' : ratio < 1 ? 'under' : 'ok';
    }
    const sources = [...bySource.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, v]) => ({ name, share: total > 0 ? v / total : 0 }));
    lines.push({ id, target, average, recorded, estimated: coverage < 0.95 && kcalAll > 0, ratio, coverage, daysMet, days: n, status, sources });
  }

  const focus = lines
    .filter((l) => l.status === 'low' || l.status === 'under')
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, 3);
  const over = lines.filter((l) => l.status === 'over').sort((a, b) => b.ratio - a.ratio);
  return { days, usedIncompleteDays: complete.length === 0 && logged.length > 0, lines, focus, over };
}
