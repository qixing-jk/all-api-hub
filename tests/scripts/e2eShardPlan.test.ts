import { execFileSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  assignSpecShards,
  fallbackSpecWeight,
  listShardableSpecs,
  planSpecShard,
  readSpecDurations,
} from "~~/e2e/utils/e2eShardPlan.shared.js"

const directories: string[] = []
const smokeWorkflow = readFileSync(
  ".github/workflows/e2e-smoke.yml",
  "utf8",
).replace(/\r/g, "")
it.each([
  ["e2e-smoke", "Run E2E smoke", "8"],
  ["e2e-browser-compat", "Run browser compatibility E2E", "2"],
])(
  "%s propagates planner failures and preserves empty-plan fallback",
  (name, stepName, total) => {
    const workflow = readFileSync(
      `.github/workflows/${name}.yml`,
      "utf8",
    ).replace(/\r/g, "")
    const step = workflow
      .split(`      - name: ${stepName}`)[1]
      ?.split("      - name:")[0]
    if (!step) throw new Error(`Missing ${stepName} step`)
    const script = step
      .split("        run: |\n")[1]
      ?.split("\n")
      .filter((line) => line.startsWith("          "))
      .map((line) => line.slice(10))
      .join("\n")
    expect(script).toBeDefined()
    function run(mode: string) {
      return execFileSync(
        process.platform === "win32"
          ? "C:/Program Files/Git/bin/bash.exe"
          : "bash",
        [
          "-c",
          `node() { if [ "$PLAN_MODE" = fail ]; then return 9; fi; if [ "$PLAN_MODE" = specs ]; then printf 'e2e/a.spec.ts\\ne2e/b.spec.ts\\n'; fi; }; pnpm() { printf '%s\\n' "$@"; };\n${script}`,
        ],
        {
          env: {
            ...process.env,
            PLAN_MODE: mode,
            AAH_E2E_SHARD_INDEX: "2",
            AAH_E2E_SHARD_TOTAL: total,
            AAH_E2E_TYPE: "default",
          },
          encoding: "utf8",
        },
      )
    }
    expect(() => run("fail")).toThrow()
    expect(run("empty")).toContain(`--shard=2/${total}`)
    expect(run("specs")).toContain("e2e/a.spec.ts")
    expect(run("specs")).toContain("e2e/b.spec.ts")
    expect(run("specs")).not.toContain("--shard=")
  },
)
it("schedules every default shard in the configured eight-shard smoke plan", () => {
  const job = smokeWorkflow
    .split(/^ {2}e2e-smoke:$/m)[1]
    ?.split(/^ {2}[\w-]+:$/m)[0]
  expect(job).toBeDefined()
  const total = Number(job?.match(/AAH_E2E_SHARD_TOTAL: "(\d+)"/)?.[1])
  const indices = [...(job ?? "").matchAll(/^ {12}shard: (\d+)$/gm)].map(
    (match) => Number(match[1]),
  )
  expect(total).toBe(8)
  expect(indices).toEqual(
    Array.from({ length: total }, (_, index) => index + 1),
  )
})
it("restores timings before planning and skips publishing absent reports", () => {
  expect(
    smokeWorkflow.indexOf("- name: Restore E2E spec durations"),
  ).toBeGreaterThan(-1)
  expect(
    smokeWorkflow.indexOf("- name: Restore E2E spec durations"),
  ).toBeLessThan(smokeWorkflow.indexOf("- name: Run E2E smoke"))
  const write = smokeWorkflow
    .split("- name: Write spec durations manifest")[1]
    ?.split("- name:")[0]
  const save = smokeWorkflow.split("- name: Save spec durations")[1]
  expect(write).toContain("hashFiles('.e2e-durations/reports/**/*.json') != ''")
  expect(save).toContain(
    "hashFiles('.e2e-durations/spec-durations.json') != ''",
  )
})
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true })
})

function temporaryDirectory() {
  const directory = mkdtempSync(path.join(tmpdir(), "aah-e2e-shard-plan-"))
  directories.push(directory)
  return directory
}

function specEntry(key: string, weight: number) {
  return { key, weight }
}

it.each([
  [600, 200],
  [200, 600],
])(
  "retains same-named retry reports in either download order (%j, %j)",
  (first, second) => {
    const directory = temporaryDirectory()
    const reports = path.join(directory, "reports")
    const download = smokeWorkflow
      .split("- name: Download spec duration reports")[1]
      ?.split("- name:")[0]
    expect(download).toBeDefined()
    // Model download-artifact's documented extraction boundary using the workflow's
    // actual setting. Both attempts contain shard-6.json; shard 5 was not rerun.
    const merged = /merge-multiple: true/.test(download ?? "")
    for (const [index, duration] of [first, second].entries()) {
      const target = merged
        ? reports
        : path.join(reports, `e2e-spec-durations-6-${index + 1}`)
      mkdirSync(target, { recursive: true })
      writeFileSync(
        path.join(target, "shard-6.json"),
        JSON.stringify({
          suites: [
            {
              specs: [
                {
                  file: "modelListCommonFlows.spec.ts",
                  tests: [{ results: [{ duration }] }],
                },
              ],
            },
          ],
        }),
      )
    }
    const retained = merged
      ? reports
      : path.join(reports, "e2e-spec-durations-5-1")
    mkdirSync(retained, { recursive: true })
    writeFileSync(
      path.join(retained, "shard-5.json"),
      JSON.stringify({
        suites: [
          {
            specs: [
              {
                file: "other.spec.ts",
                tests: [{ results: [{ duration: 300 }] }],
              },
            ],
          },
        ],
      }),
    )
    const output = path.join(directory, "durations.json")
    execFileSync(process.execPath, [
      path.resolve("scripts/write-e2e-spec-durations.mjs"),
      reports,
      output,
    ])
    expect(JSON.parse(readFileSync(output, "utf8")).durations).toEqual({
      "e2e/modelListCommonFlows.spec.ts": 600,
      "e2e/other.spec.ts": 300,
    })
    expect(
      readdirSync(reports, { recursive: true, encoding: "utf8" }).filter(
        (name) => name.endsWith(".json"),
      ),
    ).toHaveLength(3)
  },
)

it("keeps the run's shard assignments when newly published timings change", async () => {
  const directory = temporaryDirectory()
  mkdirSync(path.join(directory, "e2e"))
  const durations = Object.fromEntries(
    Array.from({ length: 18 }, (_, index) => {
      const file = `e2e/spec-${index}.spec.ts`
      writeFileSync(path.join(directory, file), "")
      return [file, (index + 1) * 100]
    }),
  )
  const original = JSON.stringify({ version: 1, durations })
  const snapshot = path.join(directory, "snapshot.json")
  const cache = path.join(directory, "latest.json")
  writeFileSync(snapshot, original)
  writeFileSync(cache, original)
  const restore = smokeWorkflow
    .split("- name: Restore E2E spec durations")[1]
    ?.split("- name:")[0]
  expect(restore).toBeDefined()
  // Artifacts belong to this workflow run; a cache prefix reads newly published
  // timings instead. Exercise the planner with that external input boundary.
  const input = restore?.includes("actions/download-artifact")
    ? snapshot
    : cache
  const options = { cwd: directory, index: 6, total: 6, durationsPath: input }
  const first = await planSpecShard(options)
  writeFileSync(
    cache,
    JSON.stringify({
      version: 1,
      durations: { ...durations, "e2e/spec-0.spec.ts": 50_000 },
    }),
  )
  expect(await planSpecShard(options)).toEqual(first)

  const build = readFileSync(".github/workflows/e2e-build.yml", "utf8")
  const publish = build
    .split("- name: Upload E2E shard duration profile")[1]
    ?.split("- name:")[0]
  const restoreProfile = build
    .split("- name: Restore E2E shard duration profile")[1]
    ?.split("- name:")[0]
  expect(restoreProfile).toBeDefined()
  const cachePath = restoreProfile?.match(/\n\s+path: (\S+)/)?.[1]
  expect(cachePath).toBe(".e2e-durations")
  expect(publish).toContain(`path: ${cachePath}/spec-durations.json`)
  expect(restore).toContain(`path: ${cachePath}`)
  const restoreKey = restoreProfile?.match(/\n\s+key: ([^\r\n]+)/)?.[1]
  const save = smokeWorkflow.split("- name: Save spec durations")[1]
  expect(restoreKey).toBe(save?.match(/\n\s+key: ([^\r\n]+)/)?.[1])
  const prefix = restoreProfile?.match(/restore-keys:\s*\|\s*(\S+)/)?.[1]
  expect(prefix).toBeDefined()
  expect(restoreKey?.startsWith(prefix ?? "")).toBe(true)
  const artifactName = publish?.match(/\n\s+name: (\S+)/)?.[1]
  expect(artifactName).toBeDefined()
  expect(restore).toContain(`name: ${artifactName}`)
})

it("snapshots an empty cache without replacing an existing duration profile", () => {
  const directory = temporaryDirectory()
  const build = readFileSync(".github/workflows/e2e-build.yml", "utf8").replace(
    /\r/g,
    "",
  )
  const step = build
    .split("- name: Preserve an empty profile on a cache miss")[1]
    ?.split("- name:")[0]
  const script = step
    ?.split("        run: |\n")[1]
    ?.split("\n")
    .map((line) => line.slice(10))
    .join("\n")
  if (!script) throw new Error("Missing profile snapshot initializer")
  const run = () =>
    execFileSync(
      process.platform === "win32"
        ? "C:/Program Files/Git/bin/bash.exe"
        : "bash",
      ["-e", "-c", script],
      { cwd: directory },
    )
  run()
  const profile = path.join(directory, ".e2e-durations/spec-durations.json")
  expect(JSON.parse(readFileSync(profile, "utf8"))).toEqual({
    version: 1,
    durations: {},
  })
  const existing = JSON.stringify({
    version: 1,
    durations: { "e2e/a.spec.ts": 123 },
  })
  writeFileSync(profile, existing)
  run()
  expect(readFileSync(profile, "utf8")).toBe(existing)
})

describe("duration-balanced spec packing", () => {
  it("collects all Playwright default test filename variants", async () => {
    const cwd = temporaryDirectory()
    mkdirSync(path.join(cwd, "e2e"))
    const names = [
      "a.spec.ts",
      "b.test.ts",
      "c.spec.js",
      "d.test.mjs",
      "e.spec.cts",
      "f.test.tsx",
      "g.spec.jsx",
      "h.test.cjs",
      "i.spec.mts",
      "j.test.ctsx",
      "k.spec.mtsx",
      "l.spec.cjsx",
      "m.test.mjsx",
    ]
    for (const name of [...names, "helper.ts"])
      writeFileSync(path.join(cwd, "e2e", name), "")
    expect(await listShardableSpecs(cwd)).toEqual(
      names.map((name) => `e2e/${name}`).sort(),
    )
  })
  it("assigns every spec to exactly one shard", () => {
    const specs = Array.from({ length: 37 }, (_, index) =>
      specEntry(`e2e/spec-${index}.spec.ts`, (index % 7) * 10 + 1),
    )
    for (const total of [1, 2, 3, 6, 8]) {
      const shards = assignSpecShards(specs, total)
      const assigned = shards.flat().map((entry) => entry.key)
      expect(shards).toHaveLength(total)
      expect(assigned.sort()).toEqual(specs.map((spec) => spec.key).sort())
    }
  })

  it("keeps shard work within a tenth of the lightest shard", () => {
    const weights = [
      217, 163, 161, 150, 94, 76, 75, 73, 72, 71, 69, 68, 65, 59, 57, 56, 47,
      44, 32, 30, 28, 25, 22, 20, 18, 16, 14, 12, 10, 8,
    ]
    const specs = weights.map((weight, index) =>
      specEntry(`e2e/spec-${index}.spec.ts`, weight),
    )
    const loads = assignSpecShards(specs, 6).map((shard) =>
      shard.reduce((total, entry) => total + entry.weight, 0),
    )
    expect(Math.max(...loads) / Math.min(...loads)).toBeLessThan(1.1)
  })

  it("is deterministic and spreads equal weights instead of filling shard zero", () => {
    const specs = Array.from({ length: 12 }, (_, index) =>
      specEntry(`e2e/spec-${String(index).padStart(2, "0")}.spec.ts`, 100),
    )
    const first = assignSpecShards(specs, 6).map((shard) =>
      shard.map((entry) => entry.key),
    )
    const second = assignSpecShards([...specs].reverse(), 6).map((shard) =>
      shard.map((entry) => entry.key),
    )
    expect(second).toEqual(first)
    for (const shard of first) expect(shard).toHaveLength(2)
  })

  it.each([
    [[], 0],
    [[30], 30],
    [[10, 30], 20],
    [[10, 20, 31], 20],
  ])("falls back to the median weight for %j", (weights, expected) => {
    expect(fallbackSpecWeight(weights as number[])).toBe(expected)
  })
})

describe("shard planning", () => {
  it("returns no plan without a durations manifest so the caller can fall back", async () => {
    const cwd = temporaryDirectory()
    mkdirSync(path.join(cwd, "e2e"), { recursive: true })
    writeFileSync(path.join(cwd, "e2e", "a.spec.ts"), "")
    expect(await planSpecShard({ cwd, index: 1, total: 2 })).toBeNull()
  })

  it("rejects a shard index outside the requested total", async () => {
    const cwd = temporaryDirectory()
    await expect(planSpecShard({ cwd, index: 4, total: 3 })).rejects.toThrow(
      /outside 1\.\.3/,
    )
  })

  it("weights unlisted specs at the median instead of treating them as free", async () => {
    const cwd = temporaryDirectory()
    mkdirSync(path.join(cwd, "e2e"), { recursive: true })
    for (const name of ["heavy", "medium", "light", "new"]) {
      writeFileSync(path.join(cwd, "e2e", `${name}.spec.ts`), "")
    }
    writeFileSync(
      path.join(cwd, "durations.json"),
      JSON.stringify({
        version: 1,
        durations: {
          "e2e/heavy.spec.ts": 300_000,
          "e2e/medium.spec.ts": 20_000,
          "e2e/light.spec.ts": 5_000,
        },
      }),
    )
    const shards = await Promise.all(
      [1, 2].map((index) =>
        planSpecShard({
          cwd,
          index,
          total: 2,
          durationsPath: "durations.json",
        }),
      ),
    )
    // The heavy spec lands alone, and the median-weighted unknown does not follow it
    // into the same shard.
    expect(shards.flat().sort()).toEqual([
      "e2e/heavy.spec.ts",
      "e2e/light.spec.ts",
      "e2e/medium.spec.ts",
      "e2e/new.spec.ts",
    ])
    expect(shards[0]).toEqual(["e2e/heavy.spec.ts"])
    expect(shards[1]).toHaveLength(3)
  })

  it("ignores manifests without any duration this repository can use", async () => {
    const cwd = temporaryDirectory()
    mkdirSync(path.join(cwd, "e2e"), { recursive: true })
    writeFileSync(path.join(cwd, "e2e", "a.spec.ts"), "")
    writeFileSync(
      path.join(cwd, "durations.json"),
      JSON.stringify({ version: 1, durations: { "e2e/gone.spec.ts": 1000 } }),
    )
    expect(
      await planSpecShard({
        cwd,
        index: 1,
        total: 1,
        durationsPath: "durations.json",
      }),
    ).toBeNull()
  })

  it.each([
    ["missing", null],
    ["malformed", "{"],
    ["wrong version", JSON.stringify({ version: 2, durations: {} })],
    ["empty", JSON.stringify({ version: 1, durations: {} })],
  ])("treats a %s manifest as unusable", async (_label, contents) => {
    const cwd = temporaryDirectory()
    if (contents !== null) {
      writeFileSync(path.join(cwd, "durations.json"), contents)
    }
    expect(await readSpecDurations(cwd, "durations.json")).toBeNull()
  })
})

describe("repository spec inventory", () => {
  it("skips the suites the smoke run never collects", async () => {
    const specs = await listShardableSpecs(process.cwd())
    expect(specs.length).toBeGreaterThan(100)
    expect(specs).toEqual([...specs].sort())
    expect(specs).toContain("e2e/accountActionMenu.spec.ts")
    expect(specs).not.toContain("e2e/multiAccountPerformance.spec.ts")
    for (const spec of specs) {
      expect(spec.startsWith("e2e/")).toBe(true)
      expect(spec.endsWith(".spec.ts")).toBe(true)
      expect(spec).not.toMatch(/^e2e\/(realSite|dnrRequired|firefox)\//u)
    }
  })

  async function plannedSpecs(total: number) {
    const cwd = temporaryDirectory()
    const specs = await listShardableSpecs(process.cwd())
    const manifest = {
      version: 1,
      durations: Object.fromEntries(
        specs.map((spec, index) => [spec, 1000 + index * 37]),
      ),
    }
    const durationsPath = path.join(cwd, "durations.json")
    writeFileSync(durationsPath, JSON.stringify(manifest))
    const planned = []
    for (let index = 1; index <= total; index += 1) {
      const shard = await planSpecShard({
        cwd: process.cwd(),
        index,
        total,
        durationsPath,
      })
      expect(shard).not.toBeNull()
      planned.push(...(shard ?? []))
    }
    return { specs, planned }
  }

  it("covers every collected spec across the default shards", async () => {
    const total = Number(
      smokeWorkflow.match(/AAH_E2E_SHARD_TOTAL: "(\d+)"/)?.[1],
    )
    const { specs, planned } = await plannedSpecs(total)
    // A spec missing from every shard would silently stop running in CI.
    expect(planned.sort()).toEqual(specs)
  })

  it("covers every collected spec across the browser compatibility shards", async () => {
    const workflow = readFileSync(
      ".github/workflows/e2e-browser-compat.yml",
      "utf8",
    )
    const total = Number(workflow.match(/AAH_E2E_SHARD_TOTAL: "(\d+)"/)?.[1])
    expect(total).toBeGreaterThan(0)
    const { specs, planned } = await plannedSpecs(total)
    expect(planned.sort()).toEqual(specs)
  })
})

describe("durations manifest writer", () => {
  it("attributes shared scenario timings to each collecting spec", () => {
    const reports = temporaryDirectory()
    const output = path.join(reports, "spec-durations.json")
    writeFileSync(
      path.join(reports, "shard-1.json"),
      JSON.stringify({
        suites: [
          {
            file: "balanceDefaultDisplay.spec.ts",
            suites: [
              {
                file: "scenarios/balanceDefaultDisplay.ts",
                specs: [
                  {
                    file: "scenarios/balanceDefaultDisplay.ts",
                    tests: [
                      { results: [{ duration: 7481, status: "passed" }] },
                    ],
                  },
                ],
              },
            ],
          },
          {
            file: "other.spec.ts",
            specs: [
              {
                file: "scenarios/balanceDefaultDisplay.ts",
                tests: [{ results: [{ duration: 2000, status: "passed" }] }],
              },
            ],
          },
          {
            file: "setup/build.setup.ts",
            specs: [
              {
                file: "scenarios/build.ts",
                tests: [{ results: [{ duration: 90000, status: "passed" }] }],
              },
            ],
          },
        ],
      }),
    )
    execFileSync(
      process.execPath,
      ["scripts/write-e2e-spec-durations.mjs", reports, output],
      { stdio: "pipe" },
    )
    expect(JSON.parse(readFileSync(output, "utf8")).durations).toEqual({
      "e2e/balanceDefaultDisplay.spec.ts": 7481,
      "e2e/other.spec.ts": 2000,
    })
  })

  it("sums the final attempt of each test per spec file", () => {
    const reports = temporaryDirectory()
    const output = path.join(reports, "spec-durations.json")
    writeFileSync(
      path.join(reports, "shard-1.json"),
      JSON.stringify({
        suites: [
          {
            title: "accountActionMenu.spec.ts",
            file: "e2e/accountActionMenu.spec.ts",
            specs: [
              {
                title: "opens the menu",
                tests: [
                  {
                    results: [
                      { duration: 5000, status: "failed" },
                      { duration: 2000, status: "passed" },
                    ],
                  },
                ],
              },
            ],
            suites: [
              {
                title: "nested",
                specs: [
                  {
                    title: "keeps state",
                    file: "e2e/accountActionMenu.spec.ts",
                    tests: [
                      { results: [{ duration: 3000, status: "passed" }] },
                    ],
                  },
                ],
              },
            ],
          },
          {
            // Playwright reports paths relative to `testDir` (`e2e`).
            title: "other.spec.ts",
            file: "other.spec.ts",
            specs: [
              {
                title: "runs",
                tests: [{ results: [{ duration: 7000, status: "passed" }] }],
              },
            ],
          },
          {
            // Setup suites are reported too and must not become shard weights.
            title: "build.setup.ts",
            file: "setup/build.setup.ts",
            specs: [
              {
                title: "builds",
                tests: [{ results: [{ duration: 90000, status: "passed" }] }],
              },
            ],
          },
        ],
      }),
    )
    execFileSync(
      process.execPath,
      ["scripts/write-e2e-spec-durations.mjs", reports, output],
      { stdio: "ignore" },
    )
    const manifest = JSON.parse(readFileSync(output, "utf8"))
    expect(manifest.version).toBe(1)
    expect(manifest.durations["e2e/accountActionMenu.spec.ts"]).toBe(5000)
    expect(manifest.durations["e2e/other.spec.ts"]).toBe(7000)
  })
})
