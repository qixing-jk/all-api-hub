# CI performance Round 5

## Target and baseline

The target is elapsed wall time until all required checks finish. Runner work is reported separately. This round starts from clean commit `6f870a7cf8` on `qixing-jk/ci-perf-round4`. The matching hosted main baseline is `5b014dd2cf56e35b013dc1f97a33e4e376913478`, GitHub E2E run [46658826585](https://github.com/qixing-jk/all-api-hub/actions/runs/46658826585), Test run [46658826665](https://github.com/qixing-jk/all-api-hub/actions/runs/46658826665), and Quality run [46658826598](https://github.com/qixing-jk/all-api-hub/actions/runs/46658826598). Hosted evidence is read-only. No workflow was dispatched.

Run/job/step data for 20 recent main and 20 PR workflow records is summarized in [critical-path.md](critical-path.md). The six raw GitHub API inputs and timing logs are under `artifacts/`.

The five comparable complete main/ordinary feature-PR check sets took 684–766 seconds from workflow trigger until their last required Test, Quality, or E2E workflow completed. Their median was 750 seconds. E2E completed last in each set. Runner work ranged 1.92–2.04 runner-hours per set, reported as work rather than elapsed time or billed cost.

## Critical path findings

The regular Chromium E2E workflow is the wall-clock bottleneck. It runs eight duration-balanced default shards with four Playwright workers each. In the matched main run, the `Run E2E smoke` steps took 354, 356, 418, 422, 477, 522, 594, and 622 seconds. Across five complete core runs, the slowest shard step took 553–627 seconds. The main fresh extension build took 15 seconds and the matrix waited about 2–3 seconds after its build dependency completed. Sampled PR runs hit the E2E extension artifact cache but queued the build job 60–70 seconds before those hits were available. Build caching cannot eliminate that queue.

Unit coverage shards took 218–375 seconds per runner, with a 291.5-second median. The six shards finish before the E2E tail in the comparable run sets. Quality completed in 82–87 seconds on these feature runs. The reports merge and E2E duration publication are downstream stages, and the retained logs show they add tens of seconds after their respective shards. Recent cache logs show pnpm, Playwright, unit transform caches, Quality incremental results, and sampled PR E2E build artifacts restoring successfully.

The retained successful main E2E artifacts show 1,058 executed expected outcomes and 15 skips across eight reports, with no unexpected or flaky outcomes. The frozen E2E duration profile describes 211 of 212 current smoke specs. The only unmeasured spec, `e2e/docScreenshotsAddAccount.spec.ts`, had no executed case in that run. It receives the existing median fallback weight in planner calculations.

## Selected optimization

The default Chromium E2E matrix now uses ten duration-balanced shards. The extension build dependency, default and permission-derived build variants, each test case, worker count, retries, deadlines, browser contexts, report generation, failure behavior, and upload/merge gates retain their prior semantics. The dnr-required and bookmarks-required variants remain unchanged. Tests now require the ten matrix shard IDs and total to agree and continue verifying that the planner includes every collected spec exactly once.

The experiment reuses the production `planSpecShard` implementation and the exact frozen profile downloaded from the matching main run. The profile assigned eight shards 1,683–1,719 seconds of summed per-spec duration weight. Ten shards receive 1,339–1,375 seconds, about a 20% lower maximum estimated shard workload. These sums are measured duration weights, not predicted runner wall time. The modeled change suggests roughly 90–130 seconds lower E2E wall time against the observed slowest shard, with setup, workers, queue delay, and test interactions as confounders. Two more jobs add setup work. The acceptance target is a lower hosted E2E tail with no added queue delay absorbing the gain. No hosted candidate run exists yet.

Other high-level candidates were screened and rejected. CI dependency caches already hit in the sampled runs. Test sharding, worker concurrency, skipped paths, and required-check semantics were left unchanged because they do not control the observed E2E tail or would weaken validation.

## Validation

| Check | Result |
| --- | --- |
| Ten-shard planner and workflow regression tests | Passed 167/167 checks across `e2eShardPlan`, scheduled E2E scheduling, CI scheduling, E2E build variants, unit report completeness, and CI performance tools. |
| Ten-shard YAML and matrix shape | Passed direct parse and assertion, with IDs 1–10 and both permission variants retained. |
| Production planner workload comparison, frozen main profile | 8 shards max/min 1,719/1,683 duration-weight seconds. 10 shards max/min 1,375/1,339. |
| Full Vitest coverage suite | Passed at two workers, 2,248 test files, 37,237 passed, two skipped, duration 1,824.12s. Global coverage is lines 98.56%, statements 97.49%, functions 98.41%, branches 93.92%. Thresholds passed. |
| Compile, lint, Chrome build, CI scripts | Passed. Results are in `artifacts/quality-results.json`. |
| Representative ten-way E2E shard execution | The longest estimated candidate shard, shard 10, ran 109 passed, one skipped, and one timed-out Sub2API recovery case with retries disabled. An isolated single-worker rerun of the same E2E file passed all three active cases with the CI retry count of one. The initial failed log and retry output are retained. |
| Commit hook | Passed lint-staged formatting, ESLint, focused Vitest tests, staged locale checks, color and typography checks, permission warning E2E, and Conventional Commit validation. |

The candidate does not remove assertions or coverage. The four-worker full coverage run first failed 15 cases, including missing configured Safari Python and resource-sensitive timeouts. The five failed files then passed 50/50 cases in a serial rerun after setting `AAH_SAFARI_TEST_PYTHON` to the configured interpreter. The final two-worker full suite passed. The first failed full-run, serial rerun, and passing complete run remain separate logs.

## Effect, risks, and remaining evidence

The estimated wall reduction is 90–130 seconds, or roughly 12–17% of the 750-second median complete-check wall time. This is a model based on hosted per-spec durations. It is not a measured hosted improvement. Actual acceptance needs a comparable hosted run on the candidate with the same frozen duration profile, complete spec inventory, cache status, runner queue times, and terminal required-check outcomes. No push or PR is authorized in this task.

Adding two runners increases simultaneous E2E job demand and about 20–40 seconds of aggregate setup work, depending on cache and runner setup. The change can be reverted by restoring the eight default shard entries and `AAH_E2E_SHARD_TOTAL: "8"`. The local commit is titled `perf(ci): balance E2E smoke across ten shards`. Nothing was pushed and no PR was opened.

## Local evidence retention

Raw workflow lists, job and step records, cache observations, frozen E2E artifacts and profile, planner scripts, simulations, and local test logs are stored under ignored `artifacts/`. All 166 files were copied to `.scratch/local-retained/ci-perf-round5/artifacts/` in the primary checkout, and every file was SHA-256 verified.
