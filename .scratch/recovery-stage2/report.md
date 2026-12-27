# Saved account refresh and recovery, stages 2 and 3

**Ready for review against `cb0415efd2`.** The merge of `03857a17a8` with main retains the same 82 recovery paths, including main's site-aware check-in selection alongside the AnyRouter setup changes. See [677 targeted checks](artifacts/s4/unit.log) and [three Chromium scenarios plus a fresh build](artifacts/s4/browser.log). The older sections and [spec](spec.md) retain evidence from their original revisions. Earlier baselines and pending work there describe those increments only.

Four additional check-in test files use the existing Web Locks isolation helper. The [merge hook](artifacts/s4/merge.log) hit timeouts followed by unexpected requests. [Parallel diagnostics](artifacts/s4/locks.log) showed four Vitest workers waiting on the same request-header lock despite using independent fake browsers. With separate lock names all 298 checks passed in [two](artifacts/s4/confirmed1.log) [parallel runs](artifacts/s4/confirmed2.log). Timer overflow warnings remain in the fake-clock scenarios. Assertions, timeouts and production locking are unchanged.

## PR #2227 verification

- On `6b5c83e997` GPT-GOD skipped the account check when only the companion Cookie had changed. The [failing case](artifacts/s4/companion-red.log) and [passing suite](artifacts/s4/scoped6.log) distinguish a changed login pair from a reordered pair with unrelated browser Cookies. Only a change to the login itself warrants a new identity check.
- On `4e8029d37a` the [hosted Chromium run](https://github.com/qixing-jk/all-api-hub/actions/runs/52121933315/job/161170208180) exceeded the default test budget twice. The [retry trace](artifacts/s4/trace-ci.txt) shows 42 seconds for the first eight row actions and a cutoff during the tenth. The scenario now shares the account menu helper and uses Playwright's slow-test budget for the full 16 actions. All storage assertions retain the 10-second limit. [Four concurrent repetitions](artifacts/s4/parallel-green.log) passed locally, with the full sequence taking 41.5 to 43.3 seconds. The [original fixture](artifacts/s4/parallel-red.log) also passed locally.
- On `4e8029d37a` an unchanged browser login could replace GPT-GOD's sign-out message and repeat the failed backup read. [Reproduction](artifacts/s4/paired-red2.log) and [1,727 passing checks](artifacts/s4/scoped5.log) cover preserving the original error and skipping that second gateway request. The shared Cookie transport keeps its existing 401 contract. A paired Cubence test now admits recovery on both simulated browser targets and verifies that only Chrome retries.
- On `e7afff4089` GPT-GOD missed the browser retry after a native HTTP 401 with code -4, both with and without a rejected backup. [Before](artifacts/s4/gpt-red.log) and [after](artifacts/s4/gpt-green.log) show recovery now follows an unsuccessful backup when the console established sign-out. A working backup still wins. An unrelated 401 cannot initiate a browser retry.
- [Xiaoen](artifacts/s4/xiao-red.log) lost the original sign-out explanation when the browser had the rejected login. [PM-Plan](artifacts/s4/job-161143361329.log) lost it without Cookie read permission. These now retain the site's rejection. Nofxone retains its existing permission guidance. SharedChat's conformance fixture now supplies the identity that refresh checks before quota. [Service and component regressions](artifacts/s4/scoped2.log) include the permission cases.
- [Default Chromium](artifacts/s4/default2.log) passed ten scenarios plus build. The two console cases also work with optional permissions, so they now run from [the default suite](../../e2e/consoleSavedRead.spec.ts) to keep the serialized permission suite within its budget. [DNR Chromium](artifacts/s4/dnr2.log) passed ten scenarios plus build in 4.5 minutes locally. No CI deadline changed.
- Visual capture previously [missed the requested checkpoints](artifacts/s4/visual-red.log). The [account list](../visual-captures/run-QPJtb3/capture.md), [manual verification](../visual-captures/run-tloBvq/capture.md) and [AnyRouter setup](../visual-captures/run-gsGtYw/capture.md) reports now contain all eight checkpoints plus six context views. [Reviewed results](artifacts/s4/visual.jpg) show the separate invalid and retry messages, setup choices and account states. The account list includes a More tooltip.

## What users can expect

| Area | Result | Strongest evidence and limits |
| --- | --- | --- |
| Daya and the first six consoles | Daya, Dahl, Foxcode, Xiaoen, Weiwan, Routerpark and PM-Plan can use a matching browser session for one eligible refresh after an attributed rejection. The saved Cookie stays intact. | [Earlier live checks](artifacts/s2fix/live-report.json) on Daya, Weiwan and Routerpark showed healthy, authentication required with stale data, then healthy again. Snapshot counts were 1, 1 and 2. [Six-site cases](spec.md#stage-2-next-batch-cookie-saved-read-sites) cover the rest with fixtures and limited anonymous observations. |
| Next eight consoles | Cubence, Krill, GPT-GOD, WorkBuddy and Nofxone permit a verified retry where eligible. FreeModel, SharedChat, Refable and Firefox Cubence retain the current session. | [Per-site outcomes](#account-list-refresh) and [Chromium fixtures](#evidence-and-limits). No authenticated live run for these eight. |
| Account editor | Explicit AnyRouter recovery setup can suggest automatic login on the first eligible choice. The user can turn it off before saving. Abandoning setup clears the suggestion. Switching methods requires a fresh choice. Existing opt-outs remain intact. | [Comparisons](spec.md#inspected-comparisons) show desktop English and narrow Chinese states. Nine locales explain possible website interaction and check-in. No live login in these stages. |
| Manual Cookie checks | Clear rejection reports an invalid Cookie. Inconclusive responses ask the user to retry later. | [Routerpark and PM-Plan](spec.md#manual-cookie-verification-after-c3eda37243) have validator tests only. [Cubence and Krill](#s2-manual-verification-follow-up) also have rendered Chromium fixtures. |
| Identity and history | New API common Cookie quota rejects a contradictory ID while accepting a legacy missing ID. Sub2API keeps native renewal and skips daily history on identity mismatch. | [Quota tests](../../tests/services/accounts/newApiSavedRead.test.ts) and [storage tests](../../tests/services/accounts/accountStorage/sub2apiLoginRecovery.test.ts). |
| Pagination and writes | Keys, usage, income and usage history discard earlier pages on a verified mid-read Cookie change. No new retry for a dispatched mutation. | [Service-level checks and exceptions](#remaining-stage-2-and-3-review). No live pagination or mutation. |

## Final preflight

The branch review covered 83 paths at the reviewed revision. Removing the unused export returned one file to main, leaving 82 changed paths across two editor components, nine translations, 50 service and adapter files, 17 test and fixture files, two browser scenarios and two review documents. The [inventory](../../tests/services/accounts/__snapshots__/savedRefreshInventory.test.ts.snap) distinguishes 12 browser plans and three current-session plans among the 15 migrated Cookie sites in the default build.

- [Initial Knip failure](artifacts/s3-preflight/push-gates.log) and [passing type check and Knip](artifacts/s3-preflight/final-gates.log) from `pnpm run validate:push`. Knip retained a configuration hint about the scratch ignore glob.
- [639 checks passed in 25 files](artifacts/s3-preflight/final-tests.log) after cleanup. Run Vitest on the changed test files plus `tests/services/accounts/savedRead.test.ts`, `tests/services/autoCheckin/providers/anyrouter.test.ts` and the `routerpark` filter. Counts from successive runs overlap.
- The two incremental reviews passed with non-blocking test suggestions. The income regression checks page order but does not assert the resulting amount directly. The history regression checks sequence and counts but could distinguish old and new row contents. Keep these limits in mind when interpreting the evidence.
- No browser or live session was opened during final preflight. Screenshots and logs linked under `artifacts/` are local review material. Hosted checks, Firefox and Safari remain unverified. Prioritize live confirmation of Cubence and Krill expiry responses and WorkBuddy identity redirects.

## Eight-console increment


Review the eight-site increment after b6f13365fb. Merge 9d5f11dae9 retains that
commit and includes main 5af2ddc077. The [spec](spec.md) holds the earlier
branch evidence against 4fae0c7c21. This report covers the local DNR-required
Chromium test build on December 27, 2026. Recommend review of the shared
guards and five recovery paths. Live deployment behavior remains unconfirmed.

## Account list refresh

Previously, most adapters returned a generic failure on identity conflict.
SharedChat accepted quota without a profile read. All eight now use the
[saved read owner](../../src/services/accountCredentialRecovery/savedRead.ts)
for identity checks, cancellation, superseded operations, and the stored refresh
reservation. A conflict warns and cannot publish another account's readings.
There is no stored credential replacement, new permission, new setting, or
change to login defaults. Direct data reads do not opt into recovery.

| Site | Before | Current behavior and Chromium observation |
| --- | --- | --- |
| Cubence | A rejected saved login ended refresh. | The identity route's HTTP 401 with the exact Unauthorized error fixture allows one same-account recovery. The combined profile supplies USD 1. Firefox retains its own page transport and current session. |
| Krill | A failed identity request ended refresh. | The failed envelope with code 401 permits recovery. The existing provider transport supplies the derived authorization and keeps partial statistics separate. USD 3. |
| GPT-GOD | Console reads could use a configured backup. | Preserves the backup choice and warning. The public configuration response in the absence of account fields allows recovery when no backup takes over. The fixture shows 42 credits. |
| WorkBuddy | A login redirect ended refresh. | A redirect on the identity read permits one verified retry. Enterprise accounts, malformed JSON and HTML do not trigger this path. Zero credits remain visible. The redirect destination is opaque, so other redirects on that route are indistinguishable. |
| FreeModel | Profile then billing with optional usage. | Shared guards on the current session. USD 5, with incomplete plan information in the fixture. |
| SharedChat | Read Codex quota directly. | One additional profile read before quota. The matching fixture returns rolling usage only, so the healthy row has no cash balance. |
| Nofxone | Local retry on an explicit null session. | Shared recovery on the same signal. A conflicting user changes health from unknown to warning. Dashboard evidence still controls re-enabling. The fixture shows 38 points. |
| Refable | Browser-managed rotating session. | Shared guards around the existing native session. One refresh call per fixture action, no extra rotation on identity conflict. USD 2. |

Five sites use a second identity check after a rejected saved read. The
[current-session plan](../../src/services/apiAdapters/contracts/accountRefresh.ts)
does not select another credential. FreeModel and SharedChat lack confirmed
replacement bindings in the [console registry](../../src/services/accountSiteDefinitions/cookieSessions.ts).
The fixture login fields do not establish live cookie names or rotation rules.
Refable forbids stored Cookie overrides. Sub2API renewal, pagination, active
login setup and write retries remain outside this increment.

## Evidence and limits

The [browser scenario](../../e2e/consoleSavedRead.spec.ts) triggered
16 row refreshes in the real extension against controlled responses. The first
eight returned another valid identity. The second eight returned the saved
identity. Tests checked stored status, preserved IDs and Cookie values, and
request counts. They did not inspect every history record or independently
prove wire cookies in Chromium. Both final screenshots were reviewed.

![Mismatched identity, eight warnings](artifacts/s2-eight/accounts-42.png)

![Matching identity, eight healthy rows](artifacts/s2-eight/accounts-41.png)

- [Original failures](artifacts/s2-eight/red.log) and [recovery failures](artifacts/s2-eight/red-recovery.log) preceded the changes. The [regressions](../../tests/services/accounts/consoleSavedRead.test.ts) also exercise cancellation, supersession, a proxy 401 and an HTML 403.
- [1,266 passing tests across 64 files](artifacts/s2-eight/final-unit.log) via `pnpm exec vitest run tests/services/accounts/consoleSavedRead.test.ts tests/services/accounts/savedRead.test.ts tests/services/accounts/savedRefreshInventory.test.ts tests/services/accounts/cookieSavedReadSites.test.ts tests/services/accountLogin/cookieValidation.test.ts cubence krill gptgod workbuddy freemodel sharedchat nofxone refable --reporter=verbose`. [Type checking](artifacts/s2-eight/final-compile.log) passed with `pnpm compile`.
- [Chromium build and scenario](artifacts/s2-eight/final-browser.log) via `$env:AAH_E2E_BUILD_VARIANT='dnr-required'; pnpm exec playwright test e2e/dnrRequired/consoleSavedRead.spec.ts --project=chromium --workers=1 --timeout=135000`.
- [Browser records](artifacts/s2-eight/processes.json) include workspace, temporary profiles and estimated local start times from run durations. All three Playwright instances used a pipe without a debugging port. PIDs 306800, 330032 and 245536 exited normally. All three profiles were removed and no process or listener remained.
- No live account CDP, Firefox, Safari or hosted CI run in this increment. Cubence rejection shape and WorkBuddy redirect attribution warrant live confirmation. The [earlier spec](spec.md) records other sites' live checks separately.

## Remaining stage 2 and 3 review

Review 601bb905d8 against c26d681244. The local merge brings 33ab04d0fb up to origin/main 12dce2b4b0. It keeps both Xiaoen console origins and the shared session export. Main's decoder narrows recognition to the exact signed-out identity response with the 未登录 message. Other HTTP 401 envelopes no longer establish a rejected Xiaoen session through the earlier broad decoder. [126 checks](artifacts/s3/merge-green.log) passed after adapting the old single-origin fixture. Branch baseline remains 4fae0c7c21.

| Scope | Decision and user impact | Coverage |
| --- | --- | --- |
| History sync | Implemented. Previous page one could drive a commit even after recovery on page two. A successful mid-run Cookie recovery now discards collected rows and restarts once with the same time range. This costs extra reads. First-page recovery continues directly. Failed retry still leaves the cursor untouched. | [Failing example](artifacts/s3/history-red.log), [107 checks](artifacts/s3/history-green.log) including opt-out and cancellation. |
| New API family keys, today's usage logs and income | Implemented. Previous pages or source totals could survive recovery. Recalculate the inventory, counts, native amounts and source coverage from a fresh first page. The shared [collector](../../src/services/accountCredentialRecovery/sessionRequest.ts) disables further recovery inside this collection after a successful recovery. Existing partial metrics rules still apply. | [Before](artifacts/s3/reads-red.log), [after](artifacts/s3/reads-green.log). The [fixture](../../tests/services/apiService/anyrouter.credentialRecovery.test.ts) changes total from 1000 to 1. Pagination evidence is at service level. |
| Active login | Already covered for eligible AnyRouter Cookie accounts. Explicit inline setup can suggest the first method with recovery enabled. Saving is required. Ordinary login, directory navigation, cancellation and existing opt-outs keep prior behavior. No automatic enrollment or settings migration. | [Chromium](artifacts/s3/browser.log) and component regressions below. See [prior editor comparisons](spec.md#inspected-comparisons). |
| Write retries | Intentional exception. [Provider requests](../../src/services/apiService/common/providerRequest.ts) admit only declared replay-safe GET reads. A rejected check-in POST or mutating GET may already have effects. No new replay authority or idempotence contract was established. Keep identity recovery before dispatch, with no generic resend after dispatch. | [Check-in tests](../../tests/services/autoCheckin/providers/anyrouter.test.ts) and AnyRouter request tests exercise rejected POST and token creation. No live write. |
| Sub2API | Native rotation remains with the existing owner. A refresh token can be consumed before any page is available. | Stored login recovery suite included in [726 checks](artifacts/s3/unit.log). |

### S2 manual verification follow-up

The parsers added in 33ab04d0fb also affect Verify in the editor. Previously an unattributed HTTP 401 could only produce an inconclusive result. Cubence now identifies HTTP 401 with error Unauthorized, and Krill identifies HTTP 401 with success false and numeric code 401. These show an invalid Cookie. A different Cubence error or a Krill code without success false still prompts a later retry. [Validator assertions](../../tests/services/accountLogin/cookieValidation.test.ts) and the [Chromium rerun](artifacts/s3/manual-browser.log) checked both pairs and the browser checked saved values after reloading. The first run's Escape did not close the dialog. The rerun reloads between accounts. Reviewed the four feedback lines below. A hover tooltip obscures part of the input in the captures.

![cubence invalid](artifacts/s3/manual-browser/dnrRequired-consoleSavedRe-613b1-on-from-an-inconclusive-401-chromium/cubence-invalid.png)

![cubence retry](artifacts/s3/manual-browser/dnrRequired-consoleSavedRe-613b1-on-from-an-inconclusive-401-chromium/cubence-retry.png)

![krill invalid](artifacts/s3/manual-browser/dnrRequired-consoleSavedRe-613b1-on-from-an-inconclusive-401-chromium/krill-invalid.png)

![krill retry](artifacts/s3/manual-browser/dnrRequired-consoleSavedRe-613b1-on-from-an-inconclusive-401-chromium/krill-retry.png)


[Anonymous identity GETs](artifacts/s3/live.json) on December 27 timed out for Cubence and returned JSON 401 without success or code on Krill. Neither establishes the expired Cookie shape on a logged-in deployment. No authenticated live pagination, login, Firefox, Safari or hosted CI run. Recommend local review of page restarts with these live gaps explicit.

[Type check](artifacts/s3/compile2.log), [commit hook](artifacts/s3/commit.log) and [15 regression files](artifacts/s3/unit.log) passed. Reproduce the browser cases with AAH_E2E_BUILD_VARIANT set to dnr-required and `pnpm exec playwright test e2e/dnrRequired/consoleSavedRead.spec.ts e2e/dnrRequired/accountCredentialRecovery.spec.ts --project=chromium --workers=1 --timeout=155000`. The AnyRouter and eight-console scenarios passed in the [first run](artifacts/s3/browser.log). [Process records](artifacts/s3/processes.json) contain workspace, profile and UTC start for PIDs 274324, 295984, 252056 and 277564. All used pipes, exited normally and left no profile or listener. The [merge hook](artifacts/s3/merge-commit.log) also ran the repository-managed permission warning smoke test without separate PID logging.
