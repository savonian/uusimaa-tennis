# Kentälle · Tennis court finder

Kentälle shows where you can play tennis in Uusimaa, Finland. One search covers **nine venues across three booking systems**, with start times, durations, and published prices side by side. Pick a slot and finish the booking on the club’s own site. The finder is in Finnish.

**[Open the live finder](https://uusimaa-tennis.vercel.app/)** · [Engineering walkthrough](docs/interview.md) · [Run locally](#run-locally)

![Kentälle on desktop, comparing one-hour courts at Grani Tennis and Rosegarden with date, time, and venue filters.](docs/images/finder-desktop.png)

To try it, choose **Huomenna** (tomorrow), select **1 h**, and sort by **Edullisin ensin** (lowest price). **Jaa haku** shares the search with its filters and sort order. Each club’s results appear as its calendar finishes loading.

<details>
<summary>See the mobile booking view</summary>

<img src="docs/images/finder-mobile.png" width="320" alt="Laajasalo’s mobile results sorted by price, showing a €7 half-hour court and booking links.">

Both screenshots show real offers for 1 December 2026. Current availability and prices come from the clubs.

</details>

## How a court becomes a search result

The Next.js route asks a provider adapter for a venue and day. Each adapter returns the same TypeScript slot type with a court, start, end, duration, optional price, and booking URL. The browser can then filter every venue the same way. [API route](app/api/availability/route.ts) · [Slot types](lib/domain.ts)

| Booking system | What the adapter reads | Where the player lands |
| --- | --- | --- |
| Cintoia · 5 venues | A published daily JSON feed joined to the club’s court directory | The club calendar with the tennis category requested |
| play.fi · 3 venues | Bookable links in the HTML timetable, including linked half-hour slots | The exact court, time, and duration offer, via the provider’s sign-in flow |
| Esport · 1 venue | Availability cells in two independently fetched court groups | The selected date and court group |

One production issue illustrates why the distinction matters. Cintoia sometimes returned an empty court directory while still publishing that day’s openings. Kentälle can match those live offers to previously verified court IDs. If an unfamiliar ID appears, the other courts stay visible and the club is marked partially checked. A missing daily feed is shown as unavailable. [Adapter implementation](lib/providers/cintoia.ts) · [Regression tests](tests/providers.test.ts)

## Run locally

Use **Node.js 24** and npm. Live searches need outbound HTTPS access to the booking providers. No API keys, accounts, or database setup are required.

```sh
git clone https://github.com/savonian/uusimaa-tennis.git
cd uusimaa-tennis
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The source repository requires GitHub access. The hosted finder is public.

## Verify a change

```sh
npm test
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

The unit suite replays sanitized provider responses, including fully booked days, partial calendars, and Helsinki daylight-saving transitions. Playwright tests the production build with a frozen clock on mobile and desktop, including keyboard-accessible booking links, shareable searches, and axe accessibility scans. These checks also run in GitHub Actions. The live verification scripts separately compare the app against current club calendars. [Development guide](docs/development.md) · [CI workflow](.github/workflows/checks.yml)

## Explore the implementation

- **Finder and filters** — Progressive club results, saved venue preferences, and cancellation when a player changes dates. [React component](app/ui/court-finder.tsx)
- **Provider integrations** — The three adapters, booking windows, and failure cases specific to each system. [Provider guide](docs/providers.md)
- **Load and freshness** — Concurrent searches share in-flight reads. The 30-second venue cache and bounded queues operate per server instance. [Cache](lib/cache.ts) · [Aggregation](lib/availability.ts)
- **Interview notes** — Three CV bullets and a five-minute walkthrough covering the demo, the Cintoia incident, testing, and scaling tradeoffs. [Walkthrough](docs/interview.md)
