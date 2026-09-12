# Public availability providers

Kentälle reads anonymous public availability. It does not reserve slots, sign in, retrieve private bookings, or infer availability from occupied periods. Invalid responses fail closed.

## Booking windows

These inclusive limits were checked on **12 September 2026** against visible date pickers and public responses. The adapters read current provider configuration; these are observations, not hardcoded horizons.

| Venue / ID | Provider | Last selectable date | Days after today |
| --- | --- | --- | --- |
| [Tapiolan Tennispuisto](https://tennispuisto.cintoia.com/) / `tennispuisto` | Cintoia | 2026-10-12 | 30 |
| [Rosegarden](https://rosegarden.cintoia.com/) / `rosegarden` | Cintoia | 2026-09-27 | 15 |
| [Martinmäen Tenniskeskus](https://evs.feel.cintoia.com/?_c=tennis%20martinm%C3%A4ki) / `martinmaki` | Cintoia / EVS | 2026-09-26 | 14 |
| [Cherry Arena](https://evs.feel.cintoia.com/?_c=tennis%20aktia) / `cherry` | Cintoia / EVS | 2026-09-26 | 14 |
| [Smash Center](https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=1) / `smash` | play.fi | 2026-10-03 | 21 |
| [Smash Olari](https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=7) / `olari` | play.fi | 2026-10-03 | 21 |
| [Esport Center](https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=3) / `esport` | Esport | 2026-09-26 | 14 |

The app search ceiling is +30 days. Dates outside a provider's window return `unsupported_range` with the known window. Missing published data inside a Cintoia window is an unavailable feed, not zero slots or a shorter window. A returned date differing from the requested date inside a known window is `response_changed`.

## Cintoia

### Sources

The public sites query the Firestore `inits` collection in project `falcon-328a1`, filtered by `type == webr` and `hosts array-contains <venue host>`. The adapter makes that same anonymous query via `https://firestore.googleapis.com/v1/projects/falcon-328a1/databases/(default)/documents:runQuery`. It requires exactly one matching account, checks closed/member restrictions, and reads `daysahead` and the optional opening date. The public UI uses `daysahead || 13` and an inclusive date-picker maximum. Cached settings are evaluated against the current Helsinki date.

Court metadata comes from `https://europe-west1-falcon-328a1.cloudfunctions.net/ui-get`, POST `{ "data": { "q": "getResources", "customerid": "<account>" } }`. Only public court identifiers, names, sport, and category are used. Empty metadata is an unavailable provider, not proof of zero free courts.

The public Firestore index is `freeindex/<account>/indexes/public` under the same document API. Each `YYYYMMDD` key points to an availability JSON blob. The index alone does not establish the UI's booking horizon. Blob URLs must use the exact `falconft.s3.eu-north-1.amazonaws.com` origin, account/date path, and a JSON filename, without credentials, query, fragment, or redirects.

| Account | Venues | Tennis categories |
| --- | --- | --- |
| `tennispuisto-rTVILEOT` | Tennispuisto | `sisätennis`, `ulkotennis` |
| `rosegarden-PIYZk2Bv` | Rosegarden | `tennis` |
| `evs-4FD8m7rCa7wOuCADvzZZ` | Martinmäki / Cherry | `tennis martinmäki` / `tennis aktia` |

EVS responses are deduplicated and partitioned by category. Sport matching is case-insensitive. Non-tennis resources, equipment hire, and Tennispuisto's practice court without full markings are excluded. `tennis aktia` is the source category for Cherry Arena.

Slot `s`/`e` fields are Helsinki clocks; `ex` contains additional offered durations. Integer-cent `p` prices become EUR. Missing prices remain absent. End time `2359` follows the public UI's midnight convention and becomes `24:00`. Invalid clocks/durations, unknown courts, negative prices, and ambiguous DST wall times are rejected.

### Booking links

Tennispuisto and Rosegarden support `_rcat=<category>`. **EVS runs an older client that ignores `_rcat` and uses `_c=<category>` instead.** Fresh-browser verification checks the active category button, not merely a successful page response. EVS can retain an existing `selectedVenue` cookie over `_c`; this was also browser-tested. Its card instructions explicitly name Martinmäki or Cherry Arena so returning visitors can select the intended venue if their saved preference wins.

No full-calendar date/court/time deep link has been verified. Links are labeled “Kalenteri” with a visible reminder to select date, court, and time again. Production does not invent parameters or set provider cookies. Verification scripts can seed the public `selectedDay` cookie in an isolated anonymous browser to inspect a particular day.

## play.fi

The adapter reads `/smashcenter/booking/booking-calendar` with `BookingCalForm[p_laji]=1` for Smash Center or `=7` for Olari, `p_location=1`, `p_pvm=YYYY-MM-DD`, and `p_calmode=2` for day view.

`window.kvDatepicker_*` JSON provides Finnish `startDate`/`endDate`. It is parsed without executing provider JavaScript. The requested date must be within these limits, and returned hidden date and sport fields must match. A server may echo an out-of-range date while rendering unbookable cells; echo alone is insufficient.

Only explicit `.s-avail` cells with valid `/smashcenter/booking/create-booking` links establish availability. Link parameters supply court ID (`resid`), start (`alkuaika`), and duration (`kesto`). Ball-machine rows are excluded. `K`/`Te` are indoor courts; `UK`/`UTe` are outdoor courts. No confirmed public price is supplied. An empty success requires recognizable booked/closed cells.

Booking links retain the exact provider slot URL. Anonymous visitors redirect to `https://play.fi/site/login?login_type=1`. Authenticated return navigation and final booking were not tested; no account or reservation action is part of these scripts. Calendar fallbacks retain venue and date.

## Esport

Read `https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=<group>&cdate=DD.MM.YYYY`. Group `3` is Tennis 1–8; group `4` is Tennis 10–14. Tennis 9 is not invented.

Actual `select[name=cdate]` options define offered dates. The selected date and checked group must match. Court headers and row widths are validated. Only cells with both `state_white` and `res_success` establish availability. Group 4's half-hour-offset rows are preserved. Missing state classes and changed layouts fail validation.

Groups load independently. One failed group produces `partial`, retaining only successful-group slots. The warning remains even when that group has no matching slots. The combined window is the intersection of successfully checked group windows, not a claim that failed groups share those dates.

Public cells do not expose a confirmed price or stable slot URL. Links preserve date/group and the user selects court/time on the provider page. Link verification checks the returned selected date.

## Reliability and load

- Process-local cache: 256 entries, with concurrent callers sharing in-flight promises.
- Venue results, including explicit failures: 30 seconds. Cintoia configuration: 5 minutes; metadata: 1 hour; index and blobs: 30 seconds. No fixture or expired availability fallback is used.
- Upstream requests reject redirects, time out after 12 seconds, and cap bodies at 4 MB, including streamed responses without a declared size.
- Concurrency: Cintoia 3 operations, play.fi 2, Esport 2 group requests. Each limiter permits 16 queued operations with a 15-second queue deadline. Overload is `rate_limited`.
- Browser requests have a 60-second deadline. Visible pages refresh approximately every minute and on returning after 30 seconds. Manual refresh respects server caching. Past slots disappear and past search dates advance at Helsinki midnight.
- Provider failure codes remain distinct: `unsupported_range`, `network_error`, `unavailable`, `response_changed`, `parser_error`, `rate_limited`, `configuration_error`. Clients receive normalized data, not stack traces.
- Replicas do not share caches or limits. Deployment-level request limiting and monitoring remain necessary when scaling.

## Verification record and limits

The preserved previous session visibly verified all seven venues on 2026-09-12. Its ignored timestamped `verified-*.json` evidence and screenshots existed before checkpoint `73a4c6e`; fixtures preserve sanitized historical responses.

At approximately **19:12 UTC on 2026-09-12**, the new horizon verifier passed all seven venues for tomorrow, their final offered day, and rejection of the following day. `inspect-horizons.mjs` independently captured Cintoia's visible picker boundaries, EVS's native min/max, play.fi settings, and Esport options. Evidence: `.artifacts/verified-horizons.json` and `horizon-*`.

Subsequent visible checks confirmed tomorrow's Smash, Olari, and both Esport groups. Booking links reached play.fi login and Esport's selected date. Cintoia briefly returned HTTP 200 with empty metadata, including to its own public browser pages. It subsequently recovered, and fresh visible slot/duration/price checks passed for Tennispuisto, Rosegarden, Martinmäki, and Cherry as well. All seven venues were therefore revalidated during this session. The observed outage is reported as unavailable while other providers remain usable; historical fixtures must never conceal it.

Re-run live scripts before deployment. Slot counts are observations, not guarantees. Automated checks cover Chromium mobile/desktop layouts, narrow screens, and axe scans, not every browser, manual screen-reader behavior, uptime, or authenticated booking completion. These are undocumented third-party interfaces: investigate changed responses against the visible calendars and monitor provider status logs.
