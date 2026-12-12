/**
 * Recipes: ingredients (with grams) + how many portions it makes. Optionally the cooked
 * weight, so you can log a recipe by grams of the finished dish.
 * Also: managing saved meals ("usual breakfast").
 */
import { useState } from 'preact/hooks';
import { scaleNutrients, sumNutrients, type NutrientId, type Nutrients } from '../core/nutrients';
import { db } from '../data/db';
import { gramsFromName, repo, withGrams } from '../data/repo';
import type { Food, Recipe, SavedMeal, SavedMealItem } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate, useChanged, useLeaveGuard } from '../router';
import { Card, Header, NumField, TextField } from '../ui/components';
import { FoodPicker } from '../ui/FoodPicker';
import { NewFoodInline } from './FoodEditor';
import { kcal, parseNum } from '../ui/format';

export function RecipesScreen() {
  const recipes = useLive(() => db.recipes.orderBy('name').toArray(), [], [] as Recipe[]);
  return (
    <main class="page">
      <Header title="Recipes" back action={<button class="link" onClick={() => navigate('recipe', 'new')}>+ New</button>} />
      {recipes.length === 0 && <p class="muted center-text">No recipes yet.</p>}
      {recipes.length > 0 && (
        <div class="list">
          {recipes.map((r) => (
            <button class="entry" onClick={() => navigate('recipe', r.id!)}>
              <span class="entry-name">{r.name}</span>
              <span class="entry-kcal muted">{r.ingredients.length} ingredients</span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}

export function RecipeEditor(props: { recipeId: string }) {
  const isNew = props.recipeId === 'new';
  const recipe = useLive(() => (isNew ? undefined : db.recipes.get(Number(props.recipeId))), [props.recipeId], undefined);
  if (!isNew && !recipe) return <main class="page"><Header title="Recipe" back /></main>;
  return <RecipeForm key={props.recipeId} recipe={recipe} />;
}

interface Row { foodId: number; grams: string }

function RecipeForm({ recipe }: { recipe?: Recipe }) {
  const [name, setName] = useState(recipe?.name ?? '');
  const [servings, setServings] = useState(String(recipe?.servings ?? 4));
  const [cooked, setCooked] = useState(recipe?.cookedWeightG ? String(recipe.cookedWeightG) : '');
  const [rows, setRows] = useState<Row[]>(recipe?.ingredients.map((i) => ({ foodId: i.foodId, grams: String(i.grams) })) ?? []);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState<string | undefined>();
  const [error, setError] = useState('');
  const foods = useLive(() => db.foods.toArray(), [], [] as Food[]);
  const byId = new Map(foods.map((f) => [f.id!, f]));

  const total = sumNutrients(rows.map((r) => {
    const f = byId.get(r.foodId);
    const g = parseNum(r.grams);
    return f && g > 0 ? scaleNutrients(f.per100g, g) : {};
  }));
  const portions = parseNum(servings);
  const rawWeight = rows.reduce((s, r) => s + (parseNum(r.grams) || 0), 0);
  const cookedG = parseNum(cooked);
  const release = useLeaveGuard(useChanged({ name, servings, cooked, rows }),
    recipe ? 'Leave without saving? Your changes to this recipe will be lost.' : 'Leave without saving? This new recipe will be lost.');

  if (creating !== undefined) {
    return <NewFoodInline initialName={creating} onCancel={() => setCreating(undefined)}
      onSaved={(id) => { setRows((old) => [...old, { foodId: id, grams: '100' }]); setCreating(undefined); setPicking(false); }} />;
  }
  if (picking) {
    return (
      <main class="page">
        <Header title="Add ingredient" action={<button class="link" onClick={() => setPicking(false)}>Cancel</button>} />
        <FoodPicker autoFocus onPick={(f) => { setRows([...rows, { foodId: f.id!, grams: '100' }]); setPicking(false); }}
          onCreateNew={setCreating} />
      </main>
    );
  }

  async function save(asCopy = false) {
    if (!name.trim()) return setError('Give the recipe a name.');
    if (!(portions > 0)) return setError('How many portions does it make?');
    const ingredients = rows.map((r) => ({ foodId: r.foodId, grams: parseNum(r.grams) })).filter((i) => i.grams > 0);
    if (ingredients.length === 0) return setError('Add at least one ingredient.');
    let finalName = name.trim();
    if (asCopy) {
      finalName = prompt('Name for the copy', finalName === recipe?.name ? `${finalName} (copy)` : finalName)?.trim() ?? '';
      if (!finalName) return;
    }
    await repo.saveRecipe({
      ...(recipe && !asCopy ? recipe : { favourite: false }),
      name: finalName,
      servings: portions,
      cookedWeightG: cookedG > 0 ? cookedG : undefined,
      ingredients,
    });
    release();
    goBack('more', 'recipes');
  }

  return (
    <main class="page">
      <Header title={recipe ? 'Edit recipe' : 'New recipe'} back />
      <Card>
        <TextField label="Name" value={name} onInput={setName} placeholder="e.g. Chicken pasta bake" autoFocus={!recipe} />
        <div class="two-col">
          <NumField label="Makes" value={servings} onInput={setServings} suffix="portions" />
          <NumField label="Cooked weight (optional)" value={cooked} onInput={setCooked} suffix="g" />
        </div>
        <p class="muted">
          Weigh the finished dish (minus the pan) to log it by grams later. Raw ingredients total {Math.round(rawWeight)} g.
        </p>
      </Card>
      <Card>
        <h2>Ingredients</h2>
        {rows.length === 0 && <p class="muted">No ingredients yet.</p>}
        {rows.map((r, i) => {
          const f = byId.get(r.foodId);
          const g = parseNum(r.grams);
          return (
            <div class="ingredient-row">
              <span class="entry-name">{f ? f.name : <em class="muted">deleted food</em>}
                <span class="muted"> · {f && g > 0 ? kcal((f.per100g.kcal ?? 0) * g / 100) : '–'} kcal</span></span>
              <input type="text" inputMode="decimal" value={r.grams} aria-label={`Grams of ${f?.name ?? 'ingredient'}`}
                onInput={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, grams: (e.target as HTMLInputElement).value } : x)))} />
              <span class="field-suffix">g</span>
              <button class="icon-btn" aria-label="Remove ingredient" onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
            </div>
          );
        })}
        <button class="btn block" onClick={() => setPicking(true)}>+ Add ingredient</button>
      </Card>
      <Card class="highlight">
        <div class="two-col">
          <div><div class="muted">Whole recipe</div><div class="big">{kcal(total.kcal ?? 0)}</div><div class="muted">kcal</div></div>
          <div><div class="muted">Per portion</div><div class="big">{portions > 0 ? kcal((total.kcal ?? 0) / portions) : '–'}</div><div class="muted">kcal</div></div>
        </div>
        {portions > 0 && (
          <p class="muted">
            Per portion: protein {Math.round((total.protein ?? 0) / portions)} g · carbs {Math.round((total.carbs ?? 0) / portions)} g ·
            fat {Math.round((total.fat ?? 0) / portions)} g
            {cookedG > 0 && ` · ${kcal(((total.kcal ?? 0) / cookedG) * 100)} kcal per 100 g cooked`}
          </p>
        )}
      </Card>
      {error && <p class="warning danger">{error}</p>}
      <button class="btn primary block" onClick={() => save()}>Save recipe</button>
      {recipe && <button class="btn block" onClick={() => save(true)}>Save as a copy (for a variation)</button>}
      {recipe && (
        <button class="btn danger block" onClick={async () => {
          if (!confirm(`Delete "${recipe.name}"? Past diary entries keep their numbers.`)) return;
          await repo.deleteRecipe(recipe.id!);
          release();
          goBack('more', 'recipes');
        }}>Delete recipe</button>
      )}
    </main>
  );
}

export function SavedMealsScreen() {
  const meals = useLive(() => db.savedMeals.orderBy('name').toArray(), [], [] as SavedMeal[]);
  return (
    <main class="page">
      <Header title="Saved meals" back action={<button class="link" onClick={() => navigate('meal', 'new')}>+ New</button>} />
      <p class="muted">
        A saved meal is a set of foods you often have together, like a smoothie or your usual breakfast. Adding it logs
        each food as its own line, so you can still change any amount that day.
      </p>
      {meals.length === 0 && (
        <p class="muted center-text">
          No saved meals yet. Tap + New, or log a meal and tap "Save as meal" under it on the Today screen.
        </p>
      )}
      {meals.length > 0 && (
        <div class="list">
          {meals.map((m) => (
            <button class="entry" onClick={() => navigate('meal', m.id!)}>
              <span class="entry-name">
                {m.name}
                <span class="muted"> · {m.items.map((i) => i.name).join(', ')}</span>
              </span>
              <span class="entry-kcal">{kcal(sumNutrients(m.items.map((i) => i.nutrients)).kcal)}</span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}

export function SavedMealEditor(props: { mealId: string }) {
  const isNew = props.mealId === 'new';
  const meal = useLive(() => (isNew ? undefined : db.savedMeals.get(Number(props.mealId))), [props.mealId], undefined);
  if (!isNew && !meal) return <main class="page"><Header title="Saved meal" back /></main>;
  return <SavedMealForm key={props.mealId} meal={meal} />;
}

/** One line being edited: the item plus its amount as typed (g, servings, portions or %). */
interface MealRow { item: SavedMealItem; amount: string }

function rowFor(item: SavedMealItem): MealRow {
  if (item.kind === 'food') return { item, amount: String(+(item.servingLabel && item.servingCount ? item.servingCount : item.grams).toFixed(2)) };
  if (item.kind === 'recipe') return { item, amount: String(item.portions) };
  const named = gramsFromName(item.name);
  return { item, amount: named ? String(Math.round(named.grams)) : '100' };
}

/** The item with the typed amount applied, nutrients included. */
function applyRow(row: MealRow, byId: Map<number, Food>): SavedMealItem | undefined {
  const a = parseNum(row.amount);
  if (!(a > 0)) return undefined;
  const it = row.item;
  if (it.kind === 'food') {
    const food = byId.get(it.foodId);
    const serving = it.servingLabel ? food?.servings.find((s) => s.label === it.servingLabel) : undefined;
    const grams = serving ? serving.grams * a : it.servingLabel && it.servingCount ? (it.grams / it.servingCount) * a : a;
    const nutrients = food ? scaleNutrients(food.per100g, grams) : scaleAll(it.nutrients, grams / it.grams);
    return { ...it, grams, servingCount: it.servingLabel ? a : undefined, name: food?.name ?? it.name, nutrients };
  }
  if (it.kind === 'recipe') return { ...it, portions: a, nutrients: scaleAll(it.nutrients, a / it.portions) };
  const named = gramsFromName(it.name);
  const factor = named ? a / named.grams : a / 100;
  return { ...it, name: named ? withGrams(named.base, a) : it.name, nutrients: scaleAll(it.nutrients, factor) };
}

function scaleAll(n: Nutrients, f: number): Nutrients {
  const out: Nutrients = {};
  for (const [k, v] of Object.entries(n) as [NutrientId, number][]) out[k] = v * f;
  return out;
}

function SavedMealForm({ meal }: { meal?: SavedMeal }) {
  const [name, setName] = useState(meal?.name ?? '');
  const [rows, setRows] = useState<MealRow[]>(meal?.items.map(rowFor) ?? []);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState<string | undefined>();
  const [barcode, setBarcode] = useState<string | undefined>();
  const [error, setError] = useState('');
  const foods = useLive(() => db.foods.toArray(), [], [] as Food[]);
  const byId = new Map(foods.map((f) => [f.id!, f]));
  const applied = rows.map((r) => applyRow(r, byId));
  const total = sumNutrients(applied.filter((x): x is SavedMealItem => !!x).map((i) => i.nutrients));
  const setAmount = (i: number, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, amount: v } : r)));

  const addFood = (f: Food) => {
    // Goes in by grams (one serving's weight, if it has one); tap the unit to switch to servings.
    const g = f.servings[0]?.grams ?? 100;
    const item: SavedMealItem = { kind: 'food', foodId: f.id!, grams: g, name: f.name, nutrients: scaleNutrients(f.per100g, g) };
    setRows((old) => [...old, rowFor(item)]);
    setPicking(false);
    setCreating(undefined);
  };
  const release = useLeaveGuard(useChanged({ name, rows }),
    meal ? 'Leave without saving? Your changes to this meal will be lost.' : 'Leave without saving? This new meal will be lost.');

  if (creating !== undefined) {
    return <NewFoodInline initialName={creating} barcode={barcode} onCancel={() => setCreating(undefined)}
      onSaved={async (id) => addFood((await db.foods.get(id))!)} />;
  }
  if (picking) {
    return (
      <main class="page">
        <Header title="Add a food" action={<button class="link" onClick={() => setPicking(false)}>Cancel</button>} />
        <FoodPicker autoFocus onPick={addFood} onCreateNew={(n) => { setBarcode(undefined); setCreating(n); }}
          onCreate={(code) => { setBarcode(code); setCreating(''); }} />
      </main>
    );
  }

  async function save(asCopy = false) {
    let n = name.trim();
    if (!n) return setError('Give the meal a name.');
    const items = applied.filter((x): x is SavedMealItem => !!x);
    if (items.length === 0) return setError('Add at least one food.');
    if (items.length < rows.length) return setError('Check the amounts: each one needs a number above 0.');
    if (asCopy) {
      n = prompt('Name for the copy', n === meal?.name ? `${n} (copy)` : n)?.trim() ?? '';
      if (!n) return;
    }
    await repo.saveMeal(asCopy || !meal ? { name: n, items } : { ...meal, name: n, items });
    release();
    goBack('more', 'meals');
  }

  /** Switches a food between grams and its first serving size, keeping the same amount. */
  function toggleUnit(i: number) {
    const r = rows[i]!;
    const it = r.item;
    if (it.kind !== 'food') return;
    const a = parseNum(r.amount);
    const food = byId.get(it.foodId);
    if (it.servingLabel) {
      const perServing = food?.servings.find((s) => s.label === it.servingLabel)?.grams ?? it.grams / (it.servingCount || 1);
      // If the shown count is just the rounded stored one, use the exact stored amount.
      const exact = it.servingCount !== undefined && String(+it.servingCount.toFixed(2)) === r.amount.trim();
      const grams = exact ? it.grams : a > 0 ? perServing * a : it.grams;
      const item: SavedMealItem = { ...it, grams, servingLabel: undefined, servingCount: undefined };
      setRows(rows.map((x, j) => (j === i ? { item, amount: String(Math.round(grams * 10) / 10) } : x)));
    } else {
      const s0 = food?.servings[0];
      if (!s0) return;
      const count = (a > 0 ? a : it.grams) / s0.grams;
      const item: SavedMealItem = { ...it, grams: s0.grams * count, servingLabel: s0.label, servingCount: count };
      setRows(rows.map((x, j) => (j === i ? { item, amount: String(+count.toFixed(2)) } : x)));
    }
  }

  async function makeAdjustable(i: number) {
    const it = rows[i]!.item;
    const named = it.kind === 'quick' ? gramsFromName(it.name) : undefined;
    const a = parseNum(rows[i]!.amount);
    if (!named || !(a > 0)) return;
    const scaled = scaleAll(it.nutrients, a / named.grams);
    const foodId = await repo.saveEstimatedFood(named.base, a, scaled);
    const item: SavedMealItem = { kind: 'food', foodId, grams: a, name: named.base, nutrients: scaled };
    setRows(rows.map((r, j) => (j === i ? rowFor(item) : r)));
  }

  return (
    <main class="page">
      <Header title={meal ? 'Edit saved meal' : 'New saved meal'} back />
      <Card>
        <TextField label="Name" value={name} onInput={setName} placeholder="e.g. Smoothie (protein milk)" autoFocus={!meal} />
      </Card>
      <Card>
        <h2>Foods</h2>
        {rows.length === 0 && <p class="muted">Nothing yet. Add the foods you have together.</p>}
        {rows.map((r, i) => {
          const it = r.item;
          const named = it.kind === 'quick' ? gramsFromName(it.name) : undefined;
          const unit = it.kind === 'food' ? (it.servingLabel ? `× ${it.servingLabel}` : 'g') : it.kind === 'recipe' ? 'portions' : named ? 'g' : '%';
          const label = it.kind === 'quick' && named ? named.base : it.kind === 'food' ? (byId.get(it.foodId)?.name ?? it.name) : it.name;
          return (
            <div class="meal-row">
              <div class="ingredient-row">
                <span class="entry-name">
                  {label}
                  <span class="muted"> · {applied[i] ? kcal(applied[i]!.nutrients.kcal ?? 0) : '–'} kcal</span>
                </span>
                <input type="text" inputMode="decimal" value={r.amount} aria-label={`Amount of ${label}`}
                  onInput={(e) => setAmount(i, (e.target as HTMLInputElement).value)} />
                {it.kind === 'food' && (it.servingLabel || byId.get(it.foodId)?.servings.length) ? (
                  <button class="unit-btn" aria-label={`Switch ${label} between grams and servings`} onClick={() => toggleUnit(i)}>
                    {unit} ⇄
                  </button>
                ) : (
                  <span class="field-suffix">{unit}</span>
                )}
                <button class="icon-btn" aria-label={`Remove ${label}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
              </div>
              {it.kind === 'quick' && (
                named ? (
                  <button class="link small-link" onClick={() => makeAdjustable(i)}>
                    Make adjustable: save as a food so every nutrient follows the grams
                  </button>
                ) : (
                  <p class="muted small-note">Fixed numbers: change the % to scale them.</p>
                )
              )}
            </div>
          );
        })}
        <button class="btn block" onClick={() => setPicking(true)}>+ Add a food</button>
      </Card>
      <Card class="highlight">
        <div class="muted">Whole meal</div>
        <div class="big">{kcal(total.kcal ?? 0)} kcal</div>
        <div class="muted">
          Protein {Math.round(total.protein ?? 0)} g · carbs {Math.round(total.carbs ?? 0)} g · fat {Math.round(total.fat ?? 0)} g
        </div>
      </Card>
      {error && <p class="warning danger">{error}</p>}
      <button class="btn primary block" onClick={() => save()}>Save meal</button>
      {meal && <button class="btn block" onClick={() => save(true)}>Save as a copy (e.g. a version with different milk)</button>}
      {meal && (
        <button class="btn danger block" onClick={async () => {
          if (!confirm(`Delete saved meal "${meal.name}"? Past diary entries stay.`)) return;
          await repo.deleteSavedMeal(meal.id!);
          release();
          goBack('more', 'meals');
        }}>Delete meal</button>
      )}
    </main>
  );
}
