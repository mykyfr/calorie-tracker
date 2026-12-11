/**
 * Add to a meal: your foods, Open Food Facts search, barcode scan, recipes, saved
 * meals, quick-add, or a copy of yesterday's meal.
 */
import { useState } from 'preact/hooks';
import { addDays, type ISODate } from '../core/dates';
import { sumNutrients } from '../core/nutrients';
import { db } from '../data/db';
import { recipeTotals, repo } from '../data/repo';
import type { Food, LogEntry, Recipe, SavedMeal, Settings } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate, replace } from '../router';
import { Card, Header, NumField, Segmented, TextField } from '../ui/components';
import { FoodPicker } from '../ui/FoodPicker';
import { kcal, parseNum } from '../ui/format';

type Tab = 'foods' | 'recipes' | 'meals' | 'quick';

export function AddFood(props: { date: ISODate; meal: string; settings: Settings }) {
  const { date, meal, settings } = props;
  const mealName = settings.meals.find((m) => m.id === meal)?.name ?? meal;
  const [tab, setTab] = useState<Tab>('foods');
  const yesterday = addDays(date, -1);
  const yesterdays = useLive(
    () => db.entries.where('[date+meal]').equals([yesterday, meal]).sortBy('createdAt'),
    [yesterday, meal],
    [] as LogEntry[],
  );

  return (
    <main class="page">
      <Header title={`Add to ${mealName}`} back />
      {yesterdays.length > 0 && (
        <button class="btn block copy-btn" onClick={async () => { await repo.copyEntries(yesterdays, date, meal); goBack('today', date); }}>
          ⟳ Copy yesterday's {mealName.toLowerCase()} ({yesterdays.length} item{yesterdays.length > 1 ? 's' : ''},{' '}
          {kcal(sumNutrients(yesterdays.map((e) => e.nutrients)).kcal)} kcal)
        </button>
      )}
      <Segmented
        options={[
          { value: 'foods', label: 'Foods' },
          { value: 'recipes', label: 'Recipes' },
          { value: 'meals', label: 'Meals' },
          { value: 'quick', label: 'Quick' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'foods' && (
        <>
          <FoodPicker
            autoFocus
            onPick={(f) => navigate('log', date, meal, f.id!)}
            onCreate={(barcode) => navigate('food', 'new', date, meal, ...(barcode ? [barcode] : []))}
          />
          <button class="btn ghost block" onClick={() => navigate('food', 'new', date, meal)}>+ Create a food from a label</button>
        </>
      )}
      {tab === 'recipes' && <RecipeList onPick={(r) => navigate('logrecipe', date, meal, r.id!)} />}
      {tab === 'meals' && <SavedMealList date={date} meal={meal} />}
      {tab === 'quick' && (
        <QuickAdd onSave={async (n, name) => {
          await repo.quickAdd(date, meal, n, name);
          goBack('today', date);
        }} />
      )}
    </main>
  );
}

function RecipeList(props: { onPick: (r: Recipe) => void }) {
  const recipes = useLive(() => db.recipes.toArray(), [], [] as Recipe[]);
  const sorted = [...recipes].sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name));
  return (
    <>
      <button class="btn block" onClick={() => navigate('recipe', 'new')}>+ New recipe</button>
      {sorted.length === 0 && <p class="muted center-text">No recipes yet. A recipe is a list of ingredients that makes a number of portions.</p>}
      {sorted.length > 0 && (
        <div class="list">
          {sorted.map((r) => (
            <button class="entry" onClick={() => props.onPick(r)}>
              <span class="entry-name">{r.name}</span>
              <span class="entry-kcal muted">{r.servings} portion{r.servings === 1 ? '' : 's'}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function SavedMealList(props: { date: ISODate; meal: string }) {
  const meals = useLive(() => db.savedMeals.toArray(), [], [] as SavedMeal[]);
  const sorted = [...meals].sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name));
  return (
    <>
      {sorted.length === 0 && (
        <p class="muted center-text">
          No saved meals yet. Log a meal you eat often (like your usual breakfast), then on the Today screen tap
          "Save as meal" under it.
        </p>
      )}
      {sorted.length > 0 && (
        <div class="list">
          {sorted.map((m) => (
            <button class="entry" onClick={async () => { await repo.logSavedMeal(m, props.date, props.meal); goBack('today', props.date); }}>
              <span class="entry-name">
                {m.name}
                <span class="muted"> · {m.items.map((i) => i.name).join(', ')}</span>
              </span>
              <span class="entry-kcal">{kcal(sumNutrients(m.items.map((i) => i.nutrients)).kcal)}</span>
            </button>
          ))}
        </div>
      )}
      {sorted.length > 0 && <p class="muted">Tap a meal to add all of it.</p>}
    </>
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
    const entryKcal = (food.per100g.kcal ?? 0) * f;
    if (entryKcal > 2000 && !confirm(`That's ${Math.round(entryKcal)} kcal (${Math.round(totalGrams)} g). Is the amount right?`)) return;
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

/** Choose how much of a recipe to log: portions, or grams of the finished dish. */
export function LogRecipe(props: { date: ISODate; meal: string; recipeId: number; settings: Settings }) {
  const recipe = useLive(() => db.recipes.get(props.recipeId), [props.recipeId], undefined);
  const totals = useLive(async () => (recipe ? recipeTotals(db, recipe) : undefined), [recipe], undefined);
  const [mode, setMode] = useState<'portions' | 'grams'>('portions');
  const [amount, setAmount] = useState('1');
  const [meal, setMeal] = useState(props.meal);
  if (!recipe || !totals) return <main class="page"><Header title="Recipe" back /></main>;

  const value = parseNum(amount);
  const factor = mode === 'portions' ? value / recipe.servings : value / (recipe.cookedWeightG ?? NaN);
  const n = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => (totals.total[k] ?? 0) * factor;

  return (
    <main class="page">
      <Header title={recipe.name} back action={<button class="link" onClick={() => navigate('recipe', recipe.id!)}>Edit</button>} />
      <Card>
        {recipe.cookedWeightG ? (
          <Segmented options={[{ value: 'portions', label: 'Portions' }, { value: 'grams', label: 'Grams' }]} value={mode}
            onChange={(m) => { setMode(m); setAmount(m === 'portions' ? '1' : String(Math.round(recipe.cookedWeightG! / recipe.servings))); }} />
        ) : null}
        <NumField label={mode === 'portions' ? `Portions (recipe makes ${recipe.servings})` : 'Amount of the cooked dish'}
          value={amount} onInput={setAmount} suffix={mode === 'portions' ? '×' : 'g'} autoFocus />
        <div class="nutri-preview">
          <div><strong>{Number.isFinite(factor) ? kcal(n('kcal')) : '–'}</strong><span class="muted"> kcal</span></div>
          <div>P {Math.round(n('protein'))} g</div>
          <div>C {Math.round(n('carbs'))} g</div>
          <div>F {Math.round(n('fat'))} g</div>
        </div>
        {totals.missing > 0 && <p class="warning warning">{totals.missing} ingredient(s) were deleted from your foods and aren't counted.</p>}
        <label class="field">
          <span class="field-label">Meal</span>
          <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value)}>
            {props.settings.meals.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button class="btn primary block" disabled={!(value > 0)} onClick={async () => {
          await repo.logRecipe(recipe, props.date, meal, mode === 'portions' ? { portions: value } : { grams: value });
          replace('today', props.date);
        }}>Add to diary</button>
      </Card>
    </main>
  );
}
