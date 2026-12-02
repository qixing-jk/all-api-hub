# CI performance round 4, batch 2

Status: local acceptance complete.

This round focuses on test module loading and verification-dialog rendering. The baseline is `8c26c761a0f72ad78fefd8c2ce1791be15f9ce54`, refreshed onto `5b014dd2cf56e35b013dc1f97a33e4e376913478` and preserving the independently reviewed batch 1 patch. The candidate is this task's local diff on `qixing-jk/ci-perf-round4`. The environment is Windows, Node 24.22.2, pnpm 12.6.0 and Vitest 5.1.0, with existing dependencies and caches. No hosted workflow was dispatched and no change was pushed or published.

## Retained changes

Vitest now prebundles `lodash-es`, `@base-ui/react` and `react-day-picker` for both jsdom/client and Node/SSR projects. This keeps normal source imports and component barrel exports intact while moving repeated dependency graph evaluation into the test optimizer. A direct-import prototype showed promise but felt inconsistent at call sites; it was fully removed before final acceptance.

`VerificationProbeIntroduction` previously invoked all 14 description translations on each render and displayed only the selected probe's string. It now resolves only that selected translation. The translator functions keep literal keys and the active `t` function, so language changes still update text. Tests assert every probe/tool mapping and language/probe changes. Original UI test files, providers, assertions, user-event behavior, workers, retries, timeout settings and coverage thresholds were not altered.

## Controlled performance evidence

The import comparison uses the same four suites and exact 204-case inventory, one Vitest worker, alternating baseline and prebundled configurations. Warm runs measured baseline at 52.01s and 53.93s (median 52.97s); optimized runs measured 42.53s and 43.54s (median 43.03s), a 18.8% lower median process time. The first optimizer run, which included initial dependency bundling, took 47.58s. On a focused 24-case pair, the original baseline median was 6.74s and prebundled median 4.01s across three trials per variant. Summed module collection time also fell from a 4.64s median to 1.86s. Ordinary host variability remains; these are local results, not hosted CI claims.

React Profiler on unchanged slow UI suites found 1,505 render commits / 6.0s actual render time for AccountDialog, 791–797 commits / 4.1–4.7s for VerifyApiDialog, and 1,392–1,398 commits / 7.8s for ApiCheckModalHost. The introduction rendered in the latter two suites. Counting its description translation calls across those runs found 69,158 before versus 5,626 after (about 92% fewer); all 14 keys remain present. Profiled overall suite elapsed medians were close and overlapping (31.05s before, 30.23s after), so no standalone elapsed-time gain is claimed for this localized change. The old stable-context mock experiment was rejected because React commit counts were unchanged and paired AccountDialog time was flat.

## E2E and CI review

The three requested slow Chromium E2E specs already use shard-parallelizable grouping. Their per-case servers, isolated persistent browser contexts, service-worker startup retry and teardown preserve real extension boundaries. Observed waits cover delayed page hydration, request/stream completion, cancellation, timeout and recovery assertions; no removable fixed waits or safe isolation changes were found. The E2E workflow already reuses one build, derives permission variants, duration-balances shards and caches spec durations; unit CI already restores per-shard Vitest module caches. No workflow edits were warranted.

## Acceptance

| Contract | Check | Result |
| --- | --- | --- |
| Same optimizer comparison cases | Four-suite ABBA-style trials and focused import trials | 204/204 and 24/24 identities/statuses match each run |
| Every introduction probe and tool label resolves its locale text | `VerificationProbeIntroduction.test.tsx` | 14 mapping cases pass |
| Language and selected probe stay dynamic | `VerificationProbeIntroduction.test.tsx` | English/Chinese and probe-change assertions pass |
| Translation extraction integrity | `pnpm run i18n:extract:ci` | Passed after explicit namespace keys were added |
| Compile, lint, build, CI tooling | `pnpm compile`, `pnpm lint`, `pnpm build`, `pnpm test:ci:scripts` | All passed; exact process timings in `artifacts/quality/results.json` |
| Scoped source coverage integrity | 276 cases across eight targeted suites | Same 3,607 source files and coverage hit sets; no hit changes |
| Requested Chromium E2E paths | Three named specs, four workers | 61/61 passed in 302.4s |
| Full suite with repository coverage thresholds | `artifacts/full/full.log`, `artifacts/full/tests.json`, and `artifacts/full/coverage/coverage-summary.json` | Passed, 2,248 files and 37,237 tests passed, 2 skipped, duration 1,684.61s |

## Final local result

The full coverage run completed on the candidate with all repository thresholds satisfied. The optimizer-specific baseline/candidate coverage comparison retained the same 3,607-source inventory and had no statement, function, or branch hit changes; five function-map location metadata differences did not change any hit count. `artifacts/coverage-comparison/integrity.json` is a separate instrumentation comparison for the UI translation experiment and reports metadata/hit differences in unrelated source locations, so it is not used to claim optimizer coverage parity.

Final local checks passed: `pnpm compile` (22.09s), `pnpm lint` (98.13s), Chrome `pnpm build` (13.69s), `pnpm test:ci:scripts` (11.85s), the three requested Chromium E2E specs (61/61 in 302.39s), i18n extraction, scoped coverage comparison, and the full coverage suite. The E2E runner's first invocation had a PowerShell reporter-argument quoting error before executing tests. The corrected invocation completed all 61 cases, and both outcomes remain in the local logs. The installed commit hook completed lint-staged formatting, the focused Vitest file, staged i18n extraction, color and typography lint, and the permission warning check. The changes were committed locally. Local benchmark timings establish a local test-runner improvement only. Hosted workflow timing, queue delay, and runner-work effects remain unmeasured. Nothing was pushed and no PR was created.

The 301 files in the ignored `artifacts/` directory, including full-run coverage output, were copied to `.scratch/local-retained/ci-perf-round4-batch2/artifacts/` in the primary checkout. SHA-256 hashes were verified for every copied file. Hosted CI timing, queue delay and runner-work effects remain unmeasured. No test scenarios, assertions or coverage gates were removed.
