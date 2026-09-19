# Persistent availability watches (local implementation)

Existing search remains anonymous and needs no keys. Watches require Supabase Auth/Postgres and Telegram. Nothing in this branch provisions infrastructure, enables schedules, deploys, or reserves a court.

## Setup in a development/staging environment

1. Use Node 24 and `npm ci`. Apply `supabase/migrations/202609190001_watches.sql` to your chosen Supabase development database with the SQL editor or Supabase CLI migrations. Do not point a test command at production.
2. Configure Supabase email Auth. `signInWithOtp` sends a magic link with the default template; the watch page also accepts an email code when a custom template supplies `{{ .Token }}`. New free projects using Supabase's default SMTP cannot customize the template and can send only to authorized organization addresses, which is suitable for the private pilot. Configure custom SMTP, Auth abuse/rate limits and, if needed, CAPTCHA before public enrollment. Do not enable anonymous Auth for watches.
3. Set these environment variables in the server's secret store (or ignored `.env.local` for development):

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL; public, baked into client build |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public publishable or legacy anon API key; RLS enforces access |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only; never use a NEXT_PUBLIC prefix |
| `TELEGRAM_BOT_TOKEN` | Server only, BotFather token |
| `TELEGRAM_BOT_USERNAME` | Bot username without `@` |
| `TELEGRAM_WEBHOOK_SECRET` | Random secret, at least 32 characters |
| `WATCH_WORKER_SECRET` | Different random secret, at least 32 characters |
| `WATCH_WORKER_ENABLED` | Defaults disabled; explicit `true` enables authenticated worker requests |
| `WATCH_DELIVERY_FRESHNESS_SECONDS` | Server-only, optional; 60–300 seconds, defaults to 180 |

Vercel environment-variable edits apply to **new deployments only**. Editing a variable does not alter an already-running deployment. Redeploy the intended staging commit after changing variables, and verify that deployment identity before testing. `WATCH_WORKER_ENABLED=false` is therefore a deployment guard, not the immediate operational stop control.

## Hosted staging preflight checklist

This checklist deliberately separates repository work from account-owner setup. Never reuse the documented production project or database merely because it is already linked.

Account owner actions:

- Vercel: create or identify a distinct staging project under **Project Settings → General**, and provide its project name/ID and staging domain. Keep **Project Settings → Git → Connected Git Repository** disconnected (or automatic deployments disabled). Under **Project Settings → Environment Variables**, add the nine names above for Preview/Development or the explicitly chosen staging environment; do not expose server-only values to the client.
- Vercel: under **Project Settings → Deployment Protection → Protection Bypass for Automation**, create a staging-only bypass secret if the staging deployment is protected. Telegram cannot add Vercel's bypass header, so its webhook URL must use Vercel's `x-vercel-protection-bypass` query parameter. Treat that complete webhook URL as a secret and never print or log it. Do not change protection on the production project.
- Supabase: identify a non-production project reference. In **Project Settings → API**, obtain the project URL, publishable/anon key and service-role key for the staging project. In **Authentication → Providers → Email**, enable email OTP. In **Authentication → Email Templates → Magic Link**, include `{{ .Token }}`. In **Authentication → SMTP Settings**, either configure Host, Port, Username, Password, Sender email and Sender name, or restrict staging OTP tests to organization-team addresses under Supabase's built-in SMTP limits.
- Telegram: identify a staging bot username/token created in BotFather. After staging deployment, register its webhook with `allowed_updates=["message"]`, the staging endpoint (and protection bypass query only if required), and `secret_token` matching `TELEGRAM_WEBHOOK_SECRET`.
- Local secret store: make `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` available only if the operator will use the Supabase CLI. Do not commit `.env*`, CLI linkage, tokens, OTPs or webhook URLs.

Repository/operator actions once those identities exist:

- Confirm every target identity is explicitly marked staging, run `supabase projects list`, link with the stated staging project ref, and use `supabase db push --dry-run` before `supabase db push`.
- Manually deploy the exact feature commit to the stated staging Vercel target without `--prod`; verify the returned project/deployment identity and Git SHA. No Git integration is enabled.
- Keep the database worker pause set to `true` and recurring scheduling absent while hosted Auth, RLS, webhook, linking and manual-worker tests run.

4. Register a Telegram webhook to your **staging** HTTPS `/api/telegram/webhook`, passing `secret_token` equal to `TELEGRAM_WEBHOOK_SECRET`, and `allowed_updates: ["message"]` to Telegram's `setWebhook` method. Perform this separately with a secrets-aware operator tool; never paste the bot-token URL into shell history, logs or screenshots. This repository does not register a webhook automatically.
5. Sign in at `/watches`, create a Telegram linking URL, open it in your private Telegram chat and press Start. Return and refresh. Only a SHA-256 digest of the 256-bit linking token is stored; it expires after ten minutes and is consumed transactionally. Generating another link invalidates the old one. Unlinking removes both pending links and the account mapping.
6. Create a short test watch. With the worker explicitly enabled in staging, POST `/api/watches/worker` using `Authorization: Bearer <WATCH_WORKER_SECRET>`. Inspect `watch_health`, `notification_events` and `delivery_attempts`. No secrets belong in these records. A public calendar match is not a reservation or guaranteed final price.

## External scheduling, opt-in only

Vercel Hobby built-in cron is not used. The worker runs in the Node runtime with a 60-second route limit. Supabase Cron plus pg_net can invoke it externally. **The template below is intentionally separate from migrations; run only after staging verification and explicit scheduling approval.** Enable Cron/pg_net through the Supabase dashboard and put `watch_worker_url` and `watch_worker_secret` in Supabase Vault using the dashboard, without recording secret values in SQL history. The URL must be your intended environment's HTTPS worker endpoint.

```sql
-- Manual opt-in template. Not run by migrations or builds.
select cron.schedule('kenttalle-watch-worker', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='watch_worker_url'),
    headers := jsonb_build_object('Content-Type','application/json','Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='watch_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  );
$job$);
-- Stop: select cron.unschedule('kenttalle-watch-worker');
```

An external scheduler can instead send that authenticated POST once per minute. Do not configure both. A one-minute scheduler interval means **one scope per minute**, not one check per watch per minute. Scheduler response records can contain request headers: restrict access and retention to trusted operators. Monitor failures, capacity, oldest due scope and event queue age.

### Starting and stopping a pilot

The migration starts with the database worker pause set to `true`. After a staging deployment has `WATCH_WORKER_ENABLED=true`, install and verify at most one approved scheduler while the database remains paused. Set a failsafe deadline with an authenticated POST such as `{ "stopAt": "2026-09-21T06:00:00Z" }`, then POST `{ "paused": false }`. Confirm the authenticated GET reports `paused: false`, the intended `stop_at`, and a `pilot_scope_limit` of seven. The deadline must be in the next seven days. Once reached, the database pauses itself before issuing another claim; a claim already in flight can finish.

Stop in this order:

1. POST `{ "paused": true }` to `/api/watches/worker/control` using the worker secret. This database-backed control takes effect for the next claim without a redeploy. A worker that already owns a lease may complete its current provider request and claimed deliveries.
2. Remove the external trigger. For Supabase Cron, inspect the exact job first and then stop it by ID:

```sql
select jobid, jobname, schedule, active from cron.job where jobname='kenttalle-watch-worker';
select cron.unschedule(jobid) from cron.job where jobname='kenttalle-watch-worker';
select jobid, jobname, active from cron.job where jobname='kenttalle-watch-worker';
```

3. For the next staging deployment, set `WATCH_WORKER_ENABLED=false` and redeploy. This defense does not alter an existing deployment. Rotate the worker secret if it may have been exposed.

To resume later, POST a new future `stopAt` before setting `paused` to `false`. Passing `{ "stopAt": null }` removes the deadline and should be limited to attended maintenance, not an unattended pilot.

The database pause/claim behavior and lease recovery are executed in embedded Postgres tests. `cron.unschedule` cannot be executed locally because pg_cron is not installed; verify it against the explicitly named staging project. Scheduling remains absent from migrations and builds. Current hosted-pilot state and evidence belong in [PROGRESS.md](../PROGRESS.md).

## Bounds and semantics

- Ten stored watches per user, 200 globally, up to seven dates and seven venues per watch, at most +30 days, and seven distinct active venue/date scopes across the pilot. Creation and resume enforce the scope cap transactionally. Delete expired watches to reclaim capacity. Specs are immutable; pause/resume or delete and recreate. These limits are enforced at the DB boundary.
- Public availability requests also have a best-effort, process-local budget of 42 provider scopes per client per minute. This complements the bounded provider cache, in-flight reuse and concurrency queue; it is not a distributed firewall. The seven-scope watch-pilot cap and database lease are the hard worker bounds.
- One globally leased invocation, one full venue/date scope per run, at most 200 matching watches in one transaction and 20 delivery candidates. Scopes rotate oldest-due first. The scope includes the complete day and all provider court groups, so court/time/duration filters share a snapshot. Provider identity follows the fixed venue registry. Shared Cintoia account fetches still reuse adapter cache keys.
- The global lease lasts 180 seconds, longer than the 60-second hosting execution limit. RPCs fence writes by token; duplicate invocations return busy. After a crashed invocation, the next claimant marks interrupted sends unknown. Self-hosted deployments must enforce a 60-second hard job deadline as well, not just an HTTP proxy timeout.
- Existing 30-second availability cache, metadata/config TTLs, request body bounds, queue limits, 12-second upstream timeouts and provider concurrency remain unchanged. One persistent provider-health row backs off failures exponentially from one minute to one hour. The latest scope snapshot is persisted for diagnosis; only a complete fresh result establishes observations. Process-local search caches/limits are still not globally shared with independent search replicas. Rate-limit public search at ingress; obtain provider limits before scaling.
- A baseline is established separately for each watch/venue/date at its first successful observation, **not** at creation. Unknown/partial/stale snapshots do not establish a baseline. New-only watches suppress baseline matches; notify-existing watches enqueue them. Each exact provider/venue/court/start/end tuple is notified at most once per watch lifetime, including if it disappears and returns. Price-only changes do not create another event.
- Duration must be explicitly offered as a single contiguous same-court provider slot. Adjacent separate offers are not combined: that would imply an unverified combined booking and total price. Watches use exact required duration. Missing public price matches only when no price cap is set. Public observed totals exclude any unverified personalized fees; notifications instruct users to confirm final price.
- DST wall-clock ambiguity/nonexistence is rejected by application validation; matching also fails closed. Start/end boundaries are converted to actual Helsinki instants. Windows do not cross midnight except an end of 24:00; select multiple dates for separate daily windows.
- Outbox creation and observation dedup are atomic. Delivery is claimed transactionally and rechecks owner watch state, expiry, slot time, Telegram mapping and freshness. Pending evidence is refreshed only when it still matches. The worker considers at most 20 pending deliveries per invocation in batches of four, with an evidence window of 180 seconds by default. At a one-minute trigger interval, one isolated burst of up to 80 events can be considered before that evidence expires; sustained input above 20 events per invocation can still starve and expire older alerts. Explicit Telegram throttling retries with backoff (maximum five attempts); 4xx rejection fails; timeouts, malformed or ambiguous replies become unknown and are not automatically resent. Exactly-once delivery across Telegram and Postgres is impossible without provider idempotency. A crash after Telegram accepted a message can leave an unknown event. Reconcile manually; do not reset unknown events automatically.
- A pause/delete prevents future claims. A message whose claim already committed may still arrive. Missing Telegram linking leaves events pending until matching evidence is refreshed after linking. Expired/stale pending records are not sent. Owner event history shows delivery state.

## Capacity evidence

Deterministic tests execute the real database claim function and observe exactly one distinct scope per invocation with fair oldest-due rotation for 1, 7 and 49 scopes. With an ideal one-minute external trigger and ignoring provider duration, the measured model is:

| Distinct scopes | Full cycle between checks | Oldest successful observation when the last scope completes |
| ---: | ---: | ---: |
| 1 | 1 minute | 0 minutes |
| 7 (pilot maximum) | 7 minutes | 6 minutes |
| 49 (simulation only; rejected by pilot cap) | 49 minutes | 48 minutes |

Provider runtime, backoff and scheduler delay add to these figures. A provider failure remains explicit unknown/error coverage; it is never treated as a successful empty observation. Successful lease release permits the next invocation immediately. A crash holds the lease for up to 180 seconds, after which a new claimant recovers; any interrupted send becomes `unknown`. UI coverage becomes stale after 15 minutes, which is deliberately longer than the ideal seven-scope pilot sweep. This is a freshness statement, not a scheduling guarantee.

## Verification and operations

`npm test` includes embedded Postgres (PGlite) executing the actual migration, RLS under separate roles, claim fencing, single-use linking, deduplication and crash recovery. Auth helper functions/users are test stand-ins; this does not test hosted Supabase Auth, PostgREST or pg_net. Matching/delivery/dry-run tests use deterministic data. Existing provider fixtures remain read-only historical inputs.

Run `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e`. Browser tests use the production build and include mobile navigation and unauthorized endpoint checks. Before external activation, verify with two **staging** Auth identities, a staging bot/webhook, hosted RLS/PostgREST RPCs, manual worker calls, kill/restart recovery and the external scheduler. This operations guide is environment-neutral; [PROGRESS.md](../PROGRESS.md) records the dated hosted evidence for the dedicated staging pilot.

Retention: delete obsolete watches through the owner UI to cascade observations/events/attempts. Operators should periodically remove expired link rows and scopes without remaining watch interest (snapshots/baselines cascade). No automatic cleanup schedule is installed. Set a retention policy before rollout. Keep request bodies, Authorization headers, Telegram token URLs, link tokens and Supabase sessions out of logs and monitoring captures.

References: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart), [Telegram Bot API](https://core.telegram.org/bots/api).
