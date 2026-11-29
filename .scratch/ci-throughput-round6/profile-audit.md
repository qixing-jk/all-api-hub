# CI throughput round 6 profile audit

## Decision

Keep round 6 measurement-only in this checkout. The current workflow can produce a matched baseline/candidate pair by chance, but it cannot select a verified profile before either run starts. A dispatch-only pin is technically safe for ordinary push and pull-request behavior, though the useful guarantee requires handing off a plan artifact with the profile. The observed transfer cost is small and the retained runs show queue variation far larger than the profile-transfer work.

## Current workflow and source limits

- workflow_dispatch has no inputs at [.github/workflows/e2e-smoke.yml:63](../../.github/workflows/e2e-smoke.yml:63). The reusable build accepts only build_variant, optional, derive_variants, and include_duration_profile at [.github/workflows/e2e-build.yml:4-21](../../.github/workflows/e2e-build.yml:4).
- The producer restores the run-specific cache key and then the moving e2e-spec-durations- prefix at [.github/workflows/e2e-build.yml:112-121](../../.github/workflows/e2e-build.yml:112). A cache miss creates an empty version-1 profile at [.github/workflows/e2e-build.yml:123-126](../../.github/workflows/e2e-build.yml:123), and the producer uploads a one-day, same-run artifact at [.github/workflows/e2e-build.yml:128-135](../../.github/workflows/e2e-build.yml:128).
- Every default shard downloads that artifact from its own run at [.github/workflows/e2e-smoke.yml:271-278](../../.github/workflows/e2e-smoke.yml:271). It recomputes membership with the current checkout and falls back to count-based --shard when the planner returns no list at [.github/workflows/e2e-smoke.yml:293-306](../../.github/workflows/e2e-smoke.yml:293). The planner exposes a file override through --durations at [scripts/e2e-shard-plan.mjs:21-25](../../scripts/e2e-shard-plan.mjs:21), but the workflow does not pass one at [.github/workflows/e2e-smoke.yml:297-299](../../.github/workflows/e2e-smoke.yml:297).
- Pushes and pull requests publish no new profile from the smoke shards at [.github/workflows/e2e-smoke.yml:313-321](../../.github/workflows/e2e-smoke.yml:313). Non-PR publishing downloads reports, writes a new timestamped manifest, and saves it under the new run key at [.github/workflows/e2e-smoke.yml:383-404](../../.github/workflows/e2e-smoke.yml:383). The writer takes the maximum repeated file duration and emits a fresh generatedAt value at [scripts/write-e2e-spec-durations.mjs:38-72](../../scripts/write-e2e-spec-durations.mjs:38).

Equal profile bytes alone do not guarantee numbered membership. The planner scans the current checkout, applies median weights to uncovered files, and sorts each assigned shard at [e2e/utils/e2eShardPlan.shared.js:31-61](../../e2e/utils/e2eShardPlan.shared.js:31) and [e2e/utils/e2eShardPlan.shared.js:143-190](../../e2e/utils/e2eShardPlan.shared.js:143). A changed or added spec can therefore alter membership even when the profile SHA matches.

## Retained round 5 evidence

The retained reports independently replay to these values with the current planner.

| Pair | Profile SHA-256 | Plan SHA-256 | Numbered membership | Hosted evidence |
| --- | --- | --- | --- | --- |
| First baseline/candidate | 2bb09f082910debc44c10c952751995627c08ca1d9f7da97e79eca8821e1f97c on both | 54326578ea38f727c7641ad73fe3889c773b49078bb153217ff8ba12ec70f83a on both | 8 of 8 matched, 0 files moved | 1,051 Chromium identities each, 1,044 passes, 7 expected skips, 0 retries |
| Repeat baseline/candidate | 777ac94f015d88224c876407c6b09ff73dd82933cec1688c7a7f6d6d56048243 versus 6f12b3770afc1836399254be5e0267bf6f083f843f9fece2cf757fae31e0019a | 52e22eb4185aa7de988bd38c2c1cbb929395a83eb6e0ec01becd40d17357ba70 versus 115cd7c419410c312d25862ae71d4eab9d5df03d55bdc1414a30bb55f1fcabdb | 0 of 8 matched, 188 files moved | Candidate had 1 retry classified as flaky |

The first pair and its wall-time qualification are recorded at [.scratch/ci-throughput-round5/verification-recovery.md:7-19](../ci-throughput-round5/verification-recovery.md:7). The failed profile-control repeat is recorded at [.scratch/ci-throughput-round5/verification-recovery.md:21-25](../ci-throughput-round5/verification-recovery.md:21). Raw profile and shard reports are under [.scratch/ci-throughput-round5/artifacts/remote-verification-recovery/](../ci-throughput-round5/artifacts/remote-verification-recovery/), with the replay hashes at [analysis.txt:1-7](../ci-throughput-round5/artifacts/remote-verification-recovery/analysis.txt:1) and [repeat-analysis.txt:1-7](../ci-throughput-round5/artifacts/remote-verification-recovery/repeat-analysis.txt:1).

## Direct runtime and queue overhead

- In the retained first pair, producer profile-cache restore took 0-1 seconds and profile-artifact upload took 1 second. Each default shard's profile download took 0-1 seconds. These measurements are in the retained run timelines and are summarized in the prior audit at [.scratch/ci-throughput-round5/profile-audit.md:69-73](../ci-throughput-round5/profile-audit.md:69).
- Across both retained pairs, per-shard profile/report artifact steps were 0-2 seconds. The duration-publishing job took 13-20 seconds including checkout and setup. The profile-specific writer and cache-save steps were 0-1 seconds each. This is downstream work and does not extend the smoke tail unless the run is being observed through final workflow completion.
- Runner queue variation dominated the pair timings. In the first pair, default shards began 2-3 seconds after the build in the candidate and up to 121 seconds after the build in the baseline. In the repeat pair, the corresponding maxima were 4 and 146 seconds. The first pair's workflow walls were 784 and 654 seconds, while the repeat pair was 760 and 671 seconds. These differences cannot be attributed to profile transfer.
- A cross-run handoff would add one authenticated artifact download and hash/plan validation in the producer. The current checkout has no hosted measurement for that path. Same-run artifact downloads bound the direct transfer step to the observed 0-2 second range, but the cross-run API path and any queue effect remain unmeasured.

## Smallest safe implementation if a future hosted pair needs a hard pin

1. Add optional workflow_dispatch strings for a trusted source run ID, source artifact ID, expected profile SHA-256, and expected plan SHA-256. Pass the values through new optional workflow_call inputs. Leave push and pull-request callers without those inputs so their current cache and artifact flow remains unchanged.
2. Produce one immutable handoff artifact containing spec-durations.json and eight numbered shard file lists or a JSON array of eight lists. In the build job, when the dispatch inputs are present, use actions/download-artifact@v7 with the source run and artifact IDs, then verify both SHA-256 values and fail closed on mismatch or missing files. Re-upload the verified handoff into the current run so the existing same-run shard downloads remain the only downstream dependency.
3. In the smoke step, use the verified numbered list for each default shard instead of recomputing the plan. Before timing, run Playwright discovery and fail if the current revision's discovered identities do not match the handoff. Retain the current fallback only when no pin inputs are supplied. This protects against a profile match hiding a changed spec inventory.
4. Keep profile publishing disabled for pinned dispatches or mark the resulting reports as measurement-only. Publishing their timings into the moving cache would make the experiment's source profile depend on the candidate run.

A profile SHA input without an immutable artifact source only identifies bytes after the fact. A profile artifact without numbered lists only pins weights. The combined handoff is the smallest contract that can establish both claims. Its direct runtime cost is expected to be a few seconds at most, based on the existing transfer steps, while its main value is measurement integrity rather than throughput.

## Recommendation

Do not add this workflow surface for round 6. Use the retained first-pair protocol when a hosted result is needed, preserve the profile and numbered-plan hashes before the one-day artifacts expire, and reject any pair whose hashes or memberships differ. Reconsider the dispatch-only handoff after a concrete experiment needs repeated full-suite hosted comparisons, since the round 5 evidence shows profile pinning fixes attribution while queue placement remains the larger runtime variable.
