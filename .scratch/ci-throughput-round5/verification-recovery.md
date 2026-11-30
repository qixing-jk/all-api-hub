# Round 5 verification recovery scheduling

The candidate commit `8cec18252dd95fe8d358569513156093467cd526` opts only `e2e/verificationRecoveryUx.spec.ts` into `parallelizeShardableSpec({ preserveSharedProfileOrder: true })`. It was reviewed and cherry-picked onto this branch as `b8806415eb`.

The focused local comparison used the same warmed Chromium 156 build, four workers and fresh profiles. The unchanged default run had an 8-case file span of 37.546 s and 37.416 s of summed case work. The patched default run had a 13.644 s span and 46.903 s of work. Both had 8/8 first-attempt passes and no retries. The full frozen B4 baseline replay was not clean on this machine: 132 cases passed, one expected case was skipped, and two `popupSavedItems` cases failed on their notification assertion after retry. Its raw report remains under `artifacts/verification-recovery/full-b4-baseline/`.

## Matched hosted pair

Baseline run [46291567135](https://github.com/qixing-jk/all-api-hub/actions/runs/46291567135) and candidate run [46291567899](https://github.com/qixing-jk/all-api-hub/actions/runs/46291567899) both completed successfully. Their retained profile SHA was `2bb09f082910debc44c10c952751995627c08ca1d9f7da97e79eca8821e1f97c`, their numbered plan SHA was `54326578ea38f727c7641ad73fe3889c773b49078bb153217ff8ba12ec70f83a`, and all eight shard memberships matched. Both runs recorded 1,051 Chromium identities: 1,044 passes, seven expected skips and zero retries.

| Metric | Baseline | Candidate |
| --- | ---: | ---: |
| Workflow wall | 784 s | 654 s |
| Maximum default shard job | 660 s (shard 8) | 599 s (shard 1) |
| Maximum `Run E2E smoke` step | 610 s (shard 8) | 558 s (shard 1) |
| `verificationRecoveryUx` file span | 110.262 s | 45.553 s |
| `verificationRecoveryUx` summed work | 110.089 s | 109.143 s |

The file stayed in shard 1. Its hosted span reduction with nearly unchanged summed work is direct evidence that the helper changed worker placement as intended. The workflow-wall difference is partly confounded: baseline shards 1 and 3 waited for runners until about two minutes after the other shards, while the candidate shards started together, and other shard durations varied materially between hosted runners. The pair is therefore retained as a successful matched experiment with a qualified wall-time result, rather than as a general 130-second guarantee.

## Repeat pair rejected for measurement integrity

The second dispatch, baseline [46293618580](https://github.com/qixing-jk/all-api-hub/actions/runs/46293618580) and candidate [46293617869](https://github.com/qixing-jk/all-api-hub/actions/runs/46293617869), also completed successfully but is not evidence for a speedup. The profile SHAs differed (`777ac94f015d88224c876407c6b09ff73dd82933cec1688c7a7f6d6d56048243` versus `6f12b3770afc1836399254be5e0267bf6f083f843f9fece2cf757fae31e0019a`), 188 files moved between numbered shards, no numbered shard plan matched, and the candidate had one retry classified as `flaky`. Its timing is retained only to document the profile-control limitation.

Raw reports, profiles, run timelines and analysis are under `.scratch/ci-throughput-round5/artifacts/remote-verification-recovery/` and are ignored by the round's `.gitignore`.
