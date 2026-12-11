/** Every nutrient for one day, with % of UK Reference Intake where there is one. */
import { formatUK, type ISODate } from '../core/dates';
import { NUTRIENTS, toDisplay, type NutrientGroup } from '../core/nutrients';
import { db } from '../data/db';
import type { LogEntry } from '../data/types';
import { useLive } from '../hooks';
import { Card, Header } from '../ui/components';
import { fmtNutrient } from '../ui/format';

const GROUPS: [NutrientGroup, string][] = [
  ['main', 'Energy and macros'],
  ['detail', 'Fats, sugars, fibre and salt'],
  ['vitamin', 'Vitamins'],
  ['mineral', 'Minerals'],
  ['other', 'Other'],
];

export function Nutrition(props: { date: ISODate }) {
  const entries = useLive(() => db.entries.where('date').equals(props.date).toArray(), [props.date], [] as LogEntry[]);
  const total = entries.length;

  return (
    <main class="page">
      <Header title={`Nutrition ${formatUK(props.date)}`} back />
      <p class="muted">
        Totals only include items whose label lists that nutrient. "3/5" means 3 of the day's 5 items had a value,
        so the real total may be higher. % is of the UK adult Reference Intake.
      </p>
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
            <table class="nutri-table">
              <tbody>
                {rows.map(({ n, sum, count }) => {
                  const pct = n.ri ? (toDisplay(n.id, sum) / n.ri) * 100 : undefined;
                  return (
                    <tr>
                      <td>{n.label}</td>
                      <td class="num">{count ? fmtNutrient(n.id, sum) : '–'}</td>
                      <td class="num muted">{pct !== undefined && count ? `${Math.round(pct)}%` : ''}</td>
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
        <p class="muted center-text">No vitamin or mineral data yet. Foods from Open Food Facts (stage 3) often include it.</p>
      )}
    </main>
  );
}
