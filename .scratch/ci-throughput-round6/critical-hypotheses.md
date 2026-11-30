# CI throughput round 6 critical-path scouting

## Decision

The first matched hosted pair supports the round-5 change as a real file-level scheduling improvement. The next narrow candidate is `e2e/verificationUxRegressions.spec.ts`, with an explicitly serial third case retained because it holds an in-flight request and tests account-model locking. The second candidate is `e2e/productExperienceRegression.spec.ts`, which is serial on the current critical shard and has eight fixture-owned cases, although its observed span is upstream of the final worker tail. Neither candidate has been dispatched or changed here.

## Evidence boundary and matched pair

The retained first pair is baseline run [46291567135](https://github.com/qixing-jk/all-api-hub/actions/runs/46291567135) and candidate run [46291567899](https://github.com/qixing-jk/all-api-hub/actions/runs/46291567899). Both use profile SHA-256 `2bb09f082910debc44c10c952751995627c08ca1d9f7da97e79eca8821e1f97c`, plan SHA-256 `54326578ea38f727c7641ad73fe3889c773b49078bb153217ff8ba12ec70f83a`, 209 duration keys, the same eight numbered plans, and the same 1,051 Chromium identities. Each has 1,044 passes, seven expected skips, zero retries, and no unexpected failures. The raw per-shard reports are under [remote-verification-recovery](../ci-throughput-round5/artifacts/remote-verification-recovery/), with the exact membership in each shard's `suites[].file` values.

| numbered shard | baseline files / Chromium cases | candidate files / Chromium cases | baseline report duration | candidate report duration |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 25 / 113 | 25 / 113 | 573.648 s | 557.383 s |
| 2 | 26 / 121 | 26 / 121 | 559.554 s | 454.138 s |
| 3 | 25 / 128 | 25 / 128 | 548.580 s | 379.699 s |
| 4 | 27 / 141 | 27 / 141 | 551.954 s | 414.120 s |
| 5 | 27 / 135 | 27 / 135 | 506.943 s | 507.497 s |
| 6 | 26 / 138 | 26 / 138 | 380.138 s | 381.386 s |
| 7 | 26 / 110 | 26 / 110 | 348.875 s | 530.204 s |
| 8 | 27 / 165 | 27 / 165 | 608.528 s | 475.767 s |

The candidate critical job is shard 1. Its exact 25-file membership is `apiCredentialFeedback`, `balanceDefaultDisplay`, `balanceSemantics`, `channelHeaderSizing`, `colorSystem`, `currentTabAutoDetection`, `devPanelLayout`, `dialogPrimitiveMotion`, `doneHubAdvancedEditor`, `financialReportPreviews`, `lazyDialogFailure`, `managedSiteCoreFlows`, `nanoGptManagement`, `newApiAdvancedEditor`, `novitaModelActions`, `optionsLayout`, `pmplanDeploymentOnboarding`, `productAnnouncementsUserFlows`, `productExperienceRegression`, `sub2apiLoginRecovery`, `taskNotificationsUserFlows`, `textSizeSettings`, `verificationRecoveryUx`, `verificationTools`, and `verificationUxRegressions`. The exact JSON is [candidate shard 1](../ci-throughput-round5/artifacts/remote-verification-recovery/candidate/e2e-spec-durations-1-1/shard-1.json). The previous baseline critical shard 8 membership and complete inventories are in the corresponding [baseline shard 8](../ci-throughput-round5/artifacts/remote-verification-recovery/baseline/e2e-spec-durations-8-1/shard-8.json) and [candidate shard 8](../ci-throughput-round5/artifacts/remote-verification-recovery/candidate/e2e-spec-durations-8-1/shard-8.json) reports.

The workflow wall was 784 s baseline and 654 s candidate. The maximum default job moved from baseline shard 8 at 660 s and 610 s smoke to candidate shard 1 at 599 s and 558 s smoke. Baseline shard 1 waited 154 s from workflow creation before its runner started, while the other default shards waited 36 s. Candidate queues were 32–33 s for every default shard. This queue difference contributes to the wall reduction and prevents treating the 130 s wall change as a guaranteed source-only gain.

Compact queue and runner evidence is `q/job/smoke` in seconds. Baseline shards 1–8 were `154/613/575`, `36/606/561`, `154/592/550`, `36/596/553`, `36/571/508`, `36/423/381`, `36/390/349`, and `36/660/610`. Candidate shards 1–8 were `32/599/558`, `33/496/455`, `32/421/381`, `33/466/415`, `33/554/508`, `32/424/382`, `32/574/531`, and `32/519/477`. The source reports are [baseline run.json](../ci-throughput-round5/artifacts/remote-verification-recovery/baseline/run.json) and [candidate run.json](../ci-throughput-round5/artifacts/remote-verification-recovery/candidate/run.json).

## Verification recovery result and case inventory

`verificationRecoveryUx.spec.ts` stayed in shard 1. Its eight cases were all first-attempt passes. Baseline span/work was 110.262/110.089 s. Candidate span/work was 45.553/109.143 s. The eight exact titles are recorded in the raw reports and are the four toolbar and recovery cases, the unsupported-result case, the truncated Q&A case, and the two 390 px and 1600 px stop-action cases. Worker placement changed from one worker running all eight cases to four workers, while summed work stayed essentially constant. The helper therefore shortened the file span without removing assertions, routes, screenshots, pending requests, or teardown.

The candidate shard-1 per-file spans and work for the relevant path were as follows.

| file | cases | mode | span | summed work | end |
| --- | ---: | --- | ---: | ---: | --- |
| `verificationTools.spec.ts` | 25 | parallel already | 162.069 s | 592.113 s | 17:57:53.179 |
| `productExperienceRegression.spec.ts` | 8 | serial | 153.332 s | 153.081 s | 17:54:34.585 |
| `balanceSemantics.spec.ts` | 10 | serial | 141.257 s | 140.856 s | 17:51:11.503 |
| `managedSiteCoreFlows.spec.ts` | 10 | serial | 114.096 s | 113.691 s | 17:52:10.039 |
| `textSizeSettings.spec.ts` | 9 | parallel already | 111.954 s | 270.561 s | 17:54:58.358 |
| `sub2apiLoginRecovery.spec.ts` | 3 | parallel already | 88.387 s | 189.189 s | 17:53:33.179 |
| `verificationRecoveryUx.spec.ts` | 8 | parallel already | 45.553 s | 109.143 s | 17:55:20.198 |
| `verificationUxRegressions.spec.ts` | 3 | serial | 22.341 s | 22.299 s | 17:58:02.203 |

The last worker sequence on candidate shard 1 was six `verificationTools` cases ending at 17:57:39.810, followed by the three `verificationUxRegressions` cases ending at 17:58:02.203. The report ended at 17:58:02.248. This is the only narrow serial file with direct final-tail evidence in the latest critical shard. The matched-pair raw report remains [candidate shard 1](../ci-throughput-round5/artifacts/remote-verification-recovery/candidate/e2e-spec-durations-1-1/shard-1.json).

## Rejected repeat pair

The repeat baseline [run](../ci-throughput-round5/artifacts/remote-verification-recovery/repeat-baseline/run.json) and candidate [run](../ci-throughput-round5/artifacts/remote-verification-recovery/repeat-candidate/run.json) both had 1,051 Chromium identities, 1,044 passes, seven expected skips, and the same identity SHA. They are rejected for speed attribution. Baseline profile SHA was `777ac94f015d88224c876407c6b09ff73dd82933cec1688c7a7f6d6d56048243`, candidate profile SHA was `6f12b3770afc1836399254be5e0267bf6f083f843f9fece2cf757fae31e0019a`, duration keys were 208 in both, zero numbered plans matched, and 188 files moved. The candidate moved `verificationRecoveryUx` to shard 5. Its span fell from 55.170 s to 41.546 s, and its summed work rose from 55.072 s to 106.162 s. The differing shard memberships prevent attributing either change to the candidate scheduling. The repeat also recorded one flaky retry in `relayForKeyManagement.spec.ts`.

Repeat workflow wall was 760 s baseline and 671 s candidate, but queueing differed sharply. Baseline shard queues were `36,160,36,36,179,36,36,36` seconds for shards 1–8. Candidate queues were 30–31 s for all shards. The candidate critical smoke was shard 3 at 571 s, while baseline critical smoke was shard 2 at 539 s. These queue, membership, and retry differences make the pair measurement-invalid. Details are in [repeat-analysis.txt](../ci-throughput-round5/artifacts/remote-verification-recovery/repeat-analysis.txt).

## Ranked next candidates

### 1. Constrained `verificationUxRegressions.spec.ts` scheduling

The three cases are serial for a reason. The first two use independent synthetic streaming routes and screenshots. The third holds a request open, checks that the selected account model remains locked during another test, clicks Stop, releases the request, and verifies that the model becomes available. A trial may parallelize only the first two in their own group and retain the lock/Stop case in an ordered serial group. Do not apply the file-wide helper blindly. The observed tail is 22.341 s span and 22.299 s work, so the upper bound is a small single-digit-second shard-tail reduction. Accept only if the third case still starts after its dependency, all three cases retain fresh fixture contexts and teardown, and no pending route or screenshot is shared across workers.

### 2. `productExperienceRegression.spec.ts` file scheduling

This eight-case serial file occupies 153.332 s span and 153.081 s work on candidate shard 1. Its cases create their own extension fixture context, viewport, routes and seeded state, which makes it a plausible file-level parallelization seam after checking the full file for shared storage locks. It finishes at 17:54:34.585, upstream of the final `verificationTools` plus `verificationUxRegressions` tail, so the local screen must measure whether earlier worker release changes the later queue. Rank it below the narrow tail candidate because its larger behavioral surface and absence of direct final-tail occupancy reduce confidence.

Defer `verificationTools.spec.ts`, `verificationRecoveryUx.spec.ts`, `textSizeSettings.spec.ts`, `sub2apiLoginRecovery.spec.ts`, and the round-5 `popupSavedItems` or `popupViewportLayout` candidates because they are already parallelized, were the tested target, or sit off the latest candidate critical shard. Defer profile/cache or shard-count changes because the first pair already has equal profile and plan bytes and the rejected repeat demonstrates that profile drift destroys attribution. Defer `verificationUxRegressions` file-wide parallelism because of the explicit account-model lock and in-flight request.

## Bounded local experiment protocol

Use one unchanged warmed build and one fresh profile per case. Run the unchanged file and the constrained candidate in alternating pairs with four workers, `AAH_E2E_SMOKE_ONLY=1`, `AAH_E2E_USER_DATA_DIR` empty, the normal Chromium project, ordinary reporters, and distinct JSON/results directories. For the full-shard screen, freeze the matched candidate shard-1 file list from [the shard report](../ci-throughput-round5/artifacts/remote-verification-recovery/candidate/e2e-spec-durations-1-1/shard-1.json), keep all other files and the eight-shard profile fixed, and compare exact case identities, first-attempt outcomes, retries, fixture startup or cleanup warnings, per-file spans/work, worker tails, shard smoke duration, and job duration. Stop and reject the candidate after any failure, retry, leaked profile or route, material work increase, or a tail gain that does not survive paired variation. No hosted run should be dispatched until this local screen is clean and the profile, membership, and case inventory can be frozen.

## Evidence index

- [First-pair analysis](../ci-throughput-round5/artifacts/remote-verification-recovery/analysis.txt)
- [Rejected-repeat analysis](../ci-throughput-round5/artifacts/remote-verification-recovery/repeat-analysis.txt)
- [Round-5 verification report](../ci-throughput-round5/verification-recovery.md)
- [Round-5 profile audit](../ci-throughput-round5/profile-audit.md)
- [Baseline and candidate shard reports](../ci-throughput-round5/artifacts/remote-verification-recovery/baseline/)
- [Current checkout shard planner](../../scripts/e2e-shard-plan.mjs) and [parallel helper](../../e2e/utils/parallelizeShardableSpec.ts)

This report is analysis-only. No source, workflow, hosted run, commit, or push was changed.
