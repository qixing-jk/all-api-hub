# CI throughput, third round

Baseline: `03024ff200db2bc35271bdf92379753f77d0a8a6` (main, 2026-11-29).
Branch: `perf/ci-throughput-round3`.
Implementation: `0bea9a38bf` (unpublished rebase of `aebfba4093`).

Recommendation: retain the two narrow test optimizations. Full remote Test
and E2E integrity acceptance is complete at `28bfaed874`. Focused gains are
corroborated remotely, while aggregate CI speedup remains unproven. Both
density-test candidates were rejected after controlled local measurements;
the original source is restored.

Continue the measured CI optimization after PR #1976 using three Orca workers.
The existing acceptance boundaries are the actual CI/runner CLI, public browser
fixtures, and original affected tests. Preserve coverage, assertions, isolation,
timeouts, retries, and complete test inventories. Current base was fetched and
is fully contained before work. Unrelated favicon and status-UI scratch remains.

Prior decisions and rejected experiments live in
`../e2e-throughput-round2/spec.md`, `../pr-ci-performance/spec.md`, and
`../ci-runner-performance/spec.md`. The baseline main Test, E2E and Quality runs
all completed successfully on attempt 1. Their timings are recorded below;
they establish baseline observations, not candidate acceptance.

## Work and acceptance

| Surface | Result | Evidence |
| --- | --- | --- |
| Workflow critical path, setup and reports | No configuration retained; 135 workflow and 49 CLI guards pass | Actual Actions steps, six real-blob merge replays and rejected alternatives in workflow report |
| Browser test searches | Same original 24 accounts, 72 layout checks and 280 assertion contracts; four alternating pairs pass | E2E report and original/candidate traces |
| OAuth cancellation deadline | All 128 original cases and 258 matchers retained; three alternating pairs pass | Unit report and matcher/case audit |
| Integrated review and local commit | Reviewed both diffs; compile and all normal commit-hook checks pass | Implementation commit above; focused worker evidence reused |

Behavior changes use failing-first tests at the established boundaries. Pure
test refactors retain the original assertions and are measured before and after.
No dependency replacement, broad product change, dropped tests, weakened gate,
or claimed aggregate speedup without corresponding evidence. Workers leave Git
index/commits to the coordinator. No new push, PR or remote workflow dispatch is
part of this initial local implementation round.

Generated worker briefs, receipts and evidence remain in ignored `artifacts/`
through review. Retain only useful decisions and validation gaps in Git. The
sections below consolidate acceptance and remaining questions.

## Unit worker acceptance

Coordinator review accepts the eight-line test-only change in
`tests/services/browserOAuth/browserOAuth.test.ts`. Its stalled-content
cancellation case advances the existing three-second cleanup deadline with the
existing fake-clock mechanism, checks that the window stays open at 2,999ms,
and retains cancellation, one-close and no-late-navigation assertions. It also
requires zero pending timers; existing teardown restores real timers.

Three locked, alternating before/after pairs pass all 128 original cases. CLI
median falls from 6.026s to 3.077s; the changed case falls from 3.052s to 0.052s.
The AST audit preserves all 258 original matcher expressions and adds two.
ESLint and scoped diff checks pass. Coordinator inspected the actual diff,
production cleanup deadline, teardown and audit; no validation gap requires
repeating the same focused suite before the normal commit hook.

This measures a local file only. Full-suite coverage, hosted CI and aggregate
CI speedup are not established. A KiloCode helper experiment preserved its
58 cases but had inconsistent timing, so it was restored byte-exactly.
The detailed report and raw inputs remain local for review at
[artifacts/unit/report.md](artifacts/unit/report.md).

## E2E worker acceptance

Coordinator review accepts the test-order change in
`e2e/balanceOfficialComparison.spec.ts`. Grouping the existing desktop/mobile
geometry checks by account halves repeated searches from 96 to 48. All 24
accounts still receive the original monetary/detail assertions and all 72
geometry checks at 1440/390/320px; the capture loop is unchanged. Source review
confirms unchanged geometry expressions, thresholds, retries and timeout.

Four locked alternating pairs pass the identical original Chromium case and
build dependency without retries or cleanup warnings. CLI median falls from
30.408s to 22.522s; case median falls from 26.991s to 19.270s. The original and
candidate diagnostic trace runs also pass. Trace audit retains all 280 original
assertion contracts and records 24 added visibility assertions. ESLint,
Prettier and scoped diff checks pass. This reuses a validated build whose input
hash matches current product inputs; it is not a new product build.

The first candidate trace was slower overall, and two measurement samples
observed unrelated test/build process overlap. Those results remain retained.
A fourth pair with no matching process at either sampled start reproduces the
gain (30.109s to 22.407s). These observations establish focused local benefit,
not aggregate hosted CI savings. No new Firefox/Safari/Chrome114 validation is
needed for this Chromium-only test-order change. Detailed evidence remains in
[artifacts/e2e/report.md](artifacts/e2e/report.md).

## Workflow investigation and rejected candidate

Completed baseline main runs:

| Workflow | Wall seconds | Summed executed-job seconds |
| --- | ---: | ---: |
| [Test](https://github.com/qixing-jk/all-api-hub/actions/runs/46261422028) | 552 | 2344 |
| [E2E](https://github.com/qixing-jk/all-api-hub/actions/runs/46261421986) | 724 | 4737 |
| [Quality](https://github.com/qixing-jk/all-api-hub/actions/runs/46261422000) | 120 | 117 |

E2E dominates this sample: default shard 3/6 test steps take 556/570s, compared
with at most 34s queue and 16s final duration publication. Test's report merge
job takes 103s, including 29s setup, 5s completeness/duration extraction and 34s
official Vitest merge. Existing caches, frozen profiles, expected-file checks,
coverage/JUnit uploads and failure semantics remain intact. Current-main logs
retain existing warnings; successful workflow status is not a warning-free or
complete test-identity audit.

The workflow worker replayed the same six real blobs (323,971,982 bytes) through
six official Vitest merges using a locked alternating sequence. Increasing
Node's semi-space only for merging changed the CLI median from 29.916s to
29.746s (0.57%), with overlapping warm ranges. All complete coverage, LCOV and
timestamp-normalized JUnit hashes match, but the benefit is too small and
inconsistent to retain a setting. No workflow or CI-script change is kept.
The 135 workflow checks and 49 report/browser CLI guards pass.

Further workflow tuning first needs a CPU profile attributing the official
merge's cost using the retained six blobs. Any candidate must preserve report
hashes, failure exits and thresholds, beat matched warm medians, then receive
Ubuntu validation. Removing frozen-profile correctness, dropping reports,
adding shards or changing dependency caching lacks evidence of net benefit.
These rejected alternatives and the reproducible profiling input are retained
in [artifacts/workflow/report.md](artifacts/workflow/report.md).

## Completion and evidence limits

The final code consists of the two test-only changes, committed with normal
hooks. `pnpm compile` passes. Pre-commit formats/lints both changed files and
reruns the affected OAuth test file; all applicable gates and commitlint pass.
No product, fixture, browser permission, dependency or workflow behavior changes.
There is no new rendered UI, so screenshots are not an acceptance requirement.
Existing focused repeated runs cover both independent changed surfaces; no
additional full-suite execution is claimed. No push, PR or new Actions dispatch
was performed. Whole hosted CI improvement requires a future current-head run
and matched baseline comparison.

Preserve this spec and the scoped artifact ignore rule in Git. Keep worker
briefs/receipts, original/candidate snapshots, logs, traces, downloaded blobs
and merge outputs local under `artifacts/` through review. This records both
useful evidence and rejected experiments; no task-owned file is deleted.
Unrelated scratch and the original empty Git index are preserved. The work
adds no durable agent rule: bounded clock control and grouping repeated fixture
searches are already documented, and regression assertions belong in tests.

## Remote acceptance continuation

The user's active goal now requires continued CI optimization judged by remote
results, and authorizes remote experiments as needed. Local measurements and
code analysis screen candidates; they are not final performance acceptance.
The initial local-only publication boundary above is superseded for this phase.
Push the experimental branch and use manual Actions runs; no PR is requested.

Fresh main advanced to `96c7f0759acfecf0edd39ee93881f49e3799ab3a`, adding only
review documentation/configuration. Review policy was read, with no runtime,
dependency or test contract migration. The two unpublished commits were
rebased, preserving their patch content exactly (`git range-diff` reports both
equal). Recovery ref: `recovery/ci-round3-before-refresh`. The original measured
baseline stays fixed; current-main is an additional remote comparison base.

Remote baseline ref: `perf/ci-round3-baseline-20261129` at that exact main SHA.
Run full Test and E2E on baseline and candidate, compare original case inventory,
assertions/outcomes, warnings/retries and source-identical coverage, then report
case, step, job, queue, summed-runner and whole-workflow timings separately.
Use the same explicit timing key and Node version for Test. E2E has no exact-key
dispatch input: collect and compare its frozen profiles and actual memberships
before attributing any whole-run difference. Cache/runners remain uncontrolled
unless their recorded evidence establishes otherwise. Candidate remote results
and subsequent critical-path experiments are pending.

The first remote comparison is running at candidate `28bfaed874` and baseline
`96c7f0759a`: Test baseline/candidate runs `46264284307`/`46264286964`, E2E
baseline/candidate runs `46264289682`/`46264292308`. Both branches were pushed
with normal pre-push compile/Knip checks. Three fresh workers own the two remote
audits and the next E2E critical-path candidate. Fresh actual CLI inventories
for unit files and all five browser groups are frozen to the tested head in
`artifacts/remote-inventory/`, before any next-candidate source edits.

## Merge CPU attribution

The coordinator executed the previously proposed official-merge CPU profile
against the same six preserved blobs, holding the shared benchmark mutex.
Node 24.22.2 / Vitest 5.1.0 completed in 30.984s with every coverage, LCOV and
timestamp-normalized JUnit hash equal to the prior replay. Profiling overhead
means this sample is attribution evidence, not a before/after benchmark.

Sampled self time attributes 12.376s to Vitest's bundled flatted parser module,
including 10.246s in its parse function and 1.966s boxing string values. GC uses
2.860s; Istanbul coverage merging uses 2.125s. The inspected installed
`readBlobs` implementation calls its bundled parser directly. The project's
existing faster decoder already serves its completeness/duration utility;
it does not replace the official merge's private parser. Avoid another heap
setting, dependency patch or custom loader without a supported integration
and measured net benefit. E2E remains the observed full-CI critical path.
Detailed profile, command, raw outputs and reproducible analysis remain at
`artifacts/merge-profile/analysis.json`, with the driver at
`artifacts/profile-merge.ps1`. No dependency or runtime code was modified.

## First remote Test acceptance

Both fixed Test runs pass on attempt 1: baseline
[46264284307](https://github.com/qixing-jk/all-api-hub/actions/runs/46264284307)
at `96c7f0759a` and candidate
[46264286964](https://github.com/qixing-jk/all-api-hub/actions/runs/46264286964)
at `28bfaed874`. All 2,226 files and 36,702 original cases have identical
identities, outcomes and six-shard memberships. There are 36,700 single passes,
two unchanged skips, no retries/repeats and 82 passing CLI guards per run.
All 3,575 source files are byte-identical. The complete sets of covered points
match across 256,395 Istanbul identities and 249,020 LCOV identities; merged
counts equal the sum of all six blobs. Thresholds, reports and both Codecov
uploads pass. Downstream Codecov processing is outside this run audit.

| Remote measurement | Baseline seconds | Candidate seconds |
| --- | ---: | ---: |
| OAuth stalled-content cancellation case | 3.054450 | 0.052401 |
| OAuth file, 128 original cases | 5.116701 | 2.058261 |
| Six test steps, summed | 1752 | 1965 |
| Executed jobs, summed | 2166 | 2353 |
| Workflow elapsed | 558 | 535 |

The three-second focused saving is consistent with advancing the existing
deadline. OAuth's shard is not the critical path in either run, so it cannot
explain the whole-run reduction. Five of six CPU model pairs differ despite
matching Node, worker count, frozen timing profile and compiled-cache keys.
Runner work increases, and four comparison workflows overlap. No aggregate
speedup is inferred. All 45 normalized warning-header occurrences match;
the original logs remain retained without hiding expected warnings.

The independent worker audit and raw artifacts are retained at
[artifacts/remote-unit/report.md](artifacts/remote-unit/report.md). The
coordinator reviewed its final report and identity, coverage, profile and timing
outputs. This is an independent evidence audit, not the requested later
cold-start S2 review of the retained branch.

## First remote E2E acceptance

Baseline [46264289682](https://github.com/qixing-jk/all-api-hub/actions/runs/46264289682)
and candidate [46264292308](https://github.com/qixing-jk/all-api-hub/actions/runs/46264292308)
pass at the same respective SHAs above, attempt 1. The worker's 34 final
acceptance gates pass. Each revision preserves all 1,085 original browser cases:
1,078 pass and seven retain their original skips. Detailed reports establish
1,069 single passes and seven skips; the nine permission cases retain
command/count/log evidence without downloadable per-case attempt records.
There are no test retries, fixture startup retries, missing/duplicate cases,
global errors or browser profile/context cleanup warnings. Both frozen-profile
hashes and all eight actual memberships match; every shard consumes its run's
single frozen artifact. Original monetary/detail and geometry expressions
are unchanged, supported by source review, the local trace audit and actual
remote execution. Successful hosted runs do not retain per-assertion traces.

| Remote measurement | Baseline seconds | Candidate seconds |
| --- | ---: | ---: |
| Balance comparison case/spec | 96.306 | 77.503 |
| Shard 6 test step | 566 | 548 |
| All eight default test steps, summed | 3690 | 3563 |
| All 13 executed jobs, summed | 4643 | 4571 |
| Workflow elapsed | 821 | 1048 |

The changed case's shard matches Node, CPU model, four logical CPUs, reported
memory and four workers across this pair. Its 18.803s reduction corroborates
the focused local benefit. Six of ten other comparable capacity records have
different CPU models. Default candidate jobs wait 265–397s after the build,
against baseline 2–225s; overlapping baseline/candidate Test and E2E dispatches
induced competition for slots. Whole workflow improvement is therefore not
established. Subsequent remote comparisons should avoid this self-induced
overlap when whole elapsed time is the acceptance metric.

Both runs retain 31 Node deprecation warnings; baseline Firefox also has two
file-handle/descriptor warnings. No warning was hidden or repaired by this
test optimization. Detailed gates, per-job timelines, profiles, original
reports, warnings and the initial audit-only spec-owner correction remain in
[artifacts/remote-e2e/report.md](artifacts/remote-e2e/report.md).

## Current handoff boundary

The completed remote comparison supports preserving implementation `0bea9a38bf`
at published tested head `28bfaed874`. Later commits change this evidence spec
only. No PR or merge is requested. Independent cold-start S2 review has not
run; coordinator review and independent remote integrity audits are complete.
The broader ongoing goal needs another critical-path optimization pass and
less-contended remote elapsed-time evidence before an aggregate claim.

The tail worker completed and rejected both `e2e/densitySettings.spec.ts`
navigation experiments. The conservative variant retained each density's fresh
navigation and the final persistence reload, using the existing navigation
helper only for intervening list routes. Three alternating full-file pairs
gave these CLI times, including the existing build dependency:

| Pair | Original seconds | Conservative candidate seconds |
| --- | ---: | ---: |
| 1 | 71.514 | 68.033 |
| 2 | 66.007 | 66.848 |
| 3 | 67.304 | 65.775 |

The median changed from **67.304 to 66.848 seconds**, a **0.455-second / 0.68%**
reduction using unrounded measurements. Ranges overlap and pair 2 is slower.
The broader route-reuse variant took **66.482 seconds** and also failed to
reproduce the initial traced gain. One original sample observed another
Playwright process at startup; that contamination evidence remains retained.
Neither variant justified a retained patch or remote trial.

All three viewport identities, all 24 original assertion expressions in order,
205 traced assertions, and every recorded geometry value across matched pairs
were preserved. All 23 browser executions and nine build executions passed on
their first attempt, without test/fixture retries or cleanup warnings. Existing
Node warnings remain in the logs. The worker restored the density source, and
the coordinator verified its Git blob matches published head `28bfaed874`:
`ae3cca16c26481fe7d42bcddbf5cf18c2692729e`. There is no density diff or staged
source change. Commands, source variants, traces and detailed results remain
at [artifacts/tail/report.md](artifacts/tail/report.md).

Orchestrator owns the independent cold-start S2 review and the decision on
shipping or another critical-path experiment. The strongest next investigation
target is `e2e/sidepanelUserFlows.spec.ts`, especially the late virtualization
and explicit-reordering case: 25.713 seconds in the newer baseline's shard 6,
whose final approximately 17 seconds are sidepanel work. This is an untested
candidate, not an established optimization. No further experiment, push, PR or
merge was started during this final relay. Preserve all original evidence and
unrelated favicon/status-UI scratch.
