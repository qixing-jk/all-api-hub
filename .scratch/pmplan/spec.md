# PM-Plan account integration

PM-Plan is an account-only integration for the hosted console and independently hosted installations. This is its first, unreleased adaptation; intermediate development formats do not require production migrations. Preserve existing shared storage contracts.

The maintained acceptance report (local artifact `artifacts/review-20261127/acceptance.md`) records final behavior, retained visual evidence and verification limits. Local execution history, earlier proposals, logs, screenshots and raw captures remain under ignored `artifacts/` and `evidence/`; they are not delivery assets.

The redemption ownership Scout report (local artifact `artifacts/scout-redemption-20261128/acceptance.md`) retains the complete branch inventory, preserved background-selection/content-presentation boundary, baseline test repairs and validation. The approved error-normalization follow-up now uses the existing shared error formatter, with regression evidence (local artifact `artifacts/redemption-error-normalization-20261128/acceptance.md`) for non-string and blank messages and preserved uncertain-outcome retry restrictions.

## Evidence and integration boundary

The authoritative upstream is [gh7mk2l2/pm-plan](https://github.com/gh7mk2l2/pm-plan), investigated on 2026-11-27 at `1217291345fb154c6424d9338434c256a03f6292`. The deployed frontend at [plan.pmcat.top](https://plan.pmcat.top/) matched `46cd78064ec8072abb445db5290db58b617d0754`; the deployed backend revision was not independently exposed. Pinned research (local artifact `artifacts/upstream-20261127/research.md`) distinguishes source contracts from observations. The similarly named `red0908/PM-Plan` repository is unrelated.

PM-Plan has one site type and adapter family. Its bare dashboard, OAuth Cookie authentication, rolling allowances and native keys differ from PM-API, so it is not an alias. Managed-site administration, paid inference, plan upgrades, ZCode grants, card consumption and full paginated usage analytics are outside this integration. Reset-card claiming is included in the approved follow-up below.

The official hostname retains fast detection. Other deployments require the positive public `/api/health` marker (`ok`, program `name`, `version`, `time`) through a bounded, credential-free, nonredirecting GET; conflicting known signatures reject classification. Upstream `BASE_URL` is configurable. The hardcoded `bootstrap.app.homepage` is not a routing authority. Each account retains its origin for detection, login, saved credentials, refresh and `/v1` exports; equal user IDs at different origins are separate accounts.

## Authentication and mutations

The console uses Linux DO OAuth, a host-scoped `pmplan_session` and separate Cloudflare clearance. Console authentication is Cookie-only; inference Bearer keys cannot replace it. Automatic session renewal is unverified. Recovery is login and re-detection for the same deployment and account.

Every native operation verifies the saved user identity. A mutation and its readback share one captured session; wrong identity, expired credentials, invalid URLs and cross-origin endpoints fail without borrowing ambient credentials. Chromium uses the existing isolated Cookie owner; Firefox requires its explicit Cookie interceptor permission. Native writes send `X-PMPlan-CSRF: 1`, and cancellation follows the captured operation.

Hosted live runners require exactly one saved PM-Plan account matching console origin and verified user ID. Notice polling also matches the selected saved-account ID. Only keys submitted and confirmed by the current writable run may be cleaned up; evidence-write failures must not discard cleanup ownership.

## Native meaning and product behavior

| Native fact or task | Product contract |
| --- | --- |
| `usage.{h5,weekly,monthly}_used/_limit` | Overlapping 5H, 7D and 30D allowances in integer micro USD; 1,000,000 units = USD 1. Preserve each used/ceiling/remaining observation. Display the tightest finite remaining window first; null limit means unlimited. Never sum windows or include them in purchased-cash totals. |
| Current plan | Preserve native name and limits. Do not invent expiry, reset countdown, upgrade eligibility or payout. |
| `requests_30d`, `tokens_30d` | Rolling historical counters. Monthly used allowance can reset through a card and is not historical spending. |
| `daily_usage` and `checkin.today` | Require one valid matching server-day aggregate. Preserve exact USD and reported day as site_today; exclude it from globally comparable today totals because reset boundaries are unverified. Missing, duplicate or invalid data is unavailable. |
| Model square and available models | Personalized catalog plus account-eligible channel facts, read in one captured session. Restricted entries remain visible and unavailable. Account pricing must not be attributed to one inference key. |
| Input/output channel rates | Structured USD per million tokens; source resolves the native square's incorrect 1K caption. Available models use eligible-channel rates; restricted entries retain catalog rates. One channel has a published rate; multiple channels expose independent minima as estimated Lowest channel price, including zero/asymmetric rates. Quotes support estimates, never guaranteed charges. |
| Native model tiers | Preserve all tiers and order. Render an inline list with known display names, preserve custom names and highlight the current plan. |
| Personal notices | Account-scoped latest notices with native read facts. Reject cross-account batches; local read changes do not acknowledge upstream. Nonempty and failure behavior uses controlled fixtures because live notices were empty. |
| Standalone hosted inference credential | Auto telemetry reads runtime models only and directs users to Account Management for console allowances/usage. Explicit telemetry configurations remain available. Self-hosted standalone credential discovery is outside this change. |
| Native check-in | Automatic execution defaults off. The slider requires manual verification; continuation uses bounded shared page actions and independent identity/day/status readback. Opening or clicking is not proof of a grant. |

## Native key tasks

| Task | Adaptation and limits |
| --- | --- |
| Inventory | `GET /api/keys` returns the complete user-owned inventory, including revoked entries, without pagination. The pinned upstream [list_keys handler](https://github.com/gh7mk2l2/pm-plan/blob/1217291345fb154c6424d9338434c256a03f6292/src/api.rs#L423-L465) uses a user-filtered SQL query without LIMIT/OFFSET and `fetch_all`; the paginated `/api/keys` contract in the integration guide belongs to FoxCode. |
| Create | Expiry and model restrictions share basic settings. Default to never expiring, following the extension convention; retain timed presets and custom date. No invented name or spend-limit fields. |
| Model scope | Empty selection dynamically follows all account-available models, including later additions. An empty available-model list still permits unrestricted creation. |
| One-time secret | Only the create response exposes plaintext. Inventory preserves the native prefix and missing-secret state. Acknowledgement, copy/export and caller-appropriate import use existing owners. Never infer a secret from its prefix. |
| Update | Active, unexpired keys expose model restrictions only. PUT replaces the list with at most 200 entries. Empty clears restrictions; expiry and secret remain unchanged. |
| Concurrent or obsolete edit | Fresh detail rejects changed model scope, invalid status and unsupported selections. Previously selected unavailable models remain visible so users can clear them. Upstream has no atomic compare-and-swap guarantee. |
| Revoke | Preserve accepted-write evidence before inventory readback. Failed confirmation remains uncertain and must not invite blind replay. Do not fabricate delete/rotate/enable operations. |
| Validation recovery | Changing a field clears only its own validation errors; other field errors and non-validation failures remain visible. An old editor cannot change a newer editor. |

## Shared owners

The native key workflow prevents explicit account/scope/association changes, public inventory refresh/retry and in-page options navigation while a mutation is pending or its secret dialog remains open. This protects accepted creation from ordinary keyboard account selection, refresh and settings-search navigation without retaining plaintext across routes. Internal post-mutation reconciliation remains available. Browser history, page teardown and external identity invalidation retain their existing behavior; no unload interception or persistent secret storage is introduced. Controlled Chromium regressions live in `e2e/pmplanPendingNavigation.spec.ts`; the PR repair checkout retains diagnosis and acceptance under `.scratch/pr-1959/artifacts/acceptance.md`.

Reuse the registered account adapter, canonical allowance/usage models, native key workflow, announcement store and model pricing/presentation. PM-API and PM-Plan share native-page check-in orchestration while retaining protocol/discovery differences. Xiaoen and PM-Plan use the existing Cookie operation owner's browser-specific preparation.

Provider field and section rules live in provider modules behind the existing native key editor dispatcher and shared primitives. `MODEL_GROUP_ACCESS_EVIDENCE_KINDS` owns the four exact discriminants used by catalog producers, schemas and consumers; runtime values and meanings remain unchanged.

## Acceptance and evidence gaps

### Catalog pricing validation (2026-11-28)

Authenticated Edge CDP verified single-channel prices for both zero and nonzero rates, and confirmed that restricted models remain visible and unavailable. Multi-channel minima and custom plan handling were verified from source and controlled fixtures. Keep those provenance claims separate when changing price labels, model eligibility or scenario estimates. The live run did not execute inference or verify actual billing. [Maintained catalog cases](../../tests/services/apiService/pmplan/models.test.ts)

### Reset-card redemption follow-up (2026-11-28)

Approved scope: detect native `PMRC-XXXX-XXXX-XXXX-XXXX` reset-card codes, confirm the target PM-Plan account, claim the card, and report that it has not been used. Card use, quota resets, card inventory management and makeup cards remain excluded. Source at the pinned upstream revision generates four groups from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, normalizes input case and trims whitespace, and claims through `POST /api/reset-cards/redeem` with `{code}` returning `{ok:true,id}`. Claiming and using are separate mutations. No read-only validity endpoint or embedded deployment identity exists.

Declare accepted code kinds on site definitions, separately from the executable redemption capability. Candidate selection and final backend dispatch must enforce compatibility; PMRC codes only reach PM-Plan, ordinary codes exclude PM-Plan, and recognized codes with no compatible account show an explicit empty result. The visibility follow-up below retains applicable accounts lacking an executable capability as disabled choices. PM-Plan claims always require target-account confirmation, including on the native origin; never try a code across deployments. Each PMRC card requires its own target confirmation; generic codes may reuse the same batch target. Preserve existing generic-code detection and provider behavior.

Validation uses the existing public code extraction, background redemption handlers, registered provider capability and actual extension content workflow. These are the established seams for the approved workflow: parser tests cover recognized/malformed/wrapped/mixed codes; service tests cover compatible account filtering and final guards; HTTP fixtures establish Cookie/CSRF, identity, success/rejection/uncertain writes with no card-use request; Chromium covers confirmation, cancel, empty candidates, mixed batches and visible success/failure. No new browser API or permission is needed. Existing telemetry actions cover adoption/outcomes without new raw-code data. Live successful claiming needs an available unused code for an authorized target; report that gap if absent.

Evidence: reset-card acceptance (local artifact `artifacts/redemption-20261128/acceptance.md`). This approved scope supersedes earlier exclusion of card claiming; consuming cards remains excluded.

### Compatible but unsupported account visibility (2026-11-28)

User approved replacing capability-only exclusion with separate type applicability and execution support. Hide known incompatible code kinds and user-disabled accounts; keep applicable accounts lacking automatic redemption visible, disabled and after supported accounts. Explain unsupported status and expose manual redemption only for a declared or user-configured redemption URL, never an inferred check-in page or homepage. Distinguish no applicable accounts from applicable accounts with no automatic implementation. Search and keyboard selection must retain these restrictions; same-domain inference must never dispatch an unsupported account. Existing mixed-kind selection and final dispatch guards stay in force.

Move code-kind metadata from the optional executable capability into site definitions so applicability survives absent implementations. The existing generic bucket remains format-based and does not establish code validity or issuing deployment. PM-Plan explicitly belongs only to the reset-card bucket. No new persisted format, authentication or grant operation is involved. Reuse established public service handlers, rendered account picker and built-extension workflows as test seams. Retain mixed supported/unsupported, all-unsupported, no-applicable, search, keyboard and manual-link checks in picker acceptance (local artifact `artifacts/redemption-picker-20261128/acceptance.md`). Reuse the previous adapter/protocol and live evidence limits; this follow-up changes selection/presentation only.

The maintained branch report (local artifact `artifacts/review-20261127/acceptance.md`) is retained locally for developer review. Fresh checkouts use this tracked spec for contracts and evidence limits, the checked-in acceptance runners/tests for reproducible fixtures, and PR #1959 for published checks and sanitized screenshots. Generated evidence remains ignored under the repository retention policy. Supporting reports cover deployment isolation (local artifact `artifacts/deployment-20261128/acceptance.md`), pricing and tiers (local artifact `artifacts/native-ui-20261128/acceptance.md`), key defaults (local artifact `artifacts/key-default-20261128/acceptance.md`), native keys/notices (local artifact `artifacts/upstream-20261127/acceptance.md`), telemetry (local artifact `artifacts/telemetry-fix-20261127/acceptance.md`), branch audit (local artifact `artifacts/scout-current-20261128/acceptance.md`) and shared-policy/tooling follow-ups (local artifact `artifacts/followups-20261128/acceptance.md`).

Retain these limits until their prerequisites are available:

- Self-hosted onboarding uses two controlled origins and wire-level Cookie assertions, not a running PM-Plan backend; the local Docker engine was unavailable.
- Real-site evidence comes from Edge CDP; controlled extension flows ran in Chromium. The independent Firefox transport E2E verifies missing interceptor permission, deployment Cookie isolation and saved-session override against local HTTP servers, including custom ports. Full Firefox integration and Safari browser acceptance were not run.
- The live account was already checked in. Unchecked slider completion and an actual grant remain unverified.
- Live notices and usage logs were empty. Nonempty notices, malformed responses, expired sessions and mutation-readback failures use controlled fixtures.
- Prior screenshots and live runs describe their recorded builds. Behavior-preserving refactors reuse that evidence with affected unit/component checks; they are not fresh live runs.

Maintained runners: `pnpm e2e:cdp:pmplan`, `e2e/pmplanAccountSemantics.spec.ts`, `e2e/pmplanDeploymentOnboarding.spec.ts` and `pnpm e2e:firefox e2e/firefox/pmplanCookieTransport.spec.ts`. Writable live execution requires authorization and run-owned disposable resources. No paid inference is required.

Related requests: [#1801](https://github.com/qixing-jk/all-api-hub/issues/1801) reports the supported hosted-account detection failure. [#1877](https://github.com/qixing-jk/all-api-hub/issues/1877) also requests redemption; reset-card claiming is now included, while card consumption remains excluded and a real successful claim is unverified. Retain a non-closing reference until the broader request is reconciled.

### Support requests from unsupported redemption accounts (2026-11-28)

Every type-applicable account without automatic redemption offers a Request support link, even when no manual redemption route is known. Reuse the existing site-support GitHub Issue Form and URL builder. Prefill only the HTTP(S) site origin, site type, extension version and a localized automatic-redemption support description. Exclude codes, account labels, IDs, URL userinfo, paths, query strings and fragments. Open the form in a separate tab for the user to review and submit; activation must not select an unsupported account, dismiss the picker or redeem against the current selection. Existing native/custom manual redemption links remain independent. Cover the rendered picker and actual built-extension link activation at the already agreed test seams; reuse the existing upstream and browser-scope limits.
