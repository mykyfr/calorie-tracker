/**
 * Weigh-ins: enter today's weight, see the smoothed trend, and the history.
 * (Trend vs raw chart: stage 4.)
 */
import { useState } from 'preact/hooks';
import { addDays, formatShortUK, type ISODate } from '../core/dates';
import { computeTrend, trendOn } from '../core/trend';
import { formatWeight, formatWeightChange } from '../core/units';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Settings, WeighIn } from '../data/types';
import { useLive } from '../hooks';
import { Card, Explainer, UKDateField } from '../ui/components';
import { WeightField } from '../ui/WeightField';

export function Weight(props: { today: ISODate; settings: Settings }) {
  const { today, settings } = props;
  const unit = settings.weightUnit;
  const all = useLive(() => db.weighIns.orderBy('date').toArray(), [], [] as WeighIn[]);
  const trend = computeTrend(all);
  const todays = all.find((w) => w.date === today);
  const [editing, setEditing] = useState<ISODate | undefined>(undefined);

  const latest = trend[trend.length - 1];
  const weekAgo = trendOn(trend, addDays(today, -7));
  const showForm = !todays || editing === today;

  return (
    <main class="page">
      <h1>Weight</h1>

      {showForm ? (
        <WeighInForm date={today} unit={unit} initialKg={todays?.kg} onDone={() => setEditing(undefined)} title="Today's weigh-in" />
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
            {[...trend].reverse().slice(0, 60).map((p) => (
              <tr onClick={() => setEditing(p.date)}>
                <td>{formatShortUK(p.date)}</td>
                <td class="num">{formatWeight(p.raw, unit)}</td>
                <td class="num muted">{formatWeight(p.trend, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
  onDone: () => void;
}) {
  const [kg, setKg] = useState(NaN);
  const [error, setError] = useState('');
  async function save(e: Event) {
    e.preventDefault();
    try {
      const now = new Date();
      await repo.saveWeighIn({
        date: props.date,
        kg,
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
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
