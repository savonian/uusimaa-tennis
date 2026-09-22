# Kentälle

Public tennis availability across nine venues in Uusimaa. Search in Finnish, compare times and published prices, and continue to the venue's own booking service. Optional authenticated availability watches send Telegram alerts; the app does not process payments or reserve courts. See [watch setup and scheduling](docs/WATCHES.md) and the [disabled-booking feasibility audit](docs/CINTOIA-BOOKING-FEASIBILITY.md).

## Run locally

Use Node.js 24 LTS and npm. Verified with Node 24.19.0 on Windows; dependencies are pinned in `package-lock.json`.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open http://localhost:3000. No API keys or environment file are needed. Availability requires outbound HTTPS to the public sources in [PROVIDERS.md](PROVIDERS.md). In PowerShell with script execution disabled, use `npm.cmd` and `npx.cmd`.

## Verification and production

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm run test:e2e
npm audit --omit=dev
npm start
```

Browser tests start the **production build** on `127.0.0.1:3100`; keep that port free and rebuild after code changes. They use sanitized historical provider responses and a frozen browser clock, exercise mobile/desktop interactions, and run axe WCAG scans. They do not contact booking providers. Deterministic tests also cover parser failures, horizon boundaries, DST, prices, aggregation, caching, and queue recovery.

Deploy a Node server behind an HTTPS proxy; static export cannot run the API. Use `npm run build` followed by `npm start`. Build in a separate release directory or stop the old process first: overwriting a running server's `.next` directory can break its asset references. Keep the process alive for useful cache reuse. Caches and concurrency limits are process-local, so use ingress rate limiting and consider a shared cache before scaling to many replicas. Allow at least 60 seconds per server request for bounded queue waits and upstream timeouts.

## Vercel deployment

Production: https://uusimaa-tennis.vercel.app. Source: https://github.com/savonian/uusimaa-tennis (private).

The project uses Node 24, the Stockholm (`arn1`) function region, and a 60-second availability-function limit. No provider secrets are needed. `.vercelignore` excludes local evidence and environment files from CLI uploads; `.vercel/` holds ignored account/project linkage. Process-local caches are not shared between Vercel instances.

After the verification suite passes, commit and push `main`, then run `npx vercel deploy --prod --scope savonian`. Verify the deployment's Git SHA against `git rev-parse origin/main`. Automatic deployments on push additionally require connecting the GitHub account and repository in Vercel.

To verify the deployed service in PowerShell:

```powershell
$env:BASE_URL = 'https://uusimaa-tennis.vercel.app'
node scripts/verify-production-api.mjs
node scripts/verify-product-live.mjs
npm.cmd run test:e2e
```

The API check requires live results from every venue and checks the last bookable date and the following date. The product check visits real booking destinations and captures four viewport sizes. Browser tests with `BASE_URL` use the deployed frontend, intercept availability only inside the test browser to exercise failures deterministically, and check real production API validation. They do not simulate an outage in the production backend.

## Search and booking

- Tapiolan Tennispuisto, Rosegarden, Martinmäen Tenniskeskus, Cherry Arena, Smash Center, Smash Olari, Esport Center, Laajasalon Tennishallit, and Grani Tennis / Targa Arena.
- Date, time, duration, venue selection, and price/time sorting. Shareable URLs retain the search; venue preferences are saved locally in the browser.
- All times use `Europe/Helsinki`. Search today through 30 days ahead; each provider independently enforces its often shorter public window.
- Results arrive per venue. Refreshes retain visible slots while checking; failed refreshes remove unconfirmed slots. Past start times disappear automatically.
- Failed providers and unsupported dates are distinct from a successfully checked empty calendar. Partial Esport results retain only verified court groups.
- Prices appear only when published for that slot. “Hinta hallilta” means no confirmed public price is available.
- play.fi links identify a slot and send anonymous visitors to login. Cintoia links request the category, but require selecting date/time again; EVS may retain a returning visitor's saved category. Esport links retain date and court group. Calendar links include handoff instructions; the provider confirms booking and price.

## API

```text
GET /api/availability?date=YYYY-MM-DD&startTime=17:00&endTime=21:00&venueIds=tennispuisto,smash
```

| Parameter | Default | Meaning |
| --- | --- | --- |
| `date` | Helsinki today | Strict date, today through +30 days inclusive |
| `startTime` | `00:00` | Earliest slot start, `HH:mm` |
| `endTime` | `24:00` | Latest slot end, strictly after start time |
| `venueIds` | All | Comma-separated IDs in `lib/venues.ts`; explicit empty value selects none |
| `providerIds` | All | `cintoia`, `playfi`, `esport` |

The response includes `slots`, per-venue `providers`, `partial`, `timeZone`, and `updatedAt`. Slots have UTC ISO instants, duration in minutes, optional EUR price in euros, booking URL, and source `fetchedAt`. Statuses can include an inclusive `bookingWindow: { firstDate, lastDate }`. `updatedAt` is response assembly time, not upstream observation time. See [domain types](lib/domain.ts).

Valid searches return HTTP 200 even when providers fail: inspect their individual statuses. Invalid input returns 400; unexpected request failures return a generic 500. API responses use `Cache-Control: no-store`; provider caching is separate. `/api/health` reports process-local diagnostics only in development, returning 404 in production. Structured logs include provider, venue, status, count, elapsed time, and cache status, not personal bookings.

## Live checks

Start a server with network access. These checks make only public read requests and can fail when upstream availability changes. Never replace failed live data with fixtures.

```sh
node scripts/inspect-horizons.mjs
npm run test:live:horizons
npm run test:live -- tennispuisto
npm run test:live -- rosegarden
npm run test:live -- martinmaki
npm run test:live -- cherry
npm run test:live -- targa
npm run test:live -- targa outdoor
npm run test:live:html -- laajasalo
npm run test:live:html -- laajasalo 2
npm run test:live:html -- smash
npm run test:live:html -- olari
npm run test:live:html -- esport
npm run test:live:html -- esport 4
node scripts/verify-product-live.mjs
```

Set `BASE_URL` for a server other than `http://localhost:3000`, and `VERIFY_DATE=YYYY-MM-DD` for a particular day in the visible-calendar scripts. Use tomorrow after today's playing hours; the product verifier defaults to tomorrow. It records unavailable venues as skipped link checks, so inspect its report as well as the exit status. The horizon verifier checks tomorrow, the last offered day, and the next day directly through all adapters and requires every venue to pass.

Screenshots and timestamped evidence go to ignored `.artifacts/`. Debug captures can contain provider-page session details; keep them local. [Sanitized fixtures](tests/fixtures/README.md) are historical test inputs, never availability fallbacks. [Provider documentation](PROVIDERS.md) records observed limits, verification results, and known limitations.

## Structure

- `app/ui/court-finder.tsx`, `app/globals.css`: responsive finder UI.
- `app/api/`: normalized availability and development diagnostics.
- `lib/providers/`: public adapters and bounded HTTP transport.
- `lib/availability.ts`, `lib/cache.ts`, `lib/time.ts`: aggregation, cache, scheduling, and Helsinki time handling.
- `tests/`: deterministic and production browser tests.
- `scripts/`: public-calendar inspection and verification.

Read `AGENTS.md` before changing this repository, including its installed Next.js documentation requirement.

The [continuation audit and verification record](VERIFICATION.md) documents the preserved checkpoint, fixes, final checks, and external limitations.
