# Maintenance algorithm: simulated test results

Each scenario was simulated 300 times with different random noise. Each run has a
known true maintenance, so we can measure the error exactly.

- **Day**: day number since logging started (1 = first day).
- **Bias**: average error (+ = estimate too high). Should be near 0.
- **Typical error**: mean absolute error. **90% within**: 9 runs in 10 were at least this close.
- **80% range hit**: how often the shown 80% range contained the truth. Ideal ≈ 80%.
- **Range width**: typical width of the shown range (low to high).
- **Data share**: how much of the estimate came from your data vs. the formula.

## Steady maintenance

True maintenance 2,600; eats ~2,600; formula guessed 2,450.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 7 | -144 | 146 | 239 | 100% | ±424 | 14% | 100% / 0% / 0% |
| 14 | -44 | 163 | 343 | 91% | ±352 | 74% | 41% / 59% / 0% |
| 28 | -19 | 142 | 292 | 80% | ±233 | 95% | 0% / 36% / 64% |
| 60 | -17 | 147 | 328 | 78% | ±233 | 95% | 0% / 37% / 63% |

## Lean bulk (your plan)

True 2,650; eats +300 from day 1 (+0.8 kg glycogen/water in week 1); formula guessed 2,545.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 14 | -100 | 115 | 223 | 100% | ±422 | 13% | 100% / 0% / 0% |
| 28 | -22 | 142 | 297 | 79% | ±232 | 95% | 0% / 37% / 63% |
| 60 | -14 | 146 | 328 | 78% | ±232 | 95% | 0% / 35% / 65% |
| 90 | +1 | 144 | 298 | 82% | ±236 | 95% | 0% / 39% / 61% |

## Cut (−500/day)

True 2,600; eats 2,100 from day 1 (−1.2 kg glycogen/water); formula guessed 2,600.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 14 | +0 | 66 | 158 | 100% | ±422 | 13% | 100% / 0% / 0% |
| 28 | -4 | 143 | 294 | 80% | ±232 | 95% | 0% / 36% / 64% |
| 60 | -9 | 146 | 327 | 77% | ±233 | 95% | 0% / 35% / 65% |

## Very noisy scale

Lean bulk with double the water noise, frequent big salty spikes, only 30% tagged.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | -3 | 222 | 480 | 74% | ±326 | 91% | 26% / 72% / 3% |
| 60 | -12 | 241 | 469 | 74% | ±322 | 91% | 27% / 71% / 2% |

## Gappy data

Lean bulk; 40% of weigh-ins skipped, 30% of days half-logged, 7-day holiday with no data (days 31–37).

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | -26 | 124 | 261 | 95% | ±280 | 87% | 9% / 79% / 12% |
| 37 | -61 | 142 | 299 | 97% | ±384 | 52% | 73% / 27% / 0% |
| 45 | -23 | 124 | 269 | 92% | ±286 | 74% | 4% / 90% / 6% |
| 60 | -8 | 148 | 309 | 87% | ±279 | 88% | 7% / 77% / 16% |

## Maintain, then start bulk on day 36

True 2,600; eats 2,600 for 5 weeks then 3,000 (+0.8 kg glycogen/water). The estimate should stay steady through the switch.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 35 | -17 | 137 | 274 | 82% | ±232 | 95% | 0% / 32% / 68% |
| 39 | -17 | 137 | 274 | 82% | ±232 | 95% | 0% / 32% / 68% |
| 42 | -17 | 137 | 274 | 82% | ±232 | 95% | 0% / 32% / 68% |
| 49 | -20 | 131 | 285 | 90% | ±279 | 97% | 2% / 93% / 5% |
| 63 | -13 | 145 | 295 | 81% | ±232 | 95% | 0% / 36% / 64% |

## Maintenance rises on day 46

True maintenance 2,500 → 2,800 (more steps/training); intake stays 2,800. Tests how fast it catches up.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 45 | +10 | 139 | 274 | 84% | ±230 | 95% | 0% / 35% / 65% |
| 53 | -215 | 235 | 437 | 51% | ±233 | 95% | 0% / 36% / 64% |
| 60 | -87 | 162 | 331 | 77% | ±235 | 95% | 0% / 38% / 62% |
| 67 | -3 | 135 | 284 | 82% | ±233 | 95% | 0% / 35% / 65% |
| 80 | -14 | 139 | 294 | 83% | ±233 | 95% | 0% / 35% / 65% |

## Formula badly wrong

True 2,900 but formula says 2,200. Data should take over within a few weeks.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 7 | -629 | 629 | 713 | 2% | ±424 | 14% | 100% / 0% / 0% |
| 14 | -190 | 233 | 446 | 78% | ±352 | 74% | 41% / 59% / 0% |
| 21 | -27 | 142 | 284 | 83% | ±231 | 95% | 0% / 31% / 69% |
| 28 | -47 | 145 | 313 | 81% | ±233 | 95% | 0% / 36% / 64% |
| 42 | -36 | 145 | 297 | 80% | ±233 | 95% | 0% / 33% / 67% |

## Logs 15% less than eaten

True 2,600, eats 2,600 but logs only 85%. Correct answer in LOGGED calories is 2,210.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | 0 | 143 | 285 | 79% | ±228 | 96% | 0% / 29% / 71% |
| 60 | +2 | 145 | 315 | 78% | ±229 | 95% | 0% / 31% / 69% |
