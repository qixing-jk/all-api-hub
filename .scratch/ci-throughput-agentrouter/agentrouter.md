# AgentRouter scheduling experiment

## Decision

Reject the candidate for CI wall-time optimization. The candidate makes the
12-case file run much shorter locally, but it increases summed test work and
the file is not on the hosted critical shard in the retained baseline. No
candidate hosted run was dispatched.

The candidate source change remains only in the disposable
`ci-agentrouter-parallel` worktree at commit `6326d95ad9`:

```diff
+import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
+parallelizeShardableSpec()
```

The scenario bodies, assertions, identities and retry policy are unchanged.

## Local repeated experiment

The real Playwright command was run twice per version with the same Chromium
project and build dependency. Baseline is commit `12939cced5`; candidate is
`6326d95ad9`. Every run discovered the same 12 AgentRouter scenarios plus the
build prerequisite, passed all 13 tests, had zero retries and zero flaky tests.

| run | workers | process wall | AgentRouter file span | summed AgentRouter work |
| --- | ---: | ---: | ---: | ---: |
| baseline-1 | 1 | 153.300 s | 146.616 s | 146.525 s |
| candidate-1 | 4 | 48.852 s | 41.765 s | 159.552 s |
| baseline-2 | 1 | 168.681 s | 162.222 s | 162.019 s |
| candidate-2 | 4 | 52.918 s | 45.027 s | 166.090 s |

The candidate's paired file-span reduction is clear, but summed work rises by
8.9% in pair 1 and 2.5% in pair 2 (median baseline 154.272 s versus candidate
162.821 s). The file-level speedup therefore does not establish a runner-work
or workflow-wall improvement.

Raw JSON reports and command logs are retained under
`artifacts/local/{baseline-1,baseline-2,candidate-1,candidate-2}/`.

## Hosted critical-path check

I accidentally ran the baseline before applying the candidate to validate the
remote boundary: [workflow run 46303758690](https://github.com/qixing-jk/all-api-hub/actions/runs/46303758690),
head `12939cced540b5ef087b5c8145090342be3c372b`. It completed successfully in
about 696 s wall time. All 8 default shards, Firefox smoke, dnr-required and
bookmarks-required jobs passed; the default shards reported 1044 expected,
15 skipped, 0 unexpected and 0 flaky tests.

The frozen profile is retained at
`artifacts/baseline/e2e-shard-duration-profile/spec-durations.json` with SHA-256
`15ed83acc52d276f15cb76b659debaf8107c79e40b3f0906853b896f468a8d34`.
It assigns `e2e/agentRouterLoginCheckIn.spec.ts` to default shard 2 with a
profile duration of 197.423 s. Shard 2's measured run was 426.506 s, while
the slowest shard 3 was 593.330 s and completed last. Thus this file was not
on the critical path; even a perfect file-level reduction would leave shard 3
as the tail. Hosted evidence supports rejecting this candidate without a
candidate dispatch.

The workflow baseline artifact and all shard reports are retained under
`artifacts/baseline/`. The hosted baseline was a measurement run only; it is
not evidence that the candidate improves CI.

## Next gate

Do not dispatch another hosted run for this candidate. A future candidate must
first have at least two clean local repetitions, no material summed-work or
retry regression, and a confirmed placement on the current critical shard (or
a measured profile/repacking change that moves it there). Independent agents
are scouting the next bottleneck and profile/queue behavior locally without
creating additional worktrees or dispatching hosted workflows.
