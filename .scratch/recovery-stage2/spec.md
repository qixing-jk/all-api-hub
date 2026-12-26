# Saved refresh migration, item 310

Scope based on item 241 e11306, e11354 and #2181, checked on ed0e9368c3.
Use the saved refresh capability and storage result as public boundaries. Exercise
a console with identity and amount in one response (Daya), New API Cookie
account reads and Sub2API with its own rotation contract. Preserve direct reads,
existing login preferences, manual edits, and write semantics. Test same and
different users, rejected reads, challenge and cancellation, status and history.
Use isolated Chromium fixtures for login and renewal. Record live coverage
separately. No migration of existing storage or new permissions.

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
