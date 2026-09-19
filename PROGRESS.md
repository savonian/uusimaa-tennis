# Progress — hosted staging pilot (2026-09-19)

Branch: `codex/persistent-watches`. Auto-booking is disabled. No provider login, reservation write, payment action, production deployment or production database change was made.

## Hosted staging identity

- Application source commit: `f923b40d46e7023287169c246e39239985adb6c2`.
- Vercel project: `savonian/kenttalle-alerts-staging` (`prj_xNZhUgpzwKBs4bvLGnneb89N9HsG`), Hobby plan, Git integration disconnected.
- Deployment: `dpl_5fcHhmRF4thbyHCeV7r5PSuDtcL7`, immutable URL `https://kenttalle-alerts-staging-fnvds7sbh-savonian.vercel.app`, stable test URL `https://kenttalle-alerts-staging.vercel.app`.
- Supabase project: `kenttalle-alerts-staging`, ref `kitqbhgsidphcuyxwmho`, Free plan, West EU. The watch migration is applied only there.
- Telegram bot: `@KenttalleAlertsStagingBot`; its webhook targets only the staging deployment.
- The existing `savonian/uusimaa-tennis` Vercel project was identified as production and was not modified.

The staging project uses manually managed Vercel deployments. Environment changes were followed by an explicit redeploy; they were not treated as changing an existing deployment. Server keys, bot credentials, webhook secrets, worker credentials, sessions and one-time link values remain outside Git and this document.

## Pilot state

The private pilot is **active**. Supabase Cron job `kenttalle-watch-worker` is active on `* * * * *`; pg_net calls the authenticated staging worker. The worker processes one venue/date scope per invocation. The database control reports `paused: false` and enforces a maximum of seven distinct active scopes. This does not promise one-minute checks per watch: seven active scopes have an ideal full sweep of seven minutes before provider runtime, backoff and scheduler delay.

The owner account currently has one watch: Tapiolan Tennispuisto, 2026-09-20, 08:30–09:30 Europe/Helsinki, 60 continuous minutes, maximum €40 total, notify-existing enabled. The real provider observation produced three distinct court alerts. The site truthfully states that courts are not reserved.

## Verification evidence

Local checks completed before deployment: **37/37** unit and embedded-Postgres tests, lint, TypeScript/type generation, production build, and **24/24** production-build browser tests. Deterministic capacity simulations used 1, 7 and 49 distinct scopes and did not load-test providers.

| Hosted check | Result and evidence |
| --- | --- |
| Real email sign-in | **Passed.** The owner used Supabase's delivered one-time magic link. The UI also accepts a code when a configured template supplies one. |
| Session renewal | **Passed with hosted disposable-user fixture.** Access and refresh tokens were issued and refreshed against staging Auth. |
| Two-user ownership isolation | **Passed with hosted fixture.** The second user could not read or pause the first user's watch; direct owner-ID insertion was rejected. Fixtures were deleted. |
| Privileged worker functions | **Passed.** A normal authenticated user could not call `claim_watch_work`; exposed table grants, RLS and function execution grants were checked. |
| Telegram linking | **Passed live** for the owner. **Hosted fixtures passed** single use, expiry rejection, replay rejection and unlinking. Tokens were not logged. |
| Webhook | **Passed.** Public staging access works; missing and wrong Telegram secrets returned 401, the configured secret returned 200, and diagnostics contain only update ID/outcome. |
| Live read-only availability and delivery | **Passed.** Cintoia returned a fresh Tennispuisto match. The manual hosted worker completed in about 2.5 seconds and sent three distinct court alerts with venue, court, local date/time, duration, observed total price, check time, provider link and not-reserved notice. |
| Notification deduplication | **Passed.** A forced second live-provider cycle sent 0 messages. The first two unpaused Cron calls also returned HTTP 200, `checked`, `sent: 0`. |
| Freshness UI | **Passed.** The watch moved from waiting/0-of-1 coverage to current/1-of-1 and displayed the per-scope successful check at 19:07:01 Europe/Helsinki. Telegram-unlinked, paused, expired, stale and provider-error states are covered by deterministic UI/model tests. |
| Pause/delete | **Passed with hosted owner fixture.** Cross-owner pause failed; owner pause and delete succeeded. The database pause returned `paused` to a manual worker request. |
| Overlap and recovery | **Passed with hosted database fixture.** Two simultaneous claims produced one claim and one busy result; an expired lease was reclaimed; release allowed the next claim. |
| Failure/disappearance/reappearance/uncertain send | **Passed in deterministic local fixtures only.** These were not manufactured against the live provider and are not claimed as live verification. |
| Scheduler without operator PC | **Passed.** Cron recorded successful runs at 16:07 and 16:08 UTC; pg_net recorded HTTP 200 without timeout/error, and the database recorded a fresh successful observation about one second after the 16:07 minute boundary. |

No fixture result is represented as live-provider verification. The only live provider activity was bounded read-only availability retrieval; no booking endpoint was called.

## Capacity and delivery limits

| Distinct scopes | Ideal full sweep | Oldest observation when sweep completes |
| ---: | ---: | ---: |
| 1 | 1 minute | 0 minutes |
| 7 (enforced pilot maximum) | 7 minutes | 6 minutes |
| 49 (simulation only) | 49 minutes | 48 minutes |

Provider runtime and backoff add to these figures. The UI marks coverage stale after 15 minutes. Delivery considers at most 20 events per invocation in batches of four. With the 180-second evidence window, one isolated burst of up to 80 events can be considered over four minute triggers; a sustained larger backlog can starve and expire older pending alerts. Ambiguous Telegram outcomes become `unknown` and are not automatically resent.

Each exact provider/venue/court/start/end slot is notified at most once for the entire lifetime of one watch, even if it disappears and later reappears. Different courts at the same time are distinct alerts.

## Minimal operator checklist

Start or resume:

1. Confirm the deployment above is Ready, `WATCH_WORKER_ENABLED=true`, the Cron job is active once, and the active-scope total is at most seven.
2. Confirm the Telegram webhook identity and the database control state.
3. POST `{ "paused": false }` to the authenticated `/api/watches/worker/control` endpoint. Watch pg_net HTTP results, provider health, oldest scope success and pending/unknown/failed delivery counts.

Stop:

1. POST `{ "paused": true }` to `/api/watches/worker/control`. This blocks the next database claim immediately; a worker that already owns the lease may finish its current provider request and claimed deliveries.
2. Inspect and remove the exact staging job: `select jobid, jobname, schedule, active from cron.job where jobname='kenttalle-watch-worker';` then `select cron.unschedule(jobid) from cron.job where jobname='kenttalle-watch-worker';` and verify it is absent.
3. Set `WATCH_WORKER_ENABLED=false` in the staging Vercel project and redeploy. This is a defense for subsequent deployments, not the immediate stop control.

## Remaining limits

- Supabase's default SMTP is being used for this private staging test and only supports authorized organization addresses. Public pilot enrollment needs an owner-approved custom SMTP provider; none was provisioned or paid for.
- Live provider failure and Telegram uncertain-send conditions remain fixture-tested rather than deliberately induced in external systems.
- Auto-booking remains dry-run/interface work only and globally disabled. No provider authentication or reservation creation was attempted.
