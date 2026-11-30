# Round 4 CI speedup hypotheses

Date: 2026-11-29
Reference checkout: `perf/ci-throughput-round3` at `b526e7cf05`, with implementation head `46ddc98d29` and documentation-only commits after it. The index is clean. This report is analysis-only. No source, workflow, branch, remote run, or retained artifact was changed.

## Decision

No high-confidence hosted wall-time speedup is currently established after the sidepanel candidate. The E2E baseline run `46269578481` completes in 640 seconds, with shard 1 the critical job at 588 seconds and a 540-second test step. The sidepanel candidate run `46270660461` fails an unchanged density case and grows workflow wall to 788 seconds, so its 41.3% sidepanel file-span reduction cannot be accepted as a workflow gain. The most defensible next experiment is a small serial-file scheduling trial on AgentRouter, with an explicit stopping rule because that file is on shard 7 and is off the observed critical path.

## Ranked hypotheses

| Rank | Hypothesis and owner | Evidence and confidence | Hosted metric / disposition |
| --- | --- | --- | --- |
| 1 | Add the existing `parallelizeShardableSpec()` mode to `e2e/agentRouterLoginCheckIn.spec.ts` before its scenario loop (around lines 1–31). The 12 mocked login/check-in cases each create their own fixture context, routes, storage and popup state. | Baseline timeline records the file at 182.822s span and 182.596s work on shard 7, worker 2, with no existing parallel configuration. The shared helper is already used by comparable independent suites. This is the clearest untested, behavior-preserving scheduling seam, with medium confidence for file-span reduction. | Four workers should reduce the file span toward the slowest-case/setup envelope, roughly 60–90s from 182.8s. Shard 7 still has a 356s test step and ends on unrelated `uiPrimitives.spec.ts` work at 351.617s, so whole E2E wall is expected to remain unchanged. Treat this as a runner-work or shard-tail experiment unless the new timeline moves the critical path. |
| 2 | Parallelize `e2e/devFinancialTypography.spec.ts` independent cases. | The same eight-case surface is serial for 161.815s on shard 1, but the retained eighteenth investigation rejected this candidate after a Chrome 156 persistent-context timeout, fixture retry and EBUSY cleanup. Its fast median also increased cumulative case work. No material assumption changed. | Do not rerun without a separately resolved launch/cleanup cause. A successful retry would not erase the prior failure evidence. Low confidence. |
| 3 | Batch repeated geometry reads in `e2e/utils/verificationWorkspace.ts`, especially `expectVerificationMobileHeaderAligned` lines 8–76. | Traced profile/account mobile settings cases pass, but all 80 bounding-box calls union to only 0.696/0.820s per case. The header helper accounts for 0.277/0.320s. The two target cases already run in parallel in `e2e/verificationTools.spec.ts`. The retained diagnostic explicitly found no substantial safe saving. | At most sub-second case savings locally, with no hosted attribution and no credible whole-workflow effect. Keep as a later diagnostic only if a hosted trace shows RPC cost. Low confidence. |
| 4 | Tune Test report merge or add another cache/heap setting. | `artifacts/workflow/report.md` attributes the official merge profile to flatted parsing, but a real six-blob replay changed median 29.916s to 29.746s, 0.57%, with overlapping ranges and identical report hashes. E2E remains the critical workflow. | Rejected. No workflow change is justified. |

## One bounded experiment

Use the existing helper only for `e2e/agentRouterLoginCheckIn.spec.ts` and preserve all 12 scenario identities, route assertions, popup focus checks, protected-page waits, status assertions, screenshots, retries and cleanup. Run the actual E2E CLI with the normal build dependency and four workers, then run one matched baseline/candidate hosted E2E comparison using the same frozen duration profile and complete default inventory. Do not change worker count, shard count, timeout, retry policy, fixture, or workflow YAML.

Accept only if both revisions have exactly the same 12 AgentRouter identities and outcomes, complete default inventory, no fixture startup retries, no test retries, no cleanup warnings, and unchanged assertion/source contracts. Report file span, shard-7 test step/job, queue, all-shard summed work and whole-workflow wall separately. Reject if any retry/failure occurs, cumulative work rises materially, or whole-workflow wall does not improve after comparable queue, runner hardware, cache and unrelated-activity evidence. Because shard 7 is not the 588-second critical job, a clean file-span reduction alone is insufficient for a hosted wall-time claim.

## Evidence paths

- `.scratch/ci-throughput-round3/artifacts/remote-sidepanel/report.md` and `comparison.json` record the rejected sidepanel run and its failure.
- `.scratch/ci-throughput-round3/artifacts/remote-sidepanel/baseline/timeline-files.json` records file spans and work. `baseline/shards.json` records shard critical paths and worker tails. `baseline/timing.json` records the 640-second workflow and 588-second shard-1 job.
- `.scratch/ci-throughput-round3/artifacts/verification-tail/report.md` records the negative mobile-settings geometry investigation.
- `.scratch/ci-throughput-round3/artifacts/workflow/report.md` records the rejected merge tuning and report-integrity evidence.
- `.scratch/e2e-throughput-round2/spec.md` around the eighteenth investigation records the rejected financial-typography scheduling trial and its launch/cleanup failures.
- `.github/workflows/e2e-build.yml`, `.github/workflows/e2e-browser-compat.yml`, and `.github/workflows/test.yml` define the current build, shard, report and cache boundaries.
