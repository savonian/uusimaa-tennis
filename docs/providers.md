# Maintaining the booking providers

Kentälle reads nine venues through three anonymous public booking services. Each adapter returns a venue result with a status, an observation time, and the court offers it could confirm. A visitor completes the booking with the venue. [Venue registry](../lib/venues.ts) | [Result types](../lib/domain.ts)

| Venue ID | Public calendar | Court groups |
| --- | --- | --- |
| `targa` | [Grani Tennis / Targa Arena](https://targaarena.cintoia.com/) | Cintoia `tennis` for indoor courts, `ulkotennis` for the Targa and Grani outdoor courts |
| `tennispuisto` | [Tapiolan Tennispuisto](https://tennispuisto.cintoia.com/) | Cintoia `sisätennis` and `ulkotennis`, excluding the practice court |
| `rosegarden` | [Rosegarden](https://rosegarden.cintoia.com/) | Cintoia `tennis` |
| `martinmaki` | [Martinmäen Tenniskeskus](https://evs.feel.cintoia.com/?_c=tennis%20martinm%C3%A4ki) | EVS account, `tennis martinmäki` |
| `cherry` | [Cherry Arena](https://evs.feel.cintoia.com/?_c=tennis%20aktia) | Same EVS account, `tennis aktia`, excluding ball-machine hire |
| `smash` | [Smash Center](https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=1) | play.fi tenant `smashcenter`, sport 1 |
| `olari` | [Smash Olari](https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=7) | play.fi tenant `smashcenter`, sport 7 |
| `laajasalo` | [Laajasalon Tennishallit](https://play.fi/laajasalo/booking/booking-calendar) | play.fi tenant `laajasalo`, sport 1 indoors and 2 outdoors |
| `esport` | [Esport Center](https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=3) | `pageId=3` for Tennis 1–8 and `pageId=4` for Tennis 10–14 |

## Booking windows and incomplete results

The application accepts Helsinki dates from today through 30 days ahead. Each provider supplies its own inclusive booking window. For a search outside that window, the API returns `unsupported_range` with the known dates. A group that silently returns a different day inside the window fails validation. [Date handling](../lib/time.ts) | [Search and aggregation](../lib/availability.ts)

| Venue status | What the finder can show |
| --- | --- |
| `ok` | The checked calendar's matching offers. A successful calendar can have zero matches. |
| `partial` | Confirmed offers from the courts or groups the adapter could check. A warning stays visible even if those courts had zero matches. |
| `error` | The failure or booking-window message and a link to check the venue directly. Other venues continue loading. |

## Cintoia

1. Query the public Firestore `inits` collection for the venue host and `webr` configuration. Validate the account, opening date, and membership restrictions. The calendar's `daysahead` setting gives the inclusive end date, with the public client's 13-day default.
2. Request `getResources` from the public `ui-get` function using the site's origin. Resolve court IDs to names and tennis categories. On 30 November 2026, the endpoint sometimes returned HTTP 200 with an empty resource map. For that specific response, the adapter uses a dated directory verified against the four public accounts. An unfamiliar ID in either directory produces a partial result and preserves the identified courts. Refresh the directory from successful public metadata when groups change. [Verified court directory](../lib/providers/cintoia-courts.ts)
3. Read the date entry in `freeindex/<account>/indexes/public`. Accept the daily JSON URL only on the expected S3 origin and account/date path. A missing publication inside the booking window produces `unavailable`. Every start time, offered duration, and euro price comes from the daily feed. Prices are integer cents, `ex` contains alternative durations, and a closing time of `2359` means midnight. [Cintoia adapter](../lib/providers/cintoia.ts)

The booking button opens the relevant calendar category. EVS uses `_c` and can retain a returning visitor's saved venue preference. The other accounts use `_rcat`. The visitor selects the date, court, and time in the calendar.

## play.fi

The adapter reads the day-view HTML, validates the date-picker limits and selected sport, and follows links in `.s-avail` and linked `.s-avail-short` cells. The tenant-specific booking link identifies the court, start time, and duration. Unlinked short cells at closing time and ball-machine rentals are excluded. A euro quote beside the link supplies the price when its displayed duration matches the offer. The visitor's booking link preserves the exact offer through to play.fi's sign-in page. [play.fi adapter](../lib/providers/playfi.ts)

Laajasalo publishes separate indoor and outdoor calendars. The outdoor group can explicitly report “Ei aukioloaikaa valitulle päivälle.” That is a checked, closed group. An unrecognized empty page is a parsing failure. One failed group leaves the verified group visible with a warning.

## Esport

The adapter checks both court groups independently. It validates the date against the selector's options, verifies the selected group, and maps each cell to its court header and the time printed in its row. A bookable cell has both `state_white` and `res_success`. This preserves the half-hour offsets in group 4. Booking links carry the date and group, and the visitor chooses the court and time. Prices remain unknown because the public cells provide no slot quote. [Esport adapter](../lib/providers/esport.ts)

## Checking a provider change

Start with the venue's public calendar for the same Helsinki date, group, and court. Compare an offered start time, duration, price if present, and booking destination. A fully booked day or seasonal closure is a useful second case. Raw inspection captures belong in the ignored `.artifacts/` directory. Commit only the sanitized fields or markup the regression test needs. [Fixture contents and dates](../tests/fixtures/README.md)

Run these commands from the repository root. The first checks historical fixtures offline. The second queries all live adapters for tomorrow, the last bookable day, and the following day.

```sh
npm test
npm run test:live:horizons
```

For a browser comparison, start the app locally and install Playwright Chromium as described in the [README](../README.md). Set `VERIFY_DATE` to an open date with offers and run the check for the affected venue. The default app address is `http://localhost:3000`. Use `BASE_URL` to check another deployment.

```sh
npm run test:live -- targa
npm run test:live:html -- laajasalo
npm run test:live:html -- esport 4
```

## Request limits and freshness

Venue/date results cache for 30 seconds, including failures. Cintoia caches configuration for five minutes and valid court metadata for one hour. A short cache shares even an empty metadata reply for one minute. The date index and daily feeds cache for 30 seconds. Concurrent requests with the same key share work within one server process. [Cache implementation](../lib/cache.ts)

Each provider request has a 12-second timeout and a 4 MB body limit. Cintoia runs up to three venue operations concurrently, play.fi and Esport each run up to two calendar-group requests. Each limiter queues up to 16 operations for up to 15 seconds. Independent instances have separate caches and budgets. [Bounded HTTP transport](../lib/providers/http.ts) | [Public API request budget](../lib/request-limit.ts)
