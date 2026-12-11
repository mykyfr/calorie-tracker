/**
 * Create or edit a custom food. Copy the label: values can be entered per 100 g or
 * per serving (they're converted to per-100 g for storage).
 */
import { useState } from 'preact/hooks';
import { fromDisplay, NUTRIENTS, toDisplay, type NutrientGroup, type NutrientId, type Nutrients } from '../core/nutrients';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Food, ServingSize } from '../data/types';
import { useLive } from '../hooks';
import { goBack, replace } from '../router';
import { Card, Header, NumField, Segmented, TextField } from '../ui/components';
import { parseNum } from '../ui/format';

const GROUP_TITLES: Record<Exclude<NutrientGroup, 'main'>, string> = {
  detail: 'Fats, sugars, fibre and salt',
  vitamin: 'Vitamins',
  mineral: 'Minerals',
  other: 'Other',
};

/** `foodId` = 'new' or an id. If date+meal are given, saving goes straight on to logging it. */
export function FoodEditor(props: { foodId: string; date?: string; meal?: string; barcode?: string }) {
  const isNew = props.foodId === 'new';
  const food = useLive(() => (isNew ? undefined : db.foods.get(Number(props.foodId))), [props.foodId], undefined);
  if (!isNew && !food) return <main class="page"><Header title="Food" back /></main>;
  return <FoodForm key={props.foodId} food={food} date={props.date} meal={props.meal} barcode={props.barcode} />;
}

function FoodForm(props: { food?: Food; date?: string; meal?: string; barcode?: string }) {
  const existing = props.food;
  const [name, setName] = useState(existing?.name ?? '');
  const [brand, setBrand] = useState(existing?.brand ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? props.barcode ?? '');
  const [basis, setBasis] = useState<'100g' | 'serving'>('100g');
  const [basisGrams, setBasisGrams] = useState('');
  const [servings, setServings] = useState<{ label: string; grams: string }[]>(
    existing?.servings.map((s) => ({ label: s.label, grams: String(s.grams) })) ?? [],
  );
  // Nutrient text fields, in display units, per 100 g.
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const n of NUTRIENTS) {
      const v = existing?.per100g[n.id];
      if (v !== undefined) out[n.id] = String(+toDisplay(n.id, v).toPrecision(4));
    }
    return out;
  });
  const [error, setError] = useState('');

  const set = (id: string, v: string) => setValues((old) => ({ ...old, [id]: v }));
  const basisG = basis === '100g' ? 100 : parseNum(basisGrams);

  async function save() {
    if (!name.trim()) return setError('Give the food a name.');
    if (!(parseNum(values.kcal ?? '') >= 0)) return setError('Calories are required.');
    if (!(basisG > 0)) return setError('Enter the serving size in grams that the label values are for.');
    const per100g: Nutrients = {};
    for (const n of NUTRIENTS) {
      const v = parseNum(values[n.id] ?? '');
      if (Number.isFinite(v) && v >= 0) per100g[n.id as NutrientId] = fromDisplay(n.id, v) * (100 / basisG);
    }
    const cleanServings: ServingSize[] = servings
      .map((s) => ({ label: s.label.trim(), grams: parseNum(s.grams) }))
      .filter((s) => s.label && s.grams > 0);
    if (basis === 'serving' && !cleanServings.some((s) => s.grams === basisG)) {
      cleanServings.unshift({ label: '1 serving', grams: basisG });
    }
    const id = await repo.saveFood({
      ...(existing ?? { source: 'custom' as const, favourite: false }),
      name: name.trim(),
      brand: brand.trim() || undefined,
      barcode: barcode.replace(/\D/g, '') || undefined,
      per100g,
      servings: cleanServings,
    });
    if (props.date && props.meal) replace('log', props.date, props.meal, id);
    else goBack('more', 'foods');
  }

  async function remove() {
    if (!existing?.id) return;
    if (!confirm(`Delete "${existing.name}"? Past diary entries keep their numbers.`)) return;
    await repo.deleteFood(existing.id);
    goBack('more', 'foods');
  }

  const field = (id: NutrientId, label: string, unit: string) => (
    <NumField label={label} value={values[id] ?? ''} onInput={(v) => set(id, v)} suffix={unit} />
  );

  return (
    <main class="page">
      <Header title={existing ? 'Edit food' : 'New food'} back />
      {existing?.source === 'off' && <p class="muted">From Open Food Facts. Your edits are kept on this phone only.</p>}
      <Card>
        <TextField label="Name" value={name} onInput={setName} placeholder="e.g. Porridge oats" autoFocus={!existing} />
        <TextField label="Brand (optional)" value={brand} onInput={setBrand} />
        <TextField label="Barcode (optional)" value={barcode} onInput={setBarcode} />
      </Card>

      <Card>
        <h2>Nutrition</h2>
        <div class="field">
          <span class="field-label">Label values are</span>
          <Segmented options={[{ value: '100g', label: 'per 100 g / ml' }, { value: 'serving', label: 'per serving' }]}
            value={basis} onChange={setBasis} />
        </div>
        {basis === 'serving' && <NumField label="Serving size" value={basisGrams} onInput={setBasisGrams} suffix="g" />}
        {field('kcal', 'Energy', 'kcal')}
        <div class="three-col">
          {field('protein', 'Protein', 'g')}
          {field('carbs', 'Carbs', 'g')}
          {field('fat', 'Fat', 'g')}
        </div>
        {(Object.keys(GROUP_TITLES) as (keyof typeof GROUP_TITLES)[]).map((group) => (
          <details class="explainer">
            <summary>{GROUP_TITLES[group]}</summary>
            <div class="two-col">
              {NUTRIENTS.filter((n) => n.group === group).map((n) => field(n.id, n.label, n.displayUnit))}
            </div>
          </details>
        ))}
        <p class="muted">Leave anything not on the label blank: blank means "unknown", not zero.</p>
      </Card>

      <Card>
        <h2>Serving sizes</h2>
        <p class="muted">Optional shortcuts such as "1 slice = 36 g". You can always log in grams.</p>
        {servings.map((s, i) => (
          <div class="serving-row">
            <input type="text" value={s.label} placeholder="1 slice" aria-label="Serving name"
              onInput={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, label: (e.target as HTMLInputElement).value } : x)))} />
            <input type="text" inputMode="decimal" value={s.grams} placeholder="g" aria-label="Serving grams"
              onInput={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, grams: (e.target as HTMLInputElement).value } : x)))} />
            <span class="field-suffix">g</span>
            <button class="icon-btn" aria-label="Remove serving" onClick={() => setServings(servings.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button class="btn small" onClick={() => setServings([...servings, { label: '', grams: '' }])}>+ Add serving size</button>
      </Card>

      {error && <p class="warning danger">{error}</p>}
      <button class="btn primary block" onClick={save}>{props.date ? 'Save and continue' : 'Save food'}</button>
      {existing && <button class="btn danger block" onClick={remove}>Delete food</button>}
    </main>
  );
}
