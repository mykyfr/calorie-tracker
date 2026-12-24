/**
 * ADAPTIVE MAINTENANCE (TDEE) ESTIMATE: the heart of the app.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE IDEA (energy balance)
 *   Over a stretch of days:  average intake − maintenance = energy stored
 *   so:  maintenance = average intake − (rate of weight change × energy per kg)
 *
 *   e.g. eating 2,900 kcal/day while gaining 0.25 kg/week (0.0357 kg/day):
 *        2,900 − 0.0357 × 7,700 ≈ 2,625 kcal/day maintenance.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW EACH PIECE IS HANDLED
 *
 * 1. Window. We look back `windowDays` (default 21). Daily weight noise sets how
 *    precisely we can measure the rate of change. With typical ±0.5 kg noise the
 *    maintenance error is about ±250 kcal for 14 days, ±140 for 21 and ±90 for 28.
 *    Longer windows are steadier but slower to notice a real change (more steps,
 *    a new training block, adaptation as you get heavier). 21 days is the middle.
 *
 * 2. Intake. The average over days marked COMPLETE only. Half-logged days are
 *    ignored rather than guessed. Because the same logging habits apply to every day,
 *    systematic under-logging cancels out: the estimate is your maintenance
 *    "in the calories you log", which is exactly what you need to set targets.
 *
 * 3. Rate of change. A straight line fitted through the weigh-ins in the window,
 *    not the EWMA trend. The trend lags real changes by about 10 days, which would
 *    bias the rate. A line fit has no lag, copes with missing days naturally, and
 *    tells us how uncertain its slope is. The fit is outlier-resistant (Huber), and
 *    weigh-ins after days tagged high-salt / high-carb / alcohol / ill count for less.
 *
 * 4. Glycogen and water after a change of plan. Starting a surplus refills glycogen
 *    (with ~3 g water per g) and adds food bulk: often +0.5–1 kg in the first week
 *    that isn't tissue (and the reverse when starting a deficit). So whenever the
 *    goal changes, the first `settleDays` (default 7) after it are skipped, and the
 *    periods before and after the change are measured separately (each has a steady
 *    intake), then combined.
 *
 * 5. Uncertainty. Each piece's statistical uncertainty (scatter of the weigh-ins around
 *    the line, day-to-day variation of intake) is combined into a standard deviation.
 *    With very few points the scatter is "shrunk" towards a typical value, so 3
 *    lucky weigh-ins can't claim false precision.
 *
 * 6. Blending with the formula. The Mifflin-St Jeor estimate is a starting guess
 *    (±300 kcal). The two are combined by inverse-variance weighting (the more
 *    certain one counts more). The formula's uncertainty also grows as you log more
 *    complete days, so its influence fades smoothly to ~nothing after a few weeks.
 *    No jumps.
 *
 * 7. Output. A central estimate, an 80% range, and a confidence label.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { addDays, daysBetween, type ISODate } from './dates';
import { cleanWeighIns, type WeighInPoint } from './trend';
import { mean, robustLinearFit, variance, Z80, type XYW } from './stats';

/** Tags you can put on a day. Some make the NEXT morning's weigh-in less trustworthy. */
export type DayTag = 'high-salt' | 'high-carb' | 'alcohol' | 'ill' | 'travel' | 'refeed';

/** How much a weigh-in counts when it follows (or is on) a tagged day. 1 = normal. */
export const TAG_WEIGHT: Record<DayTag, number> = {
  'high-salt': 0.4,
  'high-carb': 0.4,
  refeed: 0.4,
  alcohol: 0.5,
  ill: 0.3,
  travel: 0.6,
};

export interface DayData {
  date: ISODate;
  /** Total kcal logged that day. */
  kcal: number;
  complete: boolean;
  tags?: DayTag[];
  /** Total protein logged (g). Not used by the algorithm; carried for summaries. */
  protein?: number;
}

export interface TdeeConfig {
  /** Days to look back. 14–28; default 21. */
  windowDays: number;
  /** Energy per kg of body-weight change. Default 7,700 kcal. */
  energyPerKg: number;
  /** Days skipped after a goal change while glycogen/water settle. Default 7. */
  settleDays: number;
  /** Complete days of logging after which the formula's influence has largely faded. */
  formulaFadeDays: number;
}

export const DEFAULT_TDEE_CONFIG: TdeeConfig = {
  windowDays: 21,
  energyPerKg: 7700,
  settleDays: 7,
  formulaFadeDays: 14,
};

/* Tuning constants (calibrated with the simulator in tests/; see docs/algorithm-test-results.md). */

/** Minimum data a period needs before we use it at all. */
const MIN_COMPLETE_DAYS = 4;
const MIN_WEIGH_INS = 4;
const MIN_WEIGH_IN_SPAN_DAYS = 6;

/** Typical scatter of a weigh-in around the true line (kg), and how strongly we trust that guess. */
const TYPICAL_WEIGHT_SD = 0.5;
const WEIGHT_SD_PRIOR_STRENGTH = 4;

/** Typical day-to-day intake variation (kcal), and how strongly we trust that guess. */
const TYPICAL_INTAKE_SD = 400;
const INTAKE_SD_PRIOR_STRENGTH = 3;

/**
 * Water weight lingers for days, so consecutive weigh-ins aren't independent: if
 * today is high, tomorrow probably is too. Ordinary statistics would then overstate the
 * precision, so the slope variance is multiplied by this factor. (Measuring the
 * stickiness from your own data was tried; 3 weeks is too short to do it reliably.)
 * Calibrated so the 80% range contains the truth ~80% of the time in simulation.
 */
const AUTOCORRELATION_INFLATION = 2.2;

/** Unavoidable model error (energy per kg isn't exactly constant, etc.), kcal SD. */
const MODEL_SD = 60;

export interface PeriodDiagnostics {
  from: ISODate;
  to: ISODate;
  completeDays: number;
  weighIns: number;
  intakeMean: number;
  /** kg per day */
  slope: number;
  kcal: number;
  sd: number;
}

export interface ObservedEstimate {
  kcal: number;
  sd: number;
  intakeMean: number;
  /** Rate of change, kg per week. */
  rateKgPerWeek: number;
  completeDays: number;
  weighIns: number;
  periods: PeriodDiagnostics[];
}

/** What is still missing before your own data can be used. Only data from `countsFrom` on counts. */
export interface DataProgress {
  countsFrom: ISODate;
  /** The latest goal's start, if days after it are being skipped to let water weight settle. */
  settlingSince?: ISODate;
  completeDays: number;
  completeDaysNeeded: number;
  weighIns: number;
  weighInsNeeded: number;
  /** Days between the first and last weigh-in that count. */
  spanDays: number;
  spanDaysNeeded: number;
  /** Earliest day a weigh-in would make the span long enough. Unset if it's long enough already, or nothing counts yet. */
  spanReachedOn?: ISODate;
}

export type Confidence = 'low' | 'medium' | 'high';

export interface TdeeEstimate {
  asOf: ISODate;
  /** Best estimate of maintenance, kcal/day. */
  kcal: number;
  /** Standard deviation of the estimate, kcal. */
  sd: number;
  /** 80% range: the true value should fall in here about 4 times out of 5. */
  low: number;
  high: number;
  confidence: Confidence;
  /** 0 = pure formula, 1 = pure data. */
  dataWeight: number;
  formula: { kcal: number; sd: number };
  /** Data-only estimate, if there was enough data. */
  observed?: ObservedEstimate;
  /** Set only while there isn't enough data (no `observed`). */
  progress?: DataProgress;
  /** Plain-English notes on what limited the estimate. */
  notes: string[];
}

export interface TdeeInputs {
  asOf: ISODate;
  days: DayData[];
  weighIns: WeighInPoint[];
  /** Dates when the goal (maintain/lose/gain or rate) changed. */
  phaseStarts?: ISODate[];
  /** Formula estimate for the current body weight. */
  formulaKcal: number;
  formulaSd: number;
  config?: Partial<TdeeConfig>;
}

/** Tags that also affect the SAME morning's weigh-in (you're ill or away when you weigh). */
const SAME_DAY_TAGS: ReadonlySet<DayTag> = new Set(['ill', 'travel']);

/**
 * How much a morning weigh-in on `date` counts. Food tags (salt, carbs, alcohol, big
 * meal) affect the NEXT morning, so they come from the day before; a salty dinner today
 * can't have changed this morning's reading.
 */
function weighInWeight(date: ISODate, tagsByDate: Map<ISODate, DayTag[]>): number {
  let w = 1;
  for (const tag of tagsByDate.get(addDays(date, -1)) ?? []) w = Math.min(w, TAG_WEIGHT[tag] ?? 1);
  for (const tag of tagsByDate.get(date) ?? []) if (SAME_DAY_TAGS.has(tag)) w = Math.min(w, TAG_WEIGHT[tag] ?? 1);
  return w;
}

/** Complete days in a range. A "complete" day with nothing logged is a slip of the thumb, not a fast: ignore it. */
function usableDays(days: DayData[], from: ISODate, to: ISODate): DayData[] {
  return days.filter((d) => d.complete && d.date >= from && d.date <= to && Number.isFinite(d.kcal) && d.kcal > 0);
}

/**
 * Estimate maintenance from one period with (roughly) steady intake.
 * Returns undefined if there isn't enough data in the period.
 */
function estimatePeriod(
  { from, to, varianceMultiplier }: PeriodChoice,
  days: DayData[],
  weighIns: WeighInPoint[],
  tagsByDate: Map<ISODate, DayTag[]>,
  energyPerKg: number,
): PeriodDiagnostics | undefined {
  const intakes = usableDays(days, from, to).map((d) => d.kcal);
  const weights = weighIns.filter((w) => w.date >= from && w.date <= to);

  if (intakes.length < MIN_COMPLETE_DAYS || weights.length < MIN_WEIGH_INS) return undefined;
  if (daysBetween(weights[0]!.date, weights[weights.length - 1]!.date) < MIN_WEIGH_IN_SPAN_DAYS) return undefined;

  // ── Rate of weight change ──
  const points: XYW[] = weights.map((w) => ({
    x: daysBetween(from, w.date),
    y: w.kg,
    w: weighInWeight(w.date, tagsByDate),
  }));
  const fit = robustLinearFit(points);
  if (!fit) return undefined;

  // Shrink the observed scatter towards a typical value when there are few points.
  const df = Math.max(0, fit.n - 2);
  const observedVar = Number.isFinite(fit.residualSd) ? fit.residualSd ** 2 : TYPICAL_WEIGHT_SD ** 2;
  const weightVar =
    (WEIGHT_SD_PRIOR_STRENGTH * TYPICAL_WEIGHT_SD ** 2 + df * observedVar) / (WEIGHT_SD_PRIOR_STRENGTH + df);
  const slopeVar = (weightVar / fit.sxx) * AUTOCORRELATION_INFLATION;

  // ── Average intake ──
  const intakeMean = mean(intakes);
  const n = intakes.length;
  const sampleVar = n > 1 ? variance(intakes) : TYPICAL_INTAKE_SD ** 2;
  const intakeVar =
    (INTAKE_SD_PRIOR_STRENGTH * TYPICAL_INTAKE_SD ** 2 + (n - 1) * sampleVar) / (INTAKE_SD_PRIOR_STRENGTH + n - 1);
  const intakeMeanVar = intakeVar / n;

  const kcal = intakeMean - fit.slope * energyPerKg;
  const sd = Math.sqrt((intakeMeanVar + energyPerKg ** 2 * slopeVar + MODEL_SD ** 2) * varianceMultiplier);

  return { from, to, completeDays: n, weighIns: weights.length, intakeMean, slope: fit.slope, kcal, sd };
}

export interface PeriodChoice {
  from: ISODate;
  to: ISODate;
  /** Multiplies this period's variance (1 = normal; larger = trusted less). */
  varianceMultiplier: number;
}

/**
 * Chooses which stretches of data to use, working backwards from `asOf`.
 *
 * Normally that's one period: the last `windowDays` days.
 *
 * After a goal change, intake changes, so the days before and after can't be averaged
 * together. Instead:
 *   - CURRENT period: from the end of the settle days after the change, up to today.
 *   - PREVIOUS period: the `windowDays` before the change, measured on its own.
 * The previous period fades out smoothly as the current one fills: its variance is
 * multiplied by 1 / (1 − currentDays / windowDays). It counts fully right after the
 * change and not at all once the current period reaches a full window. The estimate
 * stays steady through a change of plan without any jumps.
 */
export function choosePeriods(
  asOf: ISODate,
  phaseStarts: ISODate[],
  windowDays: number,
  settleDays: number,
): PeriodChoice[] {
  const sorted = [...new Set(phaseStarts)].filter((p) => p <= asOf).sort();
  const periods: PeriodChoice[] = [];

  // Current period.
  const current = sorted[sorted.length - 1];
  let from = addDays(asOf, -(windowDays - 1));
  if (current !== undefined && addDays(current, settleDays) > from) from = addDays(current, settleDays);
  const currentDays = from <= asOf ? daysBetween(from, asOf) + 1 : 0;
  if (currentDays > 0) periods.push({ from, to: asOf, varianceMultiplier: 1 });

  // Previous period, only while the current one is shorter than a full window.
  if (current !== undefined && currentDays < windowDays) {
    const to = addDays(current, -1);
    const previous = sorted[sorted.length - 2];
    let prevFrom = addDays(to, -(windowDays - 1));
    if (previous !== undefined && addDays(previous, settleDays) > prevFrom) prevFrom = addDays(previous, settleDays);
    if (prevFrom <= to) {
      periods.unshift({ from: prevFrom, to, varianceMultiplier: 1 / (1 - currentDays / windowDays) });
    }
  }
  return periods;
}

/**
 * Confidence label from the estimate's standard deviation.
 * With 3 weeks of daily weigh-ins and complete logging, sd is usually 160–190 kcal,
 * which is about as precise as body-weight data allows, so that counts as "high".
 */
export function confidenceFor(sd: number): Confidence {
  if (sd <= 190) return 'high';
  if (sd <= 280) return 'medium';
  return 'low';
}

/** The data-only estimate for the window ending `asOf`, or undefined if there isn't enough data. */
export function observedTdee(inputs: TdeeInputs): ObservedEstimate | undefined {
  const config = { ...DEFAULT_TDEE_CONFIG, ...inputs.config };
  const { asOf } = inputs;
  const weighIns = cleanWeighIns(inputs.weighIns);
  const days = inputs.days;
  const tagsByDate = new Map(inputs.days.map((d) => [d.date, d.tags ?? []]));

  const periods = choosePeriods(asOf, inputs.phaseStarts ?? [], config.windowDays, config.settleDays)
    .map((p) => estimatePeriod(p, days, weighIns, tagsByDate, config.energyPerKg))
    .filter((p): p is PeriodDiagnostics => p !== undefined);
  if (periods.length === 0) return undefined;

  // Combine periods: inverse-variance weighted average.
  let sumW = 0, sumWK = 0, sumWRate = 0, sumWIntake = 0;
  for (const p of periods) {
    const w = 1 / p.sd ** 2;
    sumW += w;
    sumWK += w * p.kcal;
    sumWRate += w * p.slope;
    sumWIntake += w * p.intakeMean;
  }
  return {
    kcal: sumWK / sumW,
    sd: Math.sqrt(1 / sumW),
    intakeMean: sumWIntake / sumW,
    rateKgPerWeek: (sumWRate / sumW) * 7,
    completeDays: periods.reduce((s, p) => s + p.completeDays, 0),
    weighIns: periods.reduce((s, p) => s + p.weighIns, 0),
    periods,
  };
}

/** How far the current period is from the minimum data `estimatePeriod` needs. */
function dataProgress(inputs: TdeeInputs, { windowDays, settleDays }: TdeeConfig): DataProgress {
  const { asOf } = inputs;
  const lastChange = (inputs.phaseStarts ?? []).filter((p) => p <= asOf).sort().pop();
  let countsFrom = addDays(asOf, -(windowDays - 1));
  let settlingSince: ISODate | undefined;
  if (lastChange !== undefined && addDays(lastChange, settleDays) > countsFrom) {
    countsFrom = addDays(lastChange, settleDays);
    if (settleDays > 0) settlingSince = lastChange;
  }
  const weights = cleanWeighIns(inputs.weighIns).filter((w) => w.date >= countsFrom && w.date <= asOf);
  const first = weights[0]?.date;
  const spanDays = first === undefined ? 0 : daysBetween(first, weights[weights.length - 1]!.date);
  let spanReachedOn: ISODate | undefined;
  if (first !== undefined && spanDays < MIN_WEIGH_IN_SPAN_DAYS) {
    const target = addDays(first, MIN_WEIGH_IN_SPAN_DAYS);
    spanReachedOn = target > asOf ? target : asOf;
  }
  return {
    countsFrom,
    settlingSince,
    completeDays: usableDays(inputs.days, countsFrom, asOf).length,
    completeDaysNeeded: MIN_COMPLETE_DAYS,
    weighIns: weights.length,
    weighInsNeeded: MIN_WEIGH_INS,
    spanDays,
    spanDaysNeeded: MIN_WEIGH_IN_SPAN_DAYS,
    spanReachedOn,
  };
}

/** The full estimate: formula blended with your data, with a range and confidence. */
export function estimateTdee(inputs: TdeeInputs): TdeeEstimate {
  const config = { ...DEFAULT_TDEE_CONFIG, ...inputs.config };
  const { asOf, formulaKcal, formulaSd } = inputs;
  const notes: string[] = [];
  const observed = observedTdee(inputs);

  let kcal: number;
  let sd: number;
  let dataWeight: number;
  let progress: DataProgress | undefined;

  if (!observed) {
    kcal = formulaKcal;
    sd = formulaSd;
    dataWeight = 0;
    progress = dataProgress(inputs, config);
    notes.push('Your own data isn\'t being used yet, so this is the formula estimate.');
  } else {
    // The formula's uncertainty grows (quadratically) with the complete days actually used
    // in the data estimate, so data eases in gently at first and the formula fades to
    // almost nothing once there are a few weeks of usable data.
    const fadedFormulaSd = formulaSd * (1 + (observed.completeDays / config.formulaFadeDays) ** 2);
    const wFormula = 1 / fadedFormulaSd ** 2;
    const wData = 1 / observed.sd ** 2;
    dataWeight = wData / (wFormula + wData);
    kcal = (wFormula * formulaKcal + wData * observed.kcal) / (wFormula + wData);
    sd = Math.sqrt(1 / (wFormula + wData));
    if (observed.completeDays < 10) notes.push('Only a few complete days in the window. Mark finished days complete.');
    if (observed.weighIns < 10) notes.push('Only a few weigh-ins in the window. Daily morning weigh-ins tighten the range.');
    if (observed.periods.length > 1) notes.push('Your goal changed recently, so the periods before and after are measured separately.');
  }

  return {
    asOf,
    kcal,
    sd,
    low: kcal - Z80 * sd,
    high: kcal + Z80 * sd,
    // The formula alone is always low confidence, however its SD is set.
    confidence: observed ? confidenceFor(sd) : 'low',
    dataWeight,
    formula: { kcal: formulaKcal, sd: formulaSd },
    observed,
    progress,
    notes,
  };
}

/**
 * Estimates for every day in a range, for the "maintenance over time" chart.
 * `formulaFor(date)` supplies the formula estimate for that date (it depends on weight).
 */
export function estimateHistory(
  base: Omit<TdeeInputs, 'asOf' | 'formulaKcal' | 'formulaSd'>,
  from: ISODate,
  to: ISODate,
  formulaFor: (date: ISODate) => { kcal: number; sd: number },
): TdeeEstimate[] {
  const out: TdeeEstimate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const f = formulaFor(d);
    out.push(estimateTdee({ ...base, asOf: d, formulaKcal: f.kcal, formulaSd: f.sd }));
  }
  return out;
}
