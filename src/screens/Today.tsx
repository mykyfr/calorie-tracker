/**
 * The diary for one day: totals vs target, meals, complete toggle and day tags.
 */
import { addDays, formatShortUK, formatUK, type ISODate } from '../core/dates';
import { sumNutrients } from '../core/nutrients';
import type { DayTag } from '../core/tdee';
import { db } from '../data/db';
import { computeSnapshot } from '../data/estimate';
import { repo } from '../data/repo';
import type { LogEntry, Settings } from '../data/types';
import { useLive } from '../hooks';
import { navigate } from '../router';
import { Card, Progress } from '../ui/components';
import { backupDue } from '../data/backup';
import { grams, kcal } from '../ui/format';

export const TAG_LABELS: Record<DayTag, string> = {
  'high-salt': 'Salty food',
  'high-carb': 'Lots of carbs',
  refeed: 'Big / cheat meal',
  alcohol: 'Alcohol',
  ill: 'Ill',
  travel: 'Travelling',
};

export function Today(props: { date: ISODate; today: ISODate; settings: Settings }) {
  const { date, today, settings } = props;
  const entries = useLive(() => db.entries.where('date').equals(date).sortBy('createdAt'), [date], [] as LogEntry[]);
  const day = useLive(() => repo.getDay(date), [date], undefined);
  const snapshot = useLive(() => computeSnapshot(db, date, settings), [date, settings], undefined);
  // When looking at today: was yesterday logged but not marked complete?
  const yesterday = addDays(date, -1);
  const yesterdayOpen = useLive(
    async () => {
      if (date !== today) return false;
      const [n, d] = await Promise.all([db.entries.where('date').equals(yesterday).count(), db.days.get(yesterday)]);
      return n > 0 && !d?.complete;
    },
    [date, today],
    false,
  );

  const startedAt = useLive(async () => (await db.goals.orderBy('startDate').first())?.startDate, [], undefined);
  const backup = backupDue(settings, Date.now(), startedAt ? new Date(startedAt + 'T12:00:00').getTime() : undefined);

  const totals = sumNutrients(entries.map((e) => e.nutrients));
  const eaten = totals.kcal ?? 0;
  const target = snapshot?.target;
  const remaining = target ? target.kcal - eaten : undefined;

  const label = date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatShortUK(date);

  return (
    <main class="page">
      <header class="datebar">
        <button class="icon-btn" aria-label="Previous day" onClick={() => navigate('today', addDays(date, -1))}>‹</button>
        <div class="datebar-mid">
          <div class="datebar-title">{label}</div>
          <div class="muted">{formatUK(date)}</div>
        </div>
        <button class="icon-btn" aria-label="Next day" disabled={date >= today} onClick={() => navigate('today', addDays(date, 1))}>›</button>
      </header>
      {date !== today && (
        <button class="btn small ghost center" onClick={() => navigate('today')}>Back to today</button>
      )}

      {date === today && backup.due && (
        <div class="banner">
          <span>
            {backup.daysSince !== undefined ? `It's been ${backup.daysSince} days since your last backup.` : "You haven't backed up yet."}{' '}
            Your data is only on this phone.
          </span>
          <button class="btn small" onClick={() => navigate('more', 'backup')}>Back up now</button>
          <button class="btn small ghost" onClick={() => db.saveSettings({ backupSnoozedUntil: Date.now() + 3 * 86_400_000 })}>
            Remind me in 3 days
          </button>
        </div>
      )}

      {yesterdayOpen && (
        <div class="banner">
          <span>Did you finish logging yesterday?</span>
          <button class="btn small" onClick={() => repo.setComplete(yesterday, true)}>Mark complete</button>
          <button class="btn small ghost" onClick={() => navigate('today', yesterday)}>View</button>
        </div>
      )}

      <Card>
        <div class="summary">
          <div>
            <div class="big">{kcal(eaten)}</div>
            <div class="muted">eaten</div>
          </div>
          <div class="summary-right">
            <div class={`big ${remaining !== undefined && remaining < 0 ? 'over-text' : ''}`}>
              {remaining === undefined ? '–' : kcal(Math.abs(remaining))}
            </div>
            <div class="muted">{remaining !== undefined && remaining < 0 ? 'over target' : 'remaining'}</div>
          </div>
        </div>
        <Progress value={eaten} max={target?.kcal ?? 0} label="Calories eaten vs target" />
        <div class="muted small-gap">
          Target {kcal(target?.kcal)} kcal
          {snapshot && (
            <> · maintenance ≈ {kcal(snapshot.estimate.kcal)} ({snapshot.estimate.confidence} confidence)</>
          )}
        </div>
        <div class="macros">
          <Macro label="Protein" value={totals.protein} target={target?.proteinG} />
          <Macro label="Carbs" value={totals.carbs} />
          <Macro label="Fat" value={totals.fat} />
        </div>
        <button class="link" onClick={() => navigate('nutrition', date)}>Full nutrition, vitamins and minerals →</button>
      </Card>

      {settings.meals.map((meal) => {
        const list = entries.filter((e) => e.meal === meal.id);
        const mealKcal = sumNutrients(list.map((e) => e.nutrients)).kcal ?? 0;
        return (
          <Card class="meal">
            <div class="meal-head">
              <h2>{meal.name}</h2>
              <span class="muted">{list.length ? `${kcal(mealKcal)} kcal` : ''}</span>
              <button class="btn small" aria-label={`Add to ${meal.name}`} onClick={() => navigate('add', date, meal.id)}>
                + Add
              </button>
            </div>
            {list.map((e) => (
              <button class="entry" onClick={() => navigate('entry', e.id!)}>
                <span class="entry-name">
                  {e.name}
                  <span class="muted"> · {describeAmount(e)}</span>
                </span>
                <span class="entry-kcal">{kcal(e.nutrients.kcal ?? 0)}</span>
              </button>
            ))}
            {list.length > 0 && (
              <button class="link" onClick={async () => {
                const name = prompt(`Name this meal so you can add it again in one tap`, `Usual ${meal.name.toLowerCase()}`)?.trim();
                if (name) await repo.saveMeal({ name, items: repo.entriesToItems(list) });
              }}>Save as meal</button>
            )}
          </Card>
        );
      })}

      <Card>
        <button
          class={`btn block ${day?.complete ? 'done' : 'primary'}`}
          onClick={() => {
            if (!day?.complete) {
              const t = target?.kcal;
              if (eaten === 0 && !confirm("Nothing is logged for this day. Mark it complete anyway? (A complete day with nothing logged is left out of the maths.)")) return;
              if (eaten > 0 && t && eaten < 0.5 * t && !confirm(`Only ${kcal(eaten)} kcal logged, under half your target. Is everything logged?`)) return;
              if (t && eaten > 2 * t && !confirm(`${kcal(eaten)} kcal is over double your target. Check for a typo (e.g. 1000 g instead of 100 g). Mark complete?`)) return;
            }
            repo.setComplete(date, !day?.complete);
          }}
        >
          {day?.complete ? '✓ Day complete (tap to undo)' : 'Mark day complete'}
        </button>
        <p class="muted">
          Only mark a day complete once everything you ate is logged. Only complete days count towards your maintenance
          estimate, so half-logged days don't skew it.
        </p>
        <p class="muted">
          On a big day you couldn't log properly (a party, Christmas dinner), a rough quick-add guess and marking it
          complete is better than leaving it out. Leaving out only the big days would make your maintenance look
          lower than it is.
        </p>
        <h3>Anything unusual today?</h3>
        <div class="chips">
          {(Object.keys(TAG_LABELS) as DayTag[]).map((tag) => (
            <button class={`chip${day?.tags.includes(tag) ? ' on' : ''}`} onClick={() => repo.toggleTag(date, tag)}>
              {TAG_LABELS[tag]}
            </button>
          ))}
        </div>
        <p class="muted">These can cause water-weight spikes, so the next morning's weigh-in counts for less.</p>
      </Card>
    </main>
  );
}

function Macro(props: { label: string; value?: number; target?: number }) {
  return (
    <div class="macro">
      <div>
        <strong>{grams(props.value ?? 0)}</strong>
        {props.target ? <span class="muted"> / {Math.round(props.target)} g</span> : <span class="muted"> g</span>}
      </div>
      <div class="muted">{props.label}</div>
      {props.target ? <Progress value={props.value ?? 0} max={props.target} label={`${props.label} vs target`} /> : null}
    </div>
  );
}

export function describeAmount(e: LogEntry): string {
  if (e.unit === 'g') return `${grams(e.amount)} g`;
  if (e.unit === 'serving') return `${+e.amount.toFixed(2)} × ${e.servingLabel ?? 'serving'}`;
  if (e.kind === 'quick') return 'quick add';
  return `${+e.amount.toFixed(2)} portion${e.amount === 1 ? '' : 's'}`;
}
