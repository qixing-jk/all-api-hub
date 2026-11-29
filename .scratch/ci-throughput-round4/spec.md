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
