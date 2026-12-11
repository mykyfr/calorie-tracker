/**
 * Simulated test scenarios with a KNOWN true maintenance, plus a runner that measures
 * how well the algorithm recovers it over many random seeds.
 *
 * Shared by the unit tests (tdee.sim.test.ts) and the report script (scripts/sim-report.ts).
 */

import { DEFAULT_SIM, simulate, type SimConfig } from '../src/core/simulate';
import { estimateTdee, type Confidence } from '../src/core/tdee';
import { FORMULA_SD_KCAL } from '../src/core/bmr';
import { median } from '../src/core/stats';

export interface Scenario {
  id: string;
  name: string;
  description: string;
  sim: Partial<SimConfig> & Pick<SimConfig, 'trueTdee' | 'plannedIntake'>;
  /** The formula (Mifflin-St Jeor) starting estimate the app would use. */
  formulaKcal: number;
  /** Day indices (0-based) at which to check the estimate. */
  checkpoints: number[];
  /** The right answer on a given day (defaults to trueTdee). */
  expected?: (day: number) => number;
}

const flat = (v: number) => () => v;

export const SCENARIOS: Scenario[] = [
  {
    id: 'steady',
    name: 'Steady maintenance',
    description: 'True maintenance 2,600; eats ~2,600; formula guessed 2,450.',
    sim: { trueTdee: flat(2600), plannedIntake: flat(2600) },
    formulaKcal: 2450,
    checkpoints: [6, 13, 27, 59],
  },
  {
    id: 'lean-bulk',
    name: 'Lean bulk (your plan)',
    description: 'True 2,650; eats +300 from day 1 (+0.8 kg glycogen/water in week 1); formula guessed 2,545.',
    sim: { trueTdee: flat(2650), plannedIntake: flat(2950), phases: [{ day: 0, glycogenShiftKg: 0.8 }] },
    formulaKcal: 2545,
    checkpoints: [13, 27, 59, 89],
  },
  {
    id: 'cut',
    name: 'Cut (−500/day)',
    description: 'True 2,600; eats 2,100 from day 1 (−1.2 kg glycogen/water); formula guessed 2,600.',
    sim: { trueTdee: flat(2600), plannedIntake: flat(2100), phases: [{ day: 0, glycogenShiftKg: -1.2 }] },
    formulaKcal: 2600,
    checkpoints: [13, 27, 59],
  },
  {
    id: 'noisy',
    name: 'Very noisy scale',
    description: 'Lean bulk with double the water noise, frequent big salty spikes, only 30% tagged.',
    sim: {
      trueTdee: flat(2650),
      plannedIntake: flat(2950),
      phases: [{ day: 0, glycogenShiftKg: 0.8 }],
      scaleNoiseSd: 0.35,
      waterSd: 0.35,
      spikeProb: 0.15,
      spikeKg: 1.0,
      tagProb: 0.3,
    },
    formulaKcal: 2545,
    checkpoints: [27, 59],
  },
  {
    id: 'gappy',
    name: 'Gappy data',
    description: 'Lean bulk; 40% of weigh-ins skipped, 30% of days half-logged, 7-day holiday with no data (days 31–37).',
    sim: {
      trueTdee: flat(2650),
      plannedIntake: flat(2950),
      phases: [{ day: 0, glycogenShiftKg: 0.8 }],
      missWeighInProb: 0.4,
      incompleteProb: 0.3,
      gaps: [{ from: 30, to: 36 }],
    },
    formulaKcal: 2545,
    checkpoints: [27, 36, 44, 59],
  },
  {
    id: 'goal-change',
    name: 'Maintain, then start bulk on day 36',
    description: 'True 2,600; eats 2,600 for 5 weeks then 3,000 (+0.8 kg glycogen/water). The estimate should stay steady through the switch.',
    sim: {
      trueTdee: flat(2600),
      plannedIntake: (d) => (d < 35 ? 2600 : 3000),
      phases: [
        { day: 0, glycogenShiftKg: 0 },
        { day: 35, glycogenShiftKg: 0.8 },
      ],
    },
    formulaKcal: 2500,
    checkpoints: [34, 38, 41, 48, 62],
  },
  {
    id: 'tdee-rises',
    name: 'Maintenance rises on day 46',
    description: 'True maintenance 2,500 → 2,800 (more steps/training); intake stays 2,800. Tests how fast it catches up.',
    sim: { trueTdee: (d) => (d < 45 ? 2500 : 2800), plannedIntake: flat(2800) },
    formulaKcal: 2550,
    checkpoints: [44, 52, 59, 66, 79],
  },
  {
    id: 'bad-formula',
    name: 'Formula badly wrong',
    description: 'True 2,900 but formula says 2,200. Data should take over within a few weeks.',
    sim: { trueTdee: flat(2900), plannedIntake: flat(2900) },
    formulaKcal: 2200,
    checkpoints: [6, 13, 20, 27, 41],
  },
  {
    id: 'under-logging',
    name: 'Logs 15% less than eaten',
    description: 'True 2,600, eats 2,600 but logs only 85%. Correct answer in LOGGED calories is 2,210.',
    sim: { trueTdee: flat(2600), plannedIntake: flat(2600), logBias: 0.85 },
    formulaKcal: 2450,
    checkpoints: [27, 59],
    expected: () => 2600 * 0.85,
  },
];

export interface CheckpointResult {
  day: number;
  /** Mean of (estimate − truth). */
  bias: number;
  /** Mean absolute error. */
  mae: number;
  /** 90th percentile absolute error. */
  p90: number;
  /** Share of runs whose 80% range contained the truth (ideal ≈ 0.80). */
  coverage: number;
  /** Median width of the 80% range. */
  rangeWidth: number;
  /** Median share of the estimate that came from data (vs. formula). */
  dataWeight: number;
  confidence: Record<Confidence, number>;
}

export interface ScenarioResult {
  scenario: Scenario;
  runs: number;
  checkpoints: CheckpointResult[];
}

export function runScenario(s: Scenario, runs = 200, firstSeed = 1): ScenarioResult {
  const buckets = new Map<number, { err: number[]; inside: number[]; width: number[]; dw: number[]; conf: Confidence[] }>();
  for (const day of s.checkpoints) buckets.set(day, { err: [], inside: [], width: [], dw: [], conf: [] });
  const expected = s.expected ?? s.sim.trueTdee;
  const lastDay = Math.max(...s.checkpoints);

  for (let r = 0; r < runs; r++) {
    const cfg: SimConfig = { ...DEFAULT_SIM, days: lastDay + 1, seed: firstSeed + r, ...s.sim };
    const sim = simulate(cfg);
    for (const day of s.checkpoints) {
      const est = estimateTdee({
        asOf: sim.dates[day]!,
        days: sim.days,
        weighIns: sim.weighIns,
        phaseStarts: sim.phaseStarts,
        formulaKcal: s.formulaKcal,
        formulaSd: FORMULA_SD_KCAL,
      });
      const truth = expected(day);
      const b = buckets.get(day)!;
      b.err.push(est.kcal - truth);
      b.inside.push(truth >= est.low && truth <= est.high ? 1 : 0);
      b.width.push(est.high - est.low);
      b.dw.push(est.dataWeight);
      b.conf.push(est.confidence);
    }
  }

  const checkpoints = s.checkpoints.map((day) => {
    const b = buckets.get(day)!;
    const abs = b.err.map(Math.abs).sort((a, c) => a - c);
    const confidence = { low: 0, medium: 0, high: 0 } as Record<Confidence, number>;
    for (const c of b.conf) confidence[c] += 1 / runs;
    return {
      day,
      bias: b.err.reduce((a, c) => a + c, 0) / runs,
      mae: abs.reduce((a, c) => a + c, 0) / runs,
      p90: abs[Math.floor(0.9 * (abs.length - 1))]!,
      coverage: b.inside.reduce((a, c) => a + c, 0) / runs,
      rangeWidth: median(b.width),
      dataWeight: median(b.dw),
      confidence,
    };
  });
  return { scenario: s, runs, checkpoints };
}
