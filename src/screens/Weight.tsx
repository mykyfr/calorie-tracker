/**
 * Weigh-ins: enter today's weight, see the smoothed trend (chart and numbers), and the history.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, daysBetween, formatShortUK, type ISODate } from '../core/dates';
import { goalEta } from '../core/goals';
import type { TrendPoint } from '../core/trend';
import { computeTrend, trendOn } from '../core/trend';
import { formatWeight, formatWeightChange } from '../core/units';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Settings, WeighIn } from '../data/types';
import { useLive } from '../hooks';
import { Card, Explainer, Progress, Segmented, UKDateField } from '../ui/components';
import { TimeChart } from '../ui/Chart';
import { COLORS, RANGE_OPTIONS, type RangeDays } from './Insights';
import { formatShortUK as fmtShort } from '../core/dates';
import { WeightField } from '../ui/WeightField';
import { navigate, useLeaveGuard } from '../router';

export function Weight(props: { today: ISODate; settings: Settings }) {
  const { today, settings } = props;
  const unit = settings.weightUnit;
  const all = useLive(() => db.weighIns.orderBy('date').toArray(), [], [] as WeighIn[]);
  const trend = computeTrend(all);
  const todays = all.find((w) => w.date === today);
  const [editing, setEditing] = useState<ISODate | undefined>(undefined);
  /** A day picked from the history list (or the date box), edited right there. */
  const [picked, setPicked] = useState<ISODate | undefined>(undefined);
  const [range, setRange] = useState<RangeDays>('30');
  const [showAll, setShowAll] = useState(false);
  const rangeStart = addDays(today, -(Number(range) - 1));
  const chartFrom = all[0] && all[0].date > rangeStart ? all[0].date : rangeStart;
  const fmt = (v: number) => formatWeight(v, unit);

  const latest = trend[trend.length - 1];
  const weekAgo = trendOn(trend, addDays(today, -7));
  const showForm = !todays || editing === today;

  return (
    <main class="page">
      <h1>Weight</h1>

      {showForm ? (
        <WeighInForm date={today} unit={unit} initialKg={todays?.kg} expectedKg={trendOn(trend, addDays(today, -1))} isToday
          onDone={() => setEditing(undefined)} title="Today's weigh-in" />
      ) : (
        <Card>
          <div class="muted">Today ({formatShortUK(today)})</div>
          <div class="big">{formatWeight(todays!.kg, unit)}</div>
          <button class="link" onClick={() => setEditing(today)}>Change</button>
        </Card>
      )}

      {latest && (
        <Card class="highlight">
          <div class="muted">Trend weight</div>
          <div class="big">{formatWeight(latest.trend, unit)}</div>
          {weekAgo !== undefined && (
            <div>{formatWeightChange(latest.trend - weekAgo, unit)} over the last 7 days</div>
          )}
        </Card>
      )}

      <GoalWeightCard today={today} settings={settings} trend={trend} />

      {trend.length >= 2 && (
        <Card>
          <h2>Trend vs scale</h2>
          <Segmented options={RANGE_OPTIONS} value={range} onChange={setRange} />
          <TimeChart
            title="Trend weight vs scale weight"
            from={chartFrom}
            to={today}
            format={fmt}
            axisFormat={(v) => (unit === 'kg' ? v.toFixed(1) : fmt(v).replace(/ lb$/, ''))}
            layers={[
              { kind: 'dots', id: 'raw', label: 'Scale', color: COLORS.grey, points: trend.map((p) => ({ date: p.date, value: p.raw })) },
              { kind: 'line', id: 'trend', label: 'Trend', color: COLORS.blue, points: trend.map((p) => ({ date: p.date, value: p.trend })) },
            ]}
          />
          {latest && <p class="muted">Latest: scale {fmt(latest.raw)}, trend {fmt(latest.trend)} ({fmtShort(latest.date)}).</p>}
        </Card>
      )}

      <Explainer title="Why the trend matters more than today's number">
        <p>
          Your scale weight can swing 0.5–1.5 kg from one day to the next because of water, salt, carbs (stored carbs
          hold about 3 g of water per gram), food still in your gut, and muscle soreness after training. None of that is
          fat or muscle.
        </p>
        <p>
          Real tissue changes slowly. A 300 kcal/day surplus adds roughly 0.25–0.3 kg a <em>week</em>. The trend
          smooths the noise away by moving 10% of the way towards each new reading. One high day barely moves it, but a
          real change shows up within a week or two.
        </p>
        <p>
          <strong>For best results</strong>, weigh yourself every morning after the toilet, before eating or drinking,
          in the same clothing. Missed days are fine.
        </p>
      </Explainer>

      <Card>
        <h2>History</h2>
        {trend.length === 0 && <p class="muted">No weigh-ins yet.</p>}
        <AddPastWeighIn today={today} onPick={setPicked} />
        {/* Opens here, next to the list, so it's in view when a day is tapped. */}
        {picked && (
          <WeighInForm key={picked} date={picked} unit={unit} initialKg={all.find((w) => w.date === picked)?.kg}
            expectedKg={trendOn(trend, addDays(picked, -1)) ?? trend.find((p) => p.date > picked)?.trend}
            isToday={picked === today}
            onDone={() => setPicked(undefined)} title={`Weigh-in ${formatShortUK(picked)}`} allowDelete inline />
        )}
        {trend.length > 0 && <p class="muted small-note">Tap a day to change or delete it.</p>}
        <table class="weigh-table">
          <thead>
            <tr><th>Date</th><th class="num">Scale</th><th class="num">Trend</th><th aria-hidden="true"></th></tr>
          </thead>
          <tbody>
            {[...trend].reverse().slice(0, showAll ? undefined : 14).map((p) => (
              <tr onClick={() => setPicked(p.date)} class={p.date === picked ? 'on' : undefined}>
                <td>{formatShortUK(p.date)}</td>
                <td class="num">{formatWeight(p.raw, unit)}</td>
                <td class="num muted">{formatWeight(p.trend, unit)}</td>
                <td class="row-go" aria-hidden="true">›</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showAll && trend.length > 14 && (
          <button class="btn ghost block" onClick={() => setShowAll(true)}>Show all {trend.length} weigh-ins</button>
        )}
      </Card>
    </main>
  );
}

function WeighInForm(props: {
  date: ISODate;
  unit: Settings['weightUnit'];
  initialKg?: number;
  title: string;
  allowDelete?: boolean;
  /** The trend weight around this date, to catch typos like 36.5 for 63.5. */
  expectedKg?: number;
  isToday?: boolean;
  /** Shown inside the history list: framed, and scrolled into view when it opens. */
  inline?: boolean;
  onDone: () => void;
}) {
  const [kg, setKg] = useState(NaN);
  const [error, setError] = useState('');
  const ref = useRef<HTMLFormElement>(null);
  const typed = Number.isFinite(kg) && (props.initialKg === undefined || Math.abs(kg - props.initialKg) >= 0.05);
  const release = useLeaveGuard(typed, 'Leave without saving this weigh-in?');
  useEffect(() => {
    if (props.inline) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);
  async function save(e: Event) {
    e.preventDefault();
    const exp = props.expectedKg;
    if (exp !== undefined && Math.abs(kg - exp) > Math.max(2.5, exp * 0.04) &&
      !confirm(`${formatWeight(kg, props.unit)} is a long way from your trend (${formatWeight(exp, props.unit)}). Save it anyway?`)) return;
    try {
      const now = new Date();
      await repo.saveWeighIn({
        date: props.date,
        kg,
        // The time is only known for today's weigh-in; past days are entered later.
        time: props.isToday ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` : undefined,
      });
      release();
      props.onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form class={props.inline ? 'card inset-form' : 'card'} onSubmit={save} ref={ref}>
      <h2>{props.title}</h2>
      <WeightField key={props.date + props.unit} label="Weight" unit={props.unit} initialKg={props.initialKg} onChange={setKg} />
      {error && <p class="warning danger">{error}</p>}
      <div class="btn-row">
        <button class="btn primary" type="submit" disabled={!(kg > 20)}>Save</button>
        {props.allowDelete && props.initialKg !== undefined && (
          <button class="btn danger" type="button" onClick={async () => {
            if (!confirm(`Delete the weigh-in for ${formatShortUK(props.date)}?`)) return;
            await repo.deleteWeighIn(props.date);
            release();
            props.onDone();
          }}>
            Delete
          </button>
        )}
        {(props.initialKg !== undefined || props.inline) && <button class="btn ghost" type="button" onClick={props.onDone}>Cancel</button>}
      </div>
    </form>
  );
}

function AddPastWeighIn(props: { today: ISODate; onPick: (d: ISODate) => void }) {
  return <UKDateField label="Add or edit another day" value="" max={props.today} onChange={props.onPick} submitLabel="Open" />;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Trend change per week over the last 4 weeks (needs at least 2 weeks of trend). */
export function recentRate(trend: TrendPoint[], today: ISODate): number | undefined {
  const latest = trend[trend.length - 1];
  const first = trend[0];
  if (!latest || !first) return undefined;
  const fromDate = first.date > addDays(today, -28) ? first.date : addDays(today, -28);
  const days = daysBetween(fromDate, latest.date);
  const start = trendOn(trend, fromDate);
  if (days < 14 || start === undefined) return undefined;
  return ((latest.trend - start) / days) * 7;
}

/** Progress towards the goal weight (if one is set), and a rough date. */
export function GoalWeightCard(props: { today: ISODate; settings: Settings; trend?: TrendPoint[]; compact?: boolean }) {
  const { today, settings } = props;
  const goal = useLive(() => repo.goalOn(today), [today], undefined);
  // Without a trend passed in, load every weigh-in so the start weight is the real start.
  const own = useLive(async () => (props.trend ? [] : db.weighIns.orderBy('date').toArray()), [!!props.trend], [] as WeighIn[]);
  const trend = props.trend ?? computeTrend(own);
  const goalKg = settings.goalWeightKg;
  const latest = trend[trend.length - 1];
  const unit = settings.weightUnit;
  if (!goalKg) {
    return props.compact ? null : (
      <button class="btn ghost block" onClick={() => navigate('more', 'profile')}>
        + Set a goal weight, to see your progress and when you'll get there
      </button>
    );
  }
  const current = latest?.trend ?? settings.profile?.startWeightKg;
  if (current === undefined) return null;
  const startKg = trend[0]?.trend ?? settings.profile?.startWeightKg ?? current;
  const plannedSigned = goal && goal.type !== 'maintain' ? goal.weeklyRateKg : undefined;
  const eta = goalEta({ currentKg: current, goalKg, recentRateKg: recentRate(trend, today), plannedRateKg: plannedSigned });
  // Share of the way from your first trend weight to the goal (0–1).
  const frac = goalKg !== startKg ? Math.max(0, Math.min(1, (current - startKg) / (goalKg - startKg))) : 1;
  const when = eta.weeks !== undefined ? addDays(today, Math.round(eta.weeks * 7)) : undefined;
  const [y, m] = when ? when.split('-') : [];

  return (
    <Card>
      <div class="goal-head">
        <span class="muted">Goal weight</span>
        <strong>{formatWeight(goalKg, unit)}</strong>
      </div>
      {eta.reached ? (
        <p>You've reached your goal weight. Nice work. Change it in More → Profile and goal.</p>
      ) : (
        <>
          <Progress value={frac} max={1} label="Progress to goal weight" />
          <div class="goal-ends muted"><span>{formatWeight(startKg, unit)} start</span><span>{Math.round(frac * 100)}% of the way</span></div>
          <p class="goal-line">
            <strong>{formatWeight(Math.abs(eta.toGoKg), unit)}</strong> to {eta.toGoKg > 0 ? 'gain' : 'lose'}
            {when && eta.weeks! <= 260 && (
              <>
                {' '}· about <strong>{Math.round(eta.weeks!)} week{Math.round(eta.weeks!) === 1 ? '' : 's'}</strong>, around{' '}
                {MONTHS[Number(m) - 1]} {y}
              </>
            )}
          </p>
          <p class="muted">
            {eta.basis === 'recent'
              ? `At your trend rate over the last few weeks (${formatWeightChange(eta.rateKgPerWeek!, unit)}/week).`
              : eta.basis === 'planned'
                ? `At your planned ${formatWeight(Math.abs(eta.rateKgPerWeek!), unit)} a week (not enough trend data yet, or it's flat).`
                : "Set a gain or loss goal to see when you'll get there."}
          </p>
        </>
      )}
    </Card>
  );
}
