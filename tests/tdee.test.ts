/** Exact and edge-case tests for the maintenance algorithm. */
import { describe, expect, it } from 'vitest';
import { choosePeriods, estimateTdee, observedTdee, type DayData, type TdeeInputs } from '../src/core/tdee';
import { addDays } from '../src/core/dates';
import type { WeighInPoint } from '../src/core/trend';

const START = '2026-01-05';

/** Perfect, noise-free data: eat `intake` every day with true maintenance `tdee`. */
function perfectData(days: number, intake: number, tdee: number, startKg = 63) {
  const dayData: DayData[] = [];
  const weighIns: WeighInPoint[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(START, i);
    dayData.push({ date, kcal: intake, complete: true });
    weighIns.push({ date, kg: startKg + (i * (intake - tdee)) / 7700 });
  }
  return { dayData, weighIns, asOf: addDays(START, days - 1) };
}

const base = (over: Partial<TdeeInputs> = {}): TdeeInputs => ({
  asOf: addDays(START, 29),
  days: [],
  weighIns: [],
  formulaKcal: 2500,
  formulaSd: 300,
  ...over,
});

describe('energy balance maths', () => {
  it('recovers maintenance exactly from perfect data (surplus)', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 3000, 2600);
    const obs = observedTdee(base({ asOf, days: dayData, weighIns }))!;
    expect(obs.kcal).toBeCloseTo(2600, 6);
    expect(obs.rateKgPerWeek).toBeCloseTo((400 * 7) / 7700, 6);
  });

  it('recovers maintenance exactly from perfect data (deficit)', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 2000, 2500);
    expect(observedTdee(base({ asOf, days: dayData, weighIns }))!.kcal).toBeCloseTo(2500, 6);
  });

  it('respects a custom energy per kg', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 3000, 2600);
    // Same weight data interpreted with 5,500 kcal/kg: 3000 − (400/7700) × 5500
    const obs = observedTdee(base({ asOf, days: dayData, weighIns, config: { energyPerKg: 5500 } }))!;
    expect(obs.kcal).toBeCloseTo(3000 - (400 / 7700) * 5500, 6);
  });

  it('with lots of good data, the final estimate is essentially the data estimate', () => {
    const { dayData, weighIns, asOf } = perfectData(60, 3000, 2600);
    const est = estimateTdee(base({ asOf, days: dayData, weighIns, formulaKcal: 2000 }));
    expect(est.dataWeight).toBeGreaterThan(0.95);
    expect(Math.abs(est.kcal - 2600)).toBeLessThan(40);
    expect(est.low).toBeLessThan(est.kcal);
    expect(est.high).toBeGreaterThan(est.kcal);
  });
});

describe('missing and messy data never crashes or skews', () => {
  it('no data at all: formula estimate, low confidence, explanatory note', () => {
    const est = estimateTdee(base());
    expect(est.kcal).toBe(2500);
    expect(est.dataWeight).toBe(0);
    expect(est.confidence).toBe('low');
    expect(est.notes.length).toBeGreaterThan(0);
    expect(Number.isFinite(est.low) && Number.isFinite(est.high)).toBe(true);
  });

  it('a single weigh-in: falls back to formula', () => {
    const est = estimateTdee(base({ weighIns: [{ date: START, kg: 63 }] }));
    expect(est.observed).toBeUndefined();
    expect(est.kcal).toBe(2500);
  });

  it('weigh-ins but no complete days: falls back to formula', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 3000, 2600);
    const incomplete = dayData.map((d) => ({ ...d, complete: false }));
    expect(estimateTdee(base({ asOf, days: incomplete, weighIns })).observed).toBeUndefined();
  });

  it('half-logged days are ignored completely', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 3000, 2600);
    // Make every 3rd day a half-logged day with a silly low total.
    const withPartial = dayData.map((d, i) => (i % 3 === 0 ? { ...d, kcal: 900, complete: false } : d));
    const obs = observedTdee(base({ asOf, days: withPartial, weighIns }))!;
    expect(obs.kcal).toBeCloseTo(2600, 6);
  });

  it('ignores invalid weigh-ins (NaN, absurd) and duplicate dates', () => {
    const { dayData, weighIns, asOf } = perfectData(30, 3000, 2600);
    const messy = [
      ...weighIns,
      { date: addDays(START, 3), kg: NaN },
      { date: addDays(START, 4), kg: 0 },
      { date: addDays(START, 5), kg: 9999 },
    ];
    const obs = observedTdee(base({ asOf, days: dayData, weighIns: messy }))!;
    expect(obs.kcal).toBeCloseTo(2600, 0);
  });

  it('handles a long gap with no data', () => {
    const { dayData, weighIns } = perfectData(20, 3000, 2600);
    const est = estimateTdee(base({ asOf: addDays(START, 60), days: dayData, weighIns }));
    expect(est.observed).toBeUndefined(); // window is empty: honest fallback
    expect(Number.isFinite(est.kcal)).toBe(true);
  });

  it('asOf before any data / goal change in the future: no crash', () => {
    const { dayData, weighIns } = perfectData(30, 3000, 2600);
    const est = estimateTdee(
      base({ asOf: addDays(START, -10), days: dayData, weighIns, phaseStarts: [addDays(START, 100)] }),
    );
    expect(est.kcal).toBe(2500);
  });

  it('a big spike on a tagged (salty) day moves the estimate less than an untagged one', () => {
    const { dayData, weighIns, asOf } = perfectData(21, 3000, 2600);
    const spikeDay = addDays(asOf, -1);
    const spiked = weighIns.map((w) => (w.date === spikeDay ? { ...w, kg: w.kg + 1.5 } : w));
    const untagged = observedTdee(base({ asOf, days: dayData, weighIns: spiked }))!.kcal;
    const tagged = observedTdee(
      base({
        asOf,
        weighIns: spiked,
        days: dayData.map((d) => (d.date === addDays(spikeDay, -1) ? { ...d, tags: ['high-salt' as const] } : d)),
      }),
    )!.kcal;
    expect(Math.abs(tagged - 2600)).toBeLessThan(Math.abs(untagged - 2600));
  });
});

describe('periods around goal changes', () => {
  it('no goal changes: one full window', () => {
    expect(choosePeriods('2026-03-01', [], 21, 7)).toEqual([
      { from: '2026-02-09', to: '2026-03-01', varianceMultiplier: 1 },
    ]);
  });

  it('during settle days: only the previous phase is used, at full weight', () => {
    const p = choosePeriods('2026-03-03', ['2026-03-01'], 21, 7);
    expect(p).toEqual([{ from: '2026-02-08', to: '2026-02-28', varianceMultiplier: 1 }]);
  });

  it('after settling: current period plus a fading previous period', () => {
    const p = choosePeriods('2026-03-14', ['2026-03-01'], 21, 7);
    expect(p).toHaveLength(2);
    expect(p[1]).toEqual({ from: '2026-03-08', to: '2026-03-14', varianceMultiplier: 1 });
    expect(p[0]!.to).toBe('2026-02-28');
    expect(p[0]!.varianceMultiplier).toBeCloseTo(1 / (1 - 7 / 21));
  });

  it('once the current period is a full window, the previous one is dropped', () => {
    const p = choosePeriods('2026-03-28', ['2026-03-01'], 21, 7);
    expect(p).toEqual([{ from: '2026-03-08', to: '2026-03-28', varianceMultiplier: 1 }]);
  });

  it('skips the glycogen jump after starting a bulk', () => {
    // Perfect data, but a +1 kg water jump over the first days of the bulk.
    const { dayData, weighIns } = perfectData(35, 3000, 2600);
    const withJump = weighIns.map((w, i) => ({ ...w, kg: w.kg + Math.min(1, i / 4) }));
    const ignoringPhase = observedTdee(base({ asOf: addDays(START, 13), days: dayData, weighIns: withJump }))!;
    const withPhase = observedTdee(
      base({ asOf: addDays(START, 20), days: dayData, weighIns: withJump, phaseStarts: [START] }),
    )!;
    expect(ignoringPhase.kcal).toBeLessThan(2300); // fooled by ~400 kcal: thinks the water was tissue
    expect(withPhase.kcal).toBeCloseTo(2600, 0); // settle days skipped: correct
  });
});

describe('audit fixes', () => {
  it('ignores a day marked complete with nothing logged', () => {
    const { dayData, weighIns, asOf } = perfectData(21, 3000, 2700);
    const withSlip = dayData.map((d, i) => (i === 10 ? { ...d, kcal: 0 } : d));
    const est = observedTdee(base({ asOf, days: withSlip, weighIns }))!;
    expect(est.kcal).toBeCloseTo(2700, 0);
    expect(est.completeDays).toBe(20);
  });

  it("a food tag only discounts the NEXT morning's weigh-in", () => {
    const { dayData, weighIns, asOf } = perfectData(21, 3000, 2700);
    // Normal scale noise, plus a water spike on the last morning (day 20) after salty food on day 19.
    const noise = [0.3, -0.2, 0.1, -0.3, 0.2, -0.1, 0.25, -0.25, 0.15, -0.15];
    const spiked = weighIns.map((w, i) => ({ ...w, kg: w.kg + noise[i % 10]! + (i === 20 ? 0.9 : 0) }));
    const taggedDayBefore = dayData.map((d, i) => (i === 19 ? { ...d, tags: ['high-salt' as const] } : d));
    const taggedSameDay = dayData.map((d, i) => (i === 20 ? { ...d, tags: ['high-salt' as const] } : d));
    const before = observedTdee(base({ asOf, days: taggedDayBefore, weighIns: spiked }))!;
    const same = observedTdee(base({ asOf, days: taggedSameDay, weighIns: spiked }))!;
    const none = observedTdee(base({ asOf, days: dayData, weighIns: spiked }))!;
    expect(Math.abs(before.kcal - 2700)).toBeLessThan(Math.abs(none.kcal - 2700));
    expect(same.kcal).toBeCloseTo(none.kcal, 6);
  });
});

describe('progress towards using your own data', () => {
  const days = (from: number, to: number): DayData[] =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ date: addDays(START, from + i), kcal: 2600, complete: true }));
  const weigh = (...offsets: number[]): WeighInPoint[] => offsets.map((o) => ({ date: addDays(START, o), kg: 62 }));

  it('counts only data after the settle days, and names the weigh-in day that is enough', () => {
    // Goal on day 0, so days 0-6 are skipped. First weigh-in that counts is day 8.
    const input = { days: days(0, 12), weighIns: weigh(1, 2, 3, 4, 5, 6, 8, 9, 10, 12), phaseStarts: [START] };
    const est = estimateTdee(base({ ...input, asOf: addDays(START, 13) }));
    expect(est.dataWeight).toBe(0);
    expect(est.progress).toMatchObject({
      countsFrom: addDays(START, 7), settlingSince: START,
      completeDays: 6, weighIns: 4, spanDays: 4, spanReachedOn: addDays(START, 14),
    });
    // Weighing in on the promised day really does switch it on; the day before doesn't.
    const withWeighIn = (o: number) =>
      estimateTdee(base({ ...input, weighIns: [...input.weighIns, ...weigh(o)], asOf: addDays(START, o) }));
    expect(withWeighIn(13).dataWeight).toBe(0);
    expect(withWeighIn(14).dataWeight).toBeGreaterThan(0);
    expect(withWeighIn(14).progress).toBeUndefined();
  });

  it('during the settle days, says when data starts counting', () => {
    const est = estimateTdee(base({ asOf: addDays(START, 3), days: days(0, 3), weighIns: weigh(0, 1, 2, 3), phaseStarts: [START] }));
    expect(est.progress).toMatchObject({ countsFrom: addDays(START, 7), completeDays: 0, weighIns: 0 });
  });

  it('with a gap in weigh-ins, the promised day is never in the past', () => {
    const est = estimateTdee(base({ asOf: addDays(START, 15), days: days(0, 15), weighIns: weigh(0, 1, 2, 3) }));
    expect(est.progress?.spanReachedOn).toBe(addDays(START, 15));
    expect(est.progress?.settlingSince).toBeUndefined();
  });
});
