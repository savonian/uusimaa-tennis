# Hosted court-alert progress

Updated 2026-09-21 (Europe/Helsinki).

## Deployed identity

- Source branch: `main`
- Deployed source commit: `099e60f` (`Reuse existing Telegram watch owner`)
- Vercel project: `savonian/uusimaa-tennis`
- Production deployment: `dpl_61T6xkL8h7UCceVBj4TgDCV3uLpU`
- Public test URL: `https://uusimaa-tennis.vercel.app`
- Supabase project: dedicated `kenttalle-alerts-staging` project (`kitq…wmho`, Free plan)
- Telegram bot: `@KenttalleAlertsStagingBot`
- The obsolete `kenttalle-alerts-staging.vercel.app` alias was removed and returns 404. Immutable Vercel deployment URLs may still exist in Vercel history.
- Vercel Git integration remains disabled. Deployment was manual; environment edits affected only the subsequent deployment.

## Current operational state

- The Telegram webhook is registered at the single public domain, reports zero pending updates, and reports no last delivery error.
- Supabase Cron job `kenttalle-watch-worker` exists at one invocation per minute and its Vault URL points to the single public domain.
- The database worker control is **paused**. Its previous deadline has expired. An authenticated manual worker call returned `paused`.
- A bounded live smoke test temporarily enabled claims, matched one real Tennispuisto/Cintoia slot, recorded one `sent` event and one `sent` delivery attempt, forced the same scope through a second successful check, and retained exactly one event/attempt. The worker was then paused again and the isolated test watch was deleted (`test_watches=0`). No reservation was made.
- The hard pilot cap is seven distinct venue/date scopes. One invocation processes one scope; an ideal full sweep is seven minutes and the oldest observation is six minutes when the final scope completes, plus provider runtime/backoff.
- Recurring claims were not resumed during this cutover. Enabling them requires a fresh deadline and `paused=false`. A claim already in flight can finish after a stop, although none was in flight during the verified pause.

## Verification matrix

| Check | Result |
| --- | --- |
| Local unit/database suite | **Passed:** 42/42, including matching, duration, price, DST, expiry, RLS, claims, deduplication, stale data, provider failures, Telegram signature age/tampering, and deterministic 1/7/49-scope simulations. |
| Lint / typecheck / production build | **Passed.** Next.js 16.3.5 production build includes `/api/auth/telegram`, watch, webhook and worker routes. |
| Main search and watch pages | **Passed hosted:** both return 200. Search remains anonymous. |
| Telegram-only login surface | **Passed hosted through webhook:** the failed phone-confirmation widget was replaced by a private bot deep link. Hosted link creation returns a correctly shaped ten-minute token and `t.me` destination; polling before Start returns `202 pending`. The product owner's Start reached the authenticated webhook twice. The first session exchange exposed a pre-existing Telegram-to-owner mapping conflict; deployment `dpl_61T6xkL8h7UCceVBj4TgDCV3uLpU` now reuses that owner and safely handles empty/error responses. **The corrected final session exchange awaits one owner retry.** |
| Telegram login security | **Passed locally / applied and inspected hosted:** only a SHA-256 token digest is stored; tokens expire in ten minutes and are consumed once. The completion function accepts only a private numeric chat delivered through the secret-authenticated webhook. Hosted RLS is enabled; `anon` and `authenticated` have neither table access nor function execution, while only `service_role` can complete a login. |
| Webhook | **Passed hosted:** correct public endpoint, authenticated by Telegram secret, zero backlog, no current Telegram error. Missing secret returns 401. |
| Worker and stop control | **Passed hosted:** unauthenticated calls return 401; authenticated control returns the database state; paused invocation does not claim work. |
| Ownership / privileged functions | **Passed previously on the same Supabase project:** two-user Auth/PostgREST isolation, cross-owner mutation rejection and privileged function grant checks. Not rerun after the alias cutover because that would recreate hosted Auth/database fixtures. |
| Overlap and lease recovery | **Passed previously on the same Supabase project and in current local database tests.** Not destructively re-fixtured after production cutover. |
| Real provider alert and dedup | **Passed live on the current deployment:** a read-only Tennispuisto/Cintoia match for one selected court produced one Telegram alert (`event=sent`, one delivery attempt). A second forced check of the same live scope kept the event and attempt counts at one. The test watch was deleted and worker control was verified paused afterward. The alert stated that no court was reserved. |
| Auto-booking | **Disabled.** No provider login, reservation or payment write was performed. |

Notification semantics remain once per exact provider/venue/court/start/end tuple for the lifetime of one watch. Disappearance and reappearance do not generate a second notification. Unknown or partial provider responses never become empty availability. Ambiguous Telegram sends become `unknown` and are not automatically resent.

## Operator start/stop

Start the bounded pilot only after the owner signs in on the public URL and creates a narrow watch:

1. Set `stopAt` through authenticated `/api/watches/worker/control` to a deadline within seven days.
2. Set `paused=false` through the same endpoint.
3. Confirm the next cron run updates the expected scope and Telegram receives one alert. Do not advertise one-minute per-watch checks.

Stop immediately by setting `paused=true` through `/api/watches/worker/control`. This blocks the next database claim without a redeploy; an already claimed provider request or delivery may finish. Then disable or unschedule `kenttalle-watch-worker`. Set `WATCH_WORKER_ENABLED=false` and redeploy for an additional deployment-level guard.

## Remaining blocker

The production alias is live with bot-based sign-in, removing Telegram's failed phone-confirmation step. The product owner must press Start once in the bot and return to the browser to live-verify the final session exchange. Automatic recurring claims remain paused pending explicit authorization to resume scheduling on the production Vercel deployment. After a watch is saved, set a fresh 48-hour database deadline, unpause, observe one cron callback, and leave the verified stop procedure recorded above.
