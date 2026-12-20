# GPT-GOD (gptgod.online) account integration

[PR #2130](https://github.com/qixing-jk/all-api-hub/pull/2130) includes the model card comparisons. Paths under `artifacts/` and `evidence/` identify local investigation files excluded from Git. The key cleanup checks below can be reproduced from a fresh checkout.

## Public groups as pricing routes (2026-12-20)

The six unpublished commits through `5224e8c9cf` replayed unchanged onto `bdc5ca1b92` as `186cf694bc`. This first adaptation uses the shared route selector and comparison rows. The earlier single-table design below is historical. No site, login or identity boundary changed.

Anonymous `GET /api/user/groups` and four `GET /api/user/groups/{code}` responses on the console identified four `o1` offers. The default charges 6,000 credits per request. The other three publish 450,000 input and 1,800,000 output credits per million tokens before multipliers of 4.5 (openai-vip), 1.5 (Azure) and 4 (openai). Changing group changes the meter and the matching native key group. A multiplier on a single base rate cannot describe these choices.

The directory supplies membership, including wildcard membership, without proving account access. The v8 cache separates the new offer shape from earlier development builds. A priced default takes priority in browse mode. Missing details keep the group selectable without borrowing another rate. Missing and per-second rates stay outside both token and per-call filters. Selected-account batch verification skips a model if all compatible secrets are unavailable. Tier conditions stay visible and out of numerical ranking. The active route supplies the group for key matching, creation and verification on a selected account. The aggregate view remains public. Automatic key names follow group labels until a manual rename.

Local acceptance and screenshots (`artifacts/refresh-20261220/acceptance.md`) cover the provider boundary, filters, selected and aggregate cards, narrow layout, actions, and remaining evidence gaps. The worktree retains the public response captures under `artifacts/refresh-20261220/s4`. This round used no real credentials for paid inference or real grants.

## Earlier integration with the shared model and key controls

The December 20 refresh (`artifacts/refresh-20261220/acceptance.md`) records the 4.15.0 base, conflict resolutions, validation and remaining coverage. The local PR proposal (`artifacts/refresh-20261220/pr.md`) accompanies the report. The previous integration report (`artifacts/finish-20261204/acceptance.md`) is retained for comparison. Public GPT-GOD rates use the shared price row and unit labels. Selected-account actions use the shared site URL controls. The aggregate catalog retains only the public source link and scoped group rates. The December 2 review (`artifacts/finish-20261202/acceptance.md`) retains the prior integration and visual acceptance. The December 4 feature evidence (`artifacts/features-20261204/acceptance.md`) records the CDKey redemption implementation, the synced base, and real-site screenshots for every adapted surface.

On 2026-12-20, after replay onto `a854af1269`, the isolated Edge session returned both per-call and per-million group rates for the same model. Chromium intercepted the CDKey request and dropped its response. The results dialog showed one unconfirmed submission and no retry action. This covers the client reaction to a lost response. Actual grant settlement still needs a valid code and explicit approval to consume it.

## CDKey redemption (2026-12-04)

The console's own welfare chunk posts `{cdkey}` to `/api/user/cdkey/use`. The earlier probe used `{code}`, which is why it only produced `400 code -2 参数校验错误`; `{cdkey}` reaches the real code check. The GPT-GOD adapter now registers the shared `redemption` capability, so a code confirmed through Redemption Assist is submitted with the account's captured console session and the server's own rejection text is surfaced unchanged. An unknown code answers HTTP 400 `{code:-16,msg:"无效的cdkey"}`.

A success envelope is acknowledged even when it reports no amount. Only a reported positive amount is a grant. Concurrent wallet changes cannot be attributed to a CDKey. Preserve the console message when the amount is unknown.

Real browser evidence: native welfare and redeem card (`artifacts/features-20261204/redemption/42-native-redeem-card.png`), detected-code prompt (`artifacts/features-20261204/redemption/43-redemption-prompt.png`), account confirmation (`artifacts/features-20261204/redemption/44-redemption-confirm-account.png`), and server rejection (`artifacts/features-20261204/redemption/45-redemption-result.png`). The run used a syntactically valid but unknown 32-hex code, so it proves detection, account dispatch and the native request/error contract without consuming a real code. A successful grant could not be exercised because no valid code was available. Account selection remains a shared Redemption Assist decision: this account has no `customCheckIn.url`, so the picker is shown and the user confirms the GPT-GOD account before submission.

## Historical delivery checkpoint (2026-12-01)

The current scope includes Cookie onboarding, native-credit balances, native Key management, check-in, invite links, an optional backup management key, the anonymous public model catalog and published group pricing, selected-account model actions, CDKey redemption, and shared credential-association revalidation. The October scope decision below is historical; model catalog, pricing and redemption were added in the November 30, December 1 and December 4 follow-ups.

The unpublished branch was rebased from `f63c8447a3` onto `origin/main` at `2d5c89b49cf09be9c713b49bd8b0eb6046deffc5`. The application head after refresh is `ff4b7b1a1c045a8fead372c3de363417b3f77cbc`. All 13 feature patches are unchanged. Upstream added product announcements and then browser targeting while the first validation round was running; the additional browser-product helper does not change the GPT-GOD protocol or existing browser-family contracts. Both refreshes and their checks are retained in the closure report. Recovery refs: `recovery/temp10-before-closure-20261201` and `recovery/temp10-before-closure-base-update-20261201`.

The December 1 closure report (`artifacts/closure-20261201/acceptance.md`) owns the final tested commit, production build identity, executed checks, sensitive-log Git isolation audit and remaining acceptance gaps. Earlier reports below retain their original revisions and observations. No push or PR is authorized by this checkpoint.

## Public catalog and selected-account actions (2026-12-01)

Keep the public catalog and its price-page URL as source information. Selecting a GPT-GOD account enables key matching, API testing, CLI compatibility testing, batch testing and the account site URL actions. The shared price snapshot remains anonymous and reusable. An aggregate catalog row links to the same public price page and does not borrow an account's keys or verification history. Batch matches the published group selection and skips keys whose secret is unavailable when another matching key can be resolved. The account-level history is shown only at account/model scope. Acceptance (`artifacts/public-catalog-actions-20261201/acceptance.md`).

## Published model groups (2026-12-01)

The current price page reads /api/user/groups/{code}. The extension uses those details and applies both model and group multipliers to credit rates. It preserves separate input, output and cache meters and the published tier ranges. Per-call and per-second rates follow the console's two-step rounding. The catalog uses the shared rate components and compares known rates within the same asset and meter. Public provenance remains visible independently of key access. Historical UI evidence below used the earlier summary-based rates. Effective price acceptance (`artifacts/effective-group-pricing-20261201/acceptance.md`) records the current results.

Published credits charged per call use the shared per-call row with the provider's native amount. Per-call acceptance (`artifacts/shared-per-call-row-20261201/acceptance.md`) shows the live result.

The compact USD rate uses the existing token-price row. Published USD and native-credit group prices use one shared detail table, with the provider's credits and denominator preserved. Shared price table acceptance (`artifacts/shared-price-table-20261201/acceptance.md`) records the final render comparison.

The compact model card uses the shared billing and group badges and the same token-price component as New API. A single native-credit rate uses the shared amount row and retains its per-million-token, per-call or per-second unit. The details keep the complete published schedules. Price row acceptance (`artifacts/price-row-parity-20261201/acceptance.md`) includes the New API reference and live GPT-GOD captures.

The Model List uses its standard billing filter, price sort, and group expansion for this catalog. A model with several published prices can be shown once per priced group. The collapsed row uses its displayed rate, with the default group preferred; group expansion sends each rate to the same comparison independently. Native credits sort within their asset and meter (token, call, or second). The shared quote evaluator ranks flat monetary rates. The tier table remains visible, and a tier is excluded from numeric ranking while its applicability cannot be established. The group filter's help text states the actual charges depend on the key and billing conditions.

Current shared pricing acceptance (`artifacts/shared-public-pricing-20261201/acceptance.md`) extends the original published group and key evidence.

The group filter uses published model membership, including the provider's `*` membership marker. Rate entries and key compatibility use native group codes. The filter projects the selected schedules into the shared model details, including when they use different billing units. The public catalog has no account-price quote or account-access evidence.

After an account is explicitly selected, its key dialog matches the model against native Key group and model allowlist metadata. Quick and custom creation use the selected group scope. Existing keys expose their full value only through a matching local credential association when the provider inventory contains a mask. The aggregate catalog continues to show the published rates without binding key actions to a representative account.

If provider key evidence conflicts with the linked local credential, the association requires review and the old local key is withheld from runtime use. Regression and browser evidence (`artifacts/key-association-revalidation/acceptance.md`).

Published group acceptance (`artifacts/published-groups-resume-20261201/acceptance.md`) records the behavior checks and the production extension run.

## Model row presentation (2026-12-01)

Use the shared Model Item price row for a named published rate and the shared rate tables for its full schedule. Default-group pricing is preferred. Original upstream descriptions stay searchable and move into the expanded model card. The source remains a public catalog, outside account quote comparisons.

Current acceptance (`artifacts/model-row-20261201/acceptance.md`) links the baseline, live browser run, model rows and independent review.

## Optional backup management key (2026-12-01)

The unpublished GPT-GOD account remains a Cookie account. Its editor accepts an optional management key on an existing account. Saving a new value requires a successful `/v1/mine` response with the exact account UID. Clearing the field unlinks it. Unrelated edits omit the field, and identity or site changes clear a previously linked key unless a replacement is submitted and verified. The new optional field is compatible with existing accounts without migration.

After a console authentication rejection, balance refresh and invite-link retrieval may read the same saved account at the fixed gateway origin. The request omits Cookie credentials and rejects redirects. A successful fallback refresh publishes the native credits and keeps a sign-in warning. Login recovery, check-in, and native Key operations continue to use the console session. A different console identity is an identity error, and a rejected backup never updates the balance. The management permission can be enabled or disabled on the same native Key without rotation, as shown in the November 30 live evidence.

The two reads update the same persisted wallet collection. The fallback route is recorded in the observation inputs, so switching credentials never leaves a second balance position. Edge acceptance and restoration (`artifacts/backup-key-20261201/live-backup.json`).

## Model catalog and management-key follow-up (2026-11-30)

- The account's Model List uses the provider-wide console catalog. Anonymous `GET /api/user/models` and `GET /api/user/groups` returned 244 models and 23 groups. Requests omit both Cookie and Bearer credentials. The inference gateway's public `/v1/models` is a separate list.
- At this November 30 checkpoint, expanded model details showed published group rates in USD per million tokens for `official` billing, including supplied tiers, and native credits per million tokens, request, or second where the source defined that unit. Character-based rates lacked a verified denominator. This first catalog iteration did not offer account verification or group-price comparison; the December 1 sections above supersede that limitation. Published schedules still do not establish key access or final account charges.
- The rotated test key with `is_admin: 1` authenticated to `GET https://api.gptgod.online/v1/mine` and matched the Cookie identity and credits. The same key with `is_admin: 0` received HTTP 403 / `-37`. The administrator key received public anonymous facts from console identity and HTTP 401 / `-4` from console key inventory. Account onboarding remains Cookie-only. Sanitized live results (`artifacts/catalog-20261130/recovered-admin-probe.json`).
- Refreshed against `a739392e74`. The original seven commits remain under `recovery/temp10-before-gptgod-catalog-20261130`; the reconciled feature was committed on top of the current base. The refresh retains current-main registrations and fills the new check-in contract flags and Russian key permission strings.

December 1 delivery status and checks are recorded in the closure report (`artifacts/closure-20261201/acceptance.md`). The November 27 fixes (`artifacts/fix-20261127/acceptance.md`) and November 29 refresh (`artifacts/refresh-20261129/acceptance.md`) are historical acceptance for the original account scope. Historical discovery remains in `artifacts/evidence/` and `artifacts/probes/`; the earlier review report (`artifacts/review-20261127/acceptance.md`) records the reproduced deployment drift.

## Original scope (user decision, 2026-10-28; later extended)

Core account capabilities: site type + Cookie auto-detection, credits balance, native key management
(list/create/edit/delete with quota, group, model whitelist, IP whitelist and explicit admin permission), daily check-in, invite link.
Originally excluded: usage/credit records (`/user/credits/*`), model catalog & pricing
(`/user/models`, group `pricing`), CDKey redemption (`/user/cdkey/use`), announcements.
The later catalog, pricing and CDKey redemption work is included in the current delivery checkpoint; the other exclusions remain.

Balance display decision: credits are shown as a native asset and are **not** converted to money.
The recharge ladder is not a stable unit price (10 CNY → 100,000 credits, but bonus tiers give
25%–100% extra), so no cash conversion is claimed.

## Site type boundary

One new site type `gptgod`, dedicated adapter family `GptGod`. Not a New API derivative:

| Fact | Evidence |
| --- | --- |
| Console origin `https://gptgod.online`, inference origin `https://api.gptgod.online` | `evidence/17-strings.json` (`baseURL:"https://api.gptgod.online/v1"` in the Coding Tools guide) |
| Custom Go backend, UmiJS console | `/api/status`, `/api/user/self`, `/api/token/` → 404 (`evidence/06-families.json`); app is Umi + antd |
| Console API is `/api/*` with `{code,msg,trace_id,data}` envelope | every captured response |
| No other console/session domain | `evidence/44-redeem-domains.json` (only `api.gptgod.online` + `gptgod.online` + social links) |

`recognizedHostnames` = `["gptgod.online"]` only. `api.gptgod.online` is the inference origin, not a
console entry point.

## Authentication

Only verified console credential: HttpOnly `EGG_SESS` + `EGG_SESS.sig` cookies (egg.js session,
30-day expiry observed 2026-10-28). `document.cookie` is empty; both cookies are HttpOnly
(`evidence/20-cookies.json`).

Rejected alternatives:

- `POST /api/user/app-auth-token` returns a 64-char token, but it is a **single-use app login
  ticket**: minting a second token invalidates the first, and `POST /api/user/app-token-login`
  only re-establishes a cookie session (`evidence/37-apptoken-login.json`). It is not a Bearer
  credential for the console API — `/api/user/api/list` with `Authorization: Bearer <token>`
  answers HTTP 401 `{code:-4,msg:"尚未登陆"}` (`evidence/19-token-lifecycle.json`).
- Inference keys (`sk-…`) authenticate `api.gptgod.online` only; they return 401/403 on console routes. The later optional management-key fallback uses the gateway's `/v1/mine` endpoint for the explicitly verified reads above, without replacing Cookie authentication for console operations.

Unauthenticated `GET /api/user/info?lite=1` still answers HTTP 200 with a **public subset**
(`activity_config`, `feature`, `models`, `settings`, `suggest_models`). The identity parser therefore
requires `uid` + `email`; presence of the envelope alone is not a login (`evidence/20-cookies.json`).

## Wire contract (current source and live evidence)

The 2026-11-27 official console bundle and live create/list responses supersede the original recoverable-secret contract. Current inventory returns `secret_hint`; create returns a one-time `secret`. The native editor now submits only changed fields on update, including status/expiry only when changed. Retained official contract (`artifacts/review-20261127/upstream-contract-excerpts.json`).

Envelope: `{code:number, msg:string, trace_id:string, data?:T}`; `code === 0` is success.
Auth failure: HTTP 401, `code: -4`, `msg: "尚未登陆"`.

| Capability | Request | Response |
| --- | --- | --- |
| Identity + balance | `GET /api/user/info?lite=1` | `data.uid`, `data.email`, `data.tokens`, `data.checkin`, `data.checkin_credits.web`, `data.invite_code`, `data.access` |
| Key list | `POST /api/user/api/list` `{current,pageSize}` | `data.rows[{id,uid,title,secret_hint,tokens,models,is_admin,group_code,create_time,ip_whitelist}], data.total` |
| Key create | `POST /api/user/api/create` `{title,is_admin,group_code,tokens?,models?,ip_whitelist?}` | `data.id`, one-time `data.secret` |
| Key update | `POST /api/user/api/update` `{id,...changedFields}` | no payload; untouched fields remain unchanged |
| Key delete | `DELETE /api/user/api/delete` `{id}` | no payload |
| Key caller IPs | `POST /api/user/api/ip-history` `{id}` | recent caller IPs (console only) |
| Check-in status | `GET /api/user/info?lite=1` → `data.checkin` | boolean |
| Check-in execute | `POST /api/user/checkin` `{}` | `data.credits` (observed 2000) |
| CDKey redemption | `POST /api/user/cdkey/use` `{cdkey}` | success acknowledged; invalid code: HTTP 400 `{code:-16,msg:"无效的cdkey"}`. A success envelope may omit the grant amount. |
| Groups | `GET /api/user/groups` | `[{code,name,is_default,multiplier,model_count,models,description,pricing}]` |

### Linked cleanup verification (2026-12-21)

The [test run for `8ca6ca9a11`](https://github.com/qixing-jk/all-api-hub/actions/runs/50658219883) passed. The [GPT-GOD regression cases](../../tests/services/apiAdapters/gptgod/regressions.test.ts) reproduce a page shift where removing key 901 and adding 903 leaves the count unchanged but hides 902. When a retry needs to establish source deletion, a multi-page miss triggers a second scan. A recovered key prevents cleanup. Only two complete scans with matching ID sets confirm absence. Incomplete or changed inventories leave cleanup pending. A first-pass hit needs no second scan.

The [New API tests](../../tests/services/apiAdapters/managedResources/newApi/index.test.ts) cover changed key positions before the final read. The [linked cleanup tests](../../tests/services/managedSites/linkedChannelCleanup.test.ts) cover replacements and retries. Run these checks from the repository root with the development dependencies installed.

```sh
pnpm exec vitest run tests/services/apiAdapters/gptgod/regressions.test.ts tests/services/apiAdapters/managedResources/newApi/index.test.ts tests/services/managedSites/linkedChannelCleanup.test.ts
```

**Concurrent administration.** Leave linked cleanup unchecked while another administrator edits channels. Reconcile affected channels directly and wait for edits to finish before retrying pending cleanup. New API deletes a whole channel by ID or a single credential by position. After the final read, replacing the only credential can lose the replacement, and reordering a multi-key channel can delete an unrelated key. Neither operation carries an expected version. The extension lock cannot prevent direct edits in New API.

### GPT-GOD key updates

The GPT-GOD update endpoint has no conditional write. Read-before-write catches existing conflicts, but same-field races between that read and the POST are last-writer-wins.

Key field semantics (historical readback in `evidence/47-update-wire.json`; current official bundle takes precedence where noted):

- `tokens`: `null` = unlimited, `0` = exhausted budget (separate from key status), positive = remaining credit budget.
- `models`: pipe-separated model ids; `""` = no limit.
- `ip_whitelist`: comma-separated IPs; `""` = no limit.
- `is_admin`: `0` for regular keys; create defaults to off. The native editor exposes an explicit admin-permission switch; unrelated edits preserve the stored value.
- `group_code`: group code from `/api/user/groups` (e.g. `default`, `claude-code-max`, `codex`).
- `secret`: available only in the successful create response. Preserve it through the shared acknowledgement flow, including subsequent inventory failure or a missing valid resource ID. Inventory hints are never runtime credentials.
- `state`: map native `active`, `disabled`, and `expired`; unknown or missing state remains unknown. Remaining credits do not imply enabled status.
- Update: send only edited fields so concurrent consumption or unrelated permission changes cannot be overwritten by a rename. Fail closed on malformed editable metadata.
- Key creation is balance-gated: a second key needs ≥ 100,000 credits
  (`429 {code:-26}` message, `evidence/34-create-variants.json`). The extension must surface the
  server message rather than inventing a rule.

Check-in semantics:

- Reward is `checkin_credits.web` (2,000 credits/day), granted once per server-side day
  (Asia/Shanghai; all timestamps in responses are `+08:00`).
- Duplicate: HTTP 429 `{code:-29,msg:"今天已经签到过了"}`.
- The console sends a client-side `_px` proof built from an obfuscated function returned by
  `GET /api/user/register-config`, but the server accepted an empty body
  (`evidence/35-checkin-probe.json`). The extension sends `{}` and never runs remote code.
- **Real account change**: the discovery probe performed today's check-in at 2026-10-28 ~20:47
  (`trace_id 0c301e2f72c1577435cf70985782b179`, +2,000 credits). This cannot be rolled back.

## Balance semantics

`data.tokens` is the account's available credit balance. The current balance snapshot retains
the provider-scoped quota asset (`id: https://gptgod.online/credits`), exact amount, observation
time and reported source. Funding and cash classification remain unknown. It emits neither
legacy `quota` nor `nativeBalance`; native history can retain the asset without converting it
to money. Today statistics remain unsupported.

Key-level credit budgets use the same asset in a `budget-constraint` fact whose metric is
`remaining`. `null` means unlimited; zero and positive values are finite remaining amounts,
not an observed total limit or consumption. The check-in response reports native credit
awards, with the destination and fulfillment unknown because live readback did not verify
their balance effect.

The 2026-11-27 base refresh also binds check-in requests to the shared recovery policy and
account confirmation contract, rejects mismatched browser identities before accepting facts,
uses the server's Asia/Shanghai day, and registers the conservative client request budget.
Local refresh evidence is indexed in the refresh acceptance report (`artifacts/refresh-20261127/acceptance.md`). The key/editor and browser-runner work preserved during that refresh was subsequently committed in `2f83b1311d`.

The 2026-11-29 refresh rebases the unpublished integration onto `eb37ae12e3`.
GPT-GOD now uses the shared native-field primitives through its own provider policy
and the shared Cookie request preparation introduced on main. The latter retains
the captured session, disables current-tab transport, and applies the existing
Firefox interceptor-permission requirement with shared localized recovery text.
The native key wire contract and supported field set remain the same. Main's
account-fixture cleanup supersedes the branch's duplicate repair and attempts all
owned removals while preserving execution and cleanup failures. That refresh's local
evidence is in the November 29 refresh report (`artifacts/refresh-20261129/acceptance.md`);
real-site writes, Firefox/Safari runtime acceptance and remote CI were not rerun.

## Capability disposition

| Item | Outcome |
| --- | --- |
| Auto-detection / onboarding | Cookie content-session extractor + `bootstrap.fetchUserInfo` on `gptgod.online` |
| Balance | Credits native asset (no cash conversion) |
| Optional backup management key | Verified same-UID gateway fallback for balance and invitation reads after console authentication rejection; console operations remain Cookie-based |
| Native keys | list / create / edit / delete; one-time create secret; quota, group, models, IP whitelist, explicit admin permission; native state display |
| Credential associations | Reject conflicting provider plaintext or reliable visible key fragments before using a linked secret; retain the association for explicit repair |
| Check-in | `gptgod:daily-checkin`, status readback from `/api/user/info`, `POST /api/user/checkin` |
| Invite link | `https://gptgod.online/register/<invite_code>` (verified from the Invite Rebate tab input value, `evidence/43-invite-tab.json`) |
| Usage / credit records | Not adapted this round (user scope) — endpoints recorded above for follow-up |
| Model catalog / pricing | Anonymous provider catalog and detailed published group rates; shared billing filters, group expansion, price rows and comparable-price sorting; no claim of final account charges |
| Selected-account model actions | Group-compatible keys, API/CLI/batch verification entry points and account history; aggregate rows retain public provenance without inheriting representative-account actions |
| CDKey redemption | `POST /api/user/cdkey/use` `{cdkey}` through the captured console session; Redemption Assist capability registered; reported credit grant only; server rejection text preserved. Successful live grant not exercised because no valid code was available |
| Announcements | Not adapted; `activity_config` in user info is a promo banner, not a notice feed |
| Managed site | Out of scope: no admin/channel console exists |

## Current validation

Use the December 1 closure report (`artifacts/closure-20261201/acceptance.md`) for the final tested revision, production build and executed checks. The December 4 feature evidence (`artifacts/features-20261204/acceptance.md`) records the synced base, the redemption unit tests, the browser flow and the screenshot index. These reports link retained acceptance by product area and distinguish this round's checks from earlier live observations. The November 27 fix report (`artifacts/fix-20261127/acceptance.md`) and October runs below are historical and do not independently establish current protocol support.

Remaining acceptance limits: a successful CDKey grant was not exercised because no valid code was available; the amount can remain unknown when the site does not report it. Redemption account matching still asks for manual confirmation because the saved account has no `customCheckIn.url`, which is shared Redemption Assist behavior rather than a GPT-GOD adapter gap. Final independent branch review is not recorded; the selected-account action and credential-mismatch UI changes lack matched pre-change screenshots; Firefox/Safari runtime acceptance has not run. The latest GPT-GOD credential evidence was a read-only mask inspection; matching real credentials, real rotation and paid inference were not exercised. Controlled Chromium fixtures cover reassociation and storage readback. Cold group-detail latency and incomplete-rate messaging remain follow-up UX work. A fresh production build does not by itself refresh live-site or visual acceptance.

## Historical October validation

- Unit tests: `tests/services/apiService/gptgod/` and `tests/services/apiAdapters/gptgod/`
  (transport, identity, keys pagination, check-in status/duplicate/reward, editor options,
  changed-field update, uncertain write, contract rejection), plus the registry and
  availability-conformance suites.
- Live CDP run: `pnpm e2e:cdp:gptgod -- --isolate --preview-editor --mutate` against the current
  worktree's production build in the dedicated dev browser. Evidence in
  `artifacts/cdp-1793227592227/`: onboarding, account card (`10,000 credits`), invite copy,
  check-in section/result, key details, create editor, edit editor, empty inventory.
- Live checks that passed: fresh Cookie auto-detection and save, tab-free refresh, canonical
  invite copy, check-in discovery matched, native inventory matches the console, create editor
  fields, edit read-back plus full restore, delete, and the deployment's own 429 rejection on a
  second key.
- Real account changes (irreversible): the daily grant was claimed twice during this task
  (`/api/user/checkin`, 2026-10-28 and 2026-10-29 server time) and the accounted key inventory was
  deleted with the run's own key. `/api/user/info` still reported 10,000 credits after the claim
  while `checkin` flipped to true; the credit ledger route did not show the grant, so the balance
  effect of a claim is **unverified**, not disproven.
- Unverified: keep-in-mind that the deployment gates a *second* key behind a 100,000-credit
  balance, so the create path was exercised through the editor and the rejection envelope rather
  than a successful create.

## Explicitly out of scope this round

Usage/credit records (`/api/user/credits/list`, `/api/user/credits/stats`) and
announcements. CDKey redemption is now adapted (see the December 4 section above).
`activity_config` in user info is a promo banner, not a notice feed; no
admin/channel console exists, so there is no managed-site scope.

## Newly observed native features

The current website also offers separate status changes, expiry editing and secret rotation. This repair retains their untouched values and maps native status; adding those actions is outside the original agreed field scope. Their absence is not a claim that the website lacks them. No paid inference, credential rotation or new check-in grant is part of the November 27 acceptance. The key runner requires `--mutate`; `--execute` separately authorizes a daily grant.
