/** The on-device database, using an in-memory IndexedDB. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { TrackerDB } from '../src/data/db';

describe('database', () => {
  it('stores entries and builds daily totals for the algorithm', async () => {
    const db = new TrackerDB('test-' + Math.random());
    await db.entries.bulkAdd([
      { date: '2026-12-10', meal: 'breakfast', kind: 'quick', name: 'Oats', amount: 1, unit: 'portion', nutrients: { kcal: 500 }, createdAt: 1 },
      { date: '2026-12-10', meal: 'dinner', kind: 'quick', name: 'Pasta', amount: 1, unit: 'portion', nutrients: { kcal: 900, protein: 40 }, createdAt: 2 },
      { date: '2026-12-11', meal: 'lunch', kind: 'quick', name: 'Wrap', amount: 1, unit: 'portion', nutrients: { kcal: 600 }, createdAt: 3 },
    ]);
    await db.days.put({ date: '2026-12-10', complete: true, tags: ['high-salt'] });
    const data = await db.dayData('2026-12-01', '2026-12-31');
    expect(data).toEqual([
      { date: '2026-12-10', kcal: 1400, protein: 40, complete: true, tags: ['high-salt'] },
      { date: '2026-12-11', kcal: 600, protein: 0, complete: false, tags: [] },
    ]);
  });

  it('one weigh-in per day (same date overwrites)', async () => {
    const db = new TrackerDB('test-' + Math.random());
    await db.weighIns.put({ date: '2026-12-11', kg: 63.2 });
    await db.weighIns.put({ date: '2026-12-11', kg: 63.0 });
    expect(await db.weighIns.count()).toBe(1);
    expect((await db.weighIns.get('2026-12-11'))!.kg).toBe(63.0);
  });

  it('settings fall back to UK defaults', async () => {
    const db = new TrackerDB('test-' + Math.random());
    const s = await db.getSettings();
    expect(s.weightUnit).toBe('kg');
    expect(s.dayStartHour).toBe(4);
    expect(s.energyPerKg).toBe(7700);
    await db.saveSettings({ windowDays: 28 });
    expect((await db.getSettings()).windowDays).toBe(28);
  });
});
