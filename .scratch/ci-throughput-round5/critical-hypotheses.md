# Hosted E2E critical-path hypotheses

**First experiment:** opt only `e2e/verificationRecoveryUx.spec.ts` into `parallelizeShardableSpec({ preserveSharedProfileOrder: true })`. Its eight independent cases directly finish baseline shard 4 and also finish candidate shard 5. A replay of the recorded baseline shard schedule estimates about **8 seconds** off the tail. The 23-second gap to the next job bounds the workflow gain in that run if other jobs stay at their recorded times. Preserve all case bodies, screenshots, pending-request and Stop assertions, and fixture teardown.

## What finished last

| November 29, 2026 UTC | Baseline `46282289750` | Candidate `46283662724` |
| --- | --- | --- |
| Run creation → completion | 670 s | 675 s |
| Build job | 30 s | 23 s |
| Last default shard job | B4, 616 s, finished 16:19:07 | C2, 626 s, finished 16:33:34 |
| Longest `Run E2E smoke` step | B4, 569 s | **C8, 581 s**, finished 16:33:27. C2 ran 575 s and finished one second later. |
| Next default job completion | B2, 23 s before B4 | C8, 3 s before C2 |
| Publish durations | 14 s after a 3 s dependency gap | 16 s after a 3 s dependency gap |

B4's smoke step starts at 16:09:35 and ends at 16:19:04. The corresponding Playwright report is 567.592 s. All four configured workers are active and passing case work occupies 93.9% of the four-worker envelope, including waits. Chromium workers 4, 3, 1 and 2 finish at +522.535, +524.277, +544.364 and +567.503 s respectively. Worker 2 runs `popupSavedItems` (+331.678–498.068), `verificationFeedback` (+498.108–509.146) and `verificationRecoveryUx` (+509.236–567.503) consecutively. C2 and C8 report 574.306 and 579.381 s, with 95.7% and 97.0% passing-case occupancy.

The [round 4 report](../ci-throughput-round4/artifacts/remote-agentrouter/report.md) lists 575 s for the candidate maximum smoke step. That is the smoke step on the longest job. The [candidate raw job timeline](../ci-throughput-round4/artifacts/remote-agentrouter/candidate-run.json) gives 581 s for C8. Both runs have the same 1,059 default report identities and outcomes, with 1,044 passes, 15 expected skips including build prerequisites, and zero test retries. The restored profiles differ, so shard membership and starting conditions changed. AgentRouter moved B2 → C3, used one → three observed workers and went from 248.098 to 137.862 s of file span. Neither position was the last job. The current head `49d3938d0be29` has the baseline E2E source, including the revert of this scheduling change.

## Ranked scheduling candidates

B and C refer to the two hosted runs. Times in the schedule estimates assume the recorded case durations. For each target, keep running groups in place at the target's first start, queue remaining groups by their observed start order, and assign each queued group to the worker that becomes free first. Compare the intact target group with individual case groups in the same order. The control replays the selected shard ends within 0.35 s. This approximation omits worker startup, changed timings under contention, and changes to ordering within other already-parallel groups. It screens candidates for matched local trials.

| Spec and membership | Observed scheduling and expected effect | Fixture ownership and correctness risk |
| --- | --- | --- |
| **`verificationRecoveryUx` B4 → C5** | 8 cases on one worker in both runs, 58.267/59.003 s spans, last in both. B4 estimated **−7.7 s** once adjacent `webAiApiCheckSettings` is rescheduled. A prior hosted critical shard also ended on this file, with a smaller 7.662 s exclusive tail. | All cases import the same extension fixture that the helper configures. Each has a fresh profile, seeded state and context-local routes. Screenshot paths are case-local. Two cases hold requests open to assert the Stop path. Preserve route lifetime and verify clean teardown under concurrency. Narrowest change directly supported by repeat tail evidence. |
| `popupSavedItems` B4 → C8 | 13 cases on one worker in each, 166.390/166.538 s spans. Upstream on the B4 tail worker, with **−9.3 s** estimated there and **−0.9 s** on C8. | Per-case browser, routes, seeded storage and download paths. Cases check active tabs, same-window grouping, share download and clipboard fallback. Keep each browser journey intact and check native focus and teardown. Bigger behavioral surface than the first experiment. |
| `popupViewportLayout` B4 → C3 | 17 cases on one worker in each, 113.842/105.824 s. Runs on B4 worker 1 and indirectly affects the tail. Estimate **−7.7 s** in B4. | Per-case context, viewport, init scripts and routes. Several cases intentionally gate application startup. One changes browser tab zoom and reloads. Retain shared-profile order and verify zoom/pending-script cases. |
| `verificationUxImprovements` B6 → C8 | 2 cases on one worker in each, 49.705/27.276 s. Finishes C8. Estimate **−7.4 s** for C8 alone, while C2 still gates that run. | Context-local storage/routes and width-specific captures or case-local motion artifacts. Motion assertions sample rendering and frames, so check for contention-induced timing changes before expanding the trial. |
| `shellApiAccount` B3 → C2 and `xingyaCheckin` B5 → C2 | Shell's 3 cases are one-worker, 78.894/76.979 s. Xingya's 7 are one-worker, 29.500/56.212 s. Both run late on C2. Shell alone moves later work enough to estimate **+6.6 s**. Xingya alone leaves Shell's finish in place. Even a clean C2 improvement alone has 3 s of workflow headroom at the observed C8 finish. | Shell extends the base test with a case-owned ephemeral loopback server and cleanup. Keep native-tab/cookie routing and configure the extended `test` explicitly if implementing. Xingya uses per-context storage and routes with case-local claim state. Keep duplicate-claim and failed-response assertions. |
| `sub2apiPanelProof` B1 → C8 and `webAiApiCheckSettings` B4 → C6 | Both are one-worker in both runs. Sub2API's 5 cases occupy 138.275 s immediately upstream of the C8 tail. Estimated C8 **+5.6 s** from shifting later work. The 5 Web AI settings cases occupy 31.991 s on B4's runner-up worker. Alone, their split gives **0 s** in the replay. | Sub2API owns per-case port, mutable proof/auth state, IndexedDB and popup artifacts. Keep native page ownership and server cleanup. Web AI settings owns context-scoped preferences and selectors for real tab choices. Keep fixed-name capture output intact. |

The shared [fixture](../../e2e/fixtures/extensionTest.ts) is test-scoped and uses a new temporary Chromium profile per case and launch attempt by default. It closes the context and removes profiles in `finally`. The [helper](../../e2e/utils/parallelizeShardableSpec.ts) makes cases schedulable inside their file's assigned shard. Its shared-profile guard retains original execution order when `AAH_E2E_USER_DATA_DIR` is supplied. The [Chromium project](../../playwright.config.ts) also caps a reused profile at one worker. Neither change would add workers or alter shard membership.

Defer `newApiAccessTokenRecovery` (B4 → C2, 13 cases on four workers, 512.660/597.885 s summed work) and `textSizeSettings` (B4 → C8, 9 cases already overlapping across three workers on B4 and C8) until step timings isolate a specific cost. The previous [token loopback candidate](../e2e-throughput-round2/artifacts/sixteenth/token-recovery/report.md) reduced a measured wait but had two Chrome 114 teardown failures. [Needle](../e2e-throughput-round2/artifacts/eleventh/needle-teardown-probe-report.md) is one-worker in B2/C2, at 211.732/220.642 s; the recorded C2 queue estimates a slowdown for its split, and the earlier Chrome 114 teardown failure remains unresolved. [Financial typography](../e2e-throughput-round2/artifacts/eighteenth/typography/report.md) is one-worker in B2/C3 and its prior split increased summed work and produced a Chrome 156 startup retry and profile cleanup warning.

## Bounded local validation

Use the following read-only screen for each ranked file by setting `$target` to its exact filename stem from the table. Run once with the default mode and once with `--fully-parallel`, one file at a time, using the existing build dependency and the same warmed build. Use a distinct `PLAYWRIGHT_JSON_OUTPUT_FILE` and `--output` for each invocation. Select the same Chromium binary, keep reused-profile and opt-in capture settings empty for timings, and save the console logs alongside the JSON.

```powershell
$target = 'verificationRecoveryUx'
$env:CI = '1'
$env:AAH_E2E_SMOKE_ONLY = '1'
$env:AAH_E2E_WORKERS = '4'
$env:AAH_E2E_USER_DATA_DIR = ''
$env:AAH_VISUAL_CAPTURE_DIR = ''
$outputRoot = Join-Path ([IO.Path]::GetTempPath()) "aah-critical-$(New-Guid)"
New-Item -ItemType Directory -Path $outputRoot | Out-Null
$env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $outputRoot 'default.json'
pnpm run e2e:default "e2e/$target.spec.ts" --project=chromium --workers=4 '--reporter=line,json' --global-timeout=900000 --output (Join-Path $outputRoot 'default-results')
$env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $outputRoot 'parallel.json'
pnpm run e2e:default "e2e/$target.spec.ts" --project=chromium --workers=4 '--reporter=line,json' --global-timeout=900000 --output (Join-Path $outputRoot 'parallel-results') --fully-parallel
```

For the first experiment, apply the one-spec helper only in a later implementation task. Replay the full 25-file B4 membership on both revisions with the same frozen input, using the following command and the same reporting environment. Use at most three alternating pairs on the same machine. For a C2 or C8 experiment, change the profile path to `candidate/profile/spec-durations.json` and index to 2 or 8. Run the full shard with each spec's own scheduling mode.

```powershell
$root = '.scratch/ci-throughput-round4/artifacts/remote-agentrouter'
$specs = @(node scripts/e2e-shard-plan.mjs --index 4 --total 8 --durations "$root/baseline/profile/spec-durations.json")
if ($LASTEXITCODE -ne 0 -or $specs.Count -eq 0) { throw 'Could not replay the frozen shard' }
$sample = "shard-$(New-Guid)"
$env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $outputRoot "$sample.json"
pnpm run e2e:default @specs --project=chromium --workers=4 '--grep-invert=major pages with' '--reporter=line,json' --global-timeout=900000 --output (Join-Path $outputRoot $sample)
```

Compare exact identities and first-attempt outcomes, case overlap, shard elapsed time, summed case work, and startup/teardown warnings or leftover owned profiles. Stop if the gain is within paired variation or lost to slower adjacent work, failures or retries. Command discovery was checked on the current checkout with JSON `--list` and the workflow exclusion. Project/file/full-title sets match the raw hosted reports exactly for B4, C2 and C8 (134, 113 and 130 Chromium cases). No browser performance run was performed in this analysis.

## Retained evidence

- Current hosted pair under [`../ci-throughput-round4/artifacts/remote-agentrouter/`](../ci-throughput-round4/artifacts/remote-agentrouter/) with [baseline jobs](../ci-throughput-round4/artifacts/remote-agentrouter/baseline-run.json), [candidate jobs](../ci-throughput-round4/artifacts/remote-agentrouter/candidate-run.json), [B4 raw report](../ci-throughput-round4/artifacts/remote-agentrouter/baseline/shard-4/shard-4.json), [C2 raw report](../ci-throughput-round4/artifacts/remote-agentrouter/candidate/shard-2/shard-2.json), [C5 raw report](../ci-throughput-round4/artifacts/remote-agentrouter/candidate/shard-5/shard-5.json), [C8 raw report](../ci-throughput-round4/artifacts/remote-agentrouter/candidate/shard-8/shard-8.json), [baseline profile](../ci-throughput-round4/artifacts/remote-agentrouter/baseline/profile/spec-durations.json), and [candidate profile](../ci-throughput-round4/artifacts/remote-agentrouter/candidate/profile/spec-durations.json).
- Prior evidence under [round 2's hosted shard timeline](../e2e-throughput-round2/artifacts/fifteenth/hosted-e2e/shards.json), [round 3's matched-profile sidepanel comparison](../ci-throughput-round3/artifacts/remote-sidepanel/report.md), and [round 4's AgentRouter local comparison](../ci-throughput-round4/artifacts/agentrouter-parallel/comparison.json).
- [Hosted smoke command](../../.github/workflows/e2e-smoke.yml), [duration profile producer](../../.github/workflows/e2e-build.yml), [shard planner](../../scripts/e2e-shard-plan.mjs), and [verification recovery source](../../e2e/verificationRecoveryUx.spec.ts).
