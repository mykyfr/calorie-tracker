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
| 7 | -145 | 147 | 249 | 100% | ±424 | 14% | 100% / 0% / 0% |
| 14 | -45 | 166 | 351 | 90% | ±351 | 74% | 41% / 59% / 0% |
| 28 | -19 | 143 | 298 | 80% | ±233 | 95% | 0% / 36% / 64% |
| 60 | -17 | 148 | 312 | 79% | ±233 | 95% | 0% / 39% / 61% |

## Lean bulk (your plan)

True 2,650; eats +300 from day 1 (+0.8 kg glycogen/water in week 1); formula guessed 2,545.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 14 | -99 | 116 | 225 | 100% | ±422 | 13% | 100% / 0% / 0% |
| 28 | -21 | 143 | 303 | 80% | ±232 | 95% | 0% / 39% / 61% |
| 60 | -14 | 148 | 305 | 79% | ±233 | 95% | 0% / 37% / 63% |
| 90 | +1 | 145 | 300 | 82% | ±236 | 95% | 0% / 38% / 62% |

## Cut (−500/day)

True 2,600; eats 2,100 from day 1 (−1.2 kg glycogen/water); formula guessed 2,600.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 14 | +1 | 68 | 160 | 100% | ±422 | 13% | 100% / 0% / 0% |
| 28 | -4 | 143 | 294 | 79% | ±232 | 95% | 0% / 37% / 63% |
| 60 | -8 | 148 | 316 | 78% | ±232 | 95% | 0% / 37% / 63% |

## Very noisy scale

Lean bulk with double the water noise, frequent big salty spikes, only 30% tagged.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | -4 | 225 | 481 | 75% | ±327 | 91% | 27% / 71% / 3% |
| 60 | -12 | 242 | 473 | 74% | ±322 | 91% | 27% / 71% / 2% |

## Gappy data

Lean bulk; 40% of weigh-ins skipped, 30% of days half-logged, 7-day holiday with no data (days 31–37).

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | -26 | 125 | 262 | 95% | ±280 | 87% | 9% / 79% / 12% |
| 37 | -62 | 144 | 306 | 97% | ±386 | 52% | 74% / 26% / 0% |
| 45 | -22 | 124 | 261 | 92% | ±285 | 75% | 5% / 89% / 6% |
| 60 | -6 | 149 | 315 | 88% | ±279 | 88% | 7% / 79% / 14% |

## Maintain, then start bulk on day 36

True 2,600; eats 2,600 for 5 weeks then 3,000 (+0.8 kg glycogen/water). The estimate should stay steady through the switch.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 35 | -16 | 138 | 279 | 81% | ±232 | 95% | 0% / 33% / 66% |
| 39 | -16 | 138 | 279 | 81% | ±232 | 95% | 0% / 33% / 66% |
| 42 | -16 | 138 | 279 | 81% | ±232 | 95% | 0% / 33% / 66% |
| 49 | -19 | 133 | 289 | 90% | ±279 | 97% | 2% / 92% / 5% |
| 63 | -13 | 145 | 291 | 81% | ±234 | 95% | 0% / 35% / 65% |

## Maintenance rises on day 46

True maintenance 2,500 → 2,800 (more steps/training); intake stays 2,800. Tests how fast it catches up.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 45 | +11 | 140 | 273 | 84% | ±231 | 95% | 0% / 34% / 66% |
| 53 | -215 | 235 | 431 | 51% | ±233 | 95% | 0% / 37% / 63% |
| 60 | -87 | 163 | 352 | 76% | ±236 | 95% | 0% / 38% / 62% |
| 67 | -2 | 136 | 289 | 82% | ±233 | 95% | 0% / 36% / 64% |
| 80 | -14 | 140 | 293 | 82% | ±232 | 95% | 0% / 35% / 65% |

## Formula badly wrong

True 2,900 but formula says 2,200. Data should take over within a few weeks.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 7 | -630 | 630 | 715 | 2% | ±424 | 14% | 100% / 0% / 0% |
| 14 | -191 | 236 | 460 | 78% | ±351 | 74% | 41% / 59% / 0% |
| 21 | -28 | 143 | 288 | 81% | ±231 | 95% | 0% / 30% / 70% |
| 28 | -47 | 145 | 304 | 81% | ±233 | 95% | 0% / 36% / 64% |
| 42 | -36 | 146 | 291 | 79% | ±233 | 95% | 0% / 32% / 68% |

## Logs 15% less than eaten

True 2,600, eats 2,600 but logs only 85%. Correct answer in LOGGED calories is 2,210.

| Day | Bias | Typical error | 90% within | 80% range hit | Range width | Data share | Confidence (low/med/high) |
|---:|---:|---:|---:|---:|---:|---:|:--|
| 28 | +0 | 144 | 290 | 79% | ±228 | 95% | 0% / 32% / 68% |
| 60 | +2 | 146 | 315 | 78% | ±229 | 95% | 0% / 32% / 68% |
