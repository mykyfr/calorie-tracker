/** The More tab and its sub-screens: profile & goal, my foods, settings, backup. */
import { useState } from 'preact/hooks';
import { formatUK, type ISODate } from '../core/dates';
import { computeTrend, trendOn } from '../core/trend';
import { db } from '../data/db';
import { downloadFile, exportBackup, restoreBackup, validateBackup } from '../data/backup';
import { repo } from '../data/repo';
import type { Food, GoalPeriod, Settings } from '../data/types';
import { useLive } from '../hooks';
import { goBack, navigate } from '../router';
import { Card, Header, NumField, Segmented } from '../ui/components';
import { kcal, parseNum } from '../ui/format';
import { ProfileForm } from './ProfileForm';

export function More(props: { settings: Settings }) {
  const last = props.settings.lastBackupAt;
  return (
    <main class="page">
      <h1>More</h1>
      <div class="menu">
        <button onClick={() => navigate('more', 'profile')}>Profile and goal</button>
        <button onClick={() => navigate('more', 'foods')}>My foods</button>
        <button onClick={() => navigate('more', 'recipes')}>Recipes</button>
        <button onClick={() => navigate('more', 'meals')}>Saved meals</button>
        <button onClick={() => navigate('more', 'settings')}>Settings</button>
        <button onClick={() => navigate('more', 'backup')}>
          Backup and restore
          <span class="muted"> · {last ? `last ${formatUK(new Date(last).toISOString().slice(0, 10))}` : 'never backed up'}</span>
        </button>
      </div>
      <p class="muted center-text">All data is stored only on this device.</p>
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
          await db.saveSettings({ weightUnit: r.weightUnit, proteinGPerKg: r.proteinGPerKg, profile: r.profile });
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
  const list = foods.filter((f) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <main class="page">
      <Header title="My foods" back action={<button class="link" onClick={() => navigate('food', 'new')}>+ New</button>} />
      <input class="search" type="search" placeholder="Search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="list">
        {list.map((f) => (
          <button class="entry" onClick={() => navigate('food', f.id!)}>
            <span class="entry-name">{f.favourite ? '★ ' : ''}{f.name}{f.brand && <span class="muted"> · {f.brand}</span>}</span>
            <span class="entry-kcal muted">{kcal(f.per100g.kcal)} /100 g</span>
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

  const e = parseNum(energy), w = parseNum(windowDays), st = parseNum(settle), d = parseNum(dayStart);
  const valid = e >= 3000 && e <= 9500 && w >= 14 && w <= 28 && st >= 0 && st <= 14 && Number.isInteger(d) && d >= 0 && d <= 8;

  async function save() {
    await db.saveSettings({ energyPerKg: e, windowDays: Math.round(w), settleDays: Math.round(st), dayStartHour: d });
    setSaved(true);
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
        <p class="muted">7,700 is the usual figure for body fat. Range allowed: 3,000–9,500.</p>
        <NumField label="Window" value={windowDays} onInput={setWindowDays} suffix="days" />
        <p class="muted">
          14–28 days. Longer is steadier but slower to notice real changes. 21 is a good balance with daily weigh-ins.
        </p>
        <NumField label="Settle days after a goal change" value={settle} onInput={setSettle} suffix="days" />
      </Card>
      {!valid && <p class="warning warning">Some values are out of range.</p>}
      <button class="btn primary block" disabled={!valid} onClick={save}>{saved ? 'Saved ✓' : 'Save'}</button>
    </main>
  );
}

export function BackupScreen(props: { settings: Settings }) {
  const [msg, setMsg] = useState('');
  async function doExport() {
    const backup = await exportBackup(db);
    const date = new Date().toISOString().slice(0, 10);
    downloadFile(`calorie-tracker-backup-${date}.json`, JSON.stringify(backup));
    await db.saveSettings({ lastBackupAt: Date.now() });
    setMsg('Backup saved to your Downloads folder.');
  }
  async function doImport(file: File) {
    try {
      const backup = validateBackup(JSON.parse(await file.text()));
      if (!confirm(`Replace ALL current data with the backup from ${backup.exportedAt.slice(0, 10)}? This can't be undone.`)) return;
      await restoreBackup(db, backup);
      setMsg('Backup restored.');
    } catch (err) {
      setMsg(`Couldn't restore: ${(err as Error).message}`);
    }
  }
  return (
    <main class="page">
      <Header title="Backup and restore" back />
      <Card>
        <p>
          Your data lives only on this phone. If you clear Chrome's site data or lose the phone, it's gone. Save a backup
          now and then, and keep a copy somewhere safe (Google Drive, email it to yourself).
        </p>
        <button class="btn primary block" onClick={doExport}>Save backup file</button>
        <label class="btn block file-btn">
          Restore from backup…
          <input type="file" accept="application/json,.json" onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            if (f) doImport(f);
          }} />
        </label>
        {msg && <p class="muted">{msg}</p>}
        {props.settings.lastBackupAt && (
          <p class="muted">Last backup: {formatUK(new Date(props.settings.lastBackupAt).toISOString().slice(0, 10))}</p>
        )}
      </Card>
    </main>
  );
}
