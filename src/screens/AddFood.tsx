/**
 * Add to a meal: pick one of your foods (recent / favourites / search), quick-add
 * calories, or create a new food. (Open Food Facts search and barcode scanning: stage 3.)
 */
import { useState } from 'preact/hooks';
import type { ISODate } from '../core/dates';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Food, Settings } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate, replace } from '../router';
import { Card, Header, NumField, Segmented, TextField } from '../ui/components';
import { kcal, parseNum } from '../ui/format';

export function AddFood(props: { date: ISODate; meal: string; settings: Settings }) {
  const { date, meal, settings } = props;
  const mealName = settings.meals.find((m) => m.id === meal)?.name ?? meal;
  const [tab, setTab] = useState<'foods' | 'quick'>('foods');
  const [query, setQuery] = useState('');
  const foods = useLive(() => db.foods.toArray(), [], [] as Food[]);

  const q = query.trim().toLowerCase();
  const matches = foods
    .filter((f) => !q || `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name));

  return (
    <main class="page">
      <Header title={`Add to ${mealName}`} back />
      <Segmented options={[{ value: 'foods', label: 'Foods' }, { value: 'quick', label: 'Quick add' }]} value={tab} onChange={setTab} />

      {tab === 'foods' ? (
        <>
          <input class="search" type="search" placeholder="Search your foods" value={query} autoFocus
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
          <button class="btn block" onClick={() => navigate('food', 'new', date, meal)}>+ Create a new food</button>
          {matches.length === 0 && (
            <p class="muted center-text">
              {foods.length === 0 ? 'No foods yet. Create one from a nutrition label, or use Quick add.' : 'No matches.'}
            </p>
          )}
          <div class="list">
            {matches.map((f) => (
              <button class="entry" onClick={() => navigate('log', date, meal, f.id!)}>
                <span class="entry-name">
                  {f.favourite ? '★ ' : ''}
                  {f.name}
                  {f.brand && <span class="muted"> · {f.brand}</span>}
                </span>
                <span class="entry-kcal muted">{kcal(f.per100g.kcal)} /100 g</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <QuickAdd onSave={async (n, name) => {
          await repo.quickAdd(date, meal, n, name);
          goBack('today', date);
        }} />
      )}
    </main>
  );
}

function QuickAdd(props: { onSave: (n: { kcal: number; protein?: number; carbs?: number; fat?: number }, name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [cal, setCal] = useState('');
  const [p, setP] = useState('');
  const [c, setC] = useState('');
  const [f, setF] = useState('');
  const k = parseNum(cal);
  const opt = (s: string) => (Number.isFinite(parseNum(s)) ? parseNum(s) : undefined);
  const fromMacros = 4 * (opt(p) ?? 0) + 4 * (opt(c) ?? 0) + 9 * (opt(f) ?? 0);

  return (
    <Card>
      <NumField label="Calories" value={cal} onInput={setCal} suffix="kcal" autoFocus />
      <div class="three-col">
        <NumField label="Protein" value={p} onInput={setP} suffix="g" placeholder="opt." />
        <NumField label="Carbs" value={c} onInput={setC} suffix="g" placeholder="opt." />
        <NumField label="Fat" value={f} onInput={setF} suffix="g" placeholder="opt." />
      </div>
      {!Number.isFinite(k) && fromMacros > 0 && (
        <button class="link" onClick={() => setCal(String(Math.round(fromMacros)))}>
          Use {Math.round(fromMacros)} kcal worked out from the macros
        </button>
      )}
      <TextField label="Label (optional)" value={name} onInput={setName} placeholder="e.g. Meal deal" />
      <button class="btn primary block" disabled={!(k >= 0)}
        onClick={() => props.onSave({ kcal: k, protein: opt(p), carbs: opt(c), fat: opt(f) }, name)}>
        Add
      </button>
    </Card>
  );
}

/** Choose how much of a food to log. Grams by default, or one of its serving sizes. */
export function LogAmount(props: { date: ISODate; meal: string; foodId: number; settings: Settings }) {
  const food = useLive(() => db.foods.get(props.foodId), [props.foodId], undefined);
  if (!food) return <main class="page"><Header title="Food" back /></main>;
  return <AmountForm key={food.id} food={food} {...props} />;
}

function AmountForm(props: { date: ISODate; meal: string; food: Food; settings: Settings }) {
  const { food, date } = props;
  const [meal, setMeal] = useState(props.meal);
  // 'g' or the index of a serving size
  const [mode, setMode] = useState<'g' | number>('g');
  const [amount, setAmount] = useState(mode === 'g' ? '100' : '1');
  const value = parseNum(amount);
  const serving = mode === 'g' ? undefined : food.servings[mode];
  const totalGrams = serving ? serving.grams * value : value;
  const f = totalGrams / 100;

  function pick(m: 'g' | number) {
    setMode(m);
    setAmount(m === 'g' ? (serving ? String(Math.round(totalGrams)) : amount) : '1');
  }

  async function save() {
    await repo.logFood(food, date, meal, serving ? { serving, count: value } : { grams: value });
    replace('today', date);
  }

  return (
    <main class="page">
      <Header
        title={food.name}
        back
        action={<button class="link" onClick={() => navigate('food', food.id!)}>Edit</button>}
      />
      {food.brand && <p class="muted">{food.brand}</p>}
      <Card>
        <div class="chips">
          <button class={`chip${mode === 'g' ? ' on' : ''}`} onClick={() => pick('g')}>grams</button>
          {food.servings.map((s, i) => (
            <button class={`chip${mode === i ? ' on' : ''}`} onClick={() => pick(i)}>
              {s.label} ({s.grams} g)
            </button>
          ))}
        </div>
        <NumField label={serving ? `Number of ${serving.label}` : 'Amount'} value={amount} onInput={setAmount}
          suffix={serving ? '×' : 'g'} autoFocus />
        <div class="nutri-preview">
          <div><strong>{Number.isFinite(f) ? kcal((food.per100g.kcal ?? 0) * f) : '–'}</strong><span class="muted"> kcal</span></div>
          <div>P {fmt(food.per100g.protein, f)}</div>
          <div>C {fmt(food.per100g.carbs, f)}</div>
          <div>F {fmt(food.per100g.fat, f)}</div>
        </div>
        <label class="field">
          <span class="field-label">Meal</span>
          <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value)}>
            {props.settings.meals.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button class="btn primary block" disabled={!(value > 0)} onClick={save}>Add to diary</button>
      </Card>
      <button class="btn ghost block" onClick={() => repo.toggleFavourite(food.id!)}>
        {food.favourite ? '★ Favourite' : '☆ Add to favourites'}
      </button>
    </main>
  );
}

function fmt(per100: number | undefined, f: number): string {
  if (per100 === undefined || !Number.isFinite(f)) return '–';
  const v = per100 * f;
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} g`;
}
