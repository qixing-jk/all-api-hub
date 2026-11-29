# E2E throughput, second round

Baseline: merged main `fb66c34006e76f262b867190295967c6f0b1690b` (2026-11-28).
Branch: `perf/e2e-throughput-round2`. Preserve unrelated favicon scratch.
Tested batch-write implementation: `078aa27187a66a992e9a2543df8fdb2355c43633`.
Latest fully tested candidate: `3fd5eead50`, containing main `d725e32c38`
through a normal merge. Fixed original branch baseline remains above; individual
iteration baselines and their exact validation are recorded below. The whole-branch
Scout/finish review records the current completed local and hosted acceptance.
Earlier results describe their recorded revisions and do not replace current
checks.
Previous round: ../pr-ci-performance/spec.md and its retained PR 1960 evidence.

Whole-branch Scout/finish review (2026-11-29):
`artifacts/scout-finish/review.md` is the current reviewer entry point, with the
complete original 87-file inventory plus three direct Scout owners (90 files
in the final branch delta), six-dimension candidate ledger, preserved contracts
and final validation. The cleanup shares browser-local day setup and bounded
test-clock advances, types native-balance scenario phases and route mocks, and
reuses scheduling/capture primitives without changing existing policies or test
identities. Original focused unit cases pass 173/173 before and after; the fresh
Chrome build and all 27 affected financial browser cases pass without retries.
Published history, earlier rejected candidates and unresolved failures remain
retained. Exact implementation Test/E2E and all fourteen strict audit commands
pass; evidence and final publication details are in the same local review entry.

Goal: lower PR feedback latency and eliminate proven internal waiting defects
with small, measured changes. Keep coverage, isolation, assertions, deadlines and
retry policy. Existing agreed seams remain actual CI/runner CLI, public browser
fixtures and implicated original E2E workflows. Local experiments precede any
remote comparison. Prior authorization for an experimental branch and Actions
comparisons remains available; this request does not ask for another PR yet.

## Current review scope

Current scope: whole-branch behavior-preserving Scout and finish, including the
new main free-model filter and MidCode contracts. Cleanup is committed as
`d61f232f5f`; the normal main merge is `3fd5eead50`. Both independent reviews and
the final six-dimension scan find no blocking issue or further qualifying local
cleanup. Only unpublished Scout corrections were folded; published history remains.

[Test 46256142316](https://github.com/qixing-jk/all-api-hub/actions/runs/46256142316)
and [E2E 46256146175](https://github.com/qixing-jk/all-api-hub/actions/runs/46256146175)
pass at exact `3fd5eead50`, attempt 1. Test audits 2,225 files, 36,694 explicit
single passes and two original skips. All 3,575 source records and 249,020
source-identical coverage identities are preserved. The measured old-main to
new-main delta exactly explains 262 additions and one replaced ControlPanel title;
Scout changes no case identity. All six shards use one frozen profile and all
coverage/JUnit uploads complete.

E2E selects 1,085 identities: default 1,051, Firefox 23, performance two, DNR six
and bookmarks three. All 1,078 passes and seven original skips are accounted for.
Detailed reports prove 1,069 single passes; nine permission cases retain only
command/count/log evidence. Seven new MidCode cases and one free-filter case
exactly explain the main additions. All eight memberships and profile publication
match; no retry, omission, duplicate or cleanup warning appears in this run.

Latest Test wall/jobs are 520/2,157 seconds and E2E 732/4,628 seconds. Wall times
fall while summed job times rise versus round22; changed queues, hardware,
source and timing weights prevent any aggregate speedup claim. CTFile hosted
HTTP403 and earlier browser startup/retry/EBUSY evidence remain unresolved.
Firefox evidence is HTTP/native scope only. This session ran local Chrome and
hosted Chrome/Firefox; unchanged prior Safari and Chrome114 evidence is reused.
Full reports: `artifacts/scout-finish/hosted-unit/report.md` and
`artifacts/scout-finish/hosted-e2e/report.md`. Normal branch pushes are authorized;
no PR is created. The final evidence-only follow-up reuses the validated code tree.

Previous round-22 investigation: merged `792f4afb85`, containing then-current main
`7489e922f9` (Loxo) and its preceding Firefox session repair. A fresh fetch before
commit confirms zero commits behind main. Firefox startup and later online
requests exposed external catalog access; the bounded fixture repair now passes
all 23 Firefox cases and strict observed HTTP-response gates locally. Chrome and
Chrome 114 integration checks also pass. Final integrated
[Test46252039950](https://github.com/qixing-jk/all-api-hub/actions/runs/46252039950)
and [E2E46252043217](https://github.com/qixing-jk/all-api-hub/actions/runs/46252043217)
both pass all seven respective strict gates at `de72aad8bc`. Test closes
round21's changelog coverage gap; its original failed evidence remains below.
All36435 unit and1077 E2E identities are accounted for. Retain the HTTP-observation
scope and nine permission cases' log/count evidence limit. Neither workflow's
whole elapsed time improves in this run; these results establish correctness
and isolation without claiming aggregate CI savings. Full current evidence:
`artifacts/twentysecond/hosted-unit/report.md` and
`artifacts/twentysecond/hosted-e2e/report.md`.

Previous investigated implementation: `e981e7b989` (nineteenth section). Its scoped
network-isolation and test-clock changes pass local/Chrome114 checks and focused
hosted cases. Full Actions finish, but strict acceptance does not pass: two
existing E2E cases require retries and one existing asynchronous callback loses
incidental coverage. These failures and bounded unreproduced diagnostics are
retained below. Do not promote this head to clean acceptance or claim overall
CI savings. That round's failed acceptance is not superseded retroactively.

Previous eighteenth-round acceptance: Test [46234094520](https://github.com/qixing-jk/all-api-hub/actions/runs/46234094520)
and E2E [46234097910](https://github.com/qixing-jk/all-api-hub/actions/runs/46234097910)
both pass at `a376a0352e`. The scoped Anthropic pagination fixture removes an
accidental external model request; the same case's CLI median improves
10.230s to 7.438s, with all 385 original assertions retained and one new model
discovery assertion. Real-site failure screenshots now survive a passing retry,
and ordinary E2E records capacity and command timing. Test has 35990 passes
and two original skips across 2197 files, adding exactly six guard cases.
All prior test identities and covered points remain. E2E has 1065 passes and
seven original skips; default/Firefox/performance detailed reports prove single
attempts, while nine permission cases retain command/count/log evidence only.
All eight default memberships match one frozen profile. Whole E2E wall falls
684s to 649s while summed job time rises 4351s to 4871s; these hosted observations
do not prove aggregate savings. The typography parallel candidate is restored
after a launch timeout/retry/EBUSY despite faster local medians. See the eighteenth
section and linked local artifacts for complete evidence and unresolved limits.

Previous round's acceptance follows for continuity:

Previous accepted E2E result: [46230575343](https://github.com/qixing-jk/all-api-hub/actions/runs/46230575343)
on `02e0a08456` accounts for all 1040 current default cases: 1033 first-pass,
seven unchanged skips, no omissions/duplicates or retries. Firefox 21,
performance two, DNR six and bookmarks three also pass. Complete Test
`46230571720` on the same head passes 2197 files, 35984 cases and two existing skips,
each passing case with one explicit zero-retry attempt and complete six-shard
coverage/uploads. All 3511 source paths and 245284 coverage identities remain,
without loss of any previously covered point. Round twelve adds
precise native detection fixtures, opt-in Xingya capture and shared popup/sidepanel
shell readiness. Round thirteen adds bounded unit clock advances, the remaining
network fixtures, a reproduced old-Chrome screenshot repair and browser-local
daily financial fixtures. Round fourteen adds measured import/export scheduling,
eight bounded test-clock advances and three exact fixture responses; local and
complete hosted results are below. Round fifteen activates the settings tab
before input, schedules isolated financial-display cases concurrently and fixes
remaining accidental network probes, including a development-fixture metadata
leak. Full Test/E2E and opt-in captures pass; overall E2E wall increases 687s to
722s despite the two focused groups improving. Round sixteen applies reduced
motion only to density geometry tests: three-run local CLI median falls
56.430s to 47.493s, and hosted summed work falls 376.982s to 296.925s.
Complete E2E wall falls 722s to 632s, including a 35s build-cache difference;
the whole reduction is observational, not attributable solely to this setting.
The token recovery fixture candidate saves 8.66% locally but is restored to
the original after two unexplained Chrome 114 teardown failures. Round seventeen
schedules three isolated Sub2API recovery cases concurrently (local CLI median
50.115s to 33.661s, summed work +6.68%) and removes mechanical time/input waits
from two unit tests (complete-file CLI median 24.911s to 21.806s). All original
assertions remain, plus a pre-expiry boundary check. Exact-head Test/E2E pass,
but whole E2E wall rises 632s to 684s despite aggregate job time falling
4643s to 4351s; do not claim an overall latency improvement. Original unit identities
and business assertions remain. Needle parallelism is rejected after a Chrome 114
teardown timeout; restoring its original scheduling and a separate traced
probe pass, but do not prove that failure fixed. The preceding round's recorder
cache remains 2298627 bytes versus 293180595 bytes, with its distinct 114/stable
hosted evidence retained below. See the seventeenth section for current acceptance,
rejected experiments and limits; earlier results remain historical.

The branch now includes grouped financial searches, isolated performance on the
short permission job, parallel scheduling for isolated native-check-in,
account-session, needle-settings, check-in feedback, text-size, native-balance
and account-editor-outline cases, opt-in review screenshots, a two-file
financial suite, eight smoke shards and correct collecting-spec attribution for
helper-defined tests' duration weights. Shared browser fixtures also serve local
announcement/LDOH responses, and AIMLAPI screenshots use per-test output paths.
The account-editor animation sampler now resets its delivery budget at the
requested modal state so slow React work cannot consume the animation wait.
Key-management cleanup no longer waits 5s for an absent optional secret dialog,
and managed-channel submission waits for closure without first timing out on a
transient disabled frame. Slow-response checks start at the actual create request.
Assertions, browser/profile isolation,
deadlines, failure screenshots and retry policy remain intact. The current
iteration adds one atomic account batch API and uses it for financial fixtures;
development-fixture metadata isolation is also repaired in round fifteen. Other
production changes come from merged main. Local repeated financial,
needle-settings and text-size measurements support the scheduling changes; screenshot-only
measurements show reduced artifacts without a demonstrated wall-time gain.

Seventh-round result: [E2E 46184838418](https://github.com/qixing-jk/all-api-hub/actions/runs/46184838418)
on `078aa27187` passes with all 1,030 expected identities: 1,023 first-attempt
passes, seven unchanged skips, no duplicates/missing files or fixture retries.
The 130-account matrix passes once with the slow-write regression retained.
[Test 46184841722](https://github.com/qixing-jk/all-api-hub/actions/runs/46184841722)
passes 2,194 files / 35,899 tests, two skipped, with complete six-shard reports
and coverage upload. Creation median improves 2.53 to 0.37s locally; whole-CI
speed improvement is not established. Hosted runner allocation delays dominate
this run (47m03s wall, 76m19s executed jobs).

The user's expanded scope now includes real-site, browser compatibility, Safari
and the other CI workflows. All eight Chrome versions and their daily cadence
are retained after tracing their original selection and compatibility history.
Real-site setup reuses the existing verified Chromium action. Its full hosted
comparison cuts aggregate browser preparation from 282 to 124s across 20 jobs;
18 targets pass, OneHub remains seven skips without credentials, and hosted CTFile fails
with an authentication/HTTP 403 response. The main control subsequently passes;
the same branch also fails after reverting the setup change. This remains an
unresolved failure, not clean whole-workflow acceptance.
See seventh acceptance and eighth investigation below for evidence and limits.

Previous [E2E run 46180858089](https://github.com/qixing-jk/all-api-hub/actions/runs/46180858089)
completes successfully in **10m57s**, with all 1,030 expected identities accounted
for: 1,022 first-attempt passes, seven unchanged skips and one native financial
state-fixture case that passes only on retry. There are no fixture startup retries.
Firefox 21, DNR 6, bookmarks 3 and isolated performance 2 also pass once. The
workflow is **not clean performance acceptance** because of this retry. Both
newly parallel files pass once remotely and 51/51 in three local repetitions
without test/fixture retries. Same-build local wall time falls from 90.80 to
33.54s for native balances and 62.78 to 24.83s for account editor outline.
Cumulative work rises locally, so the measured benefit is feedback latency.
Hosted spans are 82.455s and 46.271s, versus historical 284.100s and 218.723s.
Changed main code, duration profiles, allocation and runners prevent attributing
the whole-workflow 85s reduction or 376 fewer job seconds solely to scheduling.
The prior tour case passes once this run; its intermittent cause remains open.
See sixth acceptance for evidence and stability limits.
The first eight-shard experiment exposed a 10s protocol-to-tags popover timeout;
it was reproduced locally (1/20 failures), repaired with focus/unmount readiness
assertions, then passed 20/20 repeats, the full controls file and final CI.
Relevant scheduling and fixture checks pass 137/137. New offline public-fixture
regressions fail before the fix and pass afterwards, including scenario override
precedence in pages and service workers. Compile, ESLint, Knip and implementation
commit/push gates pass.

| Hosted revision | Whole workflow | Aggregate executed job time | Default test / fixture retries |
| --- | --- | --- | --- |
| Merged main `fb66c34006`, run 46144798322 | 16m55s | 79.73 min | 0 / 0 |
| Expanded six shards `cac2cd11e2`, run 46153338507 | 14m17s | 71.20 min | 0 / 0 |
| First eight shards `28e48afb83`, run 46155872835 | 11m20s | 73.67 min | 1 / 0 |
| Previous clean eight shards `90e3dd6aa2`, run 46157726069 | 11m06s | 78.03 min | 0 / 0 |
| Account-session scheduling `3cbbd312a1`, run 46161967304 | 11m44s | 81.95 min | 0 / 0 |
| Refreshed baseline `1b087233ae`, run 46165273223 | 11m01s | 80.35 min | 1 / 0 |
| Needle scheduling/local feeds `a53a899c18`, run 46166343749 | 9m59s | 70.45 min | 0 / 0 |
| Feedback scheduling/motion sampling `5f01d36f73`, run 46170567976 | 14m24s | 81.95 min | 0 / 0 |
| Absent/transient-control waits `5721880e19`, run 46177929915 | 12m22s | 81.60 min | 1 / 0 |
| Native balance/editor scheduling `88c3968602`, run 46180858089 | 10m57s | 75.33 min | 1 / 0 |
| Atomic financial fixture writes `078aa27187`, run 46184838418 | 47m03s (runner queues) | 76.32 min | **0 / 0** |

The third investigation latency was 62s lower than its refreshed baseline (-9.4%), with 594 fewer
aggregate executed job seconds (-12.3%). Needle-settings span falls 255.10 to
79.20s, consistent with the local matched experiment. The baseline has one
animation-test retry, profiles/runners differ, and the candidate adds two actual
fixture regression cases. These are observed comparisons, not a controlled
causal estimate or billed-minute accounting. The original merged-main runs have
fewer cases than the refreshed baseline and remain historical evidence only.

Review recommendation: retain the small helper repairs and guarded scheduling
on matched local timing and passing hosted affected cases, alongside the earlier measured scheduling,
opt-in screenshots and reproducible motion-sampler repair. A clean whole-CI
speed and runner-cost improvement remains unproven for this latest iteration.
Historical density loading stalls, Windows launch timeouts, Firefox RDP
disconnects, the isolated AIMLAPI 20s wait, the product-tour transition wait
remain unresolved. The financial state-fixture creation wait is reproduced
with delayed storage writes and repaired in local and hosted original-case checks. This branch
fixes the reproduced form-popover wait, feed-isolation gap and animation
sampling race. The new batch API retains existing locking, normalization and
guards; no test-deadline increases or retry-policy changes. Raw evidence remains under `artifacts/further/`,
`artifacts/next/`, `artifacts/third/`, `artifacts/fourth/`, `artifacts/fifth/`,
`artifacts/sixth/`, `artifacts/seventh/` and `artifacts/eighth/`; preserve it through
review. No new PR has been requested or opened.

## Initial retained changes and acceptance

1. Search once per site type in the native financial state matrix, then assert
   each exact account row's zero, missing and stale state. All site types,
   amounts, persistence, cleanup and optional screenshot checkpoints remain.
   This removes two real search/debounce cycles per type without mocking time.
2. Run the isolated performance file after the short bookmarks permission suite.
   Download the default extension separately and keep one worker, separate output
   and the existing failure/cancellation behavior. No new job or runner is added.
   The merged-main run spent 805s on shard 2 then 78s on performance, while the
   bookmarks functional step took about 20s. Moving that tail has a concrete
   scheduling benefit; the whole workflow still depends on its other shards.

| Contract | Validation | Result |
| --- | --- | --- |
| Same native state assertions with fewer searches | Chromium, one worker, zero retries, repeat each 3, same test/build | Baseline 38.579/37.712/37.171s; grouped 19.003/18.874/18.459s. Median 37.712 to 18.874s (-50.0%). Entire command 118.465 to 61.282s. |
| Full financial file, including persistence and unrelated-account preservation | `pnpm exec playwright test e2e/devFinancialFixtures.spec.ts --project=chromium --workers=1 --retries=0 --reporter=json` | 15 functional cases plus build passed, no skips/failures/retries; 171.376s. |
| Performance isolation, default artifact, failure/cancel scheduling and job deadlines | Existing `tests/scripts/ciScheduling.test.ts` | Changed scheduling expectation failed against the old workflow; all 79 cases passed after implementation. |
| CI scripts remain consistent | `pnpm test:ci:scripts` | 82/82 passed. |
| Optional zero/missing/stale captures remain available | `pnpm visual:capture --spec e2e/devFinancialFixtures.spec.ts --grep 'native observation states' --fixture native-observation-states-v1 --expect-checkpoint native-state-zero --expect-checkpoint native-state-missing --expect-checkpoint native-state-stale` | Passed; all three declared checkpoints captured and inspected in `../visual-captures/run-plzTwq/`. Zero remains $0.00, missing remains Unavailable, stale retains $12.30 and its stale marker. |
| Hosted job placement, complete inventory, retries and elapsed time | [E2E run 46147208312](https://github.com/qixing-jk/all-api-hub/actions/runs/46147208312) | Passed. Six shards report exactly the CLI's 1,012 case identities: 1,005 pass, 7 unchanged skips, no missing/extra/duplicate cases, test retries or fixture launch retries. Performance 2/2, bookmarks 3/3, DNR 6/6 and Firefox 20/20 passed. |

Production UI and extension API behavior do not change. Chrome is the affected
smoke runner; hosted Firefox smoke also passed unchanged. Local raw results:
`artifacts/states-{baseline,grouped}.json`, `financial-final.json`,
`scheduling-{red,green}.log`, `scripts-green.log`.

## Experiments and exclusions

Initial ranked experiments after the first trace:

1. Reduce motion only in geometry-focused density tests. Baseline 1280px case
   takes 34.7s locally, with 17.7s in assertions after repeated navigation.
   Prediction: native reduced-motion support removes entry/exit transitions,
   reducing time without changing density geometry or assertions. Use the same
   three viewport cases before/after and keep transition-specific E2E unchanged.
2. Financial matrix setup and search cost. Currency batch 1 takes 8.8s locally;
   assertions/search are the majority. Prior clock acceleration was rejected on
   hosted failures. Inspect the full file before introducing further abstractions
   or repeating that experiment.
3. Shared page-root wait has a fixed 300ms fallback on Popup/Side Panel. Measure
   its aggregate share and test readiness semantics before changing it.

Rejected initial hypothesis: most extension tests do not record failure videos.
The custom persistent context bypasses Playwright's default _contextFactory,
which owns video activation/retention. Changing global video config cannot be
credited as a speedup for these cases without separate evidence.

Reduced motion in density tests was also rejected. The same three viewports,
repeated twice with one worker and zero retries, took 180.642s normally and
196.896s with reduced motion. Baseline individual cases:
34.453/32.277/27.301/28.405/26.644/27.666s; reduced motion:
30.666/26.295/26.390/34.269/31.099/41.690s. The trial is fully reverted.
Evidence: `artifacts/density-{baseline,reduced}.json` and both trace directories.

Keep the 13s CAPTCHA grace-period scenario: its wait exercises a deliberate
unknown-state contract. Do not repeat the earlier page-clock shortcut that failed
hosted CI. The shared 300ms page-root fallback is only a future hypothesis until
a safe readiness contract and matched measurement justify a change.

Unresolved prior-round stability gaps remain: density 1280px once stalled at
"Loading scopes" on a hosted runner; local repeats and retries did not establish
a cause. Historical Firefox RDP greeting disconnects and contended Windows
browser launches also lack a reproduced root cause. This round does not claim
to fix those defects or increase their timeouts.

## Hosted comparison and evidence retention

Evidence retention: artifacts/ contains local trace and timing samples plus
hosted JSON reports; keep through review. The pre-merge main run 46142437808 is
profiling context only, because its source differs from the new baseline. The
merge push run [46144798322](https://github.com/qixing-jk/all-api-hub/actions/runs/46144798322)
completed successfully on the baseline. The experimental run also passed:

| Measurement | Baseline | Candidate |
| --- | --- | --- |
| Whole E2E workflow | 16m55s | 14m23s (-2m32s, -15.0%) |
| Six smoke steps, seconds | 491 / 805 / 646 / 796 / 508 / 646 | 477 / 470 / 774 / 578 / 564 / 713 |
| Native state matrix | 49.390s | 32.112s (-35.0%) |
| Performance placement and duration | After shard 2, 78s | After bookmarks, 81s |
| Additional artifact download | None | 2s |
| Bookmarks job including setup and performance | 61s without performance | 156s with performance |
| Default Chromium inventory | 1,005 passed, 7 skipped | Same 1,012 identities and outcomes |
| Default test retries / fixture launch retries | 0 / 0 | 0 / 0 |

The candidate restored the profile generated at 12:44:54 UTC; the baseline used
12:17:00 UTC. Spec membership and runners therefore differ. Build time also fell
from 56s to 21s with cache reuse. Total workflow and hosted case deltas are
observations, not a controlled causal estimate. In particular, candidate shard 2
was no longer the slowest: this run does not prove that moving performance alone
saved 81s. The change avoids attaching that work to whichever workload lands on
shard 2 and costs one 2s download on the existing short runner.

The matched local repeats support retaining grouped searches. Both hosted runs
support retaining the small scheduling change without reducing coverage or
mixing performance with concurrent contexts. The HTML performance report confirms
one worker, both original cases, one attempt each, and no errors; the step log
confirms the default build variant after the bookmarks variant.

Evidence: `artifacts/report-comparison.json`, `inventory-audit.json`,
`expected-inventory.json`, `candidate-performance-summary.json`, both frozen
profiles, and `main-merged*` / `candidate*` job, log and artifact groups.
`artifacts/compare-reports.py` is a local evidence utility; compare two downloaded
report directories with Python 3. It audits reported identities and retries,
not whether an absent report is valid. Require all six reports before using its
comparison. The separate CLI inventory establishes the expected collection.

## Next measured opportunity

### Expanded optimization requested after the first handoff

Iteration baseline: `1c5eb3f293` (same implementation as tested `192846ec99`).
Fetched `origin/main` again before dependent work; branch is 2 ahead, 0 behind.
Keep using the existing agreed CLI/browser test seams. New evidence lives under
`artifacts/further/`, with original sources retained for exact comparisons.

Ranked hypotheses: (1) independent text-size cases leave workers idle at the
end of a shard; (2) native check-in scenarios can overlap their deliberate waits
because browser profiles, scheduler state and loopback ports are per-test;
(3) review-only screenshots in text-size and verification tests consume work
without assertions reading them. Compare each variable separately before the
combined run; do not change the 13s CAPTCHA contract or any test deadline.

Preliminary local measurements, Chromium, four workers and zero test retries:

| Experiment | Baseline | Candidate | Qualification |
| --- | --- | --- | --- |
| 18 text-size cases, capture only | 94.57s, 40 screenshots | 109.57s then 97.05s, no screenshots | First candidate had a 25s fixture launch timeout/retry. Clean repeat has no demonstrated wall-time gain. Keep screenshot policy distinct from speed claims. |
| 80 native-check-in/web verification/account verification cases, native parallel mode only | 213.45s | 163.24s | All pass, no retries. Native file span 208.97 to 62.59s; native cumulative work 208.79 to 207.66s. |
| Text-size parallel mode after capture migration | 97.05s | 48.91s | Initial candidate has one Windows fixture launch retry. Three repetitions pass all 54 cases in 118.52s, with no retries. A final matched single run passes 18/18 in 43.89s, no retries (-53.6% vs original 94.57s). Text-file work rises 89.47 to 102.91s while its span falls 89.56 to 40.86s. |
| 100 additional review screenshot guards | 163.24s | 169.75s | Final 80/80 pass, no retries, 167 to 4 retained PNGs. No separate wall-time gain demonstrated; combined retained scheduling/capture change remains faster than the original 213.45s baseline. |
| Combined 98 affected cases, same CLI and four workers | 225.59s, no retries | 193.69s, one fixture launch retry | 98/98 pass in both; clean candidate repeat is 234.11s, slightly slower than baseline. Long-file spans improve, but overall group throughput is not consistently better; keep this limitation when judging the hosted run. |

The screenshot migration preserves automatic failure captures and all behavior,
layout, request and persistence assertions. The two verification files retain
original screenshot expressions/paths behind the existing capture flag; the
text-size suites use `captureVisualViews`, with unique host-root/viewport IDs.
`check-equivalence.cjs` preserves all 961 original assertion call expressions
and verifies that normalizing capture guards makes both verification files
identical. The later protocol-to-tags fix adds exactly two readiness assertions.
This supplements actual test execution, not a replacement.

Predeclared text capture IDs: `artifacts/further/expected-text-captures.json`
(30 settings, 6 locales, 4 controls). All 40 passed capture and SHA-256 verification; narrow account, injected modal,
German choices and calendar images were inspected. Capture directories are
`../visual-captures/run-lTG6qO/`, `run-MaIvv7/` and `run-jlYN8w/`. The drawing
workflow also passed all three declared checkpoints in `run-CY7RsD/`, including
both original PNG attachments. The webpage needle workflow passed its seven
checkpoints in `run-vQBhW2/`; an earlier capture command listed one checkpoint
from an adjacent test and was corrected (its actual test had passed).
The combined affected suite passes all 98 original cases; a clean repeat also passes all 98 cases, with the timing qualification above.
The expanded six-shard hosted inventory/retry audit passed, as recorded below.
Existing uncertainty about Windows startup timeouts must remain visible; green
tests after a fixture retry are not clean samples.

Before the expanded optimization, the longest shard had a serial tail: its workers finished at
648.5/653.1/720.7/766.7s from the first case. `textSizeSettings.spec.ts` finishes
last in both the baseline's slowest shard and the candidate's slowest shard.
This motivated the measured text-size scheduling experiment above. Previous
financial and density parallelization increased contention/startup retries, as
recorded in the previous-round spec; this round instead splits financial cases
into ordinary files and retains the existing per-runner worker count.

Preserve this spec and the scoped ignore rule in Git. Keep raw timing, trace,
capture and hosted reports locally through review; keep the three captures in
`../visual-captures/run-plzTwq/` too. Do not delete unrelated
`.scratch/browser-tab-site-favicon/` material. The initial two retained changes
passed the original smoke-workflow review scope.
Commit/pre-push hooks passed formatting, ESLint, scheduling tests, permission
warnings, compile and Knip. No new PR has been opened. The prior density/loading
and launch stability gaps above remain unresolved.

Expanded implementation committed as `cac2cd11e2`; hooks passed ESLint, compile
and Knip. [Hosted experiment 46153338507](https://github.com/qixing-jk/all-api-hub/actions/runs/46153338507)
passed in 14m17s versus 14m23s previously, only a 6s whole-workflow improvement.
All 1,012 default IDs and outcomes match (1,005 pass, 7 original skips), with no
test/fixture retries or duplicate cases. Firefox, permissions and the isolated
performance job also passed. Aggregate hosted job time fell 73.88 to 71.20
minutes; this is runner elapsed time, not billed-minute accounting.

Hosted native-check-in span fell 326.96 to 108.51s; text-size settings fell
152.86 to 104.77s, with work rising 152.71 to 250.49s. The final shard now ends
with the serial financial fixture file (471.91s vs 311.91s previously). This
limits the whole-workflow benefit despite the local tail improvements. Its
profile is generated at 13:11:59 UTC, so runner, packing and cache differences
still preclude a controlled whole-CI claim. Final reports and comparisons are
`artifacts/further/hosted*`. The affected local run contains all expected 98 IDs.

The next experiment split the financial fixture's native-site matrix into its own
ordinary serial spec, preserving every test body, and compare 8 smoke shards
against the measured 6-shard run. The latter adds two setup/download phases;
accept only after checking whole-workflow latency, total runner time, complete
inventory and retry behavior. The new matrix integrity test failed against six
configured shards before implementation; 106 scheduling/planner tests then pass.


The financial split moved exactly eight native-site matrix cases into
`e2e/devFinancialNativeBalances.spec.ts`; seven layout/lifecycle/state cases
remain in `devFinancialFixtures.spec.ts`. All nine original non-import top-level
statements are identical across the two files (`financial-equivalence.json`).
The CLI still collects 1,012 cases, with only those eight file identities moved
(`eight-shard-inventory-audit.json`). No new fixtures or test-body setup calls.
The same 15-case CLI with four workers passes before in 190.98s and after in
117.05s, no test/fixture retries; cumulative test work is 182.83s vs 180.72s.
The unchanged deadlines apply to both files. The repetition passes all 15 cases in 105.59s, no retries (164.16s
cumulative work). Retain the ordinary file split on both measurements, and
measure the eight-shard workflow separately before claiming its benefit. Planner/scheduling regression checks
pass 106/106, including exhaustive coverage under the configured shard count.

## Eight-shard hosted experiment and newly reproduced timeout

[Run 46155872835](https://github.com/qixing-jk/all-api-hub/actions/runs/46155872835)
completed on `28e48afb83` in 11m20s, compared with the expanded six-shard run's
14m17s (-2m57s, -20.7%). Aggregate executed job time increased from 71.20 to
73.67 minutes (+3.5%), including two additional setup/download phases. Compared
with merged main, elapsed time is 16m55s to 11m20s (-33.0%). These are observed
run comparisons, not controlled causal estimates: the new frozen profile was
generated at 14:25:17 UTC, the new financial file initially uses a median weight,
and runner contention differs. Source and assertions are preserved across the
financial move, while each run uses one immutable profile for all its shards.

All eight reports contain exactly the current CLI's 1,012 unique identities.
After normalizing the eight moved financial cases, they also match the original
inventory and seven original skips. Results: 1,004 first-attempt passes, one
retried pass, seven skips, no fixture startup retries. Firefox 20, DNR 6,
bookmarks 3 and isolated performance 2 passed; the performance report confirms
one worker and one attempt per case. Failure screenshots were retained despite
the retried pass. Evidence: `artifacts/further/eight-hosted-audit.json`, all eight
reports under `eight-hosted/`, the frozen `eight-hosted-profile/`, performance
summary, Firefox HTML and permission logs.

The retried case is `textSizeControls.spec.ts`, "compact extra large text fits
selects and form popovers at 320px". Selecting Anthropic closes one Radix
popover, and the test immediately opens the tags popover before the former
finishes restoring focus. The tags input then disappears and `fill("Work")`
waits 10s. The same file already waits for focus restoration between tags and
calendar; the protocol-to-tags transition lacked that boundary. This failure
precedes the screenshot checkpoints changed in this branch.

The unchanged case reproduced locally: four workers, zero retries, 20 repeats,
19 passes and one identical failure in 174.70s. The retained failure trace shows
13ms between completion of the Anthropic click and starting the tags click.
The repair waits for the protocol trigger to regain focus and for the previous
popover to unmount before opening tags, using the same existing assertions as
the subsequent calendar transition. No sleeps, timeout increases or click
retries. The same 20-repeat command passes all 20 after the repair in 143.75s,
with no test or fixture startup retries (before: 174.70s with one failure).
The full controls file also passes 3/3 in 43.23s without retries, covering both
320px and 390px plus bookmark geometry. The final hosted run below also passes.
Reproducer: `pnpm exec playwright test e2e/textSizeControls.spec.ts
--project=chromium --grep 'popovers at 320px' --workers=4 --retries=0
--repeat-each=20 --trace=retain-on-failure --reporter=json`; retain separate
output/report paths as in `controls-focus-{before,after}*`.

## Previous clean eight-shard hosted acceptance

[Run 46157726069](https://github.com/qixing-jk/all-api-hub/actions/runs/46157726069)
completed successfully on `90e3dd6aa2`. All eight reports match the actual CLI's
1,012 unique IDs and the baseline after the eight financial file moves, including
the exact seven-skip set. There are 1,005 passes, no failures/flakes, no multiple
attempts and no fixture launch retry warnings. The repaired controls file passes
all three cases in a 30.45s span. Firefox's report has 20/20 expected results;
permissions pass 6/6 and 3/3; both performance cases pass once on one worker.

Workflow elapsed time is 666s; sum of executed job times is 4,682s (78.03 min).
Default shard test spans are 567.6 / 410.1 / 454.4 / 540.0 / 327.0 / 488.9 /
443.3 / 522.5s. The shared profile was generated at 14:51:49 UTC and now includes
both financial files, unlike the first eight-shard experiment. Build, queue,
runner and packing differences prevent attributing the 14s change between the
two eight-shard runs solely to the form fix.

Evidence: `artifacts/further/final-hosted-audit.json`, `final-hosted/` (all eight
reports), `final-hosted-{run,jobs}.json`, `final-hosted-profile/`,
`final-performance-summary.json`, `final-firefox-summary.json`, and
`final-{bookmarks,dnr}.log`. The local evidence utility
`audit-eight-hosted.py final-hosted` requires all eight reports before checking
inventory and the unchanged skip set; its `clean` field includes both kinds of
retry. Retain the first eight-shard failure screenshots/trace under
`eight-failure-shard-6/` and the local `controls-focus-before-results/` alongside
the passing reports. Only report/documentation changes follow the tested head.

Remaining measured opportunities: `accountSessionNativeCheckin.spec.ts` is now
the longest serial file (295.82s for nine cases); financial native balances still
take 273.78s. Those are candidates for another isolated measurement, not proven
speedups. Do not add workers or shorten deliberate scenario waits from these
timings alone. No further implementation is included in this validated round.

## Additional investigation requested after the final handoff

Iteration baseline: `4c467e3b6e`, with E2E behavior identical to the clean hosted
`90e3dd6aa2` run. Fetched main again: six commits ahead, none behind. Continue the
agreed CLI/public-browser/existing-E2E seams and experimental Actions authority.
Raw before/after reports and source snapshots are in `artifacts/next/`.

Ranked experiments: (1) the nine isolated account-session native-check-in cases
span 295.82s serially in the latest CI; (2) eight needle workflows use isolated
contexts, ephemeral ports and test-local counters but also run serially;
(3) inspect Sub2API recovery's three long cases for unnecessary waits before
changing them. Keep four workers, eight shards, existing deadlines, assertions,
permission changes and deliberate delayed-subresource scenarios. Compare test
work as well as wall time and both retry types; retain only measured benefits.

Initial matched Chromium runs (four workers, zero retries, the same 17 cases):
baseline 237.15s, account-session parallel only 115.33s, both files parallel
106.17s; all pass without fixture retries. Cumulative case work is
309.55 / 305.47 / 378.90s. The extra needle parallelism saves only 9s while adding
24% case work versus session-only, so it is provisional rather than an automatic
retention. Original statements/test bodies are identical after removing the one
scheduling statement per file (`parallel-equivalence.json`).

Found a timing attribution defect in the actual hosted reports: one collected
`balanceDefaultDisplay.spec.ts` case reports its source as
`scenarios/balanceDefaultDisplay.ts`, and the writer discarded its 7,481ms because
that helper is not a spec. The CLI regression first failed with "contained no
test files" for a helper-only report. The repair keeps the outer collecting
suite as owner through nested suites/spec source locations. All 131 scheduling
tests pass; replaying the real reports changes exactly one entry from missing
to 7,481ms (195 to 196 files). It improves measurement accuracy; it does not fix
test omission or by itself establish significant CI speedup.

The three-repeat comparison supports rejecting needle parallelism: both files
parallel pass 51/51 in 290.03s but hide two 25s Windows browser-launch timeouts
followed by fixture retries. Session-only parallel passes the same 51/51 in
304.63s, with no test or fixture retries and less cumulative case work
(998.75s vs 1,096.38s). Needle parallel mode is fully reverted. Retain only the
five-line account-session scheduling change, guarded for reused profiles.

Sub2API's traced baseline passes 3/3 in 79.77s. Its 35 screenshots account for
2.28s; real login, receiver startup and readiness polling dominate. No screenshot
or workflow changes are retained there. Raw traces remain under
`sub2api-profile-results/`.

The two longest native scenarios also pass without retries and reproduce their
baseline waits. Pending-subresource takes 44.31s before and 45.10s with request
instrumentation: login occurs at 6.26s, the pending script starts at 6.29s, and
native checking resumes at 39.58s. `browserLogin.waitForReadyPage` supplies a 30s
readiness budget; `browserAdapter.waitForProtectedTab` applies the fallback and
checks document stability before acting. The delayed load-handler case protects
the distinct condition where the native click listener is not ready yet.
Shared-mismatch takes 50.16s before and 50.29s with instrumentation. It reads the
foreign session until 46.81s without submitting credentials: `passwordUi.ts`
returns manual/session recovery and `browserPassword.ts` allows the existing 45s
manual session-switch interval. These observations do not establish unnecessary
waits that can safely be removed. Preserve the existing policy and overlap the
isolated scenarios instead. Evidence: `native-waits.json`, `native-requests.json`,
`native-request-timeline.json` and retained traces under `artifacts/next/`.
Temporary request instrumentation was removed before the implementation commit.

This iteration's final scope consists of account-session scheduling and the
collecting spec's duration attribution. The original merged-main baseline remains
the branch comparison; the previous clean eight-shard run is the iteration
comparison below.

## Account-session hosted acceptance

[Run 46161967304](https://github.com/qixing-jk/all-api-hub/actions/runs/46161967304)
passes on `3cbbd312a1`. All eight shard reports match both the fresh actual CLI
inventory and the previous inventory: 1,012 unique identities, 1,005 passes and
the exact seven original skips. No failures, flakes, multiple attempts or
fixture launch retry warnings. Firefox passes 20/20, DNR 6/6, bookmarks 3/3 and
both isolated performance cases pass once on one worker. The publishing job
writes all 196 spec duration entries and saves the new profile successfully.

| Latest scoped outcome | Validation | Result |
| --- | --- | --- |
| Parallel isolated account sessions without changing scenarios or reused-profile policy | Same 17-case CLI before/after; session-only repeat each 3; full hosted inventory audit | 237.15 to 115.33s locally; repeated 51/51 in 304.63s; no test/fixture retries. Hosted native file 295.82 to 84.08s for the same nine cases, work 295.53 to 248.67s. |
| Attribute helper-defined tests to their collecting spec | Actual writer CLI regression red/green; replay identical real reports; hosted publishing log | Regression first fails, then all 131 relevant checks pass. Replay restores exactly one missing 7,481ms entry; hosted writer publishes 196 entries. |
| Preserve exhaustive execution and existing skip policy | Fresh smoke-only Playwright CLI inventory versus all eight reports and prior inventory | 1,012 unique IDs; exact seven skips; zero missing, extra or duplicate cases. |

Whole-workflow elapsed time is 704s versus the previous clean run's 666s;
aggregate executed job time is 4,917s (81.95min) versus 4,682s. Default shard
test spans are 539.6 / 437.9 / 429.3 / 602.8 / 538.1 / 535.7 / 387.9 / 461.3s.
The frozen input profile was generated at 15:13:20.627 UTC, different from the
previous run's profile. The latest longest shard is shard 4; it includes
`aimlapiAuthentication` (239.65s file span) and `contentWebAiApiCheck` (203.13s).
This comparison cannot attribute the unrelated shard's slowdown to the
account-session change, nor does the shorter account-session span establish an
overall CI speedup. No extra workflow rerun is justified merely to seek a faster
number.

Evidence under `artifacts/next/`: `hosted-audit.json`, `hosted/` (eight reports),
`hosted-{run,jobs}.json`, `hosted-profile/`, `current-inventory-audit.json`,
`firefox-summary.json`, `performance-summary.json`, `publish-durations.log`,
`bookmarks.log` and `dnr.log`. Reproduce the inventory with
`AAH_E2E_SMOKE_ONLY=1 pnpm exec playwright test --project=chromium --list
--grep-invert 'major pages with' --reporter=json` (set the environment variable
using the host shell). The local audit command is
`python artifacts/further/audit-eight-hosted.py ../next/hosted final-hosted`
from this spec's directory. Only report text follows the tested implementation.

Keep the rejected both-parallel launch failures and the unchanged native wait
traces locally through review; they explain why additional parallelism and
deadline changes were not retained. Preserve this spec and scoped ignore rule in
Git, and preserve unrelated favicon scratch. No new PR is opened.

## Third investigation

Fetched main and merged published base `c02925879e` normally into the experiment
branch, producing `1b087233ae` from `c252329496`. The new base adds PMPlan support,
changes shared fixture data and adds browser cases. No merge conflicts or feature
patch changes. The split financial suite still consumes the central site-type
and native-balance expectation lists, including PMPlan. This refreshed revision
is the new iteration baseline; preserve the original merged-main comparison above
as historical branch evidence, not a same-inventory comparison to the new runs.

Ranked opportunities: serial needle settings (289.39s latest hosted span), the
partly parallel AIMLAPI authentication file (239.65s), and incidental screenshot
or network work in their traces. New raw evidence is in `artifacts/third/`.
The same 22 Chromium cases, four workers and zero retries pass before changes in
156.52s (trace enabled). Needle-only parallel scheduling passes in 122.94s with
no test/fixture retries. Needle span is 119.44 to 65.71s; its cumulative case work
rises 117.27 to 134.52s. The existing profile-reuse guard keeps reused browsers
sequential. All scenario bodies and assertions remain unchanged.

Full-file AIMLAPI parallelism was rejected: a provisional run takes 125.14s and
contains one 25s browser-launch timeout/retry, with no extra end-to-end gain.
Concurrent local inventory/type checking also contaminated that timing, so it
cannot establish a causal contention regression. The mode change was fully
reverted. Keep the screenshot path correction to `test.info().outputPath(...)`:
the old fixed filename could be overwritten by repeated test instances and
omitted from per-test report artifacts. The failed launch's exact profile had no
remaining Chrome process when checked; do not terminate unrelated browsers.

Trace analysis also found live product-announcement and LDOH requests in ordinary
mocked flows, including an external 401. Two new public-fixture browser regressions
first fail offline with `Failed to fetch`. The shared fixture now supplies the
bundled announcement feed and an empty site-directory response, following its
existing sponsor/community defaults. Both page and service-worker fetches pass
offline, and later scenario routes override the defaults with a tested 503.
The same check plus original announcement and account-shortcut flows passes 9/9
in 40.61s, without test/fixture retries. Relevant Vitest checks pass 137/137.
The change reduces external dependency and uncontrolled feed contents; no separate
whole-CI speedup is claimed for it.

One AIMLAPI trace spends 20.59s awaiting the manual credential form. Its initial
temporary page navigation is aborted; the 20s browser readiness deadline matches
the gap. This is not yet a proven product bug or a validated navigation fix. Keep
`aimlapi-delay.log` and the baseline trace for follow-up. No readiness deadline or
production code changed. Screenshot timing is a small share of the local cases;
no additional screenshot opt-in changes are retained in this investigation.

The retained combination passes three repeats (66/66) in 279.37s with no test or
fixture launch retries. Cumulative case work is 995.30s. Original top-level
statements are identical after removing the scheduling declaration and normalizing
the one screenshot path (`scenario-equivalence.json`). The matching trace-enabled
single-run comparison above remains the measured local speed comparison; do not
treat the retry-free repetition with a different trace policy as an extra speedup.

The final committed candidate repeats the original trace-enabled 22-case command
in 100.06s versus 156.52s, with all cases passing and no test/fixture retries.
Cumulative case work falls from 313.87 to 266.71s. Needle span is 119.44 to 48.40s;
AIMLAPI span is 113.10 to 95.92s. This is evidence for the combined retained
changes locally, not separate causal measurements for each mocked feed.

Refreshed hosted baseline run 46165273223 (`1b087233ae`) finishes in 661s with
4,821 aggregate executed job seconds. All 1,021 expected IDs appear once, seven
original skips are retained, and Firefox 21, DNR 6, bookmarks 3 and performance 2
pass. It is not a clean baseline: `dialogMotion.spec.ts` / "account editor fades in
and out together with its backdrop" fails with `Missing closed fade: []` then
passes on retry. No fixture startup retries. The unchanged local case repeats
20/20 without retries in 79.41s; there is no validated repair. Preserve the hosted
first-attempt screenshots/error context and retry trace in
`baseline-motion-failure/`, with `motion-before.json` and its local outputs.
Priority P2: missing exit-animation samples caused a hosted retry; the underlying
cause remains unresolved. Close this finding with a reproducible failure and a validated fix that
preserves the entrance/exit assertions. It is distinct from the retained changes.
The reviewed failure screenshot shows the account page after the editor has
closed, so the available evidence does not establish a product close failure.

## Third investigation acceptance

[Candidate run 46166343749](https://github.com/qixing-jk/all-api-hub/actions/runs/46166343749)
passes on `a53a899c18` in 599s, with 4,227 aggregate executed job seconds. The
fresh actual CLI and all eight reports match exactly: 1,023 unique identities,
1,016 passes, the exact seven baseline skips, no missing/extra/duplicate cases,
no flaky results, and no fixture launch retries. The only inventory additions
relative to the refreshed baseline are the two new offline fixture regressions.
Firefox is 21/21, DNR 6/6, bookmarks 3/3 and isolated performance 2/2, all once;
the performance report confirms one worker. Default shard spans are
491.4 / 393.7 / 438.6 / 337.5 / 371.1 / 467.6 / 413.0 / 378.3s.

| Outcome | Check | Final result |
| --- | --- | --- |
| Overlap six independent needle-settings scenarios while preserving reused-profile guard | Same 22-case local CLI before/after, three repeats and complete hosted run | 156.52 to 100.06s locally; 66/66 repeated pass; hosted needle span 255.10 to 79.20s, work 255.01 to 237.16s. No retained-run test/fixture retries. |
| Keep incidental announcement and LDOH reads independent of live services | Actual extension fixture offline through page and worker; override with 503; original announcement/shortcut workflows | Red before implementation; 9/9 relevant cases pass; final focused 2/2 and hosted 2/2 pass. |
| Preserve original scenario behavior and independent screenshots | Parsed statement comparison and repeated logged-in onboarding case | Statements unchanged except scheduling and screenshot path; repeated outputs remain in each test's directory. |
| Preserve complete coverage after base refresh | Real smoke-only CLI versus all eight reports | 1,023 exact identities, unchanged skip set, no omissions/duplicates. |

The refreshed baseline is 661s / 4,821 job seconds; candidate is 599s / 4,227.
Frozen duration profiles were generated at 16:02:06.314 and 16:38:42.341 UTC
respectively. Main's nine extra default cases were present in both runs.
The baseline's animation retry and different runner speed/packing limit causal
attribution. In particular the candidate's isolated performance cases are slower
despite the overall improvement, illustrating runner variation. Keep the small
changes on the combined local evidence and clean whole-workflow acceptance.

Retain `artifacts/third/{baseline,candidate}/` (eight reports each), both
`*-audit.json`, `*-{run,jobs}.json`, `*-profile/`, Firefox/performance summaries,
DNR/bookmarks logs, `current-inventory.json`, local before/after/repeat reports
and failure evidence through review. Local `audit-hosted.py baseline` and
`audit-hosted.py candidate` check inventory, skips and both retry types. The
former explicitly excludes only `extensionRemoteFeeds.spec.ts` from the fresh
CLI inventory. Raw evidence is ignored; this maintained spec and the existing
scoped ignore rule remain tracked. Only report text follows the tested head.


## Fourth investigation: measured feedback scheduling and motion sampling

Iteration baseline is `37d4bd90a3` (same implementation as the prior hosted
candidate `a53a899c18`). Current main check remains 11 ahead / 0 behind after
fetch, with no dependent base changes. Keep the same four workers, eight shards,
fixture isolation and retry policy.

The prior hosted motion failure is now reproducible in the original account
editor test by applying CDP `Emulation.setCPUThrottlingRate` rate 4. Twelve
attempts fail without retries: nine `Missing closed fade: []`, three missing
entrance samples. Targeted MutationObserver diagnostics show React commits both
`fadeOut` animations at 3.23–3.39s, with currentTime 0, then the pre-existing 2s
sampling timer fires before any animationstart event. This establishes a test
sampling deadline race; it does not establish broken product animations.
Removing screenshot animation suppression or the existing animation cleanup
each fails 4/4. Starting the timer immediately after click or the first
unconditional animation frame also fails. Retain all diagnostics locally in
`artifacts/fourth/motion-*`; no diagnostic logging or CPU throttle is retained.

The bounded repair resets the existing 2s delivery timer exactly once when the
requested modal state is committed, before an expired timer can run ahead of
animation delivery. A missing state still fails under the original timer;
missing animation events still fail after 2s. All duration, opacity, transform,
synchronization, close/removal and focus assertions remain. The final simpler
reset implementation passes the same four-worker throttled scenario 4/4 with
no retries. An intermediate state/frame implementation also passed 12/12, but
one browser launch timed out and retried; that run is not clean acceptance.

`checkInFeedbackExecution.spec.ts` has 14 independent scenarios with their own
browser context, storage, routes and per-test output paths. Guarded parallel
mode preserves default ordering when a reusable profile is configured. Actual
CLI comparison uses the same build, four workers, zero retries and
retain-on-failure traces:

| Variant | Wall seconds | Test work seconds | Outcome |
| --- | --- | --- | --- |
| Original sequential | 86.84 | 82.16 | 14/14, no test or fixture retries |
| Parallel, original screenshots | 37.18 | 119.95 | 14/14, no test or fixture retries |
| Parallel, opt-in screenshots | 39.60 | 119.15 | 14/14, no test or fixture retries |

Review-only screenshots now use the existing `AAH_VISUAL_CAPTURE_DIR` opt-in;
ordinary successful output drops from 33 PNGs to zero. Report files, UI actions,
geometry checks, fault injection, recovery and no-check-in-write assertions
remain unconditional. No independent wall-time benefit is established for
screenshot gating. The parser-based statement comparison confirms only the
scheduling statement and guards around four screenshot statements differ.
Preserve baseline, parallel-only and final reports/output directories plus
`feedback-*-equivalence.json` locally through review. Full repeated acceptance passes 57/57 (both files repeated three times) in
120.80s, with zero test or fixture retries. Opt-in capture passes both selected
collecting/storage-recovery cases and produces all six expected PNGs covering
all four guarded call sites. Disabling the actual dialog CSS animation in a
temporary negative control still fails `Missing open fade: []`; the mutation
was removed and the validated implementation restored byte-for-byte. This
confirms the sampler still detects missing animations. Hosted acceptance is
pending below and is not yet counted as passed.


Additional diagnosis while hosted checks ran: the original AIMLAPI invalid-key
scenario passed 20 repeats. All 20 root-page navigations returned 200 without
network errors; ordinary durations were about 6–9s. One of the first 12 repeats
retried a 25s Chromium launch; the next eight passed without retries. The
historical 20s detection wait remains unreproduced. The attempted sanitized
log-history attachment was empty, so it establishes no readiness-event cause.
No AIMLAPI source change is retained. Keep the traces, JSON reports and diagnostic
patch under `artifacts/fourth/aimlapi-*` for the unresolved investigation.


## Fourth investigation acceptance

[Run 46170567976](https://github.com/qixing-jk/all-api-hub/actions/runs/46170567976)
passes on implementation `5f01d36f73`: 864s wall, 4,917 aggregate executed job
seconds (81.95 minutes). Actual smoke-only CLI inventory versus all eight JSON
reports is exact: 1,023 identities, 1,016 passes, the same seven skips, zero
missing/extra/duplicate tests, zero flaky outcomes and zero fixture launch
retries. Firefox passes 21/21, DNR 6/6, bookmarks 3/3 and isolated performance
2/2, each once; the performance report confirms one worker.

| Outcome | Acceptance | Result |
| --- | --- | --- |
| Parallel independent check-in feedback cases with reusable-profile guard | Original 14 cases, parser statement comparison, repeated full files and hosted run | Local 86.84 to 39.60s; hosted span 153.759 to 79.532s (-48.3%), work 153.498 to 149.284s. Three local repetitions and hosted all pass without retries. |
| Opt-in review screenshots with reports and assertions always active | Ordinary 14-case run and two opt-in cases covering all guarded screenshot sites | Ordinary PNGs 33 to 0; opt-in produces six expected images. No independent elapsed-time gain established. Failure screenshot configuration unchanged. |
| Do not let slow React commit consume animation-event budget | Original assertion under CDP CPU rate 4, plus missing-animation negative control | Original fails 12/12; final bounded reset passes 4/4 without retries. Disabling CSS animation still fails. Full motion file passes 15/15 local repeats and 5/5 hosted. |
| Preserve full workflow coverage and isolation | Fresh CLI plus eight reports, Firefox/performance HTML and permission logs | Exact identities/skips, no retries. Compile, Knip, ESLint and commit/push hooks pass. |

The prior implementation's run `46166343749` is 599s / 4,227 job seconds,
so this run is **265s slower overall** with **690 more executed job seconds**.
This cannot be described as a whole-CI performance win. The default jobs were
allocated at 17:28:43–17:31:36 UTC, whereas prior default jobs started within one
second of each other. Relative to workflow creation, default starts span
77–250s, versus 34–35s before. The frozen duration profile also changed from
16:38:42.341 to 16:49:43.811 UTC, changing packing. For 188 unchanged files whose
prior test work exceeds 5s, median work ratio is 1.212; total unchanged-file
work rises from 12,176.78 to 14,660.34s. These observations show broad variation,
but do not isolate its cause or justify treating all extra time as queue cost.
The unchanged test fixtures, worker/shard limits and production code constrain
the retained change; no extra parallelism is added after this measurement.

Default shard spans are 512.8 / 513.1 / 456.7 / 404.0 / 410.9 / 575.5 / 544.7 /
516.3s. Preserve `artifacts/fourth/candidate/`, `candidate-{run,jobs,audit}.json`,
`current-inventory.json`, `profile/`, `hosted-attribution.json`, Firefox and
performance reports/summaries, DNR/bookmarks logs, and the local diagnostic and
before/after outputs through review. `audit-hosted.py candidate` reproduces the
identity/skip/retry audit. Only maintained report text follows the tested commit.
No new durable instruction or framework is warranted; the fix is documented at
its owner and the existing screenshot opt-in mechanism is reused.


## Fifth investigation: remove waits for absent transient controls

Refreshed iteration baseline `d79983b41b` merges main `eb37ae12e3` (time display
PR 1962) into previously published `921fa9291b`. The published branch uses a
normal merge, with the unrelated favicon scratch preserved. Main changes time
presentation and adds E2E coverage; no changed runner/fixture contract or merge
conflict. A fresh Chromium test build passes. Measurements below all use that
same refreshed build; historical hosted runs are not equivalent baselines.

Original traces for seven Octopus import scenarios identify two avoidable waits:
`closeOneTimeKeyDialogIfPresent` waits 5s for an absent optional secret dialog on
creation/reload/cleanup, and `submitChannelDialogAndWaitForClose` waits 5s for an
already removed submit button to become disabled, then swallows that timeout.
The six token-import cases each encounter three absent-dialog waits. Fast
channel submissions can close before Playwright observes a disabled frame.

The first repair uses an immediate visibility check only for optional cleanup;
submission already awaits success/error or the one-time dialog, and list-ready
and row assertions remain. The second waits for channel-dialog closure after
one submission, preserving the existing 30s deadline. All original create,
model-discovery, persisted-import recognition, duplicate detection and cleanup
assertions remain. No production code, worker count, shard count, retries or
application timeout changes.

The new real-extension ready-empty-list regression fails at 5,025.93ms before
the first fix (budget 2s excludes startup). It passes after the fix. Its initial
prototype mistakenly matched all headings, selected the application heading,
and failed for a different reason; this is retained as diagnostic evidence,
not claimed as red proof. The corrected matcher selects only test-owned names.
The original creation test now holds the actual POST until the disabled state
is asserted, then exercises completion/cleanup. The standalone Octopus case
similarly gates create, verifies disabled state and one create payload, then
retains its duplicate/reload/delete assertions. OpenRouter's full lifecycle uses
the shared helper to close the actual copied/saved one-time-secret dialog.

| Same 8-case CLI, four workers and trace enabled | Wall seconds | Octopus work seconds | Octopus span seconds | Result |
| --- | --- | --- | --- | --- |
| Refreshed baseline, original helpers | 85.62 | 256.95 | 78.89 | 8/8; no retries |
| Immediate optional-dialog check only | 78.06 | 182.69 | 69.62 | 8/8; no retries |
| Both helper fixes | 62.12 | 131.72 | 55.65 | 8/8; no retries |

The eighth case is unchanged `balanceOfficialComparison`; it varies from 35.90
to 46.53 to 43.09s, so the overall result includes local variation. The matched
Octopus file loses about 49% cumulative work and 29% span; final traces contain
none of the swallowed 5s waits. Do not sum trace wrapper/protocol duplicates.
The complete key-management/OpenRouter/Octopus files pass 32/32 in 102.97s;
one New API case retries browser startup, so that run is functional coverage,
not a clean performance pass. The focused three-repeat run passes 27/27 in
104.42s with zero test or fixture retries, including fast/delayed imports,
delayed key creation and the ready-list regression. ESLint passes.

The long balance comparison performs 96 searches, and the corner-backdrop case
combines three appearance sweeps. Their baseline traces and corner file's 9/9
pass (66.58s) are retained for future work; neither is modified this iteration.
Keep `artifacts/fifth/` before/after reports, traces, pristine files, red/green
reports, negative attempts and logs through review. No exploratory product
change or temporary diagnostic remains. Whole-workflow acceptance is pending.

### Fifth investigation: hosted failure and observation fix

The first hosted attempt on `471f487aef`, [run
46175260462](https://github.com/qixing-jk/all-api-hub/actions/runs/46175260462),
fails the newly modified standalone Octopus scenario on both attempts. It
reports 1,022 passes, seven skips and one failed identity, with no fixture
startup retries; 620s wall and 4,389 executed job seconds are **not acceptance**.
Firefox 21, DNR six, bookmarks three and isolated performance two pass once.

The added `createRequested` poll started with the entire scenario, before
credential creation and model discovery. Its 10s budget expired before the
submit action: the retained retry trace shows the poll ending after 9.88s,
while the submit click begins about 11.04s after observation started. This is a
new test-observation defect, not evidence of failed channel creation or a need
to extend production/test deadlines.

A temporary 11s model-response delay reproduces this exact poll failure twice
locally, without browser retries. The repair observes the disabled submit
button inside the actual intercepted create request before allowing the response
to continue. Both delayed cases then pass in 43.24s with no retries. The matching
key-creation test uses the same simpler route-local observation and retains its
visible/disabled assertions. Both tests assert that the observation occurred;
the channel scenario still checks exactly one creation payload and the full
duplicate/reload/cleanup behavior. Concurrent polling/deferred gates are
removed. The diagnostic delay is removed from the retained tests.
Both complete affected files then pass two repetitions, 54/54 in 120.59s,
without test or fixture launch retries. Scoped ESLint and formatting pass.

Preserve the failed run under `artifacts/fifth/candidate/`, its run/jobs/summary,
`failed-shard4/`, `observer-{red,green}.json`, associated traces and the labelled
`observer-delay-diagnostic.ts` through review. The remaining question is clean
full-workflow acceptance of the corrected observation, recorded below when
complete.

## Fifth investigation acceptance

[Run 46177929915](https://github.com/qixing-jk/all-api-hub/actions/runs/46177929915)
on `5721880e19` completes successfully in 742s wall and 4,896 aggregate executed
job seconds (81.60 minutes). The actual smoke-only CLI and eight JSON reports
match exactly: 1,030 identities, zero missing/extra/duplicate tests and the same
seven skipped identities as the previous completed run. Six new identities come
from merged main and one is the no-op cleanup regression. Outcomes are 1,022
first-attempt passes and one flaky product-tour case; no fixture launch retries.
Firefox 21, DNR six, bookmarks three and isolated performance two pass once;
the performance report confirms one worker.

| Affected surface | Final evidence | Result |
| --- | --- | --- |
| No-op cleanup on a ready empty key list | Original helper fails the 2s assertion at 5,025.93ms; final local repeats and hosted run pass | Removes absent-dialog wait while list-ready checks remain. |
| Fast and delayed channel/key creation | Original workflows, request-gated disabled-state checks and exact payload/cleanup assertions | Final two complete files pass 54/54 locally without retries; all 27 cases pass once remotely. |
| Actual one-time secret dialog | Full OpenRouter lifecycle using the shared helper | Five hosted cases pass once; secret-hidden and issued-once assertions retained. |
| Observer start independent of preparation time | 11s model-response diagnostic, two runs before and after | Old poll fails twice; request-local check passes twice. Diagnostic removed. |
| Full coverage and isolation | CLI versus eight reports and other browser/permission jobs | Exact identities/skips, no fixture retries; one unrelated tour retry prevents clean performance acceptance. |

Hosted Octopus span is 99.907s (prior 144.450s, -30.8%), cumulative work 229.267s
(prior 387.051s, -40.8%). Key management, now 20 cases versus 19, spans 86.139s
(prior 148.441s, -42.0%) with 181.785s work (prior 324.263s, -43.9%). All these
cases pass once. OpenRouter spans 158.733s versus 164.651s. The strongest causal
evidence remains the same-build local before/after experiment above.

Whole-workflow elapsed time is 122s lower than the prior run (-14.1%), while
aggregate executed job time drops only 21s (-0.4%). Main code and case inventory
changed, and the frozen profile changed from `2026-11-28T16:49:43.811Z` to
`2026-11-28T18:30:07.908Z`. Default job allocation offsets were 77–250s after
workflow creation previously, versus 49–50s now. These observed differences and
the retry prevent treating 122s as a controlled code-only or runner-cost saving.
Final default spans are 431.1 / 525.7 / 635.5 / 588.9 / 510.7 / 425.9 / 391.3 /
469.7s. No worker/shard/deadline/retry changes are added in response.

The unrelated `productTourUserFlows.spec.ts` options-module case first times out
at line 250 waiting for the mobile navigation step's Next button after Back and
Next; retry passes in 14.566s. The failed attempt lasts 63.961s. Its unchanged
original case passes 12/12 local repetitions in 36.05s with four workers, traces
enabled and no test/fixture retries. The cause is not established; no speculative
tour change or increased timeout is retained. Keep the failure report and local
traces for the next focused investigation. A green workflow does not close this
stability gap, and this report does not claim clean whole-workflow acceptance.

Preserve `artifacts/fifth/final/`, `final-{run,jobs,audit,attribution}.json`,
`current-inventory.json`, `final-profile/`, Firefox/performance reports and
summaries, permission job logs, and `product-tour-repeat*` through review,
alongside the earlier red/green and failed-attempt material. Run
`python artifacts/fifth/audit-hosted.py final` from this feature directory to
repeat the inventory/skip/outcome audit; adding `--require-clean` intentionally
fails on the retained tour retry. Only maintained report text follows the tested
implementation. Compile, scoped ESLint, Knip and commit/push gates pass. Existing
owner comments and regression tests cover the lesson; no new framework or durable
agent instruction is needed.

## Sixth investigation: schedule independent balance and editor cases

Refreshed baseline `1eabb03be7` merges main `c5ad3f9b25` (TeamoRouter PR 1963)
into previously published `d1c07bddb4` without conflicts. Main adds a provider,
native-balance expectations and related form/credential behavior, so all new
measurements use a fresh build. Prior hosted runs are historical comparisons.
No runner/fixture contract migration is needed; updated balance amounts and
provider inventory from main remain intact.

The previous hosted run's two long serial files are
`devFinancialNativeBalances.spec.ts` (284.100s, eight cases) and
`accountEditorOutline.spec.ts` (218.723s, nine cases). Each case already owns its
browser context, seeds preferences/accounts, installs its own routes and uses
distinct capture/evidence names. Enable the existing guarded parallel pattern
inside those files, retaining default order with `AAH_E2E_USER_DATA_DIR`.
Worker/shard counts, screenshots, data, assertions, timeouts and retries do not
change. TypeScript AST comparison confirms every original top-level statement
is unchanged after excluding the scheduling statement in each file.

| Same-build CLI, four workers, no retries, failure-only traces | Before wall / work seconds | After wall / work seconds | Result |
| --- | --- | --- | --- |
| Native balances, complete eight cases | 90.80 / 87.96 | 33.54 / 99.50 | Both 8/8 pass with no test/fixture retries. |
| Account editor outline, complete nine cases | 62.78 / 59.43 | 24.83 / 70.09 | Both 9/9 pass with no test/fixture retries. |

Wall time falls 63.1% and 60.4%, while cumulative test work rises 13.1% and
17.9%. This is a latency improvement from scheduling; it does not establish
lower compute cost. Scope stays at these two measured files. The native suite
still checks every provider's rows/details/conversion, currency persistence,
popup/sidepanel layout and fixture cleanup. The editor suite retains recovery,
slow detection, cookie authentication, check-in path clearing and responsive
creation/editing behavior. Scoped ESLint passes.

Combined three-repeat acceptance passes 51/51 in 147.68s without test or fixture
startup retries. A separate real CLI run with a task-owned reusable profile and
`--workers=4` runs both representative files' cases with one actual worker:
2/2 pass in 17.00s without retries. The fresh full CLI inventory exactly matches
the prior 1,030 identities, with no additions, removals or renamed cases.

The unresolved product-tour failure was probed first through its original E2E
with renderer CPU rate 4, four workers and eight repetitions. All eight pass in
69.35s, but one browser launch retries; this does not reproduce or fix the
historical transition stall and is not a clean performance result. The CPU probe
was removed byte-for-byte and no product-tour change is retained. The previous
failure screenshot remains at the first compact step after Back/Next. Keep the
original, probe reports and traces for a focused follow-up; do not infer a cause
from the successful retry or passing repetitions.

Preserve `artifacts/sixth/` build/refresh logs, original test copies,
`statement-equivalence.json`, before/after reports and output directories,
combined repetitions and fresh CLI inventory through review. Existing TDD seams
remain unchanged; scheduling uses the original behavior tests as the oracle and
the measured baseline as its performance check. Repeated and hosted acceptance
are recorded below when complete.

## Sixth investigation acceptance

[Run 46180858089](https://github.com/qixing-jk/all-api-hub/actions/runs/46180858089)
completes successfully on implementation `88c3968602`: 657s wall and 4,520
executed job seconds. All eight JSON reports match the fresh actual CLI exactly:
1,030 identities, no missing/extra/duplicate tests, seven unchanged skipped
identities, 1,022 first-attempt passes and one flaky outcome. No fixture startup
retries. Firefox 21, DNR six, bookmarks three and isolated performance two pass
once, with one actual worker in the performance report. Compile, Knip, scoped
ESLint and commit/push hooks pass.

| Outcome | Automated evidence | Result |
| --- | --- | --- |
| Schedule native-balance batches independently | Full same-build before/after CLI, three combined repetitions, complete hosted file | Local 90.80 to 33.54s; all eight hosted cases pass once, span 82.455s versus historical 284.100s. |
| Schedule account-editor scenarios independently | Same comparison and repetitions, complete hosted file | Local 62.78 to 24.83s; all nine hosted cases pass once, span 46.271s versus historical 218.723s. |
| Preserve behavior, coverage and capture paths | TypeScript AST statement comparison, actual CLI identity comparison, original assertions | Only two scheduling statements differ; original 17 cases and all 1,030 smoke identities remain. No product or fixture changes. |
| Preserve reusable-profile execution | Actual CLI with a task-owned profile and explicit four-worker override | Two representative cases pass in 17.00s with one actual worker and no retries. |
| Avoid introducing repeated failures in affected files | Full two files repeated three times | 51/51 in 147.68s, zero test/fixture retries; both files also pass once hosted. |
| Whole-workflow stability | Complete reports plus targeted reproduction of the new failed observation | One state-fixture case retries; clean performance acceptance remains unmet. |

Whole-workflow wall time is 85s lower than the prior 742s (-11.5%); aggregate
executed job time is 376s lower than 4,896s (-7.7%). Default jobs start 28s after
workflow creation, versus 49–50s previously. The frozen duration profile changed
from `2026-11-28T18:30:07.908Z` to `2026-11-28T19:01:50.045Z`, and merged main
changes the provider inventory and related UI. These are observed comparisons,
not controlled causal or billed-minute savings. Local matched runs establish
latency gains, while their increased cumulative work prevents a compute-saving
claim. Final default shard spans are 507.5 / 389.6 / 443.7 / 374.3 / 561.9 /
398.0 / 547.9 / 422.6s.

The flaky case is `devFinancialFixtures.spec.ts`'s native zero/missing/stale
state matrix, which is unchanged this iteration. Its first attempt fails at
line 482 waiting 10s for the enabled `Dev: Clear fixture accounts (130)` button;
the failed attempt lasts 20.146s. The inspected failure screenshot later shows
that exact enabled count and the success toast, so creation did eventually
finish. The retry passes in 91.161s. The fixture owner,
`src/features/DevPanel/fixtureAccounts.ts:addDevFinancialFixtureAccounts`, calls
`accountMutations.addAccount` sequentially for all 130 fixture accounts. This is
a concrete future cost candidate; the current evidence does not establish why
this attempt crossed the wait budget, whether storage or rendering dominates,
or a safe bulk-write replacement preserving mutation semantics and partial
failure cleanup. Do not treat increasing the assertion timeout as a fix.

Focused original-case reproduction passes 4/4 in 55.80s with traces and four
workers; one browser launch retries, so it is functional evidence only. Keep
the failure and probe for follow-up. Priority: medium for CI reliability; close
with a reproduced slow creation path and a verified repair that preserves all
providers, stored balance subjects, unrelated-account preservation and cleanup.
The historical product-tour case passes once remotely (five-case file 32.749s),
but its cause also remains unresolved after the CPU-throttled probe above.

Keep `artifacts/sixth/final/`, `final-{run,jobs,audit,attribution}.json`,
`final-profile/`, fresh CLI inventory, Firefox/performance reports and summaries,
permission logs, local comparisons/repeats, `state-matrix-hosted/` and
`state-matrix-repeat*` through review. `audit-hosted.py final` reproduces the
identity/skip/outcome audit; `--require-clean` rejects the retained retry. The
task-owned reusable profile is synthetic local evidence and stays under this
ignored artifact directory. Only maintained report text follows the tested
implementation. No additional framework, production change or durable agent
instruction is warranted by this round.


## Seventh investigation

Iteration baseline `70ae386e07` includes the prior scheduling changes and main
`c5ad3f9b25`; current base check found no missing main commits. The prior hosted
state-matrix failure waits 10s for all 130 financial accounts. The generator
called the canonical single-account mutation 130 times, each reading, cloning,
normalizing and publishing the growing account envelope under the storage lock.

The minimal reproduction preserves the original UI, persisted-value and cleanup
assertions, but adds 100ms to each real account-envelope write in that test page.
The original build fails 2/2 at the same 10s enabled-count assertion. This proves
per-write latency can produce the symptom; it does not identify the exact source
of the original hosted delay. Candidate batching passes 2/2 with the same trace,
workers, deadlines and retries, and creation takes 396/399ms. The final original
E2E retains this delayed-write regression without profiling logs. Its context is
test-owned and disposed by the existing public fixture.

`accountMutations.addAccounts` creates the complete batch in the existing locked
transaction; `addAccount` delegates to the same canonical path. IDs, timestamps,
financial subject rebinding and write guards remain shared. Guards see existing
accounts plus earlier batch members. An account read, guard or write failure
aborts the whole batch; empty input is a no-op. No raw setter, schema change,
additional concurrency or new dependency is introduced. Only the financial
fixture generator uses batching: its former partial-prefix account failure now
leaves no new accounts/registry IDs. An unreadable cleanup registry still blocks
creation. A registry write failure still rolls back only newly created accounts;
a rollback failure preserves both errors. Other fixture generators retain their
existing partial-success behavior.

The user explicitly extended the approved seams to the existing account-storage
public API (batch success, read/write failure and concurrent save), alongside
existing original E2E and fixture contracts. The initial new API test fails with
`addAccounts is not a function`; the generator atomic-failure test fails before
migration and passes afterwards. Retained red/green logs are under `artifacts/seventh/`.

| Outcome | Automated evidence | Result |
| --- | --- | --- |
| Publish a complete batch with canonical account creation | Existing full account storage tests and new public-API batch checks | Batch published once, distinct ordered IDs, unchanged input/existing account, existing financial rebinding passes. |
| Abort on read/write/guard failure; preserve concurrent save | New API tests, using existing storage fault/deferred-write hooks | No partial write, guard sees prior sibling, concurrent single save retained, empty input no-op. |
| Preserve cleanup and other generators | Financial/basic fixture tests, registry failure/rollback cases, DevPanel section and cleanup tests, check-in discovery fixtures | 356/356 tests across six files pass. |
| Complete original matrix with slow real writes | Same original E2E, 100ms delay on real account-envelope writes | Before 2/2 failures at unchanged 10s assertion; after 2/2 passes, zero test/fixture retries. |
| Measure creation without injected latency | Three repeats each, Chromium, four workers, retries zero, trace on | Median 2531.48 to 370.58ms (-85.4%); complete run wall 32.66 to 36.14s, so no whole-case speed claim. |
| Preserve all financial UI/persistence/cleanup assertions | Complete devFinancialFixtures, devFinancialNativeBalances and devFinancialDisplay CLI | 30/30 pass in 70.44s, zero test/fixture retries; final delayed-write regression included. |
| Whole CI and supported-browser evidence | E2E and Test Actions on `078aa27187`, exact Chrome 114 local matrix | Completed; see seventh acceptance below. |

A supplemental untraced after run passes 3/3 in 26.18s with median creation
261.07ms; it is not compared against the traced baseline. The matched run above
corrects that instrumentation difference. Unchanged rendering needs behavior
acceptance only; no layout or screenshot baseline change is made. Build and raw
before/after JSON/traces, original/final test copies, red/green logs and
`local-summary.json` remain local through review under `artifacts/seventh/`.
Keep this maintained decision/acceptance text in Git. No durable agent-rule
change is warranted: the regression belongs in the existing API tests and E2E.


## Seventh investigation acceptance

[Final E2E 46184838418](https://github.com/qixing-jk/all-api-hub/actions/runs/46184838418)
on `078aa27187` is clean: actual CLI versus all eight JSON reports yields 1,030
unique identities, 1,023 first-attempt passes, seven unchanged skipped identities,
no extra/missing/duplicate cases, zero test and fixture-startup retries. Firefox
21, DNR six, bookmarks three and isolated performance two also pass once. The
original state matrix passes in 40.137s with the injected 100ms write delay;
the complete financial fixture file passes all seven cases in a 123.748s span.
The previous attempt failed creation then retried (20.146 + 91.161s); those are
historical hosted observations, not matched creation timings.

Whole workflow wall is 2,823s and executed-job total is 4,579s, compared with
657s / 4,520s previously. Default shards wait 382–2,086s before runner allocation.
Other repository compatibility, real-site and PR workflows were active in that
period. Shared capacity contention is plausible; API queue timestamps prove the
delays but do not establish a specific quota or assign their cause to one job.
Do not call this whole-CI speedup or compute savings. `queue-summary.json` retains
each queue and execution interval, separately from actual test spans.

[Full Test 46184841722](https://github.com/qixing-jk/all-api-hub/actions/runs/46184841722)
on the same head passes all six shards and the expected-file/coverage integrity
gate: 2,194 files, 35,899 tests passed, two skipped, no errors/failures in JUnit.
Account storage 290 and fixture generator 17 pass remotely. Local affected tests
356/356 and original financial E2E 30/30 pass. Exact Chrome 114.0.5735.133 repeats
the delayed-write state matrix twice in 41.94s with no retries. That experiment
uses the same retained pre-merge build as the other seventh-round checks; the
later main merge does not retroactively expand its validated inventory.

Commit gates, affected ESLint/formatting, TypeScript compile and Knip pass.
Retain `artifacts/seventh/final/`, `final-{run,jobs,audit}.json`, queue summary,
CLI inventory, unit JUnit/merge logs, permission/Firefox logs, before/after JSON,
red/green logs, Chrome 114 output and the build metadata through review.
`python artifacts/seventh/audit-hosted.py final --require-clean` reproduces the
inventory, unchanged-skip, retry and completed-workflow checks.

## Eighth investigation: all CI workflows and browser checkpoints

The user explicitly extended the scope to scheduled real-site/browser-compatible
jobs and all CI, and reminded us that different browser versions had exposed
different defects. No version or frequency reduction is made. Main advanced by
one unrelated Russian-locale commit; a normal merge integrates `a02649d5fc` as
`8f4033d88a` before further implementation. Scheduling/build/setup owners are
unchanged by that merge. Its new locale E2Es are outside seventh-round inventory.
Compile and Knip pass on current candidate `2199362484`.

The original matrix commit `5e70dc14f0` already states a separate reason for all
eight versions. The current source still distinguishes native `browser` from
`chrome` in `browserEnvironment.ts` / `browserAsyncApi.ts`, capability-checks
`sidePanel.open`, and preserves text selections after native DOM moves. A test
passing in the minimum and newest browser cannot establish every intermediate
runtime behavior. The evidence supports keeping these checkpoints while
optimizing their execution; it does not prove every test needs every checkpoint.

| Chrome checkpoint | Original selection rationale | Concrete retained evidence / assessment |
| --- | --- | --- |
| 114 | Side-panel support floor | Older CSS wrapping/subgrid, Cookie partition-key fallback, callback APIs and permission-reload failures; browserApiCompatibility, buttonSizing and accountLoginConfiguration own regressions. |
| 116 | sidePanel.open plus worker lifetime changes | PR 1765 records the old-worker-close failure on 114 and 116; first supported side-panel operation differs from 114's unavailable branch. |
| 120 | 30-second alarm support and worker lifecycle | Alarm boundary remains relevant to background scheduling; no evidence in this audit establishes it is redundant. |
| 122 | Broader extension Promise API support | Hybrid callback/Promise path and older-layout checks exist; PR 1454 validated native button wrapping on 114, 122 and current Chromium. |
| 144 | Reported messaging compatibility issues | Current moveVerificationPortalHost additionally documents native moveBefore losing textarea selection on 144; verificationTools exercises editor continuity. |
| 147 | Last checkpoint before native browser namespace rollout | Preserves the pre-rollout branch next to 148; no equivalence proof justifies removing it. |
| 148 | Native browser namespace / Promise listener boundary | Current browser helpers select a distinct native-Promise path; recent 148 financial sorting exposed an optimistic-update/reload test race. |
| stable | Current users' moving browser target | Latest retained scheduled log resolves this to Chrome for Testing 158.0.8127.88, distinct from fixed 148. |

Sources: original matrix commit and current parser; PRs
[1454](https://github.com/qixing-jk/all-api-hub/pull/1454),
[1624](https://github.com/qixing-jk/all-api-hub/pull/1624),
[1765](https://github.com/qixing-jk/all-api-hub/pull/1765), and
[1952](https://github.com/qixing-jk/all-api-hub/pull/1952).
Chrome's official [side-panel reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
and [worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
provide API boundary context. Historical failures support relevant regressions;
they do not automatically prove each was exclusive to the observed version.

Latest completed scheduled sample on `7dce5bd68a`: compatibility run 46093530089
uses 26 jobs (24 browser shards plus matrix/build), 603.65 executed runner minutes;
real-site 46095816347 uses 22 jobs / 43.30 minutes; Safari 46096079889 uses one job /
8.32 minutes. These are execution seconds, not rounded or OS-weighted billing.
Compatibility's bulk is test execution (roughly 17–29 minutes per shard), while
its shared cached build takes 17s. Rebuilding consolidation is already present.

### Implemented real-site setup reuse

`2199362484` replaces the repeated Playwright version/cache/install
configuration with the existing `.github/actions/setup-unit-test-browser`
action and `channel: chromium`. That action installs the browser, probes its
actual launch and installs host libraries only for recognized missing-library
errors. Unexpected crashes/timeouts and failed recovery still fail the job.
Test/target selection, credentials, cleanup, retries and screenshots are unchanged.
The existing executable-action tests pass 12/12; existing scheduled/matrix tests
pass 43/43. No new abstraction or duplicated readiness check is introduced.

[Candidate 46188559443](https://github.com/qixing-jk/all-api-hub/actions/runs/46188559443)
runs all 20 targets. All 20 preparations succeed using existing host libraries.
Against the just-completed [main run 46184848558](https://github.com/qixing-jk/all-api-hub/actions/runs/46184848558),
aggregate preparation including browser cache restore/post falls from 282 to
124s (-56.0%); per-job median 13.5 to 6.0s. The individual install stage alone was
208s on main. Different runners/caches prevent treating 158s as a guaranteed
per-run saving; the directly observed removed work and same-step comparison
support keeping this small reuse change.

Outcome audit: 18 targets pass, OneHub has the same seven missing-credential
skips, CTFile fails twice on HTTP 403 with an authentication-failure toast.
The inspected screenshot is local private evidence; no secrets are republished.
A [main control 46189362746](https://github.com/qixing-jk/all-api-hub/actions/runs/46189362746)
using the original setup subsequently passes. This does not explain the transient
403 or establish that retries fix it. The [candidate targeted control 46189743912](https://github.com/qixing-jk/all-api-hub/actions/runs/46189743912)
also fails twice with the same 403. Temporarily reverting only the setup change
on this branch as `16315bad73` and running [old-setup control 46190548596](https://github.com/qixing-jk/all-api-hub/actions/runs/46190548596)
reproduces the same 403 twice. This falsifies the new setup as a necessary trigger;
it does not isolate the branch/background-fixture differences from server or
runner conditions. The exact optimized workflow is restored afterwards. No
403 ignore, credential change, skip, timeout increase or retry-policy change is
made. CTFile remains an unresolved medium-priority real-site acceptance gap;
owner is the existing WebDAV original E2E and connection test. Close it with a
safe request/status diagnosis and demonstrated real provider pass on the candidate,
while preserving the failure evidence and meaningful authentication checks.
The unchanged original CTFile case also passes locally on the current branch
and shared configured environment in 11.6s (8.4s test body), with one worker and
zero retries. The real connection, upload overwrite, native readback, download
import and cleanup all execute. Local credentials/network may differ from hosted
secrets/runners; this cannot turn the failed hosted evidence into a pass.

### Other cost candidates and boundaries

- Real-site OneHub still installs dependencies/browser before discovering absent
  credentials and skipping seven tests. Moving prerequisite detection earlier is
  a candidate, but requires keeping skip visibility and partial management-test
  credentials distinct. It is not changed in this iteration.
- Safari's sampled cache-save post-step takes 177s compressing/uploading a 642MB
  pnpm store, versus 218s native test execution. One cold-cache observation is
  insufficient to disable caching; compare warm restore benefit and frequency
  before adding a cache policy. Safari product/API coverage remains intact.
- Quality, docs, permission-warning, release/nightly and PR jobs are included in
  the audit inventory. Existing build reuse and path gates must be retained.
  No release safety gates or default Firefox checks are removed. Samples from
  unrelated commits/cancelled PRs cannot establish a controlled saving.
- Browser worker concurrency is being measured locally on exactly the same four
  financial/density files, same build and fixed Chrome binaries, retries zero.
  No scheduled default change is accepted on endpoint samples alone. Historical
  four-worker contention was a real issue, so measure aggregate work and startup
  retries along with wall time, then require hosted compatibility evidence before
  promoting a default. The isolated performance phase remains one worker.

Retain local baseline/candidate job JSON and redacted GitHub logs under
`artifacts/seventh/` (initial audit) and `artifacts/eighth/` (new comparisons),
including CTFile failure/control evidence. Matrix rationale and measured decisions
are maintained here rather than in a new durable agent instruction. No new PR.


### Completed worker experiment and retained decisions

Fresh current build after the main merge, Windows, fixed Chrome for Testing
114.0.5735.133 and 158.0.8127.88, the same original four financial/density files,
33 cases each, retries zero. Commands differ only in browser path, worker count
and separate output locations. All four runs pass 33/33 without test/fixture
startup retries. The build dependency is intentionally skipped in each run;
it is not a skipped product case.

| Browser | Workers | Wall seconds | Sum of test durations |
| --- | --- | --- | --- |
| 114 | 2 | 270.82 | 516.65 |
| 114 | 4 | 202.23 | 734.37 |
| 158 | 2 | 261.10 | 505.88 |
| 158 | 4 | 180.22 | 642.51 |

This supports possible feedback-latency gains, but greater contention increases
aggregate test durations by 42.1% and 27.0%. Windows endpoint samples do not prove
Ubuntu full-matrix stability or compute savings. Keep the scheduled default of
two workers, all eight versions, three compatibility shards and one isolated
performance worker. Manual four-worker dispatch remains available as before.
Retain `compat{114,158}-w{2,4}.json`, their output directories and
`concurrency-comparison.json` in `artifacts/eighth/`.

The concurrently completed [main compatibility run 46184827506](https://github.com/qixing-jk/all-api-hub/actions/runs/46184827506)
is additionally useful evidence for caution: 23 browser jobs pass, while Chrome
148 shard 2 fails the flaky-test gate after a 30s native-check-in identity-mismatch
assertion passes only on retry. That is an observed version-specific result in
one run, not proof the defect can occur only on 148. Keep its failure log under
`artifacts/eighth/latest-compat148-failure.log` for focused future diagnosis.
Do not use a reduced version matrix to hide this failure.

Review recommendation: retain the atomic financial-fixture write (local red/green,
complete clean Test/E2E on its exact implementation head) and small real-site setup
reuse (all 20 launch probes succeed; observed preparation drops 56%). Keep the
real-site authentication gap explicit. Do not promote worker defaults, remove
browser checkpoints, change release gates or discard cold Safari caching based
on these incomplete cost/coverage comparisons. The new source build and whole
branch are not a new exact-head full-CI pass: seventh evidence is on `078aa27187`,
real-site is on `2199362484`, and later commits only merge main, temporarily revert
and restore that setup, and document the evidence. No PR is opened.

## Ninth investigation: avoid preparing unavailable real-site targets

Baseline `599a29cbeb` merges main `7cabf0a6a1` (release metadata/changelog only)
into the experimental branch. All eight Chrome versions, daily scheduling,
three compatibility shards, two workers and existing assertions remain intact.

### Rejected density batching experiment

On the same fresh build, Chrome 114.0.5735.133, two workers, zero retries and
tracing enabled, run the original three `densitySettings.spec.ts` cases twice.
The baseline passes 6/6 in 171.12s (sum of test durations 321.90s). Replacing
individual button visibility/geometry reads with Playwright's visible filter
and one `evaluateAll` also passes 6/6 but takes 191.98s (sum 363.81s). No test or
fixture startup retries occur. This does not establish a benefit; revert the
experiment completely. Do not attribute the difference to a proved root cause
from one pair. Retain reports and traces as `artifacts/ninth/density-{before,batch}*`.
The command is `pnpm exec playwright test e2e/densitySettings.spec.ts
--project=chromium --workers=2 --retries=0 --repeat-each=2 --trace=on
--reporter=json --output=<unique directory>`, with `AAH_SKIP_E2E_BUILD=1` and
the fixed Chrome 114 executable. Resize sequencing and reduced-motion behavior
are unchanged; neither gets a new speed claim.

### Real-site prerequisite check

The existing environment-export command already detects absent required
secrets. In [baseline run 46188559443](https://github.com/qixing-jk/all-api-hub/actions/runs/46188559443),
OneHub still spends 58s installing dependencies, preparing Chromium and running
seven skipped cases. Move that existing command before checkout/setup and emit
an explicit `runnable` output. Only account, WebDAV and Gist targets with missing
required credentials bypass setup/execution. They retain a warning and a job
summary saying no browser tests ran, including missing variable names only.
Configured targets and managed targets retain their original tests; the latter
may have partial flows or alternative credentials. Unknown future kinds also
continue to their test runner. A wrong nonempty credential is not a reason to skip.
Shared extension building still runs, so an all-unconfigured selection does not
avoid that cost. No new credential parser or setup abstraction is introduced.

| Outcome | Before | Expected after | Evidence |
| --- | --- | --- | --- |
| Missing all OneHub credentials | Setup and seven skipped tests | Explicit prerequisite skip before setup | Actual Bash command test fails before the output exists, then passes; `prerequisites-red.log`, `prerequisites-green-first.log` |
| One missing account/WebDAV/Gist prerequisite | Test runner skips | Same unavailable target reported without setup | Seven executable Bash cases; no secret values in stdout/stderr/summary |
| Configured account/WebDAV/Gist | Original tests run | Same credentials exported and original tests run | Nine target cases execute the command, check runnable output and credential preservation |
| Partial managed credentials or future kind | Runner selects applicable tests | Preserve runner selection | Two executable command cases |
| Workflow wiring | Check after installation | Gate all seven expensive steps after decision | Scheduling test guards actual YAML ordering and conditions |
| Responsive density contract | Six original cases pass | Unchanged | Rejected experiment removed; original file has no diff |

`pnpm exec vitest run tests/scripts/scheduledE2eScheduling.test.ts
tests/scripts/realSiteE2eMatrix.test.ts` passes 63/63 in 2.63s. This includes 20
new prerequisite/routing cases and the 43 existing selection/scheduling cases.
Keep all ninth raw outputs in ignored `artifacts/ninth/` for review; preserve
this decision/evidence entry in Git. No UI rendering change requires new images.
Hosted verification and measured skipped-job savings are pending at this point;
the earlier CTFile HTTP 403 and Chrome 148 native-check-in flake remain explicit
gaps, and this workflow change does not claim to fix either.

### Ninth hosted prerequisite acceptance

[Real-Site E2E 46193667827](https://github.com/qixing-jk/all-api-hub/actions/runs/46193667827)
on `3463b48be4` completes successfully: 19 configured targets run 77 original
tests, all first-pass, zero retries. OneHub alone skips at the explicit missing
credential check. Its job takes 5s versus the retained 58s baseline; checkout,
download, package/browser setup and test execution all show `skipped` in the
Actions step records. This is a directly verified 53s removed from an unavailable
target, not a whole-workflow speed claim. Shared build still takes 65s.
CTFile's original upload/overwrite/readback/import/cleanup case passes in this
candidate run without retry; prior HTTP 403 failures remain unexplained and their
artifacts are retained. Current acceptance is green; no authentication defect is
claimed fixed. Retain `real-site-{run,jobs,audit}.json` and `real-site.log` locally.

### Cache pressure and bounded module-cache writes

Live cache inventory on 2026-11-29 (Singapore time) contains 200 entries and
10,697,077,697 bytes. Compiled unit-test modules account for 127 entries and
9277.7 MiB (9.06 GiB): main 30/2166.1 MiB, PRs 91/6659.0 MiB and the experiment
branch 6/452.6 MiB. Safari's same pnpm key misses on November 27 and 28, despite
successful saves, and takes 214s/177s in post-setup. An older warm restore takes
42s; the new same-branch baseline below misses again and spends 168s saving.
This is consistent with cache eviction pressure, not proof of which cache
displaced Safari. No caches are deleted or repository quota changed.

GitHub [documents](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)
that PR merge-ref caches cannot serve other PRs. `dcb9ab3159` retains all module
restores and the existing invalidation keys, but saves only a default-branch
update or a completely cold prefix (`cache-matched-key` empty). The latter
exception lets a dependency/configuration/Node-upgrade PR warm its first cache;
later source commits reuse it without uploading another six snapshots. The
[official restore output](https://github.com/actions/cache/blob/v5/restore/action.yml)
distinguishes exact and fallback matches from a true miss. New/changed modules
still transform, and every test/coverage probe still runs. Long-lived branches
will re-transform changes since their shared/first snapshot; this is the concrete
tradeoff for reduced cache churn. Main remains the shared cache producer.

The workflow-contract test fails before the writer restriction, then passes.
Scheduling/matrix checks now pass 64/64. Retain `cache-{red,green}.log`, cache
inventory JSON and historical Safari logs under `artifacts/ninth/`. A fixed-profile
Test baseline runs as [46194251942](https://github.com/qixing-jk/all-api-hub/actions/runs/46194251942)
on `3463b48be4`, using `durations_cache_key=unit-test-durations-46184841722-1`.
The candidate must retain complete reports and skip six repeated saves after
restoring a cache. Existing branch cache warmth prevents claiming a causal
overall test-speed delta; report actual avoided uploads separately.

### Safari internal accessibility experiment

`1b9b1020b8` keeps all selectors/actions/output and removes full unused AX
snapshot construction from commands returning only an exit status (`press`,
`enable`, `extension-enabled`, `close-window`, `authenticate`). Diagnostic
commands retain their full snapshots. The original smoke/authorization/
activation/workflow contract tests pass 58/58 locally with
`AAH_SAFARI_TEST_PYTHON=C:/Users/THINK/.pyenv/pyenv-win/versions/3.10.4/python.exe`.
The initial eight activation failures used Windows' `python3` Store stub;
the supported interpreter override resolves them without changing test code.
Windows cannot compile AppKit Swift, so local contracts are not native acceptance.

The current-build [baseline 46193899422](https://github.com/qixing-jk/all-api-hub/actions/runs/46193899422)
passes all original native scenarios: job 475s, setup 82s, native test step 189s,
post-setup cache save 168s. Preserve its report, screenshots and log under
`artifacts/ninth/safari-before*`; candidate native verification and stage comparison
are required before retaining this optimization. Compare accessibility stages
separately from compiler, cache and runner variation.

### Native identity failure evidence

Review of Chrome 148's earlier hosted failure shows `messageKey` absent until
about 24s after Run Now, then terminal `nativePageTriggerFailed`; the assertion
continues six more seconds. The passing retry obtains the intended mismatch in
1.881s. This establishes an internal delayed failure, not its cause. First-attempt
trace is absent under the existing on-first-retry policy; the preserved trace
belongs to the successful retry. A 20s load plus 3s document fallback budget is
consistent with the delay, but not proof that it fired. Local original exact
Chrome 148.0.7778.178 passes 12/12 at two workers and zero retries in 49.54s.

The original E2E now attaches selected result fields including `rawMessage`,
fixture counters and scoped tab URLs only on failure, before teardown. Other
tabs are replaced by a placeholder; query/hash and credential fields are omitted.
Capture errors cannot mask the original failure. Assertions, timeout, no-click
and no-PoW checks remain unchanged. At the same approved E2E seam, a temporary
reason-code mismatch first demonstrates the missing attachment; with the change,
the identical failure retains validated diagnostics. A second injected capture
error leaves the assertion as the reported error. After removing both mutations,
the original case passes in 5.156s with zero retries and no diagnostic attachment.
Retain `native-diagnostics/validation.md`, JSON reports and before copy locally;
the maintained test is the regression protection. No root-cause fix is claimed.

### Completed module-cache acceptance and Safari follow-up

[Candidate Test 46195494215](https://github.com/qixing-jk/all-api-hub/actions/runs/46195494215)
on `8376f94118` succeeds. Baseline and candidate have exactly the same 2195
unique files and shard membership; candidate passes 35958 tests (one additional
workflow assertion), with the same two skips, zero failures and zero retries.
All six coverage blobs, completeness checks, merge and Codecov uploads pass.
The frozen timing profile is byte-identical, SHA256
`7b00f514125971af54fae029250b9efca530ec6f1d9aabb8a4518a4cdcc1fe0a`.

| Measured work | Baseline | Candidate |
| --- | --- | --- |
| Module cache restores | 6, 22s aggregate | 6, 25s aggregate |
| Module cache saves | 6, 478787348 bytes (456.61 MiB), 17s aggregate | 0, 0 bytes, 0s |
| Unique test files | 2195 | 2195, identical shard membership |
| Passed / skipped / failed / retries | 35957 / 2 / 0 / 0 | 35958 / 2 / 0 / 0 |
| Workflow / executed-job seconds | 577 / 2140 | 755 / 2276 |

The candidate restores the six `d7331b...` caches produced by the baseline.
This verifies avoided repeated writes and preserved execution; it does not prove
a whole-run speed gain or future Safari cache retention. The cold-prefix branch
remains available for a genuinely unmatched dependency/configuration cache.
Retain `unit-before/`, `unit-after/`, `unit-cache-comparison.json` and the local
audit utility under ninth artifacts. No old cache is deleted to force this result.

The first Safari candidate [46195499206](https://github.com/qixing-jk/all-api-hub/actions/runs/46195499206)
fails after Swift compilation and the first five native checks pass: switching
to Advanced is immediately followed by enabling `Show features for web developers`.
That command returns 1. The inspected failure screenshot/AX JSON then shows the
Advanced pane and the unchecked target. Removing snapshot work may expose missing
readiness; this is not accepted as a speed improvement. Preserve `safari-after*`
as the failed experiment; comparison tooling rejects its incomplete scenario list.

`c9a4c31ab5` reuses the driver's existing `waitUntil` to wait up to five seconds
for a matching actionable `press`/`enable` target, reacquiring the AX tree on each
read. It then dispatches one action. There is no repeated press or arbitrary
sleep; existing selected-control, scope and checkbox-readback rules remain.
Authentication/diagnostic modes retain their existing handling. The original
56 smoke/authorization/activation contracts pass; native Swift acceptance runs
as [46196464837](https://github.com/qixing-jk/all-api-hub/actions/runs/46196464837).
That result and the native stage comparison are completed below.

### Final Safari acceptance and ninth-round disposition

[Safari 46196464837](https://github.com/qixing-jk/all-api-hub/actions/runs/46196464837)
on `c9a4c31ab5` passes all 12 original native checks in attempt 1, including
Show-features enablement, Developer settings, extension activation, native Cookie
isolation, toolbar Popup, Popup-to-Options navigation and account management.
The 140 hosted contract tests pass without failures/errors. Both baseline and
candidate use Safari 27.2. Four required screenshots are retained without capture
retry logs. Review confirms Developer pane reached (the containing app overlaps
part of that screenshot), the installed extension checkbox enabled, and the real
Popup and account-management page rendered. The AX checks and native observations
provide the assertions; screenshots are supporting evidence.

| Safari measurement | Baseline | Final candidate |
| --- | --- | --- |
| Action-related phases | 64.285s | 28.757s |
| Settings accessibility | 17.623s | 6.564s |
| Trial extension activation | 39.090s | 18.460s |
| Native step | 189s | 97s |
| Build phases inside native step | 105.434s | 59.603s |
| Dependency setup / post-cache | 82s / 168s | 61s / 0s |
| Job | 475s | 177s |

The action-stage reduction is 35.528s (55.3%) in this pair. It includes stage waits
and screenshots, so it is not a pure AX benchmark or a guaranteed daily saving.
Compiler/runner variation and the warm dependency cache explain other timing
changes; do not attribute the 92s native or 298s job delta solely to this change.
The bounded target wait also directly closes the failed intermediate experiment's
readiness gap. Retain the small lazy-snapshot and target-wait changes based on
this completed original-flow acceptance and observed action-stage benefit.

Keep `safari-ready*`, `safari-ready-comparison.json`, failed `safari-after*`,
original `safari-before*` and the local comparison utility for review. The latest
Swift-only commit does not affect the already completed full unit-test run or
real-site workflow; those retain their exact tested-head identities above. No
fresh eight-version compatibility run was needed for this Safari-only execution
change. The Chrome 148 underlying failure is still unproven/unfixed; only the
diagnostic gap is addressed. Density batching remains rejected. All eight Chrome
versions, daily frequency, three compatibility shards, worker limits, test
assertions and existing artifact policy remain in place. No PR is opened.

Final task-owned changes are committed and pushed on the authorized experimental
branch. Preserve this maintained report in Git and all ninth raw evidence locally;
leave unrelated scratch untouched. The code/tests and this decision record cover
the findings; no additional durable agent rules are needed.

## Tenth investigation: recorder cache and original test execution

Start from `f6f2433511`; merge main `65eecfbfc3` as `75ce571dc0` before new
measurements. Main adds notice/layout and shared-translation work, including
new original E2Es, but changes no shared runner/cache contracts. The merge is
clean; the fresh default extension build finishes in 21.4s. Older inventory
counts and builds are not acceptance for the merged tree. Three agents investigate
independent unit, E2E and workflow surfaces; root integrates and owns publication.

### Preserve browser coverage while caching only its recorder

The compatibility workflow downloads Chrome using `setup-chrome`, but restores
the entire Playwright browser directory solely for `playwright install ffmpeg`.
In retained run `46184827506`, representative Chrome 148 and stable jobs restore
293180595 bytes each; all 24 restore steps total 87s (median 3s). The official
Linux recorder archive is 2302701 bytes and installed Playwright resolves it
inside `ffmpeg-1013/`. `53002a7383` changes only that workflow's cache path to
`~/.cache/ms-playwright/ffmpeg-*` and a separate OS/architecture/Playwright-version
key. The installation command remains mandatory; cold caches still download it.
No broad restore prefix imports unrelated browser binaries. All eight Chrome
versions, daily scheduling, three shards, worker settings, ordinary page video,
failure artifacts and test selection remain unchanged.

The existing workflow contract test fails before the scoped cache, then passes;
64 scheduling/matrix tests pass. Retain `ffmpeg-cache-{red,green}.log` and hosted
evidence in tenth artifacts. A full 24-job cold/warm transfer saving is an estimate
until the dedicated cache size is observed remotely; no 87s guaranteed saving is
claimed. Chrome dependency installation is left intact: the old setup totals
433s, but includes downloads and upgrades and requires a separate eight-version
launch/recovery experiment. Duplicate performance artifacts are low ROI (~1.6 MB,
14s per full matrix), so they are not changed here.

### Run fake retry timers without real polling

`685e7a06b4` changes only `tests/services/accessTokenSiteTab.test.ts`. Its original
`vi.waitFor` advances fake retry time one interval per real timer tick in installed
Vitest 5.1.0. `vi.runAllTimersAsync()` drains the bounded existing timer queue;
production delays and all original assertions remain unchanged. The closed/
redirected-navigation cases now finish polling before asserting no message or
injection. A retained diagnostic shows the old redirected assertion point leaves
one pending timer and completed polling leaves zero.

All three baseline and final samples run the same original 20 test identities,
20 passed, zero failures/skips/retries, one worker, no coverage:
`pnpm exec vitest run tests/services/accessTokenSiteTab.test.ts --maxWorkers=1
--no-coverage --reporter=default --reporter=json --outputFile=<unique sample>`.
Node 24.22.2, pnpm 12.6.0, Windows; source baseline `75ce571dc0`.

| Median of three matched samples | Before | Final |
| --- | --- | --- |
| Test file | 21.299s | 0.222s |
| Vitest including startup | 22.39s | 1.08s |
| CLI wall | 23.057s | 1.615s |

ESLint and Prettier pass. This removes 21s of real waiting in this file, not a
measured whole-workflow delta. Original source, final hashes, all reports and
timer diagnostic remain in `artifacts/tenth/unit-access-token/`. Other potential
fake-timer hotspots (`passwordUi`, PM-API polling) are left for fresh measurements;
their old hosted durations alone do not justify edits.

### Schedule isolated recovery cases within the existing worker pool

`247fd49878` applies the existing `parallelizeShardableSpec()` helper only to
`newApiAccountRecoveryUserFlow.spec.ts`. Each case owns a test-scoped browser,
dynamic-port HTTP fixture and page-local clipboard. No OS clipboard or shared
account is used. The same 12 cases/assertions/deadlines run in the same original
file. Default installed Chromium 156.0.8078.4, workers 2, retries 0, trace off,
same fresh extension: baseline 115.210s wall / 112.886s sum of test durations;
candidate 67.167s / 127.774s, both 12/12 first-pass. Work overlap raises summed
durations by 13.2% while reducing file completion by 41.7%; no CPU-efficiency
claim is made. Chrome 114.0.5735.133 also passes the entire 12-case file once
in 58.269s without retries.

The initial repeat-each=2 baseline passes 24/24 in 118.014s, but is excluded from
the scheduling comparison because Playwright can put each serial repeat on its
own worker. Preserve it alongside the valid before-single/after-single outputs
as `artifacts/tenth/recovery-*`. This is a measured in-file scheduling change;
the global worker limits and fixture behavior remain intact.

### Wait for transient overlays only for requested screenshots

`verificationTools.spec.ts` previously waited for a model-loading success toast
to disappear even when visual capture was disabled. Move that wait and pointer
positioning into the existing `captureVisualViews.beforeCapture` callback. Saved
history, restored content, header/badge geometry, missing-result regions, probe
switching and new drawing/request assertions remain outside the callback.

The same six original history-restoration cases, two workers, retries zero and
trace enabled pass first try: 26.719s wall / 39.315s summed durations before,
16.827s / 23.948s after. Baseline traces contain 10.011s of toast-disappearance
waiting across three account cases; ordinary candidate traces contain none.
This is a local six-case comparison, not a whole-CI timing claim.

Opt-in capture runs the original generated/account case successfully in 12.108s.
All seven expected PNG checkpoints and metadata hashes match; the first capture
waits 3.318s for the toast, with the three subsequent viewport waits under 10ms.
The agent inspected the mobile capture: restored drawing history is visible and
the toast does not obstruct it. Reuse that inspection because capture inputs are
unchanged. Both changed E2E files pass ESLint and Prettier. Raw reports/traces and
`verification-capture-audit.json` remain in `artifacts/tenth/`.

### Round-ten acceptance

| Outcome / scenario | Preserved behavior / intended change | Result and evidence |
| --- | --- | --- |
| Compatibility recorder cold installation and cache saving | Download Chrome normally; cache only recorder; mandatory recorder installation remains | Workflow regression red then green; 64 checks pass. Hosted `46198561643`: 114/stable each match 350 identities, 347 first-pass and three existing skips. Both cold installations succeed; saved cache is 2298627 bytes. A warm restore was not remeasured. |
| Token acquisition retry, cancellation and exhausted polling | Same 20 cases finish their bounded fake timers before assertions | Three matched baseline/final runs pass; median file time 21.299s to 0.222s; `unit-access-token/report.md`. |
| Native login, captcha/manual recovery and agreement handling | Same 45 cases and real DOM events; advance only existing bounded test timers | Three baseline/final runs pass; 32.541s to 0.135s median; `unit-password-ui/report.md`. |
| White-label account detection after tab-message failure | Same 83 cases; preserve all five retries before temporary-page recovery | Three baseline/final runs pass; 6.656s to 0.656s median; `unit-auto-detect/report.md`. |
| Independent account-recovery browsers | All 12 cases retain independent context, HTTP server and clipboard | Default Chromium 12/12 before and after; Chrome 114 12/12; no retries; `recovery-verification-comparison.json`. |
| History restoration without screenshots | Keep behavioral/layout assertions; omit only visual obstruction wait | Same six cases pass before/after without retries; `verification-{before,after}.json`. |
| Requested history screenshots | Wait for toast before each view and retain all checkpoints | Original case passes; seven PNGs and hashes verified; mobile view inspected; `verification-capture-audit.json`. |
| Complete merged-tree E2E inventory | No missing/duplicate test identities or hidden retry failures | E2E `46198558590` on `57297908dc` passes: 1040 default identities, 1033 first-pass and seven unchanged skips; no duplicates/missing/retries. Firefox 21 and performance two also pass with exact identity audits. DNR six and bookmarks three pass by original command/log counts. |

The completed remote measurements run the complete E2E workflow plus representative
Chrome 114/stable compatibility with one shard and two workers. These manual
inputs do not change the daily eight-version, three-shard defaults. No new PR is
requested. The prior Chrome 148 native-identity root cause remains unresolved;
the failure-only diagnostics and prior failed evidence remain intact.

### Additional bounded test-clock improvements

While hosted E2E runs, `b074777719` changes only two existing unit-test files.
The baseline for these additional comparisons is `57297908dc`; E2E/workflow
sources and build inputs are unchanged from the dispatched hosted revision.
Each file runs three times before and after on Node 24.22.2 / pnpm 12.6.0,
Windows, one Vitest worker and no coverage. All 45 password-UI and 83 auto-detect
identities pass every sample without skips/retries. The original 72 and 201
assertion matchers, arguments and negation/asynchronous modifiers are retained.

| Original file, median of three | Test duration before / after | Full CLI before / after |
| --- | --- | --- |
| `tests/services/apiService/passwordUi.test.ts` | 32.541s / 0.135s | 33.897s / 1.468s |
| `tests/services/autoDetectService.test.ts` | 6.656s / 0.656s | 8.089s / 1.990s |

Native-login tests previously waited through the two-second captcha-appearance
window and three-second missing-form poll in real time. The candidate enables
fake timers at the original Submit phase, or at Prepare for the two missing-form
cases, and drains them before the unchanged reply/assertions. Native DOM clicks,
submission, the delayed 30ms agreement update, manual recovery, identity checks
and no-API-fallback assertions still execute. A temporary diagnostic over the
entire file verifies zero residual timers in all 19 fake-timer cases and restored
real timers after all 45 cases.

The white-label case now advances the original tab-message retry clock before
awaiting detection. A temporary diagnostic observes five sends at
`[0,400,1200,2800,6000]ms`, then exactly one temporary-page request; no timer
remains, and cleanup restores real timers for all 83 cases. These diagnostics
are removed from the final source but retained with the original sources,
complete reports, hashes and final diffs under `unit-password-ui/` and
`unit-auto-detect/`. ESLint/Prettier and the commit hook's two-file Vitest gate
pass. No production delay, network response, timeout or retry policy changes.

The next PM-API candidate needs explicit ordering between network replies and
cross-day polling, so it is deferred. Removing `tempWindowPool` module resets
would need evidence that pool/lock/listener isolation remains sound; its old
duration alone is insufficient. The current changes already preserve their
contracts in the original tests, so no additional agent rules are needed.

### Completed full E2E acceptance

[E2E 46198558590](https://github.com/qixing-jk/all-api-hub/actions/runs/46198558590)
passes on exact revision `57297908dcd381e7258f8fe1e05a2fcbab0d242c`. The current
CLI inventory includes 1040 default cases in 206 files, including ten net new
cases from merged main. All eight actual shard reports match that inventory:
1033 first-attempt passes, seven existing skips, zero missing/extra/duplicate
identities, no test retries, fixture launch retries or global report errors.
The skip set matches the prior accepted run. The separately executed Firefox
21 and performance two cases also match their expected identities and pass once.

DNR reports six passes and bookmarks three, each with only its expected skipped
build prerequisite and no retries. Their successful jobs do not retain per-case
reports under the existing artifact policy; acceptance here verifies the exact
revision, original CLI and reported counts, not an independent per-title audit.
The Firefox AMO package and release-only check are intentionally not selected by
this manual trigger; they are not counted as executed validation.

All twelve newly parallel recovery cases and six changed history cases pass
first try. Hosted recovery spans 61.821s with 187.343s summed test duration;
history spans 56.730s with 73.525s summed duration. These workers share the full
suite and differ from the local matched comparisons, so no hosted causal speed
claim is based on those spans. Default shard JSON durations range 360.885 to
570.387s. The full workflow takes 820s (13m40s), including staggered runner
allocation, and 5018 aggregate executed-job seconds; it is not comparable as a
controlled benchmark to older runs. Skipped jobs are excluded from that total.

Retain `artifacts/tenth/hosted-e2e/`: all eight JSON reports, Firefox/performance
HTML, complete run/job logs, current and frozen-profile CLI inventories,
`default-audit.json`, `focused-audit.json` and `timing-audit.json`. The later
`b074777719` changes only the two separately validated unit-test files, leaving
all hosted E2E code and build inputs identical to this tested revision.

### Completed compatibility cache acceptance

[Compatibility 46198561643](https://github.com/qixing-jk/all-api-hub/actions/runs/46198561643)
passes on the same exact hosted revision `57297908dc`. Browser runtime
attachments verify Chrome 114.0.5735.133 and stable 158.0.8127.88, each with two
workers. The frozen duration profile plans 350/346/344 cases across three shards,
covering the 1040-case inventory in 206 files exactly once. This measurement runs
only shard one for the two selected versions: each HTML report matches all 350
expected identities, with 347 first-attempt passes and three existing bookmark
permission skips. There are no missing/extra/duplicate identities, test or
fixture retries, global errors, or failure/warning annotations. Performance runs
on compatibility shard two, so it is not selected by this manual sample; the
separate default E2E performance job above supplies this round's performance
acceptance. The other six compatibility versions are not rerun this round.

Both jobs start with a miss on `Linux-X64-playwright-ffmpeg-1.64.1` and install
ffmpeg successfully in two seconds. Chrome 114 saves a 2298627-byte cache;
Actions' cache API confirms the size. Stable finds the same immutable key already
saved when its post-job reservation runs and avoids a duplicate upload. That
normal concurrent save race has no failure/warning annotation. The prior broad
cache was 293180595 bytes, so the stored recorder-only archive is 99.216% smaller.
No separate warm-restore run is performed; saved size is the measured result,
not a claim of observed warm-restore latency.

The compatibility test steps take 1446s (114) and 1800s (stable), with Playwright
durations 1445.176s and 1798.670s. The workflow takes 2179s and 3397 aggregate
executed-job seconds. Earlier runs use a different source/profile/shard
assignment, so these observations do not establish a whole-suite speedup.
All eight daily versions, three shards, two workers, assertions and retry/
timeout settings remain unchanged. Raw logs, reports, runtime attachments,
frozen-profile plan, cache API response and `summary.json` are retained in
`artifacts/tenth/hosted-compat/`.

This round is ready for review within the measured scope. Cross-review finds no
shared-state or omitted-assertion regression in the three E2E/workflow changes.
Compile, Knip, targeted checks and commit/push hooks pass. The old Chrome 148
native-identity cause remains unresolved; no new claim closes it. Preserve the
raw local evidence and unrelated scratch. Final changes and this maintained
report are published on the authorized experimental branch, without a new PR.

## Eleventh investigation: bounded query waits and remaining serial files

Start at `8993316406`; normal merge `4c6988ebcb` incorporates main
`f1f72bbf99` before measurements. The two upstream commits reorganize feature
translation namespaces and update the live-browser cleanup instructions. Their
250 changed files include two E2E copy-key migrations, but no shared CI runner,
browser fixture, dependency or workflow change. The merge is clean. A fresh
`pnpm build:e2e` completes in 11.1s; all new browser comparisons use this same
merged build. The fixed original branch baseline remains at the top of this
report; this is a separate iteration baseline.

Three agents independently review original unit waits, recent E2E case/step
timings, and same-inventory 114/stable compatibility evidence. Retain research
under `artifacts/eleventh/{unit-research,e2e-research,ci-research}/`. Heavy timing
experiments run sequentially on this machine so concurrent browser/build work
does not bias the original/candidate comparison. No extra browsers, workers,
shards, retry allowances or timeout increases are selected.

### Selected experiments and acceptance boundaries

| Original surface | Intended execution change | Required preserved behavior and evidence |
| --- | --- | --- |
| PM-API provider, 36 unit cases | Advance existing bounded fake timers instead of waiting in real time | Same original assertions; real MSW request/reply ordering; one native click; unconfirmed/manual results; cross-day and failed confirmation evidence; three matched runs and timer cleanup audit. |
| Model-data hook, 72 unit cases | Remove default retry delay only in the test QueryClient | Preserve actual retry/fallback counts and production policy; unchanged hook assertions; three matched runs with representative retry sequence audit. |
| Model-list common flows, 14 E2E cases | Schedule independent cases using the existing parallel helper | Per-case browser/state/route isolation, pricing and identity assertions, 80-account list geometry, original screenshots; before/after at two workers and Chrome 114 acceptance. |
| Needle flows, eight E2E cases | Schedule independent cases using the existing parallel helper | Per-case dynamic-port servers, cross-page ownership, cancellation/disconnect, selected retry scope, history and finally cleanup; original screenshots; before/after and Chrome 114 acceptance. |

These refactor the original tests at the already authorized boundaries; they do
not change production deadlines or request semantics. Original identities and
behavior assertions remain the oracle. A failing or non-beneficial experiment
is retained as evidence and restored, rather than accepted through new retries.

### Other measured costs do not yet justify a shared-harness change

Previous compatibility run `46198561643` executes identical 350-case inventories
on 114 and stable but on independent hosted machines. Stable is slower in 315
of 347 passed cases, median ratio 1.195. Worker API probes account for 268.291s
versus 459.178s across 331 fresh contexts. Stable's first probe has median
1.364s; its later cached probes take about 3ms. On 114 the first probe often
returns before APIs are attached, with a later probe covering startup. This
does not establish redundant expensive cache validation or a safe probe to
remove. Worker replacement/permission recovery and the bounded startup deadline
remain protected. The current build's background bundle is 5.20MB; this alone
does not establish why startup differs or justify delaying application startup.

The same reports contain 94 non-Options root sleeps, totaling 28.3s per browser.
Replacing them requires a valid popup/sidepanel readiness contract and broader
fixture acceptance. That remains a candidate, not an implemented optimization.
The latest main Quality run `46200950288` spends 29s in setup, 26s type-checking,
13s linting, 6s in Knip and 20s across i18n checks; no cache defect is demonstrated.
The Xingya screenshot-obstruction wait is smaller and left for a separate
measurement. Native-focus AgentRouter cases and module-isolation-heavy suites
are less attractive parallelization candidates than the two isolated files.

### Completed original-unit comparisons

Baseline `4c6988ebcb`, Node 24.22.2, pnpm 12.6.0, Vitest 5.1.0, Windows,
one worker and no coverage. Each original file runs three times before and three
times after, with no other local browser/build benchmark competing. All samples
pass all original identities: 36 PM-API cases and 72 model-data hook cases, zero
failures/skips. The original 62 and 287 assertion matchers, arguments and negation/
async modifiers remain unchanged. This is a local original-file comparison,
not a whole-workflow speedup.

| Median of three samples | File before / after | Full CLI before / after |
| --- | --- | --- |
| PM-API provider | 11.094s / 0.082s | 13.778s / 2.667s |
| Model-data hook | 29.469s / 6.438s | 31.835s / 8.750s |

PM-API's three final-failure cases previously mocked only Date, leaving their
one-second polling wait real. They now advance the actual bounded timers before
awaiting the unchanged outcome. The unconfirmed native click similarly drains
the existing eight-second confirmation window. Temporary diagnostics execute
both complete original/candidate files with real MSW request/response events:
request failure, identity mismatch and cross-day final evidence preserve their
GET/POST order; no earlier unchecked status is reused after the final failure,
and no native click is replayed. Fake timers have no pending work before cleanup,
and real timers are restored after all cases.

The unconfirmed-click diagnostic has an explicit timing difference: real HTTP
processing makes the old polling wakeup exceed the eight-second deadline, while
the zero-latency fake clock also executes the read at exactly eight seconds,
allowed by the unchanged inclusive `<= deadline` loop. This adds one boundary
GET, preserves the original failed/manual result and one-click assertion, and
does not introduce simulated network delay to force identical counts. The
three final-failure cases now advance through the real timer duration rather
than keeping Date fixed during a real sleep; final evidence assertions remain.

Model-data tests now set the QueryClient's retry delay to zero by default without
altering its retries or the hook's production retry policy. The first blanket
zero-delay experiment failed two of 72 original cases: they explicitly observe
the first attempt before a retry. Those two tests retain the original 1000ms
delay through the local wrapper parameter. All original assertions stay intact;
the failing candidate is retained in `unit-model-data/experiment.*`. A temporary
QueryCache diagnostic records the same 29 actual retries before/after, with
identical per-test query hashes, order and failure counts.

Diagnostics are removed from final sources. ESLint, Prettier and diff checks
pass. Retain reports, three baseline/final samples, original files, final diffs,
network/retry diagnostics and environment metadata under
`artifacts/eleventh/unit-pmapi/` and `unit-model-data/`. The raw comparison scripts
remain local under `unit-research/`; they are review evidence rather than new
CI infrastructure.

### Model-list scheduling retained; Needle parallel experiment rejected

Both experiments use the same freshly built `4c6988ebcb` extension, the default
Chromium, two workers, zero retries and trace off. No other local heavy benchmark
runs concurrently. Each file is measured once in its original form and once
with only the existing `parallelizeShardableSpec()` import/call. The identities,
assertions, screenshots and cleanup are byte-for-byte identical after removing
those two added statements. Do not use these single samples as CPU-efficiency
or whole-CI claims.

| File | Original / parallel wall | Original / parallel summed case work | Decision |
| --- | --- | --- | --- |
| Model-list common flows, 14 cases | 71.016s / 38.558s | 67.398s / 71.537s | Retain: all first-pass, wall -45.7%, summed work +6.1%. |
| Needle, eight cases | 46.384s / 27.862s | 44.346s / 49.414s | Reject: default browser passes but Chrome 114 cleanup fails below. |

The combined Chrome 114 run, both files in parallel, passes 21/22 cases. Needle's
`row, Non-streaming` case fails with `Tearing down "context" exceeded the test
timeout of 61130ms` (reported duration 69076ms). Its final three review images
exist and the error names context teardown; no test or startup retry occurs.
The report was trace-off and cannot establish whether context close or profile
removal stalls. Request/server-cleanup causality is not proved. Increasing the
budget or accepting a retry would conceal this risk, so the Needle file is
restored exactly to its original source.

The final combined Chrome 114 run keeps model-list parallel and Needle original,
with two workers, retries zero and trace on: all 22 cases pass. This verifies
the retained combination; it does not prove the rejected teardown issue fixed.
The model-list fourteen cases also pass in the earlier failed combined run.
Cross-review confirms isolated case browsers, mutable routes/storage and test
output paths, including the two 80-account list cases. No task-owned Chrome 114
process, `all-api-hub-e2e` browser command line or newly created test profile
remains after final acceptance; no broad process kill or cleanup was needed.

ESLint, Prettier and diff checks pass. Keep `artifacts/eleventh/e2e-measurements/`
with original sources, build metadata, before/after reports, the rejected
`chrome114.*` reports and screenshots, and the accepted
`chrome114-needle-restored.*` report/traces. The initial unquoted PowerShell
reporter argument failed before executing tests and is retained separately as a
CLI invocation error, not a baseline measurement. No timeout/retry or browser
matrix settings are changed. Final shared-CI acceptance remains pending.

A bounded follow-up investigates the rejected cleanup failure without editing
the tracked Needle source: Chrome 114, the same merged extension build,
`--fully-parallel --workers=2 --retries=0 --repeat-each=3 --trace=on` executes all
eight original cases three times. All 24 pass once in 137.947s, with only the
expected skipped build prerequisite. Every trace's Close context completes in
133-259ms (median 192ms); After Hooks spans 519-805ms. The previously failing
row/non-streaming variant closes in 181/193/175ms. There are no global errors,
test/startup retries, remaining task browser processes or newly created test
profiles. No manual kill/delete is needed. This does not reproduce or fix the
earlier teardown timeout, and the parallel change remains rejected. Stop this
probe rather than using successful repetitions to erase the initial failure.
Keep `needle-teardown-probe-report.md`, `needle-teardown-probe-audit.json`, all
24 traces and ownership snapshots in eleventh artifacts for future diagnosis.

Full hosted Test `46204747493` and E2E `46204750229` are dispatched on exact
candidate `5e5ec12b593885b8cc8980f90f347e96ab8f9a4b`. Test uses Node 24.22.2 and
the same input duration key `unit-test-durations-46196554831-1` as successful
main control `46200950254` (`f1f72bbf99`). The control's six actual reports match
2197 CLI files, 35953 passes and two existing skips, with no duplicate/missing
files, retries or global errors; all six coverage reports and Codecov uploads
are valid. Because the branch contains prior-round changes, compare exact case
identity differences and focused timings instead of attributing every workflow
delta to these three edits. Candidate complete inventory/coverage acceptance
and the hosted full E2E result are still pending at this checkpoint.

The candidate timing profile is now confirmed byte-for-byte equal to the
control (SHA256 `63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`).
Both focused unit files pass remotely: PM-API 36 cases take 0.171s versus
11.202s on main; model-data 72 cases take 7.224s versus 30.322s. These measurements
support the local file-level findings. They do not establish overall CI savings:
the model-data shard is slower overall with a large import-time component, and
runner allocation is staggered. All original model-list fourteen and restored
Needle eight E2Es also pass once remotely; complete-run acceptance still awaits
the remaining shards and final report uploads.

### Completed full unit-test acceptance

[Test 46204747493](https://github.com/qixing-jk/all-api-hub/actions/runs/46204747493)
passes on exact `5e5ec12b59`. The six Vitest reports contain all 2197 current CLI
files exactly once, 35982 passes and the same two pre-existing visual-capture
integration skips. There are no failures, retries, duplicate files or global
report errors. All six coverage payloads are valid, the merged-report integrity
gate passes, and Codecov coverage/test-result uploads both succeed.

Against [main control 46200950254](https://github.com/qixing-jk/all-api-hub/actions/runs/46200950254),
all six file-to-shard assignments and the frozen profile bytes match exactly.
Matching case identities retain their status. The branch has 33 added and four
renamed/replaced identities, net 29, from prior branch regression coverage;
the two unit files changed this round add/remove no case. The additional tests
are not evidence of duplicated shard execution. The two existing skip identities
match exactly. Preserve the full identity explanation in
`artifacts/eleventh/hosted-unit/main-comparison.json`.

The focused hosted reductions are PM-API 11.202s to 0.171s (36 cases) and model
data 30.322s to 7.224s (72 cases), consistent with local comparisons. The prior
three test-clock optimizations also pass in this complete run. Main and candidate
workflow wall times are 570s and 1330s; aggregate executed-job time is 2094s and
2132s. Late runner allocation and variation elsewhere prevent a whole-CI speed
claim, despite the verified file-level savings. No extra suite is run solely to
obtain a more flattering wall-clock comparison.

Keep six original blobs/coverage payloads, LCOV/JUnit, all job/run logs,
`audit.json`, `main-comparison.json`, CLI inventory and frozen profiles under
`unit-main-control/` and `hosted-unit/`. No raw artifact is committed; this
maintained spec records the decision and evidence locations.

### Completed full E2E acceptance and final disposition

[E2E 46204750229](https://github.com/qixing-jk/all-api-hub/actions/runs/46204750229)
passes on exact `5e5ec12b59`. The fresh CLI lists 1040 default cases in 206 files,
with no identity differences from the tenth-round inventory. All eight actual
reports match that current list: 1033 first-attempt passes and the same seven
skips, zero missing/extra/duplicate identities, test/startup retries or global
errors. Firefox's 21 and isolated performance's two identities also match their
current CLI and pass once. DNR six and bookmarks three pass with only the skipped
build prerequisite; their successful-job evidence remains original command/log
counts because those jobs do not retain individual success reports.

The retained model-list fourteen cases all pass first try remotely; their
observed span is 42.644s and summed work 118.729s. Restored original Needle's
eight cases pass once in a 104.109s span with no teardown failure. These hosted
spans are workload/runner observations, not substitutes for the local matched
scheduling comparison. Preserve complete reports, logs, fresh CLI inventory,
frozen-profile plan, identity/focused audits and timing metadata under
`artifacts/eleventh/hosted-e2e/`.

The complete browser workflow accounts for 1072 cases across its selected
projects: 1065 first-attempt passes and seven existing skips. Its wall time is
1539s (25m39s), including about 5m14s before the build runner starts; aggregate
executed-job time is 4343s (72m23s), excluding skipped jobs. There are no cleanup
warning messages in any retained job log. This is a log-based cleanup check,
not a hosted process snapshot. `acceptance.json`, `timing-audit.json` and
`cleanup-log-audit.json` retain the final totals and limits.

All three retained changes are ready for review within this scope. Commit hooks
execute both changed unit files; compile, Knip, ESLint and formatting gates pass.
Later commits update only this report, so its code/tests/workflow inputs match
the fully tested candidate. No new browser versions, daily scheduling changes,
worker/shard limits, screenshot suppression, timeout or retry changes are added.
The Needle teardown root cause and prior Chrome 148 identity issue remain open.
The failed candidate and bounded diagnostic are retained locally for continued
investigation. These findings already have owners in tests and this report;
no additional durable agent instructions are warranted. Preserve unrelated
scratch, and publish only the authorized experimental branch without a new PR.

## Round twelve: remaining waits and incomplete network fixtures

Continue from `b95281dbb3`; the current base check remains ahead of `origin/main`
with no missing base commits. Preserve the eight daily Chrome versions, three
compatibility shards, two workers, original cases and business assertions.
Independent agents inspect unit tests, E2E cases and shared readiness; all heavy
local measurements run sequentially. Raw evidence is retained under
`artifacts/twelfth/`, outside Git. No new PR is requested.

### Native check-in clock and site-detection fixture findings

The 17 native check-in pool tests pass in all three original and three final
runs. Median file duration falls from 9.394s to 2.676s; full CLI wall time falls
from 10.354s to 3.597s. Three existing real-polling waits (four expanded cases)
now advance the already-fake clock in 50ms steps until the original response
arrives, within the same 10s bound. All 36 matcher ASTs, module reset/isolation,
messages, navigation and listener sequences are preserved. Diagnostic runs
confirm the same pending timers and no tab/window removal; the 5s idle cleanup
timer remains pending. Diagnostic code is removed before final measurements.
See `unit-native-checkin/report.md`, timing samples and diagnostic summaries.

The Shell API signature fixture omitted the newer PMplan `/api/health` probe.
MSW passed 20 requests through to the real network. The original 22-case local
run passed but took 100.062s in the file (109.368s CLI), mostly repeated 5s
network deadlines. Adding only the exact fixture-origin HTTP 404 response
produces three clean runs with median 5.060s file / 6.171s CLI. Original case
identities and all 11 matcher ASTs match. The intentional infinite public-status
response still waits for the real 5s timeout within its original 8s budget.
The planned fake-clock change to that case is not implemented.

The full original log and a representative MSW event diagnostic prove the
unhandled request; final diagnostics record 20 health requests and zero
unhandled requests. A second original benchmark was interrupted after the
cause was established and is excluded from timing results. Previous hosted
execution took approximately 5s, so the local 95s reduction establishes removal
of environment-dependent network delay, not 95s of hosted CI savings. Four
adjacent detection fixtures show the same omission in the retained hosted log;
the Rix signature, failed status probe, bypass and site-type mismatch fixtures
now supply precise negative responses for their existing origins too. Each
original representative case passes its business assertions but fails a
temporary zero-unhandled-request assertion with one `/api/health` event. After
the minimal fixture repairs, all five files / 40 cases pass both diagnostic and
final uninstrumented runs. No global catch-all handler is added. The original
intentional stalled-status deadline remains. A diagnostic CLI invocation that
selected only 22 cases is retained as partial evidence and was followed by the
explicit five-file command; it is not counted as full coverage. See
`unit-shell-signature/report.md`, `unit-related-health/` and the original/final
reports. Cross-review finds no weakened original business assertions.

### Retained browser changes and compatibility limits

Xingya's failed-session business assertions precede a toast-dismissal wait used
to stabilize a review screenshot. Only that wait, reduced-motion setup and
screenshot are now gated by the existing visual-capture flag; the original
image path and all business assertions remain. Three trace-on samples on the
same build/browser, one worker and zero retries reduce median case duration
from 7.754s to 3.309s. The removed toast wait accounts for 4.305-4.312s per
original case. All seven original cases pass once; opt-in capture passes and
retains the original 4.314s toast wait and unobstructed Failed/Set up login row
image, visually inspected. No test/startup retries, global errors, cleanup
warnings, task processes or new profiles remain. See
`xingya-measurements/report.md`, original reports, traces and ownership audit.

The public `waitForExtensionRoot` helper used the Accounts view to identify
popup readiness. Adding a call after the existing Bookmarks visibility assertion
reproduces a 30s timeout waiting for `popup-view-accounts`. Popup and sidepanel
now use their existing common scroll-container marker, which remains across
Accounts, Bookmarks and Profiles, without the fixed 300ms sleep. Options and
unknown-page behavior remain unchanged. Two existing popup cases add a helper
call after their non-Accounts view is visible; all identities and original
assertions remain. The original Bookmarks case goes red with the old helper
and green with the fix. An earlier incorrectly anchored grep selected no tests;
its retained report is a CLI selection error, not a behavior failure.

Matched original popup/sidepanel, layout and lazy-resource workflows run with
the same build/default Chromium, two workers, zero retries and tracing on.
Both 42-case runs pass first try: wall 75.086s to 71.608s (-4.63%), summed case
work 129.587s to 123.057s. The 39 fixed waits previously consume 12.985s; total
helper time falls from 29.959s to 16.224s, including the two additional regression
calls. The wall improvement is only 3.478s; this single comparison establishes
bounded local benefit, not a whole-CI percentage. Original screenshot paths
and three captures remain, with no startup/test retry or profile residue.
Cross-review confirms unchanged lazy-loading JS resource sets (144/147/153
across the original three snapshots) and deltas. Initial resource totals differ
only in four sponsor images, all present by the next snapshot. The helper
guarantees the common shell, not data, image or count-up completion; original
business and layout assertions continue to own those conditions.

Chrome 114 completes all 42 cases in 89.124s with zero test retries but one
existing fixture startup retry. The cold-dialog case's first persistent-context
launch times out at 25,001.957ms; its next launch takes 500.878ms and context
close 150.124ms. The trace retains both attempts. That particular case does
not call the changed root helper, so this does not show a helper regression
or a fixed startup problem. Do not call this run a clean first-pass result or
use it as a speed comparison. All test-owned Chrome processes and new profiles
are gone without manual kill/delete. Keep the failure visible; no blind rerun,
timeout increase or new retry is added. See `harness-measurements/` for original
sources, reports, failure traces, ownership snapshots and per-step accounting.

The possible sidepanel Suspense race is not reproduced and is not called a
fixed bug. Needle parallelism remains rejected after its earlier teardown
failure; passing follow-up probes do not explain it. Import/export's eleven
serial cases are a researched future scheduling candidate, not a retained
change this round. Complete hosted browser acceptance is recorded below.

### Completed hosted unit acceptance

[Test 46209242048](https://github.com/qixing-jk/all-api-hub/actions/runs/46209242048)
succeeds on exact `84fc78f9daab2bf931f8f3faa34b8026bf2df044`, Node 24.22.2 and
the same frozen timing cache as round eleven. Complete artifact audit confirms
all 2197 files and 35984 identities (35982 passes, two existing skips), with no
added/removed cases, changed states or changed shard membership. Profile bytes
match the prior run. The six changed files retain all 57 original cases.
Hosted Native duration falls from 10.903s to 5.140s; Shell from 5.950s to 5.188s.
Health-probe warnings fall from 41 to four, removing exactly the 37 from the five
repaired fixtures. The remaining four belong to two AccountDialog UI fixtures;
their exact task-log identities and fixture owners are recorded as future work,
not silently counted as fixed.

All six coverage-bearing blobs, fresh CLI inventory, JUnit (2197 suites,
35984 cases), and merged coverage with the same 3511 source paths are verified.
The completeness gate and coverage/test-results uploads succeed. All six shards
download the same frozen profile artifact; compiled-module cache keys also
match the prior run. Focused six-file time is 18.504s to 10.580s. The deliberate
Shell status timeout remains 5.011s to 5.009s. Overall executed runner time is
2132s to 2168s despite workflow wall time 1330s to 516s; queue and runner variance
prevent an overall causal speedup claim. Retain `hosted-unit/report.md`, logs,
original artifacts, inventory and full identity/coverage/focus audits.

The shared-browser helper and two regression calls are committed separately as
`c7935c6938`; their changes leave the unit-test inputs of `84fc78f9da` intact.
Both commits pass their hooks, compile and Knip. The helper commit also passes
the hook-selected native permission-warning check. Full
[E2E 46210457144](https://github.com/qixing-jk/all-api-hub/actions/runs/46210457144)
is dispatched on `c7935c6938`. The daily browser matrix, shard/worker counts, deadlines and
retry policies are unchanged. No new PR is created.

Read-only inspection of the retained Chrome 114 launch failure narrows it to
after process spawn and before the project's service-worker readiness callback.
Only the successful second profile has browser-protocol trace data. Absence of
a DevTools listening line proves nothing in pipe mode; the current evidence
cannot separate first CDP handshake, persistent-context initialization, and
default-page initialization/load. No additional launch is run to replace the
failure with a passing sample. `harness-measurements/chrome114-launch-readonly-report.md`
records the three falsifiable branches and minimal launch/protocol logging for
a future justified reproduction. Final zero residue does not establish when
the failed first process exited.

The latest unit reports also identify two small future candidates: a newer
Turnstile manual-recovery case uses real polling despite fake timers (2.218s),
and the BasicSettings missing-target case waits its full real 2s retry window
(2.192s). They have not been changed or measured after an optimization. Exact
owners, history and bounded original-case validation plans are retained in
`unit-research/next-candidates.md`; do not count them as delivered savings.

### Completed hosted E2E acceptance and final disposition

[E2E 46210457144](https://github.com/qixing-jk/all-api-hub/actions/runs/46210457144)
succeeds on exact `c7935c69383422d44b512e9713dbe687074abb86`, including final
duration-profile publication. All eight default reports match the actual CLI
inventory: 1040 cases in 206 files, 1033 first-attempt passes and the same seven
skips. No identity is missing, extra or duplicated. Every file belongs to its
expected shard under this run's single frozen profile (SHA256
`2404f17beb4df71472bf3d6e131065077e935766119c156170a8fe4fd9eafee4`).

Firefox's 21 and isolated performance's two exact identities pass once. DNR's
six and bookmarks' three pass under their original commands; their successful
jobs retain counts/logs rather than per-title reports, as before. Total selected
browser coverage is 1072 cases: 1065 passes, seven existing skips, zero test or
fixture startup retries, global errors or cleanup warnings. Cleanup evidence is
hosted logs, not process snapshots. All 13 executed job logs match the tested
head. Reused special-project inventories have unchanged declaration/selection
inputs; the changed helper is verified through actual execution.

The initial local default listing included the 1135-case unfiltered universe.
Re-listing with the workflow's `AAH_E2E_SMOKE_ONLY=1` and
`--grep-invert=major pages with` yields the correct 1040 identities, matching
round eleven. Retain both lists and the corrected command: the 95-case
difference is selection scope, not missed execution.

All 42 original shared-helper acceptance cases and seven Xingya cases pass
remotely on their first attempt. Xingya's targeted session-required case takes
2.871s versus the previous 7.386s, supporting the matched local experiment.
Hosted shard profiles and assignments differ, so do not treat this observation
or the 42-case aggregate as a controlled benchmark. Full workflow wall time is
654s (10m54s); executed-job time is 4341s (72m21s), versus 4343s previously.
Queue and runner variation prevent a whole-CI improvement claim. Keep
`hosted-e2e/report.md`, all audits, exact metadata, original reports and logs.

Retain the bounded clock optimization, five exact negative network fixtures,
Xingya capture gate and shared popup/sidepanel shell fix. The round adds no new
test identities or infrastructure layer and preserves all original business
assertions. Local Chrome 114's startup retry remains explicitly unresolved,
alongside the earlier Needle teardown and Chrome 148 identity observations.
No rerun is used to erase those failures. Further candidates remain research.
This task's lessons already have regression/test owners and this maintained
report; no additional durable agent instructions are warranted. Commit and
push only this authorized experimental branch, preserving unrelated scratch.

## Round thirteen: remaining real-time waits and current scheduled failures

Continue from `4d237e163d`. Fetch confirms 53 commits ahead of `origin/main`
and no missing base commits. Three agents inspect bounded unit waits, remaining
UI network fixtures and browser cases; heavy local measurements remain serial.
Keep original daily browser coverage, shard/worker limits, test identities,
business assertions and failure visibility. Evidence lives in
`artifacts/thirteenth/`; preserve unrelated scratch and do not create a new PR.

### Completed local clock experiments

The original 18-case Turnstile-assist file passes three times before and after.
Two newer real-polling waits on an already-fake clock now advance in 50ms steps
up to the original 10s bound, stopping at the original reply or content-wait
registration. Manual verification timeout release stays under the test's
control. All 63 matcher ASTs and diagnostic message/navigation/reply/listener
sequences match; both changed cases retain their one pending pool-cleanup timer.
Median file time falls 4.831s to 2.114s, full CLI 6.159s to 3.425s. This is a
local comparison; hosted acceptance remains pending. See `unit-turnstile/`.

The BasicSettings missing-target case adopts the existing fake-timer/act pattern.
It commits the first frame, advances 1999ms and checks that the highlight
parameter remains, then advances 1ms and executes the original completion and
rendered-content assertions. The production 2s deadline and single scroll are
preserved; no timer remains at completion or diagnostic unmount. The same four
cases pass in three original and three final runs: file median 2.224s to 0.151s,
CLI 7.413s to 5.150s. All eight original matchers remain, with one new pre-expiry
assertion. The first candidate retained an unnecessary waitFor wrapper and
timed out under fake timers; its failed source/logs remain evidence, separate
from the final passing samples. See `unit-basic-settings/`.

### Completed local network isolation

The two AccountDialog UI files contain the four remaining health-probe warnings
from the previous full CI. Original diagnostic cases go red on those unhandled
requests while the original business assertions pass. Their exact fixture
origins now answer health with 404. Complete original-file diagnostics expose
three more unhandled requests: the unsupported-result case independently makes
two unavailable-origin requests, and the stock New API current-login fixture
also probes Xingya. Scoped network-error responses preserve the former failure
semantics; an exact Xingya 404 expresses the latter fixture's negative capability.
Only 18 handler lines change, with no catch-all or shared network fallback.

Both diagnostic and final uninstrumented runs pass all 76 original cases.
Unhandled requests fall from seven to zero, including all four health probes;
all 232 original matcher ASTs remain unchanged. Request sequences are not
universally identical: faster health failure lets the existing mocked refresh
chain finish, and explicit Xingya unsupported avoids one unknown-result status
fallback. The saved flags, account identity and duplicate-account assertions
remain the oracle. The final 6.57s run is acceptance, not a controlled speed
comparison. See `unit-health-ui/report.md` and `summary.json` for the red/green
sources, precise sequences and independent review.

### Reproduced old-Chrome screenshot timeout and on-demand capture

The latest scheduled compatibility run `46203320363` on main `f1f72bbf99` fails
seven jobs across three case identities. Four Chrome versions (114/116/120/122)
retry the slow-account-detection case after roughly 61s. The first retained 114
HTML report shows its cookie-notice Screenshot step consumes 50.643s, whereas
the final hidden-hint assertion consumes only 34ms after the test budget expires.
Do not attribute this failure to the last assertion or change product deadlines.
Only the retry has a full trace, and its screenshot takes 77ms. An original
Chrome 114 run with trace off, one worker and zero retries reproduces the timeout
at 61.666s. API debug logs show fonts already loaded, then roughly 51s waiting
for element stability during screenshot scroll preparation. This is evidence
of the background-page rendering stall; it does not implicate the final hint
assertion, fonts, or screenshot encoding.

Adding only `page.bringToFront()` immediately before the original screenshot
passes three trace-off original-case runs at 10.537/10.365/10.326s; the first
capture's stability/capture phase takes about 40ms. The earlier site-tab focus
needed for current-tab detection stays intact. Opt-in capture also passes and
retains the cookie-notice image plus narrow, desktop and dark views, inspected
by the browser worker. The final small change places fronting and that evidence
screenshot behind existing `AAH_VISUAL_CAPTURE_DIR`; every geometry and business
assertion remains unconditional. Default Chrome 114, current Chromium, and
capture-enabled Chrome 114 pass at 11.760/15.089/11.038s with zero retries and no
remaining test profiles. No timeout, clock-resume workaround or public helper
is added. Keep `slow-detection-measurements.json`, original logs/report in
`scheduled-research/`, per-run command/report/debug files, and the inspected
visual evidence. This repairs the reproduced case, not every old-browser stall.

### Reproduced daily-fixture date mismatch

The other three failed scheduled jobs cross UTC midnight: currency options on
Chrome 116/120 and compact daily cashflow on Chrome 114. Their first attempts
start just before midnight and all retries after midnight pass. Both fixtures
derive daily facts from Node's current day while the UI selects the browser's
current day, so a rollover can exclude the seeded cashflow. A diagnostic moves
the browser to the next local day while leaving Node/seeded facts on the prior
day. Both original UI cases fail at the same missing cashflow amounts as CI;
no deliberately failing diagnostic assertion substitutes for their UI failures.
The recorded browser-day start is 1795968000000 versus fixture start
1795881600000. This simulates the date mismatch; it does not wait for midnight.

The two files now follow the existing browser-local fixed-date pattern: capture
midnight/noon/timezone once in the browser, fix Date at that noon while leaving
timers running, and seed period windows and observations from the same clock.
Currency's four cases share this setup; only the compact cashflow case changes
in the 15-case financial file. Other scenarios' timing and actual product
rollover logic remain untouched. With the identical date-mismatch injection,
both original cases pass, with all four seeded facts on the browser's day.
Diagnostics are removed from final sources. The complete 19 Chromium cases
(plus one existing build setup) pass with trace off and zero retries; the two
original failing cases also pass on Chrome 114. No test profile remains.
See `financial-day/` for red/green source snapshots, commands, dates and reports.

### Round-thirteen acceptance inventory

| Outcome | Original problem | Retained behavior and local evidence |
| --- | --- | --- |
| Turnstile assist waits | Two fake-clock cases poll in real time | Stop bounded clock advances at original reply/content waiter; 18 original cases pass 3+3 runs, cleanup ordering preserved; `unit-turnstile/report.md` |
| Missing settings anchor | Original case spends the full real 2s retry window | Test 1999ms pending then 2000ms completion with fake time; four original cases pass 3+3 runs; `unit-basic-settings/report.md` |
| AccountDialog network isolation | Seven unhandled requests leave fixtures dependent on external failures | Five exact local route responses preserve fixture intent; 76 original cases pass diagnostic and final runs; `unit-health-ui/report.md` |
| Slow-detection evidence capture | Chrome 114 stalls at locator screenshot stability until test timeout | Foreground only for requested capture; keep unconditional layout/business checks; default and capture-enabled 114 plus current Chromium pass; `slow-detection-research.md` |
| Daily cashflow fixture date | Cross-midnight seeded facts fall outside the browser's current day | Browser-local Date/window/observations agree; same-injection original UI red/green, 19-case final and two-case 114 checks pass; `financial-day/report.md` |

Independent reviews find no blocker in the final changes. All original matcher
ASTs are preserved; BasicSettings adds one pre-expiry assertion. The screenshot
file contains 62 actual expect-rooted matcher calls (16 in the repaired case),
and the financial files contain 65 (16+49); ordinary `toLowerCase`/`toISOString`
calls are excluded from those audit counts. Temporary diagnostics do not ship.

The complete batch is committed as `f0c61f30872806705bf55359843cc2aa53b4f74e`.
The staged hook runs all four changed unit files and static gates successfully;
the push hook passes compile and Knip. The experimental branch is pushed once,
then full [Test 46214306662](https://github.com/qixing-jk/all-api-hub/actions/runs/46214306662)
and [E2E 46214311716](https://github.com/qixing-jk/all-api-hub/actions/runs/46214311716)
are dispatched. Unit comparison pins Node 24.22.2 and the same exact duration
cache key as round twelve. Both complete hosted runs and their artifact audits
pass as detailed below. Daily eight-version
compatibility, three shards, two workers, deadlines and retry policies remain
unchanged; this round does not dispatch another full compatibility matrix.

### Completed hosted acceptance and limits

Test `46214306662` passes on exact `f0c61f3087`: all 2197 files, 35982 passes
and the same two skips, zero missing/extra/duplicate identities, failures or
retries. Every identity, state and shard assignment matches round twelve. All
six blobs contain coverage; JUnit has the same 2197 suites/35984 cases, and
merged coverage retains all 3511 original source paths and LCOV records.
Completeness and coverage/test-result uploads succeed. Actual CLI inventory
matches baseline and the final source/configuration hashes. Node 24.22.2,
Vitest 5.1.0, four workers, all six restored compiled-module cache keys and
the frozen profile match the comparison run; its SHA256 remains
`63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`.
All six jobs download that run's same profile artifact and digest.

The 98 focused unit cases all pass once. Hosted file observations support the
controlled local results: Turnstile 6.224s to 4.276s, BasicSettings 2.849s to
0.679s; four-file aggregate 11.264s to 7.344s. The two network files themselves
are slightly slower, so do not claim a network speed gain. Their seven original
unhandled requests disappear and health warnings fall from four to zero.
Other suites still have 58 unrelated unhandled-request warnings (previously
65); the two largest owners are retained as future research, not called fixed.
Whole workflow wall time is 516s to 523s and executed-job time 2168s to 2303s.
Runner CPU and queue differ; no whole-CI speedup is established. Keep
`hosted-unit/report.md`, complete artifacts, identity/runtime/focus comparisons
and coverage audits. A Windows Python-launch alias issue in the offline audit
was corrected with the actual interpreter; no CI/test retry was needed.

E2E `46214311716` passes on the same head, including final profile publication.
The actual default reports match all 1040 selected identities in 206 files:
1033 first-attempt passes and the same seven skips, no missing/extra/duplicate
tests. Each of the eight actual shard contents matches the plan reconstructed
from its single frozen profile, SHA256
`042bf80363917adf9f2eab413d7ae9fe1ccc90e667fbb17e9678d2c5a585169d`.
Firefox's 21 and isolated performance's two identities pass once; DNR's six
and bookmarks' three pass under their original commands, retaining their
existing count/log-only evidence limits. Total selected coverage is 1072:
1065 passes, seven existing skips, zero test or fixture-startup retries, global
errors or cleanup warnings. All 13 executed job logs match the tested head.

All 32 cases in the three changed browser files pass once, including the slow
detection case at 19.432s. That hosted two-worker observation is not a direct
comparison with the local single-worker baseline. Whole E2E wall is 664s
(11m04s) versus 654s previously; executed-job total 4394s versus 4341s. Frozen
E2E profiles and runner conditions differ between runs, so neither timing
establishes an overall speed gain. See `hosted-e2e/report.md`, complete reports,
selection-AST/inventory provenance, shard/identity audits and logs.

Recommendation: retain the bounded waits, exact network fixtures, opt-in
foregrounded capture and same-day financial fixtures. No product logic or new
test framework is introduced, and no browser coverage is removed. Chrome 114
startup, Needle teardown and Chrome 148 identity findings from previous rounds
remain unresolved; these passing runs do not explain or erase them. The latest
scheduled main failures motivated this round, but all eight scheduled browser
versions are not rerun here. Existing source comments, regression assertions
and this report cover the lessons; no new durable agent guidance is warranted.

The independent import/export file remains a small scheduling candidate: latest
complete run has all eleven cases serial, 107.020s span / 106.830s summed work.
Per-case profiles, downloads, WebDAV stores and routes are isolated. Its proposed
existing parallel helper has not yet been implemented or measured; the repeated
scheduled screenshot failure takes priority. No saving is claimed for research.

Read-only follow-up also identifies eight remaining real-clock cases in
`tempWindowPoolWindowFallback.test.ts` whose paths each include the existing
500ms page-stability rule. Their prior hosted time totals 5.883s; approximately
4s is attributable waiting, not measured savings. Keep the proposed bounded
clock experiment and diagnostic requirements in
`unit-research/next-round-wait-candidate.md`. Older optional-key cleanup costs
are already repaired on this branch; the documented CAPTCHA grace period and
unattributed large test totals are not new optimization evidence. No extra
candidate is implemented while this batch's full CI is running.

## Round fourteen: isolated import/export and remaining fixture waits

Continue from `962dc365fc`. Fetch confirms 55 commits ahead of `origin/main`
and no missing base commits. The user's existing experimental-branch and
Actions authorization remains; no new PR is requested. Three agents own the
import/export file, remaining WindowFallback real-clock cases, and two precise
network fixtures. Heavy local tests run sequentially with an explicit slot.
Keep all original identities, assertions, browser versions, workers, deadlines
and retries. Retain raw evidence under `artifacts/fourteenth/` and preserve
unrelated favicon/UI scratch.

The latest full hosted E2E has all eleven import/export cases serial on one
worker: 92.663s span, 92.537s summed execution. This supersedes the earlier
107.020s observation as the current research baseline. Matched local samples
will test only the existing parallel-file helper, using two workers, retries
zero and trace off so rendering matches first-attempt CI conditions. Test-owned
profiles, downloads and WebDAV state are isolated; original business and
cleanup assertions remain the acceptance oracle.

The eight WindowFallback real-clock cases total 6.163s in the latest full unit
run, within a 115-case file taking 31.496s. They traverse the same existing
500ms page-stability rule; retaining fake time may remove roughly 4s of real
waiting without changing that rule. This remains unmeasured until the matched
whole-file experiment and request/cleanup diagnostics complete.

Two remaining fixture owners account for 40 unhandled-request warnings across
122 original cases. AccountDialog's 24 root-page probes need an explicit local
network error to preserve its static-route fallback. Credential reuse needs
precise negative responses for fourteen Xingya probes and two modern-PAT probes
in its non-Xingya legacy-PAT fixture. Red/green request-boundary diagnostics and
complete original-file checks must establish semantics before retention.

### Completed local import/export experiment

The only retained E2E edit imports and invokes `parallelizeShardableSpec()`.
All eleven original cases and 105 expect-rooted matcher ASTs remain unchanged.
Three baseline and three final whole-file runs use the same current Chromium,
extension build fingerprint, two requested workers, zero retries and trace off.
Original file scheduling occupies one worker; the candidate uses both. Median
business span falls 62.492s to 33.225s, and CLI wall 65.559s to 36.259s (44.7%).
Summed case execution slightly increases 62.393s to 64.626s, so the gain is
concurrent scheduling rather than fewer steps. All samples pass with no startup
retry, global error, cleanup warning or new remaining profile. Final Chrome 114
also passes all eleven cases once, CLI 35.531s. The common fixture/build inputs
are unchanged, with the valid build fingerprint checked by the CLI dependency.
See `import-export/report.md`, exact commands, sources and `summary.json`.

### Completed local WindowFallback experiment

The eight cases retain the suite's fake clock instead of switching to real
time. Unknown-domain session reading advances in 50ms steps under its original
1500ms response bound. The existing Firefox/header/JSON cases start their
original operation, advance the same 500ms stable-page interval and await its
completion. No production interval, payload, timeout or retry changes. All 115
original identities pass in three baseline and three final samples; 443 original
expect-rooted matcher ASTs remain identical. Median file time falls 11.694s to
7.763s; full CLI falls 12.608s to 8.714s. Each of the eight changed cases falls
from about 551-556ms to 50-53ms. No failed experiment is hidden.

Original/final diagnostics have identical browser/message/header/reply/cleanup
sequences and arguments. Both retain exactly one 2000ms release timer at case
completion; fake-timer count is one and the original teardown restores real
timers. The change does not drain unrelated delayed cleanup. Diagnostics are
removed before final measurements. See `unit-window-fallback/report.md`, source
snapshots, actual CLI logs and `summary.json`. Full hosted acceptance is pending.

For credential-reuse fixtures, investigation finds that returning modern-PAT
404 would cache a legacy dialect across two cases. Preserve the original
non-cached unavailable-network behavior with `HttpResponse.error()` instead;
this avoids introducing order dependence merely to suppress a warning. The
root-page response also remains a network error; the non-Xingya fixture uses
an exact unsupported response. Full diagnostics remain pending.

Other-CI inspection records Quality's short cached checks and Safari's repeated
641MB cache-save cost (about 226s). Safari's delay is archive creation, not pnpm
pruning. Round nine already restricts cache writers on this branch, a change
not yet in main. No second cache mechanism is added without evidence that it
improves retention/cost after the existing fix. Keep `ci-research/report.md`
and the exact retained job/log evidence.

### Completed local network-fixture repair

The final two-file patch adds three exact suite-local handlers: credential-page
root and modern-PAT probes return network errors, preserving their original
fallback/unknown results; the non-Xingya fixture returns explicit 404 for that
capability. The originally proposed modern-PAT 404 is rejected because it would
cache a dialect across cases. Each of the last two token-generation cases also
passes independently in a fresh process, still making its dialect probe and
original token-generation/verification assertions. No broad fallback or internal
cache reset is introduced.

The first diagnostic throws from afterEach and prevents shared RTL cleanup,
causing duplicate DOM failures in later tests. This invalid diagnostic is
retained separately and excluded from baseline counts. The corrected diagnostic
records per-case events but asserts once in afterAll after removing listeners.
All 122 original business cases then pass while the two file-level checks fail
on 30 total unhandled requests (14 root, 14 Xingya, two modern-PAT). Two root
requests occur after a per-case snapshot, so the suite-wide event collector is
authoritative. The preceding hosted run had 40 requests; local timing does not
reproduce that exact count, and it must not be invented.

With the three precise responses, the same full diagnostic passes all 122 cases
with zero unhandled requests. The final uninstrumented 122-case run also passes,
with CLI 17.080s recorded as acceptance rather than a speed comparison. Exact
request differences and AST/identity checks are retained under
`network-fixtures/`. The new actual Vitest inventory still contains 2197 files.
Complete hosted validation remains the final gate for this batch.

The final network sources preserve all 334 original expect-rooted matchers
(303+31). Ninety-nine per-case request sequences match exactly; 23 differ:
nineteen root-probe sequences can complete/repeat earlier with immediate local
errors, and four credential cases omit a status fallback after explicit Xingya
unsupported. All original behavior assertions remain; those sequence changes
are not described as identical. Independent review also verifies the corrected
red/green source hashes and the two isolated legacy-PAT paths. Retain
`network-fixtures/report.md` and `independent-review.md` with the rejected
afterEach diagnostic and original/final evidence.

### Completed hosted verification

Commit `a970c19e4644279d820ea43de7409d856f467606` contains this local batch.
The staged gate runs all three changed unit files successfully; compile and
Knip pass on push. Full
[Test 46217355243](https://github.com/qixing-jk/all-api-hub/actions/runs/46217355243)
and [E2E 46217359078](https://github.com/qixing-jk/all-api-hub/actions/runs/46217359078)
are dispatched on that exact head. Unit comparison pins Node 24.22.2 and the
same duration cache as round thirteen. Fresh actual inventories remain 2197
unit files and 1040 default browser identities; build prerequisites are kept
separate. Complete actual reports, coverage and frozen-profile membership pass
the audits below. No new PR or full scheduled browser matrix
is requested or run.

Test `46217355243` completes successfully on exact `a970c19e46`. All 2197
files and 35984 original case identities match the fresh CLI inventory and
round thirteen: 35982 passes, the same two skips, no missing/extra/duplicate
files or cases, failures or retries. All 237 focused cases pass once. JUnit
retains 2197 suites/35984 cases; all six coverage blobs and merged coverage
retain the same 3511 source paths. Report completeness and both coverage/test
result uploads pass. Node 24.22.2, Vitest 5.1.0, four workers, six compiled-module
cache restore keys and the frozen-profile SHA256 remain identical to baseline:
`63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`.

The two repaired network files have zero unhandled requests in actual hosted
logs, removing all 40 original warnings. Full-suite warnings fall 58 to 18;
health remains zero. The eight clock cases total 6.162s to 2.878s remotely,
supporting the controlled local experiment. However, their other 107 file
cases increase from 25.326s to 33.034s, and the complete file goes 31.496s to
35.922s; the three-file 237-case total goes 75.563s to 76.624s. There is no
hosted whole-file speedup claim. Whole Test wall time is 523s to 529s, executed
job time 2303s to 2130s. CPU models vary by shard (including shard six changing
AMD 9V74 to 7763), so those aggregate timings cannot be attributed to the patch.
Keep `hosted-unit/report.md` and full identity, artifact, runtime/focus audits.

E2E `46217359078` also completes successfully on exact `a970c19e46`, including
duration publication. All 1040 actual default identities in 206 files match
the fresh CLI list: 1033 first-attempt passes, the same seven skips and no
missing/extra/duplicate cases. Every actual shard membership matches the plan
from the run's single frozen profile, SHA256
`3e3c5a4eed397778d0409f5b911b1f9c52a421e3819fc230f3321827098153f6`.
Firefox's 21 and isolated performance's two exact identities pass once. DNR's
six and bookmarks' three pass with their existing command/count/log evidence.
Total selected browser coverage is 1072: 1065 passes, seven existing skips,
zero test retries, fixture startup retries, global errors or cleanup warnings.
All 13 executed job logs match the tested head; profile publication succeeds.

The eleven import/export cases now occupy four actual worker slots and pass
once: hosted span 92.663s to 47.834s. Their summed case execution rises from
92.537s to 120.756s. This supports shorter completion for the group, not reduced
work or runner consumption; local two-worker matched samples remain the causal
measurement. Hosted timing profiles, file assignments and runner conditions
differ. Whole E2E wall is 664s to 687s (11m27s), and executed-job total 4394s to
4918s. No overall CI improvement is established. Preserve
`hosted-e2e/report.md`, original reports/logs, exact selection provenance,
eight-shard audit and focused timing comparison.

Retain the three small scoped changes on the strength of matched local benefit,
unchanged assertions, independent review and complete hosted execution. Browser
coverage, shard/worker settings, timeouts and retries remain unchanged. Prior
Chrome 114 startup, Needle teardown and Chrome 148 identity findings remain
unresolved; a clean new run does not explain them. Current scheduled Safari
cache cost remains research, and real-site/all-version compatibility workflows
are not rerun for this fixture-only batch. Do not infer a native-browser or
whole-CI speedup from these checks.

| Round-fourteen outcome | Original cost or defect | Local acceptance |
| --- | --- | --- |
| Independent import/export scheduling | Eleven cases serialize on one worker | Three before/after file runs, 65.559s to 36.259s CLI median; final 114 passes all eleven; 105 matchers preserved |
| WindowFallback fixture clocks | Eight cases wait 500ms in real time | Three before/after 115-case runs, 12.608s to 8.714s CLI median; 443 matchers and request/cleanup/timer parity preserved |
| Exact AccountDialog and credential probe responses | Local 30 and preceding hosted 40 unhandled requests | Original 122 business cases pass while suite diagnostics fail; exact responses give zero; final 122 and two isolated token cases pass; 334 matchers preserved |
| Full execution, shard and coverage integrity | Partial green results cannot establish complete coverage | Complete exact-head Test/E2E audits pass, all original inventories/skips preserved, no retries or omissions, full coverage artifacts |

Independent reviews find no blocking issue in all three scoped changes. The
existing helper, test clock patterns and fixture owners provide the durable
protection; no new agent instruction or test framework is needed. Keep raw
evidence and invalid experiments local for review, tracked decisions in this
spec, and unrelated scratch untouched.

Read-only critical-path review identifies `devFinancialDisplay.spec.ts` as a
next candidate: 15 serial cases span 191.612s in the previous 610s tail shard.
Context/clock/seeded state and current capture IDs are independent; repository
history contains no explicit serial restriction. Concurrent 130-account fixture
work could increase CPU/storage pressure, so do not assume a gain. The existing
parallel helper, same-case local samples, Chrome 114 and opt-in capture must be
measured before any edit is retained. Keep
`import-export/next-dev-financial-research.md`; no change is made in this batch.

## Fifteenth investigation: serial financial cases and residual network probes

Starting head is `dd09a5a3fc`, with completed code baseline `a970c19e46` and
unchanged fetched main `f1f72bbf99`. The original branch baseline above remains
fixed. This investigation uses the existing approved CLI, browser-fixture and
original test boundaries. Raw evidence belongs under `artifacts/fifteenth/`.

The latest hosted financial-display file contains fifteen cases taking 185.821s
on one worker in shard two. Its isolated contexts, clocks and capture IDs allow
an experiment with the existing parallel helper. Preserve all cases and
assertions, measure three whole-file samples before and after on the same build
with two workers, zero retries and tracing disabled, then check Chrome 114 and
representative concurrent opt-in captures. Reject the change if execution or
capture reliability regresses. Summed work and elapsed span are separate costs.

The preceding complete Test logs retain eighteen unhandled requests. Investigate
their actual request events before adding exact fixture responses: intentional
localhost HTTP coverage must remain, and duplicated query text in a warning is
not sufficient evidence of a malformed product request. Use suite-level
diagnostics after cleanup so failures cannot interrupt shared RTL teardown.

A separate read-only review examines actual eight-shard worker occupancy and
serial tails. Do not change the duration algorithm merely because sum and span
differ. Local timing experiments share one exclusive slot. All eight scheduled
Chrome versions, their cadence, existing shard/worker settings, assertions,
timeouts and retries remain unchanged. Complete hosted acceptance is pending
until a validated batch is ready; this section does not claim new gains yet.

The actual critical shard is four: 584.463s of case span, with its last 44.998s
running only `webAiApiCheckSettings.spec.ts`. That file's five cases occupy one
worker for 77.112s. Its isolated preferences, tabs and routes and unique capture
IDs justify a second existing-helper experiment with the same three-sample,
Chrome 114 and opt-in capture checks. Financial display finishes early in shard
two, whose reported worker occupancy is already 98.2%; its local improvement
must not be described as a whole-workflow reduction. Keep the timeline analysis
in `critical-path/report.md`, `shards.json` and `files.json`.

Do not replace duration sums with file spans: the former estimate additive
worker work, whereas parallel file spans omit concurrent work. No planner
correctness defect is established. The next lower-priority login-recovery
candidate carries known old-Chrome window-lifecycle risk and is not included.

Residual request investigation distinguishes five suite-local missing failure
responses from a development-fixture isolation defect. Verified fixture
registrations still inherit real metadata-ranking origins; the planned fix
explicitly empties only `discoveryOrigins`, retaining candidate eligibility.
The original public redetection flow must first prove the unwanted request and
then prove no request while retaining its ambiguous/manual selection behavior.
The unsupported fixture does not support route discovery; do not add an
unnecessary route-discovery bypass. Normal metadata ranking and the original
production/identity guards remain part of acceptance.

### Rejected settings parallelism

The three unchanged serial settings samples pass in 66.461/65.426/63.982s.
The first helper-only candidate passes in 36.669s, but the second needs a
25-second Chromium persistent-context launch retry and cannot remove its first
profile's locked file. Its eventual five passing cases and 57.296s CLI are not
clean acceptance. A third run had already started before that warning was
inspected; retain it as an additional experiment, not a replacement sample.
Remove this scheduling change and cancel its planned parallel 114/capture
acceptance. Keep the startup/cleanup evidence locally; the cause is unproven.
One separately labelled trace of the original serial slow case will examine
its internal waits without claiming that another pass fixes startup reliability.

### Completed financial-display local acceptance

The retained edit adds only the existing parallel helper import and call. Three
same-build complete-file baseline/candidate runs retain all fifteen case
identities and 49 expect-rooted matchers. Median CLI falls 47.354s to 29.104s
(-38.54%); case span falls 43.817s to 25.606s. Summed work rises 43.715s to
48.728s (+11.47%), so this improves group latency with additional contention,
not proven runner savings. All ninety measured browser executions pass once.
Chrome 114 passes the full fifteen cases in 31.227s with no retries or warnings.

Two original cases also pass concurrently on Chrome 114 with capture enabled.
All eleven declared checkpoint IDs and eleven context images are present once,
with matching metadata/hashes, and were visually inspected. The current mixed
matrix has 43 accounts; do not reuse the older approximate 130-account note for
this file. Capture takes 10.019s, without deadline, focus or readiness changes.
All 107 executions have no startup retries, cleanup/global warnings, new
profiles or remaining browser processes. Keep `financial-display/report.md`
with expanded images, source preservation, commands and raw evidence. This
after-only capture check establishes scheduling reliability, not a UI change.

### Completed network and fixture isolation repair

Five exact suite-local failure handlers replace unintended requests to Xingya,
usage-log/statistics, RelayFor timed quotas and Dahl usage endpoints. They return
network errors rather than introducing success or a cached unsupported result.
All 132 original business cases pass in the diagnostic baseline, while five
suite-level assertions fail on eleven unhandled requests. The repaired diagnostic
and uninstrumented final each pass all 132 cases with zero unhandled requests;
231 original matchers remain. Two high-risk cases also pass independently.
Of 132 per-case request sequences, 131 match; manual quota has two additional
existing handled log fallbacks within the immediate-error observation window.
The original concurrent request may still be unsettled when another failure
rejects the enclosing operation; its actual HTTP status was not recorded. Do not
claim identical sequences or invent the original response. Actual request events show single query strings;
the repeated query in warnings is MSW log formatting, not a product URL defect.

Development check-in registrations now set only `discoveryOrigins: []`, after
the existing development-build, exact identity and registration guards. This
prevents synthetic matched protocols from making an unnecessary real metadata
request. The new public redetection regression fails on that actual dispatch
before the fix and passes with the same ambiguous decision afterwards. The
unsupported fixture already passes before the fix, demonstrating that its
route-discovery path needs no additional bypass. All 21 existing development
fixture matchers remain, with two new assertions. Six related files pass all
139 cases, covering the chooser, real metadata ranking and route discovery.

Normal E2E setup rebuilds the extension because the development source changes:
input hash `e21b4980f8c8ca2140e3f510ea656ad12c561b1a1bd36bf41dc988132c19307a`.
The four original `checkInDiscoveryMetadata` browser cases pass once on this
build, including positive ranking, tied origins and metadata failure. CLI with
setup takes 31.516s, with no retries, cleanup warnings or new profiles. This is
behavior acceptance, not a speed comparison with the earlier scheduling build.
Keep `network/` and `metadata-browser/` raw red/green, request, matcher, build
and browser evidence. Intentional localhost HTTP/cookie coverage remains real.

The settings diagnostic is now narrower: a public Playwright step reporter on
the unchanged full file reproduces 65.287s with tracing disabled. The two
extra-tab cases spend 23.458s and 23.271s in clicks, many taking roughly two or
four seconds. Single-page cases spend only 0.592s/0.163s in clicks. The single
traced case was much quicker, but tracing and case selection both changed.
Investigate actual page visibility before a targeted return-to-settings focus
change; do not retain the rejected parallel helper or globally alter browser
throttling. This diagnosis is not yet a verified fix.

The visibility probe does not support the hidden-document hypothesis: both
extra-tab cases report `visible` and focused before interaction. Its filename
`focus-red` names the planned experiment, not a failing result. A separate
controlled activation experiment returns to the settings tab using two explicit
`page.bringToFront()` calls while keeping serial scheduling and every original
business assertion. On the same new build, the uninstrumented full-file baseline
is 63.853s; three candidates take 16.939/17.541/17.353s (median 17.353s, -72.8%).
All pass without retries, startup/cleanup warnings or new profiles. Chrome 114
passes all five in 17.831s. Capture and action-step verification are recorded
separately below. The measured activation benefit does not prove
the underlying browser compositor/throttling mechanism.

Final action-step evidence confirms the narrower effect: eleven clicks fall
from 23.458s to 0.418s (maximum 0.084s), and nine clicks from 23.271s to 0.891s
(maximum 0.537s). The repeated two/four-second waits disappear. This separately
instrumented full-file run takes 16.799s and is excluded from the three ordinary
candidate samples. Chrome 114 opt-in capture passes all five cases in 17.963s,
producing the seven declared checkpoint image/metadata pairs and one full-panel
PNG. These viewport captures do not generate additional context images. All
original five identities and assertions remain; the parallel helper is absent.
Keep `critical-path/focus-*`, `focus-acceptance.json`, the expanded-image report,
failed parallel evidence and independent review. There are no remaining
test-owned browser processes at the slot handoff.

Fresh actual CLI inventories contain the same 2197 unit files and 1040 default
browser identities (the build prerequisite is separate), with no duplicate or
removed entries. Only the two named development-fixture unit regression cases
are added. The new hosted Test must account for 35986 cases, including the two
unchanged historical skips; complete E2E must retain its original 1072 selected
cases across all projects. Independent reviews cover the fixture/source repair
and final browser changes. Full hosted acceptance remains pending at this
implementation checkpoint; local captures and failed experiments stay retained.

### Hosted verification

Implementation commit `a03df46b280a902f67ef76020eaf32c256eaa690` passes staged
formatting, lint, six affected unit files, translation checks and the push
type/unused-code gates. It is pushed to the authorized experimental branch.
[Test 46221920418](https://github.com/qixing-jk/all-api-hub/actions/runs/46221920418)
and [E2E 46221924361](https://github.com/qixing-jk/all-api-hub/actions/runs/46221924361)
are dispatched on that exact head. Test pins Node 24.22.2 and
`unit-test-durations-46196554831-1` to match the preceding complete unit run.
The browser version matrix, cadence and concurrency settings are unchanged.
No new PR is created. Runtime validation uses the implementation commit;
subsequent report-only commits do not change the tested behavior.

Test `46221920418` completes successfully on exact `a03df46b28`. All 2197
files and 35986 case identities are accounted for: 35984 passes, the original
two skips, no failures, retries, missing or duplicate cases/files. The only new
identities are the two named public development-fixture regressions. All old
states and shard memberships remain. The seven focused files pass all 141
cases; their thirteen preceding hosted unhandled requests fall to zero. Total
warnings fall eighteen to five, all five matching the original intentional
localhost HTTP/cookie protocol test. No global suppression is introduced.

All six coverage reports, 3511 covered source paths, LCOV and JUnit counts
remain complete; report integrity, coverage upload and test-result upload pass.
Frozen profile SHA256 remains
`63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`, with the
same cache key, Node 24.22.2 and four workers. Actual Test wall time is 529s
to 513s and executed job time 2130s to 2101s. CPU models differ significantly,
so this supports clean execution and network isolation, not a controlled
whole-unit-suite speed claim. Keep `hosted-unit/report.md` and its full identity,
runtime, request, coverage and frozen-profile audits.

E2E `46221924361` also completes successfully on exact `a03df46b28`, including
duration publication. All 1040 default browser identities in 206 files match
the fresh CLI list: 1033 first-attempt passes and seven original skips, with
no missing, extra or duplicate cases. Firefox's 21, isolated performance's two,
DNR's six and bookmarks' three pass. Total selected coverage is 1072 cases:
1065 passes, seven existing skips, no test retries, fixture launch retries,
global errors or cleanup warnings. All thirteen executed job logs contain the
tested head. Each of the eight executed shard memberships matches the one
frozen profile, SHA256
`02078f68e70a8772f0181ac8507b217c89b2188babc8e99dae343e94a7aed6b4`.
All eight logs identify producer artifact `15293927797`; the final publication
successfully saves `e2e-spec-durations-46221924361-1` after collecting the reports.

All 24 focused browser cases pass once. The fifteen financial-display cases
now span 45.590s on shard three versus 185.821s on shard two previously; summed
work is 129.488s versus 185.430s. The five serial settings cases span 19.033s
versus 77.112s; work is 18.992s versus 77.025s. Actual shard membership and
runner conditions differ, so the controlled local measurements establish the
attribution and these hosted observations support the same group-level benefit.
The four normal metadata-ranking cases also pass once on the final build.

Whole E2E wall is 687s to 722s (11m27s to 12m02s), while executed-job time is
4918s to 4756s. The source change requires rebuilding: its build job takes 61s
versus the prior cache-hit job's 23s. Retain the actual totals without adjusting
away setup, and do not claim overall latency or runner savings caused by the
patch. The longest shard still takes 638s. Keep `hosted-e2e/report.md`, complete
reports/logs, inventory provenance, frozen-profile membership, focus comparison
and publication evidence.

| Round-fifteen retained outcome | Original cost or defect | Completed acceptance |
| --- | --- | --- |
| Activate the settings tab before user input | Repeated two/four-second clicks in two original browser flows | Same-build full-file CLI 63.853s to 17.353s median; same 5 identities and 57 matchers; Chrome 114 and 8 opt-in images; hosted span 77.112s to 19.033s |
| Schedule isolated financial-display cases concurrently | Fifteen cases serialize on one worker | Three before/after CLI medians 47.354s to 29.104s; 49 matchers, full Chrome 114 and 22 capture images; hosted span 185.821s to 45.590s |
| Eliminate accidental fixture network dependency | Eleven local unhandled requests and a real development-fixture metadata probe | Exact failed-response fixtures plus public red/green regression; full hosted warnings 18 to 5 intentional localhost requests |
| Preserve complete execution and reports | Green jobs alone cannot establish coverage or first-attempt stability | Exact-head Test/E2E complete; all original identities/skips retained, 2 declared unit regressions added, zero retries/omissions/duplicates and complete coverage artifacts |

Review recommendation: retain these bounded changes on controlled local benefit,
unchanged original assertions, independent review and complete hosted acceptance.
The rejected settings parallel experiment's startup timeout remains unresolved;
the activation change does not claim to repair it. Other recorded Chrome 114
startup, Needle teardown and Chrome 148 identity findings also remain open.
Daily eight-version coverage, real-site and Safari policies are unchanged and
are not rerun for this batch. Existing helpers, fixture owners and the permanent
public regression cover the durable protection; no new test framework or agent
instruction is added. Preserve task evidence locally and unrelated scratch.

The completed run changes the next priority: shard four remains longest at 638s
but its case span is 592.277s, reported worker occupancy is 96.5%, and its
final single-worker tail is only 7.662s. `verificationRecoveryUx` is last; its
eight serial cases span 71.040s, but most overlap other work. The larger file
work totals are `densitySettings` at 376.982s and `newApiAccessTokenRecovery`
at 538.561s, both already parallel. Future investigation should profile their
actual actions before changing scheduling. `managedSiteChannelsParity` still
has three unconditional screenshots, but finishes 212.572s before this shard's
last case; removing capture cost is not automatically a critical-path gain.
Keep the final timeline evidence in `hosted-e2e/` for the next measured choice.

## Sixteenth investigation: remaining action costs on the critical shard

Starting head is `c73b16c583`, with tested implementation `a03df46b28`.
Fetched main remains `f1f72bbf99` and is fully contained in this branch. Reuse
the completed Test `46221920418` and E2E `46221924361` as iteration baselines;
the original branch baseline remains fixed above. Evidence goes under
`artifacts/sixteenth/`. Preserve unrelated scratch and the existing approved
CLI, browser-fixture and original-test boundaries.

The current critical shard is already 96.5% occupied according to case time,
including waits, with a final single-worker tail of only 7.662s. Investigate
actual actions in its two large already-parallel files: three density cases
sum to 376.982s and thirteen token-recovery cases to 538.561s. Begin with
trace-disabled public-step timing and the same complete existing flows. Do not
assume the previous page-activation change applies: token recovery deliberately
keeps a real site active for current-tab detection and native window handoff.

Three agents investigate density actions, token-recovery actions and other CI
setup/capture opportunities in parallel; heavy local experiments use one
exclusive slot. Retain every original identity, assertion, native handoff,
browser version, timeout and retry policy. Measure minimal candidates before
keeping them, preserve failed experiments, and batch validated work before
authorized experimental-branch publication and applicable complete CI checks.

The parallel CI audit finds no additional workflow rewrite with a demonstrated
payoff. In scheduled compatibility run `46203320363`, the eight duplicated
performance artifacts total 1,623,151 bytes against 1,001,313,668 bytes of main
reports (0.16%). Main uploads take 2-4s each; adding artifact exclusions would
not remove those upload actions. Keep failure diagnostics and the eight daily
versions. Docs Check `46206342835` takes 37s, including 14s checkout, but the
pinned VuePress default theme enables the git plugin for actual updated-time
and contributor metadata. A shallow clone is not behavior-equivalent. Quality
`46206342961` takes 93s from job start to completion; 89s in the earlier report
used a narrower step boundary. Extra jobs repeat setup without an established
gain. Existing branch work already addresses the real-site browser install
and Safari cache-writing opportunities observed on main. Detailed evidence is
kept locally in `artifacts/sixteenth/ci-research/report.md`.

Public-step profiling also rejects screenshot removal as the token-recovery
optimization: eight screenshots total only 0.188s locally. Seven standard New
API cases instead wait about 8.86s each for the real credential page. Investigate
whether the extension worker can reach the synthetic deployment's route facts;
page-only routing must not accidentally turn each recovery variant into an
external-network timeout. Preserve the real delayed cue, credential privacy,
popup handoff, user-window identity and automatic highlight removal.

Density's original diagnostic spends 13.811-15.027s per case in twelve row
visibility waits, versus only 0.442-0.674s in its 99 dimension evaluations.
The retained candidate is a spec-scoped reduced-motion context setting, using
the existing browser fixture. The dedicated `optionsPageMotion` suite keeps
its explicit default-motion checks. Three complete before/after runs on the
same validated build `e21b4980f8c8ca2140e3f510ea656ad12c561b1a1bd36bf41dc988132c19307a`
give CLI medians 56.430s to 47.493s (-15.84%), and summed case work 81.274s to
68.342s (-15.91%). All eighteen executions pass once with no launch retries,
global errors, cleanup warnings or new profiles. All 24 matcher expressions
remain identical. All nine before/after geometry comparisons retain identical
font and width values; the maximum height difference is 0.0000305176px, within
the existing rounding assertions. Chrome 114 passes the complete three-case
file in 66.004s. Its opt-in 320px run passes in 47.314s, with all twelve declared
PNG/metadata checkpoints accounted for and visually inspected. The unchanged
`optionsPageMotion` file passes all eleven browser cases in 61.675s. These
commands have no test/startup retries, global errors, cleanup warnings or new
profiles; the final process audit finds no remaining E2E Chrome process. Keep
the full measurement/geometry/capture evidence in `artifacts/sixteenth/density/`.
The much slower hosted baseline remains a separate observation; hosted
acceptance is pending at this checkpoint.

Token recovery's original one-case public network/page diagnostic completes
cleanly in 24.218s. It observes a native page initially reaching
`chrome-error://chromewebdata/`, followed by distinct temporary and user pages
at the credential URL. Its credential-page wait is 4.863s, versus about 8.86s
in the original full-file diagnostic, so a fixed four-second network budget
alone does not establish the whole delay. The candidate extends the existing
per-case loopback server to serve both profile and security deployments to
native tabs and the extension worker. The actual route bundle, delayed cue,
native handoff and all 62 original matcher expressions stay intact. The first
diagnostic command mistakenly anchored Playwright's full grep title to the
test title alone and selected no tests; retain that discovery-only failure
separately from the corrected successful browser diagnostic.

The original `newApiAccountRecoveryUserFlow` file owns the dedicated same-URL
wrong-window, delayed-activation and slow-candidate checks. Three of its four
account flows also assert two credential-page requests (rendered inspection
plus user tab), while automatic success asserts zero. Run that file unchanged
to retain explicit fallback coverage. The token file's thirteenth case checks
read-only rendered states and zero writes, not window identity. Moving seven
security fixtures from synthetic HTTPS origins to HTTP loopback does not
establish TLS coverage; preserve the Secure/HttpOnly/SameSite cookie contract
and the real cookie-header requirement, and verify all original cases in
Chrome 114 as well as bundled Chromium.

The token candidate's three complete same-build Playwright durations are
118.085/119.163/120.626s, versus 137.861/130.461/127.211s originally: median
130.461s to 119.163s (-8.66%). Median summed browser work falls from 252.305s
to 228.870s (-9.29%). Every original case passes once in all six commands,
with unchanged hashes within each run, no skips, retries, global errors or
new profiles. The candidate's first public-step diagnostic reduces the seven
standard security-page waits from about 8.86s each to six at 1.853-1.857s and
one at 2.854s. All nine recovery waits total 64.250s before and 16.192s after.
The whole-file improvement is smaller than this focused wait reduction;
retain measured totals rather than treating the 48.058s step difference as
whole-suite savings. Compatibility, related fallback and capture checks are
pending at this checkpoint.

The first candidate Chrome 114 gate is **not clean**: eleven browser cases pass,
but the server-failure and empty-HTTP-504 cases report context teardown exceeding
their unchanged 90.970s and 90.929s budgets. The complete command exits 1 after
227.197s (Playwright 226.673s). Each failed case retains a temporary profile with two Chrome child
processes after the parent exits. Reports contain only teardown errors and no
body assertion errors, but lack public-step detail, so body completion remains
an inference. Stop acceptance and preserve the original JSON, screenshots,
logs and process ownership. A single original-file Chrome 114 diagnostic
control with public-step/process logging will distinguish candidate-specific
behavior from an existing old-browser shutdown issue. Do not raise timeouts,
ignore teardown failures or treat a successful rerun as a fix.

The original-file Chrome 114 control passes all thirteen browser cases plus
build in 131.335s (Playwright 130.837s). Every context closes in 132-572ms;
the two corresponding scenarios close in 489ms and 527ms. No new profiles or
test Chrome processes remain. This control does not reproduce the candidate
failure and cannot establish that the candidate is unrelated. The only next
runtime experiment is the unchanged candidate under the same public-step and
browser-process diagnostic logging. No speculative cleanup or timeout change
is added. A static Playwright review identifies waiting for process/stdio
closure with orphaned extension renderers as a plausible shutdown mechanism,
but the original failed run has insufficient logging to prove that mechanism.

The unchanged candidate's diagnostic control also passes thirteen cases plus
build in 124.937s (Playwright 124.442s). Context closure is 147-573ms, including
495ms and 527ms for the two prior failures. It does not reproduce or explain
those failures. **Do not retain the token fixture change in round sixteen.**
Restore the original spec, preserving its candidate, measurements, failure
screenshots, process logs and the two inactive failure profiles for a future
diagnosis. The planned related-identity and opt-in capture gates were not run
after this failure and remain unverified for the rejected candidate. Local
bundled-Chromium gains and a later passing Chrome 114 diagnostic are not clean
compatibility acceptance. This is a bounded cost/benefit decision: the only
retained implementation is density's three-line setting with completed local,
minimum-browser, motion and screenshot checks. Full hosted E2E is next; the
previous complete Test run remains applicable because no product/unit source
or unit infrastructure changes in this round.

Implementation `2d874bd7a2170caeb9dc0ab990858c8cafb19c1f` contains only the
density setting and this report. Staged formatting/linting and pre-push
compile/Knip gates pass normally. It is pushed to the authorized experimental
branch and full E2E `46227304125` is dispatched on that exact head. No new PR
is created. The actual CLI inventory still contains all 1040 default browser
cases in 206 files, including the original thirteen token cases and three
density cases. It matches the preceding full run without omissions, extra
identities or duplicates. Inventory collection overlaps the commit's metadata
capture, so retained provenance explicitly reconciles the reviewed source hash
to the committed file rather than claiming the command began on the new SHA.
The actual tested browser/fixture inputs are unchanged during collection.

E2E `46227304125` completes successfully on exact implementation `2d874bd7a2`.
The full eight-shard default inventory is 1040 cases in 206 files: 1033 pass on
the first attempt and the same seven remain skipped. Firefox's 21, performance's
two and the two permission jobs' nine pass. Total selected coverage is 1072:
1065 first-attempt passes plus seven existing skips, with no missing, extra or
duplicate identities, test retries, launch retries, global errors or cleanup
warnings. All thirteen executed job logs contain the tested head. Firefox's
existing user-namespace sandbox warning is unchanged from the preceding run;
it is not a context/profile teardown error.

All eight actual shard memberships match one frozen profile, SHA256
`15b0974f689636c266efd9342dec92327fcc51564d04988b8c3d8db309b15736`, downloaded
from producer artifact `15296950240`. Publication collects the complete reports,
writes 205 positive file weights (the remaining file retains planner fallback), and
successfully saves `e2e-spec-durations-46227304125-1`. Preserve the complete
identity, profile, log, publication and timing audits with the developer-facing
[hosted report](artifacts/sixteenth/hosted-e2e/report.md).

Density's three hosted cases all pass once: summed work falls 376.982s to
296.925s (-21.2%), and group span falls 187.921s to 128.870s (-31.4%). The
local three-run comparison establishes the effect of the scoped setting;
hosted results support that direction but use different profile membership and
runner conditions. Actual whole-workflow wall falls 722s to 632s (12m02s to
10m32s), and aggregate executed-job time falls 4756s to 4643s. Build alone changes
from 61s to 26s because of cache conditions, so do not attribute the complete
90s latency difference or 113 runner seconds to this patch.

| Round-sixteen outcome | Completed evidence | Disposition |
| --- | --- | --- |
| Density geometry avoids repeated animation waits | Three before/after CLI medians 56.430s to 47.493s; 24 identical matchers; full Chrome 114, 12 inspected capture checkpoints, unchanged 11-case motion suite; hosted 3/3 first-pass | Retain the three-line spec-local setting |
| Token fixture reaches worker and native tabs | Local full-file median improves 8.66%, but first Chrome 114 candidate has two unexplained teardown failures; diagnostic controls do not reproduce | Restore original spec; retain candidate and failures for later diagnosis; related identity/capture candidate gates not completed |
| Whole-suite execution and duration publication | Exact-head 1065 passes/7 existing skips, zero retries/omissions/duplicates, all eight memberships/profile IDs correct, complete publication | Accepted; prior full unit result remains applicable to unchanged unit/product inputs |
| Other workflow cost | Measured artifact duplication negligible; Docs history has a real consumer; existing branch already owns real-site/Safari setup work | No speculative workflow change |

Review recommendation: retain density's bounded improvement. Preserve the token
shutdown failure as unresolved, alongside the previously recorded old-browser
startup/teardown and real-site limits. All daily browser versions, cadence,
workers, shards, deadlines, failure captures and retry policies remain. This
round does not rerun real-site, Safari or the complete daily compatibility
matrix. Keep the tracked feature spec as the review entry point and local
`artifacts/sixteenth/` evidence, including the rejected candidate and two inactive
failure profiles, while preserving unrelated scratch. Existing fixture options,
dedicated motion tests and the report cover the durable lesson; no new shared
framework or agent instruction is warranted. The following report-only commit
does not alter the exact implementation validated above.

The completed timeline identifies a next investigation rather than another
unmeasured change: shard five is now slowest at 577s, with 532.570s of case span,
97.1% reported occupancy (including waits) and only 12.4s of exclusive final
tail. `sub2apiLoginRecovery` uses one worker for 221.372s across its three cases,
versus 79.796s previously, ending 51.221s before the shard finishes. Profile its
actual actions before proposing scheduling changes; this observation alone
does not establish a code regression. Retain the interval evidence in the
hosted report alongside the unresolved token-cleanup investigation.

## Seventeenth investigation: action waits and remaining unit cost

Start at `19328dcd88`, tested browser implementation `2d874bd7a2`. Fresh fetch
confirms main `f1f72bbf99` remains contained (61 commits ahead, none behind).
The original branch baseline stays fixed above; the iteration browser baseline
is complete E2E `46227304125`, and unchanged unit inputs retain complete Test
`46221920418`. Evidence goes under `artifacts/seventeenth/`.

Investigate `sub2apiLoginRecovery` first: its three unchanged cases span
221.372s (221.316s cumulative work) on the latest slowest shard, versus about
79.8s previously. Measure actual actions through the original full-file CLI
before changing scheduling. Parallel read-only agents inspect sidepanel flows
and remaining unit-test costs, while one exclusive local runtime slot prevents
measurement contention. The prior token loopback candidate remains restored,
with its two unexplained Chrome 114 teardown failures preserved.

Reuse the approved public CLI, browser-fixture, original-E2E and account API
boundaries. Preserve all cases/assertions, browser versions, cadence, native
handoffs, timeouts and retry policy. Keep only measured low-complexity changes,
complete applicable compatibility and full hosted checks, and batch publication
on the already authorized experimental branch without creating another PR.

The original Sub2API full-file public-step diagnostic passes three browser
cases plus build in 50.115s (46.910s summed case work), without retries,
global errors, cleanup warnings or leftover processes. Its 35 screenshots cost
only 1.537s and clicks do not show the prior two/four-second pattern. Native
login completion is the larger local wait, but local execution does not
reproduce the latest hosted slowdown. Investigate only the existing independent
case scheduling helper first: every case owns its ephemeral server, profile,
storage and output directory, and history requires retaining the primary tab
for old-Chrome teardown rather than serial execution. Keep all 39 matcher
expressions and native flows. The existing reusable-profile project already
limits itself to one worker.

The unit audit identifies two bounded candidates within existing tests:
`ImportExportSearchNavigation` still spends a real two-second missing-target
window, unlike the previously verified BasicSettings fake-clock pattern;
`ApiCheckModalHost.probesAndProfiles` types a long source URL one character at
a time although its contract is the submitted saved URL and it already uses
the shared paste helper for other fields. Compare the complete original files
before keeping either change. Preserve all identities and assertions; the
navigation candidate additionally checks that the target is still pending
immediately before expiry.

Sidepanel review finds one possible click after a real account tab becomes
active; measure the original actions before deciding whether foregrounding the
sidepanel is useful. Its screenshots are already opt-in. Financial typography's
eight isolated cases are another researched scheduling candidate, with unique
capture IDs and no shared state, but are not part of this round's runtime
experiments. Avoid unbounded parallelism trials merely because isolation looks
plausible; retain the prior startup/teardown failure evidence.

Sub2API's three-before/three-after full-file experiment completes cleanly on
the same build. CLI median is 50.115s to 33.661s (-32.83%), Playwright median
49.598s to 33.172s. Summed case-work median increases 46.910s to 50.042s
(+6.68%); the demonstrated benefit is feedback latency, not reduced runner work.
All eighteen original case executions pass once, with all 39 matcher ASTs
identical and no startup retries, global errors, cleanup warnings or new
profiles. The candidate only imports and calls the existing scheduling helper.
Chrome 114's full three-case command also enables existing capture opt-in, so
the 35 unchanged review images and one registered checkpoint can be reviewed
without a separate browser run. Compatibility/capture acceptance is pending.

Chrome 114's combined command passes all three original browser cases plus
build in 44.969s (Playwright 44.459s), with no retries, launch failures, global
errors, cleanup warnings or new profiles. The final process audit confirms zero
E2E Chrome processes before releasing the exclusive runtime slot. All 36 PNGs
are present; visual inspection and metadata reconciliation are still pending
at this checkpoint. The test retains its original minimum-browser full-page
recovery branch, screenshot activation, receiver readiness phases and primary
tab cleanup policy.

Sub2API capture acceptance is complete: all 35 original PNGs and the registered
`sub2api-login-recovery` checkpoint were inspected individually. Expected names,
32 fixed presentation viewport values, the registered 1280x720 viewport/build
metadata and hashes match. The local report expands all 36 images at
`artifacts/seventeenth/sub2api/report.md`. English/light and Chinese/dark desktop
and Popup states, manual validation, login-ready feedback and persisted session
state remain covered. Independent review confirms the scheduling isolation and
retained minimum-browser behavior. This does not identify the cause of the
earlier hosted 221s span or establish reduced runner work.

The two unit candidates pass all 56 original cases in every one of three
before and three after commands, with no stderr, unhandled-request or React
act warnings. Same-CLI median wall falls 24.911s to 21.806s (-12.46%); summed
case time falls 15.009s to 11.985s (-20.15%). The original source-URL clear
remains before the shared paste helper, and the exact submitted URL assertion
is unchanged. Navigation uses its original public rendering and history
boundary, advances the first frame, asserts the missing target remains at
1999ms, and asserts removal at 2000ms. No product timeout changes. All 148
profile matcher expressions and the 15 original navigation matchers remain,
with one additional pre-expiry assertion. The unchanged modal keyboard and
BasicSettings navigation files pass all 29 related cases. The real Vitest CLI
still lists 2197 files; retain inventory provenance and local evidence under
`artifacts/seventeenth/unit-audit/` and `hosted-unit/`.

Direct unit-case medians isolate the intended gains: saving the edited source
URL falls 1243.047ms to 530.860ms, and missing-target expiry falls 2074.454ms
to 6.937ms while retaining the actual two-second boundary. Local successful
Vitest JSON does not expose retry counters; record configured no retries and
passing identities without inventing attempt metadata. Full hosted blobs will
provide the explicit retry audit. Independent review and candidate/source hash
comparison confirm these are the only unit edits.

The original sidepanel diagnostic passes all twelve cases plus build in
43.544s (40.452s cumulative work), with no retries, startup failures, global
errors, cleanup warnings, changed inputs or leftover Chrome processes. The
suspected Bookmarks click takes 977ms; the largest click is 1012ms. Neither
reproduces the multi-second stall that motivated the hypothesis. Keep the
sidepanel file unchanged and do not add foregrounding or parallel scheduling
without a measured benefit. Retain its complete step timings and the deferred
typography research under `artifacts/seventeenth/sidepanel/`.

Final scope is one existing E2E scheduling-helper call and two bounded unit
test edits. Every test identity remains, with one added pre-expiry assertion.
Commit hooks and complete Test/E2E validation are next; Test pins the existing
Node 24.22.2 and `unit-test-durations-46196554831-1` baseline inputs. Retain all
browser versions, deadlines and retries, and do not claim the earlier hosted
Sub2API/sidepanel slowdown has been diagnosed from the fast local result.

Implementation `02e0a0845631dad62940625f13cab34ec43b47f4` is committed and
pushed after staged formatting/ESLint, both staged test files, compile and
Knip pass normally. The full Test `46230571720` and E2E `46230575343` workflows
are dispatched on that exact head under the prior experimental authorization;
no new PR is created. Test uses Node 24.22.2 and the same frozen duration-cache
key as its comparison baseline. Separate single watchers collect complete
identity, explicit retry, coverage, cache/profile and publication evidence.

The current-head E2E CLI inventory is collected after commit and push hooks
finish: both starting/ending head and all selection-input hashes remain exact
`02e0a08456`. It preserves all 1040 default cases in 206 files and all three
Sub2API identities. Hosted Sub2API's three cases pass on their first attempts,
with 78.279s span and 140.278s cumulative work versus 221.372s/221.316s before.
These observations use different shard/runner conditions, so retain the
controlled local latency/work distinction. The unchanged sidepanel file also
falls from 149.148s work to 77.252s (77.386s span), supporting the decision not
to patch it from a single slow hosted run. Complete workflow and artifact
acceptance is still pending at this checkpoint.

Test `46230571720` completes successfully at exact `02e0a08456`. All 2197
files and 35986 identities match the baseline: 35984 passes each have exactly
one explicit successful attempt, retry/repeat index zero, and the original
two skipped cases remain. No files/cases are missing, extra or duplicated.
The 85 cases across the two edited files and unchanged keyboard/navigation
gates pass, and all five intentional loopback request warnings match their
original method/path/query/test identities after normalizing only random ports.

All six coverage blobs, the merged JUnit and 3511 covered source paths are
complete. LCOV structural line/function/branch totals are unchanged; line and
function hit totals each increase by one and branch hits remain equal. Report
integrity and coverage/test-result uploads pass. Every shard uses the same
frozen profile SHA256
`63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`, Node
24.22.2 and the original cache key; file membership remains unchanged.

Hosted source-URL saving falls 7440.180ms to 1979.152ms, and missing-target
expiry falls 2094.160ms to 48.437ms. Whole Test wall is 513s to 508s and executed
job time 2101s to 1965s. CPU models differ: shard two changes to EPYC 7763 and
takes 415s rather than 281s. Preserve these as hosted observations, with the
local controlled timings establishing the bounded changes' benefit. Complete
coverage, explicit attempts, request warnings, inventory provenance and runner
comparisons are in `artifacts/seventeenth/hosted-unit/`.

E2E `46230575343` also completes successfully on exact `02e0a08456`. All
1040 default cases in 206 files match the fresh CLI inventory: 1033 pass once
and the same seven skip. Firefox's 21, performance's two, DNR's six and
bookmarks' three pass, totaling 1065 first-attempt passes plus seven skips.
There are no omitted, extra or duplicate identities, test retries, fixture
launch retries, global errors or context/profile cleanup warnings. All thirteen
executed job logs contain the tested head. All eight actual shard memberships
match the frozen profile SHA256
`d2df8fadd435c4fe5003c3813bca725ba4422b9c65035c8aacc75c1e98501998` from
producer artifact `15297816724`, and final duration-cache publication is
confirmed. Retain the complete audits in `artifacts/seventeenth/hosted-e2e/`.

Whole E2E wall increases from 632s to 684s (10m32s to 11m24s), while aggregate
executed job time falls 4643s to 4351s (-6.3%). Build is 26s to 22s. The focused
Sub2API span/work improvements coexist with slower shards four and six (637s
and 605s). The unchanged sidepanel file's large improvement and unchanged
density file's increase to 386.255s work further demonstrate run-to-run
variation. The measured local comparison supports retaining the minimal
scheduling change, but this run does not establish lower whole-CI feedback
latency or causally attributable aggregate runner savings.

| Round-seventeen outcome | Completed evidence | Disposition |
| --- | --- | --- |
| Three independent Sub2API recovery cases share available workers | Local CLI median 50.115s to 33.661s; work +6.68%; 39 identical matchers; full Chrome 114 and all 36 images inspected; hosted three cases pass once | Retain existing helper import/call for lower local feedback latency |
| Source-URL save test avoids per-character mechanical work | Local case 1243.047ms to 530.860ms; exact saved URL and original clear preserved; independent real keyboard cases pass | Retain single paste-helper substitution |
| Missing navigation target observes the same expiry without real waiting | Local case 2074.454ms to 6.937ms; 1999ms pending and 2000ms expiry, original content assertions retained | Retain bounded fake-clock progression |
| Sidepanel suspected click stall | Original full twelve cases pass; suspect click 977ms; later unchanged hosted work returns to 77.252s | No source change; keep diagnostic and deferred typography research |
| Complete CI and coverage | Test 35984 first-pass/2 existing skips; E2E 1065 first-pass/7 existing skips; no retries, omissions, duplicates or covered-point loss; all profiles/reports/uploads complete | Accepted, with overall E2E latency increase explicitly retained |

Review recommendation: retain these three bounded changes on controlled local
evidence and complete hosted acceptance. The original browser versions, cadence,
shards, worker limits, product deadlines and retry policy remain unchanged.
No new test framework, product mutation or PR is introduced. The prior token
candidate's unexplained old-Chrome cleanup failures remain unresolved; this
round's green run uses its restored original source. Real-site, Safari and the
full eight-version scheduled workflow are not rerun for this batch. Preserve
local evidence and rejected/deferred investigations under the existing task
directory, including earlier failure profiles, and leave unrelated scratch
untouched. Existing helpers, clock patterns and dedicated behavior tests already
own the reusable protection; no new persistent agent instruction is warranted.
The following report-only commit does not alter the validated implementation.

Final timeline review shows reported worker occupancy of 96.1% and 93.8% on
slow shards four and six, with only 16.269s and 32.302s exclusive final tails.
Twenty of twenty-five weighted files on each shard exceed their recorded
weights. Besides unchanged density, `contentWebAiApiCheck` work grows
332.039s to 493.448s without source edits or retries. Existing logs identify
runner image `20261122.9.1` on all eight shards but do not record CPU model,
quota, memory or load, so neither hardware nor region is established as the
cause. Preserve `runner-environment-audit.json`, file/worker intervals and the
complete hosted report as the next investigation inputs; do not infer a useful
large split from the small terminal tails. The eight-case financial typography
scheduling candidate remains static research, not an implemented optimization.

## Eighteenth investigation: isolated typography scheduling and runner evidence

Start from `d8d6ab772d`, with fully accepted implementation `02e0a08456`.
A fresh fetch confirms current main remains contained (63 ahead, zero behind).
No owned Chrome processes were present before starting the exclusive runtime
slot. Preserve the prior round's unexplained Chrome 114 cleanup failures and
all unrelated scratch. Existing approved CLI/browser seams remain sufficient.

Parallel research owns three bounded surfaces: eight independent financial
typography cases, content-WebAI browser action/capture overhead, and CI
capacity evidence. Only the typography worker initially executes browser/build
work; other research is read-only. Compare three original and three candidate
runs before retaining scheduling changes, with original identities/assertions,
Chrome 114 and opt-in capture checks. Reuse existing mechanisms only.

The previous hosted slow shards have small terminal tails but broadly slower
files. Add the existing Test workflow's Node/CPU/model/memory log to ordinary
E2E matrix runners and Bash time around existing browser commands. These small
diagnostics do not establish a speedup or host contention: wall/user/system time
does not measure machine-wide utilization, effective cgroup quota or simultaneous
browser-tree memory.
Keep all deadlines, versions, frequencies, shards, worker limits and retries.
Run related existing workflow/CLI checks and full E2E acceptance if retained;
full Test is needed only if a retained change affects its behavior or hook gates.

The typography scheduling experiment is rejected and its exact source restored.
Three original CLI samples have median 52.035s; candidate median is 20.313s,
but cumulative case work increases 24.80%. The third candidate has a 25s
Chrome 156 persistent-context launch timeout, fixture startup retry and EBUSY
removing the failed first-attempt profile. All eventual passes do not count as
clean acceptance. The process later exits naturally; the empty failure directory
and full logs are preserved. This resembles the round-fifteen launch failure,
while round sixteen's Chrome 114 teardown failures are a different observed
phase. Neither launch root cause nor prior cleanup failures are fixed. See
`artifacts/eighteenth/typography/report.md`.

CI research finds a concrete real-site evidence-loss bug: its upload step uses
only failure(), so a passing retry can discard its first-attempt failure PNG.
Extend the existing workflow guard matrix before changing the condition: the
original guard fails the retry-pass and cancellation-after-failure cases, with
eight selected cases passing. Apply the existing ordinary-E2E guard; all ten
selected cases then pass. The complete three related workflow/CLI test files
pass 158/158. Existing four smoke titles remain, and six intentional cases are
added. Retain the red/green source snapshots and reports in
`artifacts/eighteenth/ci-audit/`. Names, PNG selection, capture defaults,
retention, credentials and actual live tests remain unchanged. Real provider
failure/upload is not induced; this is executable condition evidence.

The full original 39-case content-WebAI diagnostic is next. Historical actual
round-fifteen work is 335.710s, whereas 332.039s in the prior timeline was the
frozen predicted weight. All 39 cases are slower in round seventeen, so neither
four remaining unconditional screenshots nor one test can explain the entire
493.448s cumulative work. Keep the static audit and correction alongside actual
step measurements; do not remove behavior-sensitive animation or request waits.

Original content-WebAI full-file diagnosis passes all 39 cases plus build in
51.053s, with 176.681s cumulative case work, no test/launch retries, errors,
cleanup warnings or leftover owned Chrome. The four unconditional screenshots
take only 303ms total (106/60/65/72ms), so retain original source rather than
spending six measurement runs on that negligible local cost. Context launch
is 21.593s across 39 calls (median 522ms); initial/subsequent readiness probes
sum 36.342s across 90 calls (median 5ms). Nested step totals overlap and must
not be added. Preserve these actual measurements in
`artifacts/eighteenth/content/diagnostic-summary.json`. One 3.055s web-search
Run click is receiving a focused original trace before making any new claim.

The focused original click trace reproduces 3.435s of disabled-button waiting.
Its network log identifies an unhandled Anthropic models request to the exact
`/api/v1/models?limit=200` URL taking 3118.492ms before failure; the existing
no-query model route does not match it. Two models.dev downloads also remain
in this case. Product disabling follows active model discovery; no product
change is proposed. The owning agent is measuring the original case three
times, adding a UI discovery assertion and verifying red before a case-local
exact response and the existing metadata fixture. Preserve manual custom-model
selection and all original results, plus full-file and Chrome 114 capture gates.

The actual smoke shell block was separately executed with successful and failed
pnpm stand-ins: timed exit codes remain 0 and 7, original spec/grep arguments
are preserved, and set -e prevents continuation after failure. Both print
real/user/sys timings. `ci-audit/timed-command-check.json` closes the retained
review limitation; the existing 158-case suite alone did not test pnpm's nonzero
exit because its failure check exits in the planner before that command.

The scoped fixture's original three CLI samples are 10.230/11.089/9.932s.
The new visible Anthropic discovery-option assertion fails against the original
fixture, with a 10s assertion timeout and no option; this is the expected red,
not a newly introduced application failure. Add only a case-local exact
`/v1/models?limit=200` native Anthropic page and `stubLlmMetadataIndex(context)`.
The original manual custom-model selection and Unsupported web-search assertions
remain. Candidate CLI samples are 7.576/7.438/7.367s: median 10.230 to 7.438s
(-27.29%). Complete-file, Chrome 114 capture and network verification are pending
at this checkpoint. These focused figures do not establish whole-CI savings.

The retained content fixture now passes all 39 original cases plus build in
48.396s, and the affected Chrome 114 opt-in run passes in 8.508s. All original
385 matcher expressions remain with one added discovery-option assertion.
Focused case-time median is 7.210 to 4.357s (-39.57%); original Run clicks take
2.934/3.937/2.920s while candidate clicks remain below roughly 344ms. The full
file's single before/after samples are integration evidence, not a controlled
full-suite performance estimate. Independent read-only review finds no broader
network masking, product changes, deadlines/retry changes or weakened manual
model/Unsupported checks. Trace/image inspection is finishing; commit hooks
and complete exact-head Test/E2E will follow on the bounded final batch.

Implementation `a376a0352ed624637ea4cd9f7807710f12af3b91` is committed and
pushed. Normal staged formatting/ESLint, 85 staged scheduling tests, native
permission-warning gate, compile and Knip pass. The final committed content
source matches the measured candidate hash. All eight Chrome 114 images are
accounted for (seven unique PNGs inspected; one exact duplicate hash), including
the tooltip, CLI settings, model list, both text modes and Unsupported result.
The candidate trace confirms the formerly unhandled Anthropic request returns
HTTP 200 in 2.996ms, while both metadata downloads use the existing 13-byte
fixture rather than approximately 558KB each. These trace timings support the
mechanism; the three-run samples establish the performance measurement.

Full Test `46234094520` and E2E `46234097910` are dispatched on that exact
implementation. Test retains Node 24.22.2 and the original frozen cache key.
Fresh committed-head CLI inventories confirm 2197 unit files and all five
browser selections (1040 default/206 files, Firefox21, performance2, DNR6,
bookmarks3). E2E identities have no omissions, additions or duplicates. The
unit result is expected to add exactly six guard cases, preserving all prior
identities. Complete result/coverage, frozen profile, artifact and runtime-log
audits are pending; source and local review are complete.

## Eighteenth final acceptance

Both workflows complete successfully at exact implementation `a376a0352e`.
Test `46234094520` has 2197 files and 35992 identities: 35990 passes with one
explicit successful attempt each, zero retry/repeat indices, and the original
two skips. Exactly six expected guard identities are added, with none removed,
renamed, duplicated, moved between shards or changing prior outcome. All five
intentional loopback HTTP warnings match after normalizing only random ports.
All six blobs/coverage reports, merged JUnit, LCOV and uploads are complete.
The 3511 source paths and 245284 coverage identities match; no previously covered
point is lost. One unrelated VerificationConcurrencyControl branch becomes
covered; do not attribute that incidental observation to this change.

Every unit shard uses the same original frozen profile SHA256
`63c8eed77722919e43db3db26b3e13e8953b34ab9625057e44e97a6fc89e6052`,
Node 24.22.2 and cache key `unit-test-durations-46196554831-1`.
Unit wall changes 508s to 526s and executed job time 1965s to 2189s; the guard
repair is not a unit-performance optimization. CPU allocation varies again.
Complete unit audits are retained under `artifacts/eighteenth/hosted-unit/`.

E2E `46234097910` has all thirteen executed jobs successful. Default contains
all 1040 identities in 206 files, 1033 single-attempt passes and the same seven
skips. Firefox21 and performance2 also pass once, with explicit attempts.
DNR6/bookmarks3 pass in exact-head command/count logs without failure/retry
warnings; their successful jobs do not retain detailed per-case reports, so do
not claim independent per-case attempt verification for those nine cases.
Total browser selection is 1072: 1065 passes and seven existing skips. All logs
match the exact head, with no startup retry, global error or profile/context
cleanup warning. All eight memberships match frozen producer artifact
`15299202525`, profile SHA256
`bf1082c9211ed1897d0775d550887acc2bcde2800329831db01e179f8278cd88`;
duration publication completes successfully.

The repaired CLI-simulation case passes once in hosted CI at 14.642s versus
18.775s previously (-22.01%). Its complete content file work falls 493.448s to
439.672s, while span rises 140.991s to 191.823s with different concurrent work.
The unchanged restored typography file also passes all eight cases. Whole E2E
wall falls 684s to 649s (11m24s to 10m49s), while executed job time rises 4351s
to 4871s (+11.95%). These independent hosted results have different membership,
profile weights and runner allocation. Use the controlled local three-run
comparison to justify the fixture, not a causal whole-CI savings claim.

All ten E2E matrix jobs emit exactly one capacity record; eleven timed commands
include isolated performance. The same Ubuntu image supplies AMD EPYC 7763,
9V74, 9V45 and Intel Xeon 8370C/8573C machines, each reporting four logical CPUs
and roughly 16GB memory. Thus identical runner labels do not imply identical
models. Bash timing records the command and accounted descendants, not total
host load, effective quotas or guaranteed complete browser-tree CPU accounting.
There is no before-change CPU-time baseline. Do not infer spare CPU capacity
or contention from the recorded ratios. Slowest shards two/five have only
1.277s/11.053s exclusive final-worker tails, again limiting the opportunity for
more file splitting alone. Complete runtime, timeline, identity, explicit-attempt,
profile and publication evidence is in `artifacts/eighteenth/hosted-e2e/`.

| Outcome | Verification | Disposition |
| --- | --- | --- |
| Anthropic discovery does not escape synthetic fixture | UI red before exact response; three original/candidate runs; full39, Chrome114 and all8 captures; hosted affected case passes once | Retain precise fixture and existing metadata helper |
| Real-site passing retries retain first failure PNG | Actual guard red8pass/2fail, then10pass; related158 and hosted158 pass | Retain condition repair; no real-provider failure or hosted upload induced |
| Hosted E2E capacity and command timing visible | Actual shell exit0/7 check, full10 matrix capacity records and11 timing records | Retain minimal diagnostics; no claimed direct speed gain |
| Typography independent-case scheduling | Faster median but third candidate has25s launch timeout/retry/EBUSY | Rejected, exact original restored; root cause unresolved |
| Four sidebar screenshots | Original full-file public-step trace measures303ms total | Leave unchanged; low expected return |

Recommendation: retain the bounded three changes. No product implementation,
browser version/cadence, shard/worker count, deadline or retry policy changes.
Real-site, Safari and full eight-version scheduled suites were not rerun for
this batch; real-site evidence selection is verified through the actual guard
expression, not an induced provider failure. The launch timeout and prior old-
Chrome teardown failures remain unresolved; preserve their local logs/profiles.

Keep the tracked spec as the reviewer entry point and all eighteenth local
reports, traces, captures, failed experiments and downloaded CI evidence under
its existing ignored artifacts directory. Unrelated scratch remains untouched.
Existing fixtures and guard tests own the reusable protection; this round does
not warrant new durable agent instructions. The following report-only commit
changes no validated implementation, test selection or configuration.

## Nineteenth investigation: remaining authentication and protocol waits

Begin from accepted implementation `a376a0352e`, report head `83f55fb923`.
Fresh main fetch remains contained (65 ahead, zero behind), with no owned Chrome
process before runtime work. Preserve unrelated favicon/status-image scratch.
Existing approved actual CLI/public browser fixture/original test seams apply.
Three parallel investigations inspect AIMLAPI authentication step costs, protocol
fixture completeness and slow unit setup/waits. Only authentication initially
owns the heavy local runtime slot. Root also reviews the DNR job, whose six
cases repeatedly consume roughly 150s without report-visible failures. No
version, cadence, worker/shard policy or product timeout change is proposed.

Retain only bounded measured changes: original assertions and identities stay,
new bug coverage goes red first, comparable timing candidates use three samples
before/after, and browser changes retain affected compatibility/opt-in capture
checks. Previous typography launch timeout/retry and old-Chrome teardown issues
remain unresolved; successful retries do not count as clean stability evidence.

Protocol audit confirms the two initially suspected sibling files already match
model URLs including queries and install metadata fixtures. No change is needed
there. In content-WebAI, however, 23 of39 expanded cases still omit the existing
metadata helper;16 already use it. A shared beforeEach invocation is a candidate
only after actual external-response and comparable full-file measurements.

The unit candidate is limited to the existing Shell public-status timeout test:
it spends5s on the real transport deadline despite synthetic MSW responses.
The proposed clock refactor waits for actual request entry, verifies4999ms still
pending and5000ms resolved, and preserves the original Sub2API result. Temporary
early/late deadline mutations will validate the assertions, with production bytes
restored immediately. No product timeout changes are retained.

Original AIMLAPI full16+build passes102.449s, but four first-wave cases each wait
20.35-20.49s for the primary credential form following Auto Detect. This finally
reproduces the previously unresolved wait; no startup retry/cleanup warning occurs.
Its shared600ms page wait totals only7.811s across13calls and is not the priority.
Capture one original full trace next, after the exclusive unit slot, before
assigning a network/readiness cause or changing any fixture.

Unit slot finishes with22 original cases passing in every sample. Full-file CLI
median6.366s becomes1.468s (-76.94%). The new4999ms-pending/5000ms-resolved
assertions fail exactly the target case under both temporary4999ms and5001ms
production deadlines. Each production mutation is restored byte-for-byte; only
the test file changes. Six related detection files pass100/100. Formatting and
ESLint pass. Preserve the8s test failure budget and all original result checks.
The original full AIMLAPI trace now owns the runtime slot; protocol fixtures
remain unchanged while waiting for that diagnostic.

Original content trace samples confirm23 missing-fixture cases are not merely
a static suspicion. Three omitted samples make11 real models.dev requests,
557706 decoded bytes each,184ms-4102ms/request and approximately10s cumulative
network time. The already-stubbed CLI control makes two13-byte requests totaling
roughly8ms. All four original cases pass. Proceed with three full39-case baseline
samples, a temporary public-response audit red, existing helper in beforeEach,
the same response audit green, then three full candidate samples and Chrome114.
No metadata-content assertion is present in this spec; native provider model
lists and manual choices remain separately asserted with their exact fixtures.

The original AIMLAPI full trace passes16+build in90.516s with no20s field wait,
root request failures, retries or cleanup warnings. Enabling trace changes the
observed timing; a cause is still unproven. Prepare one passive-listener-only
original run after protocol measurements to collect request/navigation failures,
without API wrappers, extra polling or enabling storage-backed debug logging.
Restore its temporary diagnostic source after the run. No AIMLAPI fix retained.

User explicitly adds outbound-network leakage auditing/prevention to acceptance.
Retain all baseline content samples62.138/63.755/58.701s; first original run has
a25s browser startup timeout, fixture retry and EBUSY removing its initial
profile. All cases eventually pass, but this sample is not clean; do not discard
or replace it. Original metadata leak is separately demonstrated by clean trace.

Prevention stays scoped to this synthetic spec: register an abort-and-throw
fallback for its simulated API origin and the configured metadata origin before
exact per-scenario routes and the existing metadata helper. Unexpected URL/query
requests fail without reaching external network; this does not fabricate a
successful response or block live-site suites. Error text excludes query values
and credentials. Demonstrate red with original missing metadata setup, green
after shared exact helper, and negative controls for unexpected API and metadata
query requests. Preserve provider-specific model fixtures and386original matchers.

The retained fail-fast guard's original four-case run fails exactly the three
missing-metadata scenarios while the already-stubbed CLI control passes.
Shared setup turns all four green. Two temporary unexpected-query probes (one
synthetic API, one metadata) fail at the guard, with sanitized errors; both
probes are removed. Independent full-source comparison finds423 expect-rooted
matcher calls before/after, identical; earlier386counts omitted additional
matcher forms and are superseded for this round. All non-fixture source matches.

Runtime ownership check after the second candidate sees browser activity from
another worktree (temp12), not this task; do not terminate it or attribute global
temporary profile names to our test. Keep every original/candidate sample and
record this possible resource contention. Performance medians are observations
under imperfect load control. Exact network responses, bytes and negative guard
checks establish leak prevention separately. No reruns are used to replace slow
or internally retried samples.

Final candidate full39 samples50.161/58.054/96.524s all pass on first attempt,
without startup/cleanup warnings. Median62.138s becomes58.054s (-6.6%), but
external load and the original retried baseline prevent a controlled speed claim.
The same four traced cases make13 metadata requests before/after: decoded
response bytes6,134,792 become169, with every candidate response exactly the
existing `{models:[]}` fixture. Summed response time10,050ms becomes336ms;
overlapping response time is not whole-command savings. Other observed HTTP
origins retain identical fixture request counts and bytes. This is an accidental
external dependency finding, not evidence that credentials were transmitted.
The scoped guard does not establish global absence of browser or worker traffic.

Chrome114 full39 plus build passes154.793s with no retry, warning or new owned
profile. Opt-in capture18 plus build passes40.129s with no retry/warning; retain
all58 PNG outputs for visual review. The423 original matcher expressions and39
identities remain. DNR timing is deferred without code changes or benefit claims.
Detailed evidence lives in `artifacts/nineteenth/protocol/report.md` and
`artifacts/nineteenth/unit/report.md`; final passive authentication diagnosis,
branch hooks and complete hosted checks remain before acceptance.

Independent visual review inspects21 representative images from58 Chrome114
outputs, covering desktop/mobile, API model success/empty/loading/retry/manual
selection and key decoding. Profile/catalog behavior has no captured screenshot;
its original storage, navigation and model assertions pass unchanged. See
`artifacts/nineteenth/unit/independent-review.md`. The final passive AIMLAPI run
passes16 plus build in62.211s with no retry/profile residue; temporary listeners
are removed and the tracked file is byte-exact restored. This diagnostic is not
a retained optimization or evidence that the earlier20s wait is fixed.

Retained scope is exactly two test files: common metadata fixture plus scoped
unmatched-request failure guard, and the existing public-status test's fake-clock
boundary checks. No product, browser, scheduling or retry settings change.
Proceed to normal commit hooks and authorized full Test/E2E on the code commit.

Implementation `e981e7b989` passes staged validation, compile and Knip and is
pushed. Fresh committed inventories retain2197 unit files and all five E2E
groups1040/21/2/6/3. Complete Test
[46237320967](https://github.com/qixing-jk/all-api-hub/actions/runs/46237320967)
succeeds:35990 explicit single-attempt passes plus two original skips, all100
focused cases, six coverage blobs and complete uploads. The existing five
intentional loopback warnings remain unchanged. Wall526s becomes511s while
summed jobs2189s become2231s; all six CPU models differ, so no aggregate savings
claim. The targeted22-case file takes5120.261ms versus226.935ms remotely.

Strict covered-point comparison does not pass: all3511 source paths and245284
identities remain, but Dahl keyNameSync's zero-delay scheduled callback (line33,
function3) is uncovered this run. Historical rounds15/17/18/19 each invoke its
scheduler four times in shard5, while the callback counts are0/4/4/0. The source
and original tests are unchanged. The modified fake-clock test is on a different
runner, shard3, excluding cross-file timer contamination as the cause. Existing
rename tests await local persistence and sometimes perform direct synchronization
before the scheduled callback runs; they do not assert its completion. Preserve
this real test gap and the failing coverage gate rather than editing the audit
or rerunning CI to hide it. See `artifacts/nineteenth/hosted-unit/report.md`.

E2E [46237323161](https://github.com/qixing-jk/all-api-hub/actions/runs/46237323161)
also exposes two real first-attempt failures despite passing retries: account
check-in site-type suggestion remains in Detecting state without its expected
Veloera suggestion, and density1280 fails to find its bookmark row. The latter
failure screenshot shows the entire options main area blank, not an empty-list
message, so missing bookmark storage is unproven. Preserve both original failure
screenshots/reports and their passing-retry traces. Additional original-case
diagnostics must not be reported as fixes or clean whole-run acceptance.

### Nineteenth hosted outcome and disposition

The E2E workflow completes all13 executed jobs successfully. Default1040 cases
contain1031 first-attempt passes, two retry passes and seven unchanged skips.
Firefox21 and performance2 pass with explicit single attempts; DNR6/bookmarks3
retain successful command/count/log evidence without independent per-case
attempt metadata. The1063 detailed identities contain1054 first passes, two
retry passes and seven skips, with no missing/duplicate test. The other nine
selected cases have only the permission command/count/log evidence above.
No global error, startup retry or cleanup warning is found. The55
focused content/authentication cases pass first attempt, but the two unrelated
flakes make the unchanged strict default/attempt/final acceptance gates fail.
Do not replace that outcome with the Actions green badge.

All eight actual memberships match one frozen duration profile, artifact15300751356,
SHA`b8536bd612595bd52494f44b78862954122120041b79f81d524c5315a6cb9166`.
Its205 weights publish to`e2e-spec-durations-46237323161-1`. All13 logs match the
implementation head, and10 capacity records/11 timed commands are complete.
E2E wall649s becomes865s while summed jobs4871s become4722s. Two shards begin
roughly four minutes later than the early group; queues, hardware and retries
prevent an aggregate causal saving claim. Content39 work439.672s becomes340.186s
and span191.823s becomes105.233s; these remain hosted observations.

One original check-in case with trace passes locally13.083s, without source
changes or residual profiles. Both its local trace and the passing hosted retry
show21 HTTP requests, all fulfilled by fixtures; visible URLs and intentional
404 responses are not proof of outbound leakage. The missing first-failure
trace prevents locating its stalled scan. See
`artifacts/nineteenth/auth/checkin-flake-report.md`.

The unchanged density file's original three cases plus build pass37.484s locally,
with no retry or residual profile. Hosted retry bookmark navigation takes3.53-
4.08s plus another5.51-6.54s for the row; local1280 navigation takes0.64-0.77s
plus1.25-1.83s for the row. First-failure screenshots alone cannot distinguish
transition readiness from another stalled render. See
`artifacts/nineteenth/density-flake/report.md`. No speculative fixture, production
timeout, animation or assertion changes are retained, and neither flake is fixed.

Retain the two isolated, locally validated improvements and all failing remote
evidence, without promoting this head to clean whole-CI acceptance. The next
concrete candidates are deterministic observation of the existing scheduled
Dahl rename and first-failure evidence for the two UI stalls. Further repeated
passes would not establish their fixes. Keep reports, traces, captures, profiles,
negative controls and downloaded artifacts under the existing ignored nineteenth
directory, with this tracked spec as the review entry. No new durable agent rule
is warranted: existing fixtures, tests and acceptance checks own these lessons.
The following report-only commit changes no tested implementation or selection.

## Twentieth investigation: asynchronous completion and first-failure evidence

Start from report `b353659ffc`, implementation `e981e7b989`. Fresh main fetch is
contained (67 ahead, zero behind); preserve unrelated favicon/status scratch.
Round19 Actions green did not satisfy strict acceptance: two UI tests retried,
and an unawaited scheduled callback lost incidental coverage. Three fresh agents
investigate the original Dahl rename test, density navigation, and check-in
route discovery. One exclusive heavy runtime slot starts with Dahl; browser
investigations prepare read-only instrumentation until explicitly granted it.

Use the same original public test interfaces and assertions. For Dahl, observe
scheduled website synchronization before any explicit collection refresh can
perform the same work, and prove the observation fails when scheduling is
temporarily disabled. Restore production bytes immediately. For UI failures,
retain the original failing assertion/deadline and collect first-attempt public
DOM/request timing during a bounded three-repeat diagnostic. No claim that
successful repeats fix either failure. Distinguish pending lazy content, hidden
transition content, renderer delay and the actual detection scan phases before
choosing a correction. Keep browser versions, workers/shards and retry policy.

Dahl negative control confirms the gap: disabling the scheduled callback still
passes the original case, but fails the new website-label observation before
the explicit collection refresh. Production bytes are restored. All original60
cases/133 matchers remain plus one result assertion; seven related files pass
111 cases. Three-run CLI medians2.840s become3.013s and target4.997ms becomes
57.280ms. This bounded52ms verification cost is intentional, not a speedup.

Original check-in repeat3 passes with21 fulfilled HTTP requests each, complete
native-page/scan flow and1.433-1.491s Detecting-to-hint time. Density1280 repeat3
passes normally and with2x CDP CPU slowdown; the latter needs115.96-117.59s per
case and bookmark row waits2.98-8.16s, approaching the original10s limit. No
deadline or production change is justified by these successful diagnostics.
The temporary DOM timeline was reset by the final page reload and pagehide
exports did not recover earlier documents; retained traces, not the incomplete
timeline, support navigation/row timing. Preserve that instrumentation limit.

The missing first-failure trace is itself a verified diagnostic gap. Evaluate
the installed Playwright's existing `retain-on-failure-and-retries` mode only
for these two specs (nine original cases): unlike `on-first-retry`, it records
the failing first attempt while retaining the passing-retry evidence. Ordinary
first-pass traces are discarded, but recording still costs runtime. Measure
three unchanged CLI samples per configuration without a forcing `--trace` flag;
an explicit synthetic first-attempt failure must demonstrate old/new artifact
retention, distinct from reproducing the original UI flakes. Retain only if the
measured cost is reasonable, without global tracing or new instrumentation.

Independent installed-code review also identifies `trace` as a worker-scoped
option: selecting it for only two files may restart workers when mixed with
ordinary specs. The nine-case local comparison measures recording cost but not
all mixed-suite worker switching. Any retained candidate therefore also needs
whole E2E execution evidence and explicit review of worker indices; do not claim
no global cost from a focused passing comparison alone.

Reject file-wide tracing after two candidate samples45.307/42.827s versus
original33.973/32.598/60.253s; the third original sample contains a25s browser
startup timeout/retry/EBUSY and remains in the record. Narrow the candidate to
only the two historically failed cases through derived Playwright test objects,
retaining the original nine identities and35 static matcher expressions. This
also separates the first check-in case's worker pool from its other five cases;
all have independent contexts and fixture state, but compatibility and mixed-suite
execution must validate the scheduling change.

Three genuine narrow samples38.636/42.781/50.738s pass without startup/cleanup
warnings. Median42.781s versus33.973s adds8.808s; cumulative case-work median
125.414s versus108.367s adds17.047s, and four worker indices become five. This
is a measured diagnostic cost, not an optimization claim. Other worktrees run
Chrome during portions of the experiment, so resource control is imperfect.
An accidentally mislabelled narrow1 actually used original source, as hashes
prove; retain its55.082s and original launch retry separately, without counting
it as candidate data or replacing any baseline. Corrected runner guards verify
the actual candidate source before subsequent measurements.

Read-only launch review locates both25s stalls before `launchPersistentContext`
returns, not in the project's worker-readiness wait. Browser logs show launch
and PID but do not distinguish CDP connection or default-page initialization.
Later EBUSY and another-worktree snapshot do not prove the cause. Preserve the
failed profiles and lack of a fix. See `artifacts/twentieth/unit/launch-readonly-review.md`.

Continue only the narrow two-case trace candidate through synthetic retention
green, one mixed-neighbor comparison, Chrome114 and complete hosted evaluation.
Its purpose is to replace the existing first-failure evidence gap; no additional
recording variants, global tracing, timeout changes or speculative UI fixes.

### Twentieth local decision

Reject the narrow trace policy as well. Although the synthetic first failure and
passing retry both retain valid traces, the mixed11-case original/candidate pair
takes39.971/58.883s, cumulative work138.965/185.637s, with four/five worker indices.
All identities pass, and ordinary first-pass traces are discarded. Chrome114
also passes all9 cases plus build in123.250s without retry or cleanup warnings,
but its two concurrent workers use four indices because pools switch. These
observations and the prior three samples expose meaningful recording/scheduling
cost for a change intended only to gather diagnostics. Do not add that cost to
CI merely to avoid reporting the unresolved first-failure evidence gap.

Both E2E files are byte-exact restored and independently checked against HEAD.
No trace-policy, retry, screenshot, timeout, product, browser-version or worker
configuration change is retained. The full E2E inventory/audit scripts prepared
for the candidate were not executed; only the prior-run trace-attachment negative
control was exercised. There will be no additional whole E2E dispatch for the
rejected candidate. Original UI flakes and local browser startup stalls remain
unresolved; passing diagnostics do not establish a fix.

Retained implementation is exactly the one-line public scheduled-rename result
assertion. Its negative control, three before/after samples and111 related cases
pass, with independent review in `artifacts/twentieth/checkin/dahl-independent-review.md`.
Detailed rejected experiments remain in
`artifacts/twentieth/checkin/trace-evidence-report.md`,
`artifacts/twentieth/checkin/report.md` and `artifacts/twentieth/density/report.md`.
Normal hooks and full Test must now verify all current identities and preserve
every covered point from both the eighteenth and nineteenth runs. The full
browser acceptance state remains the separately recorded eighteenth baseline.

### Twentieth pre-refresh remote result

Implementation `d641da093e` passes hooks/compile/Knip and complete Test
[46241456534](https://github.com/qixing-jk/all-api-hub/actions/runs/46241456534).
All2197 files/35992 identities remain:35990 explicit single passes and two
original skips,133 Dahl focus cases, six coverage blobs, uploads and the same
five intentional loopback warnings. Dahl schedules four times and executes
the callback twice, restoring its previously missing coverage. The added
assertion requires an observed autonomous rename, not that every old asynchronous
invocation must finish before teardown.

Strict coverage comparison still fails, now on the existing
VerificationConcurrencyControl equal-value guard branch. Its historical counts
in rounds17/18/19/20 are[12,0]/[12,1]/[12,1]/[12,0], with source and direct six
component cases unchanged. The change is in shard2, whereas Dahl is on a separate
shard5 runner. Preserve this independent validation gap without weakening either
coverage baseline. Wall511s becomes489s and summed jobs2231s become2103s, but five
of six CPU models differ; these are not savings caused by the additional52ms
assertion. Full evidence: `artifacts/twentieth/hosted-unit/report.md`.

One durable procedure belongs in the existing E2E guide: verify the actual
attempt's trace attachment and include ordinary specs when measuring scoped
trace policies, since worker-pool changes and transient recording cost can be
hidden by an empty artifact directory. This is documentation only, committed
as `5fe910a2e8`, not a retained recorder or retry-policy change.

## Twenty-first investigation: refresh before measuring new remote changes

The user explicitly requires fresh remote code and CI review each optimization
round. Check before choosing candidates, again before final CI dispatch after
long experiments, and before reporting current acceptance. Freeze the examined
head/run for comparisons; if main advances, reconcile the relevant changes and
label previous results as old-head evidence rather than current validation.

The completion recheck finds new main `a3a0d717046f3506e0a71d2a00dcf1c4143dbe9e`
(Refable support,#1970), merged during this investigation at07:56UTC. The branch
was current at the round start but became one commit behind. Preserve pre-refresh
`d641da093e` evidence and documentation head`5fe910a2e8`; normally merge the
published branch with the new main from merge base`f1f72bbf99`, without rewriting.
The merge has no textual conflicts. Independent review confirms73 non-overlap
feature files remain byte-identical and all three overlaps preserve both sides:
financial fixtures include the new Refable subtotal while keeping phase splitting
and browser-local dates; model-list copy/rate semantics migrate while parallel
scheduling remains; producer conformance adds Refable without losing RelayFor
timed-quota interception. See `artifacts/twentyfirst/base/integration-review.md`.

Latest main Test46240246381/E2E46240246442 succeed. Main E2E has1032 first passes
and seven skips across1039 cases/206files; its six-shard policy differs from this
branch's eight, so whole-wall comparisons are not controlled. New Refable
onboarding/key lifecycle cases take20.179/52.670s. They already stub metadata and
provider-origin requests, so inspect actual merged-build actions and responses
before alleging a new leak or applying an old fixture fix.

Latest scheduled compatibility46203320363 has seven flaky results, whose exact
failures match this branch's already retained day-boundary and optional-screenshot
changes. Safari46207661695 shows costly cache saving, but this branch already
contains cache-write restrictions intended to reduce churn; that does not prove
repo-wide eviction is fixed before deployment. Preserve current remote evidence
in `artifacts/twentyfirst/remote/report.md` and avoid duplicating existing work.
After integration, rebuild, verify affected flows, generate fresh actual CLI
inventories and run Test/E2E against the merged head with explicit upstream
identity/coverage changes. Old-head acceptance cannot substitute for these gates.

### New merged-head defects and bounded fixes

Original Refable traces prove that metadata initialization can start while test
setup is writing preferences, before the existing route is installed. Both
cases download a real 557706-byte models.dev response. This is an installation
ordering race, not proof that the preference write triggers the download.
Install the existing fixture first and opt into a metadata-origin fallback that
aborts unmatched requests and reports only origin/path. Other callers keep the
helper's default behavior. The onboarding case also reads the newly saved
account before its initial background refresh; await its original balance and
today-statistic facts together, without changing deadlines or assertions.

All 57 original Refable matchers remain. Chromium, Chrome 114 and opt-in captures
each pass both cases once, with all 336 observed HTTP snapshots fulfilled and
all nine metadata responses reduced to the local 13-byte fixture. All 13 capture
checkpoints were inspected. A sentinel-backed real CLI negative probe proves
unknown metadata routes abort/fail without exposing the query; the probe never
needs to send a deliberate external request. Baseline failure and candidate
timings are retained, without a statistical speedup claim. These traces start
after browser launch and do not establish browser-process-wide egress isolation.
See `artifacts/twentyfirst/refable/report.md`.

A follow-up six-case original probe confirms six real metadata downloads across
five cases in four more files: account management, AIMLAPI authentication,
Cubence onboarding and multi-account performance. Their existing fixtures are
now installed as the first hook/test action with the same scoped guard. All
original cases, provider routes and assertions remain. The repeated six-case
probe passes once with 104 locally fulfilled requests and no external metadata,
removing 3346236 bytes of observed external downloads. Its single CLI pair is
42.453s to 39.715s, not a statistical speed claim. All 30 affected cases pass
with one worker (200.686s including build), with 860 fulfilled HTTP snapshots;
the six-case Chrome 114 check also passes. Two temporary global profile directory
entries disappear before attribution, are absent from the owned traces, and
have no observed matching processes. No owned cleanup warning appears; do not
call the unproven entries either owned residue or confirmed foreign profiles.
Static candidates without runtime proof are
separately recorded in `artifacts/twentyfirst/remote/seed-order-report.md`.

The concurrency-control test now explicitly blurs its unchanged initial value
and requires no save. A negative control removing the production equality
guard passes the old case but fails the new assertion; production is restored.
The original six cases and all 22 matchers remain, plus one assertion. Related
13 cases pass and local coverage records the equal-value guard. The added
interaction costs about 16ms rather than claiming a performance improvement.
See `artifacts/twentyfirst/control/report.md`.

The current-head acceptance scripts also remove stale auxiliary test counts
and require the existing strict explicit-attempt audit before writing acceptance.
Isolated controls prove missing/failed attempt evidence blocks finalization and
changed inventory counts are respected. Upstream dynamic registry additions
are reconciled by matching test-source blobs, not just changed test filenames;
coverage compares only identical source blobs across the previous branch and
new main. Fresh inventories and full remote results still determine acceptance.

Two permanent cases in the existing public fixture-helper test protect the
optional guard and exact-fixture precedence; the default mode remains covered.
With the original helper temporarily restored, seven cases pass and the new
unmatched-request case fails because there is no guard. Restoring the candidate
gives eight passes. The helper is restored byte-exactly after the negative
control. These two reviewed additions will be reconciled separately from new
main's test inventory. The final local remote fetch still identifies main
`a3a0d71704`, fully contained in the merge. All observed owned browser profile
paths extracted from the four broader trace runs are removed after completion.

Implementation `a71f9c7181` passes staged checks, both affected unit files,
the native permission check, compile and Knip, and is pushed to the authorized
experiment branch. Fresh committed-head CLI inventories contain 2212 unit files
and 1074 browser cases: default1042 across208files, Firefox21, performance2,
DNR6 and bookmarks3. The default delta is exactly the two upstream Refable cases.
Full Test46246034219 and E2E46246038738 are dispatched at that exact head;
results remain pending. Main is fetched again immediately before dispatch and
still equals `a3a0d71704`.

The browser-compatibility workflow uses these same default cases plus the
separate multi-account performance file, so all six fixes also apply when that
workflow runs this branch. Eight daily Chrome versions, three compatibility
shards/two workers and eight ordinary shards/four workers remain unchanged.
Only Chrome114 and bundled Chromium have been locally verified in this round;
no full eight-version or real-site run is claimed.

### Twenty-first hosted result and remaining test defect

E2E46246038738 completes at `a71f9c7181` with all seven strict audit gates passing:
1074 selected,1067 passes/seven original skips,61 focused cases and eight complete
non-overlapping shards using one frozen profile. Detailed reports establish1058
explicit first passes/seven skips; nine permission cases retain only command,
count and log evidence. There are no recorded test/launch retries or cleanup
warnings. Whole wall865s to872s and summed jobs4722s to4438s are observations,
not causal savings: all ten comparable CPU models differ, jobs queue27–191s,
and the earlier run has two flaky cases. See `artifacts/twentyfirst/hosted-e2e/report.md`.

Test46246034219 completes with36276 explicit first passes/two original skips
across2212files. The286 additions are282 explicit upstream cases, two dynamic
Refable registry cases and two helper guards; no case is lost or duplicated.
Six blobs/uploads/frozen profile,139 old focus cases and the five intentional
loopback warnings pass. Source-aware comparison checks3542sources/246861coverage
identities but finds the old changelog options-only early-return unexercised.
Preserve this failed strict gate. Whole wall560s and summed jobs1945s are not
controlled speed evidence. See `artifacts/twentyfirst/hosted-unit/report.md`.

The changelog defect is confirmed at the existing compact-surface test: removing
the production options guard still lets the original test pass because its
async preference/theme wrappers can remain loading until unmount. Mount the
handler using the file's existing wrapper opt-outs, verify no pending-state
access/consumption or dialog on the compact surface, then retain the original
options visit and require marker consumption. The same mutant now fails at the
new assertion. Production is restored byte-exactly; all12 original cases and
related30 cases pass,36 original matchers remain and local branch coverage is
restored. No test identity or production behavior changes. Full evidence:
`artifacts/twentyfirst/changelog/report.md`.

## Twenty-second investigation: integrate new Firefox session behavior

The completion fetch finds new main `3d923e1c0408fb15b6f37acd76283feeebba550d`,
Firefox browser-session request repair#1971, after the full21 runs were dispatched.
Its62file changes include product transports and new Chromium/Firefox browser
cases, so21 acceptance is frozen to its tested head and cannot establish the
new merged behavior. Preserve21 evidence, commit its bounded changelog regression
and guide note, then merge new main normally and regenerate actual inventories.
Review both sides of the passwordUi test overlap (branch clock/commit waiting
and upstream absolute session URLs). Independently inspect the new Firefox
loopback test's network policy before alleging or fixing additional egress.
Fresh full Test/E2E on the integrated implementation are required.

The compact-handler regression and round21 report/guide are committed as
`3a247ba922`. Main3d merges cleanly as `005232b106`: the passwordUi overlap keeps
both the branch's bounded clock waits and upstream absolute session URLs;
22 staged unit files and all applicable merge checks pass.

During that merge, main advances again to `7489e922f9df7fa47169db78d7170a0cb3de11c7`
(Loxo check-in#1931). Preserve the in-flight Firefox diagnostic's exact005 head,
then merge Loxo as `792f4afb85`. Its only overlap keeps the existing bounded
check-in discovery clock helper and all upstream native verification cases.
16 staged unit files, i18n checks, a fresh Chrome build and both permission-check
cases pass. Main7489 is fully contained. The two newer main baselines are kept
separately for source-identical coverage; prior run evidence is not overwritten.

The original new Firefox OAuth case passes at005 (fresh Firefox157.0.1 build,
CLI30.192s/case8.433s), but a temporary privileged HTTP observer proves actual
non-cached200 responses from models.dev, the community catalog and sponsor
catalog. Other existing Firefox specs also enable online mode; this is not a
claim that OAuth uniquely introduced the issue. Metadata request initiation
precedes the diagnostic observer, so its observation window cannot establish
full startup isolation. The fixture installs the addon before setting offline,
and later online toggles permit further external catalog requests. Original
fixture/source bytes are restored after diagnosis. See
`artifacts/twentysecond/base/oauth-original-network.json`.

The bounded proposed repair moves offline setup before addon installation and
adds a browser-owned HTTP request guard there, allowing only declared local
fixture hosts even when tests switch online. It preserves real local servers,
native browser session requests and all original assertions. A permanent public
fixture regression will use a disallowed127.0.0.2 local server for safe red/green
evidence without deliberately probing the internet. Full Firefox and affected
Chromium flows must pass before retaining the candidate. This policy does not
claim DNS or browser-process-wide network isolation.

The retained repair also starts Firefox with native `-offline` and asserts that
initial state before addon installation. Child-only
`MOZ_DISABLE_NONLOCAL_CONNECTIONS=1` plus the installed release's dummy Remote
Settings server suppress its remote settings activity without enabling native
security bypasses. The exact-host HTTP observer remains necessary because the
native nonlocal filter permits more than the three fixture hosts. A newer-main
Mozilla environment switch proved unsupported in installed Firefox157 and was
removed; those unsuccessful network audits remain evidence.

All23 original-plus-one Firefox cases pass on first attempts in176.906s, with
zero external HTTP responses observed and161 external request cancellations.
All owned profiles are removed. The public regression uses real127.0.0.1 and
127.0.0.2 servers and has effective red/green proofs for the guard, startup flag
and Remote Settings configuration. Native security bypass flags remain false.
Deleting the explicit dummy preference was an ineffective mutation; changing it
to the original remote server while retaining the socket restriction produces
the actual configuration failure. Final restored regression passes17.599s.
Chromium andChrome114 retain all four selected integration cases plus build,
first-pass32.243s and35.149s respectively. Representative screenshots reviewed.
These timings are individual observations, not a stable performance claim.
The HTTP observer does not establish process-wide DNS/UDP isolation. See
`artifacts/twentysecond/base/firefox-validation.md` and
`artifacts/twentysecond/network-review.md` for rejected candidates, exact release
source evidence and final independent review. Remote current-head checks follow.

The retained implementation is `de72aad8bcbcc424a6db8202c50d2f698a2d7c5b`.
Fresh actual CLI inventories establish2214 unit files and1077 E2E identities:
default1043/208files, Firefox23, performance2, DNR6 and bookmarks3. The original
identities remain except ten explicitly reviewed upstream unit replacements;
their replacement cases are required exactly once. A further completion fetch
still finds main7489 fully contained. Do not infer freshness from an older run.

Test [46252039950](https://github.com/qixing-jk/all-api-hub/actions/runs/46252039950)
passes all seven strict gates:36433 explicit single passes/two original skips,
159 focused cases, six coverage blobs and complete uploads, one frozen profile,
and the same five intentional loopback warnings. All3549 source paths have
source-identical measured baselines;247388 coverage identities preserve every
formerly covered point. The compact changelog early return records two hits,
closing the preceding acceptance failure. Wall840s versus560s and summed jobs
2096s versus1945s do not establish a controlled performance regression or gain:
queues range68–305s, four of six CPU models change and157 net upstream identities
are added. Artifact-fetch connection resets recovered on the same run without
test retries. See `artifacts/twentysecond/hosted-unit/report.md`.

E2E [46252043217](https://github.com/qixing-jk/all-api-hub/actions/runs/46252043217)
passes all seven strict gates at the same implementation:1070 passes/seven original
skips across1077 selected identities. Detailed reports prove1061 explicit single
passes/seven skips; nine permission cases retain command/count/log evidence.
All91 focused cases pass. Eight default shards use one frozen profile and their
complete membership matches the fresh CLI inventory, with no omissions,
duplicates, test/launch retries, global errors or cleanup warnings. Profile
publication completes. Wall1143s versus872s and summed jobs4507s versus4438s
do not show aggregate speedup. Queue and hardware differences are recorded in
`artifacts/twentysecond/hosted-e2e/report.md`; the retained concurrent-repository
run snapshot documents other active branches without proving the scheduler's
internal cause. This final report update changes no tested code.

## PR #1976 feedback acceptance

The follow-up keeps pending-submit assertions while releasing intercepted POSTs
even on matcher failure, and replaces the smoke timing threshold with a
deterministic absent-dialog wait regression. The Firefox isolation probe binds
both servers to `127.0.0.1` and resolves its denied hostname only inside the
disposable browser profile, with direct requests to avoid system-proxy routing.
The production HTTP allowlist and native security settings are unchanged.

Local acceptance and retained red/green evidence are in
`artifacts/pr-1976/worklist.md`: nine unit tests, fifteen Chrome scenario attempts
plus the build check, and five Firefox attempts passed. The unavailable secondary
loopback address was simulated on Windows; native macOS execution is not claimed.
The sole Codecov patch partial at `fixtureAccounts.ts:357` is an unreachable empty
successful batch: all supported financial fixture kinds are nonempty, and atomic
account creation returns one ID per input or throws. Remote follow-through is
recorded in that local report against the final pushed head.
