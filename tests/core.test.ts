/** Tests for dates, units, formula, trend, stats, goals and nutrients. */
import { describe, expect, it } from 'vitest';
import { addDays, ageOn, daysBetween, formatShortUK, formatUK, logicalDate, parseUK, startOfWeek } from '../src/core/dates';
import { feetInchesToCm, formatWeight, kgToStLb, stLbToKg } from '../src/core/units';
import { formulaTdee, mifflinStJeor } from '../src/core/bmr';
import { computeTrend } from '../src/core/trend';
import { robustLinearFit, weightedLinearFit } from '../src/core/stats';
import { dailyTarget } from '../src/core/goals';
import { scaleNutrients, sumNutrients, toDisplay } from '../src/core/nutrients';

describe('dates', () => {
  it('formats and parses UK dates', () => {
    expect(formatUK('2026-12-11')).toBe('11/12/2026');
    expect(parseUK('11/12/2026')).toBe('2026-12-11');
    expect(parseUK('1/2/2026')).toBe('2026-02-01');
    expect(parseUK('31/02/2026')).toBeNull();
    expect(formatShortUK('2026-12-11')).toBe('Fri 11/12');
  });

  it('day arithmetic across month/year ends and the clocks changing', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30'); // BST starts 29/03/2026
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2); // BST ends 25/10/2026
  });

  it('a diary day ends at 04:00', () => {
    expect(logicalDate(new Date(2026, 11, 12, 2, 30), 4)).toBe('2026-12-11'); // 02:30 counts as yesterday
    expect(logicalDate(new Date(2026, 11, 12, 3, 59), 4)).toBe('2026-12-11');
    expect(logicalDate(new Date(2026, 11, 12, 4, 0), 4)).toBe('2026-12-12');
    expect(logicalDate(new Date(2026, 11, 12, 23, 0), 4)).toBe('2026-12-12');
  });

  it('weeks start on Monday', () => {
    expect(startOfWeek('2026-12-11')).toBe('2026-12-07'); // Fri -> Mon
    expect(startOfWeek('2026-12-07')).toBe('2026-12-07');
    expect(startOfWeek('2026-12-13')).toBe('2026-12-07'); // Sun -> previous Mon
  });

  it('age', () => {
    expect(ageOn('2005-06-15', '2026-06-14')).toBe(20);
    expect(ageOn('2005-06-15', '2026-06-15')).toBe(21);
  });
});

describe('units', () => {
  it('stone/lb round trip', () => {
    expect(kgToStLb(63)).toEqual({ stone: 9, pounds: 12.9 });
    expect(stLbToKg(9, 12.9)).toBeCloseTo(63, 1);
    expect(formatWeight(63, 'kg')).toBe('63.0 kg');
    expect(formatWeight(63, 'st-lb')).toBe('9 st 12.9 lb');
  });
  it("5'10\" in cm", () => {
    expect(feetInchesToCm(5, 10)).toBeCloseTo(177.8, 1);
  });
});

describe('Mifflin-St Jeor', () => {
  it('matches a hand calculation (male, 21, 177.8 cm, 63 kg)', () => {
    // 10×63 + 6.25×177.8 − 5×21 + 5 = 1641.25
    expect(mifflinStJeor({ sex: 'male', weightKg: 63, heightCm: 177.8, ageYears: 21 })).toBeCloseTo(1641.25, 2);
    expect(formulaTdee({ sex: 'male', weightKg: 63, heightCm: 177.8, ageYears: 21 }, 1.55)).toBeCloseTo(2543.9, 1);
  });
  it('female offset is −161', () => {
    expect(mifflinStJeor({ sex: 'female', weightKg: 60, heightCm: 165, ageYears: 30 })).toBeCloseTo(1320.25, 2);
  });
});

describe('trend weight', () => {
  it('constant readings give a constant trend', () => {
    const t = computeTrend([0, 1, 2, 3].map((i) => ({ date: addDays('2026-01-01', i), kg: 70 })));
    expect(t.every((p) => p.trend === 70)).toBe(true);
  });
  it('averages the first readings, so one odd first morning does not anchor it', () => {
    const t = computeTrend([71, 70, 70, 70].map((kg, i) => ({ date: addDays('2026-01-01', i), kg })));
    expect(t.map((p) => p.trend)).toEqual([71, 70.5, expect.closeTo(70.333, 3), 70.25]);
  });
  it('moves 10% towards each new reading once warmed up', () => {
    const t = computeTrend([...Array(10).fill(70), 71].map((kg, i) => ({ date: addDays('2026-01-01', i), kg })));
    expect(t[9]!.trend).toBeCloseTo(70, 9);
    expect(t[10]!.trend).toBeCloseTo(70.1, 9);
  });
  it('catches up correctly over a gap (same as daily identical readings)', () => {
    const start = Array.from({ length: 10 }, (_, i) => ({ date: addDays('2026-01-01', i), kg: 70 }));
    const gap = computeTrend([...start, { date: '2026-01-13', kg: 71 }]);
    const daily = computeTrend([...start, ...[11, 12, 13].map((d) => ({ date: `2026-01-${d}`, kg: 71 }))]);
    expect(gap[10]!.trend).toBeCloseTo(daily[12]!.trend, 10);
    expect(gap[10]!.trend).toBeCloseTo(70 + (1 - 0.9 ** 3), 10);
  });
  it('sorts input and keeps the last duplicate', () => {
    const t = computeTrend([
      { date: '2026-01-02', kg: 71 },
      { date: '2026-01-01', kg: 70 },
      { date: '2026-01-01', kg: 69 },
    ]);
    expect(t.map((p) => p.raw)).toEqual([69, 71]);
  });
});

describe('line fitting', () => {
  it('recovers an exact line', () => {
    const fit = weightedLinearFit([0, 1, 2, 3, 4].map((x) => ({ x, y: 2 + 0.5 * x, w: 1 })))!;
    expect(fit.slope).toBeCloseTo(0.5, 10);
    expect(fit.intercept).toBeCloseTo(2, 10);
  });
  it('returns null when x has no spread', () => {
    expect(weightedLinearFit([{ x: 1, y: 1, w: 1 }, { x: 1, y: 2, w: 1 }])).toBeNull();
  });
  it('robust fit resists one outlier', () => {
    const pts = Array.from({ length: 15 }, (_, x) => ({ x, y: 0.1 * x + (x % 2 ? 0.05 : -0.05), w: 1 }));
    pts[14]!.y += 3; // huge spike at the end
    expect(Math.abs(robustLinearFit(pts)!.slope - 0.1)).toBeLessThan(Math.abs(weightedLinearFit(pts)!.slope - 0.1));
  });
});

describe('goals', () => {
  it('lean bulk target', () => {
    const t = dailyTarget(2600, { type: 'gain', weeklyRateKg: 0.25, proteinGPerKg: 1.8 }, 63);
    expect(t.kcal).toBeCloseTo(2875, 0);
    expect(t.proteinG).toBeCloseTo(113.4, 1);
    expect(t.warnings).toHaveLength(0);
  });
  it('maintain ignores rate', () => {
    expect(dailyTarget(2600, { type: 'maintain', weeklyRateKg: 0.5 }, 63).kcal).toBe(2600);
  });
  it('warns about a fast bulk', () => {
    const t = dailyTarget(2600, { type: 'gain', weeklyRateKg: 0.5 }, 63);
    expect(t.warnings.map((w) => w.level)).toContain('info');
    const t2 = dailyTarget(2600, { type: 'gain', weeklyRateKg: 1 }, 63);
    expect(t2.warnings.map((w) => w.level)).toContain('warning');
  });
  it('warns about an extreme deficit', () => {
    const t = dailyTarget(2000, { type: 'lose', weeklyRateKg: 1 }, 63);
    const levels = t.warnings.map((w) => w.level);
    expect(levels).toContain('danger');
    expect(t.kcal).toBe(900);
  });
});

describe('nutrients', () => {
  it('scales per-100 g values and sums them', () => {
    const oats = { kcal: 375, protein: 11, vitaminC: 0 };
    const milk = { kcal: 64, protein: 3.4, calcium: 0.12 };
    const total = sumNutrients([scaleNutrients(oats, 60), scaleNutrients(milk, 200)]);
    expect(total.kcal).toBeCloseTo(225 + 128, 6);
    expect(total.protein).toBeCloseTo(6.6 + 6.8, 6);
    expect(toDisplay('calcium', total.calcium!)).toBeCloseTo(240, 6); // mg
  });
});

import { weekPace } from '../src/core/summary';
describe('weekPace', () => {
  const day = (date: string, kcal: number, complete = true) => ({ date, kcal, complete, tags: [] });
  it('spreads a short day over the rest of the week', () => {
    // Thu 17/12/2026; Mon–Wed counted, one day 900 short.
    const p = weekPace({ today: '2026-12-17', from: '2026-12-14', target: 2700,
      days: [day('2026-12-14', 2700), day('2026-12-15', 1800), day('2026-12-16', 2700)] })!;
    expect(p.daysLeft).toBe(4);
    expect(p.daysCounted).toBe(3);
    expect(p.suggested).toBeCloseTo(2925);
    expect(p.onTrack).toBe(false);
  });
  it('ignores incomplete days and caps the change', () => {
    const p = weekPace({ today: '2026-12-20', from: '2026-12-14', target: 2500,
      days: [day('2026-12-14', 1000), day('2026-12-15', 0, false), day('2026-12-16', 500, false)] })!;
    expect(p.daysCounted).toBe(1);
    expect(p.daysLeft).toBe(1);
    expect(p.suggested).toBe(3000);
    expect(p.capped).toBe(true);
  });
  it('says nothing on Monday or with no complete days', () => {
    expect(weekPace({ today: '2026-12-14', from: '2026-12-14', target: 2500, days: [] })).toBeUndefined();
    expect(weekPace({ today: '2026-12-16', from: '2026-12-14', target: 2500, days: [day('2026-12-14', 2000, false)] })).toBeUndefined();
  });
  it('is on track within 50 kcal a day', () => {
    const p = weekPace({ today: '2026-12-16', from: '2026-12-14', target: 2500, days: [day('2026-12-14', 2400), day('2026-12-15', 2550)] })!;
    expect(p.onTrack).toBe(true);
  });
});

import { goalEta } from '../src/core/goals';
describe('goalEta', () => {
  it('uses the recent rate when heading the right way', () => {
    const e = goalEta({ currentKg: 64.2, goalKg: 72, recentRateKg: 0.26, plannedRateKg: 0.25 });
    expect(e.toGoKg).toBeCloseTo(7.8);
    expect(e.basis).toBe('recent');
    expect(e.weeks).toBeCloseTo(30);
  });
  it('falls back to the planned rate when the trend is flat or the wrong way', () => {
    expect(goalEta({ currentKg: 64, goalKg: 72, recentRateKg: -0.1, plannedRateKg: 0.25 })).toMatchObject({ basis: 'planned', weeks: 32 });
    expect(goalEta({ currentKg: 64, goalKg: 72, recentRateKg: 0.01, plannedRateKg: 0.25 }).basis).toBe('planned');
  });
  it('handles losing, reaching the goal and no plan', () => {
    expect(goalEta({ currentKg: 80, goalKg: 75, recentRateKg: -0.5 })).toMatchObject({ basis: 'recent', weeks: 10, rateKgPerWeek: -0.5 });
    expect(goalEta({ currentKg: 71.95, goalKg: 72 }).reached).toBe(true);
    expect(goalEta({ currentKg: 64, goalKg: 72 }).weeks).toBeUndefined();
  });
});

import { fmtNutrient, parseNum } from '../src/ui/format';
describe('parseNum and fmtNutrient', () => {
  it('reads UK thousands separators and decimal commas', () => {
    expect(parseNum('1,000')).toBe(1000);
    expect(parseNum('2,659')).toBe(2659);
    expect(parseNum('12,500.5')).toBe(12500.5);
    expect(parseNum('1,5')).toBe(1.5);
    expect(parseNum('63.4')).toBe(63.4);
    expect(parseNum(' 80 ')).toBe(80);
    expect(parseNum('')).toBeNaN();
    expect(parseNum('abc')).toBeNaN();
  });
  it('formats large values with separators', () => {
    expect(fmtNutrient('kcal', 2537)).toBe('2,537 kcal');
    expect(fmtNutrient('sodium', 1.027)).toBe('1,027 mg');
    expect(fmtNutrient('iron', 0.0109)).toBe('10.9 mg');
  });
});
