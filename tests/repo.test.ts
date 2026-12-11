/** Data actions, the estimate service and backups, against an in-memory IndexedDB. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { TrackerDB } from '../src/data/db';
import { Repo } from '../src/data/repo';
import { computeHistory, computeSnapshot } from '../src/data/estimate';
import { exportBackup, restoreBackup, validateBackup } from '../src/data/backup';
import { addDays } from '../src/core/dates';
import type { Food } from '../src/data/types';

function fresh() {
  const db = new TrackerDB('test-' + Math.random());
  return { db, repo: new Repo(db) };
}

const OATS: Omit<Food, 'createdAt' | 'updatedAt'> = {
  source: 'custom',
  name: 'Oats',
  per100g: { kcal: 375, protein: 11, carbs: 60, fat: 8 },
  servings: [{ label: '1 bowl', grams: 50 }],
  favourite: false,
};

describe('logging food', () => {
  it('logs by grams with scaled nutrients', async () => {
    const { db, repo } = fresh();
    const id = await repo.saveFood(OATS);
    const food = (await db.foods.get(id))!;
    const entryId = await repo.logFood(food, '2026-12-12', 'breakfast', { grams: 80 });
    const e = (await db.entries.get(entryId))!;
    expect(e.nutrients.kcal).toBeCloseTo(300);
    expect(e.unit).toBe('g');
    expect((await db.foods.get(id))!.lastUsedAt).toBeGreaterThan(0);
  });

  it('logs by serving', async () => {
    const { db, repo } = fresh();
    const food = (await db.foods.get(await repo.saveFood(OATS)))!;
    const e = (await db.entries.get(await repo.logFood(food, '2026-12-12', 'breakfast', { serving: food.servings[0]!, count: 2 })))!;
    expect(e.grams).toBe(100);
    expect(e.nutrients.kcal).toBeCloseTo(375);
    expect(e.servingLabel).toBe('1 bowl');
  });

  it('editing the amount rescales, and editing the food later leaves history alone', async () => {
    const { db, repo } = fresh();
    const id = await repo.saveFood(OATS);
    const entryId = await repo.logFood((await db.foods.get(id))!, '2026-12-12', 'breakfast', { grams: 100 });
    await repo.updateEntryAmount(entryId, 50);
    expect((await db.entries.get(entryId))!.nutrients.kcal).toBeCloseTo(187.5);
    await repo.saveFood({ ...(await db.foods.get(id))!, per100g: { kcal: 999 } });
    expect((await db.entries.get(entryId))!.nutrients.kcal).toBeCloseTo(187.5);
  });

  it('quick add drops blank macros', async () => {
    const { db, repo } = fresh();
    const id = await repo.quickAdd('2026-12-12', 'lunch', { kcal: 650, protein: 30, carbs: NaN });
    expect((await db.entries.get(id))!.nutrients).toEqual({ kcal: 650, protein: 30 });
  });

  it('complete flag and tags', async () => {
    const { db, repo } = fresh();
    await repo.setComplete('2026-12-12', true);
    await repo.toggleTag('2026-12-12', 'high-salt');
    await repo.toggleTag('2026-12-12', 'alcohol');
    await repo.toggleTag('2026-12-12', 'high-salt');
    expect(await db.days.get('2026-12-12')).toEqual({ date: '2026-12-12', complete: true, tags: ['alcohol'] });
  });

  it('rejects silly weigh-ins', async () => {
    const { repo } = fresh();
    await expect(repo.saveWeighIn({ date: '2026-12-12', kg: 6.3 })).rejects.toThrow();
  });
});

describe('goals', () => {
  it('records goal history; same-day change replaces; identical goal is a no-op', async () => {
    const { db, repo } = fresh();
    await repo.setGoal('2026-12-12', 'gain', 0.25);
    await repo.setGoal('2026-12-12', 'gain', 0.3); // same day: replaces
    await repo.setGoal('2026-12-20', 'gain', 0.3); // unchanged: no new phase
    await repo.setGoal('2027-01-10', 'maintain', 0.3);
    const goals = await db.goals.toArray();
    expect(goals).toEqual([
      { startDate: '2026-12-12', type: 'gain', weeklyRateKg: 0.3 },
      { startDate: '2027-01-10', type: 'maintain', weeklyRateKg: 0 },
    ]);
    expect((await repo.goalOn('2026-12-31'))!.type).toBe('gain');
    expect((await repo.goalOn('2027-02-01'))!.type).toBe('maintain');
  });
});

describe('snapshot (estimate + target from stored data)', () => {
  it('no profile: nothing to compute', async () => {
    const { db } = fresh();
    expect(await computeSnapshot(db, '2026-12-12')).toBeUndefined();
  });

  it('day one: formula estimate and target from setup weight', async () => {
    const { db, repo } = fresh();
    await repo.saveProfile({ sex: 'male', birthDate: '2005-06-01', heightCm: 177.8, activityFactor: 1.55, startWeightKg: 63 });
    await repo.setGoal('2026-12-12', 'gain', 0.25);
    await db.saveSettings({ proteinGPerKg: 1.8 });
    const s = (await computeSnapshot(db, '2026-12-12'))!;
    expect(s.estimate.kcal).toBeCloseTo(2543.9, 0);
    expect(s.target!.kcal).toBeCloseTo(2543.9 + 275, 0);
    expect(s.target!.proteinG).toBeCloseTo(113.4, 1);
    expect(s.weightFromTrend).toBe(false);
  });

  it('after 5 weeks of logging, the estimate follows the data', async () => {
    const { db, repo } = fresh();
    await repo.saveProfile({ sex: 'male', birthDate: '2005-06-01', heightCm: 177.8, activityFactor: 1.55, startWeightKg: 63 });
    const start = '2026-12-12';
    await repo.setGoal(start, 'gain', 0.25);
    // True maintenance 2,800, eating 3,100: +300/day.
    for (let i = 0; i < 35; i++) {
      const date = addDays(start, i);
      await repo.quickAdd(date, 'lunch', { kcal: 3100 });
      await repo.setComplete(date, true);
      await repo.saveWeighIn({ date, kg: 63 + (i * 300) / 7700 });
    }
    const s = (await computeSnapshot(db, addDays(start, 34)))!;
    expect(Math.abs(s.estimate.kcal - 2800)).toBeLessThan(60);
    expect(s.weightFromTrend).toBe(true);
  });
});

describe('weekly target', () => {
  it('target only changes on Mondays (or when the goal changes), even as the estimate moves', async () => {
    const { db, repo } = fresh();
    await repo.saveProfile({ sex: 'male', birthDate: '2005-06-01', heightCm: 177.8, activityFactor: 1.55, startWeightKg: 63 });
    const start = '2026-12-12'; // a Saturday
    await repo.setGoal(start, 'gain', 0.25);
    for (let i = 0; i < 42; i++) {
      const date = addDays(start, i);
      await repo.quickAdd(date, 'lunch', { kcal: 3100 });
      await repo.setComplete(date, true);
      await repo.saveWeighIn({ date, kg: 63 + (i * 300) / 7700 + (i % 3) * 0.2 });
    }
    const h = (await computeHistory(db, start, addDays(start, 41)))!;
    // Group targets by their basis date: every day in a week shares one target.
    const byBasis = new Map<string, Set<number>>();
    for (const s of h.snapshots) {
      const set = byBasis.get(s.targetBasisDate!) ?? new Set();
      set.add(Math.round(s.target!.kcal));
      byBasis.set(s.targetBasisDate!, set);
    }
    for (const [basis, targets] of byBasis) {
      expect(targets.size, `week from ${basis}`).toBe(1);
      expect(basis === start || new Date(basis + 'T12:00:00Z').getUTCDay() === 1).toBe(true); // goal start or Monday
    }
    // The daily estimate itself does move within a week.
    const estimates = new Set(h.snapshots.slice(16, 23).map((s) => Math.round(s.estimate.kcal)));
    expect(estimates.size).toBeGreaterThan(1);
  });
});

describe('backup', () => {
  it('round-trips all data', async () => {
    const { db, repo } = fresh();
    await repo.saveFood(OATS);
    await repo.quickAdd('2026-12-12', 'lunch', { kcal: 500 });
    await repo.saveWeighIn({ date: '2026-12-12', kg: 63.1 });
    const json = JSON.stringify(await exportBackup(db));

    const other = fresh();
    await other.repo.quickAdd('2026-01-01', 'lunch', { kcal: 1 }); // will be replaced
    await restoreBackup(other.db, validateBackup(JSON.parse(json)));
    expect(await other.db.entries.count()).toBe(1);
    expect((await other.db.weighIns.get('2026-12-12'))!.kg).toBe(63.1);
    expect((await other.db.foods.toArray())[0]!.name).toBe('Oats');
  });

  it('rejects files that are not backups', () => {
    expect(() => validateBackup({ hello: 1 })).toThrow(/isn't a Calorie Tracker backup/);
  });
});
