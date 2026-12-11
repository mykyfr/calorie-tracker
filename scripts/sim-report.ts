/**
 * Runs every simulated scenario and writes a results table to docs/algorithm-test-results.md.
 *   npm run sim-report
 */

import { writeFileSync } from 'node:fs';
import { SCENARIOS, runScenario } from '../tests/scenarios';

const RUNS = 300;
const lines: string[] = [
  '# Maintenance algorithm: simulated test results',
  '',
  `Each scenario was simulated ${RUNS} times with different random noise. Each run has a`,
  'known true maintenance, so we can measure the error exactly.',
  '',
  '- **Day**: day number since logging started (1 = first day).',
  '- **Bias**: average error (+ = estimate too high). Should be near 0.',
  '- **Typical error**: mean absolute error. **90% within**: 9 runs in 10 were at least this close.',
  '- **80% range hit**: how often the shown 80% range contained the truth. Ideal ≈ 80%.',
  '- **Range width**: typical width of the shown range (low to high).',
  '- **Data share**: how much of the estimate came from your data vs. the formula.',
  '',
];

for (const s of SCENARIOS) {
  const r = runScenario(s, RUNS);
  lines.push(`## ${s.name}`, '', s.description, '');
  lines.push('| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |');
  lines.push('|---:|---:|---:|---:|---:|---:|---:|:--|');
  for (const c of r.checkpoints) {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    lines.push(
      `| ${c.day + 1} | ${c.bias >= 0 ? '+' : ''}${Math.round(c.bias)} | ${Math.round(c.mae)} | ${Math.round(c.p90)} | ${pct(c.coverage)} | ±${Math.round(c.rangeWidth / 2)} | ${pct(c.dataWeight)} | ${pct(c.confidence.low)} / ${pct(c.confidence.medium)} / ${pct(c.confidence.high)} |`,
    );
  }
  lines.push('');
}

const out = lines.join('\n');
writeFileSync(new URL('../docs/algorithm-test-results.md', import.meta.url), out);
console.log(out);
