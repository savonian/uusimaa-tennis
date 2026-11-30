# Development and operations

## Local runtime

Use Node.js 24.x and install the locked dependencies with `npm ci`. Run `npm run dev` and open [localhost:3000](http://localhost:3000). The finder requires outbound HTTPS to the public booking services. You can run it without API keys, a database, or an environment file. On Windows, use `npm.cmd` and `npx.cmd` if PowerShell blocks the script shims. [Provider sources and booking links](providers.md)

## Availability API

An unauthenticated GET request returns the selected venues’ offers for one Helsinki calendar day. This example uses today’s date and selects two venues.

```sh
curl "http://localhost:3000/api/availability?venueIds=laajasalo,targa&startTime=17:00&endTime=21:00"
```

| Parameter | Default | Accepted values |
| --- | --- | --- |
| `date` | Today in `Europe/Helsinki` | A valid `YYYY-MM-DD` from today through 30 days ahead, inclusive. Each provider also enforces its own booking window. |
| `startTime` | `00:00` | Earliest allowed start, in 24-hour `HH:mm` format. |
| `endTime` | `24:00` | Latest allowed end, strictly later than `startTime`. Use `24:00` for midnight at the end of the selected date. |
| `venueIds` | All venues | Comma-separated venue IDs. An explicitly empty value selects none. |
| `providerIds` | All providers | Comma-separated values from `cintoia`, `playfi`, and `esport`. The two ID filters apply together. |

The response includes the search window, `timeZone`, `slots`, per-venue entries in `providers`, `partial`, and `updatedAt`. Slot timestamps are UTC instants. Each slot gives its court, duration in minutes, booking URL, and the price in euros if the provider published one. Only future starts within the requested window appear in `slots`. Each venue’s `totalSlots` counts its offers before the API’s time filtering. [Venue IDs](../lib/venues.ts) | [Response types](../lib/domain.ts)

Use each venue’s `status` to interpret the results. An `ok` result with zero matches means the requested search found no openings. A `partial` result retains the offers the adapter could verify. An `error` result carries a reason, such as `unsupported_range` or `unavailable`. When present, `bookingWindow.firstDate` and `lastDate` are inclusive. `fetchedAt` timestamps the venue result or slot, while `updatedAt` timestamps the assembled response. [Aggregation](../lib/availability.ts)

| HTTP status | Meaning |
| --- | --- |
| `200` | Valid search. Check the per-venue statuses even when the request succeeds. |
| `400` | Invalid date, time window, venue or provider ID, or a request URL exceeding 2,048 characters. |
| `429` | The caller exhausted the local request budget. `Retry-After` gives the wait in seconds. |
| `500` | Unexpected error assembling the response. |

The route sends `Cache-Control: no-store`. Within one server process, identical venue/date checks can share an in-flight request and reuse a result for 30 seconds. Each client has a budget of 42 venue checks per minute per process. A search costs one unit per selected venue, with a minimum cost of one. A provider’s own throttling is reported in the venue result. [Route handler](../app/api/availability/route.ts) | [Request budget](../lib/request-limit.ts)

## Local checks

Run the following from the repository root after installing dependencies.

```sh
npm test
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Unit tests cover parsers, booking-window boundaries, Helsinki daylight-saving transitions, request budgets, and cache and queue behavior. The browser suite starts the production build on `127.0.0.1:3100` when `BASE_URL` is unset. Keep that port free and rebuild after changing the application. Playwright uses recorded provider responses and a frozen clock for finder scenarios, including failure and partial-result states. It exercises the production API’s validation directly and runs accessibility scans in mobile and desktop Chromium. [Test fixtures](../tests/fixtures/README.md) | [Browser configuration](../playwright.config.ts)

## Live verification

These checks read public calendars and depend on current provider responses. Run whichever matches the change under review.

| Command | What it checks |
| --- | --- |
| `npm run test:live:horizons` | Calls all three adapters directly for tomorrow, each venue’s last bookable date, and the following date. Requires network access. |
| `npm run test:live -- targa` | Compares an API offer with Cintoia’s visible calendar. Other venue arguments include `tennispuisto`, `rosegarden`, `martinmaki`, and `cherry`. Use `targa outdoor` for outdoor courts. |
| `npm run test:live:html -- laajasalo` | Compares an offer with a play.fi or Esport calendar. Also accepts `smash`, `olari`, and `esport`. Use `laajasalo 2` for outdoor courts or `esport 4` for the second Esport group. |
| `node scripts/verify-production-api.mjs` | Checks production headers, validation, all nine venue statuses, and each booking-window boundary. Set `BASE_URL` to the production server under test. |
| `node scripts/verify-product-live.mjs` | Opens the finder in four viewport sizes and follows booking links. Its report records skipped links when a venue has no confirmed slot. |

The browser-based live checks require Chromium and a running app. They default to `http://localhost:3000`. Set `BASE_URL` for a different local or deployed server. Set `VERIFY_DATE` to a bookable `YYYY-MM-DD` for visible-calendar comparisons when today’s playing hours have passed. The product check defaults to tomorrow. Local reports and screenshots go in the ignored `.artifacts/` directory. Raw provider captures can include session details.

In a POSIX shell, set the target for a single production check.

```sh
BASE_URL=https://uusimaa-tennis.vercel.app node scripts/verify-production-api.mjs
```

In PowerShell, set `$env:BASE_URL = 'https://uusimaa-tennis.vercel.app'` before running the script. Remove it with `Remove-Item Env:BASE_URL` before returning to local browser tests.

## Deployment and diagnostics

Production uses a Next.js Node runtime on Vercel in Stockholm (`arn1`). The availability route has a 60-second execution limit. When deploying, compare the production deployment’s commit SHA with the intended revision, then verify the public domain. For self-hosting, build the app in a separate release directory with `npm run build` and run `npm start` behind an HTTPS proxy. Give the proxy at least 60 seconds for an availability request. Building in place while a server is running can invalidate its asset references. [Production site](https://uusimaa-tennis.vercel.app) | [Region configuration](../vercel.json)

Structured availability logs report venue, provider, status, count, elapsed milliseconds, and cache outcome. In development, `/api/health` reports observations for the current process. Production returns `404` for that endpoint. Caches, request budgets, and provider concurrency limits apply independently to each instance. If traffic spans multiple instances, use a trusted ingress to enforce any deployment-wide rate limit and to set the forwarded client address. [Health diagnostics](../lib/health.ts) | [Cache implementation](../lib/cache.ts)

The September 2026 release added Laajasalo and Grani/Targa. On 30 November 2026 the standalone finder replaced the earlier alert pilot. Its runtime reads public calendars directly. Historical alert migrations belong to the retired service and are unnecessary for deployment.
