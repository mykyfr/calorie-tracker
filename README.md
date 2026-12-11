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

## Put it on your phone (GitHub Pages)

1. One-time: on GitHub open the repo → **Settings → Pages** → under "Build and deployment" set
   **Source** to **GitHub Actions**.
2. Every push to `main` runs the tests, builds the app and publishes it to
   `https://<your-username>.github.io/calorie-tracker/` (see `.github/workflows/deploy.yml`).
3. On your Android phone, open that link in **Chrome** → ⋮ menu → **Add to home screen / Install app**.
   It then opens full-screen and works offline. Updates arrive automatically the next time you open it.

Your data never leaves the phone: GitHub only hosts the app's code.

## Where things are

| Folder | What's in it |
|---|---|
| `src/core/` | Pure logic with no UI: dates, units, nutrients, the formula, trend weight, **the maintenance algorithm (`tdee.ts`)**, goals, and the data simulator |
| `src/data/` | The on-device database (IndexedDB via Dexie), data actions (`repo.ts`), estimate service, backup |
| `src/screens/` | One file per screen (Today, Add food, Weight, Insights, More…) |
| `src/ui/` | Shared UI pieces and formatting helpers |
| `tests/` | Unit tests and simulated-person scenarios |
| `scripts/` | The simulation report script |
| `docs/` | Algorithm test results |

The long comment at the top of `src/core/tdee.ts` explains the algorithm step by step.
Tuning constants are near the top of that file, each with a comment.
