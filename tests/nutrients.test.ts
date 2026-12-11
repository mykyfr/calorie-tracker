import { describe, expect, it } from 'vitest';
import { personalTargets } from '../src/core/drv';
import { nutrientReport, type ReportDay } from '../src/core/nutrientReport';

describe('personal targets', () => {
  it('uses UK RNIs for a man aged 21', () => {
    const t = personalTargets({ sex: 'male', age: 21, weightKg: 63 });
    expect(t.iron!.amount).toBe(8.7);
    expect(t.zinc!.amount).toBe(9.5);
    expect(t.vitaminD!.amount).toBe(10);
    expect(t.vitaminK!.amount).toBe(63);
    expect(t.salt).toMatchObject({ amount: 6, kind: 'max' });
    expect(t.saturatedFat!.amount).toBe(30);
  });
  it('differs for women and teenagers', () => {
    expect(personalTargets({ sex: 'female', age: 30, weightKg: 60 }).iron!.amount).toBe(14.8);
    expect(personalTargets({ sex: 'female', age: 55, weightKg: 60 }).iron!.amount).toBe(8.7);
    expect(personalTargets({ sex: 'male', age: 17, weightKg: 60 }).calcium!.amount).toBe(1000);
  });
  it('scales thiamin, niacin and B6 with what you eat (bulking needs more)', () => {
    const t = personalTargets({ sex: 'male', age: 21, weightKg: 63, kcalPerDay: 3000, proteinPerDay: 130 });
    expect(t.thiamin!.amount).toBe(1.2);
    expect(t.niacin!.amount).toBe(19.8);
    expect(t.vitaminB6!.amount).toBe(1.95);
    // Below the table values, the table wins.
    expect(personalTargets({ sex: 'male', age: 21, weightKg: 63, kcalPerDay: 1500, proteinPerDay: 50 }).thiamin!.amount).toBe(1.0);
  });
});

describe('nutrient report', () => {
  const targets = personalTargets({ sex: 'male', age: 21, weightKg: 63 });
  // Vitamin C 20 mg/day from "Apple", 30 mg on 2 days from "Orange"; iron data missing for the big meal.
  const day = (date: string, complete: boolean, orange: boolean): ReportDay => ({
    date,
    complete,
    entries: [
      { name: 'Apple', nutrients: { kcal: 100, vitaminC: 0.02, iron: 0.0005, salt: 3 } },
      ...(orange ? [{ name: 'Orange', nutrients: { kcal: 100, vitaminC: 0.03 } }] : []),
      { name: 'Takeaway', nutrients: { kcal: 800, salt: 5 } },
    ],
  });
  const days = [day('2026-12-14', true, true), day('2026-12-15', true, false), day('2026-12-16', true, true), day('2026-12-17', false, true)];
  const r = nutrientReport(days, targets);
  const line = (id: string) => r.lines.find((l) => l.id === id)!;

  it('averages complete days only', () => {
    expect(r.days).toHaveLength(3);
    expect(line('vitaminC').average).toBeCloseTo((20 + 30 + 20 + 0 + 20 + 30) / 3, 6); // (50+20+50)/3 = 40
    expect(line('vitaminC').daysMet).toBe(2); // 40 mg target met on the two orange days
  });
  it('works out data coverage by calories and refuses to judge with too little', () => {
    expect(line('vitaminC').coverage).toBeCloseTo(500 / 2900, 6);
    expect(line('vitaminC').status).toBe('unknown');
    expect(r.focus.map((l) => l.id)).not.toContain('vitaminC');
  });
  it('flags limits that are exceeded on average', () => {
    expect(line('salt').average).toBe(8);
    expect(line('salt').status).toBe('over');
    expect(r.over[0]!.id).toBe('salt');
  });
  it('lists where a nutrient came from', () => {
    expect(line('salt').sources[0]).toEqual({ name: 'Takeaway', share: 15 / 24 });
  });
  it('focuses on the lowest nutrients that have enough data', () => {
    const good: ReportDay[] = [1, 2, 3].map((i) => ({
      date: `2026-12-1${i}`,
      complete: true,
      entries: [{ name: 'Food', nutrients: { kcal: 2500, vitaminC: 0.08, iron: 0.004, zinc: 0.009, calcium: 0.2 } }],
    }));
    const g = nutrientReport(good, targets);
    expect(g.focus.map((l) => [l.id, l.status])).toEqual([
      ['calcium', 'low'], // 200 / 700
      ['iron', 'low'], // 4 / 8.7
      ['zinc', 'under'], // 9 / 9.5
    ]);
    expect(g.lines.find((l) => l.id === 'vitaminC')!.status).toBe('ok');
  });
  it('falls back to logged days if none are complete', () => {
    const r2 = nutrientReport([day('2026-12-14', false, true)], targets);
    expect(r2.usedIncompleteDays).toBe(true);
    expect(r2.days).toHaveLength(1);
  });
});
