# Public provider fixtures

Captured by an anonymous Chromium visitor on 12 September 2026, Europe/Helsinki.
These are historical test inputs, never an availability fallback.

- Cintoia: public `ui-get` / `getResources` and the JSON blobs loaded by Tennispuisto, Rosegarden, and EVS on 2026-09-12.
- playfi.html: Smash Center public tennis table for 2026-09-12; olari.html: Olari tennis table for the same date.
- esport.html: public Tennis 1–8 calendar for 2026-09-13 (tomorrow during capture).
- esport4.html: public Tennis 10–14 calendar for 2026-09-12.
- `*-config.json`: sanitized same-day Cintoia public account/horizon settings; only account, horizon, opening/closed/member restrictions are retained.
- HTML fixtures also retain play.fi date-picker limits and Esport date options, restored from the original same-day captures for boundary tests. Availability cells were not refreshed.

`scripts/create-fixtures.mjs` extracts only calendar markup, date/category fields, and court metadata from ignored `.artifacts` captures. Navigation, login forms, session fields, notices and unrelated personal data are not retained.
Do not regenerate these just to make tests pass after a provider change; investigate and update expectations against the visible website first.
