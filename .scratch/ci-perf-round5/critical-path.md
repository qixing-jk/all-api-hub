# Round 5 CI critical path

## Scope and comparison

- Requested target: elapsed wall time from a required-check-triggering event until the required CI checks finish. Runner work is tracked separately and is not summed as elapsed time.
- Candidate baseline: `6f870a7cf8` (`test(perf): reduce test import and render overhead`), clean at investigation start. The main workflow run on `5b014dd2cf56e35b013dc1f97a33e4e376913478` is the matching E2E baseline. The `6f870a7cf8` delta changes only the Vitest dependency optimizer and verification translation rendering. It does not change E2E workflow inputs, E2E sources, or the E2E test inventory.
- Data collected with `gh run list --limit 20 --branch main` and `gh run list --limit 20 --event pull_request`, then GitHub Actions run/job/step timing APIs and logs. The sample contains 20 main workflow runs across 4 SHAs and 20 PR workflow runs across 3 heads. The recent completed CI core on main has 4 Test, 3 E2E and 4 Quality workflow records. The PR sample has 3 Test, 3 E2E and 3 Quality records. The repeated release-PR head is a workflow-selection outlier and is not pooled with ordinary feature PRs.
- Raw lists, job/step timing records, cache-log extracts, and the main-run E2E reports are in `artifacts/`. Timing data is observed from GitHub, not estimated. Queue time is job `started_at - created_at`. Workflow elapsed time is the workflow run's `updated_at - created_at`, so overlapping jobs are not added together.

## Required-check wall time

| Event and head | Required workflow run set | Observed elapsed | Runner work | Notes |
| --- | --- | ---: | ---: | --- |
| Main `5b014dd2` | Test, Quality, E2E | 766s (12m46s) | 2.02 runner-hours | All three succeeded. E2E completed last. |
| Main `2d5c89b4` | Test, Quality, E2E | 684s (11m24s) | 1.94 runner-hours | All three succeeded. E2E completed last. |
| Main `e5829224` | Test, Quality, E2E | 712s (11m52s) | 1.97 runner-hours | E2E and Quality succeeded. Test failed, so this is not a passing acceptance run. |
| PR `c7666d78` | Test, Quality, E2E | 750s (12m30s) | 2.04 runner-hours | All three succeeded. E2E completed last. |
| PR `e246d326` | Test, Quality, E2E | 759s (12m39s) | 1.92 runner-hours | All three succeeded. E2E completed last. |
| Main `a739392e` | Test, Quality | 589s (9m49s) | 0.95 runner-hours | E2E was not triggered by its changed paths, so it is not an E2E comparison. |

The ordinary full-check E2E-completing wall times have a 750s median across the five complete main/feature-PR sets above. Their elapsed values include runner queueing and dependent build/report jobs. Runner-hours are the sum of actual job durations within one run set and describe work, not wall time or billed cost.

## Critical path and Top 5

| Rank | Observed stage | Time | Evidence and interpretation |
| ---: | --- | ---: | --- |
| 1 | E2E default shard test execution | 553–627s for the slowest shard's `Run E2E smoke` step across the five complete runs | Eight duration-balanced shards run with four Playwright workers each. In the exact main baseline, shard steps took 354, 356, 418, 422, 477, 522, 594 and 622s. The maximum shard sets E2E completion. |
| 2 | E2E workflow build-to-shards critical path | 684–766s full E2E workflow elapsed across the five complete runs | Main build job lasted 62–69s, including dependency install and a 15–17s extension build on a new source revision. PR build artifacts were cache hits and jobs lasted 23–24s after 60–70s of queue time. The eight smoke shard jobs started within 2–4s of their matrix job creation in sampled PR runs. |
| 3 | Unit-test coverage shards | 218–375s per `Run test shard with coverage` step across 36 successful/failed shard jobs; 291.5s median | Six shards, four Vitest workers each. The Test workflow completed in 563s on main `5b014dd2` and 538s / 504s on the two ordinary sampled PR heads, before the E2E workflow. It is runner-work-heavy but not the observed whole-check wall bottleneck. |
| 4 | E2E profile/report generation and report merge | 25–34s for E2E duration publication after the matrix; 26–42s for unit-test merge, 34.5s median | Both run after their producing shards. E2E report publication follows the last shard. Unit coverage merge is downstream of all six unit shards and does not delay the sampled E2E tail. |
| 5 | E2E build queue / per-job setup | PR E2E build queued 60s and 70s; E2E shard setup used 9–24s for dependency installation and generally 11–27s for Node setup | Queueing is outside the build's own runtime. Main E2E build jobs queued about 2–3s. The repeated dependency and browser caches were hits, so a cache-key redesign is not supported by this sample. |

Quality completed in 82–87s on successful comparable main/feature-PR runs, with a 28–30s median Node/pnpm setup step and individual type, lint, Knip, and translation steps mostly 4–15s. It is not on the critical path for these samples.

The main E2E report contains 1,058 non-skipped expected outcomes and 15 skips across the eight shards, with no unexpected or flaky outcomes. The current measured profile has 211 of 212 collected spec files. It leaves only `e2e/docScreenshotsAddAccount.spec.ts` unmeasured because that file produced no executed case in the sample. The remaining observed file weights pack almost perfectly by total duration for eight shards, around 1,795–1,798 seconds of aggregate test duration per shard. Actual shard wall times still ranged from 352s to 621s, reflecting worker scheduling and environment overhead that aggregate profile weights do not model.

## Cache observations

- The main E2E build did not find the source-revision-specific extension artifact cache, then completed its fresh build. Its pnpm cache was restored.
- The sampled feature PR runs restored the E2E extension artifact, the pnpm cache and the Playwright 1.64.1 browser cache. Their E2E build step itself was skipped as a cache hit. Main's first run after source changes missed the E2E artifact and performed its 15–17s build.
- The latest main Test run restored the unit timing profile, all six shard-specific Vitest transform caches, the pnpm cache and Playwright cache. No cache miss was visible in those six shards.
- Quality restored its incremental type-check and ESLint cache in the sampled runs.

## Candidate ranking and stop rule

1. Rebalance the default Chromium E2E suite from eight to ten independent duration-planned shard jobs. This directly targets the observed critical path. Using the exact main E2E reports as per-spec work estimates and the existing production shard planner, ten assignments have 1,436–1,438 seconds of total test-duration weight per shard, versus 1,795–1,798 seconds for eight. If runner and worker overhead stay comparable, this suggests roughly a 20% lower shard workload and an estimated 90–130 seconds off the observed 750s full-check median. Two additional shard setup sequences add around 30–50 runner-seconds per run. This is a workload model, not a hosted measurement. Reject or roll back the change if the next comparable hosted run's slowest default shard does not improve or if job queueing absorbs the reduction.
2. Further dependency/build caching. Rejected for this round because pnpm, Playwright, unit module and PR E2E build caches were observed hitting, and the main fresh extension build consumed only 15–17s.
3. Increase unit shard count or worker concurrency. Rejected as a critical-path optimization because Test already finishes around 3–4 minutes before E2E in comparable runs. More simultaneous runners could raise queueing and runner work without lowering the observed all-check wall time.
4. Narrow E2E or test path filters, remove scenarios, or merge required checks. Rejected because those changes alter required validation scope or semantics, which this task forbids.

No hosted workflow was dispatched. The Round 5 change can only be accepted locally as a measured-load planning improvement until a matching hosted workflow establishes actual wall-time and queue effects.
