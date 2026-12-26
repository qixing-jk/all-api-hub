# S1 saved account refresh review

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

The [browser scenario](../../e2e/dnrRequired/consoleSavedRead.spec.ts) triggered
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
