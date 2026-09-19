# Cintoia booking feasibility — 2026-09-19

**Decision: suitable first investigation target; live booking blocked and disabled.** Cintoia is already the structured public adapter for four venues, with explicit court IDs, offered durations and published slot totals. That is evidence for availability reuse, not permission or technical support for booking automation. No authenticated provider session or reservation write was performed for this feature.

## Evidence and unknowns

| Area | Verified evidence | Unknown / required before implementation |
| --- | --- | --- |
| Automation permission and supported integration | Existing repo reads anonymous public configuration, metadata and availability. Cintoia has a public company/contact site. | No documented supported reservation API, integration agreement, permitted polling rate, or authorization to automate booking was found in the reviewed sources. Obtain written provider/venue permission and supported sandbox access. Public readability does not establish permission for writes. |
| Authentication/session renewal | Public adapter uses no user session. Existing verification documents anonymous category-calendar navigation. | User login mechanism for a supported integration, delegated authorization/scopes, session lifetime, renewal, revocation and required CAPTCHA/MFA are unverified. Do not collect passwords or infer session endpoints from public metadata. |
| Exact creation steps | Public UI category links are verified in the repo's 2026-09-12 evidence; full court/date/time deep links are not. | Exact authenticated sequence, payloads, required fields, final commit point and response schema are **not verified**. Do not repurpose `ui-get`, Firestore or availability blob endpoints into reservation writes. |
| Personalized price/mandatory fees | Public slot integer-cent totals are parsed, including explicit longer-duration offers; unknown prices remain absent. | Membership/personal discounts, tax/mandatory service fees, equipment selection and final payable quote must come from an authoritative authenticated source. An availability price cannot authorize spending. |
| Payment/manual approval | Cintoia's official 2026-01-14 article describes requiring payment at booking, exceptions per person, upcoming-booking limits and booking bans. | Which policies apply to the specific venue/user, payment authorization and approval redirects are unverified. Stop for user action; never bypass payment. |
| Authoritative status | None for reservations. Public freeindex only reports availability. | Supported lookup returning reservation ID, owner, court, interval, state and payment status. A missing public slot does not prove this user booked it. |
| Duplicates/ambiguous timeout | No verified reservation idempotency or reconciliation behavior. | Provider-supported idempotency key, duplicate response semantics, consistent status lookup and bounded reconciliation horizon. A timed-out submit must never be blindly repeated. |

Sources read during this audit: [Cintoia official site](https://www.cintoia.com/), [Cintoia: individual exceptions and payment requirements](https://www.cintoia.com/poikkeussaantoja-yksittaisille-henkiloille/). Repository evidence: `PROVIDERS.md`, `lib/providers/cintoia.ts`, `lib/booking.ts`, and sanitized provider fixtures. The repository's live availability verification date is **2026-09-12**; it was not re-established by this feature's mocked tests. This audit's live web research verified documentation content only, not login or booking behavior.

## Disabled adapter and future orchestration

`lib/watches/booking-adapter.ts` defines quote, reserve and reconcile boundaries. `DisabledBookingAdapter` has no transport, rejects reserve, and reports reconciliation unavailable. `authorizeDryRun` exercises policy checks against mock authoritative quotes; no mock is described as Cintoia support. No runtime flag enables real booking in this branch.

Before any future live adapter, implement the following durable state machine separately from alert delivery:

1. Record explicit owner consent for a specific watch, scope, expiry, currency, maximum **total** including mandatory fees, and at most one success. Require renewed consent after scope changes; keep credentials in a dedicated encrypted server vault using a supported provider flow.
2. In a database transaction, acquire an owner-level lock covering every watch. Reject overlap with existing confirmed or unresolved booking intents. Create an immutable intent and stable provider idempotency key; enforce a unique successful booking per watch. In-process locks and preflight UI checks are insufficient.
3. Fetch a fresh personalized all-fee quote. Reject unknown totals, expired quotes, scope mismatch and amounts above consent. Require user action for payment/manual approval. Recheck consent, user conflicts and a global `BOOKING_ENABLED=false` kill switch immediately before any write.
4. Persist a submitting state **before** the provider call. A timeout/crash enters uncertain and retains the user conflict lock. Reconcile by the provider's authoritative ID/idempotency lookup, not public availability. Repeat neither reservation nor payment until the provider proves no booking exists and its contract permits retry.
5. Mark successful only after provider confirmation identifies the owner, court, exact time, final total and final reservation/payment status. Store confirmation evidence without credentials. One success permanently consumes this watch's booking authorization.
6. Kill switch blocks new writes but permits read-only reconciliation of in-flight uncertain intents. If status cannot be resolved, keep the watch/user scope blocked and request manual provider review. Cancellation is a separately authorized workflow, not an automatic rollback.

Next step is provider-supported integration access and a non-production test account/environment. No endpoints should be invented to fill these gaps.
