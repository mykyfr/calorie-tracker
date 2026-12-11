/**
 * Stage 1 placeholder: shows the algorithm running on a simulated month of data.
 * Stage 2 replaces this with the real Today / Weight / Insights / More screens.
 */
import { DEFAULT_SIM, simulate } from './core/simulate';
import { estimateTdee } from './core/tdee';
import { formulaTdee, FORMULA_SD_KCAL } from './core/bmr';
import { formatUK } from './core/dates';
import { roundKcal } from './core/units';

export function App() {
  const formula = formulaTdee({ sex: 'male', weightKg: 63, heightCm: 177.8, ageYears: 21 }, 1.55);
  const sim = simulate({
    ...DEFAULT_SIM,
    seed: 7,
    days: 35,
    trueTdee: () => 2700,
    plannedIntake: () => 3000,
    phases: [{ day: 0, glycogenShiftKg: 0.8 }],
  });
  const est = estimateTdee({
    asOf: sim.dates[sim.dates.length - 1]!,
    days: sim.days,
    weighIns: sim.weighIns,
    phaseStarts: sim.phaseStarts,
    formulaKcal: formula,
    formulaSd: FORMULA_SD_KCAL,
  });

  return (
    <main>
      <h1>Calorie Tracker: stage 1</h1>
      <div class="card">
        <div class="muted">Your starting (formula) estimate</div>
        <div class="big">{roundKcal(formula)} kcal</div>
        <div class="muted">Mifflin-St Jeor × 1.55 (moderately active)</div>
      </div>
      <div class="card">
        <div class="muted">Demo: simulated 5-week bulk (true maintenance 2,700), as of {formatUK(est.asOf)}</div>
        <div class="big">{roundKcal(est.kcal)} kcal</div>
        <div class="muted">
          80% range {roundKcal(est.low)}–{roundKcal(est.high)} · confidence {est.confidence} ·{' '}
          {Math.round(est.dataWeight * 100)}% from data
        </div>
      </div>
    </main>
  );
}
