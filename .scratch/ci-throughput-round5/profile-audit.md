# E2E duration profile audit

Reference checkout `49d3938d0be29a21dc5af8892b7d0a551e467942` on 2026-11-30 Singapore time. Evidence comes from the two completed round 4 hosted runs, read-only GitHub queries and Playwright discovery on this checkout with Node 24.22.2, pnpm 12.6.0 and Playwright 1.64.1. Browser test bodies and new hosted jobs were outside this audit.

**Decision.** The existing workflow can produce a matched hosted pair if both producers happen to select the same cache snapshot. It offers no input to guarantee that selection before launch. Verify the exact profile bytes and per-shard discovery after the runs or use the local `--durations` replay below. In round 4, **186 of 209 files and 933 of 1,051 Chromium cases changed numbered shards**. The source change alone cannot explain those timing differences.

## Profile and cache flow

1. The caller sets `derive_variants: true` and waits for the reusable build. The build first restores and validates an independent extension cache keyed by OS, architecture, build-input fingerprint and variant. A usable hit skips the producer's pnpm setup, install and extension build. The producer records the exact Node patch in the extension artifact; each smoke job downloads its extension and runs its own pnpm and Chromium preparation. Those caches remain separate controls in a timing experiment. [Smoke caller and setup](../../.github/workflows/e2e-smoke.yml#L155) · [Build cache and Node handoff](../../.github/workflows/e2e-build.yml#L33)
2. The profile producer requests `e2e-spec-durations-<run_id>-<run_attempt>` and falls back to the moving `e2e-spec-durations-` prefix. GitHub searches eligible ref scopes using the cache key and matching cache version. A prefix match selects the most recently created entry in the applicable scope. A feature dispatch can fall back to `main` when its own scope has no match. Sibling branch caches are isolated. A missing file becomes a version-1 empty profile, then the producer uploads one `e2e-shard-duration-profile` artifact with one-day retention and `overwrite: true`. [Build profile steps](../../.github/workflows/e2e-build.yml#L112) · [GitHub cache matching and scopes](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#cache-key-matching)
3. All eight default jobs download the named artifact from **their own run**. The job calls the planner with one-based index and total eight, passes the sorted spec paths or falls back to Playwright `--shard=i/8`, and appends `--grep-invert="major pages with"` in both modes. The planner scans the checkout, ignores the real-site, DNR, Firefox and isolated performance specs, and greedily assigns whole files by descending duration with stable tie-breaks. Missing weights use the median of known discovered files. Empty, unusable or zero-overlap profiles select the fallback. Equal bytes therefore need equal planner/config, eligible paths, shard count and case discovery for identical membership. A scheduling edit within a file can leave file membership intact while changing Playwright worker placement. [Smoke shard command](../../.github/workflows/e2e-smoke.yml#L271) · [Planner CLI](../../scripts/e2e-shard-plan.mjs#L21) · [Planner implementation](../../e2e/utils/e2eShardPlan.shared.js#L161) · [Download action inputs](https://github.com/actions/download-artifact/blob/v7/action.yml)
4. Non-PR runs, including manual dispatches, upload per-shard JSON when present. The publisher waits for smoke, keeps artifact-attempt directories distinct, and can publish after a non-cancelled smoke failure when reports exist. The writer sums each case's final-attempt duration by outer file and keeps the maximum file total across repeated reports. It saves only the manifest under that run and attempt's cache key. The fresh `generatedAt` means differing file hashes alone do not prove weight changes. Cross-run cache freshness and timing quality depend on which reports were available. [Smoke reports and publisher](../../.github/workflows/e2e-smoke.yml#L313) · [Aggregation](../../scripts/write-e2e-spec-durations.mjs#L38)

A failed-shard rerun reuses the frozen artifact while it is retained and the successful build is reused. Re-executing the producer requests a new attempt's cache key and can replace the named profile with a new artifact ID. The extension uploads also reuse names, with default overwrite behavior, so rerunning the entire build is no substitute for pinning a profile. The workflow's `workflow_dispatch: {}` has no input for a profile hash, cache key, run ID or artifact ID, and the CLI's `--durations` is available only where the caller passes it. Local downloads or REST cache listings cannot seed that input into a hosted job. A subsequent authorized hosted comparison could use refs that resolve to the same eligible snapshot and accept only a pair whose retained profile hashes and numbered memberships match. A stable cache window or simultaneous launches alone are insufficient. Preserve artifacts before the one-day retention expires, or treat missing evidence as an unmatched pair. [Workflow triggers](../../.github/workflows/e2e-smoke.yml#L67) · [Artifact replacement](https://github.com/actions/upload-artifact/blob/v7/README.md#overwriting-an-artifact) · [Actions cache REST endpoints](https://docs.github.com/en/rest/actions/cache)

## Round 4 evidence

| | Baseline | Candidate |
| --- | --- | --- |
| Run and commit | [46282289750](https://github.com/qixing-jk/all-api-hub/actions/runs/46282289750), `b526e7cf051aef8f83d75bf9893e00a041f60289` | [46283662724](https://github.com/qixing-jk/all-api-hub/actions/runs/46283662724), `2a206013e164942552b7a8488fa6a0bc86db0def` |
| Profile cache selected | `e2e-spec-durations-46274771523-1` on `refs/heads/main`, created 14:59:56.630 UTC | `e2e-spec-durations-46281748354-1` on `refs/heads/main`, created 16:14:26.446 UTC |
| Snapshot artifact ID, ZIP size | `15318332697`, 3,133 B | `15319425413`, 3,117 B |
| Extracted profile SHA-256 | `2923cf7b37c336162499d564c0f1a4659674495c2accdeb0116c8c8aa3829cca` | `c193f7c57eaad9628a297ab2f2ad331ac1407b970657b9c60b88209b7263d3bf` |
| Ordered plan SHA-256 | `e8f5c658e88698f569774412bc5bd9f93aa2b358a385fe5ae305bb55a3534ba0` | `4acf0fb1defe09fec567f4872215e01274e320f72f863d65a76e0d2ed3e8895d` |
| AgentRouter shard and file span | 2, 248.098 s | 3, 137.862 s |
| Latest default job, elapsed | 4, 616 s | 2, 626 s |
| Longest smoke step | 569 s, shard 4 | 581 s, shard 8 |
| Workflow elapsed from run creation | 670 s | 675 s |

Both runs were attempt-one manual dispatches on separate refs. The newer `main` profile was published during baseline execution. The baseline's own output was saved under its separate feature ref at 16:19:22.146 UTC, so it did not supply the candidate's weights. Both producer builds restored exact key `e2e-extension-v2-Linux-X64-0cd2bb1e35edb2ba21f54be8335998edd0070308fe54e4574d0bafd18782cc62-default`. The latest default jobs both show Ubuntu 26.04, four logical CPUs, AMD EPYC 7763, matching pnpm and Chromium cache keys and Node 24.22.2. Baseline shards 7 and 3 started 62 s and 70 s after build completion, while candidate default shards started after 3 s. AgentRouter's shard finished 23 s before the latest baseline shard and 85 s before the latest candidate shard. [Baseline producer log](https://github.com/qixing-jk/all-api-hub/actions/runs/46282289750/job/141406973178) · [Candidate producer log](https://github.com/qixing-jk/all-api-hub/actions/runs/46283662724/job/141411285946) · [Baseline shard 4](https://github.com/qixing-jk/all-api-hub/actions/runs/46282289750/job/141407131534) · [Candidate shard 2](https://github.com/qixing-jk/all-api-hub/actions/runs/46283662724/job/141411413548)

All 209 weights changed. Each planner replay exactly reproduced all eight retained per-shard file sets. Playwright `--list` on the reference checkout independently reproduced the complete inventory and the Chromium case identities for all 16 shard invocations. Every numbered shard's membership differed between runs. The browser cases were 1,044 passes and seven expected skips in each run, with zero retries and identical outcomes by identity. Each run also recorded eight skipped build-project setup instances, accounting for the earlier 1,059 total and 15 skips. The earlier round 4 summary's 575 s candidate smoke figure was the smoke step **on the latest-ending job**. The retained step timestamps show the maximum smoke step was shard 8's 581 s, with that job ending three seconds before shard 2. [Round 4 report and retained evidence](../ci-throughput-round4/artifacts/remote-agentrouter/report.md) · [Baseline run JSON](../ci-throughput-round4/artifacts/remote-agentrouter/baseline-run.json) · [Candidate run JSON](../ci-throughput-round4/artifacts/remote-agentrouter/candidate-run.json)

## Smallest controlled comparison

- **For an execution-only change**, use the same untouched extracted profile, once, in two isolated checkouts of the exact revisions. Use `--durations` with an absolute path outside both checkouts, or copy the bytes to `.e2e-durations/spec-durations.json` in each isolated checkout if the default path is needed. Keep the profile read-only as an experiment input by omitting the duration writer. A manifest regenerated from baseline reports describes a later set of weights and can yield a different plan. If only reports survive, extract each original shard's spec paths from the outer file suites, exclude the build setup, sort the paths as the planner did, and reuse those arguments directly after checking `--list` on both revisions. For count-based historical runs, preserve verified Playwright shard arguments and case identities, since file lists cannot encode a possible split within a file.
- **Run the smallest full shard containing the changed file and its original neighbours.** For this example, the frozen baseline puts AgentRouter in shard 2. An isolated one-file trial measures file behavior only. Shard 2 can establish local effects on file span, case work and shard time under co-resident load. It cannot establish a hosted wall-time gain. Repeat matched runs with order alternated, warm setup equivalently, keep the same Node, pnpm, Playwright browser, effective environment and Chrome flags, and let each case own its fresh profile. Keep CI retries/traces and reporters as the ordinary command configures them. Compare per-case outcomes and attempts as well as the shard time, count no failed or retried pair as clean, and retain its raw reports. A candidate with claims about the full suite needs all eight shards and comparable hosted queue, runner, build and publishing evidence. Sequential local shard sums and maxima answer local resource and tail questions only.
- **For a changed packing or cache-miss policy**, keep source, tests, runner and complete discovered inventory fixed. Change only the profile input or assignment, recording both memberships and measuring the slowest shard. For example, contrast the same frozen known profile with a separate file containing `{"version":1,"durations":{}}`. The empty profile must select the ordinary Playwright `--shard=i/8` path. Local execution can measure the resulting scheduling cost. Benchmarking restore/transfer or claiming a hosted wall gain still requires hosted measurements. A two-profile by two-revision crossover is only useful if the measured source effect must generalize across both co-resident loads.

Example PowerShell command for the execution-only test. Set `$profile` to the resolved retained baseline file and `$out` to a new, writable measurement directory outside both checkouts. In each prepared checkout run `pnpm install --frozen-lockfile --prefer-offline` and `pnpm exec playwright install chromium` beforehand. Prepare the default extension for each revision with `pnpm build:e2e`, or reuse the same validated artifact when the extension build fingerprint matches.

```powershell
$shard = 2
Get-FileHash $profile -Algorithm SHA256
$specs = @(node scripts/e2e-shard-plan.mjs --index $shard --total 8 --durations "$profile")
if ($LASTEXITCODE -ne 0 -or $specs.Count -eq 0) { throw 'Expected a nonempty frozen plan' }
$env:CI = 'true'
$env:AAH_E2E_BUILD_VARIANT = 'default'
$env:AAH_E2E_TYPE = 'default'
$env:AAH_E2E_SMOKE_ONLY = '1'
$env:AAH_E2E_WORKERS = '4'
$env:AAH_SKIP_E2E_BUILD = '1'
$env:AAH_E2E_SHARD_INDEX = "$shard"
$env:AAH_E2E_SHARD_TOTAL = '8'
$env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $out 'list.json'
pnpm exec playwright test --list --reporter=json @specs '--grep-invert=major pages with'
if ($LASTEXITCODE -ne 0) { throw 'Discovery failed' }
Remove-Item Env:PLAYWRIGHT_JSON_OUTPUT_FILE -ErrorAction SilentlyContinue
$env:AAH_E2E_JSON_REPORT = Join-Path $out 'run.json'
$elapsed = [Diagnostics.Stopwatch]::StartNew()
pnpm run e2e:default @specs '--grep-invert=major pages with'
$exit = $LASTEXITCODE
$elapsed.Stop()
[pscustomobject]@{ seconds = $elapsed.Elapsed.TotalSeconds; exitCode = $exit }
```

Compare `list.json` by outer file, nested suite titles, test title and project before timing. Confirm four actual workers in the report and that local env defaults did not set `AAH_E2E_USER_DATA_DIR` or real-site mode. Keep per-run output directories, exit status, reports and failure diagnostics. The frozen-profile replay and discovery were executed in this audit. The timing example above is a protocol for a later browser experiment.

## Hosted wall-time ranking

1. **Target verified scheduling or execution work on the latest-finishing shard.** Smoke occupied 569 s on the latest baseline job and 575 s on the latest candidate job. Scheduling has higher potential upside when it affects that tail without adding contention or retries. The observed AgentRouter change was off that path in both runs. Its result stays rejected as a workflow speedup. Apply the matched-membership protocol when testing a new hypothesis.
2. **Treat profile determinism as measurement and rerun integrity.** Transfer overhead is small in these runs. On the producer path both runs spent 1 s on restore and 1 s on upload. Default download steps took 0–2 s each and ran on separate jobs. The downstream publishing job took 14–16 s including its setup, with about 1 s in cache save. It is a future-run input producer. Its entire job duration cannot be attributed to cache restoration. Faster transfer or choosing a fixed profile with the same weights has limited direct upside.
3. **Investigate cache reliability only with evidence of repeated misses or materially worse weights.** Restoring a useful profile can avoid slow count-based packing. The planner's earlier 2.45× six-shard work imbalance supports plausibility and provides no present eight-shard wall-time estimate. Both audited runs restored usable profiles, and moving 186 files gives no evidence which profile is generally faster. Extension build misses are a separate optimization surface and both audited producers already took the fast path. [Historical planner context](../../e2e/utils/e2eShardPlan.shared.js#L4)

## Reproduce the evidence

Read-only GitHub and local commands used to identify refs, restore keys and source equivalence. Use the downloaded round 4 raw JSON under `../ci-throughput-round4/artifacts/remote-agentrouter/` if live logs expire. Artifact archive digests differ from the extracted profile SHA-256 above.

```powershell
$repo = 'qixing-jk/all-api-hub'
$runs = 46282289750, 46283662724
$buildJobs = 141406973178, 141411285946
foreach ($run in $runs) {
  gh api -X GET "repos/$repo/actions/runs/$run" --jq '{id,event,head_branch,head_sha,run_attempt}'
}
foreach ($job in $buildJobs) {
  gh run view -R $repo --job $job --log | Select-String 'Cache hit for|Cache restored from key'
}
gh api -X GET "repos/$repo/actions/caches" -f key=e2e-spec-durations- -F per_page=30 --jq '.actions_caches[] | [.key,.ref,.size_in_bytes,.created_at] | @tsv'
git diff --name-status b526e7cf05 2a206013e1
git diff b526e7cf05 2a206013e1 -- e2e/agentRouterLoginCheckIn.spec.ts
git diff --exit-code b526e7cf05 HEAD -- e2e scripts/e2e-shard-plan.mjs playwright.config.ts .github/workflows/e2e-build.yml .github/workflows/e2e-smoke.yml
```

Run the following from the reference checkout in PowerShell. It compares the exact planner file lists with retained reports, independently runs Playwright discovery, and exits nonzero on an identity mismatch. The plan digest hashes UTF-8 JSON of the eight arrays in shard order. The chromium-only identity SHA-256 here is `5cdef30ef4ea841a6af27394b4ef9a9334f28b429d63d3cbe694c175a94d2bb2` under the tuple encoding below. The earlier round 4 digest uses a different identity encoding and includes build setup instances.

```powershell
@'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = '.scratch/ci-throughput-round4/artifacts/remote-agentrouter'
const shards = Array.from({ length: 8 }, (_, i) => i + 1)
const read = (file) => JSON.parse(readFileSync(file))
const hash = (value) => createHash('sha256').update(value).digest('hex')
const flatten = (report) => {
  const cases = []
  function walk(suite, file, titles) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.projectName !== 'chromium') continue
        const key = JSON.stringify([file, ...titles, spec.title, test.projectName])
        cases.push({ key, file, status: test.status, results: test.results })
      }
    }
    for (const child of suite.suites ?? []) walk(child, file, [...titles, child.title])
  }
  for (const fileSuite of report.suites) {
    const file = 'e2e/' + fileSuite.file.replaceAll('\\', '/')
    walk(fileSuite, file, [])
  }
  return cases
}
const sides = {}
for (const label of ['baseline', 'candidate']) {
  const profile = path.join(root, label, 'profile/spec-durations.json')
  const durations = read(profile).durations
  const fileShard = new Map()
  const caseShard = new Map()
  const outcomes = new Map()
  const plan = []
  let rows = []
  let skips = 0
  let retries = 0
  let setups = 0
  for (const shard of shards) {
    const planned = execFileSync(process.execPath, [
      'scripts/e2e-shard-plan.mjs', '--index', String(shard),
      '--total', '8', '--durations', profile,
    ], { encoding: 'utf8' }).trim().split(/\r?\n/)
    plan.push(planned)
    const report = read(path.join(root, label, 'shard-' + shard, 'shard-' + shard + '.json'))
    const cases = flatten(report)
    const setup = report.suites.find(suite => suite.file === 'setup/build.setup.ts')
    assert.equal(setup.specs[0].tests[0].status, 'skipped')
    setups += 1
    const files = [...new Set(cases.map(item => item.file))].sort()
    assert.deepEqual(planned, files, label + ' shard ' + shard)
    for (const file of files) {
      assert(!fileShard.has(file))
      fileShard.set(file, shard)
    }
    for (const item of cases) {
      assert(!caseShard.has(item.key), item.key)
      caseShard.set(item.key, shard)
      outcomes.set(item.key, item.status)
      skips += Number(item.status === 'skipped')
      retries += item.results.filter(result => result.retry > 0).length
    }
    rows.push([shard, files.length, cases.length, report.stats.duration / 1000])
  }
  sides[label] = { durations, fileShard, caseShard, outcomes, plan }
  console.log(JSON.stringify({ label, profileSha256: hash(readFileSync(profile)),
    generatedAt: read(profile).generatedAt, durationKeys: Object.keys(durations).length,
    planSha256: hash(JSON.stringify(plan)), files: fileShard.size, cases: caseShard.size,
    setups, skips, retries, rows }))
}
const { baseline, candidate } = sides
assert.deepEqual(baseline.outcomes, candidate.outcomes)
const moved = (before, after) => [...before].filter(([key, shard]) => after.get(key) !== shard).length
console.log(JSON.stringify({
  changedDurations: [...new Set([...Object.keys(baseline.durations), ...Object.keys(candidate.durations)])]
    .filter(key => baseline.durations[key] !== candidate.durations[key]).length,
  movedFiles: moved(baseline.fileShard, candidate.fileShard),
  movedCases: moved(baseline.caseShard, candidate.caseShard),
  matchingNumberedShards: shards.filter(i => JSON.stringify(baseline.plan[i - 1]) === JSON.stringify(candidate.plan[i - 1])),
  agentRouterShard: [baseline, candidate].map(side => side.fileShard.get('e2e/agentRouterLoginCheckIn.spec.ts')),
  identitySha256: hash(JSON.stringify([...baseline.caseShard.keys()].sort())),
}))

const temp = mkdtempSync(path.join(tmpdir(), 'aah-profile-audit-'))
try {
  function discover(files) {
    const output = path.join(temp, 'list.json')
    execFileSync(process.execPath, [
      'node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json',
      '--grep-invert=major pages with', ...files,
    ], { env: { ...process.env, CI: 'true', AAH_E2E_WORKERS: '4',
      AAH_E2E_BUILD_VARIANT: 'default', AAH_E2E_SMOKE_ONLY: '1',
      AAH_SKIP_E2E_BUILD: '1', AAH_E2E_TYPE: 'default', PLAYWRIGHT_JSON_OUTPUT_FILE: output } })
    const report = read(output)
    assert.deepEqual(report.errors, [])
    return flatten(report).map(item => item.key).sort()
  }
  assert.deepEqual(discover([]), [...baseline.caseShard.keys()].sort())
  for (const [label, side] of Object.entries(sides)) {
    for (const shard of shards) {
      const expected = [...side.caseShard].filter(([, i]) => i === shard).map(([key]) => key).sort()
      assert.deepEqual(discover(side.plan[shard - 1]), expected, label + ' shard ' + shard)
    }
    console.log('Playwright --list verified every ' + label + ' shard against hosted case identities')
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
'@ | node --input-type=module
```
