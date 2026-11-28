# TeamoRouter account-site integration

Investigated 2026-10-28 against the live console with the user's signed-in daily
browser. Historical sanitized responses are summarized in `evidence.md`. Credential and
key observations were extended on 2026-11-28. Raw captures and execution records
remain in local ignored output directories.

Related request: [#1770](https://github.com/qixing-jk/all-api-hub/issues/1770).

## Scope and ownership

TeamoRouter is an account-only site type with a dedicated adapter family. It is a
provider-owned hosted gateway (Next.js console + its own JSON gateway), not a New
API/One API derivative: `/api/status` answers `route_not_found`, the envelopes are
`{code,message,data,request_id}` and `{error:{message,type,code},trace_id}`, and the
billing model is a prepaid USD wallet scoped to an organisation (`org_id`).

No managed-site (channel/provider) integration is implied: the console exposes
organisations, members, budgets and an API-key inventory, but no upstream
gateway-administration surface.

- Registration and user documentation: existing site definitions, integration guide
  and localized docs.
- Protocol: `src/services/apiService/teamorouter/`.
- Account capabilities: `src/services/apiAdapters/teamorouter/`.
- Browser credential extraction: `src/services/accountSiteOnboarding/contentSession/teamorouter.ts`.

## Domains and authentication

| Origin | Role | Evidence |
| --- | --- | --- |
| `https://teamorouter.com` | Saved account origin: console + `/api/*` + `/v1/*` account routes + `/v1` inference mount | dashboard, docs, probes |
| `https://teamorouter.cn` | Same Next.js build (identical chunk hashes) and same account service; a key minted on `.com` reads the same org balance on `.cn` | direct credentialed probe |
| `https://api.teamorouter.com` | Same gateway API for `/api/*` and `/v1/*`; documented OpenAI-compatible base URL `https://api.teamorouter.com/v1`; `/` 301 → `https://teamorouter.cn/` | docs page + probes |
| `https://www.teamorouter.com` | 301 → apex | probe |

`.com` and `.cn` share accounts and credentials, so they are hostname aliases of one
type (Grsai precedent) rather than separate regional types. `api.teamorouter.com` is
the same gateway origin and is registered as the inference export base.

### Credentials

| Credential | Where | Lifetime | Verified scope |
| --- | --- | --- | --- |
| `sk-teamo-…` API key (recommended) | console → Dashboard → API Keys → Create key; plaintext only in the create response | no expiry field; explicit revoke | identity, orgs, balance, transactions, usage, key list/create/revoke, referrals, model catalog |
| Console session JWT | `localStorage["teamo.router.auth.token"]`, set by the site login (Google / email code / SMS code) | `exp - iat = 30 days`, no refresh route | same as above |

Both are accepted by `Authorization: Bearer <credential>`; `x-api-key` works
only for `sk-teamo-*`. Credential classes are now explicitly separate: reuse the
Novita console/API-key pair model and UI, with TeamoRouter-specific request policy.
A tagged console credential or typed pair is stored atomically in the existing
account credential field. Untagged values represent API keys; console credentials
always carry an explicit provider tag. TeamoRouter has no released account format
on `origin/main`; earlier raw JWT values were unpublished development iterations,
not a supported migration contract.

Automatic detection fills/replaces only the console token and retains an explicitly
supplied API key from the same origin/account. New or changed supplied credentials
must each pass identity validation before admitting a pair or saving. Ordinary
edits with unchanged credentials, origin and account identity reuse the saved
identity without making credential validity a prerequisite. API Key is the
preferred account-request credential. When an ordinary GET/HEAD operation receives
401, an available console credential may recover the read once after its identity
matches the saved account. Recovered account refreshes retain usable data and show
a credential warning. Explicit credential verification and writes do not switch
credentials or replay a mutation.
Fields are separately editable and clearable; either alone is sufficient. Unknown
expiry does not establish permanence. Login/re-detection renews an expired console
JWT; an API key can continue serving account reads independently. Clear or replace
an expired field before explicitly validating a changed credential pair. A credential combination
is never sent as a Bearer token, and console tokens are excluded from inference-key
identity comparisons. Native inventory remains masked/non-exportable; created API
key plaintext retains its existing inference handoff.

The UI reuses a shared console/API-key guide with Novita, while each provider retains
its own labels, endpoint routing and permissions. API Keys navigation keeps the saved
`.com` / `.cn` origin; re-detection does not transfer credentials across origins.

## Protocol decisions

- Identity: `GET /api/user/me` → `user_id` (`u-…`), `username`/`email`. Username is
  the stored display identity; `user_id` is required for duplicate detection.
- Organisation: `GET /v1/orgs/current` → `data.current_org.org_id`. Balance,
  transactions, usage and key routes are org-scoped. The org id is always resolved
  from this route; a caller-supplied org id must never be trusted — the gateway
  answers a synthetic `org:<id>` balance for arbitrary ids (verified).
- Balance: `GET /v1/billing/me/balance?org_id=` → decimal **USD strings**
  (`total_balance`, `available_balance`, `frozen_balance`, `lifetime_spent`, 8 dp)
  plus numeric mirrors. `available_balance` is the authoritative spendable amount.
  `expired_time_deadline` is a wallet deadline, not a subscription reset.
- Today's usage: `GET /v1/orgs/{id}/usage/summary?start=&end=` (YYYY-MM-DD calendar dates; ISO timestamps return HTTP 400) →
  `total_cost` (USD string), `total_prompt_tokens`, `total_completion_tokens`,
  `daily[]`, `models[]`. The rollup carries no request counter — the console's own
  "Requests" column is `discount_sample_count`, a discount-sampling counter — so the
  extension reports the request metric as unsupported instead of substituting an
  unrelated number. `GET /v1/billing/me/transactions?category=usage&org_id=` exists
  with a `total_count`, but it counts billing rows rather than model requests and is
  not used for this metric.
- Keys: `GET /v1/orgs/{id}/api-keys?page_size=&status=` →
  `{items[],total_count,page,total_pages}`. Create is
  `POST /v1/orgs/{id}/api-keys` with `{name}` and returns
  `{api_key, api_key_record}` where `api_key` is the only plaintext ever exposed.
  Revoke is `POST /v1/orgs/{id}/api-keys/{api_key_record_id}/revoke`; the record is
  retained with `status: "revoked"` (idempotent). The investigated lifecycle had no detail, rename or enable/disable route. The
  adapted list carries the masked
  `key_prefix`, so masked inventory values are never exported.
- Invite: `GET /api/referrals/summary` → `invite_code`, `invite_url`.
- Announcements: `GET /api/announcement-center/feed` → localized
  `{id,version,publishedAt,title{lang},body{lang}}` items.
- Models: `GET /v1/models` (key-scoped list) and `GET /v1/models/pricing` (public,
  discounted `cost` plus `list_cost` and `discount_rate`).

## Capability checklist

### Shared setup

- [x] **Type, family and domains** — new `teamorouter` type, dedicated
  `TeamRouter` family; `.com`/`.cn` are aliases of one account service, registered
  through `detection.hostnames` and `productProfile.urls`; inference export uses
  `https://api.teamorouter.com/v1`.
- [x] **Authentication alternatives** — API key vs console JWT compared above;
  both modeled separately with shared pair storage, API key preferred, no third method exists
  (no OAuth client for third parties, no refresh endpoint).
- [x] **Capability discovery** — console navigation surveyed (Billing, Routing, API
  Keys, Usage, Cost, Members, Budgets, Verification, Referrals), requests captured
  from the live dashboard.

### Account adaptation

- [x] **Detection and automatic onboarding** — hostname detection plus a
  content-session extractor reading `teamo.router.auth.token` and verifying it
  against `/api/user/me`; completion re-verifies identity and org before saving.
- [x] **Continued access and recovery** — API-key accounts keep working after the
  tab closes; JWT accounts expose the documented re-login boundary. Multi-account
  isolation is by `user_id` with the origin kept per account.
- [x] **Balance** — available USD retained as an exact-decimal available balance position, with ledger/reserved facts and verified organization scope; unavailable/error states rely on the shared health mapping, unknown data never becomes zero.
- [x] **Usage and today statistics** — site-reported calendar-day totals from `usage/summary`, with cost and tokens. The provider timezone/settlement window is unverified, so this is site_today data and is excluded from globally comparable today metrics. Request count remains unavailable because no request total is published.
- [ ] **Plans, allowances and resets** — not applicable: the product is prepaid
  credit only (no subscription, no allowance, no reset window). Promotional bonus
  credit is wallet credit, reported in the balance itself.
- [x] **Key inventory and scopes** — org-scoped inventory, one scope (the account
  org), masked prefixes only, empty state supported.
- [x] **Native editor workflow parity** — the adapted editor supports name-only
  creation and revocation. Later budget/model fields need separate research (see
  the remaining scope below); no editing capability is claimed.
- [x] **Key creation** — `{name}` only, plaintext returned once and retained as a
  created runtime secret with the OpenAI-compatible base URL.
- [ ] **Key editing** — outside the verified lifecycle: the extension hides edit actions.
  Later native budget/model controls are not covered by this integration.
- [x] **Key deletion and status** — revoke, read back through the list. Revoke keeps
  the record and is idempotent; the UI action is labelled as revocation.
- [x] **Key detail usefulness** — the adapted record fields are prefix, status, issue/used
  timestamps, owner and optional request count. These facts use
  the shared native card, including zero request counts; no extra detail route
  exists.
- [x] **Plaintext and default key automation** — plaintext exists only in the create
  response; masked inventory stays non-exportable; no reveal fallback is invented.
- [x] **Runtime keys and exports** — the created secret is offered as an
  OpenAI-compatible runtime key against `https://api.teamorouter.com/v1`; the
  console credential is never exported as inference; identity/reveal comparisons
  select only the API-key member of a stored pair.
- [x] **Model catalog and pricing** — `/v1/models` (key-scoped runtime ids) plus the
  public `/v1/models/pricing` table; charged `cost` becomes the plan rates, official
  `list_cost` stays a separate reference fact, whole-request context tiers and
  per-image size tiers are mapped (see the pricing note below).
- [x] **Invitation link** — native `invite_url` returned and copied; payout and
  withdrawal flows stay out of scope.
- [x] **Notices and announcements** — site-wide announcement feed mapped to the
  site announcements capability.
- [ ] **Redemption** — not applicable: the console has no redemption-code entry;
  vouchers appear only as an excluded payment category in top-up promo copy.
- [ ] **Check-in availability** — not applicable: no daily attendance feature exists
  in the console, so no check-in method is registered.
- [x] **Navigation and unavailable actions** — routes declared for login, usage, API
  keys, pricing and announcements; check-in, redemption and admin credentials are
  explicitly `null`.

### Pricing note: charged rate vs official rate

`GET /v1/models/pricing` is public and publishes three facts per row: `cost` (the
USD/1M-token rate this account is actually charged), `list_cost` (the official rate)
and `discount_rate` (`cost / list_cost`). The console's own model cards show the
discounted rate as the working number and the official rate only as a crossed-out
reference.

Decision: the shared plan rates are the **charged** `cost`, because that is what a
request settles at; `list_cost` is emitted as `currency-price` presentation facts so
the official reference stays visible without ever being quoted as the account's rate.
`discount_rate` is not a separate price and is not published as one.

Two table shapes are mapped:

- **token rows** — every published meter (`input`, `output`, `cached_input`/
  `cache_read`, `cache_creation`, `cache_creation_1h`, `image_input`) becomes a rate on
  its shared meter, per 1M tokens.
- **per-image rows** — `per_call_tiers` become one exclusive `imageSize` rule per
  size (`1k`/`2k`/`4k`); the cheapest tier is the headline rate and the row's token
  table still prices the request's prompt.

`context_tier_pricing` is a **whole-request** reprice: the console states that a
request over the threshold is billed entirely at the higher tier, using the highest
exceeded threshold with no compounding. It is mapped as one `inputTokens` range rule
plus the `whole-request-tier` source note, so the quote engine and the UI both show
why the rate changed.

A row whose `cost` lacks required `input` or `output`, whose advertised image
sizes are missing/invalid, or whose advertised context tier is malformed keeps
its identity with
`precision: unavailable` / `official-price-invalid` rather than being quoted as free.
Runtime ids that the public table does not price stay visible with
`official-price-missing`; the catalog is never shrunk to the priced subset.

## Reuse decisions

- Site definitions/registry, product profile, onboarding, detection, dialog and docs
  reuse existing owners. Shared persistence can accept a verified username with
  the account identity, and onboarding carries the selected console origin.
- The protocol layer follows the `pmapi` module split (constants/transport/identity/
  data/keys/aff) because the shape of the problem is the same: a hosted console with
  typed console/API-key credentials and `{data}`-style envelopes.
- The key-resource capability reuses the shared factory (`defineAccountKeyResourceCapability`)
  and the shared created-runtime-secret helper instead of a bespoke key UI.
- The content-session extractor follows the `pmapi` verifier pattern: read the
  stored token, verify it against the live identity route, and re-check the stored
  value before returning.

## Validation plan

1. Focused failing unit tests per capability (protocol parsing/envelope, org
   resolution, balance units, usage window, key CRUD, invite, announcements), then
   implementation.
2. Adapter-level tests for completion, browser identity and key resources.
3. Detection/extractor tests for origin, hint and verification rules.
4. Live CDP run against the current worktree build in the dedicated dev browser:
   add account by detection, verify balance/keys/invite, create a disposable key,
   read it back, revoke it, and confirm cleanup.
5. Documentation and catalog synchronization across locales.

## API credential telemetry

The independent API credential library uses `/v1/billing/balance` for account
available USD, `/v1/billing/costs` for current-key charges, and `/v1/usage` for
current-key requests/tokens. The latter two require matching Unix-second
`start_time`/`end_time` bounds and echo that window. The adapter queries local
midnight through now, preserves decimal money and cache-read/write tokens, and
keeps wallet balance distinct from per-key spend. This differs from the account
console's calendar-date usage-summary contract; omitting the native bounds was
observed to cause HTTP 400.

Auto-selection is limited to verified TeamoRouter hosts; explicit modes remain
authoritative. Partial failures retain successful facts with a warning. Invalid or
mismatched responses never become zero usage. The `telemetry` live suite requires
an existing saved API credential, accepts `TEAMOROUTER_CREDENTIAL_NAME`, verifies
native requests and persistence after reload, and creates or revokes no keys.

## Key identity and one-time secrets

Native inventory prefixes are candidate evidence only. No current-key identifier
was found in the observed identity, organization, balance or usage responses.
Only explicitly declared credential masks enter shared identity projection:
Requesty masks an identifier, NanoGPT displays a resource ID, and AIMLAPI can
construct a suffix, so arbitrary display labels cannot establish key identity.
Provider-confirmed identity takes precedence over local links and mask hints.
Console credentials and stored envelopes are excluded from inference-secret
selection. An exact linked API credential can provide full plaintext and confirm
current-key use; revocation of that confirmed key requires acknowledgement.

Creation retains returned plaintext even if inventory readback fails or omits the
new row. Without verified metadata it uses the shared unattributed created-secret
contract; it never invents a resource association or repeats the POST. Missing
plaintext after an accepted write remains uncertain. The maintained live runner's
`--simulate-key-readback-failure` option injects terminal HTTP 400 into inventory
reads while leaving the create and cleanup requests real. HTTP 403 can recover
through the existing temporary-browser transport and is unsuitable for asserting
terminal readback failure.

## Shared credential policy

Novita and TeamoRouter share the pure credential codec, two-field guide,
API-key selector and bounded GET/HEAD 401 recovery executor. Provider rules stay
explicit: Novita prefers its console for account reads and requires it for native
create/rename/delete, while its API key can serve reads and model/IP policies.
TeamoRouter prefers the API key and checks the alternate console identity before
recovering an ordinary read. Neither provider substitutes credentials during
explicit validation or replays writes with the alternate credential.

Novita acquires its console cookie; TeamoRouter acquires its named localStorage
session and verifies same-origin identity. Both retain an existing API key.
TeamoRouter detection reacquires console identity, but manual API-key save and
ordinary API-key refresh do not require browser login. Untagged TeamoRouter
values are API keys; raw-JWT development experiments are not a released format
that needs migration.

## Acceptance and remaining scope

The maintained local reviewer entry point is
[evidence/review-20261127/review.md](evidence/review-20261127/review.md).
The [branch finish record](evidence/finish-20261129/acceptance.md) records the final
base, history equivalence and checks. Existing source-level review is retained in
[evidence/scout-20261128-ed4906db/acceptance.md](evidence/scout-20261128-ed4906db/acceptance.md).
These ignored paths are local review evidence, not public documentation assets.

Retained Chrome acceptance covers automatic/manual onboarding, credential editing,
popup-to-sidepanel handoff, masked-key identity, creation/revocation, one-time
secret retention, model pricing and injected-401 read recovery. Edge acceptance
covers API credential telemetry and persistence. These runs have their own source
revisions and are not new final-head browser runs. Real balances/usage were zero;
nonzero money, malformed data, wrong-account recovery, paging and other missing
live variants use controlled regression fixtures. Firefox/Safari and paid
inference settlement are not claimed verified by this integration.

Two follow-ups remain outside the adapted scope:

- Native inventory observed on 2026-11-28 includes additional budget/model fields.
  Inspect the console editor and write protocol before claiming policy-editing
  parity. Current support is name-only creation, inventory and revocation.
- The shared account dialog success callback declares `AccountSaveResponse`, while
  deferred completion can deliver `DisplaySiteData | string`. The production
  receiver accepts `unknown`; no user-visible failure was established. Choosing a
  callback/promise contract needs separate consumer coverage.

Organization/member/budget administration, payments, referral payouts, check-in
and redemption are outside this account integration. Revoked test keys remain as
nonfunctional provider records because the investigated route revokes rather than
deletes. Local `artifacts/`, `pricing-live/`, `evidence/` and pre-existing
`tmp/models.bak` / `tmp/tp.json` remain retained; the latter files are untracked
investigation material whose removal is not part of this handoff.
