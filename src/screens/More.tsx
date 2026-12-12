/** The More tab and its sub-screens: profile & goal, my foods, settings, backup. */
import { useState } from 'preact/hooks';
import { formatUK, toISODate, type ISODate } from '../core/dates';
import { computeTrend, trendOn } from '../core/trend';
import { db } from '../data/db';
import { backupFileName, downloadFile, exportBackup, restoreBackup, shareFile, validateBackup } from '../data/backup';
import { buildDailyCsv, buildEntriesCsv, buildWeighInsCsv } from '../data/exports';
import { parseWeighInsCsv } from '../data/csv';
import { repo } from '../data/repo';
import type { Food, GoalPeriod, Settings } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate, useChanged, useLeaveGuard } from '../router';
import { Card, Header, NumField, Segmented } from '../ui/components';
import { kcalPer, parseNum } from '../ui/format';
import { ProfileForm } from './ProfileForm';
import { matchesWords } from '../ui/FoodPicker';

export function More(props: { settings: Settings }) {
  const last = props.settings.lastBackupAt;
  const counts = useLive(
    async () => ({ foods: await db.foods.count(), recipes: await db.recipes.count(), meals: await db.savedMeals.count() }),
    [],
    undefined,
  );
  const item = (label: string, sub: string | undefined, go: () => void) => (
    <button onClick={go}>
      <span class="menu-label">{label}</span>
      {sub && <span class="muted menu-sub">{sub}</span>}
    </button>
  );
  const plural = (n: number | undefined, word: string) => (n === undefined ? undefined : `${n} ${word}${n === 1 ? '' : 's'}`);
  return (
    <main class="page">
      <h1>More</h1>
      <div class="menu">
        {item('Profile and goal', 'Height, activity, goal, goal weight, protein', () => navigate('more', 'profile'))}
        {item('My foods', `${plural(counts?.foods, 'food') ?? ''} · edit, add vitamins, favourite`, () => navigate('more', 'foods'))}
        {item('Recipes', `${plural(counts?.recipes, 'recipe') ?? ''} · home-made dishes from your foods`, () => navigate('more', 'recipes'))}
        {item('Saved meals', `${plural(counts?.meals, 'meal') ?? ''} · add a usual meal in one tap`, () => navigate('more', 'meals'))}
        {item('Settings', 'Units, day start time, maintenance maths, reminders', () => navigate('more', 'settings'))}
        {item('Backup and data', last ? `Last backup ${formatUK(toISODate(new Date(last)))} · export, restore, CSV` : 'Never backed up · export, restore, CSV', () => navigate('more', 'backup'))}
      </div>
      <p class="muted center-text">All data is stored only on this device.</p>
      <details class="explainer">
        <summary>Food data sources</summary>
        <p>
          <strong>UK food database</strong>: McCance and Widdowson's The Composition of Foods Integrated Dataset (CoFID
          2019), Public Health England. Contains public sector information licensed under the Open Government Licence v3.0.
        </p>
        <p>
          <strong>Open Food Facts</strong>: branded products and barcodes, from openfoodfacts.org, available under the
          Open Database Licence.
        </p>
        <p>
          Vitamin and mineral targets: UK Reference Nutrient Intakes for your sex and age (COMA 1991), SACN advice for
          vitamin D and fibre, and UK limits for salt, saturated fat and alcohol.
        </p>
      </details>
    </main>
  );
}

export function ProfileScreen(props: { today: ISODate; settings: Settings }) {
  const goal = useLive<GoalPeriod | undefined | null>(() => repo.goalOn(props.today), [props.today], null);
  const trendKg = useLive(async () => trendOn(computeTrend(await db.weighIns.toArray()), props.today), [props.today], undefined);
  if (goal === null) return <main class="page"><Header title="Profile and goal" back /></main>;
  return (
    <main class="page">
      <Header title="Profile and goal" back />
      <p class="muted">
        Changing your goal starts a new phase: the next {props.settings.settleDays} days are left out of the maintenance
        maths while water and glycogen settle.
      </p>
      <ProfileForm
        today={props.today}
        settings={props.settings}
        goal={goal}
        currentWeightKg={trendKg}
        submitLabel="Save"
        onSubmit={async (r) => {
          await db.saveSettings({ weightUnit: r.weightUnit, proteinGPerKg: r.proteinGPerKg, goalWeightKg: r.goalWeightKg, profile: r.profile });
          await repo.setGoal(props.today, r.goal.type, r.goal.weeklyRateKg);
          goBack('more');
        }}
      />
    </main>
  );
}

export function FoodsScreen() {
  const foods = useLive(() => db.foods.orderBy('name').toArray(), [], [] as Food[]);
  const [q, setQ] = useState('');
  const list = foods.filter((f) => matchesWords(`${f.name} ${f.brand ?? ''}`, q));
  return (
    <main class="page">
      <Header title="My foods" back action={<button class="link" onClick={() => navigate('food', 'new')}>+ New</button>} />
      <input class="search" type="search" placeholder="Search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="list">
        {list.map((f) => (
          <button class="entry" onClick={() => navigate('food', f.id!)}>
            <span class="entry-name">{f.favourite ? '★ ' : ''}{f.name}{f.brand && <span class="muted"> · {f.brand}</span>}</span>
            <span class="entry-kcal muted">{kcalPer(f)}</span>
          </button>
        ))}
      </div>
      {foods.length === 0 && <p class="muted center-text">No foods yet.</p>}
    </main>
  );
}

export function SettingsScreen(props: { settings: Settings }) {
  const s = props.settings;
  const [energy, setEnergy] = useState(String(s.energyPerKg));
  const [windowDays, setWindowDays] = useState(String(s.windowDays));
  const [settle, setSettle] = useState(String(s.settleDays));
  const [dayStart, setDayStart] = useState(String(s.dayStartHour));
  const [saved, setSaved] = useState(false);
  const [saves, setSaves] = useState(0);
  useLeaveGuard(useChanged({ energy, windowDays, settle, dayStart }, saves), 'Leave without saving these settings?');

  const e = parseNum(energy), w = parseNum(windowDays), st = parseNum(settle), d = parseNum(dayStart);
  const valid = e >= 3000 && e <= 9500 && w >= 14 && w <= 28 && st >= 0 && st <= 14 && Number.isInteger(d) && d >= 0 && d <= 8;

  async function save() {
    await db.saveSettings({ energyPerKg: e, windowDays: Math.round(w), settleDays: Math.round(st), dayStartHour: d });
    setSaved(true);
    setSaves((n) => n + 1);
  }

  return (
    <main class="page">
      <Header title="Settings" back />
      <Card>
        <div class="field">
          <span class="field-label">Weight units</span>
          <Segmented options={[{ value: 'kg', label: 'kg' }, { value: 'st-lb', label: 'st / lb' }]}
            value={s.weightUnit} onChange={(u) => db.saveSettings({ weightUnit: u })} />
        </div>
        <NumField label="New day starts at (hour, 0–8)" value={dayStart} onInput={setDayStart} suffix=":00" />
        <p class="muted">Food logged before this time counts towards the previous day.</p>
      </Card>
      <Card>
        <h2>Maintenance algorithm</h2>
        <NumField label="Energy per kg of weight change" value={energy} onInput={setEnergy} suffix="kcal" />
        <p class="muted">
          7,700 is the usual figure for body fat. Range allowed: 3,000–9,500. When you're lean, lifting and gaining
          slowly, part of the gain is muscle, which stores far less energy per kg, so the true figure may be nearer
          5,000–6,000. Your daily target still steers you to the weekly rate you chose either way, because it's
          corrected by what your weight actually does. This setting mainly changes the maintenance number shown.
        </p>
        <NumField label="Window" value={windowDays} onInput={setWindowDays} suffix="days" />
        <p class="muted">
          14–28 days. Longer is steadier but slower to notice real changes. 21 is a good balance with daily weigh-ins.
        </p>
        <NumField label="Settle days after a goal change" value={settle} onInput={setSettle} suffix="days" />
      </Card>
      <Card>
        <div class="field">
          <span class="field-label">Backup reminder</span>
          <Segmented
            options={[{ value: '7', label: 'Weekly' }, { value: '14', label: '2 weeks' }, { value: '30', label: 'Monthly' }, { value: '0', label: 'Off' }]}
            value={String(s.backupReminderDays) as '7' | '14' | '30' | '0'}
            onChange={(v) => db.saveSettings({ backupReminderDays: Number(v) })}
          />
        </div>
      </Card>
      {!valid && <p class="warning warning">Some values are out of range.</p>}
      <button class="btn primary block" disabled={!valid} onClick={save}>{saved ? 'Saved ✓' : 'Save'}</button>
    </main>
  );
}

export function BackupScreen(props: { today: ISODate; settings: Settings }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [new File(['x'], 'x.json', { type: 'application/json' })] });

  async function backupText() {
    return JSON.stringify(await exportBackup(db));
  }
  async function doShare() {
    setBusy(true);
    const ok = await shareFile(backupFileName(), await backupText());
    if (ok) {
      await db.saveSettings({ lastBackupAt: Date.now(), backupSnoozedUntil: undefined });
      setMsg('Backup shared.');
    }
    setBusy(false);
  }
  async function doDownload() {
    downloadFile(backupFileName(), await backupText());
    await db.saveSettings({ lastBackupAt: Date.now(), backupSnoozedUntil: undefined });
    setMsg('Backup saved to your Downloads folder.');
  }
  async function doImport(file: File) {
    try {
      const backup = validateBackup(JSON.parse(await file.text()));
      const hasData = (await db.entries.count()) + (await db.weighIns.count()) > 0;
      if (!confirm(`Replace ALL current data with the backup from ${formatUK(toISODate(new Date(backup.exportedAt)))}?` +
        (hasData ? ' A copy of your current data is saved to Downloads first, just in case.' : ''))) return;
      // Safety net: keep what's on the phone now before it's replaced.
      if (hasData) downloadFile(backupFileName().replace('.json', '-before-restore.json'), await backupText());
      await restoreBackup(db, backup);
      setMsg('Backup restored.');
    } catch (err) {
      setMsg(`Couldn't restore: ${(err as Error).message}`);
    }
  }
  async function csv(kind: 'daily' | 'entries' | 'weight') {
    setBusy(true);
    const date = props.today;
    const text =
      kind === 'daily' ? await buildDailyCsv(db, props.today) : kind === 'entries' ? await buildEntriesCsv(db) : await buildWeighInsCsv(db);
    const name = `calorie-tracker-${kind === 'daily' ? 'daily-summary' : kind === 'entries' ? 'food-log' : 'weigh-ins'}-${date}.csv`;
    if (!(await shareFile(name, text, 'text/csv'))) downloadFile(name, text, 'text/csv');
    setBusy(false);
  }
  async function importWeights(file: File) {
    const { weighIns, skipped } = parseWeighInsCsv(await file.text());
    if (weighIns.length === 0) {
      setMsg(`No weigh-ins found. ${skipped.length ? `First problem: line ${skipped[0]!.line}, ${skipped[0]!.reason}.` : ''}`);
      return;
    }
    const existing = await db.weighIns.where('date').anyOf(weighIns.map((w) => w.date)).count();
    const note = existing ? ` ${existing} of these dates already have a weigh-in, which will be replaced.` : '';
    if (!confirm(`Import ${weighIns.length} weigh-ins (${formatUK(weighIns[0]!.date)} to ${formatUK(weighIns[weighIns.length - 1]!.date)})?${note}`)) return;
    await db.weighIns.bulkPut(weighIns);
    setMsg(`Imported ${weighIns.length} weigh-ins.${skipped.length ? ` Skipped ${skipped.length} line(s) (e.g. line ${skipped[0]!.line}: ${skipped[0]!.reason}).` : ''}`);
  }

  return (
    <main class="page">
      <Header title="Backup and data" back />
      <Card>
        <h2>Full backup</h2>
        <p>
          Your data lives only on this phone. If you clear the browser's data for this site, uninstall the app or lose the
          phone, it's gone. Back up now and then, and keep the file somewhere safe, e.g. Google Drive.
        </p>
        {canShare && <button class="btn primary block" disabled={busy} onClick={doShare}>Back up to Drive, email…</button>}
        <button class={`btn block ${canShare ? '' : 'primary'}`} onClick={doDownload}>Save backup to Downloads</button>
        <label class="btn block file-btn">
          Restore from a backup…
          <input type="file" accept="application/json,.json" onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) doImport(f);
          }} />
        </label>
        <p class="muted">
          {props.settings.lastBackupAt ? `Last backup: ${formatUK(toISODate(new Date(props.settings.lastBackupAt)))}.` : 'Never backed up.'}
          {' '}A backup contains everything: foods, recipes, meals, diary, weights, goals and settings.
        </p>
      </Card>
      <Card>
        <h2>Spreadsheets (CSV)</h2>
        <p class="muted">For Excel or Google Sheets. These are for looking at your data, not for restoring it.</p>
        <button class="btn block" disabled={busy} onClick={() => csv('daily')}>Daily summary</button>
        <p class="muted">One row per day: calories, macros, complete, tags, weight, trend, maintenance estimate, target.</p>
        <button class="btn block" disabled={busy} onClick={() => csv('entries')}>Food log</button>
        <p class="muted">Every item you've logged.</p>
        <button class="btn block" disabled={busy} onClick={() => csv('weight')}>Weigh-ins</button>
      </Card>
      <Card>
        <h2>Import weigh-ins (CSV)</h2>
        <p class="muted">
          Two columns: date (DD/MM/YYYY or YYYY-MM-DD) and weight in kg. A header row is optional. If the header says
          "lb", weights are treated as pounds.
        </p>
        <label class="btn block file-btn">
          Choose CSV file…
          <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) importWeights(f);
          }} />
        </label>
      </Card>
      {msg && <p class="banner">{msg}</p>}
    </main>
  );
}
