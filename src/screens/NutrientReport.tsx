/**
 * Vitamins and minerals over the last 7, 14 or 28 days: daily averages against your
 * personal UK targets, what to focus on, where each nutrient came from, and food tips.
 * The maths is in core/nutrientReport.ts; the targets in core/drv.ts.
 */
import { useState } from 'preact/hooks';
import { addDays, ageOn, formatShortUK, type ISODate } from '../core/dates';
import { FOOD_SOURCES, personalTargets } from '../core/drv';
import { nutrientReport, type NutrientLine, type ReportDay, type Status } from '../core/nutrientReport';
import { NUTRIENT_BY_ID, NUTRIENTS, sumNutrients, type NutrientGroup } from '../core/nutrients';
import { computeTrend, trendOn } from '../core/trend';
import { db } from '../data/db';
import type { Settings } from '../data/types';
import { useLive } from '../hooks';
import { navigate } from '../router';
import { Card, Explainer, Header, Segmented } from '../ui/components';

type Period = '7' | '14' | '28';

const STATUS_TEXT: Record<Status, { icon: string; text: string; cls: string }> = {
  low: { icon: '▼', text: 'Low', cls: 'bad' },
  under: { icon: '▽', text: 'A bit under', cls: 'warn' },
  ok: { icon: '✓', text: 'Met', cls: 'good' },
  over: { icon: '▲', text: 'Over limit', cls: 'bad' },
  unknown: { icon: '?', text: 'Not enough data', cls: 'muted' },
};

/** Loads the days, works out the targets and runs the report. Shared with the Insights card. */
export function useNutrientReport(today: ISODate, settings: Settings, days: number) {
  const from = addDays(today, -(days - 1));
  return useLive(async () => {
    const profile = settings.profile;
    if (!profile) return undefined;
    const [entries, records, weighIns] = await Promise.all([
      db.entries.where('date').between(from, today, true, true).toArray(),
      db.days.where('date').between(from, today, true, true).toArray(),
      db.weighIns.toArray(),
    ]);
    const complete = new Set(records.filter((r) => r.complete).map((r) => r.date));
    const byDate = new Map<ISODate, ReportDay>();
    for (const e of entries) {
      const d = byDate.get(e.date) ?? { date: e.date, complete: complete.has(e.date), entries: [] };
      d.entries.push({ name: e.name, nutrients: e.nutrients });
      byDate.set(e.date, d);
    }
    const reportDays = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    // Average energy and protein of the days used, for the targets that scale with them.
    const used = reportDays.filter((d) => d.complete).length ? reportDays.filter((d) => d.complete) : reportDays;
    const totals = used.map((d) => sumNutrients(d.entries.map((e) => e.nutrients)));
    const avg = (k: 'kcal' | 'protein') => (totals.length ? totals.reduce((s, t) => s + (t[k] ?? 0), 0) / totals.length : undefined);
    const weightKg = trendOn(computeTrend(weighIns), today) ?? profile.startWeightKg;
    const targets = personalTargets({
      sex: profile.sex,
      age: ageOn(profile.birthDate, today),
      weightKg,
      kcalPerDay: avg('kcal'),
      proteinPerDay: avg('protein'),
    });
    return { report: nutrientReport(reportDays, targets), sex: profile.sex, age: ageOn(profile.birthDate, today) };
  }, [from, today, settings], undefined);
}

const fmt = (v: number) =>
  Number.isInteger(v) || v >= 100 ? Math.round(v).toLocaleString('en-GB') : v >= 10 ? v.toFixed(1) : String(+v.toFixed(2));

/** "of which saturates" -> "Saturated fat" etc. */
export function nutrientName(id: NutrientLine['id']): string {
  if (id === 'saturatedFat') return 'Saturated fat';
  const label = NUTRIENT_BY_ID[id].label.replace(/^of which /, '');
  return label[0]!.toUpperCase() + label.slice(1);
}

/** "85%", or "~85%" when part of it is estimated. */
const pct = (l: NutrientLine) => `${l.estimated ? '~' : ''}${Math.round(l.ratio * 100)}%`;

/** Below this share of calories with data, a nutrient is listed under "no data yet" instead of getting a row. */
const NO_DATA = 0.05;

export function NutrientBar(props: { line: NutrientLine }) {
  const { line } = props;
  const s = STATUS_TEXT[line.status];
  // Bars run to 150% of the target, with a mark at 100%.
  const width = Math.min(150, line.ratio * 100) / 1.5;
  return (
    <div class="nbar" aria-hidden="true">
      {line.status !== 'unknown' && <div class={`nbar-fill ${s.cls}`} style={{ width: `${width}%` }} />}
      <div class="nbar-mark" />
    </div>
  );
}

function Row(props: { line: NutrientLine }) {
  const { line } = props;
  const def = NUTRIENT_BY_ID[line.id];
  const s = STATUS_TEXT[line.status];
  const isMax = line.target.kind === 'max';
  return (
    <details class="nrow">
      <summary>
        <span class="nrow-name">{nutrientName(line.id)}</span>
        <NutrientBar line={line} />
        <span class={`nrow-status ${s.cls}`}>
          {line.status === 'unknown' ? 'too little data' : <>{pct(line)} <span aria-hidden="true">{s.icon}</span></>}
          <span class="sr-only"> {s.text}</span>
        </span>
      </summary>
      <div class="nrow-body">
        <p>
          <strong>{s.text}.</strong> {line.estimated && line.status !== 'unknown' ? 'About' : 'Average'} {fmt(line.status === 'unknown' ? line.recorded : line.average)}{' '}
          {def.displayUnit} a day. {isMax ? 'Limit' : 'Target'} {fmt(line.target.amount)} {def.displayUnit}: {line.target.basis}.
        </p>
        {line.estimated && (
          <p class="muted">
            {Math.round(line.coverage * 100)}% of what you ate (by calories) listed it, giving {fmt(line.recorded)}{' '}
            {def.displayUnit} a day for certain.{' '}
            {line.status === 'unknown'
              ? 'That is too little to judge: the rest could have plenty or none.'
              : 'The rest is estimated at the same rate per calorie, because food with nothing listed still has some.'}
          </p>
        )}
        {line.status !== 'unknown' && (
          <p class="muted">{isMax ? 'Under the limit' : 'Met'} on {line.daysMet} of {line.days} day{line.days === 1 ? '' : 's'}{line.estimated ? ' (estimated)' : ''}.</p>
        )}
        {line.sources.length > 0 && (
          <p class="muted">From: {line.sources.map((x) => `${x.name} ${Math.round(x.share * 100)}%`).join(', ')}.</p>
        )}
        {FOOD_SOURCES[line.id] && <p class="muted">{isMax ? 'Usually from' : 'Good sources'}: {FOOD_SOURCES[line.id]}.</p>}
      </div>
    </details>
  );
}

const SECTIONS: [string, (g: NutrientGroup, id: string) => boolean][] = [
  ['Vitamins', (g) => g === 'vitamin'],
  ['Minerals', (g) => g === 'mineral'],
  ['Fibre and limits', (_g, id) => ['fibre', 'salt', 'saturatedFat', 'caffeine', 'alcohol'].includes(id)],
];

export function NutrientReport(props: { today: ISODate; settings: Settings }) {
  const [period, setPeriod] = useState<Period>('7');
  const data = useNutrientReport(props.today, props.settings, Number(period));
  const r = data?.report;
  const order = new Map(NUTRIENTS.map((n, i) => [n.id, i]));

  return (
    <main class="page">
      <Header title="Vitamins and minerals" back />
      <Segmented options={[{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '28', label: '28 days' }]} value={period} onChange={setPeriod} />
      {r && r.days.length === 0 && (
        <Card><p>Nothing logged in the last {period} days yet.</p></Card>
      )}
      {r && r.days.length > 0 && (
        <>
          <p class="muted">
            Daily averages over {r.days.length} {r.usedIncompleteDays ? 'logged (not yet complete)' : 'complete'} day{r.days.length === 1 ? '' : 's'}{' '}
            ({formatShortUK(r.days[0]!.date)} to {formatShortUK(r.days[r.days.length - 1]!.date)}), against UK targets for{' '}
            {data!.sex === 'male' ? 'men' : 'women'} your age. Tap a row for details.
          </p>

          <Card class="highlight">
            <h2>Focus on</h2>
            {r.focus.length === 0 && <p>Nothing is low among the nutrients with enough data. Nice.</p>}
            {r.focus.map((l) => (
              <div class="focus-item">
                <strong>{nutrientName(l.id)}</strong>{' '}
                <span class="muted">
                  {pct(l)} of target ({l.estimated ? 'about ' : ''}{fmt(l.average)} of {fmt(l.target.amount)} {NUTRIENT_BY_ID[l.id].displayUnit})
                </span>
                {FOOD_SOURCES[l.id] && <p class="muted">Try: {FOOD_SOURCES[l.id]}.</p>}
              </div>
            ))}
            {r.over.map((l) => (
              <div class="focus-item">
                <strong>{nutrientName(l.id)}</strong>{' '}
                <span class="muted">{pct(l)} of the daily limit</span>
                {FOOD_SOURCES[l.id] && <p class="muted">Usually from {FOOD_SOURCES[l.id]}.</p>}
              </div>
            ))}
            {r.lines.some((l) => l.status === 'unknown' && l.coverage >= NO_DATA) && (
              <p class="muted">
                Some nutrients don't have enough data to judge yet. Foods from the UK food database, and AI estimates, fill
                these in; branded products usually don't.
              </p>
            )}
          </Card>

          {SECTIONS.map(([title, test]) => {
            const rows = r.lines
              .filter((l) => test(NUTRIENT_BY_ID[l.id].group, l.id))
              .filter((l) => l.coverage >= NO_DATA || l.status === 'over' || (l.average > 0 && l.target.kind === 'max'))
              .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
            return rows.length ? (
              <Card>
                <h2>{title}</h2>
                {rows.map((l) => <Row line={l} />)}
              </Card>
            ) : null;
          })}

          {(() => {
            const none = r.lines.filter((l) => l.coverage < NO_DATA && l.status !== 'over' && !(l.average > 0 && l.target.kind === 'max'));
            return none.length ? (
              <p class="muted">No data yet for: {none.map((l) => nutrientName(l.id)).join(', ')}. Few foods list these.</p>
            ) : null;
          })()}

          <Explainer title="How to read this">
            <p>
              Targets are the UK's Reference Nutrient Intakes: enough for 97.5% of people, so most people need a bit less.
              Being slightly under now and then is fine. Being well under (below about two-thirds) week after week is what's
              worth fixing.
            </p>
            <p>
              Weekly averages matter more than single days: your body stores most vitamins and minerals, some (A, D, B12)
              for months. Thiamin, niacin and B6 targets rise with the calories and protein you eat, so a bulk needs more.
            </p>
            <p>
              The bar runs to 150%, with a line at 100%. For salt, saturated fat, caffeine and alcohol it shows how close you
              are to the daily limit. More isn't always better: very high intakes, usually from supplements, can be harmful.
            </p>
            <p>
              <strong>Foods without vitamin data.</strong> Plenty of foods only list calories and macros (most labels, quick
              entries, foods you left blank). Those still contain vitamins, so they aren't counted as zero: that share of
              your food is estimated at the same rate per calorie as the food that did list it, and shown as "~" or
              "about". Anything already met from the listed food alone counts as met. If less than half of what you ate
              listed a nutrient, it says "too little data" instead of guessing.
            </p>
            <p>
              The estimate is weaker when the unlisted food is very different from the rest (say a big protein shake on
              mostly fruit-and-veg days). Foods from the UK food database list nearly everything, and "Ask an AI" on a food
              can fill in its vitamins.
            </p>
            <p>Taking a supplement? Add it as a food (e.g. "Multivitamin", 1 tablet) with the label's amounts, and log it.</p>
          </Explainer>
        </>
      )}
    </main>
  );
}

/** Small summary for the Insights screen. */
export function NutrientSummaryCard(props: { today: ISODate; settings: Settings }) {
  const data = useNutrientReport(props.today, props.settings, 7);
  const r = data?.report;
  if (!r || r.days.length === 0) return null;
  return (
    <Card>
      <h2>Vitamins and minerals, last 7 days</h2>
      {r.focus.length === 0 && r.over.length === 0 && <p class="muted">Nothing low among the nutrients with enough data.</p>}
      {[...r.focus, ...r.over].map((l) => (
        <div class="nrow-summary">
          <span class="nrow-name">{nutrientName(l.id)}</span>
          <NutrientBar line={l} />
          <span class={`nrow-status ${STATUS_TEXT[l.status].cls}`}>
            {pct(l)} <span aria-hidden="true">{STATUS_TEXT[l.status].icon}</span>
            <span class="sr-only"> {STATUS_TEXT[l.status].text}</span>
          </span>
        </div>
      ))}
      <button class="btn block" onClick={() => navigate('nutrients')}>See all vitamins and minerals</button>
    </Card>
  );
}
