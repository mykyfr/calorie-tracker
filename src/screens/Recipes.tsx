/**
 * Recipes: ingredients (with grams) + how many portions it makes. Optionally the cooked
 * weight, so you can log a recipe by grams of the finished dish.
 * Also: managing saved meals ("usual breakfast").
 */
import { useState } from 'preact/hooks';
import { scaleNutrients, sumNutrients } from '../core/nutrients';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Food, Recipe, SavedMeal } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate } from '../router';
import { Card, Header, NumField, TextField } from '../ui/components';
import { FoodPicker } from '../ui/FoodPicker';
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

  if (picking) {
    return (
      <main class="page">
        <Header title="Add ingredient" action={<button class="link" onClick={() => setPicking(false)}>Cancel</button>} />
        <FoodPicker autoFocus onPick={(f) => { setRows([...rows, { foodId: f.id!, grams: '100' }]); setPicking(false); }} />
      </main>
    );
  }

  async function save() {
    if (!name.trim()) return setError('Give the recipe a name.');
    if (!(portions > 0)) return setError('How many portions does it make?');
    const ingredients = rows.map((r) => ({ foodId: r.foodId, grams: parseNum(r.grams) })).filter((i) => i.grams > 0);
    if (ingredients.length === 0) return setError('Add at least one ingredient.');
    await repo.saveRecipe({
      ...(recipe ?? { favourite: false }),
      name: name.trim(),
      servings: portions,
      cookedWeightG: cookedG > 0 ? cookedG : undefined,
      ingredients,
    });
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
      <button class="btn primary block" onClick={save}>Save recipe</button>
      {recipe && (
        <button class="btn danger block" onClick={async () => {
          if (!confirm(`Delete "${recipe.name}"? Past diary entries keep their numbers.`)) return;
          await repo.deleteRecipe(recipe.id!);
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
      <Header title="Saved meals" back />
      {meals.length === 0 && (
        <p class="muted center-text">
          No saved meals yet. Log a meal you eat often, then tap "Save as meal" under it on the Today screen.
        </p>
      )}
      {meals.map((m) => <SavedMealCard key={m.id} meal={m} />)}
    </main>
  );
}

function SavedMealCard({ meal }: { meal: SavedMeal }) {
  return (
    <Card>
      <div class="meal-head">
        <h2>{meal.name}</h2>
        <span class="muted">{kcal(sumNutrients(meal.items.map((i) => i.nutrients)).kcal)} kcal</span>
      </div>
      {meal.items.map((item, i) => (
        <div class="entry static">
          <span class="entry-name">{item.name}</span>
          <span class="entry-kcal muted">{kcal(item.nutrients.kcal ?? 0)}</span>
          <button class="icon-btn" aria-label={`Remove ${item.name}`} onClick={() =>
            repo.saveMeal({ ...meal, items: meal.items.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <div class="btn-row">
        <button class="btn small" onClick={async () => {
          const name = prompt('Rename meal', meal.name)?.trim();
          if (name) await repo.saveMeal({ ...meal, name });
        }}>Rename</button>
        <button class="btn small danger" onClick={async () => {
          if (confirm(`Delete saved meal "${meal.name}"?`)) await repo.deleteSavedMeal(meal.id!);
        }}>Delete</button>
      </div>
    </Card>
  );
}
