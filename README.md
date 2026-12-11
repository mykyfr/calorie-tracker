# Calorie Tracker

A personal calorie and weight tracker that works out your real maintenance calories
from your own data. It's an installable web app (PWA): it works offline, needs no
account, and keeps all your data on your phone.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install        # once
npm run dev        # start the app at http://localhost:5173
npm test           # run all unit tests
npm run sim-report # re-run the algorithm simulations -> docs/algorithm-test-results.md
npm run build      # production build into dist/
```

## Where things are

| Folder | What's in it |
|---|---|
| `src/core/` | Pure logic with no UI: dates, units, nutrients, the formula, trend weight, **the maintenance algorithm (`tdee.ts`)**, goals, and the data simulator |
| `src/data/` | The on-device database (IndexedDB via Dexie) and the stored data types |
| `tests/` | Unit tests and simulated-person scenarios |
| `scripts/` | The simulation report script |
| `docs/` | Algorithm test results |

The long comment at the top of `src/core/tdee.ts` explains the algorithm step by step.
Tuning constants are near the top of that file, each with a comment.
