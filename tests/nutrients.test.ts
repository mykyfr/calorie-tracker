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
    expect(line('vitaminC').recorded).toBeCloseTo((20 + 30 + 20 + 0 + 20 + 30) / 3, 6); // (50+20+50)/3 = 40
  });
  it('works out data coverage by calories and refuses to judge with too little', () => {
    expect(line('vitaminC').coverage).toBeCloseTo(500 / 2900, 6);
    // Too little data to call it low, but the recorded 40 mg alone already meets the 40 mg target.
    expect(line('vitaminC').status).toBe('ok');
    expect(line('iron').status).toBe('unknown'); // 300 of 2,900 kcal listed iron, and that's short
    expect(r.focus.map((l) => l.id)).not.toContain('vitaminC');
  });
  it('flags limits that are exceeded on average', () => {
    expect(line('salt').recorded).toBe(8); // the orange listed no salt: a little is estimated on top
    expect(line('salt').average).toBeCloseTo(8 + (2 / 3) * 100 * (24 / 2700), 6);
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
  it('does not count food without data as zero: it fills it in at the same rate per calorie', () => {
    // 2,000 kcal of food listing iron (7 mg) + a 500 kcal shake listing nothing, every day.
    const mk = (i: number): ReportDay => ({
      date: `2026-12-1${i}`,
      complete: true,
      entries: [
        { name: 'Meals', nutrients: { kcal: 2000, iron: 0.007, vitaminC: 0.05, salt: 5 } },
        { name: 'Shake', nutrients: { kcal: 500, protein: 40 } },
      ],
    });
    const g = nutrientReport([1, 2, 3].map(mk), targets);
    const iron = g.lines.find((l) => l.id === 'iron')!;
    expect(iron.coverage).toBeCloseTo(0.8, 6);
    expect(iron.recorded).toBeCloseTo(7, 6); // 80% of the 8.7 mg target on recorded data alone...
    expect(iron.average).toBeCloseTo(8.75, 6); // ...but 7 mg per 2,000 kcal across 2,500 kcal is 8.75
    expect(iron.estimated).toBe(true);
    expect(iron.status).toBe('ok');
    expect(iron.daysMet).toBe(3);
    expect(g.focus.map((l) => l.id)).not.toContain('iron');
    // Met from listed food alone: met, however little data.
    expect(g.lines.find((l) => l.id === 'vitaminC')!.status).toBe('ok');
    // Limits: 5 g recorded, ~6.25 g estimated, over the 6 g limit.
    const salt = g.lines.find((l) => l.id === 'salt')!;
    expect(salt.average).toBeCloseTo(6.25, 6);
    expect(salt.status).toBe('over');
  });
  it('counts something as met when the recorded amount alone meets it, even with little data', () => {
    const g = nutrientReport([{ date: '2026-12-11', complete: true, entries: [
      { name: 'Orange juice', nutrients: { kcal: 100, vitaminC: 0.08 } },
      { name: 'Pizza', nutrients: { kcal: 1900 } },
    ] }], targets);
    const c = g.lines.find((l) => l.id === 'vitaminC')!;
    expect(c.coverage).toBeCloseTo(0.05, 6);
    expect(c.status).toBe('ok');
    // Iron: no data at all: unknown, not low.
    expect(g.lines.find((l) => l.id === 'iron')!.status).toBe('unknown');
  });
  it('with full data the estimate is just the recorded amount', () => {
    const g = nutrientReport([{ date: '2026-12-11', complete: true, entries: [{ name: 'Food', nutrients: { kcal: 2000, iron: 0.004 } }] }], targets);
    const iron = g.lines.find((l) => l.id === 'iron')!;
    expect([iron.average, iron.recorded, iron.estimated, iron.status]).toEqual([4, 4, false, 'low']);
  });
  it('falls back to logged days if none are complete', () => {
    const r2 = nutrientReport([day('2026-12-14', false, true)], targets);
    expect(r2.usedIncompleteDays).toBe(true);
    expect(r2.days).toHaveLength(1);
  });
});

import { dailyReferences } from '../src/core/drv';
import { pctOfDay } from '../src/ui/NutrientFields';
describe('% of your day', () => {
  const t = dailyReferences(personalTargets({ sex: 'male', age: 21, weightKg: 63 }));
  it('is the amount as a share of your target or limit', () => {
    expect(pctOfDay('calcium', 281, t)).toBe('40%'); // 281 of 700 mg
    expect(pctOfDay('vitaminB12', 0.3, t)).toBe('20%'); // 0.3 of 1.5 µg
    expect(pctOfDay('salt', 0.25, t)).toBe('4%'); // of the 6 g limit
    expect(pctOfDay('sugars', 27.5, t)).toBe('31%'); // of the 90 g label reference
    expect(pctOfDay('vitaminD', 0.07, t)).toBe('<1%');
    expect(pctOfDay('iron', 0, t)).toBe('0%');
  });
  it('is blank where there is no daily amount', () => {
    expect(pctOfDay('cholesterol', 20, t)).toBe('');
    expect(pctOfDay('water', 178, t)).toBe('');
    expect(pctOfDay('calcium', NaN, t)).toBe('');
    expect(pctOfDay('calcium', 100, undefined)).toBe('');
  });
  it('does not add sugars to the targets the report judges', () => {
    expect(personalTargets({ sex: 'male', age: 21, weightKg: 63 }).sugars).toBeUndefined();
  });
});
