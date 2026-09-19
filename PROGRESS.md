# Progress — hosted-staging readiness follow-up (2026-09-19)

Branch: `codex/persistent-watches`. Auto-booking remains disabled. Recurring scheduling remains absent and the database worker pause defaults to `true`.

## Preflight result and missing owner setup

Authenticated Vercel CLI access works. The local link resolves to `savonian/uusimaa-tennis` (`prj_RTK…yhWV`), which repository documentation identifies as production. Its two visible deployments are both Production and the project has zero environment variables. It was not modified. No separately identified staging Vercel project/deployment exists, so there is no staging commit or staging deployment identity to report.

No Supabase CLI/link/project reference or required Supabase credentials are configured locally. No Telegram bot identity/token and no SMTP configuration are available. The only detected local environment-file key is an existing Vercel OIDC token; its value was not read or printed.

Account-owner setup still required, once:

- Identify a distinct staging Vercel project/domain with Git auto-deploy disconnected; configure the nine variable names in [docs/WATCHES.md](docs/WATCHES.md) for that target. If protected, create staging-only **Deployment Protection → Protection Bypass for Automation** for Telegram.
- Identify a non-production Supabase project ref; provide CLI access through the local secret store, configure **Authentication → Providers → Email**, **Email Templates → Magic Link** with `{{ .Token }}`, and **SMTP Settings** (or authorize the two test addresses under built-in staging SMTP limits).
- Identify a staging Telegram bot and configure its webhook only after the staging deployment exists. Keep its complete webhook URL, bot token and webhook secret out of logs and conversation.
- Make two staging test email identities and one private staging Telegram chat available to the operator. No credentials or OTPs should be pasted into chat.

Repository work that can then be completed without further design choices: dry-run/link the exact staging Supabase ref, apply the migration, manually deploy the committed branch to the explicitly named staging target, keep the worker paused, and execute the hosted verification matrix below.

## Readiness changes completed locally

- Added a database-backed worker pause gate, default paused, plus authenticated operator status/pause endpoint. New claims stop immediately without relying on a Vercel environment edit; an already leased invocation can finish.
- Enforced a transactional seven-scope pilot limit on watch creation and resume. Direct table updates remain unavailable to authenticated users; ownership-preserving pause/resume uses a security-definer RPC.
- Persisted per-watch/per-scope attempt, success, provider-error and stale status. The UI now shows waiting for first success, each broad-watch scope's last successful check, stale/error coverage, Telegram not linked, paused and expired states, and once-per-slot-per-watch-lifetime semantics.
- Kept one venue/date scope per invocation and verified oldest-due rotation. Provider failures persist exponential backoff of 60, 120, 240 … 3,600 seconds.
- Delivery now processes at most 20 events per invocation in bounded batches of four. Its configurable evidence window defaults to 180 seconds (bounded 60–300); stale pending events are cancelled. Telegram ambiguous outcomes remain `unknown`, never blindly retried.
- Reviewed every table grant, RLS policy and function execution grant. Only `create_watch` and owner-checked `set_watch_paused` are executable by `authenticated`; all worker/link-consumption/control functions are service-role only. Direct validation bypasses, cross-owner mutations, anonymous access and privileged RPC calls are covered in embedded-Postgres tests.
- Added sanitized Telegram webhook diagnostics containing only update ID and outcome, never message text, chat ID, linking token or headers.
- Corrected Vercel documentation: environment edits affect new deployments only. Added tested database-stop behavior, pg_cron stop queries, protection-bypass handling and minimal pilot operations to [docs/WATCHES.md](docs/WATCHES.md).

## Capacity and latency evidence

Deterministic database simulations claim exactly one unique oldest-due scope per invocation for 1, 7 and 49 scopes. At an ideal one-minute external trigger, excluding provider runtime and scheduler delay:

| Scopes | Full cycle | Oldest successful observation when sweep completes |
| ---: | ---: | ---: |
| 1 | 1 minute | 0 minutes |
| 7 (enforced pilot maximum) | 7 minutes | 6 minutes |
| 49 (simulation only) | 49 minutes | 48 minutes |

The delivery model can consider a single burst of up to 80 events over four one-minute invocations before 180-second evidence ages out. A sustained backlog above 20 events per invocation can starve and expire older alerts; the pilot must monitor queue age and counts. The product does not promise one-minute per-watch checks. UI coverage is labelled stale after 15 minutes, allowing conservative headroom over the ideal seven-scope sweep.

## Verification matrix

Local results: **37/37** unit and embedded-Postgres tests passed; lint, TypeScript/type generation and the production build passed; **24/24** mobile/desktop production-build browser tests passed, including the preserved finder accessibility/search cases and unauthenticated worker/control/webhook rejection. No live provider request was used for capacity tests.

Hosted staging checks:

| Check | Result |
| --- | --- |
| Exact staging commit and sanitized deployment identity | **Not run — no staging target exists** |
| Migration against identified staging Supabase | **Not run — no staging project/credentials** |
| Email OTP and session renewal | **Not run** |
| Two-user hosted Auth/PostgREST isolation | **Not run** |
| Privileged function denial for normal users | **Not run** (passed in embedded Postgres) |
| Telegram link/expiry/replay/unlink | **Not run** (expiry/replay/ownership passed locally) |
| Protected webhook reachability/auth/sanitized diagnostics | **Not run** |
| Live read-only match and positive Telegram delivery | **Not run** |
| Repeated worker deduplication | **Not run** (passed locally) |
| Pause/delete/stale evidence | **Not run** (passed locally) |
| Overlap and lease recovery | **Not run** (passed locally) |
| Fixture disappearance/reappearance/failure/uncertain send | **Not run hosted** (deterministic local cases pass) |

No fixture result is represented as live-provider verification. No deployment, database mutation, webhook registration, scheduler activation, paid provisioning, provider login or reservation action occurred.

## Minimal pilot operator checklist

Start only after the hosted matrix passes and recurring scheduling receives separate approval:

1. Verify the exact staging project, deployment Git SHA and non-production Supabase ref; verify `WATCH_WORKER_ENABLED=true` belongs to that deployment.
2. Confirm database control is paused and no `kenttalle-watch-worker` cron job exists. Create one narrow notify-existing watch for one venue/date and link the staging bot.
3. Unpause through authenticated `/api/watches/worker/control`; execute one manual authenticated worker request. Confirm fresh scope status, one alert and no duplicate after a repeated call.
4. Only after separate approval, install one scheduler and monitor provider health, oldest due scope, pending-event age and unknown/failed delivery attempts.

Stop: set the database control to paused first, remove the scheduler job and verify it is absent, then set `WATCH_WORKER_ENABLED=false` for the next staging deployment. A currently leased invocation may finish. See exact commands and caveats in [docs/WATCHES.md](docs/WATCHES.md).

The single external blocker is the absence of explicitly identified and configured staging Vercel, Supabase, Telegram and email resources.
