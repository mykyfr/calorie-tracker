/** Every nutrient for one day, with % of your personal UK target where there is one. */
import { ageOn, formatUK, type ISODate } from '../core/dates';
import { personalTargets } from '../core/drv';
import { NUTRIENTS, sumNutrients, toDisplay, type NutrientGroup } from '../core/nutrients';
import { computeTrend, trendOn } from '../core/trend';
import type { Settings } from '../data/types';
import { navigate } from '../router';
import { db } from '../data/db';
import type { LogEntry } from '../data/types';
import { useLive } from '../hooks';
import { Card, Explainer, Header } from '../ui/components';
import { nutrientName } from './NutrientReport';
import { fmtNutrient } from '../ui/format';

const GROUPS: [NutrientGroup, string][] = [
  ['main', 'Energy and macros'],
  ['detail', 'Fats, sugars, fibre and salt'],
  ['vitamin', 'Vitamins'],
  ['mineral', 'Minerals'],
  ['other', 'Other'],
];

export function Nutrition(props: { date: ISODate; settings: Settings }) {
  const entries = useLive(() => db.entries.where('date').equals(props.date).toArray(), [props.date], [] as LogEntry[]);
  const weightKg = useLive(async () => trendOn(computeTrend(await db.weighIns.toArray()), props.date), [props.date], undefined);
  const total = entries.length;
  const profile = props.settings.profile;
  const day = sumNutrients(entries.map((e) => e.nutrients));
  const targets = profile
    ? personalTargets({ sex: profile.sex, age: ageOn(profile.birthDate, props.date), weightKg: weightKg ?? profile.startWeightKg,
        kcalPerDay: day.kcal, proteinPerDay: day.protein })
    : {};

  return (
    <main class="page">
      <Header title={`Nutrition ${formatUK(props.date)}`} back />
      <button class="btn block" onClick={() => navigate('nutrients')}>See the last 7 days, and what to focus on →</button>
      <Explainer title="How to read this">
        <p>
          % is of your personal UK daily target, or the limit for salt, saturated fat, caffeine and alcohol. Green
          means met, amber nearly, red well short (or over a limit).
        </p>
        <p>
          Totals only include items whose data lists that nutrient. "3/5" means 3 of the day's 5 items had a value. The
          others still contain some, so the real total is higher: "≥40%" means at least 40%, and it isn't marked red.
          The 7-day view estimates the missing part, and one day doesn't say much anyway.
        </p>
      </Explainer>
      {GROUPS.map(([group, title]) => {
        const rows = NUTRIENTS.filter((n) => n.group === group)
          .map((n) => {
            const withValue = entries.filter((e) => e.nutrients[n.id] !== undefined);
            const sum = withValue.reduce((s, e) => s + (e.nutrients[n.id] ?? 0), 0);
            return { n, sum, count: withValue.length };
          })
          .filter((r) => group === 'main' || r.count > 0);
        if (rows.length === 0) return null;
        return (
          <Card>
            <h2>{title}</h2>
            <table class="nutri-table cols">
              <tbody>
                {rows.map(({ n, sum, count }) => {
                  const t = (targets as Record<string, { amount: number } | undefined>)[n.id];
                  const pct = t ? (toDisplay(n.id, sum) / t.amount) * 100 : undefined;
                  const isLimit = (t as { kind?: string } | undefined)?.kind === 'max';
                  // Some items didn't list it: the total is a minimum, so only judge what that can show
                  // (met already, or over a limit already). Missing isn't zero.
                  const partial = count < total;
                  const cls = pct === undefined ? '' : isLimit ? (pct > 100 ? 'bad' : '') : pct >= 100 ? 'good' : partial ? 'partial' : pct >= 66.7 ? 'warn' : 'bad';
                  return (
                    <tr>
                      <td>{nutrientName(n.id)}</td>
                      <td class="num">{count ? fmtNutrient(n.id, sum) : '–'}</td>
                      <td class={`num pct ${cls}`}>{pct !== undefined && count ? `${partial && !(pct >= 100) ? '≥' : ''}${Math.round(pct)}%` : ''}</td>
                      <td class="num muted">{count < total ? `${count}/${total}` : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        );
      })}
      {entries.length > 0 && !entries.some((e) => Object.keys(e.nutrients).some((k) => !['kcal', 'protein', 'carbs', 'fat'].includes(k))) && (
        <p class="muted center-text">
          No vitamin or mineral data yet. Foods from the UK food database, and AI estimates, include it.
        </p>
      )}
    </main>
  );
}
