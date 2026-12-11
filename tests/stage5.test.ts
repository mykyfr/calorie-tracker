import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { TrackerDB } from '../src/data/db';
import { Repo } from '../src/data/repo';
import { buildDailyCsv, buildEntriesCsv, buildWeighInsCsv } from '../src/data/exports';
import { parseWeighInsCsv, toCsv, weighInsCsv } from '../src/data/csv';
import { backupDue } from '../src/data/backup';

describe('toCsv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(toCsv([['a,b', 'say "hi"', 'two\nlines', 1.23456, true, undefined]])).toBe(
      '"a,b","say ""hi""","two\nlines",1.235,yes,\r\n',
    );
  });
  it('stops text running as a spreadsheet formula', () => {
    expect(toCsv([['=HYPERLINK("x")', '+44', '-5', '@SUM(A1)', 'plain']])).toBe(
      `"'=HYPERLINK(""x"")",'+44,'-5,'@SUM(A1),plain\r\n`,
    );
    // Real negative numbers stay numbers.
    expect(toCsv([[-0.5]])).toBe('-0.5\r\n');
  });
});

describe('parseWeighInsCsv', () => {
  it('reads DD/MM/YYYY and ISO dates with no header', () => {
    const r = parseWeighInsCsv('12/12/2026,63.2\n2026-12-13,63.4\n');
    expect(r.weighIns).toEqual([
      { date: '2026-12-12', kg: 63.2 },
      { date: '2026-12-13', kg: 63.4 },
    ]);
    expect(r.skipped).toEqual([]);
  });
  it('finds the columns from a header and converts pounds', () => {
    const r = parseWeighInsCsv('Notes;Date;Weight (lb)\nmorning;14/12/2026;140\n');
    expect(r.weighIns).toEqual([{ date: '2026-12-14', kg: 63.5 }]);
  });
  it('skips bad rows and says why', () => {
    const r = parseWeighInsCsv('Date,Weight\n31/02/2026,63\n15/12/2026,abc\n16/12/2026,6.3\n17/12/2026,63\n');
    expect(r.weighIns).toEqual([{ date: '2026-12-17', kg: 63 }]);
    expect(r.skipped.map((s) => [s.line, s.reason])).toEqual([
      [2, 'date not recognised'],
      [3, 'weight not a number'],
      [4, 'weight out of range'],
    ]);
  });
  it('keeps the last value when a date repeats', () => {
    const r = parseWeighInsCsv('12/12/2026,63\n12/12/2026,64\n');
    expect(r.weighIns).toEqual([{ date: '2026-12-12', kg: 64 }]);
  });
  it('reads back its own weigh-in export', () => {
    const csv = weighInsCsv(
      [{ date: '2026-12-12', kg: 63.1, time: '08:10' }, { date: '2026-12-13', kg: 63.3 }],
      [{ date: '2026-12-12', trend: 63.1, weight: 63.1 }, { date: '2026-12-13', trend: 63.12, weight: 63.3 }] as never,
    );
    expect(parseWeighInsCsv(csv).weighIns).toEqual([
      { date: '2026-12-12', kg: 63.1 },
      { date: '2026-12-13', kg: 63.3 },
    ]);
  });
});

describe('backupDue', () => {
  const DAY = 86_400_000;
  const start = Date.UTC(2026, 11, 12);
  it('is not due before the reminder period has passed', () => {
    expect(backupDue({ backupReminderDays: 14 }, start + 13 * DAY, start).due).toBe(false);
    expect(backupDue({ backupReminderDays: 14 }, start + 14 * DAY, start)).toEqual({ due: true, daysSince: undefined });
  });
  it('counts from the last backup', () => {
    const last = start + 20 * DAY;
    expect(backupDue({ backupReminderDays: 14, lastBackupAt: last }, last + 10 * DAY, start).due).toBe(false);
    expect(backupDue({ backupReminderDays: 14, lastBackupAt: last }, last + 15 * DAY, start)).toEqual({ due: true, daysSince: 15 });
  });
  it('respects snooze and "off"', () => {
    const now = start + 30 * DAY;
    expect(backupDue({ backupReminderDays: 14, backupSnoozedUntil: now + DAY }, now, start).due).toBe(false);
    expect(backupDue({ backupReminderDays: 0 }, now, start).due).toBe(false);
    expect(backupDue({ backupReminderDays: 14 }, now, undefined).due).toBe(false);
  });
});

describe('CSV exports from the database', () => {
  it('builds the food log, daily summary and weigh-in files', async () => {
    const db = new TrackerDB('csv-' + Math.random());
    const repo = new Repo(db);
    await repo.quickAdd('2026-12-12', 'lunch', { kcal: 850, protein: 30 }, 'Meal deal, "large"');
    await repo.quickAdd('2026-12-12', 'dinner', { kcal: 700 }, 'Pasta');
    await repo.setComplete('2026-12-12', true);
    await repo.saveWeighIn({ date: '2026-12-12', kg: 63.2 });

    const entries = (await buildEntriesCsv(db)).split('\r\n');
    expect(entries[0]).toMatch(/^Date,Meal,Food,Amount,Unit,Grams,Energy \(kcal\),Protein \(g\)/);
    expect(entries[1]).toMatch(/^12\/12\/2026,Lunch,"Meal deal, ""large""",/);

    const daily = (await buildDailyCsv(db, '2026-12-12')).split('\r\n');
    expect(daily[1]).toMatch(/^12\/12\/2026,1550,30,,,yes,,63.2,63.2,/);

    const weights = await buildWeighInsCsv(db);
    expect(parseWeighInsCsv(weights).weighIns).toEqual([{ date: '2026-12-12', kg: 63.2 }]);
  });
});
