/**
 * App shell: picks the screen from the URL and shows the bottom tab bar.
 *
 * Routes:
 *   #/today[/date]            diary (default)
 *   #/add/date/meal           add food or quick-add
 *   #/log/date/meal/foodId    choose amount
 *   #/entry/id                edit a diary entry
 *   #/food/new|id[/date/meal[/barcode]]  create/edit a food
 *   #/logrecipe/date/meal/id  choose recipe amount
 *   #/recipe/new|id           create/edit a recipe
 *   #/meal/new|id             create/edit a saved meal
 *   #/nutrition/date          all nutrients for a day
 *   #/nutrients               vitamins and minerals over 7–28 days
 *   #/weight  #/insights
 *   #/more[/profile|foods|recipes|meals|settings|backup]
 */
import { useSettings, useToday } from './hooks';
import { navigate, useRoute } from './router';
import { Today } from './screens/Today';
import { AddFood, LogAmount, LogRecipe } from './screens/AddFood';
import { RecipeEditor, RecipesScreen, SavedMealEditor, SavedMealsScreen } from './screens/Recipes';
import { EditEntry } from './screens/EditEntry';
import { FoodEditor } from './screens/FoodEditor';
import { Nutrition } from './screens/Nutrition';
import { NutrientReport } from './screens/NutrientReport';
import { Weight } from './screens/Weight';
import { Insights } from './screens/Insights';
import { BackupScreen, FoodsScreen, More, ProfileScreen, SettingsScreen } from './screens/More';
import { Setup } from './screens/Setup';

/** Simple line icons (24×24, drawn with the text colour). */
const ICONS = {
  // Fork and knife
  today: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 3c-2 1.5-3 4-3 7h3v11',
  // Bathroom scale
  weight: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8.5 10a3.5 3.5 0 0 1 7 0M12 10l1.5-2',
  // Line chart
  insights: 'M3 3v18h18M7 15l4-4 3 3 6-6',
  // Menu
  more: 'M4 6h16M4 12h16M4 18h16',
};

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'weight', label: 'Weight' },
  { id: 'insights', label: 'Insights' },
  { id: 'more', label: 'More' },
] as const;

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function App() {
  const settings = useSettings();
  const today = useToday(settings?.dayStartHour);
  const route = useRoute();

  if (!settings) return null; // loading (a few milliseconds)
  if (!settings.profile) return <Setup today={today} settings={settings} />;

  const [section = 'today', a, b, c] = route;
  let screen;
  switch (section) {
    case 'add':
      screen = isDate(a) && b ? <AddFood date={a} meal={b} settings={settings} /> : null;
      break;
    case 'log':
      screen = isDate(a) && b && c ? <LogAmount date={a} meal={b} foodId={Number(c)} settings={settings} /> : null;
      break;
    case 'logrecipe':
      screen = isDate(a) && b && c ? <LogRecipe date={a} meal={b} recipeId={Number(c)} settings={settings} /> : null;
      break;
    case 'recipe':
      screen = a ? <RecipeEditor recipeId={a} /> : null;
      break;
    case 'meal':
      screen = a ? <SavedMealEditor mealId={a} /> : null;
      break;
    case 'entry':
      screen = a ? <EditEntry id={Number(a)} settings={settings} today={today} /> : null;
      break;
    case 'food':
      screen = a ? <FoodEditor foodId={a} date={isDate(b) ? b : undefined} meal={c} barcode={route[4]} /> : null;
      break;
    case 'nutrition':
      screen = isDate(a) ? <Nutrition date={a} settings={settings} /> : null;
      break;
    case 'nutrients':
      screen = <NutrientReport today={today} settings={settings} />;
      break;
    case 'weight':
      screen = <Weight today={today} settings={settings} />;
      break;
    case 'insights':
      screen = <Insights today={today} settings={settings} />;
      break;
    case 'more':
      screen =
        a === 'profile' ? <ProfileScreen today={today} settings={settings} />
        : a === 'foods' ? <FoodsScreen />
        : a === 'recipes' ? <RecipesScreen />
        : a === 'meals' ? <SavedMealsScreen />
        : a === 'settings' ? <SettingsScreen settings={settings} />
        : a === 'backup' ? <BackupScreen today={today} settings={settings} />
        : <More settings={settings} />;
      break;
  }
  // Default / unknown route: today's diary. A date in the future isn't allowed.
  screen ??= <Today date={isDate(a) && section === 'today' && a <= today ? a : today} today={today} settings={settings} />;

  const activeTab = TABS.some((t) => t.id === section) ? section : ['nutrition', 'add', 'log', 'logrecipe', 'entry'].includes(section) ? 'today' : section === 'nutrients' ? 'insights' : 'more';

  return (
    <>
      {screen}
      <nav class="tabbar">
        {TABS.map((t) => (
          <a href={`#/${t.id}`} class={activeTab === t.id ? 'on' : ''} aria-current={activeTab === t.id ? 'page' : undefined}
            onClick={(e) => { e.preventDefault(); navigate(t.id); }}>
            <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICONS[t.id]} />
            </svg>
            {t.label}
          </a>
        ))}
      </nav>
    </>
  );
}
