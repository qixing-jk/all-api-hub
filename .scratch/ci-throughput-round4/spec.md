# CI throughput round 4

Target metric: hosted GitHub Actions workflow wall time, with shard critical path and summed runner work reported separately.

Reference branch: `perf/ci-throughput-round3`, before candidate `b526e7cf05` plus retained implementation `46ddc98d29`.
Candidate commit: `4858683254` (`test(e2e): parallelize AgentRouter login check-in scenarios`), cherry-picked from child `6326d95ad9`.

## AgentRouter scheduling candidate

The only source change adds the existing `parallelizeShardableSpec()` helper before the independent scenario loop in `e2e/agentRouterLoginCheckIn.spec.ts`. All 12 scenario identities, route assertions, popup focus checks, protected-page waits, status assertions, screenshots, retries, timeouts and cleanup remain unchanged.

Local validation in the isolated child passed both unchanged and candidate runs with 12/12 first-attempt cases, matching inventories, no fixture retries, no cleanup warnings and no new E2E profiles. Local file span was `154.822s -> 41.677s`; summed case work was `154.697s -> 160.017s`. The retained hosted baseline has the same 12 identities at 182.822s on shard 7. The local pair is Windows and single-run; it does not establish hosted or whole-workflow speedup.

Evidence: [next hypotheses](next-hypotheses.md), [AgentRouter report](artifacts/agentrouter-parallel/report.md), [comparison](artifacts/agentrouter-parallel/comparison.json), [baseline report](artifacts/agentrouter-parallel/baseline.json), [candidate report](artifacts/agentrouter-parallel/candidate.json).

## Remote acceptance boundary

Run exactly one fresh hosted candidate comparison against the retained baseline inputs. Preserve the default inventory, frozen timing profile and memberships; retain every attempt, retry, cleanup warning and unrelated-workflow overlap. Accept only if the 12 AgentRouter outcomes and complete E2E inventory are identical, no retries or cleanup warnings are introduced, and hosted timing evidence supports the claimed scope. Because AgentRouter is on shard 7 while the retained critical job is shard 1, a clean file-span reduction alone cannot establish whole-workflow wall-time improvement.

## Hosted AgentRouter comparison

Fresh refs were pushed and run serially to avoid self-induced runner competition:

- Baseline ref `perf/ci-round4-agentrouter-baseline-20261130` at `b526e7cf051aef8f83d75bf9893e00a041f60289`, run [46282289750](https://github.com/qixing-jk/all-api-hub/actions/runs/46282289750).
- Candidate ref `perf/ci-round4-agentrouter-candidate-20261130` at `2a206013e164942552b7a8488fa6a0bc86db0def`, run [46283662724](https://github.com/qixing-jk/all-api-hub/actions/runs/46283662724).

Both runs completed successfully with 15/15 jobs and the same default inventory: 1,059 identities, 1,044 passing and 15 expected skips, identity SHA-256 `3fde687c30312a742dd575179015a32ab7306b2462e04b31b3c21134660b06db`, zero retries and zero unexpected outcomes. The candidate source was present in the candidate ref and the 12 AgentRouter identities all passed on first attempt.

The workflow and shard timings were not a speedup:

| Hosted metric | Baseline | Candidate |
| --- | ---: | ---: |
| Workflow wall from run creation | 670s | 675s |
| Max E2E shard job | 616s | 626s |
| Max E2E smoke step | 569s | 575s |
| Sum E2E shard job time | 4090s | 4175s |
| AgentRouter file span | 248.098s | 137.862s |
| AgentRouter summed case work | 247.591s | 215.410s |

The candidate restored profile SHA `c193f7c57eaad9628a297ab2f2ad331ac1407b970657b9c60b88209b7263d3bf`; baseline restored `2923cf7b37c336162499d564c0f1a4659674495c2accdeb0116c8c8aa3829cca`. AgentRouter ran on baseline shard 2 and candidate shard 3, so the file-level gain is confounded by profile and membership drift. The critical shard moved from baseline shard 4 to candidate shard 2 and became slower. The source candidate is rejected for aggregate CI throughput and has been reverted in parent commit `5d077b4a49`.

Raw run/job JSON, shard reports, profiles and the derived comparison are retained under `artifacts/remote-agentrouter/`. No PR was opened. A future retry would need an externally frozen identical profile and a proof that the full-suite scheduler actually overlaps this file; the current hosted result does not justify another run by itself.

## Density diagnostic follow-up

The isolated child `ci-density-capture` completed a diagnostic-only commit `0f8a9b9214`. It preserves the original 320px scenario contract, adds 320px-only first-attempt tracing and redacted diagnostic attachment retention, and passed focused Chromium, redaction, ESLint, Prettier, diff and commit-hook checks. The original report validator still fails on the old baseline report because that report correctly lacks the newly requested first-attempt trace. The commit was not merged or pushed: it is reliability evidence for a future bounded capture, not a CI speed optimization, and its large test instrumentation diff needs a separate source audit before any remote run.
