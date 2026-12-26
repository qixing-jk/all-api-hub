# Saved refresh migration, item 310

Scope based on item 241 e11306, e11354 and #2181, checked on ed0e9368c3.
Use the saved refresh capability and storage result as public boundaries. Exercise
a console with identity and amount in one response (Daya), New API Cookie
account reads and Sub2API with its own rotation contract. Preserve direct reads,
existing login preferences, manual edits, and write semantics. Test same and
different users, rejected reads, challenge and cancellation, status and history.
Use isolated Chromium fixtures for login and renewal. Record live coverage
separately. No migration of existing storage or new permissions.

## AnyRouter incremental review, d483fafaea

Recommend S2 re-review of `34be9843fc..d483fafaea`. The branch baseline remains
`4fae0c7c21`. The new checks cover the Cookie login editor only. Item 241's
first-choice suggestion still requires explicit inline setup, no existing
login or prior edit, and an eligible method. The suggestion previously survived
until any subsequent choice. AccountForm now drops it on collapse and when
AccountLoginSection reports leaving the selector or closing its menu.
Opening the menu itself moves focus into the list and preserves the suggestion.

| Scenario | Before this fix | Verified result |
| --- | --- | --- |
| Follow setup directly and select password | On, missing disclosure | On, with web page, OAuth, verification and possible site check-in explained beside the switch. Can turn off. No login or stored choice before save. [Browser](artifacts/s1c/chromium-confirm.log) |
| Collapse and reopen before selecting | Later selection turned it on | Ordinary password draft, no automatic recovery flag. [Failing component test](artifacts/s1c/red-exit-real.log) and [passing tests](artifacts/s1c/unit-confirm.log). |
| Escape out of the menu, then select | Same stale suggestion | No automatic recovery flag. [Before](artifacts/s1c/red-cancel.log) and [after](artifacts/s1c/unit-confirm.log). |
| Navigate to authentication and back before selecting | On | Off. Canceling the editor leaves storage unchanged. [Browser before](artifacts/s1c/red-browser.log) and [after](artifacts/s1c/chromium-confirm.log). |
| Reopen saved enabled or disabled login | Preserved choice, limited copy | Preserved choice, full disclosure. English desktop and 390×844 Chinese verified. [Scenario](../../e2e/dnrRequired/accountCredentialRecovery.spec.ts) |

### Inspected comparisons

English desktop first setup. The expanded description fits in two lines.

![Direct setup](artifacts/s1c/pairs/first-setup/run-RvLqG0/comparison.png)

Directory exit and return. Required field warnings remain the same.

![After leaving](artifacts/s1c/pairs/exit-confirm/run-9WN4ik/comparison.png)

Saved enabled. The switch and form controls retain their positions.

![Saved enabled](artifacts/s1c/pairs/login-recovery/run-lJDIrY/comparison.png)

Saved disabled. Chinese wraps to one additional line without clipping.

![Saved disabled](artifacts/s1c/pairs/login-recovery-zh-narrow/run-fHVy8o/comparison.png)

The saved-state baselines reuse s1b. The new interaction baselines use the
[red Chromium run](artifacts/s1c/red-browser.log) after only the collapsible
layout fix, which does not affect continuous desktop sections. All four
comparisons were inspected. After moving the site check into AccountForm,
three images matched the [final run](artifacts/s1c/confirm/) byte for byte.
The directory exit comparison was regenerated and inspected again.
The collapsible and Escape paths have component assertions only. The site
is simulated. No live login, other browsers or remote CI were tested here.

### Reproduction

- [156 component tests](artifacts/s1c/unit-confirm.log) passed via
  `pnpm exec vitest run tests/features/AccountManagement/components/AccountDialogForm.credentials.test.tsx tests/features/AccountManagement/components/AccountLoginSection.test.tsx`.
- [Build and one scenario](artifacts/s1c/chromium-confirm.log) passed via
  `$env:AAH_E2E_BUILD_VARIANT='dnr-required'; pnpm exec playwright test e2e/dnrRequired/accountCredentialRecovery.spec.ts --project=chromium --workers=1 --timeout=150000 --output=.scratch/recovery-stage2/artifacts/s1c/rerun`.
- [pnpm compile](artifacts/s1c/compile-confirm.log) and [commit checks](artifacts/s1c/commit-confirm.log) passed. Nine locales each gained one key. The initial [lint failure](artifacts/s1c/commit.log) was resolved by keeping the site decision in AccountForm. Earlier 592-test evidence below remains historical.

## Coverage and follow-up

The [registry snapshot](../../tests/services/accounts/__snapshots__/savedRefreshInventory.test.ts.snap)
lists every registered site and authentication mode. Only Daya changes source
ownership in this slice. Shared plans now cover three sites, including the two
from #2181. The inventory describes recovery ownership, separate from account
identity checks.

| Surface | Baseline | This slice and evidence |
| --- | --- | --- |
| Daya saved refresh | Expiry ended the operation | Shared read with one same-account retry for an attributed HTTP 401. Wallet and identity share one response. Status can follow the operation without saving a replacement. [Tests](../../tests/services/accounts/dayaSavedRead.test.ts) include HTML, proxy, challenge, 403, 429 and wrong identity. |
| New API common Cookie quota | Self quota accepted even for a conflicting ID | [Tests](../../tests/services/accounts/newApiSavedRead.test.ts) reject a conflicting ID. Preserve missing IDs on existing credentials. No new session source or branch for custom quota protocols. |
| Sub2API | Identity drift gave a warning but still reached daily history | Keep native renewal and configured login. Suppress history on saved identity mismatch. [Storage test](../../tests/services/accounts/accountStorage/sub2apiLoginRecovery.test.ts) and [Chromium fixtures](../../e2e/sub2apiLoginRecovery.spec.ts). |
| EMRank and VoAPI v2 | Shared read | Existing regression suites exercise status, generation changes, cancellation and verification. |
| AnyRouter editor | Choosing a first method in the inline recovery guide still left recovery off | The explicit Cookie recovery action preselects the switch on first eligible selection. Users can uncheck it. Saving remains required. [Chromium fixture](../../e2e/dnrRequired/accountCredentialRecovery.spec.ts). |
| Login method changes | Enabled recovery carried over to another method | A newly selected method requires a fresh choice. Opening existing settings alone leaves the choice unchanged. Normal login, status checks and independent-session setup do not enable recovery. |
| Other adapters, pagination, active login and writes | Provider-specific behavior | Unchanged. Keep the existing user choice. No additional permissions or write retries. |

On 2026-12-27, a fresh Chromium profile with credentials omitted received
HTTP 401 and JSON code `UNAUTHORIZED` from Daya's identity route, with message
"Authorization header is required". Numeric 401 was only a fixture. The
string variant failed the first regression and now passes alongside it.
The login route returned HTTP 200, but no password form or supported sign-in
provider was visible to the check. An expired session, authenticated profile,
status continuity and recovery success still need live verification.

## S2 review scope

Compare the candidate with 4fae0c7c21. Local evidence in `artifacts/s1b/`
includes `daya-cdp.json`, the three red tests, `candidate.log` (592 Vitest
checks across 15 files), `compile.log`, and `chromium.log` (AnyRouter with
the DNR-required build and simulated site). Earlier Sub2API Chromium results
in `artifacts/s1/chromium.log` predate this editor change. Review the method
selection and cancel paths separately from existing login and account focus
navigation. Only the inline Cookie recovery action proposes a default. Other
entry points do not carry a distinct setup intent yet.

Before wider migration, distinguish each site's signed-out response from
protection pages. For New API, require a verified identity across the whole
operation before introducing another session source. Keep Sub2API rotation
under the native owner because renewal can consume a single-use token before
statistics complete. Separate follow-ups cover page consistency, opt-in login
setup in the editor and handling uncertain write outcomes without duplication.

## Stage 2 next batch, Cookie saved-read sites

The shared saved-read refresh now also owns Dahl, Foxcode, Xiaoen, Weiwan, Routerpark and PM-Plan saved Cookie refreshes. Each migration keeps direct `fetchAccountData` reads unchanged, verifies one live identity before reading the balance from the same operation snapshot, and reuses the shared same-account browser-Cookie borrow only after an attributed provider rejection. The 24 new checks in [cookieSavedReadSites.test.ts](../../tests/services/accounts/cookieSavedReadSites.test.ts) cover the borrow, another user, challenge/forbidden and cancellation paths for every site; [unit.log](artifacts/s2/unit.log) records 653 passing checks across 43 files, and [compile.log](artifacts/s2/compile.log) passed.

Saved-refresh rejections require a provider-attributed signed-out answer rather than any HTTP 401. The verified shapes are Dahl `401 {error:{type:"authentication_error",...}}`, Xiaoen `401 {success:false,message}`, Foxcode Nuxt `401 {error:true,statusCode:401,...}`, Routerpark `200 null` on `/api/auth/session`, and Weiwan `200 {success:true,data:{authenticated:false}}` handled only by the saved-refresh identity read. PM-Plan accepts its `{error:...}` message envelope in fixtures (its public origin answered 530). Anonymous live probes are in [probe-signedout-body.json](artifacts/s2/probe-signedout-body.json) and [probe-invalid-cookie.json](artifacts/s2/probe-invalid-cookie.json).

Live verification used the daily Edge bridge only to read the selected site Cookies in memory and forward them to a loopback receiver; no provider or refresh request ran in the daily browser. An isolated Chromium 156 profile with the production build (`pnpm build`) granted the optional `cookies` permission, injected the transferred Cookies, and seeded accounts whose saved Cookie was invalid. [live-report.json](artifacts/s2/live-report.json) shows for Daya, Weiwan and Routerpark: borrowed live read (saved Cookie 401 or signed-out 200, browser-Cookie identity and balance 200) healthy with the saved Cookie unchanged and one history snapshot; after removing the browser Cookie the same refresh failed with `authentication_required`, positions marked stale and history unchanged; after restoring the browser Cookie the refresh succeeded healthy and recorded a second snapshot. The browser context closed and the temporary profile was removed. The same run also showed the pre-existing usage-history follow-up probing `/api/log/self` (404, ignored) after a successful refresh for these sites.

Not migrated in this batch: Cubence (Firefox-specific Cookie transport), Krill (derived Bearer and partial today statistics), GptGod/WorkBuddy (backup-key and enterprise/redirect branches), Freemodel, Sharedchat, Nofxone (native signed-out operation owner) and Refable (rotation owner). Sub2API renewal stays with its native owner; pagination consistency, opt-in active login setup and uncertain write retries remain for later batches. Dahl, Foxcode, Xiaoen and PM-Plan did not have a usable daily Edge login for borrow/recovery live checks (PM-Plan's public origin answered 530); their signed-out classification rests on the anonymous probes and fixtures.

## Review fixes: rejection attribution and identity fixtures

S2 review `ctx_031c4c29c6fc` of `d483fafaea..7c1b7de375` found two Blocker paths where protected-route or malformed answers started browser-Cookie recovery, and one fixture Should-Fix where four sites only exercised malformed identities. The editor layout stayed the same, but two manual Cookie verification outcomes changed. Earlier Chromium captures do not show these messages. The rebuilt production extension was re-run through the three-site live check in [live-report.json](artifacts/s2fix/live-report.json). [unit.log](artifacts/s2fix/unit.log) records 682 passing checks across 45 files and [compile.log](artifacts/s2fix/compile.log) passed.

| Scenario | Before | After and evidence |
| --- | --- | --- |
| Routerpark identity payload missing fields (`{}`, `{user:{}}`, missing name) | Any parse failure became an attributed 401 and borrowed the browser Cookie. | Only a `null` NextAuth session is signed out (`RouterParkSignedOutError`); malformed payloads report an invalid response and do not read browser Cookies. [Tests](../../tests/services/accounts/cookieSavedReadSites.test.ts) cover all three shapes. |
| Routerpark generic JSON 401 (identity or stats) | Transport marked only empty bodies unattributed, so `{error:"..."}` 401 matched `isAuthenticationRequiredError` and started recovery, replacing the original error. | Saved refresh rejects only `RouterParkSignedOutError`; generic identity/stats 401 keeps its own health message and does not borrow. Tests cover both routes. |
| PM-Plan proxy 401 carrying only top-level `message` | Decoder attributed arbitrary `{message}` bodies, so a proxy 401 started recovery and could mask the proxy error. | Decoder attributes only the site's `error` envelope; a message-only 401 stays unattributed, preserves the warning text without `authentication_required`, and does not borrow. Structured `{error:{message}}` and `{error}` envelopes still borrow. |
| Different-user borrow check for Dahl, Routerpark, Weiwan, PM-Plan | Shared fixture `"different-user"` was a malformed UUID/number for these four sites, so only malformed identity was tested. | Each site now supplies a distinct valid other identity (different UUID or numeric ID), exercising a real identity mismatch with two reads and no balance read. |
| Live Daya/Weiwan/Routerpark borrow, signed-out and restore | Routerpark `null` session borrowed successfully. | Rebuilt extension keeps the same results: healthy borrow with saved Cookie unchanged and one history snapshot, `authentication_required` with stale positions and unchanged history when the browser Cookie is removed, healthy recovery with a second snapshot after restore; the browser closed and the temporary profile was removed. |

Behavior change to note: direct Routerpark identity reads on a malformed payload now surface an invalid-response parse error instead of a 401 session-unavailable error; a `null` session still reports 401. PM-Plan also changed how the editor reports an inconclusive verification.

### Manual Cookie verification after c3eda37243

Review `ctx_420f6d206a3c` identified two user-visible changes when the user selects **Verify** in the account editor. The [validator](../../src/services/accounts/cookieValidation.ts) returns `unavailable` with reason `invalid_response` in both cases. The [editor](../../src/features/AccountManagement/components/AccountDialog/form/AccountCookieVerification.tsx) maps this to the existing retry message.

| Manual verification response | Before | After | Control case |
| --- | --- | --- | --- |
| Routerpark returns malformed identity JSON such as `{"user":{}}` | Cookie 无效。 | 暂时无法验证，请稍后重试。 | A JSON `null` session still reports an invalid Cookie. |
| PM-Plan returns HTTP 401 with only a top-level proxy message | Cookie 无效。 | 暂时无法验证，请稍后重试。 | A provider rejection in the `error` envelope still reports an invalid Cookie. PM-Plan evidence is fixture-only. |

[Manual validation tests](../../tests/services/accountLogin/cookieValidation.test.ts) exercise both pairs through `validateAccountCookie` with simulated responses. The [33 passing checks](artifacts/manual-validation/unit.log) include the offline inventory. Reproduce with `pnpm exec vitest run tests/services/accountLogin/cookieValidation.test.ts tests/services/accounts/savedRefreshInventory.test.ts --reporter=verbose`. The displayed wording was checked in source, without a rendered browser run.

The [registry snapshot](../../tests/services/accounts/__snapshots__/savedRefreshInventory.test.ts.snap) still shows no shared saved-read migration for Cubence, Krill, GptGod, WorkBuddy, Freemodel, Sharedchat, Nofxone or Refable. This follow-up changes only tests and reporting. No Chromium fixture or live CDP run covered those eight sites in this round.

## Eight remaining console sites, S1

Compare the existing eight Cookie account types at b6f13365fb with the saved
refresh capability and stored account results. The branch baseline is still
4fae0c7c21. The shared read migration is local to the branch. Keep the existing
site registrations, typed transports, amounts, direct reads and user settings.
Check identity before accepting balances, discard superseded reads and preserve
provider-specific restrictions, backup warnings and browser-managed rotation.
Exercise matching and conflicting users, rejected and inconclusive responses,
cancellation, optional metrics and recovery in isolated fixtures. Track live
evidence separately. No change to Sub2API, writes or active login.

The eight existing adapters now use shared saved refresh. Five use the
operation-scoped browser plan. FreeModel, SharedChat and Refable use the
current-session plan, as does Cubence on Firefox. See the
[eight-site review report](report.md) for the before/after inventory, evidence
and deployment gaps. The preceding inventory notes describe their original
commits. The [current inventory](../../tests/services/accounts/__snapshots__/savedRefreshInventory.test.ts.snap)
records the Chromium/default branch.

## Item 310 stages 2 and 3, remaining scope at 601bb905d8

Use the recovery boundaries described above for item 241 and the [account recovery decision](../account-auth-recovery/spec.md). This round used the recorded decisions in these files. The original event bodies were unavailable independently. Preserve opt-in and mutation admission. Discard previously collected pages on a verified Cookie change, recalculate pagination and aggregates once, retain time bounds and policy checks, and advance storage only from the final collection. Cover both manual verification outcomes on Cubence and Krill. [Scope and evidence](report.md#remaining-stage-2-and-3-review).
