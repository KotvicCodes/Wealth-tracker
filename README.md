# Wealth Tracker

Who are the richest people in the world, and how did their wealth change today, this year or in five years? Wealth Tracker ranks more than 3,000 billionaires from **Forbes' public real-time list** and keeps itself up to date.

**[Open the app](https://wealth-tracker-nine-phi.vercel.app/)**

![Wealth Tracker performance view with one-year returns, best and worst performers, and the top gainers and losers](docs/screenshot.png)

## What it does

- **Rankings**: all billionaires on the list with net worth, daily, 3-month and
  1-year returns ($ and %), a 5-year trend sparkline, search, country/industry
  filters, column sorting, and a Top 500 scope toggle. Click any row for a
  person detail view with returns across every period and a 2021-to-now
  wealth chart.
- **Performance**: returns over a selectable period (Day, 1M, 3M, YTD, 1Y,
  3Y, 5Y) with aggregate, average and median change, gainer/loser counts,
  best and worst performers, top movers by $ and by %, average return by
  industry and country, a return distribution histogram, and wealth
  trajectories of the current top 8.
- **Analysis**: stat tiles (combined/average/median wealth, today's aggregate
  move, $100B+ club size, top-10 share, Gini coefficient, median age), top
  daily gainers/losers, billionaire counts and combined wealth by country and
  industry, net-worth distribution, wealth-concentration curve, combined
  wealth of the current list over time, age distribution, average net worth
  by age, self-made and gender composition.
- **Your Odds**: pick a country, industry and gender and get a tongue-in-cheek
  estimate of the chance that a person with that profile is on today's list,
  with a factor-by-factor multiplier breakdown vs the average person. Uses
  rough embedded population and workforce figures and assumes the factors are
  independent; the page carries a disclaimer saying exactly that.

The Performance period (1Y by default) and the odds profile are remembered across
visits in the browser's local storage.

## What is interesting inside

- **Small.** The live proxy asks Forbes only for the fields the app needs, so the whole list is about 230 KB over the network.
- **It looks after itself.** A daily cron saves a snapshot and refreshes the population figures once a week, and each April the yearly lists move on by a year. See [Zero-maintenance design](#zero-maintenance-design).
- **Estimates are marked.** Estimated 1M and 3M returns carry a `*` in the table and in the detail of a person, and the Performance view says how many of its returns are estimated. People who share a name show no yearly return instead of a wrong one. See [Data notes](#data-notes).
- **No framework.** Plain TypeScript with Chart.js, and the same code serves the site locally and on Vercel.

## Run locally

Requires Node.js 26 (`^26.0.0`, also in `.nvmrc`) and npm. No account or key is needed.

```sh
git clone https://github.com/KotvicCodes/Wealth-tracker.git
cd Wealth-tracker
npm ci
npm run dev
```

Open http://localhost:8000 (override the port with `PORT`). The TypeScript
server uses Vite for browser modules and hot reload, and shares its API handlers
with Vercel. Without `BLOB_READ_WRITE_TOKEN`, snapshots and reference data are
stored in `data/`. Existing JSON files work without conversion. To try changes
without touching that data, point `DATA_DIR` at another folder:

```sh
DATA_DIR=data/scratch PORT=8001 npm run dev
```

For a production build and local smoke test:

```sh
npm run build
npm start
```

## Architecture

- `app.ts` is a framework-free TypeScript frontend; Vite bundles Chart.js and
  CSS. `web/` holds its formatting, chart options, and odds reference tables.
- `shared/` is used by both sides: `types.ts` defines the API, snapshot, and
  reference-data contracts, `names.ts` matches people across lists, and
  `history.ts` picks the snapshot for a return window.
- `lib/` holds Forbes fetching, storage, population refreshes, and HTTP handlers.
  `server.ts` and the TypeScript functions in `api/` use the same implementation.
- The live proxy requests only the fields the app needs, so the payload is
  ~200 KB instead of ~41 MB, and it is cached in memory for 10 minutes.

## Data notes

- Yearly returns (1Y/3Y/5Y) compare against past annual Forbes lists
  (2021 to 2025), bundled as `api/annual.json` so cold starts are instant.
  People are matched across years by normalized name, so brand-new billionaires
  show no data for years before they appeared. People who share a name cannot be
  told apart this way, so they show no yearly returns, and their 1M/3M values are
  estimates.
- 1M and 3M returns use this app's own daily snapshots (`lib/storage.ts`):
  local dev writes them to `data/history.json`; on Vercel they go to Blob,
  written by the daily cron. Until ~90 days of snapshots exist, these windows
  fall back to an estimate interpolated between the latest annual list
  (`archivedWorth`, dated by `archivedAsOf` in `lib/forbes.ts`) and the
  live value; estimated numbers are marked with `*` in the
  table and the detail of a person, and counted in the Performance view.

## Zero-maintenance design

The site is meant to keep itself correct without anyone touching it:

- The annual-list years advance automatically each April
  (`latestListYear()` in `lib/forbes.ts`): the newest past list is fetched
  once, cached to storage as `annual_extra.json`, and the frontend re-anchors
  its 1Y/3Y/5Y periods and year axes to whatever years the API serves.
- Once a week the daily cron refreshes working-age population figures
  (per country and worldwide) from the World Bank API into `reference.json`
  (`lib/reference.ts`); the Your Odds view prefers them over its bundled
  fallback estimates. Industry workforce figures stay static on purpose: the
  odds math only uses their ratios (uniform growth cancels out) and no public
  API reports workforce by Forbes' industry categories.
- 1M/3M returns upgrade themselves from estimates to measured values as daily
  snapshots accumulate.

## Deploy to Vercel

1. Import this repository into Vercel with the Vite preset and Node.js 26.
   `vercel.json` builds the browser app into `dist/`; Vercel builds the TypeScript
   functions in `api/` separately. The annual-list JSON is imported by the API
   and bundled with its functions.
2. Connect a **public Blob** store to set `BLOB_READ_WRITE_TOKEN`. Existing public
   stores and the paths `history.json`, `reference.json`, and `annual_extra.json`
   remain compatible. Without a token, storage falls back to local files;
   Vercel deployments need Blob for persistence.
3. Optionally configure `CRON_SECRET`. When set, cron requests must send
   `Authorization: Bearer <CRON_SECRET>`.
4. Deploy. The daily cron calls `/api/cron` at 22:00 UTC. Call it manually
   (with the authorization header when configured) to seed the first snapshot.

Routes: `/` serves the app, `/api/billionaires` proxies the live list,
`/api/history` returns the snapshots closest to 30 and 90 days ago, keyed by `30`
and `90` (the full history is about 12 MB), `/api/cron` writes today's snapshot and refreshes
population figures weekly, and `/api/reference` returns those figures. The cron
responds with status 500 if the snapshot could not be saved. The local server
also saves snapshots and refreshes reference data after loading the live list,
so local history builds without a scheduler.

## Validation and dependencies

```sh
npm test       # tests only
npm run build  # type check and production bundle
npm run check  # both, the same steps as CI
```

The build runs strict TypeScript checking before producing the browser bundle.
Tests cover Forbes caching and annual joins, API errors and cron authorization,
snapshot retention and selection, the installed Blob SDK with mocked HTTP, World Bank
refreshes, and frontend interactions with fixture data. They use temporary
storage and never need production credentials or call the live data services.

CI runs the tests and build on Node.js 26. `package-lock.json` locks direct and
transitive dependencies, including Chart.js. Dependabot checks npm packages and
GitHub Actions weekly; updates require review and merging.

Keep production `BLOB_READ_WRITE_TOKEN` and `CRON_SECRET` scoped to Production
in Vercel. Connect a separate Blob store if previews need persistent storage.

## License

[MIT](LICENSE)
