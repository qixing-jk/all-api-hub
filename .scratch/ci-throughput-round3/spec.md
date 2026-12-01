# CI throughput, third round

Baseline: `03024ff200db2bc35271bdf92379753f77d0a8a6` (main, 2026-11-29).
Branch: `perf/ci-throughput-round3`.
Retained implementation: `0bea9a38bf` (rebased from `aebfba4093`).
Provisional sidepanel candidate: `46ddc98d290eae96adfd1bcab3a2a4bb89eb2f85`.

Recommendation: retain the two narrow test optimizations. Full remote Test
and E2E integrity acceptance is complete at `28bfaed874`. Focused gains are
corroborated remotely, while aggregate CI speedup remains unproven. Both
density-test candidates were rejected after controlled local measurements;
the original source is restored. A later sidepanel scheduling candidate passes
local screening, but its serial remote E2E run fails a density case and does
not establish aggregate improvement. Independent remote audit confirms only
the sidepanel file gain. Failure diagnosis establishes a loading-state failure
and retry budget exhaustion, but no root cause; a bounded diagnostic capture
is being prepared before the branch decision. Do not treat this candidate as
accepted.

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

## Sidepanel scheduling and serial remote continuation

The owner continued the objective until remote gains are sufficient or no new
high-value opportunities remain. Orchestrator retains the independent S2
review and PR shipping decision. This pass continues through fresh workers and
serialized remote comparisons; it does not open a PR.

The sidepanel experiment adds the existing
`parallelizeShardableSpec({ preserveSharedProfileOrder: true })` helper to
`e2e/sidepanelUserFlows.spec.ts`. Its 12 independent cases can share the four
workers already available to a CI shard. Reused profiles retain file order and
the existing project worker cap. Each ordinary case still owns its browser,
storage, routes and resources; the sponsor fixture uses its own ephemeral port
and closes the server in `finally`. All 48 original matcher expressions and
every other source statement are unchanged, including virtualization, last-row
visibility, all 80 reorder controls and the parameterized sponsor journeys.

The original virtualization trace attributes only about 13ms to click
actionability waiting, so no click/wait shortcut was attempted. The retained
candidate changes scheduling instead. The complete-file command preserves its
build dependency and requests four workers for both versions:

| Pair | Original CLI seconds | Candidate CLI seconds |
| --- | ---: | ---: |
| 1 | 47.781 | 22.331 |
| 2 | 78.370 | 22.018 |
| 3 | 48.232 | 23.326 |

Median CLI time is **48.232 to 22.331 seconds (53.70%)**. Original pair 2 observed
another Playwright process; original pair 1 ended alongside compilation/Vitest,
and candidate pair 1 observed compilation and later other test processes. All
samples remain retained. Pair 3 has clear process snapshots at both endpoints
and improves from 48.232 to 23.326 seconds (51.64%); these snapshots do not
establish continuous machine isolation. The result does not depend on the
inflated second original sample. Candidate case-work sums are 58.068–72.255
seconds, compared with 44.543 seconds for original pair 3: a faster isolated
file does not establish reduced runner work. A
single-worker sanity pair passes at 46.294/48.634 seconds and provides no
single-worker performance claim.

Normal runner discovery and all eight complete-file executions retain the same
12 browser identities exactly once, including the three `sponsorTest` cases.
Across these runs and two diagnostic traces, 98 browser executions and ten
build executions pass on their first attempt. Both traces preserve the same
top-level assertions, initial eight rendered rows, visible final account and
80 drag controls. Raw trace matcher counts are 10/11 because the candidate
poll initially observes zero rows before observing eight; the original poll
immediately observes eight. This normal polling difference is retained, not
treated as a missing assertion or a test retry. All sampled temporary profiles
are cleaned up. The shared-profile exclusivity guard, scoped ESLint/Prettier
and coordinator's normal pre-push compile/Knip pass; existing Node color
warnings and the Knip artifact-ignore hint remain disclosed.

The measured build input hash matches the reusable default artifact:
`96ff16973904cf15dd52751e157a400fdcd9a771c8f690c10c46b4200d446741`.
Its build metadata records the older producing commit `2fbf600dcb`; matching
inputs establish valid reuse rather than a new-build claim. Raw local evidence
is retained in [artifacts/sidepanel/report.md](artifacts/sidepanel/report.md), with `summary.json`,
`source-audit.json`, `integrity.json` and the original failure of a diagnostic
that incorrectly required equal raw poll counts.

The prior remote timeline places this file last on shard 6, with
17.414/17.097 seconds remaining after its next latest worker. The
virtualization case occurs earlier in the file; sponsor journeys form its
literal tail. Advancing the file could remove that idle tail, while scheduling
and contention can change other durations. Prior whole-workflow completion
also depends on queued shards. These observations justify measurement, not an
aggregate speedup claim.

Fresh baseline ref `perf/ci-sidepanel-baseline-20261129` points to original main
`96c7f0759a`; full E2E [46269578481](https://github.com/qixing-jk/all-api-hub/actions/runs/46269578481)
started at 2026-11-29 13:50:30 UTC and completed successfully on attempt 1.
Candidate ref `perf/ci-sidepanel-candidate-20261129` points to `46ddc98d29`;
full E2E [46270660461](https://github.com/qixing-jk/all-api-hub/actions/runs/46270660461)
started at 14:02:50 UTC after the baseline finished and completed with failure
on attempt 1. Both runs restore the same frozen duration-profile bytes, SHA-256
`97fdf33e2f02586d7b320b5aaa41abd58b6f45d89ea1621930f49e143db6748a`.
No exact-profile dispatch input exists. The completed independent audit
confirms all eight actual memberships match, the build and dependency/browser
caches match, and all original inventories are preserved. Its final
[report](artifacts/remote-sidepanel/report.md) retains every attempt and failed
acceptance gate; green sidepanel results do not waive the density failure.

| Observed serial-run metric | Baseline seconds | Candidate seconds |
| --- | ---: | ---: |
| Whole workflow | 640 | 788 |
| Last test-job completion from workflow creation | 623 | 642 |
| Summed executed job time | 4235 | 4856 |
| Duration-publisher queue after dependencies | 3 | 129 |
| Sidepanel file span | 82.659 | 48.542 |
| Sidepanel summed case time | 82.491 | 134.825 |

Sidepanel file span improves by 41.274%, while its cumulative case work rises
63.442%. Whole-workflow elapsed and cumulative job time increase, and the
candidate fails. Queue and runner differences prevent attributing the entire
delta to source. This pair does not pass remote acceptance, and no rerun has
replaced the failure evidence. Prior full Test/E2E acceptance remains evidence
for earlier head `28bfaed874`, not a green result for this candidate.

The detailed candidate inventory contains 1,076 identities: 1,068 passes,
seven expected skips and one failed identity. The failure is the 320px case in
`densitySettings.spec.ts`. Its initial attempt cannot find the Density bookmark
row; its automatic retry reaches the Default-radio assertion but exhausts the
overall 180-second test deadline. These are separate observations whose causes
are still being diagnosed. The original main, candidate and working density
test all have blob `ae3cca16c26481fe7d42bcddbf5cf18c2692729e`; source equality
alone does not establish runtime independence. Nine permission cases retain
the previously disclosed command/count/log evidence limitation.

Original failures, screenshots, retry trace, reports and timing inputs remain
local under `artifacts/remote-sidepanel/`. Independent read-only density failure
diagnosis is complete at `artifacts/density-failure/`. The
coordinator's interim checked facts are retained at
[artifacts/coordinator-remote-result.md](artifacts/coordinator-remote-result.md).
No timeout, assertion, inventory or retry policy has been weakened.

Only one of ten comparable runner CPU models matches across the pair. The
changed sidepanel and balance files run on shard 6, independently from the
failed density case on shard 4. Sidepanel's final single-worker tail falls
from 19.247 to 4.850 seconds, but other shard-6 work finishes later and that
job increases from 488 to 557 seconds. Baseline tests finish on shard 1;
candidate tests finish on shard 2, three seconds after the failed shard.
Thirteen unrelated workflows with 50 executed job intervals overlap the
candidate and none overlap the baseline. That overlap and the publisher's
129-second queue are observations, not proof of physical-host contention or
which unrelated workflow caused a delay. No cost or aggregate gain is claimed.

## Original mobile verification attribution

The fresh original-source investigation of the profile/account mobile settings
cases found no substantial safe optimization. One locked trace pass and one
untraced pass execute the actual Chromium CLI, build dependency and both cases
without retries, skips or new profile residue. CLI wall is 28.972/21.034
seconds; the two case sums are 22.884/17.869 seconds. This ordered two-run
comparison diagnoses overhead and is not a causal performance estimate.

Each original trace executes 210 assertion events, 44 clicks, 80 bounding-box
calls and 17 viewport changes, including the real sheet entry/exit and draft
persistence journeys. Geometry occupies only 0.696/0.820 seconds per case;
all header bounding boxes occupy 0.277/0.320 seconds. Four redundant same-state
reads total only 0.039/0.043 seconds. These small local ceilings do not justify
changing shared geometry code or removing meaningful interactions. Successful
first CI attempts already omit traces, so turning off this diagnostic trace
offers no first-attempt CI improvement. The optional API-key draft branch is
not exercised by these two fixtures and is explicitly excluded from the claim.

Both target sources, shared helpers and build inputs remain unchanged. The
coordinator accepts the negative investigation and stops this owner. A future
header-snapshot experiment needs hosted evidence of material RPC cost and
complete profile/account/webpage consumer acceptance, including shadow DOM;
the local profile does not provide that justification. Retain original traces,
source/build manifests, consumer inventory and exact commands locally at
[artifacts/verification-tail/report.md](artifacts/verification-tail/report.md).
No implementation or remote run was added for this investigation.

## Density failure diagnosis and bounded next capture

The independent [density diagnosis](artifacts/density-failure/report.md) finds
no established storage race or radio defect. The original attempt successfully
displayed the bookmark at default density. During the compact-density revisit,
its screenshot shows the options loading spinner and no settled empty state.
First-attempt trace, storage mutation history, pending-route markers and browser
errors are absent, so the remaining readiness condition cannot be identified.

The retry completes all twelve row checks, which take 70.266 seconds; twenty
navigation/reload calls take another 42.887 seconds. The persisted Comfortable
assertion completes at 180.117 seconds, and teardown begins at 180.147 seconds.
Focus, ArrowLeft and the Default assertion then execute during teardown; this
does not demonstrate an independently failing keyboard contract. Later Compact
and Reset assertions are not reached. Neither deadline nor retry is changed.

Both changed E2E files run in another job, with separate per-test profiles;
there is no direct shared-context path to density. Among 111 matched passing
non-density cases on shard 4, 104 are slower in the candidate, with median ratio
1.222. Different CPU models and additional retry tracing confound attribution;
the observed slowdown does not identify a product defect.

The next authorized step is one diagnostic capture of the original boundary,
with first-attempt tracing and bounded ID-only storage, navigation and pending
state observations installed before seeding. Preserve original identities,
assertions, viewports, navigation, deadlines, retries and four-worker shard
scope. First validate a passing local smoke and a controlled negative check
that demonstrates pre-teardown capture while preserving the failed assertion.
Then run one complete hosted E2E invocation on a fresh experimental ref; a
passing diagnostic is still inconclusive about the original failure. This is
reliability investigation, not accepted throughput work.

Temporary instrumentation is being prepared in the separate Orca child
`G:/Development_Data/WorkSpaces/orca/all-api-hub/ci-density-capture`, based on
`032f599cd1`; it must remain outside this retained performance branch. Parent
owns review and remote dispatch; the child cannot push or open a PR. The
preparation spec and all supporting reports remain local under
`artifacts/density-capture/` and the child's corresponding artifact directory.
The original performance baseline and failed run remain unchanged.

## Nightly checkout optimization remote acceptance

The retained candidate is commit `75a15c45ec` and the baseline parent is `8165022876`. The candidate removes the nightly producer checkout refresh, makes the root action checkout shallow, and makes Safari asset checkout shallow. The producer target checkout stays `fetch-depth: 0` because changelog generation needs semver tag history.

| Hosted run | Workflow ref | Result | Whole run | Producer job | Safari job | Executed job work |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `46314698295` | baseline tag at `8165022876` | success | 243s | 164s | 64s | 232s |
| `46314407885` | candidate `75a15c45ec` | success | 174s | 124s | 33s | 161s |
| `46315154234` | candidate `75a15c45ec` repeat | success | 186s | 135s | 35s | 175s |

Both candidate runs completed the package, nightly release, Safari upload, usage-note refresh and final nightly-tag steps. The candidate producer checkout steps were 5s plus 18s in both runs, while the baseline measured 24s plus 21s and also ran the redundant refresh step. Safari checkout was 6s and 5s for candidate versus 31s for baseline.

Across the two candidate runs, whole-run elapsed time was 174s and 186s versus 243s for the baseline. Executed job work was 161s and 175s versus 232s. The comparison still contains runner scheduling and cache variation. Safari queue-from-run was 140s and 150s for candidate versus 178s for baseline, and package-extension time was 87s and 102s versus 103s. These observations support a checkout and fetch-work reduction, while the exact wall-time saving should be treated as a range rather than attributed entirely to the YAML change.

The candidate is retained and pushed on `perf/ci-throughput-round3`. The temporary baseline tag `ci-nightly-baseline-20261130` was deleted after both comparisons.

## Unit report-output audit

The unit workflow audit retained the existing six-shard, frozen-profile, blob-completeness, coverage/JUnit and Codecov contract. Five successful hosted Test runs showed the profile job at 4-9s, merge at 81-106s and six shard work dominated by test execution. A same-shard local replay with the real profile and blob reporter rejected the only report candidate: `default` reporter took 297.30s with a 277,146-byte log, while `dot` took 601.56s with a 208,654-byte log. File identities, test states, coverage entries and official merge outputs matched, but the smaller log doubled replay time and both runs retained the same four host-only Python failures. No workflow change is retained.

Evidence and raw replay outputs remain in the unit audit worktree artifact directory. The remote runs used for this audit are earlier successful heads, so no new hosted Test run is claimed for this negative result.

## Browser compatibility matrix scheduling candidate

The browser compatibility matrix candidate is commit `68a5193da7`. It reduces
the eight-version Chrome matrix from three shards and 24 test jobs to two shards
and 16 test jobs. The duration-balanced planner and the workflow both use the
same frozen profile. The candidate keeps the 1,051 Chromium cases across 209
spec files exactly once. Shard 1 contains 105 specs and shard 2 contains 104,
with no duplicate or missing spec. The candidate logs agree with the planner,
and the complete list contains 1,052 total collected tests including the build
setup entry.

Baseline run
`46318263160` at `539f3ab7dd` used three shards. It completed with five failed
test jobs, 24 compatibility jobs, 37,794 seconds of executed job work and about
3,227 seconds of workflow elapsed time. Four compatibility jobs waited behind
the 20-job concurrency cap. The longest compatibility job took about 1,940
seconds.

Candidate run
`46323378967` at `68a5193da7` used two shards. It completed with six failed
test jobs, 16 compatibility jobs, 36,585 seconds of executed job work and about
2,846 seconds of workflow elapsed time. No comparable four-job cap queue was
observed. The longest compatibility job took about 2,808 seconds.

The observed workflow elapsed time fell about 11.8 percent and executed job
work fell about 3.2 percent. The change also removes eight jobs and avoids the
long queue tail. A two-shard job carries more work, so the candidate timeouts
were raised to 50 minutes globally, 55 minutes per step and 65 minutes per job.
The hosted result supports a scheduling and runner-work improvement at this
scope, with runner and cache variation retained in the comparison.

Failure identities overlap for the recurring `midcodeAccountIntegration.spec.ts:296`
timeout and `refableOnboarding.spec.ts:26` refresh-count assertion. Baseline
also reported the flaky `autoCheckinNativePageFallback.spec.ts:962` case.
Candidate reported that case as passing, and added one double-failing
`relayForAccountParity.spec.ts:20` assertion on Chrome 120 where the row height
was 96 instead of 80. The new assertion failure keeps the candidate's
stability conclusion inconclusive pending the same-configuration repeat run
`46328916203`. The original logs and the identity audit remain in
`browser-baseline-failed.log`, `browser-candidate-failed.log` and
`browser-failure-audit.txt`.

The same-configuration repeat `46328916203` completed at the same candidate
head with six failed test jobs. Its failures were the recurring Midcode timeout
on Chrome 114, 116, 120 and 122 and the recurring Refable refresh-count
assertion on Chrome 114 and 116. The candidate-only RelayFor failure did not
recur, and the baseline-only auto-check-in failure also did not recur. This
classifies the RelayFor difference as an observed flaky distribution change,
while the repeated failures remain pre-existing reliability noise.

The repeat used 16 compatibility jobs, about 2,925 seconds of workflow elapsed
time and 39,013 seconds of executed job work. The first candidate used about
2,846 and 36,585 seconds. Both candidate attempts avoided the baseline's
four-job concurrency queue. The repeat's higher runner work shows that the
wall-time gain is primarily a scheduling and queue-tail observation, not a
stable reduction in per-case execution. The two-shard configuration is retained
for its observed hosted wall-time improvement, with the recurring test failures
and runner-work variance kept explicit.

Repeat failure logs and job timings remain in `browser-repeat-failed.log` and
`browser-repeat-jobs.json`.

## Build-and-publish target checkout candidate

The build-and-publish candidate is commit `5b0d8ca765`, which changes the three
target source checkouts from full history to `fetch-depth: 1`. The root checkout
remains full depth because it resolves the release tag and source ref. Package,
browser publish and Safari preparation only consume the target tree and its
`HEAD` revision after ref resolution.

The matched hosted runs used `ref=v4.12.0`, `dry_run=true` and disabled store
submission inputs. Baseline tag `ci-build-baseline-20261130` ran as
`46335182036` at `68a5193da7`. Candidate run `46336361241` ran at
`5b0d8ca765`. Both completed the package, Safari, browser, release-artifact and
dry-run paths successfully.

| Hosted measurement | Baseline | Candidate |
| --- | ---: | ---: |
| Workflow elapsed | 361s | 211s |
| Executed job work | 322s | 255s |
| Build job | 198s | 159s |
| Browser publish job | 56s | 45s |
| Safari release job | 60s | 43s |
| Build target checkout | 17s | 5s |
| Browser target checkout | 18s | 5s |
| Safari target checkout | 29s | 6s |

The candidate reduced the observed workflow span by 150 seconds and executed
job work by 67 seconds. Target checkout time fell by 48 seconds across the
three consumers. The run includes hosted runner and cache variation, so the
exact whole-workflow difference is an observed range. The target tree and
artifact consumers passed their existing local and hosted validation, and the
candidate is retained.

Raw job timing records remain in `build-baseline-jobs.json` and
`build-candidate-jobs.json`. The temporary baseline tag was deleted after the
matched pair completed.

## Additional scheduled workflow audits

The scheduled E2E smoke workflow has eight duration-balanced default shards.
The latest clean run `46316003386` completed in about 673 seconds with shard
durations from 439 to 627 seconds. A separate run spent 2,076 seconds waiting
to publish the duration profile because the hosted runner cap was saturated.
Moving that publication into the test jobs would change artifact aggregation
and failure semantics, so no workflow change was retained.

The real-site workflow has independent provider jobs with separate credentials
and cleanup boundaries. Run `46334371382` completed in about 784 seconds while
matrix jobs waited 221 to 579 seconds. A less-contended run completed in about
360 seconds with 26 to 106 seconds of queue time. Combining provider jobs would
serialize independent work and increase setup and failure-isolation complexity.
Quality remains a single shared-setup job with incremental compile and lint
caches. Splitting it would repeat 24 to 29 seconds of setup and increase runner
work. These audits produced no low-risk candidate worth a hosted matched pair.

The raw scheduled and real-site timing records remain in the local scratch
reports under `.scratch/ci-throughput-round3/`.

## Docs check shallow checkout candidate

The docs workflow runs documentation tests, link checks and the VuePress build.
Local execution passed all ten docs tests, validated 159 Markdown files and
built 160 pages. The build also uses Git history for page dates and contributors.

For hosted validation, a temporary branch added a manual dispatch entry so the
existing pull-request workflow could run without opening a PR. Baseline run
`46355880889` used the original full checkout. Candidate run `46359208573`
used the same inputs with `fetch-depth: 1`. Both runs succeeded.

| Hosted measurement | Baseline | Candidate |
| --- | ---: | ---: |
| Workflow elapsed | 47s | 34s |
| Executed job work | 42s | 29s |
| Checkout step | 16s | 4s |

The candidate reduced the observed workflow span by 13 seconds and runner work
by 13 seconds. The temporary dispatch entry and branch were deleted after the
matched pair. Commit `3b9202bb00` initially retained the shallow checkout change.

The deploy-docs workflow uses the same VuePress build. Its normal hosted run
`46305401864` spent 18 seconds in
checkout inside a 56-second job. A temporary branch enabled the action's
`dry-run` input for matched validation. Baseline run `46373203503` completed in
62 seconds with 56 seconds of job work. Candidate run `46382789225` completed
in 39 seconds with 34 seconds of job work, and checkout fell from 20 to 5
seconds. Both dry-run deployments and builds succeeded. Commit `9b2e60c40d`
initially retained the shallow checkout change. The dry-run branch was deleted
after the comparison.

Both workflows now use full history again. In a two-commit fixture, the locked
VuePress Git plugin attributed an unchanged page to the unrelated tip commit
with a depth-one checkout. A full checkout restored the page's original commit
and author. The timings above describe the rejected shallow-checkout candidates.
