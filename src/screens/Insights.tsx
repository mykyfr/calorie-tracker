/**
 * Insights: maintenance estimate (now and over time), target, intake vs target,
 * and weekly summaries.
 */
import { useState } from 'preact/hooks';
import { addDays, formatShortUK, formatUK, type ISODate } from '../core/dates';
import type { DataProgress } from '../core/tdee';
import { weeklySummaries } from '../core/summary';
import { formatWeight, formatWeightChange } from '../core/units';
import { db } from '../data/db';
import { computeHistory } from '../data/estimate';
import { NutrientSummaryCard } from './NutrientReport';
import { GoalWeightCard } from './Weight';
import type { Settings } from '../data/types';
import { useLive } from '../hooks';
import { TimeChart } from '../ui/Chart';
import { Card, Explainer, Segmented } from '../ui/components';
import { kcal } from '../ui/format';

const GOAL_TEXT = { gain: 'Gain', lose: 'Lose', maintain: 'Maintain' };
export const COLORS = { blue: '#338ced', orange: '#e76624', grey: '#94a3b8' };
export type RangeDays = '30' | '90' | '365';
export const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
];

/** What's still needed before the estimate uses your own data, and what to do next. */
function ProgressChecklist({ progress: p, today }: { progress: DataProgress; today: ISODate }) {
  if (p.countsFrom > today) {
    return (
      <div class="data-progress">
        <strong>Your data starts counting on {formatShortUK(p.countsFrom)}</strong>
        <p class="muted">
          You set your goal on {formatShortUK(p.settlingSince!)}. The days until then are skipped because water weight
          shifts at first. After that you'll need {p.completeDaysNeeded} complete days and {p.weighInsNeeded} weigh-ins,
          with at least {p.spanDaysNeeded} days between the first and last weigh-in.
        </p>
      </div>
    );
  }
  const daysLeft = Math.max(0, p.completeDaysNeeded - p.completeDays);
  const weighInsLeft = Math.max(0, p.weighInsNeeded - p.weighIns);
  const spanOk = p.spanDays >= p.spanDaysNeeded;
  const item = (done: boolean, text: string) => (
    <li class={done ? 'done' : ''}><span aria-hidden="true">{done ? '✓' : '○'}</span><span>{text}{done ? '' : ' (not yet)'}</span></li>
  );
  const next: string[] = [];
  if (daysLeft > 0) next.push(`Log and complete ${daysLeft} more ${daysLeft === 1 ? 'day' : 'days'}.`);
  if (weighInsLeft > 0) next.push(`Weigh in on ${weighInsLeft} more ${weighInsLeft === 1 ? 'day' : 'days'}.`);
  if (p.spanReachedOn) {
    const when = p.spanReachedOn > today ? `on ${formatShortUK(p.spanReachedOn)} or later` : 'today or later';
    next.push(weighInsLeft > 0 ? `Make sure one of those is ${when}.` : `Weigh in ${when}.`);
  }
  return (
    <div class="data-progress">
      <strong>Before your data is used</strong>
      <ul>
        {item(daysLeft === 0, `Complete days: ${p.completeDays}, need ${p.completeDaysNeeded}`)}
        {item(weighInsLeft === 0, `Weigh-ins: ${p.weighIns}, need ${p.weighInsNeeded}`)}
        {item(spanOk, `Days from first to last weigh-in: ${p.spanDays}, need ${p.spanDaysNeeded}`)}
      </ul>
      <p><strong>Next:</strong> {next.join(' ')}</p>
      <p class="muted">
        Counting from {formatShortUK(p.countsFrom)}.
        {p.settlingSince && ` Earlier days are skipped because water weight shifts after you set a goal (${formatShortUK(p.settlingSince)}).`}
      </p>
    </div>
  );
}

export function Insights(props: { today: ISODate; settings: Settings }) {
  const { today, settings } = props;
  const [range, setRange] = useState<RangeDays>('30');
  const firstDay = useLive(async () => (await db.goals.orderBy('startDate').first())?.startDate ?? today, [today], today);
  const rangeStart = addDays(today, -(Number(range) - 1));
  const from = firstDay > rangeStart ? firstDay : rangeStart;
  // Weekly summaries look back 8 weeks regardless of the chart range.
  const histFrom = from < addDays(today, -56) ? from : addDays(today, -56) < firstDay ? firstDay : addDays(today, -56);
  const hist = useLive(() => computeHistory(db, histFrom, today, settings), [histFrom, today, settings], undefined);
  if (!hist) return <main class="page"><h1>Insights</h1></main>;

  const { snapshots, data } = hist;
  const snap = snapshots[snapshots.length - 1]!;
  const { estimate: e, target, goal } = snap;
  const unit = settings.weightUnit;
  const inChart = snapshots.filter((s) => s.asOf >= from);
  const byDate = new Map(snapshots.map((s) => [s.asOf, s]));
  const weeks = weeklySummaries({
    today,
    weeks: 8,
    days: data.days,
    weighIns: data.weighIns,
    trend: data.trend,
    dayInfo: (d) => {
      const s = byDate.get(d);
      return s && { target: s.target?.kcal, maintenance: s.estimate.kcal };
    },
  }).filter((w) => w.weekEnd >= firstDay);
  const intakeDays = data.days.filter((d) => d.date >= from && d.kcal > 0);

  return (
    <main class="page">
      <h1>Insights</h1>
      <Card class="highlight">
        <div class="muted">Estimated maintenance</div>
        <div class="big">{kcal(e.kcal)} kcal/day</div>
        <div>
          80% range: {kcal(e.low)}–{kcal(e.high)} · <span class={`conf ${e.confidence}`}>{e.confidence} confidence</span>
        </div>
        <div class="bar-split" aria-hidden="true"><div style={{ width: `${Math.round(e.dataWeight * 100)}%` }} /></div>
        <div class="muted">
          {Math.round(e.dataWeight * 100)}% from your data, {100 - Math.round(e.dataWeight * 100)}% from the starting
          formula ({kcal(e.formula.kcal)})
        </div>
        {e.notes.map((n) => <p class="muted">{n}</p>)}
        {e.progress && <ProgressChecklist progress={e.progress} today={today} />}
      </Card>

      {goal && target && (
        <Card>
          <div class="muted">Goal: {GOAL_TEXT[goal.type]}{goal.type !== 'maintain' && ` ${goal.weeklyRateKg} kg/week`}</div>
          <div class="big">{kcal(target.kcal)} kcal/day</div>
          <div class="muted">
            {target.dailyDelta === 0 ? 'Maintenance' : `${target.dailyDelta > 0 ? '+' : '−'}${kcal(Math.abs(target.dailyDelta))} kcal/day vs maintenance`}
            {target.proteinG ? ` · protein ${Math.round(target.proteinG)} g` : ''}
          </div>
          <p class="muted">
            Set from the estimate on {formatShortUK(snap.targetBasisDate!)} ({kcal(snap.targetBasisKcal)}). Your target is
            recalculated every Monday so it doesn't jump around day to day.
          </p>
          {target.warnings.map((w) => <p class={`warning ${w.level}`}>{w.message}</p>)}
        </Card>
      )}

      <GoalWeightCard today={today} settings={settings} compact />

      <Segmented options={RANGE_OPTIONS} value={range} onChange={setRange} />

      <Card>
        <h2>Maintenance estimate over time</h2>
        <TimeChart
          title="Maintenance estimate over time"
          from={from}
          to={today}
          format={(v) => `${kcal(v)} kcal`}
          axisFormat={(v) => kcal(v)}
          layers={[
            { kind: 'band', id: 'range', label: '80% range', color: COLORS.blue, points: inChart.map((s) => ({ date: s.asOf, low: s.estimate.low, high: s.estimate.high })) },
            { kind: 'line', id: 'est', label: 'Estimate', color: COLORS.blue, points: inChart.map((s) => ({ date: s.asOf, value: s.estimate.kcal })) },
          ]}
        />
        <p class="muted">The range narrows as your data builds up. Early on it's mostly the formula.</p>
      </Card>

      <Card>
        <h2>Intake vs target</h2>
        <TimeChart
          title="Daily intake vs target"
          from={from}
          to={today}
          zero
          format={(v) => `${kcal(v)} kcal`}
          axisFormat={(v) => kcal(v)}
          empty="Log some food to see this chart."
          layers={[
            { kind: 'bars', id: 'intake', label: 'Intake', hollowLabel: 'Not complete', color: COLORS.blue,
              points: intakeDays.map((d) => ({ date: d.date, value: d.kcal, hollow: !d.complete })) },
            { kind: 'step', id: 'target', label: 'Target', color: COLORS.orange,
              points: inChart.filter((s) => s.target).map((s) => ({ date: s.asOf, value: s.target!.kcal })) },
          ]}
        />
      </Card>

      <Card>
        <h2>Weekly summary</h2>
        {weeks.map((w) => {
          const diff = w.avgIntake !== undefined && w.avgTarget ? w.avgIntake - w.avgTarget : undefined;
          return (
            <div class="week">
              <div class="week-head">
                <strong>{formatShortUK(w.weekStart).slice(4)} – {formatShortUK(w.weekEnd).slice(4)}</strong>
                <span class="muted">
                  {w.weekEnd === today && w.daysElapsed < 7 ? 'so far · ' : ''}
                  {w.completeDays}/{w.daysElapsed} days complete
                </span>
              </div>
              <div class="week-main">
                <span>
                  <strong>{w.avgIntake !== undefined ? kcal(w.avgIntake) : '–'}</strong> kcal avg
                  {w.avgTarget ? <span class="muted"> · target {kcal(w.avgTarget)}</span> : null}
                </span>
                {diff !== undefined && (
                  <span class={`week-diff ${Math.abs(diff) <= 100 ? 'good' : 'warn'}`}>
                    {diff >= 0 ? '+' : '−'}{kcal(Math.abs(diff))}
                  </span>
                )}
              </div>
              <div class="muted week-sub">
                Trend {w.trendChangeKg !== undefined ? formatWeightChange(w.trendChangeKg, unit) : '–'}
                {w.trendEnd !== undefined ? ` to ${formatWeight(w.trendEnd, unit)}` : ''}
                {w.avgProtein !== undefined ? ` · ${Math.round(w.avgProtein)} g protein` : ''}
                {` · ${w.weighIns} weigh‑in${w.weighIns === 1 ? '' : 's'}`}
              </div>
            </div>
          );
        })}
        {weeks.length === 0 && <p class="muted">Your first week will appear here.</p>}
      </Card>

      <NutrientSummaryCard today={today} settings={settings} />

      {e.observed && (
        <Card>
          <h2>From your data (last {settings.windowDays} days)</h2>
          <table class="nutri-table">
            <tbody>
              <tr><td>Average intake (complete days)</td><td class="num">{kcal(e.observed.intakeMean)} kcal</td></tr>
              <tr><td>Weight change</td><td class="num">{formatWeightChange(e.observed.rateKgPerWeek, unit)}/week</td></tr>
              <tr><td>Complete days used</td><td class="num">{e.observed.completeDays}</td></tr>
              <tr><td>Weigh-ins used</td><td class="num">{e.observed.weighIns}</td></tr>
              <tr><td>Data-only estimate</td><td class="num">{kcal(e.observed.kcal)} ± {kcal(e.observed.sd * 1.28)}</td></tr>
            </tbody>
          </table>
        </Card>
      )}
      <Card>
        <div class="muted">Body weight used</div>
        <div>{formatWeight(snap.weightKg, unit)} {snap.weightFromTrend ? '(trend)' : '(from setup, until you weigh in)'}</div>
        <div class="muted">Tracking since {formatUK(firstDay)}</div>
      </Card>

      <Explainer title="How is this worked out?">
        <p>
          Over the last {settings.windowDays} days: <strong>maintenance = average intake − weight change × {settings.energyPerKg.toLocaleString('en-GB')} kcal per kg</strong>.
          If you ate 2,900 a day and gained 0.25 kg a week, you were about 275 kcal over maintenance, so maintenance is about 2,625.
        </p>
        <p>
          Only days marked complete are used. Weigh-ins after days tagged salty, carb-heavy, alcohol or ill count for
          less. The first {settings.settleDays} days after a goal change are skipped while glycogen and water settle.
        </p>
        <p>
          At first it relies on the Mifflin-St Jeor formula. As complete days build up, your own data takes over
          gradually, usually within 3–4 weeks. The range narrows as data comes in. About ±200 kcal is roughly as
          precise as body-weight data allows.
        </p>
        <p>
          If you consistently under-log (forgotten oil, sauces), the estimate adjusts for that: it's your maintenance
          "in logged calories", which is exactly what your target needs.
        </p>
      </Explainer>
    </main>
  );
}
