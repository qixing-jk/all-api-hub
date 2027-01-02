# S1 Chrome 116 first-failure diagnostic candidate

## Outcome

Local diagnostic candidate only. Independent fresh S2 is required before any hosted execution. No hosted run, push, Actions dispatch, PR, merge or main modification was performed.

The first-attempt trace was absent because the reviewed configuration uses Playwright's `on-first-retry` policy. That policy records retry 1. The compatibility upload already includes both `test-results/` and `playwright-report/`, with an unconditional upload step. No evidence supports an upload-path repair.

The runtime cause of the original Chrome 116 failure remains unproven. This candidate preserves evidence needed to distinguish failures during tab creation, hint arming, URL update, runtime response, content-script acknowledgement and worker lifecycle. A passing traced attempt would not establish a repair of the original flake.

## Identity and source evidence

- Required and observed initial HEAD was 909e15786d51fcf1fb0914aa130c95cda3621913. The initial worktree and index were clean.
- The feature branch is qixing-jk/item188-chrome116-first-failure-diagnostics. The explicit fixed base was preserved without a branch refresh.
- The retained review was read from G:/Development_Data/WorkSpaces/orca/all-api-hub/item188-timeout-telemetry/.scratch/s4-telemetry-53285643390/s4-chrome116-first-attempt-review.md.
- The retained review identifies run 53285643390, Chrome 116.0.5845.96, shard 1, and test telemetry ID fd45b07c886b7a8c. Its two retained trace copies have the same SHA-256 and both record retry 1. First-attempt screenshots and error context show OPEN_FAILED without the expected recopy control.
- Locally inspected owners include playwright.config.ts, e2e/fixtures/extensionTest.ts, e2e/checkInFeedback.spec.ts, .github/workflows/e2e-browser-compat.yml, scripts/ci-e2e-telemetry.ts, scripts/ci-e2e-telemetry-reporter.ts, src/services/checkin/feedback/githubTab.ts, src/entrypoints/background/runtimeMessages.ts and src/features/CheckInFeedback/useFeedbackSubmission.ts.
- The original test explicitly keeps the second GitHub document pending. The original first-attempt network and background sequence cannot be reconstructed from a passed retry trace. No local product repair is claimed.

## Selected design

The candidate changes only the E2E extension fixture and adds a diagnostic helper with focused regression tests. Product sources, the original test body and assertions, Playwright configuration, workflow and reporters remain unchanged.

| Alternative | Evidence and decision |
| --- | --- |
| Correct an upload path or artifact name | Existing upload covers the actual output roots. The configured trace policy explains the absence. No workflow repair is justified. |
| Enable tracing globally or add a scoped worker trace override | Adds recording beyond the failed case or can split Playwright worker pools. Existing e2e/README.md documents that risk. Not selected. |
| Manually record only the target's first attempt | Selected. Runs after extension readiness and before the test body. Stops before context teardown. Retains the ZIP only after an unexpected failure. |
| Add product logging or alter runtime handlers | Not selected. The fixture injects probes into the existing page and service-worker API boundaries. Product code and message responses stay unchanged. |

Recording activates only for the exact 1100px zh-CN check-in feedback test in checkInFeedback.spec.ts, project chromium, CI telemetry Chrome 116 and shard 1. Real-site runs and reused profiles are excluded from diagnostic capture. These are instrumentation gates only. They introduce no restrictions on the tested product or original suite execution.

First-attempt tracing is manual. Automatic on-first-retry tracing remains unchanged and exclusively owns the retry trace. No test.use trace override, new worker pool, reporter replacement, timeout adjustment or additional attempt is introduced.

## Artifacts and reporting

| Attempt | Original output directory | Diagnostic evidence |
| --- | --- | --- |
| First attempt | Playwright's ordinary test output directory | first-attempt-trace.zip after unexpected failure and first-attempt-handoff.jsonl |
| Retry 1 | Playwright's ordinary directory ending in -retry1 | Existing native trace.zip and retry-1-handoff.jsonl |

Every path is derived from TestInfo.outputDir, so the existing --output=test-results/compatibility setting and Playwright's per-attempt directories remain authoritative. The manual ZIP uses attachment name trace so Playwright recognizes it as an openable trace. Attempt identity remains in the physical filename, directory and report attempt. Handoff files are separately attached under their attempt-specific names. The existing upload includes all these files without modification.

Handoff events include tab create/update begin, resolution and rejection, hint alarm creation, hint session writes, tab update/removal, runtime open requests and responses, content hint delivery and acknowledgement, worker attachment/closure and page creation. Each record carries retry and worker identity. Unexpected diagnostic setup or trace failures are recorded with fixed names and do not replace the original assertion or runtime result.

## Privacy and semantic preservation

The browser-side probe emits only fixed stage/phase names, numeric IDs and timestamps, selected booleans and fixed error classifications. It never emits URLs, query strings, request bodies, hints, reports, feedback text, account objects, response payloads or error messages/stacks. The Node collector independently selects allowed fields and enum values before retention. Only marked diagnostic console entries are considered.

Runtime observations return the original Promise object, result object, synchronous return or thrown error. The passive background message listener returns undefined and does not claim the response channel. No sender or payload data is copied to the event stream. Bounded asynchronous writes reuse the reviewed telemetry writer, including its existing queue and flush bounds.

Normal Playwright trace snapshots and network capture apply to the existing synthetic test. This task did not record real account sessions or credentials. The synthetic browser regression deliberately supplies private-marker payloads and proves that the handoff JSONL excludes them.

## Acceptance and limitations

| Requirement | Evidence |
| --- | --- |
| Trace and retry artifacts stay distinct | Focused regression creates separate first/retry output directories, retains the first ZIP, preserves an existing native retry ZIP and checks both handoff names. |
| HTML report can recognize the first trace | Regression verifies attachment name trace with the first-attempt physical filename. Installed Playwright source recognizes that attachment name. |
| Runtime redaction and API semantics | Regression supplies account, URL, report, response and error secrets, checks only allowed event values survive, and checks Promise/result/throw identity and the passive listener's return. |
| Page and worker wiring | Real local Chromium regression executes serialized probes in a page and a web service worker, collects both scopes and writes a valid ZIP. Browser APIs are synthetic. |
| Worker closure and failure recovery | Controlled event-emitter test checks worker closure retention and listener cleanup. Trace-stop rejection leaves handoff evidence available and does not replace the test result. |
| Scope and recording overhead | Tests cover other Chrome/shard/test, telemetry disabled, local execution, real-site and reused-profile exclusions. The selected target still incurs tracing/probe overhead. |
| Original execution contract | Review confirms unchanged eight-version/two-shard matrix, 16 compatibility cells, two-worker default, 4200000 ms deadline, CI retry 1, fail-on-flaky-tests and reporter list. Coverage and performance thresholds are untouched. |

No Chrome 116 reproduction, original full extension workflow, performance comparison, hosted matrix, uploader execution or hosted report inspection was performed. The local browser check proves instrumentation plumbing with synthetic APIs in the installed bundled Chromium. It does not establish Chrome 116 behavior or reproduce the original OPEN_FAILED transition.

Tracing and API observation can change timing and service-worker lifetime. Worker reinjection after a restart is best effort and records installation failure when unavailable. Abrupt runner termination can still prevent trace finalization or artifact upload. Bounded telemetry may drop records under sustained backpressure and emits the existing overflow summary. These are diagnostic limits, not product fixes.

The next permitted review step is independent S2 against the exact candidate HEAD. Any hosted run requires the separate post-S2 authorization path. Do not publish this branch as a functional fix.

## Local evidence

The adjacent red/green logs retain failing behavior checks before each implementation slice. focused-final.log records the focused suite. Compile, lint and commit-hook results and final parent/head identities are recorded below after completion. The exact committed patch is retained beside this report as candidate.patch.

This work reused the existing bounded telemetry writer and existing guidance about trace worker pools. No new cross-task instruction or memory update qualified. Keep this worktree and its task-local evidence through S2. No evidence was copied into or changed in main.
