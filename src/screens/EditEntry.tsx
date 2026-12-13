/**
 * Edit or delete a diary entry: change amount or meal. Quick-adds (and AI estimates) can
 * change all their numbers, vitamins and minerals included. Food entries can pick up
 * changes made to the food since (e.g. vitamins you added to it later).
 */
import { useState } from 'preact/hooks';
import { db } from '../data/db';
import { gramsFromName, repo } from '../data/repo';
import type { LogEntry, Settings } from '../data/types';
import { useDailyTargets, useLive } from '../hooks';
import { goBack, navigate, replace, useChanged, useLeaveGuard } from '../router';
import type { ISODate } from '../core/dates';
import { scaleNutrients } from '../core/nutrients';
import { NutrientBreakdown, NutrientGroups, nutrientsFromText, nutrientText, type NutrientText } from '../ui/NutrientFields';
import { Card, Header, NumField, TextField } from '../ui/components';
import { fmtNutrient, kcal, parseNum } from '../ui/format';
import { describeAmount } from './Today';

export function EditEntry(props: { id: number; settings: Settings; today: ISODate }) {
  const entry = useLive(() => db.entries.get(props.id), [props.id], undefined);
  if (!entry) return <main class="page"><Header title="Entry" back /><p class="muted">This entry no longer exists.</p></main>;
  // Re-key when the entry is rescaled or converted, so the form shows the new numbers.
  return <EntryForm key={`${entry.id}-${entry.kind}-${entry.nutrients.kcal}`} entry={entry} settings={props.settings} today={props.today} />;
}

function EntryForm({ entry, settings, today }: { entry: LogEntry; settings: Settings; today: ISODate }) {
  const [amount, setAmount] = useState(String(+entry.amount.toFixed(2)));
  // For entries logged by serving: the same amount in grams, editable too.
  const [gramsText, setGramsText] = useState(entry.grams !== undefined ? String(Math.round(entry.grams * 10) / 10) : '');
  const perUnitG = entry.grams !== undefined && entry.amount > 0 ? entry.grams / entry.amount : undefined;
  const [meal, setMeal] = useState(entry.meal);
  const [name, setName] = useState(entry.name);
  const n = entry.nutrients;
  const [cal, setCal] = useState(n.kcal !== undefined ? String(Math.round(n.kcal)) : '');
  const [p, setP] = useState(n.protein !== undefined ? String(n.protein) : '');
  const [c, setC] = useState(n.carbs !== undefined ? String(n.carbs) : '');
  const [f, setF] = useState(n.fat !== undefined ? String(n.fat) : '');
  const isQuick = entry.kind === 'quick';
  // Everything except the four main boxes, for the expandable sections.
  const [more, setMore] = useState<NutrientText>(() => {
    const { kcal: _k, protein: _p, carbs: _c, fat: _f, ...rest } = n;
    return nutrientText(rest);
  });
  const food = useLive(() => (entry.kind === 'food' && entry.refId !== undefined ? db.foods.get(entry.refId) : undefined), [entry.refId], undefined);
  const fresh = food && entry.grams !== undefined ? scaleNutrients(food.per100g, entry.grams) : undefined;
  const differs = fresh !== undefined && JSON.stringify(round(fresh)) !== JSON.stringify(round(n));
  const opt = (s: string) => (Number.isFinite(parseNum(s)) ? parseNum(s) : undefined);
  const targets = useDailyTargets();
  const release = useLeaveGuard(useChanged({ amount, gramsText, meal, name, cal, p, c, f, more }),
    'Leave without saving? Your changes to this entry will be lost.');

  async function save() {
    if (isQuick) {
      await repo.updateEntry(entry.id!, {
        meal,
        name: name.trim() || 'Quick add',
        nutrients: { ...nutrientsFromText(more), kcal: opt(cal) ?? 0, protein: opt(p), carbs: opt(c), fat: opt(f) },
      });
    } else {
      const a = parseNum(amount);
      const g = parseNum(gramsText);
      if (entry.unit !== 'g' && perUnitG && g > 0 && Math.abs(g - perUnitG * (a > 0 ? a : entry.amount)) > 0.05) {
        await repo.setEntryGrams(entry.id!, g); // typed in grams: switch it to grams
      } else if (a > 0 && a !== entry.amount) await repo.updateEntryAmount(entry.id!, a);
      if (meal !== entry.meal) await repo.updateEntry(entry.id!, { meal });
    }
    release();
    goBack('today', entry.date);
  }

  async function remove() {
    if (!confirm(`Delete "${entry.name}" (${kcal(entry.nutrients.kcal)} kcal) from this day?`)) return;
    await repo.deleteEntry(entry.id!);
    release();
    goBack('today', entry.date);
  }

  return (
    <main class="page">
      <Header title={isQuick ? 'Quick add' : entry.name} back />
      {isQuick && <QuickAmount entry={entry} />}
      <Card>
        {isQuick ? (
          <>
            <TextField label="Label" value={name} onInput={setName} />
            <NumField label="Calories" value={cal} onInput={setCal} suffix="kcal" />
            <div class="three-col">
              <NumField label="Protein" value={p} onInput={setP} suffix="g" />
              <NumField label="Carbs" value={c} onInput={setC} suffix="g" />
              <NumField label="Fat" value={f} onInput={setF} suffix="g" />
            </div>
            <NutrientGroups values={more} onChange={(id, v) => setMore((old) => ({ ...old, [id]: v }))} targets={targets} />
          </>
        ) : (
          <>
            <p class="muted">Logged: {describeAmount(entry)} · {kcal(n.kcal)} kcal</p>
            <NumField
              label={entry.unit === 'g' ? 'Amount' : `Number of ${entry.servingLabel ?? 'portions'}`}
              value={amount}
              onInput={(v) => {
                setAmount(v);
                const x = parseNum(v);
                if (perUnitG && x > 0) setGramsText(String(Math.round(perUnitG * x * 10) / 10));
              }}
              suffix={entry.unit === 'g' ? 'g' : '×'}
            />
            {entry.unit !== 'g' && perUnitG && entry.kind === 'food' && (
              <NumField label="or in grams" value={gramsText} suffix="g"
                onInput={(v) => { setGramsText(v); const x = parseNum(v); if (x > 0) setAmount(String(+(x / perUnitG).toFixed(2))); }} />
            )}
            <p class="muted">
              Protein {fmtNutrient('protein', n.protein)} · Carbs {fmtNutrient('carbs', n.carbs)} · Fat {fmtNutrient('fat', n.fat)}
            </p>
            <NutrientBreakdown nutrients={n} targets={targets} />
            {food && (
              <button class="link" onClick={() => navigate('food', food.id!)}>Edit this food (vitamins, minerals…)</button>
            )}
            {differs && (
              <div class="banner">
                <span>The food has changed since you logged this. Update this entry to match it?</span>
                <button class="btn small" onClick={async () => { await repo.updateEntry(entry.id!, { nutrients: fresh! }); }}>
                  Update entry
                </button>
              </div>
            )}
          </>
        )}
        <label class="field">
          <span class="field-label">Meal</span>
          <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value)}>
            {settings.meals.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button class="btn primary block" onClick={save}>Save</button>
      </Card>
      {entry.date !== today && (
        <button class="btn block" onClick={async () => {
          await repo.copyEntries([entry], today, entry.meal);
          replace('today', today);
        }}>
          Log this again today ({kcal(entry.nutrients.kcal)} kcal)
        </button>
      )}
      <button class="btn danger block" onClick={remove}>Delete entry</button>
    </main>
  );
}

/** Rounds values so tiny floating-point differences don't count as a change. */
function round(n: Record<string, number | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(n).sort()) if (n[k] !== undefined) out[k] = +n[k]!.toPrecision(4);
  return out;
}

/**
 * For quick entries (AI estimates, quick adds): scale everything for "I had more or less",
 * or turn the entry into a food so grams can be changed like any other food.
 */
function QuickAmount({ entry }: { entry: LogEntry }) {
  const named = gramsFromName(entry.name);
  const [g, setG] = useState(named ? String(Math.round(named.grams)) : '');
  const [pct, setPct] = useState('100');
  const newG = parseNum(g);
  return (
    <Card>
      <h2>Had more or less?</h2>
      {named ? (
        <>
          <NumField label="Amount eaten" value={g} onInput={setG} suffix="g" />
          <div class="btn-row">
            <button class="btn small" disabled={!(newG > 0) || newG === named.grams}
              onClick={() => repo.scaleEntry(entry.id!, newG / named.grams)}>
              Change to {newG > 0 ? Math.round(newG) : '–'} g (every nutrient scales)
            </button>
          </div>
        </>
      ) : (
        <>
          <NumField label="Portion compared with what's logged" value={pct} onInput={setPct} suffix="%" />
          <div class="btn-row">
            <button class="btn small" disabled={!(parseNum(pct) > 0) || parseNum(pct) === 100}
              onClick={() => repo.scaleEntry(entry.id!, parseNum(pct) / 100)}>
              Scale to {parseNum(pct) > 0 ? Math.round(parseNum(pct)) : '–'}% (every nutrient scales)
            </button>
          </div>
        </>
      )}
      <details class="explainer">
        <summary>Make it a food you can reuse</summary>
        <p class="muted">
          Saves this as a food in My foods (per 100 g), so you can search for it, log it by grams and every vitamin
          and mineral adjusts. {named ? '' : 'How much did this entry weigh?'}
        </p>
        {!named && <NumField label="Weight of this entry" value={g} onInput={setG} suffix="g" />}
        <button class="btn small" disabled={!(named || newG > 0)}
          onClick={() => repo.makeEntryAdjustable(entry.id!, named ? undefined : newG)}>
          Save as a food
        </button>
      </details>
    </Card>
  );
}
