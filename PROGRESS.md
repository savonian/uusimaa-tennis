# Hosted court-alert progress

Updated 2026-09-21 (Europe/Helsinki).

## Deployed identity

- Source branch: `main`
- Deployed source commit: `46b5c7a` (`Explain Telegram approval delivery`)
- Vercel project: `savonian/uusimaa-tennis`
- Production deployment: `dpl_JCRRgzCbABswwHmSFAphQuinCo7E`
- Public test URL: `https://uusimaa-tennis.vercel.app`
- Supabase project: dedicated `kenttalle-alerts-staging` project (`kitq…wmho`, Free plan)
- Telegram bot: `@KenttalleAlertsStagingBot`
- The obsolete `kenttalle-alerts-staging.vercel.app` alias was removed and returns 404. Immutable Vercel deployment URLs may still exist in Vercel history.
- Vercel Git integration remains disabled. Deployment was manual; environment edits affected only the subsequent deployment.

## Current operational state

- The Telegram webhook is registered at the single public domain, reports zero pending updates, and reports no last delivery error.
- Supabase Cron job `kenttalle-watch-worker` exists at one invocation per minute and its Vault URL points to the single public domain.
- The database worker control is **paused**. Its previous deadline has expired. An authenticated manual worker call returned `paused`.
- The hard pilot cap is seven distinct venue/date scopes. One invocation processes one scope; an ideal full sweep is seven minutes and the oldest observation is six minutes when the final scope completes, plus provider runtime/backoff.
- Recurring claims were not resumed during this cutover. Enabling them requires a fresh deadline and `paused=false`. A claim already in flight can finish after a stop, although none was in flight during the verified pause.

## Verification matrix

| Check | Result |
| --- | --- |
| Local unit/database suite | **Passed:** 42/42, including matching, duration, price, DST, expiry, RLS, claims, deduplication, stale data, provider failures, Telegram signature age/tampering, and deterministic 1/7/49-scope simulations. |
| Lint / typecheck / production build | **Passed.** Next.js 16.3.5 production build includes `/api/auth/telegram`, watch, webhook and worker routes. |
| Main search and watch pages | **Passed hosted:** both return 200. Search remains anonymous. |
| Telegram-only login surface | **Passed hosted surface:** official Telegram widget loads for the configured bot on the correct origin, the page requests no email/password, the required popup header is present, and the browser console was clean. Firefox opens Telegram's approval popup, but the product owner did not receive Telegram's account-confirmation message; no application callback was observed. The page now directs users to the verified Telegram service chat, archived chats and account-number check. **End-to-end owner authorization on the current domain is not yet live-verified.** |
| Telegram login security | **Passed locally / applied hosted:** HMAC signature, five-minute age, numeric ID, and persistent single-use replay table. A new hosted session through that endpoint has not been fixture-created after production cutover. |
| Webhook | **Passed hosted:** correct public endpoint, authenticated by Telegram secret, zero backlog, no current Telegram error. Missing secret returns 401. |
| Worker and stop control | **Passed hosted:** unauthenticated calls return 401; authenticated control returns the database state; paused invocation does not claim work. |
| Ownership / privileged functions | **Passed previously on the same Supabase project:** two-user Auth/PostgREST isolation, cross-owner mutation rejection and privileged function grant checks. Not rerun after the alias cutover because that would recreate hosted Auth/database fixtures. |
| Overlap and lease recovery | **Passed previously on the same Supabase project and in current local database tests.** Not destructively re-fixtured after production cutover. |
| Real provider alert and dedup | **Passed previously on the same Supabase project and bot:** a read-only Tennispuisto match produced one Telegram alert and a repeated worker run produced no duplicate. The alert stated that no court was reserved. The new-domain Telegram login path still needs the product owner's phone sign-in before a fresh real alert can be attributed to this deployment. |
| Auto-booking | **Disabled.** No provider login, reservation or payment write was performed. |

Notification semantics remain once per exact provider/venue/court/start/end tuple for the lifetime of one watch. Disappearance and reappearance do not generate a second notification. Unknown or partial provider responses never become empty availability. Ambiguous Telegram sends become `unknown` and are not automatically resent.

## Operator start/stop

Start the bounded pilot only after the owner signs in on the public URL and creates a narrow watch:

1. Set `stopAt` through authenticated `/api/watches/worker/control` to a deadline within seven days.
2. Set `paused=false` through the same endpoint.
3. Confirm the next cron run updates the expected scope and Telegram receives one alert. Do not advertise one-minute per-watch checks.

Stop immediately by setting `paused=true` through `/api/watches/worker/control`. This blocks the next database claim without a redeploy; an already claimed provider request or delivery may finish. Then disable or unschedule `kenttalle-watch-worker`. Set `WATCH_WORKER_ENABLED=false` and redeploy for an additional deployment-level guard.

## Remaining blocker

The production alias is live. Telegram currently accepts the phone-number submission but has not delivered its account-confirmation message to the product owner's verified Telegram service chat; this occurs before any application callback. Automatic recurring claims remain paused pending explicit authorization to resume scheduling on the production Vercel deployment. After Telegram approval succeeds, set a fresh 48-hour database deadline, unpause, observe one cron callback, and leave the verified stop procedure recorded above.
