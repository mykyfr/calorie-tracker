/**
 * Maintenance estimate and target. (Charts and weekly summaries: stage 4.)
 */
import type { ISODate } from '../core/dates';
import { formatWeight, formatWeightChange } from '../core/units';
import { db } from '../data/db';
import { computeSnapshot } from '../data/estimate';
import type { Settings } from '../data/types';
import { useLive } from '../hooks';
import { Card, Explainer } from '../ui/components';
import { kcal } from '../ui/format';

const GOAL_TEXT = { gain: 'Gain', lose: 'Lose', maintain: 'Maintain' };

export function Insights(props: { today: ISODate; settings: Settings }) {
  const { today, settings } = props;
  const snap = useLive(() => computeSnapshot(db, today, settings), [today, settings], undefined);
  if (!snap) return <main class="page"><h1>Insights</h1></main>;
  const { estimate: e, target, goal } = snap;
  const unit = settings.weightUnit;

  return (
    <main class="page">
      <h1>Insights</h1>
      <Card class="highlight">
        <div class="muted">Estimated maintenance</div>
        <div class="big">{kcal(e.kcal)} kcal/day</div>
        <div>
          80% range: {kcal(e.low)}–{kcal(e.high)} · <span class={`conf ${e.confidence}`}>{e.confidence} confidence</span>
        </div>
        <div class="bar-split" aria-label="Share of estimate from your data">
          <div style={{ width: `${Math.round(e.dataWeight * 100)}%` }} />
        </div>
        <div class="muted">
          {Math.round(e.dataWeight * 100)}% from your data, {100 - Math.round(e.dataWeight * 100)}% from the starting
          formula ({kcal(e.formula.kcal)})
        </div>
        {e.notes.map((n) => <p class="muted">{n}</p>)}
      </Card>

      {goal && target && (
        <Card>
          <div class="muted">
            Goal: {GOAL_TEXT[goal.type]}
            {goal.type !== 'maintain' && ` ${goal.weeklyRateKg} kg/week`}
          </div>
          <div class="big">{kcal(target.kcal)} kcal/day</div>
          <div class="muted">
            {target.dailyDelta === 0 ? 'Maintenance' : `${target.dailyDelta > 0 ? '+' : '−'}${kcal(Math.abs(target.dailyDelta))} kcal/day vs maintenance`}
            {target.proteinG ? ` · protein ${Math.round(target.proteinG)} g` : ''}
          </div>
          {target.warnings.map((w) => <p class={`warning ${w.level}`}>{w.message}</p>)}
        </Card>
      )}

      {e.observed && (
        <Card>
          <h2>From your data</h2>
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
