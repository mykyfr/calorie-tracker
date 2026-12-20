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
3. On your Android phone, open that link and install it:
   - **Chrome**: ⋮ menu → **Install app** (or **Add to home screen**).
   - **Firefox**: ⋮ menu (bottom-right if your address bar is at the bottom) → **Add app to Home screen**
     (called **Install** or **Add to Home screen** in some versions). In newer versions it may be inside
     **More** or the **Share** menu.
   It then opens full-screen and works offline. Updates arrive automatically the next time you open it.
   Barcode scanning works in both: Chrome has a built-in reader, and other browsers use one bundled with the app.

Your data never leaves the phone: GitHub only hosts the app's code.

### Alternative: Netlify

Sign in at netlify.com → **Add new site → Import an existing project** → choose this repo.
Build command `npm run build`, publish directory `dist`. Netlify serves the app at the site
root, so leave `GITHUB_PAGES` unset. You get a `https://<name>.netlify.app` link; install it
the same way. (Use one host or the other: each address has its own separate copy of your data.)

## Your data

Everything is stored in the browser's IndexedDB on the phone. **More → Backup and data** has:

- **Full backup** (JSON): everything, for restoring. On Android, "Back up to Drive, email…"
  opens the share sheet so you can save it straight to Google Drive. Restoring replaces all
  current data.
- **Spreadsheets (CSV)**: daily summary, the full food log, and weigh-ins, for Excel or
  Google Sheets. Dates are DD/MM/YYYY.
- **Import weigh-ins (CSV)**: date and weight columns; DD/MM/YYYY or YYYY-MM-DD; kg, or lb
  if the header says so.

A banner on Today reminds you to back up (every 2 weeks by default; change it or turn it off
in **Settings**).

## Food data

- **UK food database** (built in, offline): about 2,900 everyday foods with full vitamins and minerals from
  McCance and Widdowson's *The Composition of Foods Integrated Dataset* (CoFID 2019), Public Health England.
  Contains public sector information licensed under the
  [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
  `src/data/cofid-data.json` is generated from the official spreadsheet by `scripts/build-cofid.py`.
- **Open Food Facts**: branded products and barcode lookups (Open Database Licence).
- **AI estimates**: Add food → AI: paste the reply from your own AI chat and every item is logged with all its
  nutrients. Tap an item to shorten its name or change its grams (everything rescales). No API key needed.

## Handy features

- **Today**: tap the date to jump to any day, or swipe left/right to move between days. A day note box sits under
  the "anything unusual" tags. From Tuesday on, a "This week" line shows your average so far and what to eat for the
  rest of the week to still average your target (only complete days count, and it never suggests more than 20% above
  or below target).
- **Adding food** starts at the amount you had last time, or the first serving size.
- **Past entries** have a "Log this again today" button.
- **Goal weight** (More → Profile and goal): the Weight and Insights screens show progress and roughly when you'll
  get there, at your recent trend rate (or your planned rate if there isn't enough data yet).
- **Restoring a backup** first saves a copy of what's on the phone now to Downloads.
- **Saved meals** (More → Saved meals, or the Meals tab when adding): build one from your foods with an amount for
  each, edit it later, and "Save as a copy" for variations (e.g. a smoothie with different milk). Adding it logs each
  food as its own line, so you can change any amount that day and every nutrient follows.
- **AI estimates are saved as foods** ("AI estimate" brand), so changing the grams later rescales everything. Older
  AI entries and saved-meal items can be converted ("Make it a food you can reuse" / "Make adjustable"), and any
  quick entry can be scaled with "Had more or less?".
- **Create a food from anywhere you search**: "+ Create a new food" sits under the search box, including while
  building a saved meal or recipe, and the new food goes straight in without losing what you'd entered.
- **Fill in a food's missing vitamins with AI**: in the food editor, paste an AI reply into "From AI", then
  "Fill in" the blank boxes only, or "Replace all" with the AI's numbers (undo available).
- **Quick add from AI**: Quick add has a "From AI" paste box that fills in every number (several items are added
  together).
- **% of your day**: next to each vitamin, mineral, sugars, salt and so on (in the food editor, Quick add, a
  logged entry, the log screen and the AI tab), a small % shows how much of your daily target or limit that
  amount gives. Sugars use the 90 g label reference intake.
- **Paste button** on the AI reply boxes, and the Add screen opens on the tab you used last.
- **Clear a food's numbers in one tap**: "Clear all numbers" or "Clear vitamins and minerals", with Undo.
- **Fixing a food fixes what you logged**: saving an edited food also updates every diary entry that used it
  (recipes you logged with it change by that food's part only, and saved meals follow). Untick "Also update…"
  to leave past days alone.
- **No lost work**: leaving a screen with unsaved changes (Back, the ← arrow, the tabs, closing the app) asks
  first; Cancel keeps you there. Deleting a diary entry or weigh-in asks too. Typing in Quick add or the AI tab
  survives switching tabs.

## Vitamins and minerals report

Insights → *See all vitamins and minerals* (or Today → Full nutrition → *See the last 7 days*) shows your
daily averages over 7, 14 or 28 complete days against UK targets for your sex and age (`src/core/drv.ts`):
Reference Nutrient Intakes (COMA 1991), SACN advice for vitamin D and fibre, and UK limits for salt,
saturated fat and alcohol. Thiamin and niacin scale with the calories you eat and B6 with your protein.
It lists what to focus on, how many days each target was met, which foods supplied it, and good sources.
A nutrient is only judged when the foods you logged cover at least half your calories with data for it.
Food that doesn't list a nutrient isn't counted as zero: that share of your calories is filled in at the same
rate per calorie as the food that did list it (shown with "~" or "about"), and anything the listed food alone
already meets counts as met. The one-day nutrition screen shows partial totals as minimums ("≥40%").

## Where things are

| Folder | What's in it |
|---|---|
| `src/core/` | Pure logic with no UI: dates, units, nutrients, the formula, trend weight, **the maintenance algorithm (`tdee.ts`)**, goals, and the data simulator |
| `src/data/` | The on-device database (IndexedDB via Dexie), data actions (`repo.ts`), estimate service, backup, CSV import/export |
| `src/screens/` | One file per screen (Today, Add food, Weight, Insights, More…) |
| `src/ui/` | Shared UI pieces and formatting helpers |
| `tests/` | Unit tests and simulated-person scenarios |
| `scripts/` | The simulation report script |
| `docs/` | Algorithm test results |

The long comment at the top of `src/core/tdee.ts` explains the algorithm step by step.
Tuning constants are near the top of that file, each with a comment.
