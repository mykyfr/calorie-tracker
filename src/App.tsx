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
 *   #/nutrition/date          all nutrients for a day
 *   #/nutrients               vitamins and minerals over 7–28 days
 *   #/weight  #/insights
 *   #/more[/profile|foods|recipes|meals|settings|backup]
 */
import { useSettings, useToday } from './hooks';
import { useRoute } from './router';
import { Today } from './screens/Today';
import { AddFood, LogAmount, LogRecipe } from './screens/AddFood';
import { RecipeEditor, RecipesScreen, SavedMealsScreen } from './screens/Recipes';
import { EditEntry } from './screens/EditEntry';
import { FoodEditor } from './screens/FoodEditor';
import { Nutrition } from './screens/Nutrition';
import { NutrientReport } from './screens/NutrientReport';
import { Weight } from './screens/Weight';
import { Insights } from './screens/Insights';
import { BackupScreen, FoodsScreen, More, ProfileScreen, SettingsScreen } from './screens/More';
import { Setup } from './screens/Setup';

const TABS = [
  { id: 'today', label: 'Today', icon: '🍽️' },
  { id: 'weight', label: 'Weight', icon: '⚖️' },
  { id: 'insights', label: 'Insights', icon: '📈' },
  { id: 'more', label: 'More', icon: '☰' },
];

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
    case 'entry':
      screen = a ? <EditEntry id={Number(a)} settings={settings} /> : null;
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
          <a href={`#/${t.id}`} class={activeTab === t.id ? 'on' : ''} aria-current={activeTab === t.id ? 'page' : undefined}>
            <span aria-hidden="true">{t.icon}</span>
            {t.label}
          </a>
        ))}
      </nav>
    </>
  );
}
