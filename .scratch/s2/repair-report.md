# S2 local repair evidence

## Candidate

- Workspace `G:\Development_Data\WorkSpaces\orca\all-api-hub\item188-oauth-hosted-regression`
- Base candidate `74f15a20f21bd7da5812f0e8568f21f1bfa82990`, starting S2 head `16d8b870f40f165bdc725c7ff1cb62c833a2a65e`.
- Final local candidate is committed on this branch, based on S2 starting head `16d8b870f40f165bdc725c7ff1cb62c833a2a65e`. No push, PR, hosted execution, Actions trigger or main write.
- Independent findings are from coordinator message `msg_25586543dad6`, with no separate report file.

## User operation and design choice

The original operation is extension account dialog Verify and create token against the selected same-origin site tab. An interrupted `/api/user/self` read must preserve a confirmed site challenge and must not retry a read while the document is still navigating. The repair bounds the whole protection check to 3000 ms, propagates caller cancellation through guard probes and readiness, polls guards during loading, rechecks selected-tab origin after each probe, and reuses `siteChallengeError` attribution. HTTP responses and retry scope remain unchanged.

The fixture now holds a real guard reply while the document is interactive, clicks Cancel during that pending state, releases the stale reply afterward, and verifies draft, retry, request counts and storage readback. The challenge-order fixture uses recognized Cloudflare markers and runs clear-then-challenge both before and after load.

## Direct local verification

- `pnpm exec vitest run tests/services/newApiTokenBrowserFlow.test.ts tests/components/NewApiAccessTokenForm.test.tsx tests/services/siteTabRecovery.test.ts tests/services/accessTokenSiteTab.test.ts --maxWorkers=1` passed 181 tests in 19.22 s.
- `pnpm compile` passed. Commit hooks also passed staged Prettier, ESLint, 2 staged test files, i18n, color token, typography and commit message checks.
- Scoped ESLint passed for changed source, tests and scenario.
- `git diff --check` passed.
- Exact Chrome `114.0.5735.133` at `G:\Development_Data\WorkSpaces\orca\all-api-hub\tubeworm\.scratch\s1\artifacts\chrome114-official\chrome-win64\chrome.exe`.
- Minimal candidate Playwright run used one worker and retries 0. Build setup plus `reload-protection-clear-first`, `reload-protection-load-first`, and `cancel-loading` passed 4/4 in 47.1 s. Results are `.scratch/s2/chrome114-final-candidate/results.json`.
- Browser run lifecycle is `.scratch/s2/chrome114-final-candidate/browser-lifecycle.jsonl`, cleanup is `.scratch/s2/chrome114-final-candidate/cleanup.json`. Cleanup recorded zero remaining exact-browser PIDs and zero owned listening ports. Browser transport was Playwright remote-debugging-pipe with no TCP port.
- Final source hashes are `.scratch/s2/chrome114-final-candidate/tested-source-hashes.json`.
- Event and storage attachments are embedded in `results.json`. Both challenge orders record aborted self read, navigation, initial guards clear, challenge visible, same-origin retry, final draft-ready UI, and storage readback with `containsFixtureToken:false`. Cancel-loading records guard-wait-started, cancel-during-document-loading, stale-guard-released-after-cancel, retry-still-ready, successful reads, and storage readback with no fixture token.

## Reconciliation of S2 candidate attempts

- The first two challenge-order checks were run against unchanged S1 implementation and both failed, while the real-loading cancel fixture passed. The trace showed the fixture inserted only `#cf-wrapper`, which is below the Cloudflare detector threshold without a second marker. This established a fixture defect and did not support altering detection thresholds.
- The first candidate Chrome run had 6 passed and 2 failed with zero retries. Both challenge-order fixtures still showed unavailable feedback because they used that under-threshold marker. The implementation and cancellation case passed their existing browser checks.
- A following attempt had 7 failures before scenario execution because an intervening formatter edit made the E2E build stale. Its build setup passed, while scenario setup rejected the stale metadata. No browser process or listener remained afterward.
- After adding `#cf-content` as the second recognized marker, the final minimal run passed build setup and all 3 requested scenarios. It had zero retries. This is the accepted current browser evidence.
## Inherited S1 reconciliation

Retained S1 HTML reports were decoded directly using `.scratch/s2/inspect-inherited.mjs`.

- `chrome114-final` had 6 total, 5 passed and 1 failed. `reload-blocked-parser` failed because the expected generic warning was absent.
- `chrome114-final-verified` had 6 total, 5 passed and 1 failed. `reload` timed out after 61529 ms.
- `chrome114-final-verified2` had 6 total, all 6 passed with zero retries, including build setup.
- The earlier 55-unit count was report-attributed, not directly rerun in this round.

These retained outcomes are historical evidence. The direct 181-test result and direct Chrome 114 result above are current evidence.

## Evidence boundary

The `.invalid` site is a controlled extension fixture. It proves event ordering, UI state, request outcomes and storage readback. It does not establish live-site behavior or hosted browser-matrix status. Fresh independent S2 review is required.

## Browser lifecycle

The isolated Playwright-managed profile was temporary and closed after the run. No daily or shared browser was used.

## Review recommendation

The committed local candidate is ready for fresh independent S2 review. No claim is made about the hosted browser matrix or later scheduled E2E run.