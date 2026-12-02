# CI performance round 4: test internals

Status: validated locally; ready for owner review.

This round removes real polling/debounce delays from three test files and avoids four redundant Git configuration subprocesses per validation-hook fixture. All existing scenarios and assertions remain. The measured result is local test throughput; hosted workflow time and runner-cost improvement are unverified.

## Comparison identity

- Baseline: `2d5c89b49cf09be9c713b49bd8b0eb6046deffc5`, matching fetched `origin/main` at task start on 2026-12-01.
- Candidate: the commit containing this spec on `qixing-jk/ci-perf-round4`; exact tested file hashes are retained in [summary.json](artifacts/summary.json).
- Environment: Windows, Node 24.22.2, pnpm 12.6.0, Vitest 5.1.0, 24 logical CPUs and approximately 32 GiB RAM. Existing dependencies and transform cache were retained. No cache reset, worker-isolation change, test exclusions, retry changes or workflow changes.
- Scope: four test files; production code, test inventories, repository coverage thresholds and actual script subprocess checks are preserved. No push, PR or candidate workflow dispatch.

## Retained changes and controlled measurements

Each comparison runs the original and candidate tests in this same worktree with one Vitest worker. No other task benchmark or heavy validation ran concurrently with these controlled trials. Ordinary host activity was not controlled. Values below are local process elapsed seconds unless labelled as summed case time.

| Change | Baseline | Candidate | Interpretation |
| --- | --- | --- | --- |
| Three timer-focused files, no coverage | 16.538, 16.442; median **16.490s** | 4.372, 4.439; median **4.406s** | **73.3%** lower elapsed time for the same 68 cases |
| Same timer files with scoped source coverage | 17.282s | 4.792s | Same case outcomes and source coverage maps/hit sets; one pair only |
| Validation-hook fixtures | 37.527, 36.043; median **36.785s** | 27.891, 27.092; median **27.491s** | **25.3%** lower elapsed time for the same 45 cases |

The timer experiment used baseline/candidate/candidate/baseline/baseline/candidate order; only its first pair enabled coverage. The hook experiment used baseline/candidate/candidate/baseline order. Do not combine coverage and noncoverage medians. These runs are warm iterative screening, not a cold-cache or hosted comparison.

| Test owner | Cases | Median baseline case time | Median candidate case time | Preserved behavior |
| --- | ---: | ---: | ---: | --- |
| [turnstileGuard.test.ts](../../tests/entrypoints/content/messageHandlers/utils/turnstileGuard.test.ts) | 29 | 8994ms | 78ms | Late widget mounting, token results, minimum timeout, pre-trigger selection/throttling and retry/reset behavior |
| [turnstileUserAssist.test.ts](../../tests/entrypoints/content/messageHandlers/utils/turnstileUserAssist.test.ts) | 28 | 2435ms | 171ms | Successful assistance, declined assistance, page-token read failure and rejected assistance |
| [useVerificationResultHistorySummaries.test.tsx](../../tests/hooks/verification/useVerificationResultHistorySummaries.test.tsx) | 11 | 1191ms | 268ms | Storage reload, burst coalescing, subscription lifecycle and unmount cancellation |
| [validationHooks.test.ts](../../tests/scripts/validationHooks.test.ts) | 45 | 36030ms | 26749ms | Actual isolated repositories, commits, staged/push classifications, gate invocation, partial/open stdin and exit propagation |

Turnstile cases advance bounded fake time through the real polling and pre-trigger code, then await their original result assertions. The timeout case additionally checks that the promise is unresolved at 499ms and settles at 500ms. The final boundary assertion was added after the timing trials and passed final focused acceptance; it strengthens coverage without changing the optimization mechanism.

History tests fake only the debounce interval, retain React `act`, and return to real timers before Testing Library's asynchronous assertions. The burst case checks one load at 199ms and the second at 200ms. Unmount still advances through the original 300ms observation interval. Timer-count assertions detect leaked work, and teardown restores real timers on failure.

Hook fixtures still run `git init`, preserve the resulting platform-specific configuration and create fresh repositories per scenario. One file append writes the same fixture identity, autocrlf override and quoted absolute disabled-hook path that four `git config` processes previously wrote. Real commits, script executions and cleanup remain per scenario.

Evidence: [timer trial results](artifacts/clock-comparison/results.json), [hook trial results](artifacts/hooks-comparison/results.json), [coverage integrity](artifacts/clock-comparison/integrity.json), [final focused report](artifacts/final-focused/tests.json). Original files, exact runner scripts, logs and coverage JSON are retained alongside these results.

## Integrity and acceptance

All 113 focused case names and outcomes match the original inventory. Manual diff review confirms original assertions remain; new assertions check timer cleanup and timing boundaries. Scoped coverage comparison normalizes execution counts to hit/miss and compares statement, function and branch maps and hit sets exactly. The scoped comparison sets CLI thresholds to zero only because a subset cannot meet repository-wide thresholds; the repository configuration is unchanged, and the final full covered run uses its normal thresholds.

| Outcome / check | Evidence | Result |
| --- | --- | --- |
| All four modified test files | `node .scratch/ci-perf-round4-internals/artifacts/validate.mjs focused` | 113/113 passed, 29.080s process / 28.62s runner |
| Minimum Turnstile timeout remains enforced | [mutation result](artifacts/mutation-minimum-timeout/tests.json) | Lowering production minimum to 100ms made the existing timeout case fail at its new 499ms boundary check; source restored byte-for-byte |
| Unmount cancellation remains enforced | [mutation result](artifacts/mutation-unmount-cancellation/tests.json) | Removing production cleanup made the original call-count assertion fail; source restored byte-for-byte |
| Complete test suite and normal coverage gates | [full run log](artifacts/final-full/run.log) | 2248 files passed; 37201 cases passed and two existing skips; 1406.81s runner / 1410.598s process |
| Full inventory versus baseline, including skips | [summary](artifacts/summary.json) | All 37203 case identities match; the only outcome changes are the 12 Python-prerequisite failures becoming passes |
| Type checking | [quality results](artifacts/quality/results.json) | Passed, 47.176s |
| Lint plus color-token and typography checks | [lint log](artifacts/quality/lint.log) | Passed, 118.860s; zero errors and 30 warnings in unchanged files |
| Chrome MV3 production build | [build log](artifacts/quality/build.log) | Passed, 15.002s process / 14.0s WXT |
| CI tooling checks | [tooling log](artifacts/quality/test-ci-scripts.log) | 82/82 passed, 15.125s |
| Formatting and diff checks | `pnpm exec prettier --check` on the four test files; `git diff --check` | Passed |

Full coverage is 97.49% statements, 93.91% branches, 98.41% functions and 98.56% lines, exceeding the unchanged 85/80/85/85 thresholds. The two unchanged skips are the opt-in real-browser cases in `tests/scripts/visualCapture.test.ts`. The normal staged-validation and commit-message hooks execute during the task commit; their output is retained in `artifacts/commit.log`.

Recommendation: retain the four test-only improvements. Local correctness and performance acceptance is complete; a hosted performance claim still needs a matched candidate run, which was outside this task's publication authorization.

Full-suite command:

```powershell
$env:AAH_SAFARI_TEST_PYTHON = '<installed Python 3 executable>'
pnpm exec vitest run --maxWorkers=4 --coverage --coverage.reporter=json-summary --coverage.reporter=json --coverage.reportsDirectory=.scratch/ci-perf-round4-internals/artifacts/final-full/coverage --reporter=default --reporter=json --reporter=blob --outputFile.json=.scratch/ci-perf-round4-internals/artifacts/final-full/tests.json --outputFile.blob=.scratch/ci-perf-round4-internals/artifacts/final-full/tests.blob.json
pnpm compile
pnpm lint
pnpm build
pnpm test:ci:scripts
```

The exploratory unmodified-test baseline ran all 2248 files / 37203 cases: 37189 passed, 12 failed and two existing skips, in 1339.69s runner / 1341.41s process time. All failures were the local Python prerequisite in `safariActivation.test.ts` and `safariNativeCookieTooling.test.ts`: child processes resolved `python3` to the Windows Store alias. Setting the existing `AAH_SAFARI_TEST_PYTHON` override to the installed Python 3.11.9 executable passed both suites (19/19). The original failure log is retained in [baseline](artifacts/baseline/test.log), with the successful prerequisite rerun in [python-prerequisite.log](artifacts/python-prerequisite.log).

The baseline was exploratory and overlapped brief profiling/candidate screening. Final full acceptance also overlaps separate quality checks and enables coverage, so its elapsed time must not be compared with this baseline as a causal speedup. Only the controlled trials above support speed claims. No new E2E run is required for these test-only edits; retrieved current-main E2E reports are diagnostic inputs, not candidate acceptance.

## Bottleneck profile and decisions

Current-main hosted reports were retrieved read-only for the same baseline SHA. Queue/dependency time, overlapping job work and workflow wall time remain distinct.

| Workflow / profile | Observed cost | Decision |
| --- | --- | --- |
| [E2E 46641192997](https://github.com/qixing-jk/all-api-hub/actions/runs/46641192997) | 11m24s workflow wall; default shard 2 is critical at 595s job / 553s smoke step; build step 17s | The current hosted bottleneck is E2E. Preserve existing shared build and duration-balanced scheduling. |
| [Unit tests 46641193181](https://github.com/qixing-jk/all-api-hub/actions/runs/46641193181) | 8m58s workflow wall; longest test step 366s; merge step 34s; imports account for about 52% of runner work | Improve real waits and fixtures where isolated evidence supports it; avoid attributing these savings to whole-workflow wall time. |
| [Quality 46641192792](https://github.com/qixing-jk/all-api-hub/actions/runs/46641192792) | 120s job; typecheck 36s, lint 12s, i18n extraction 15s and status 12s | Native TypeScript and lint caching already exist; preserve the documented single-checker memory policy. |
| [Nightly 46641192775](https://github.com/qixing-jk/all-api-hub/actions/runs/46641192775) | Packaging step 105s | Browser packaging is required output; no measured safe reduction was established. |
| Local full-suite phase breakdown | imports 56%, tests 17%, setup 11%, environment 11%, transform 5% | Import graphs remain the larger unit-test opportunity. Existing setup reduction experiments already failed integrity/benefit screening. |

Hosted E2E per-file sums distinguish worker work from overlapping file span: `newApiTokenCreation.spec.ts` used 616.374s case work across 178.587s span, `newApiAccessTokenRecovery.spec.ts` 468.622s / 172.205s, and `verificationTools.spec.ts` 455.583s / 144.125s. These files already parallelize their independent scenarios. Inspected long waits include deliberate race, load and negative-path observations; deleting or shortening them would weaken coverage.

The heaviest hosted UI test files include `ApiCheckModalHost.probesAndProfiles.test.tsx` (59.691s), `AccountDialog.test.tsx` (55.182s), and `VerifyApiDialog.test.tsx` (40.132s). A real Node CPU profile of the 49-case modal suite showed React rendering/commit and element construction costs, not a simple removable sleep. No render mocks, removed interaction, production-mode React switch or speculative global import/setup change was retained. The profile is retained for a future change that can preserve the actual integration boundary.

Do not repeat the previously rejected AgentRouter scheduling experiment on the basis of its local file-span gain: [round 4](../ci-throughput-round4/spec.md) records a slower hosted aggregate and profile/membership drift. Likewise, [runner performance](../ci-runner-performance/spec.md) records prior global setup experiments, and [dependency audit](../dependency-audit/benefit-review.md) explains the typechecker memory constraint. Those current repository records were checked before selecting this round's narrower hypotheses.

The next useful larger experiment would need a measured import/render owner, a concrete way to preserve integration coverage, and identical case/coverage checks. A hosted gain claim would additionally require an authorized baseline/candidate comparison with frozen duration profiles and memberships. Neither follows from the local timer/fixture results alone.

## Evidence retention

This spec belongs in Git because it records measured decisions, rejected alternatives and the conditions required for a future hosted claim. Raw reports, original failures, CPU profiles, baseline copies, comparison runners and source hashes remain local under `artifacts/`. Before handoff they are copied and hash-verified under the primary checkout's ignored `.scratch/local-retained/ci-perf-round4-internals/` so review evidence survives worktree removal. Generated dependencies, build output and caches stay with this worktree.
