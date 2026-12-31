import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { describe, expect, it } from "vitest"

import { bashPath, workflowCommand } from "./workflowCommand.mjs"

function workflow(name: string) {
  return readFileSync(`.github/workflows/${name}.yml`, "utf8")
}

function job(source: string, name: string) {
  const body = source
    .split(new RegExp(`^  ${name}:\\r?$`, "m"))[1]
    ?.split(/^ {2}[\w-]+:\r?$/m)[0]
  if (!body) throw new Error(`Missing job ${name}`)
  return body
}

function compatibilitySteps() {
  const source = job(workflow("e2e-browser-compat"), "chrome-compat")
  const [header = "", ...steps] = source.split(/^ {6}- /m)
  function step(name: string) {
    const body = steps.find(
      (text) => text.split(/\r?\n/, 1)[0] === `name: ${name}`,
    )
    if (!body) throw new Error(`Missing Chrome compatibility step: ${name}`)
    return body
  }
  return {
    header,
    setup: step("Setup Chrome ${{ matrix.chrome_version }}"),
    suite: step("Run browser compatibility E2E"),
    performance: step("Run isolated performance E2E"),
    upload: step("Upload performance measurements"),
  }
}

function compatibilityMatrix(...inputs: string[]) {
  return spawnSync(
    process.execPath,
    ["scripts/github-browser-compat-matrix.mjs", ...inputs],
    { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "" } },
  )
}

type CompatibilityMatrixCell = {
  chrome_version: string
  shard: number
  runner_image: string
}

function crossoverCells(plan: string, versions = "all", shards = "all") {
  const result = compatibilityMatrix(versions, shards, plan)
  expect(result.status, result.stderr).toBe(0)
  return JSON.parse(result.stdout).include as CompatibilityMatrixCell[]
}

function assertPairedCrossoverCells(
  first: CompatibilityMatrixCell[],
  second: CompatibilityMatrixCell[],
) {
  const key = (cell: CompatibilityMatrixCell) =>
    `${cell.chrome_version}/${cell.shard}`
  expect(new Set(first.map(key)).size).toBe(first.length)
  expect(new Set(second.map(key)).size).toBe(second.length)
  expect(new Set(second.map(key))).toEqual(new Set(first.map(key)))
  const secondByKey = new Map(second.map((cell) => [key(cell), cell]))
  for (const cell of first) {
    expect(secondByKey.get(key(cell))?.runner_image).toBeDefined()
    expect(secondByKey.get(key(cell))?.runner_image).not.toBe(cell.runner_image)
  }
}

function assertCrossoverWorkflowGuards(source: string) {
  const roundOne = job(source, "crossover-round-1")
  const roundTwo = job(source, "crossover-round-2")
  for (const round of [roundOne, roundTwo]) {
    expect(round).toContain(
      "chrome_versions: ${{ inputs.chrome_versions || 'all' }}",
    )
    expect(round).toContain("shards: ${{ inputs.shards || 'all' }}")
  }
  const condition = (round: string) =>
    round.match(/^ {4}if: \$\{\{ (.*) \}\}$/m)?.[1] ?? ""
  const allowed = (
    expression: string,
    build: string,
    roundOneResult?: string,
    cancelled = false,
  ) => {
    const javascriptExpression = expression
      .replaceAll("needs.e2e-build", "needs['e2e-build']")
      .replaceAll("needs.crossover-round-1", "needs['crossover-round-1']")
    return runInNewContext(javascriptExpression, {
      inputs: { runner_plan: "crossover-both" },
      needs: {
        "e2e-build": { result: build },
        "crossover-round-1": { result: roundOneResult },
      },
      cancelled: () => cancelled,
    })
  }
  const firstCondition = condition(roundOne)
  const secondCondition = condition(roundTwo)
  expect(firstCondition).not.toBe("")
  expect(secondCondition).not.toBe("")
  expect(allowed(firstCondition, "success")).toBe(true)
  expect(allowed(firstCondition, "failure")).toBe(false)
  expect(allowed(firstCondition, "skipped")).toBe(false)
  expect(allowed(firstCondition, "success", undefined, true)).toBe(false)
  expect(allowed(secondCondition, "success", "success")).toBe(true)
  expect(allowed(secondCondition, "success", "failure")).toBe(true)
  expect(allowed(secondCondition, "success", "cancelled")).toBe(false)
  expect(allowed(secondCondition, "success", "skipped")).toBe(false)
  expect(allowed(secondCondition, "failure", "success")).toBe(false)
  expect(allowed(secondCondition, "skipped", "failure")).toBe(false)
  expect(allowed(secondCondition, "success", "failure", true)).toBe(false)
}

function realSiteEnvironment(values: Record<string, string>) {
  const directory = mkdtempSync(join(tmpdir(), "real-site-environment-"))
  const files = Object.fromEntries(
    ["GITHUB_ENV", "GITHUB_OUTPUT", "GITHUB_STEP_SUMMARY"].map((key) => [
      key,
      join(directory, key).replaceAll("\\", "/"),
    ]),
  )
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(REAL_SITE_|MANAGED_SITE_|WEBDAV_|GITHUB_GIST_)/.test(key),
    ),
  )
  try {
    const result = spawnSync(
      bashPath(),
      [
        "--noprofile",
        "--norc",
        "-e",
        "-o",
        "pipefail",
        "-c",
        workflowCommand(
          "e2e-real-site.yml",
          "Export selected real-site environment",
        ),
      ],
      { encoding: "utf8", env: { ...env, ...files, ...values } },
    )
    const read = (key: string) => {
      const path = files[key]!
      return existsSync(path) ? readFileSync(path, "utf8") : ""
    }
    return {
      ...result,
      exported: read("GITHUB_ENV"),
      decision: read("GITHUB_OUTPUT"),
      summary: read("GITHUB_STEP_SUMMARY"),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe("real-site prerequisites", () => {
  it("reports an unconfigured account as skipped before browser setup", () => {
    const result = realSiteEnvironment({
      REAL_SITE_KIND: "account",
      REAL_SITE_CATEGORY: "account",
      REAL_SITE_ENV_PREFIX: "ONE_HUB",
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.decision).toBe("runnable=false\n")
    expect(result.summary).toContain("Skipped")
    expect(result.summary).toContain("account/ONE_HUB")
    expect(result.summary).toContain("AAH_E2E_ONE_HUB_BASE_URL")
    expect(result.summary).toContain("AAH_E2E_ONE_HUB_USERNAME")
    expect(result.summary).toContain("AAH_E2E_ONE_HUB_PASSWORD")
  })

  const configured = {
    REAL_SITE_BASE_URL: "https://example.test",
    REAL_SITE_USERNAME: "synthetic-user",
    REAL_SITE_PASSWORD: "synthetic-password $() ' !",
    WEBDAV_URL: "https://example.test/dav",
    WEBDAV_USERNAME: "synthetic-dav-user",
    WEBDAV_PASSWORD: "synthetic-dav-password",
    GITHUB_GIST_TOKEN: "synthetic-gist-token",
  }

  it.each([
    ["account", "REAL_SITE_BASE_URL"],
    ["account", "REAL_SITE_USERNAME"],
    ["account", "REAL_SITE_PASSWORD"],
    ["webdav", "WEBDAV_URL"],
    ["webdav", "WEBDAV_USERNAME"],
    ["webdav", "WEBDAV_PASSWORD"],
    ["gist", "GITHUB_GIST_TOKEN"],
  ])(
    "skips %s when only %s is missing without logging secrets",
    (kind, key) => {
      const result = realSiteEnvironment({
        ...configured,
        REAL_SITE_KIND: kind,
        REAL_SITE_CATEGORY: kind,
        REAL_SITE_ENV_PREFIX: "EXAMPLE",
        [key]: "",
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.decision).toBe("runnable=false\n")
      expect(result.summary).toContain("No browser tests ran")
      expect(result.stdout).toContain("::warning::")
      for (const value of Object.values(configured)) {
        expect(result.stdout + result.stderr + result.summary).not.toContain(
          value,
        )
      }
    },
  )

  it.each([
    ["account", "NEW_API", "USERNAME", "synthetic-user"],
    ["account", "ONE_HUB", "PASSWORD", configured.REAL_SITE_PASSWORD],
    ["account", "DONE_HUB", "BASE_URL", "https://example.test"],
    ["account", "VELOERA", "USERNAME", "synthetic-user"],
    ["account", "SUB2API", "USERNAME", "synthetic-user"],
    ["webdav", "CTFILE_WEBDAV", "URL", "https://example.test/dav"],
    ["webdav", "NUTSTORE_WEBDAV", "USERNAME", "synthetic-dav-user"],
    ["webdav", "OPENCLOUD_WEBDAV", "PASSWORD", "synthetic-dav-password"],
    ["gist", "GITHUB_GIST", "TOKEN", "synthetic-gist-token"],
  ])(
    "runs configured %s/%s and preserves its exported credentials",
    (kind, prefix, key, value) => {
      const result = realSiteEnvironment({
        ...configured,
        REAL_SITE_KIND: kind,
        REAL_SITE_CATEGORY: kind,
        REAL_SITE_ENV_PREFIX: prefix,
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.decision).toBe("runnable=true\n")
      expect(result.summary).toBe("")
      expect(result.exported).toContain(`AAH_E2E_${prefix}_${key}=${value}\n`)
      expect(result.stdout + result.stderr).not.toContain(value)
    },
  )

  it("lets managed suites select partial flows when account credentials are absent", () => {
    const result = realSiteEnvironment({
      REAL_SITE_KIND: "managed-site",
      REAL_SITE_CATEGORY: "managed-site",
      REAL_SITE_ENV_PREFIX: "NEW_API",
      REAL_SITE_BASE_URL: "https://example.test",
      MANAGED_SITE_ADMIN_USERNAME: "synthetic-admin",
      MANAGED_SITE_ADMIN_PASSWORD: "synthetic-admin-password",
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.decision).toBe("runnable=true\n")
    expect(result.summary).toBe("")
    expect(result.exported).toContain(
      "AAH_E2E_NEW_API_ADMIN_USERNAME=synthetic-admin\n",
    )
    expect(result.stdout).toContain("AAH_E2E_NEW_API_ADMIN_TOKEN")
  })

  it("does not preempt a new target kind with different prerequisites", () => {
    const result = realSiteEnvironment({
      REAL_SITE_KIND: "future-kind",
      REAL_SITE_CATEGORY: "future-kind",
      REAL_SITE_ENV_PREFIX: "EXAMPLE",
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.decision).toBe("runnable=true\n")
  })

  it("gates setup and execution after the prerequisite decision", () => {
    const source = job(workflow("e2e-real-site"), "real-site-e2e")
    const check = source.indexOf(
      "- name: Export selected real-site environment",
    )
    expect(check).toBeGreaterThan(-1)
    for (const name of [
      "Checkout code",
      "Download E2E extension",
      "Setup pnpm",
      "Setup Node.js",
      "Install dependencies",
      "Prepare Chromium",
      "Run real-site E2E",
    ]) {
      const step = source.split(`- name: ${name}`)[1]?.split("- name:")[0]
      expect(step).toContain("if: steps.environment.outputs.runnable == 'true'")
      expect(source.indexOf(`- name: ${name}`)).toBeGreaterThan(check)
    }
    expect(source).not.toContain("continue-on-error:")
  })
})

describe("browser compatibility matrix selection", () => {
  it("keeps all versions and shards when scheduled or explicitly requested", () => {
    for (const inputs of [[], ["all", "all"]]) {
      const result = compatibilityMatrix(...inputs)
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(result.stdout)).toEqual({
        chrome_version: [
          "114",
          "116",
          "120",
          "122",
          "144",
          "147",
          "148",
          "stable",
        ],
        shard: [1, 2],
      })
    }
  })

  it.each([
    ["114, stable", "2", ["114", "stable"], [2]],
    [
      "all",
      "1, 2",
      ["114", "116", "120", "122", "144", "147", "148", "stable"],
      [1, 2],
    ],
    ["stable,114,114", "all", ["114", "stable"], [1, 2]],
  ])(
    "selects Chrome %s and shards %s",
    (versions, shards, chrome_version, shard) => {
      const result = compatibilityMatrix(versions, shards)
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(result.stdout)).toEqual({ chrome_version, shard })
    },
  )

  it.each([
    ["114,invalid", "2", "Chrome versions"],
    ["stable", "2,4", "shards"],
    ["stable", "3", "shards"],
    ["stable", "all,2", "shards"],
    ["114,", "2", "Chrome versions"],
  ])(
    "rejects Chrome %s and shards %s when invalid",
    (versions, shards, label) => {
      const result = compatibilityMatrix(versions, shards)
      expect(result.status).toBe(1)
      expect(result.stderr).toContain(`Invalid ${label}`)
      expect(result.stdout).toBe("")
    },
  )

  it.each([
    ["crossover-1", "ubuntu-24.04", "ubuntu-26.04"],
    ["crossover-2", "ubuntu-26.04", "ubuntu-24.04"],
  ])(
    "assigns each version's two shards to both Ubuntu images in %s",
    (plan, firstImage, secondImage) => {
      const matrix = crossoverCells(plan)
      const other = crossoverCells(
        plan === "crossover-1" ? "crossover-2" : "crossover-1",
      )
      expect(matrix).toHaveLength(16)
      assertPairedCrossoverCells(matrix, other)
      expect(
        matrix.filter((cell) => cell.runner_image === firstImage),
      ).toHaveLength(8)
      expect(
        matrix.filter((cell) => cell.runner_image === secondImage),
      ).toHaveLength(8)
    },
  )

  it("rejects an unknown runner plan", () => {
    const result = compatibilityMatrix("all", "all", "ubuntu-latest")
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Invalid runner plan")
    expect(result.stdout).toBe("")
  })

  it("keeps crossover-both planner output on the baseline matrix", () => {
    const baseline = compatibilityMatrix("all", "all")
    const crossover = compatibilityMatrix("all", "all", "crossover-both")
    expect(crossover.status, crossover.stderr).toBe(0)
    expect(JSON.parse(crossover.stdout)).toEqual(JSON.parse(baseline.stdout))
  })

  it("keeps manual crossover filtering aligned across both rounds", () => {
    const first = crossoverCells("crossover-1", "114", "2")
    const second = crossoverCells("crossover-2", "114", "2")
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ chrome_version: "114", shard: 2 })
    expect(second).toHaveLength(1)
    expect(second[0]).toMatchObject({ chrome_version: "114", shard: 2 })
    assertPairedCrossoverCells(first, second)
  })

  it("fails when crossover guard or paired matrix assertions are mutated", () => {
    const source = workflow("e2e-browser-compat")
    const roundOne = job(source, "crossover-round-1")
    const roundTwo = job(source, "crossover-round-2")

    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundOne,
          roundOne.replace(
            "needs.e2e-build.result == 'success'",
            "needs.e2e-build.result != 'failure'",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundTwo,
          roundTwo.replace(
            "needs.e2e-build.result == 'success'",
            "needs.e2e-build.result != 'failure'",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundTwo,
          roundTwo.replace(
            "!cancelled() && inputs.runner_plan == 'crossover-both'",
            "inputs.runner_plan == 'crossover-both'",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundOne,
          roundOne.replace(
            "chrome_versions: ${{ inputs.chrome_versions || 'all' }}",
            "chrome_versions: all",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundOne,
          roundOne.replace(
            "shards: ${{ inputs.shards || 'all' }}",
            "shards: all",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundTwo,
          roundTwo.replace(
            "chrome_versions: ${{ inputs.chrome_versions || 'all' }}",
            "chrome_versions: all",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundTwo,
          roundTwo.replace(
            "shards: ${{ inputs.shards || 'all' }}",
            "shards: all",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundTwo,
          roundTwo.replace(
            "needs.crossover-round-1.result == 'success' || needs.crossover-round-1.result == 'failure'",
            "needs.crossover-round-1.result != 'cancelled'",
          ),
        ),
      ),
    ).toThrow()
    expect(() =>
      assertCrossoverWorkflowGuards(
        source.replace(
          roundOne,
          roundOne.replace(
            "!cancelled() && inputs.runner_plan == 'crossover-both'",
            "inputs.runner_plan == 'crossover-both'",
          ),
        ),
      ),
    ).toThrow()

    const first = crossoverCells("crossover-1", "114,stable", "1,2")
    const second = crossoverCells("crossover-2", "114,stable", "1,2")
    const sameImage = second.map((cell, index) =>
      index === 0 ? { ...cell, runner_image: first[0]!.runner_image } : cell,
    )
    expect(() => assertPairedCrossoverCells(first, sameImage)).toThrow()
    const missingCell = second.slice(1)
    expect(() => assertPairedCrossoverCells(first, missingCell)).toThrow()
  })
})

describe("daily E2E scheduling", () => {
  it.each([
    ["e2e-real-site", "08:07"],
    ["e2e-browser-compat", "08:53"],
  ])(
    "schedules %s once a day at %s Singapore time (UTC+8)",
    (name, localTime) => {
      const [hour, minute] = localTime.split(":")
      const expectedCron = `${Number(minute)} ${Number(hour) - 8} * * *`
      const crons = workflow(name).matchAll(/^ +- cron: ["']?([^"'\r\n]+)/gm)
      expect(Array.from(crons, (match) => match[1])).toEqual([expectedCron])
    },
  )
})

describe("compiled unit test modules", () => {
  const source = job(workflow("test"), "unit-tests")
  function moduleStep(action: "Restore" | "Save") {
    const step = source
      .split(`- name: ${action} compiled test modules`)[1]
      ?.split("- name:")[0]
    if (!step) throw new Error(`Missing module cache step: ${action}`)
    return step
  }

  it("rotates the runner output at three-hour UTC boundaries", () => {
    const directory = mkdtempSync(join(tmpdir(), "module-cache-"))
    const output = join(directory, "output").replaceAll("\\", "/")
    try {
      const command = workflowCommand("test.yml", "Record runner capacity")
      const script = `
        date() { [[ "$*" == "-u +%s" ]] && echo "$epoch"; }
        for epoch in 0 10799 10800; do
          ${command}
        done
      `
      const result = spawnSync(
        bashPath(),
        ["--noprofile", "--norc", "-ec", script],
        {
          encoding: "utf8",
          env: { ...process.env, GITHUB_OUTPUT: output },
        },
      )
      expect(result.status, result.stderr).toBe(0)
      expect(
        readFileSync(output, "utf8").match(/^module_bucket=.+$/gm),
      ).toEqual([
        "module_bucket=utc3h-0",
        "module_bucket=utc3h-0",
        "module_bucket=utc3h-1",
      ])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it("shares a module snapshot within a UTC bucket only on the default branch", () => {
    const restore = moduleStep("Restore")
    const key = restore.match(/^ +key: (.+)$/m)![1]!
    const prefix = restore.match(/^ +restore-keys: \|\r?\n +(.+)$/m)![1]!
    function render(
      ref: string,
      module_bucket: string,
      sourceHash: string,
      template = key,
    ) {
      const context = {
        github: { ref, event: { repository: { default_branch: "trunk" } } },
        runner: { os: "Linux", arch: "X64" },
        matrix: { shard: 2 },
        steps: { runtime: { outputs: { node: "v24", module_bucket } } },
        format: (pattern: string, name: string) => pattern.replace("{0}", name),
        hashFiles: (first: string) =>
          first === "src/**" ? sourceHash : "config",
      }
      return template.replace(/\$\{\{(.*?)\}\}/g, (_, expr) =>
        runInNewContext(expr, context),
      )
    }
    const main = "refs/heads/trunk"
    const first = render(main, "utc3h-1", "old")
    expect(first).toBe("unit-test-modules-Linux-X64-v24-config-2-utc3h-1")
    expect(first).toBe(render(main, "utc3h-1", "new"))
    expect(first).not.toBe(render(main, "utc3h-2", "old"))
    expect(render(main, "utc3h-1", "old", prefix)).toBe(
      "unit-test-modules-Linux-X64-v24-config-2-",
    )
    for (const ref of ["refs/pull/42/merge", "refs/heads/develop"]) {
      expect(render(ref, "utc3h-1", "new")).toBe(
        "unit-test-modules-Linux-X64-v24-config-2-new",
      )
    }
  })

  it("keeps PR module-cache reads and only saves shared updates or a cold prefix", () => {
    const restore = moduleStep("Restore")
    const save = moduleStep("Save")
    expect(restore).toContain("uses: actions/cache/restore@v5")
    expect(restore).toContain("restore-keys:")
    expect(restore).not.toContain("if:")
    expect(save).toContain(
      "(github.ref == format('refs/heads/{0}', github.event.repository.default_branch) || steps.modules.outputs.cache-matched-key == '')",
    )
    expect(save).toContain("!cancelled()")
    expect(save).toContain("steps.modules.outputs.cache-hit != 'true'")
    expect(save).toContain(
      "key: ${{ steps.modules.outputs.cache-primary-key }}",
    )
    expect(source).toContain('VITEST_FS_MODULE_CACHE: "1"')
  })
})

describe("scheduled E2E build reuse", () => {
  it("caches only the recorder and installs it before compatibility tests use ordinary page fixtures", () => {
    const source = job(workflow("e2e-browser-compat"), "chrome-compat")
    const cache = source
      .split("- name: Cache Playwright video recorder")[1]
      ?.split("- name:")[0]
    expect(cache).toBeDefined()
    expect(cache).toContain("path: ~/.cache/ms-playwright/ffmpeg-*")
    expect(cache).toContain("-playwright-ffmpeg-")
    expect(cache).not.toContain("restore-keys:")
    expect(source).not.toMatch(/path: ~\/\.cache\/ms-playwright\s*$/m)
    const install = source.indexOf("run: pnpm exec playwright install ffmpeg")
    expect(install).toBeGreaterThan(source.indexOf("run: pnpm install"))
    expect(install).toBeLessThan(
      source.indexOf("- name: Run browser compatibility E2E"),
    )
  })
  it("ships the resolved Node version on both fresh builds and cache hits", () => {
    const build = job(workflow("e2e-build"), "build")
    const record = build
      .split("      - name: Record artifact Node version")[1]
      ?.split("      - name:")[0]
    expect(record).toBeDefined()
    expect(record).not.toContain("if:")
    expect(record).toContain('node -p "process.versions.node"')
    expect(record).toContain('> "$E2E_EXTENSION_DIR/.node-version"')
    expect(record).toContain(
      "E2E_EXTENSION_DIR: .output/${{ steps.variant.outputs.extension_dir }}",
    )
    const recordIndex = build.indexOf("- name: Record artifact Node version")
    expect(recordIndex).toBeGreaterThan(
      build.indexOf("- name: Validate cached E2E build"),
    )
    expect(recordIndex).toBeGreaterThan(
      build.indexOf("- name: Build E2E extension"),
    )
    expect(recordIndex).toBeLessThan(
      build.indexOf("- name: Upload E2E extension"),
    )
  })

  it.each([
    ["e2e-browser-compat", "chrome-compat", "chrome-mv3-test"],
    ["e2e-real-site", "real-site-e2e", "chrome-mv3-test"],
    ["e2e-smoke", "e2e-smoke", "${{ matrix.extension_dir }}"],
    ["permission-warnings", "warnings", "chrome-mv3-test"],
  ])(
    "%s installs the Node version from its own artifact before dependencies",
    (name, jobName, directory) => {
      const tests = job(workflow(name), jobName)
      const setup = tests
        .split(/uses: actions\/setup-node@[^\r\n]+/)[1]
        ?.split(/\r?\n {6}- /)[0]
      expect(setup).toContain(
        `node-version-file: .output/${directory}/.node-version`,
      )
      expect(setup).not.toMatch(/\bnode-version:/)
      const downloadIndex = tests.indexOf("uses: actions/download-artifact@")
      const setupIndex = tests.indexOf("uses: actions/setup-node@")
      expect(downloadIndex).toBeGreaterThan(-1)
      expect(downloadIndex).toBeLessThan(setupIndex)
      expect(setupIndex).toBeLessThan(tests.indexOf("run: pnpm install"))
    },
  )

  it("uses the hosted Chrome libraries and leaves time for performance and artifacts", () => {
    const { header, setup, suite, performance } = compatibilitySteps()
    expect(setup).toContain("id: setup_chrome")
    expect(setup).toContain("uses: browser-actions/setup-chrome@")
    expect(setup).toContain("install-dependencies: false")
    const minutes = (text: string) =>
      Number(text.match(/timeout-minutes: (\d+)/)?.[1])
    const budget = Number(suite.match(/--global-timeout=(\d+)/)?.[1]) / 60_000
    // Slow two-worker shards have still been running tests at 60 minutes.
    expect(budget).toBeGreaterThanOrEqual(70)
    expect(minutes(suite)).toBeGreaterThan(budget)
    expect(minutes(header)).toBeGreaterThan(
      minutes(suite) + minutes(performance),
    )
    expect(suite).toContain("--fail-on-flaky-tests")
  })

  it("isolates performance measurements from concurrent browser contexts", () => {
    const { suite, performance, upload } = compatibilitySteps()
    expect(suite).toContain('--grep-invert="major pages with"')
    for (const step of [performance, upload]) {
      expect(step).toContain(
        "if: ${{ !cancelled() && matrix.shard == 2 && steps.setup_chrome.outcome == 'success' }}",
      )
    }
    expect(performance).toContain('AAH_E2E_WORKERS: "1"')
    expect(performance).toContain("e2e/multiAccountPerformance.spec.ts")
    expect(performance).not.toContain("--shard=")
    expect(performance).toContain(
      "PLAYWRIGHT_HTML_OUTPUT_DIR: playwright-report/performance",
    )
    expect(suite).toContain(
      "PLAYWRIGHT_HTML_OUTPUT_DIR: playwright-report/compatibility",
    )
  })
  it("bounds compatibility file concurrency while retaining every version and shard", () => {
    const source = workflow("e2e-browser-compat")
    const tests = job(source, "chrome-compat")
    expect(tests).toContain("AAH_E2E_WORKERS: ${{ inputs.workers || '2' }}")
    expect(source).toContain('default: "2"')
    expect(source).toContain("type: choice")
    expect(source).toMatch(/options:\s*\n\s*- "2"\s*\n\s*- "4"/)
    const planner = job(source, "browser-compat-matrix")
    expect(planner).toContain("inputs.chrome_versions || 'all'")
    expect(planner).toContain("inputs.shards || 'all'")
    expect(planner).toContain("scripts/github-browser-compat-matrix.mjs")
    expect(job(source, "e2e-build")).toContain("needs: browser-compat-matrix")
    expect(tests).toContain("needs: [browser-compat-matrix, e2e-build]")
    expect(tests).toContain(
      "matrix: ${{ fromJSON(needs.browser-compat-matrix.outputs.matrix) }}",
    )
    expect(tests).toContain("AAH_E2E_SHARD_INDEX: ${{ matrix.shard }}")
    expect(tests).toContain('AAH_E2E_SHARD_TOTAL: "2"')
    expect(source).toContain("runner_plan:")
    expect(source).toContain('- "crossover-both"')
    expect(source).toContain("Optional Ubuntu crossover assignment")
    expect(tests).toContain("matrix.runner_image ||")
    expect(tests).toContain(
      "runs-on: ${{ matrix.runner_image || 'ubuntu-latest' }}",
    )
    expect(tests).toContain(
      "--shard=${AAH_E2E_SHARD_INDEX}/${AAH_E2E_SHARD_TOTAL}",
    )
    expect(readFileSync("playwright.config.ts", "utf8")).not.toMatch(
      /fullyParallel:\s*true/,
    )
  })

  it("balances compatibility shards using one frozen duration profile", () => {
    const source = workflow("e2e-browser-compat")
    const build = job(source, "e2e-build")
    expect(build).toContain("include_duration_profile: true")
    const tests = job(source, "chrome-compat")
    const restore = tests.indexOf("name: e2e-shard-duration-profile")
    const run = tests.indexOf("- name: Run browser compatibility E2E")
    expect(restore).toBeGreaterThan(-1)
    expect(restore).toBeLessThan(run)
    expect(tests).toContain("node scripts/e2e-shard-plan.mjs")
    expect(tests).not.toContain("actions/cache/restore@")
    const producer = workflow("e2e-build")
    for (const name of [
      "Restore E2E shard duration profile",
      "Preserve an empty profile on a cache miss",
      "Upload E2E shard duration profile",
    ]) {
      const step = producer.split(`- name: ${name}`)[1]?.split("- name:")[0]
      expect(step).toContain(
        "if: inputs.derive_variants || inputs.include_duration_profile",
      )
    }
  })

  it.each([
    ["e2e-browser-compat", "e2e-build", "chrome-compat"],
    ["e2e-real-site", "e2e-build", "real-site-e2e"],
  ])(
    "%s builds once and transfers the complete extension",
    (name, producer, consumer) => {
      const source = workflow(name)
      const build = job(source, producer)
      const tests = job(source, consumer)
      expect(build).toContain("uses: ./.github/workflows/e2e-build.yml")
      expect(source).not.toContain("run: pnpm build:e2e")
      expect(tests.match(/^ {4}needs: (.+)$/m)?.[1]).toContain(producer)
      expect(tests).toContain("uses: actions/download-artifact@v7")
      expect(tests).toContain("name: e2e-extension-default")
      expect(tests).toContain("path: .output/chrome-mv3-test")
      expect(tests).toContain('AAH_SKIP_E2E_BUILD: "1"')
      expect(tests).not.toContain("run: pnpm build:e2e")
    },
  )

  it("provides independent inference credentials to the shared real-site matrix", () => {
    const source = workflow("e2e-real-site")
    const tests = job(source, "real-site-e2e")
    expect(tests).toContain("needs: [real-site-matrix, e2e-build]")
    for (const name of [
      "AAH_E2E_UPSTREAM_BASE_URL",
      "AAH_E2E_UPSTREAM_API_KEY",
    ]) {
      expect(tests).toContain(name + ": ${{ secrets." + name + " }}")
    }
    expect(source).not.toContain("AAH_E2E_WORKERS")
  })

  it("shares a variant-specific, content-addressed cache across workflows and queues producers", () => {
    const source = workflow("e2e-build")
    const build = job(source, "build")
    expect(build).toContain("queue: max")
    expect(build).toContain("cancel-in-progress: false")
    expect(build).toContain("${{ github.ref }}-${{ inputs.build_variant }}")
    expect(build).toContain("uses: actions/cache/restore@v5")
    expect(build).toContain("uses: actions/cache/save@v5")
    expect(build).toContain(
      "${{ runner.os }}-${{ runner.arch }}-${{ steps.variant.outputs.input_hash }}-${{ inputs.build_variant }}",
    )
    expect(build).not.toContain("github.sha")
    expect(build.indexOf("- name: Setup Node.js")).toBeLessThan(
      build.indexOf("- name: Resolve extension directory"),
    )
    const restoreBuild = build
      .split("      - name: Restore E2E build")[1]
      ?.split("      - name:")[0]
    expect(restoreBuild).toBeDefined()
    // Build fingerprints must stay exact; the separate timing profile may be older.
    expect(restoreBuild).not.toContain("restore-keys:")
    expect(build).toContain("node scripts/e2e-ci-build-cache.mjs")
    for (const name of [
      "Setup pnpm",
      "Install dependencies",
      "Build E2E extension",
      "Save E2E build",
    ]) {
      const step = build
        .split(`      - name: ${name}`)[1]
        ?.split("      - name:")[0]
      expect(step).toContain("if: steps.cached_build.outputs.usable != 'true'")
    }
    expect(build).toContain("include-hidden-files: true")
    expect(build).toContain("if-no-files-found: error")
    const smoke = workflow("e2e-smoke")
    const smokeBuild = job(smoke, "e2e-build")
    expect(smoke.match(/- "\.nvmrc"/g)).toHaveLength(2)
    expect(smoke.match(/- "\.env\*"/g)).toHaveLength(2)
    expect(smokeBuild).toContain("uses: ./.github/workflows/e2e-build.yml")
    expect(smokeBuild).toContain("build_variant: default")
    expect(smokeBuild).toContain("derive_variants: true")
    expect(smokeBuild).toContain("optional:")
    expect(build).toContain("continue-on-error: ${{ inputs.optional }}")
  })

  it("derives every variant from one build instead of building each", () => {
    const build = job(workflow("e2e-build"), "build")
    const derive = build
      .split("      - name: Derive manifest variants")[1]
      ?.split("      - name:")[0]
    expect(derive).toBeDefined()
    expect(derive).toContain("if: inputs.derive_variants")
    expect(derive).toContain("node scripts/e2e-build-variants.mjs")
    // Deriving needs the source manifest and the recorded Node version.
    expect(build.indexOf("- name: Derive manifest variants")).toBeGreaterThan(
      build.indexOf("- name: Record artifact Node version"),
    )

    const variants = JSON.parse(
      readFileSync("e2e/e2e-build-variants.json", "utf8"),
    ).variants
    for (const name of ["dnr-required", "bookmarks-required"]) {
      const upload = build
        .split(`      - name: Upload derived E2E extension (${name})`)[1]
        ?.split("      - name:")[0]
      expect(upload).toBeDefined()
      expect(upload).toContain("if: inputs.derive_variants")
      expect(upload).toContain(`name: e2e-extension-${name}`)
      // Downstream jobs download by variant name, so the path must match its config.
      expect(upload).toContain(
        `path: .output/${variants[name].extensionDirName}`,
      )
    }
  })

  it("runs crossover rounds serially from one build and preserves failure evidence", () => {
    const source = workflow("e2e-browser-compat")
    assertCrossoverWorkflowGuards(source)
    expect(source).toContain("runner_plan:")
    expect(source).toContain('- "crossover-both"')
    expect(source).toContain(
      "uses: ./.github/workflows/e2e-browser-compat-round.yml",
    )
    expect(source).toContain("needs: [e2e-build, crossover-round-1]")
    expect(source).toContain(
      "!cancelled() && inputs.runner_plan == 'crossover-both'",
    )
    expect(source).toContain("needs.e2e-build.result == 'success'")
    expect(source).toContain(
      "chrome_versions: ${{ inputs.chrome_versions || 'all' }}",
    )
    expect(source).toContain("shards: ${{ inputs.shards || 'all' }}")
    expect(source).toContain(
      "cancel-in-progress: ${{ inputs.runner_plan != 'crossover-both' }}",
    )
    expect(source).toContain(
      "group: ${{ github.workflow }}-${{ github.ref }}-${{ inputs.runner_plan || 'baseline' }}",
    )
    expect(source).toContain(
      "!cancelled() && inputs.runner_plan == 'crossover-both'",
    )
    expect(source).toContain(
      "needs.crossover-round-1.result == 'success' || needs.crossover-round-1.result == 'failure'",
    )
    const round = workflow("e2e-browser-compat-round")
    expect(round).toContain("workflow_call:")
    expect(round).toContain("name: e2e-shard-duration-profile")
    expect(round).toContain("name: e2e-extension-default")
    expect(round).toContain("Record runner identity")
    expect(round).toContain("steps.setup_chrome.outputs.chrome-version")
    expect(round).toContain("AAH_E2E_TELEMETRY_CHROME_RESOLVED")
    expect(round).toContain("ImageVersion")
    expect(round).toContain("runner-identity.txt")
    expect(round).toContain("inputs.round_name")
  })
})

describe("duration-balanced smoke shards", () => {
  it("downloads this run's timings before planning and still falls back to --shard", () => {
    const source = workflow("e2e-smoke")
    const tests = job(source, "e2e-smoke")
    const restoreProfile = tests
      .split("      - name: Restore E2E spec durations")[1]
      ?.split("      - name:")[0]
    expect(restoreProfile).toBeDefined()
    expect(restoreProfile).toContain("uses: actions/download-artifact@v7")
    expect(restoreProfile).toContain("name: e2e-shard-duration-profile")
    expect(restoreProfile).toContain("path: .e2e-durations")
    expect(restoreProfile).toContain("if: ${{ matrix.e2e_type == 'default' }}")
    expect(restoreProfile).not.toContain("run-id:")
    // Reruns must not read a newer shared cache and change shard membership.
    expect(tests).not.toContain("uses: actions/cache/restore@v5")
    expect(tests.indexOf("- name: Restore E2E spec durations")).toBeLessThan(
      tests.indexOf("- name: Run E2E smoke"),
    )
    expect(tests).toContain("node scripts/e2e-shard-plan.mjs")
    expect(tests).toContain(
      "--shard=${AAH_E2E_SHARD_INDEX}/${AAH_E2E_SHARD_TOTAL}",
    )
    expect(tests).toContain("AAH_E2E_SHARD_INDEX: ${{ matrix.shard }}")
    expect(tests).toContain("AAH_E2E_JSON_REPORT:")
    // The plan must cover exactly the shards the matrix runs.
    expect(source).toMatch(/AAH_E2E_SHARD_TOTAL: "10"/)
    const runStep = tests
      .split("      - name: Run E2E smoke")[1]
      ?.split("      - name:")[0]
    expect(runStep).toContain("set -euo pipefail")
    expect(runStep).toContain("mapfile -t planned")
    expect(runStep).toContain('spec_args+=(--grep-invert="major pages with")')
  })

  it("publishes timings only from runs that produced reports", () => {
    const source = workflow("e2e-smoke")
    const upload = job(source, "e2e-smoke")
      .split("      - name: Upload E2E spec durations")[1]
      ?.split("      - name:")[0]
    expect(upload).toBeDefined()
    expect(upload).toContain("github.event_name != 'pull_request'")
    expect(upload).toContain("hashFiles('.e2e-durations/reports/*.json')")

    const publish = job(source, "e2e-durations")
    expect(publish).toContain("needs: e2e-smoke")
    expect(publish).toContain("uses: actions/download-artifact@v7")
    expect(publish).toContain("pattern: e2e-spec-durations-*")
    expect(publish).toContain("node scripts/write-e2e-spec-durations.mjs")
    expect(publish).toContain("uses: actions/cache/save@v5")
    expect(source).toContain(
      "key: e2e-spec-durations-${{ github.run_id }}-${{ github.run_attempt }}",
    )
  })
})
