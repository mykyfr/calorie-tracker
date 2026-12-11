/**
 * Simulation tests: does the algorithm recover a KNOWN true maintenance from
 * realistic noisy, gappy data? Thresholds are in kcal/day.
 * (Run `npm run sim-report` for the full results table.)
 */
import { describe, expect, it } from 'vitest';
import { SCENARIOS, runScenario, type ScenarioResult } from './scenarios';
import { DEFAULT_SIM, simulate } from '../src/core/simulate';
import { estimateTdee } from '../src/core/tdee';

const RUNS = 200;
const results = new Map<string, ScenarioResult>(SCENARIOS.map((s) => [s.id, runScenario(s, RUNS)]));
const at = (id: string, dayNumber: number) => {
  const c = results.get(id)!.checkpoints.find((c) => c.day === dayNumber - 1);
  if (!c) throw new Error(`No checkpoint day ${dayNumber} in ${id}`);
  return c;
};

/** Standard expectations once there are 4+ weeks of data. */
function expectAccurate(id: string, dayNumber: number, maxMae = 175) {
  const c = at(id, dayNumber);
  expect(Math.abs(c.bias), `${id} day ${dayNumber} bias`).toBeLessThan(60);
  expect(c.mae, `${id} day ${dayNumber} typical error`).toBeLessThan(maxMae);
  expect(c.coverage, `${id} day ${dayNumber} 80% range hit rate`).toBeGreaterThan(0.7);
  expect(c.coverage, `${id} day ${dayNumber} 80% range hit rate`).toBeLessThan(0.97);
}

describe('maintenance algorithm on simulated people', () => {
  it('steady maintenance: accurate from 4 weeks', () => {
    expectAccurate('steady', 28);
    expectAccurate('steady', 60);
  });

  it('lean bulk with glycogen/water gain in week 1: accurate from 4 weeks', () => {
    expectAccurate('lean-bulk', 28);
    expectAccurate('lean-bulk', 60);
    expectAccurate('lean-bulk', 90);
  });

  it('cut with glycogen/water loss in week 1: accurate from 4 weeks', () => {
    expectAccurate('cut', 28);
    expectAccurate('cut', 60);
  });

  it('very noisy scale: still unbiased, honest-ish range', () => {
    for (const day of [28, 60]) {
      const c = at('noisy', day);
      expect(Math.abs(c.bias)).toBeLessThan(60);
      expect(c.mae).toBeLessThan(280);
      expect(c.coverage).toBeGreaterThan(0.65);
    }
  });

  it('gappy data (missing weigh-ins, half-logged days, a holiday): no crash, stays accurate', () => {
    expectAccurate('gappy', 28);
    expectAccurate('gappy', 60);
    // Right after the holiday the range widens instead of the estimate going wrong.
    expect(at('gappy', 37).rangeWidth).toBeGreaterThan(at('gappy', 28).rangeWidth);
    expect(at('gappy', 37).coverage).toBeGreaterThan(0.8);
  });

  it('starting a bulk mid-way: estimate stays steady through the change', () => {
    for (const day of [35, 39, 42, 49, 63]) {
      expect(at('goal-change', day).mae, `day ${day}`).toBeLessThan(175);
      expect(Math.abs(at('goal-change', day).bias), `day ${day}`).toBeLessThan(60);
    }
  });

  it('maintenance genuinely rises: catches up within 3 weeks', () => {
    expect(at('tdee-rises', 53).bias).toBeLessThan(-100); // still lagging after 1 week (expected)
    expectAccurate('tdee-rises', 67);
    expectAccurate('tdee-rises', 80);
  });

  it('formula badly wrong: formula dominates at first, then data takes over', () => {
    expect(at('bad-formula', 7).dataWeight).toBeLessThan(0.5);
    expect(at('bad-formula', 14).dataWeight).toBeGreaterThan(0.5);
    expectAccurate('bad-formula', 21);
    expectAccurate('bad-formula', 42);
  });

  it('consistent under-logging: estimate is maintenance in logged calories', () => {
    expectAccurate('under-logging', 28);
    expectAccurate('under-logging', 60);
  });

  it('blends gradually: no big jumps when data takes over, steady afterwards', () => {
    // Average absolute day-to-day change, per day, across 50 simulated people.
    const DAYS = 60, RUNS_J = 50;
    const avgJump = new Array<number>(DAYS).fill(0);
    let worst = 0;
    for (let seed = 1; seed <= RUNS_J; seed++) {
      const sim = simulate({
        ...DEFAULT_SIM,
        seed,
        days: DAYS,
        trueTdee: () => 2650,
        plannedIntake: () => 2950,
        phases: [{ day: 0, glycogenShiftKg: 0.8 }],
      });
      let prev: number | undefined;
      sim.dates.forEach((date, i) => {
        const est = estimateTdee({
          asOf: date,
          days: sim.days,
          weighIns: sim.weighIns,
          phaseStarts: sim.phaseStarts,
          formulaKcal: 2545,
          formulaSd: 300,
        }).kcal;
        if (prev !== undefined) {
          avgJump[i]! += Math.abs(est - prev) / RUNS_J;
          worst = Math.max(worst, Math.abs(est - prev));
        }
        prev = est;
      });
    }
    // The handover from formula to data is spread over days, not one big step.
    expect(Math.max(...avgJump), 'biggest average daily change').toBeLessThan(150);
    // Once established, the estimate wanders well within its ±230 range from day to day.
    const settled = avgJump.slice(28);
    expect(settled.reduce((a, b) => a + b, 0) / settled.length, 'average daily change after 4 weeks').toBeLessThan(60);
    expect(worst, 'largest single daily change in any run').toBeLessThan(450);
  });
});
