/** Edit or delete a diary entry: change amount or meal; quick-adds can change their numbers. */
import { useState } from 'preact/hooks';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { LogEntry, Settings } from '../data/types';
import { useLive } from '../hooks';
import { goBack } from '../router';
import { Card, Header, NumField, TextField } from '../ui/components';
import { fmtNutrient, kcal, parseNum } from '../ui/format';
import { describeAmount } from './Today';

export function EditEntry(props: { id: number; settings: Settings }) {
  const entry = useLive(() => db.entries.get(props.id), [props.id], undefined);
  if (!entry) return <main class="page"><Header title="Entry" back /><p class="muted">This entry no longer exists.</p></main>;
  return <EntryForm key={entry.id} entry={entry} settings={props.settings} />;
}

function EntryForm({ entry, settings }: { entry: LogEntry; settings: Settings }) {
  const [amount, setAmount] = useState(String(+entry.amount.toFixed(2)));
  const [meal, setMeal] = useState(entry.meal);
  const [name, setName] = useState(entry.name);
  const n = entry.nutrients;
  const [cal, setCal] = useState(n.kcal !== undefined ? String(Math.round(n.kcal)) : '');
  const [p, setP] = useState(n.protein !== undefined ? String(n.protein) : '');
  const [c, setC] = useState(n.carbs !== undefined ? String(n.carbs) : '');
  const [f, setF] = useState(n.fat !== undefined ? String(n.fat) : '');
  const isQuick = entry.kind === 'quick';
  const opt = (s: string) => (Number.isFinite(parseNum(s)) ? parseNum(s) : undefined);

  async function save() {
    if (isQuick) {
      await repo.updateEntry(entry.id!, {
        meal,
        name: name.trim() || 'Quick add',
        nutrients: { kcal: opt(cal) ?? 0, protein: opt(p), carbs: opt(c), fat: opt(f) },
      });
    } else {
      const a = parseNum(amount);
      if (a > 0 && a !== entry.amount) await repo.updateEntryAmount(entry.id!, a);
      if (meal !== entry.meal) await repo.updateEntry(entry.id!, { meal });
    }
    goBack('today', entry.date);
  }

  async function remove() {
    await repo.deleteEntry(entry.id!);
    goBack('today', entry.date);
  }

  return (
    <main class="page">
      <Header title={isQuick ? 'Quick add' : entry.name} back />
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
          </>
        ) : (
          <>
            <p class="muted">Logged: {describeAmount(entry)} · {kcal(n.kcal)} kcal</p>
            <NumField
              label={entry.unit === 'g' ? 'Amount' : `Number of ${entry.servingLabel ?? 'portions'}`}
              value={amount}
              onInput={setAmount}
              suffix={entry.unit === 'g' ? 'g' : '×'}
            />
            <p class="muted">
              Protein {fmtNutrient('protein', n.protein)} · Carbs {fmtNutrient('carbs', n.carbs)} · Fat {fmtNutrient('fat', n.fat)}
            </p>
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
      <button class="btn danger block" onClick={remove}>Delete entry</button>
    </main>
  );
}
