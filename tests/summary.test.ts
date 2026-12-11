import { describe, expect, it } from 'vitest';
import { weeklySummaries } from '../src/core/summary';
import { computeTrend } from '../src/core/trend';
import { addDays } from '../src/core/dates';
import type { DayData } from '../src/core/tdee';

describe('weekly summaries', () => {
  // Mon 30/11/2026 to Fri 11/12/2026: 12 days. Every day logged; Wednesdays not complete.
  const start = '2026-11-30';
  const days: DayData[] = Array.from({ length: 12 }, (_, i) => ({
    date: addDays(start, i),
    kcal: 2800 + (i % 2) * 200, // 2800, 3000, ...
    protein: 120,
    complete: i % 7 !== 2,
  }));
  const weighIns = Array.from({ length: 12 }, (_, i) => ({ date: addDays(start, i), kg: 63 + i * 0.04 }));
  const trend = computeTrend(weighIns);
  const res = weeklySummaries({ today: '2026-12-11', weeks: 4, days, weighIns, trend, dayInfo: () => ({ target: 2900, maintenance: 2650 }) });

  it('current week first, partial week counted to today, empty weeks before you started dropped', () => {
    expect(res.map((w) => [w.weekStart, w.weekEnd, w.daysElapsed])).toEqual([
      ['2026-12-07', '2026-12-11', 5],
      ['2026-11-30', '2026-12-06', 7],
    ]);
  });

  it('averages only complete days', () => {
    const last = res[1]!;
    expect(last.completeDays).toBe(6);
    // days 0..6 minus day 2: kcal 2800,3000,3000,2800,3000,2800
    expect(last.avgIntake).toBeCloseTo((2800 + 3000 + 3000 + 2800 + 3000 + 2800) / 6);
    expect(last.avgProtein).toBe(120);
    expect(last.avgTarget).toBe(2900);
    expect(last.weighIns).toBe(7);
  });

  it('trend change is measured from the end of the previous week', () => {
    const cur = res[0]!;
    const prevEnd = trend.find((p) => p.date === '2026-12-06')!.trend;
    const curEnd = trend.find((p) => p.date === '2026-12-11')!.trend;
    expect(cur.trendChangeKg).toBeCloseTo(curEnd - prevEnd, 10);
    expect(cur.trendChangeKg!).toBeGreaterThan(0);
  });
});
