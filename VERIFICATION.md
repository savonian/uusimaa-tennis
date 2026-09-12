# Continuation audit and verification — 2026-09-12

## Recovered state

The repository initially had only scaffold commit `ff4133f`. The previous session's application, three adapters, seven venues, API, fixtures, and verification scripts were uncommitted. README was still the scaffold text and PROVIDERS.md did not exist. The existing implementation was preserved in checkpoint **`73a4c6e`** before implementation changes.

Baseline: 18 deterministic tests, TypeScript, lint, and production build passed. All 10 original mobile/desktop browser assertions passed; the sandboxed development-server test process needed interruption during teardown. The final browser suite uses its own production server and exits cleanly.

## Completed verification

| Check | Result |
| --- | --- |
| `npm test` | 26 deterministic tests passed |
| `npm run typecheck` | Passed, including generated route types |
| `npm run lint` | Passed |
| `npm run build` | Passed, Node API routes and static UI/icon |
| `npm run test:e2e` | 20 production browser tests passed, mobile and desktop |
| axe WCAG 2/2.1 A/AA scans | No violations in tested result/failure states |
| `npm audit --omit=dev` | No reported production vulnerabilities |
| Live provider horizons | All seven passed tomorrow, inclusive final day, and next-day rejection |
| Visible public calendars | Fresh court/time/duration checks for all seven; Cintoia prices also matched |
| Final production live check | All seven provider statuses `ok`, approximately 19:46 UTC |
| Public booking destinations | All seven opened; active Cintoia category asserted in fresh browsers |
| Live layouts | 1440, 768, 390, and 320 px; no horizontal overflow or page errors |

## Concrete fixes

- Provider-driven booking windows instead of treating indexed/echoed dates as bookable. Search ceiling extended from 28 to 30 days for Tennispuisto.
- Distinct unsupported-window, missing-feed, partial-group, and genuine empty states, with a supported-date shortcut.
- EVS category links use its verified legacy `_c` parameter; the other Cintoia sites use `_rcat`. EVS's retained-category cookie behavior is documented and reflected in handoff text.
- Refreshes preserve visible results and expansion while checking. Failed refreshes remove unconfirmed slots. Date changes cannot show the previous date's result set.
- Helsinki-midnight cache invalidation, search rollover, and the 21:31–21:59 default-time edge case.
- Bounded provider queues/deadlines, explicit overload failures, response-body cancellation for oversized responses, generic unexpected API errors, and basic browser security headers.
- Native sharing/fallback feedback, keyboard result targeting, larger touch controls, corrected price-label contrast, and a court-mark SVG browser icon.
- Operational README, provider behavior documentation, sanitized horizon fixtures, and reproducible live verification scripts.

## Evidence and remaining external limits

Ignored `.artifacts/verified-horizons.json`, `verified-product.json`, and per-venue `verified-*.json` contain timestamped public observations. `product-live-*-viewport.png` and full-page captures record final responsive layouts. Public debug captures remain uncommitted; sanitized deterministic fixtures are tracked.

Cintoia briefly returned empty court metadata to both this application and its own public pages, then recovered. Explicit provider failures preserve other venues' results; fixtures are never used as a live fallback. Authenticated booking/payment completion was not performed. play.fi requires login; Cintoia and Esport require final calendar selection. EVS can preserve a returning visitor's saved category. See [PROVIDERS.md](PROVIDERS.md) for exact behavior and deployment limits.
