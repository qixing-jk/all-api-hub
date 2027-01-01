# S1 OAuth hosted regression local candidate

- Base origin/main 3fbb275b948e28b3a06b8d8d4fec77bdff68a774. Candidate started at 74f15a20f21bd7da5812f0e8568f21f1bfa82990. Current local changes are uncommitted and intentionally isolated.
- Scope old Chrome 114 OAuth PageRecovery, Protection and Session cases. No PR, push, main write or hosted rerun was performed.

## Root cause

Chrome 114 can cancel the /api/user/self read while the selected site tab is navigating or its parser is blocked. The extension converted that transport interruption directly into generic AUTH_SESSION_UNAVAILABLE, so a security challenge was reported as ordinary sign-in uncertainty. The cancellation test also navigated the same tab to a pending page before clicking Cancel, which could close or replace the extension dialog target.

## Candidate behavior

NewApiAccessTokenCreation.read now performs a bounded protection/readiness recheck after a transport interruption. A confirmed challenge keeps challenge feedback. A finished same-origin tab retries one read. A tab that remains loading returns the existing unavailable-session result. Abort and HTTP refusal/challenge paths remain unchanged.

The browser fixture now records request, response, finished, failed and top-frame navigation events, plus local/session storage readback for affected cases. The legacy cancel flow no longer performs a second navigation after the interrupted read. The reload flow releases its blocked read before waiting for the subsequent read.

## Verification

- pnpm test -- tests/components/NewApiAccessTokenForm.test.tsx passed 55/55.
- pnpm compile passed.
- Targeted ESLint passed with no errors after formatting.
- git diff --check passed.
- Exact Chrome 114.0.5735.133 executable at G:/Development_Data/WorkSpaces/orca/all-api-hub/tubeworm/.scratch/s1/artifacts/chrome114-official/chrome-win64/chrome.exe.
- Local controlled run on 2027-01-02 used the repository Playwright fixture, one worker and the exact executable. Six tests passed, including reload-blocked-parser, reload-response-first-parser, reload-protection, cancel-loading and reload, plus build setup. HTML report: .scratch/s1/artifacts/chrome114-final-verified2/index.html.
- Run ended with no Chrome process using the Chrome 114 executable and no owned listener.

## Evidence boundary and remaining matrix

Controlled .invalid routes prove event ordering, final UI and storage readback for the regression harness. They do not establish live-site behavior. Chrome 114 is locally green for these six cases. Existing hosted matrix and other browser versions remain outside this round and require later hosted validation.

## Options considered

A fixture-only wait would hide the reported transport cancellation. Retrying every transport error would risk repeating an operation on a still-navigating page. The selected bounded guard check plus one retry preserves the original operation and keeps challenge, abort, HTTP refusal and still-loading page distinguishable.

## Browser lifecycle

- Work area repository checkout G:/Development_Data/WorkSpaces/orca/all-api-hub/item188-oauth-hosted-regression.
- Browser exact Chrome 114 executable above, Playwright-managed isolated context/profile.
- The run used Playwright managed temporary browser context and left no process or listener.
