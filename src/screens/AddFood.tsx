/**
 * Add to a meal: your foods, the UK food database, Open Food Facts search, barcode scan,
 * recipes, saved meals, quick-add, an AI estimate, or a copy of yesterday's meal.
 */
import { useRef, useState } from 'preact/hooks';
import { addDays, formatShortUK, type ISODate } from '../core/dates';
import { describeAmount } from './Today';
import { scaleNutrients, sumNutrients, type Nutrients } from '../core/nutrients';
import { aiPrompt, parseAiReply, type AiItem } from '../data/aiImport';
import { NutrientBreakdown, NutrientGroups, nutrientsFromText, type NutrientText } from '../ui/NutrientFields';
import { db } from '../data/db';
import { recipeTotals, repo } from '../data/repo';
import type { Food, LogEntry, Recipe, SavedMeal, SavedMealItem, Settings } from '../data/types';
import { useDailyTargets, useLive } from '../hooks';
import { goBack, navigate, replace, useChanged, useLeaveGuard } from '../router';
import { Card, Header, NumField, PasteButton, Segmented, TextField } from '../ui/components';
import { FoodPicker } from '../ui/FoodPicker';
import { kcal, parseNum } from '../ui/format';

type Tab = 'foods' | 'recipes' | 'meals' | 'quick' | 'ai';

const TAB_KEY = 'addFoodTab';
const TABS: Tab[] = ['foods', 'recipes', 'meals', 'quick', 'ai'];
function lastTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_KEY) as Tab | null;
    return t && TABS.includes(t) ? t : 'foods';
  } catch {
    return 'foods';
  }
}

export function AddFood(props: { date: ISODate; meal: string; settings: Settings }) {
  const { date, meal, settings } = props;
  const mealName = settings.meals.find((m) => m.id === meal)?.name ?? meal;
  // Opens on the tab you used last (e.g. AI, if that's how you usually log).
  const [tab, setTabState] = useState<Tab>(() => lastTab());
  // Tabs with typing (Quick, AI) stay alive once opened, so switching tabs doesn't lose it.
  const [opened, setOpened] = useState<Set<Tab>>(() => new Set([tab]));
  const setTab = (t: Tab) => {
    setTabState(t);
    setOpened((o) => (o.has(t) ? o : new Set([...o, t])));
    try { localStorage.setItem(TAB_KEY, t); } catch { /* private mode: just don't remember */ }
  };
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
          { value: 'ai', label: 'AI' },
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
            onCreateNew={() => navigate('food', 'new', date, meal)}
          />
        </>
      )}
      {tab === 'recipes' && <RecipeList onPick={(r) => navigate('logrecipe', date, meal, r.id!)} />}
      {tab === 'meals' && <SavedMealList date={date} meal={meal} />}
      {opened.has('ai') && <div hidden={tab !== 'ai'}><AiImport date={date} meal={meal} /></div>}
      {opened.has('quick') && (
        <div hidden={tab !== 'quick'}>
          <QuickAdd onSave={async (n, name) => {
            await repo.quickAdd(date, meal, n, name);
            goBack('today', date);
          }} />
        </div>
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
      {sorted.length === 0 && (
        <p class="muted center-text">
          No recipes yet. A recipe is something you cook in one go and split into portions, like a chilli or pasta bake.
          It's logged as one line, by portions or grams. For things you put together each time, like a smoothie, a saved
          meal is easier.
        </p>
      )}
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
      <button class="btn block" onClick={() => navigate('meal', 'new')}>+ New saved meal</button>
      {sorted.length === 0 && (
        <p class="muted center-text">
          A saved meal is a set of foods you often have together, like a smoothie. You can also log a meal and tap
          "Save as meal" under it on the Today screen.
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
      {sorted.length > 0 && (
        <p class="muted">
          Tap a meal to add all of it. Each food goes in as its own line, so you can change an amount afterwards.{' '}
          <button class="link" onClick={() => navigate('more', 'meals')}>Edit saved meals</button>
        </p>
      )}
    </>
  );
}

function QuickAdd(props: { onSave: (n: Nutrients, name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [more, setMore] = useState<NutrientText>({});
  const [cal, setCal] = useState('');
  const [p, setP] = useState('');
  const [c, setC] = useState('');
  const [f, setF] = useState('');
  const k = parseNum(cal);
  const opt = (s: string) => (Number.isFinite(parseNum(s)) ? parseNum(s) : undefined);
  const fromMacros = 4 * (opt(p) ?? 0) + 4 * (opt(c) ?? 0) + 9 * (opt(f) ?? 0);
  const release = useLeaveGuard(useChanged({ name, more, cal, p, c, f }), 'Leave without adding? What you typed in Quick add will be lost.');
  const targets = useDailyTargets();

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
      <p class="muted">Optional: anything else you know, for the whole amount you ate.</p>
      <NutrientGroups values={more} onChange={(id, v) => setMore((old) => ({ ...old, [id]: v }))} targets={targets} />
      <button class="btn primary block" disabled={!(k >= 0)}
        onClick={() => { release(); void props.onSave({ ...nutrientsFromText(more), kcal: k, protein: opt(p), carbs: opt(c), fat: opt(f) }, name); }}>
        Add
      </button>
    </Card>
  );
}

/** Choose how much of a food to log. Grams by default, or one of its serving sizes. */
export function LogAmount(props: { date: ISODate; meal: string; foodId: number; settings: Settings }) {
  const food = useLive(() => db.foods.get(props.foodId), [props.foodId], undefined);
  // The last time you logged this food, so the amount starts there instead of at 100 g.
  const last = useLive(
    async () => (await db.entries.where('refId').equals(props.foodId).filter((e) => e.kind === 'food').sortBy('createdAt')).pop() ?? null,
    [props.foodId],
    undefined,
  );
  if (!food || last === undefined) return <main class="page"><Header title="Food" back /></main>;
  return <AmountForm key={food.id} food={food} last={last ?? undefined} {...props} />;
}

/** Starting amount: what you had last time, else the first serving size, else 100 g. */
export function startingAmount(food: Food, last?: LogEntry): { mode: 'g' | number; amount: string } {
  if (last?.unit === 'serving') {
    const i = food.servings.findIndex((s) => s.label === last.servingLabel);
    if (i >= 0) return { mode: i, amount: String(+last.amount.toFixed(2)) };
  }
  if (last?.grams && last.grams > 0) return { mode: 'g', amount: String(Math.round(last.grams * 10) / 10) };
  if (food.servings.length) return { mode: 0, amount: '1' };
  return { mode: 'g', amount: '100' };
}

function AmountForm(props: { date: ISODate; meal: string; food: Food; last?: LogEntry; settings: Settings }) {
  const { food, date, last } = props;
  const start = startingAmount(food, last);
  const [meal, setMeal] = useState(props.meal);
  // 'g' or the index of a serving size
  const [mode, setMode] = useState<'g' | number>(start.mode);
  const [amount, setAmount] = useState(start.amount);
  const value = parseNum(amount);
  const serving = mode === 'g' ? undefined : food.servings[mode];
  const totalGrams = serving ? serving.grams * value : value;
  const f = totalGrams / 100;
  const mealName = props.settings.meals.find((m) => m.id === meal)?.name ?? meal;
  const targets = useDailyTargets();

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
              {s.label}{/\d\s*(g|ml)\b/i.test(s.label) ? '' : ` (${s.grams} g)`}
            </button>
          ))}
        </div>
        <NumField label={serving ? `Number of ${serving.label}` : 'Amount'} value={amount} onInput={setAmount}
          suffix={serving ? '×' : 'g'} autoFocus />
        {last && (
          <p class="muted hint">
            Last time: {describeAmount(last)}, {formatShortUK(last.date)}
          </p>
        )}
        <div class="nutri-preview">
          <div><strong>{Number.isFinite(f) ? kcal((food.per100g.kcal ?? 0) * f) : '–'}</strong><span class="muted"> kcal</span></div>
          <div>P {fmt(food.per100g.protein, f)}</div>
          <div>C {fmt(food.per100g.carbs, f)}</div>
          <div>F {fmt(food.per100g.fat, f)}</div>
        </div>
        {totalGrams > 0 && (
          <NutrientBreakdown nutrients={scaleNutrients(food.per100g, totalGrams)} targets={targets}
            title={`Vitamins, minerals and more in ${+totalGrams.toFixed(1)} g`} />
        )}
        <label class="field">
          <span class="field-label">Meal</span>
          <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value)}>
            {props.settings.meals.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button class="btn primary block" disabled={!(value > 0)} onClick={save}>Add to {mealName.toLowerCase()}</button>
      </Card>
      <button class="btn ghost block" onClick={() => repo.toggleFavourite(food.id!)}>
        {food.favourite ? '★ Favourite (tap to remove)' : '☆ Add to favourites'}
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
  const targets = useDailyTargets();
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
        {Number.isFinite(factor) && factor > 0 && (
          <NutrientBreakdown nutrients={Object.fromEntries(Object.entries(totals.total).map(([k, v]) => [k, (v ?? 0) * factor]))} targets={targets} />
        )}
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
        }}>Add to {(props.settings.meals.find((m) => m.id === meal)?.name ?? meal).toLowerCase()}</button>
      </Card>
    </main>
  );
}

/**
 * Log a meal from an AI's estimate: copy a prompt, paste it into any AI chat with a photo
 * or description, paste the reply back. See data/aiImport.ts.
 */
function AiImport(props: { date: ISODate; meal: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [reply, setReply] = useState('');
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [asOne, setAsOne] = useState(false);
  const [oneName, setOneName] = useState('');
  const [saveAs, setSaveAs] = useState('');
  const [asFoods, setAsFoods] = useState(true);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const targets = useDailyTargets();
  const release = useLeaveGuard(reply.trim() !== '' || oneName.trim() !== '' || saveAs.trim() !== '',
    'Leave without adding? The pasted AI reply will be lost.');

  let parsed: { items: AiItem[]; warnings: string[] } | undefined;
  let error = '';
  if (reply.trim()) {
    try {
      parsed = parseAiReply(reply);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const items = parsed?.items.filter((_, i) => !removed.has(i)) ?? [];
  const total = sumNutrients(items.map((i) => i.nutrients));
  const label = (i: AiItem) => (i.grams ? `${i.name} (${Math.round(i.grams)} g)` : i.name);

  async function copy() {
    try {
      await navigator.clipboard.writeText(aiPrompt());
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }

  async function add() {
    if (!items.length) return;
    setSaving(true);
    const totalGrams = items.reduce((s, i) => s + (i.grams ?? 0), 0);
    const entries = asOne
      ? [{ name: oneName.trim() || items.map((i) => i.name).join(', ').slice(0, 80), grams: items.every((i) => i.grams) ? totalGrams : undefined, nutrients: total }]
      : items.map((i) => ({ name: i.name, grams: i.grams, nutrients: i.nutrients }));
    const mealItems: SavedMealItem[] = [];
    for (const e of entries) {
      if (asFoods && e.grams && e.grams > 0) {
        // Saved as a food per 100 g, so changing the grams later rescales every nutrient.
        const foodId = await repo.saveEstimatedFood(e.name, e.grams, e.nutrients);
        const food = (await db.foods.get(foodId))!;
        await repo.logFood(food, props.date, props.meal, { grams: e.grams });
        mealItems.push({ kind: 'food', foodId, grams: e.grams, name: food.name, nutrients: e.nutrients });
      } else {
        const name = e.grams ? `${e.name} (${Math.round(e.grams)} g)` : e.name;
        await repo.quickAdd(props.date, props.meal, e.nutrients, name);
        mealItems.push({ kind: 'quick', name, nutrients: e.nutrients });
      }
    }
    if (saveAs.trim()) await repo.saveMeal({ name: saveAs.trim(), items: mealItems });
    release();
    goBack('today', props.date);
  }

  return (
    <>
      <Card>
        <h2>Log from an AI estimate</h2>
        <ol class="steps">
          <li>
            <button class="btn small" onClick={copy}>{copied === 'yes' ? '✓ Prompt copied' : 'Copy the prompt'}</button>
          </li>
          <li>
            Paste it into Claude, ChatGPT or another AI chat. After "What I ate:", add a photo and/or describe the meal
            (the more detail, e.g. "200 g rice, 2 tbsp oil", the better).
          </li>
          <li>Copy the AI's whole reply and paste it below.</li>
        </ol>
        {copied === 'failed' && (
          <details class="explainer" open>
            <summary>Couldn't copy automatically. Select and copy this instead:</summary>
            <textarea class="ai-text" readOnly rows={8} value={aiPrompt()} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
          </details>
        )}
        <div class="field">
          <span class="field-label paste-label">AI's reply <PasteButton onPaste={(t) => { setReply(t); setRemoved(new Set()); }} focusBox={() => box.current?.focus()} /></span>
          <textarea ref={box} class="ai-text" rows={6} value={reply} placeholder="Paste the reply here" aria-label="AI's reply"
            onInput={(e) => { setReply((e.target as HTMLTextAreaElement).value); setRemoved(new Set()); }} />
        </div>
        {error && <p class="warning warning">{error}</p>}
      </Card>

      {parsed && (
        <Card>
          <h2>{items.length} item{items.length === 1 ? '' : 's'} · {kcal(total.kcal)} kcal</h2>
          <div class="list">
            {parsed.items.map((item, i) =>
              removed.has(i) ? null : (
                <div class="entry">
                  <span class="entry-name">
                    {label(item)}
                    <span class="muted">
                      {' '}· P {Math.round(item.nutrients.protein ?? 0)} · C {Math.round(item.nutrients.carbs ?? 0)} · F {Math.round(item.nutrients.fat ?? 0)} ·{' '}
                      {Object.keys(item.nutrients).length} nutrients
                    </span>
                  </span>
                  <span class="entry-kcal">{kcal(item.nutrients.kcal)}</span>
                  <button class="icon-btn" aria-label={`Remove ${item.name}`} onClick={() => setRemoved(new Set([...removed, i]))}>×</button>
                </div>
              ),
            )}
          </div>
          <NutrientBreakdown nutrients={total} targets={targets} title={items.length > 1 ? 'Vitamins, minerals and more (all items)' : undefined} />
          {parsed.warnings.map((w) => <p class="muted">{w}</p>)}
          <p class="muted">
            These are estimates. Check the portion sizes look right; they matter far more than anything else. You can edit
            any item afterwards.
          </p>
          <label class="check">
            <input type="checkbox" checked={asOne} onChange={() => setAsOne(!asOne)} /> Add as one entry instead of separate items
          </label>
          {asOne && <TextField label="Entry name" value={oneName} onInput={setOneName} placeholder="e.g. Chicken curry and rice" />}
          <label class="check">
            <input type="checkbox" checked={asFoods} onChange={() => setAsFoods(!asFoods)} /> Save as foods, so you can change the
            grams later and every nutrient adjusts (recommended)
          </label>
          <TextField label="Also save as a meal to reuse (optional)" value={saveAs} onInput={setSaveAs} placeholder="e.g. My chicken curry" />
          <button class="btn primary block" disabled={!items.length || saving} onClick={add}>
            Add {asOne ? '1 entry' : `${items.length} item${items.length === 1 ? '' : 's'}`} ({kcal(total.kcal)} kcal)
          </button>
        </Card>
      )}
    </>
  );
}
