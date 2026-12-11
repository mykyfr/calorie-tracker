/**
 * A simulated person, for testing the maintenance algorithm against a KNOWN true maintenance.
 *
 * Each simulated day:
 *   - The person eats `plannedIntake(day)` ± random day-to-day variation.
 *   - Tissue weight changes by (intake − trueTdee) / energyPerKg.
 *   - The scale shows tissue weight PLUS realistic noise:
 *       • water that drifts and lingers for days (an AR(1) process),
 *       • salty-meal spikes (sometimes tagged by the "user", sometimes not),
 *       • glycogen/water shifts when a diet phase starts,
 *       • plain scale/measurement noise.
 *   - Days can be half-logged (not complete), weigh-ins can be skipped, and there can
 *     be multi-day gaps (holidays) with no data at all.
 *
 * Seeded random numbers make every run reproducible.
 */

import { addDays, type ISODate } from './dates';
import type { DayData, DayTag } from './tdee';
import type { WeighInPoint } from './trend';

/** Deterministic pseudo-random generator (mulberry32). Returns numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal random number (Box–Muller). */
function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export interface SimConfig {
  seed: number;
  days: number;
  startDate: ISODate;
  startWeightKg: number;
  /** The real maintenance on each day (0-based day index). */
  trueTdee: (day: number) => number;
  /** Average intake the person aims for on each day. */
  plannedIntake: (day: number) => number;
  /** Day-to-day intake variation (SD, kcal). */
  intakeSd: number;
  /** Real energy per kg of tissue change. */
  energyPerKg: number;
  /** Days (0-based) on which the goal changed, and the glycogen/water shift that follows (kg). */
  phases: { day: number; glycogenShiftKg: number }[];
  /** Pure scale/measurement noise (SD, kg). */
  scaleNoiseSd: number;
  /** Lingering water noise: SD of each day's change and how much carries over (0–1). */
  waterSd: number;
  waterPhi: number;
  /** Chance per day of a salty/carb-heavy day, and how big the next-morning spike is. */
  spikeProb: number;
  spikeKg: number;
  /** Chance the user remembers to tag such a day. */
  tagProb: number;
  /** Chance of skipping the weigh-in on a given day. */
  missWeighInProb: number;
  /** Chance a day is only partly logged (not marked complete). */
  incompleteProb: number;
  /** Ranges of days (inclusive, 0-based) with no logging and no weigh-ins at all. */
  gaps: { from: number; to: number }[];
  /** Logged kcal = true kcal × logBias (e.g. 0.9 = under-logging by 10%). */
  logBias: number;
}

export const DEFAULT_SIM: Omit<SimConfig, 'seed' | 'trueTdee' | 'plannedIntake'> = {
  days: 90,
  startDate: '2026-01-05',
  startWeightKg: 63,
  intakeSd: 350,
  energyPerKg: 7700,
  phases: [],
  scaleNoiseSd: 0.2,
  waterSd: 0.2,
  waterPhi: 0.7,
  spikeProb: 0.08,
  spikeKg: 0.7,
  tagProb: 0.5,
  missWeighInProb: 0.1,
  incompleteProb: 0.1,
  gaps: [],
  logBias: 1,
};

export interface SimOutput {
  dates: ISODate[];
  days: DayData[];
  weighIns: WeighInPoint[];
  phaseStarts: ISODate[];
  /** The underlying tissue weight each morning (no noise), for checking. */
  tissueKg: number[];
}

export function simulate(cfg: SimConfig): SimOutput {
  const rand = seededRandom(cfg.seed);
  const dates: ISODate[] = [];
  const days: DayData[] = [];
  const weighIns: WeighInPoint[] = [];
  const tissueKg: number[] = [];

  let tissue = cfg.startWeightKg;
  let water = 0;
  let spike = 0;
  const inGap = (d: number) => cfg.gaps.some((g) => d >= g.from && d <= g.to);

  for (let d = 0; d < cfg.days; d++) {
    const date = addDays(cfg.startDate, d);
    dates.push(date);

    // ── Morning weigh-in (reflects everything eaten up to yesterday) ──
    water = cfg.waterPhi * water + cfg.waterSd * gaussian(rand);
    const glycogen = cfg.phases
      .filter((p) => d >= p.day)
      .reduce((sum, p) => sum + p.glycogenShiftKg * (1 - Math.exp(-(d - p.day) / 2)), 0);
    tissueKg.push(tissue);
    const scale = tissue + glycogen + water + spike + cfg.scaleNoiseSd * gaussian(rand);
    if (!inGap(d) && rand() >= cfg.missWeighInProb) {
      weighIns.push({ date, kg: Math.round(scale * 10) / 10 }); // scales show 0.1 kg
    }
    spike *= 0.45; // a spike mostly clears within two or three days

    // ── Eating ──
    const intake = Math.max(0, cfg.plannedIntake(d) + cfg.intakeSd * gaussian(rand));
    const tags: DayTag[] = [];
    if (rand() < cfg.spikeProb) {
      spike += cfg.spikeKg * (0.6 + 0.8 * rand());
      if (rand() < cfg.tagProb) tags.push('high-salt');
    }
    if (!inGap(d)) {
      const complete = rand() >= cfg.incompleteProb;
      // Partly-logged days are missing a chunk of food (that's why we ignore them).
      const logged = intake * cfg.logBias * (complete ? 1 : 0.3 + 0.5 * rand());
      days.push({ date, kcal: Math.round(logged), complete, tags });
    }

    // ── Overnight: tissue changes by today's energy balance ──
    tissue += (intake - cfg.trueTdee(d)) / cfg.energyPerKg;
  }

  return {
    dates,
    days,
    weighIns,
    phaseStarts: cfg.phases.map((p) => addDays(cfg.startDate, p.day)),
    tissueKg,
  };
}
