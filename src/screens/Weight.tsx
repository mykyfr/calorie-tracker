/**
 * Weigh-ins: enter today's weight, see the smoothed trend (chart and numbers), and the history.
 */
import { useState } from 'preact/hooks';
import { addDays, formatShortUK, type ISODate } from '../core/dates';
import { computeTrend, trendOn } from '../core/trend';
import { formatWeight, formatWeightChange } from '../core/units';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Settings, WeighIn } from '../data/types';
import { useLive } from '../hooks';
import { Card, Explainer, Segmented, UKDateField } from '../ui/components';
import { TimeChart } from '../ui/Chart';
import { COLORS, RANGE_OPTIONS, type RangeDays } from './Insights';
import { formatShortUK as fmtShort } from '../core/dates';
import { WeightField } from '../ui/WeightField';

export function Weight(props: { today: ISODate; settings: Settings }) {
  const { today, settings } = props;
  const unit = settings.weightUnit;
  const all = useLive(() => db.weighIns.orderBy('date').toArray(), [], [] as WeighIn[]);
  const trend = computeTrend(all);
  const todays = all.find((w) => w.date === today);
  const [editing, setEditing] = useState<ISODate | undefined>(undefined);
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

      {editing && editing !== today && (
        <WeighInForm date={editing} unit={unit} initialKg={all.find((w) => w.date === editing)?.kg}
          expectedKg={trendOn(trend, addDays(editing, -1)) ?? trend.find((p) => p.date > editing)?.trend}
          onDone={() => setEditing(undefined)} title={`Weigh-in ${formatShortUK(editing)}`} allowDelete />
      )}

      <Card>
        <h2>History</h2>
        {trend.length === 0 && <p class="muted">No weigh-ins yet.</p>}
        <AddPastWeighIn today={today} onPick={setEditing} />
        <table class="weigh-table">
          <thead>
            <tr><th>Date</th><th class="num">Scale</th><th class="num">Trend</th></tr>
          </thead>
          <tbody>
            {[...trend].reverse().slice(0, showAll ? undefined : 14).map((p) => (
              <tr onClick={() => setEditing(p.date)}>
                <td>{formatShortUK(p.date)}</td>
                <td class="num">{formatWeight(p.raw, unit)}</td>
                <td class="num muted">{formatWeight(p.trend, unit)}</td>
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
  onDone: () => void;
}) {
  const [kg, setKg] = useState(NaN);
  const [error, setError] = useState('');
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
      props.onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form class="card" onSubmit={save}>
      <h2>{props.title}</h2>
      <WeightField key={props.date + props.unit} label="Weight" unit={props.unit} initialKg={props.initialKg} onChange={setKg} />
      {error && <p class="warning danger">{error}</p>}
      <div class="btn-row">
        <button class="btn primary" type="submit" disabled={!(kg > 20)}>Save</button>
        {props.allowDelete && props.initialKg !== undefined && (
          <button class="btn danger" type="button" onClick={async () => { await repo.deleteWeighIn(props.date); props.onDone(); }}>
            Delete
          </button>
        )}
        {props.initialKg !== undefined && <button class="btn ghost" type="button" onClick={props.onDone}>Cancel</button>}
      </div>
    </form>
  );
}

function AddPastWeighIn(props: { today: ISODate; onPick: (d: ISODate) => void }) {
  return <UKDateField label="Add or edit another day" value="" max={props.today} onChange={props.onPick} submitLabel="Open" />;
}
