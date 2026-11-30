import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, expect, it, vi } from "vitest"

import {
  finalizeLiveSuiteReport,
  runLiveSuites,
} from "~~/scripts/cdp/live-suites.mjs"
import { UI_SCENARIO_STATUSES } from "~~/scripts/cdp/ui-scenarios.mjs"

const dirs: string[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await Promise.all(
    dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  )
})

it("names concurrent runs by UTC start time and selected suite under the supplied parent", async () => {
  const evidenceDir = path.join(await directory(), "evidence")
  const mkdir = vi.spyOn(fs, "mkdir")
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-11-30T03:54:32.000Z"))
  const options = {
    suite: "probe",
    suites: [{ id: "probe", covers: [], run: async () => {} }],
    evidenceDir,
  }
  const reports = await Promise.all([
    runLiveSuites(options),
    runLiveSuites(options),
  ])
  expect(mkdir).toHaveBeenCalledWith(evidenceDir, {
    recursive: true,
    mode: 0o700,
  })
  const runDirectories = reports.map(({ reportFile }) =>
    path.dirname(reportFile),
  )
  expect(new Set(runDirectories).size).toBe(2)
  for (const run of runDirectories) {
    expect(path.dirname(run)).toBe(evidenceDir)
    expect(path.basename(run)).toMatch(
      /^20261130T035432Z-cdp-probe(?:-[\w]+)?$/,
    )
    if (path.basename(run) === "20261130T035432Z-cdp-probe")
      expect(mkdir).toHaveBeenCalledWith(run, { mode: 0o700 })
    if (process.platform !== "win32")
      expect((await fs.stat(run)).mode & 0o777).toBe(0o700)
  }
})

it("writes the report beside captures when the caller supplies a run directory", async () => {
  const parent = await directory()
  const outputDirectory = path.join(parent, "requested-run")
  const report = await runLiveSuites({
    suite: "ui",
    outputDirectory,
    suites: [
      {
        id: "ui",
        covers: [],
        async run({ evidenceDir }) {
          await fs.writeFile(path.join(evidenceDir, "capture.txt"), "fixture")
        },
      },
    ],
  })
  expect(report.reportFile).toBe(path.join(outputDirectory, "report.json"))
  expect((await fs.readdir(outputDirectory)).sort()).toEqual([
    "capture.txt",
    "report.json",
  ])
})

it("refuses to replace another report inside the run directory", async () => {
  const evidenceDir = await directory()
  let existingReport: string | undefined
  await expect(
    runLiveSuites({
      suite: "ui",
      evidenceDir,
      suites: [
        {
          id: "ui",
          covers: [],
          async run({ evidenceDir: runDirectory }) {
            existingReport = path.join(runDirectory, "report.json")
            await fs.writeFile(existingReport, "original detailed report")
          },
        },
      ],
    }),
  ).rejects.toMatchObject({ code: "EEXIST" })
  await expect(fs.readFile(existingReport!, "utf8")).resolves.toBe(
    "original detailed report",
  )
})
async function directory() {
  vi.spyOn(console, "log").mockImplementation(() => {})
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "aah-live-test-"))
  dirs.push(dir)
  return dir
}

it("all includes every registered suite and persists omitted coverage for a partial run", async () => {
  const evidenceDir = await directory()
  const probe = vi.fn(async () => ({ ok: true }))
  const ui = vi.fn(async () => {})
  const suites = [
    { id: "probe", covers: ["probe"], run: probe },
    { id: "ui", covers: ["ui"], run: ui },
  ]
  const environment = {
    extensionId: "worktree-extension",
    targetUrl: "https://test.invalid",
  }
  const first = await runLiveSuites({
    suite: "all",
    suites,
    evidenceDir,
    environment,
  })
  expect(probe).toHaveBeenCalledOnce()
  expect(ui).toHaveBeenCalledOnce()
  const report = await runLiveSuites({ suite: "probe", suites, evidenceDir })
  expect(report).toMatchObject({
    ok: true,
    allSelected: false,
    scenarios: [{ status: "passed" }, { status: "not_selected" }],
  })
  expect(
    JSON.parse(await fs.readFile(report.reportFile, "utf8")),
  ).toMatchObject({ allSelected: false })
  expect(JSON.parse(await fs.readFile(first.reportFile, "utf8"))).toMatchObject(
    { allSelected: true, environment },
  )
})

it("retains a skip and failure, continues independent suites, then rejects incomplete acceptance", async () => {
  const evidenceDir = await directory()
  const later = vi.fn(async () => {})
  await expect(
    runLiveSuites({
      suite: "all",
      evidenceDir,
      suites: [
        {
          id: "probe",
          covers: ["probe"],
          run: async () => ({ ok: true, skipped: true, reason: "No session" }),
        },
        {
          id: "ui",
          covers: ["ui"],
          run: async () => {
            throw new Error("Wrong identity")
          },
        },
        { id: "models", covers: ["models"], run: later },
      ],
    }),
  ).rejects.toThrow(/probe \(blocked\).*ui \(failed\)/)
  expect(later).toHaveBeenCalledOnce()
  const [run] = await fs.readdir(evidenceDir)
  const report = JSON.parse(
    await fs.readFile(path.join(evidenceDir, run!, "report.json"), "utf8"),
  )
  expect(report.scenarios).toMatchObject([
    { status: "blocked", reason: "No session" },
    { status: "failed", reason: "Wrong identity" },
    { status: "passed" },
  ])
})

it("rejects invalid selection before running any suite", async () => {
  const evidenceDir = await directory()
  const run = vi.fn()
  await expect(
    runLiveSuites({
      suite: "typo",
      suites: [{ id: "probe", covers: ["probe"], run }],
      evidenceDir,
    }),
  ).rejects.toThrow("Unknown UI scenario")
  expect(run).not.toHaveBeenCalled()
})

it("blocks a suite when run-directory setup fails with an empty error", async () => {
  const evidenceDir = await directory()
  const run = vi.fn()
  let reportFile: string | undefined
  try {
    await runLiveSuites({
      suite: "probe",
      suites: [{ id: "probe", covers: ["probe"], run }],
      evidenceDir,
      prepareRunDirectory: () => {
        throw new Error("")
      },
    }).catch((error: Error) => {
      expect(error.message).toContain(
        "probe (blocked): Run evidence setup failed",
      )
      reportFile = error.message.split("; report: ").at(-1)
    })
    expect(run).not.toHaveBeenCalled()
    expect(reportFile).toBeDefined()
    expect(path.dirname(path.dirname(reportFile!))).toBe(evidenceDir)
  } finally {
    const file =
      reportFile ??
      vi
        .mocked(console.log)
        .mock.calls.map(([value]) =>
          typeof value === "string" ? JSON.parse(value).reportFile : undefined,
        )
        .find(Boolean)
    if (file) {
      await fs.rm(file)
      await fs.rmdir(path.dirname(file))
    }
  }
})

it("distinguishes blocked coverage from an executed failure for exit codes", async () => {
  const evidenceDir = await directory()
  const blocked = await runLiveSuites({
    suite: "all",
    evidenceDir,
    suites: [
      {
        id: "keys",
        covers: ["keys"],
        run: async () => ({ skipped: true, reason: "Credential expired" }),
      },
    ],
  }).catch((error: any) => error)
  expect(blocked.incompleteOnly).toBe(true)
  expect(blocked.report.scenarios).toMatchObject([{ status: "blocked" }])

  const failed = await runLiveSuites({
    suite: "all",
    evidenceDir,
    suites: [
      {
        id: "keys",
        covers: ["keys"],
        run: async () => {
          throw new Error("Wrong identity")
        },
      },
    ],
  }).catch((error: any) => error)
  expect(failed.incompleteOnly).toBe(false)
})

it("retains passed cases when a suite can only exercise part of its coverage", async () => {
  const evidenceDir = await directory()
  const result = await runLiveSuites({
    suite: "all",
    evidenceDir,
    suites: [
      {
        id: "keys",
        covers: ["create", "edit"],
        run: async () => ({
          coverage: [
            { id: "create", status: UI_SCENARIO_STATUSES.Passed },
            {
              id: "edit",
              status: UI_SCENARIO_STATUSES.Blocked,
              reason: "Only one group",
            },
          ],
        }),
      },
    ],
  }).catch((error: any) => error)
  expect(result.incompleteOnly).toBe(true)
  expect(result.report.scenarios[0]).toMatchObject({
    status: "blocked",
    coverage: [
      { id: "create", status: "passed" },
      { id: "edit", status: "blocked", reason: "Only one group" },
    ],
  })
})

it("does not count undeclared or missing case results as completed coverage", async () => {
  const evidenceDir = await directory()
  const result = await runLiveSuites({
    suite: "all",
    evidenceDir,
    suites: [
      {
        id: "models",
        covers: ["catalog", "search"],
        run: async () => ({
          coverage: [{ id: "catalog", status: UI_SCENARIO_STATUSES.Passed }],
        }),
      },
    ],
  }).catch((error: any) => error)
  expect(result.incompleteOnly).toBe(true)
  expect(result.report.scenarios[0].coverage).toEqual([
    { id: "catalog", status: "passed" },
    { id: "search", status: "not_run", reason: "No case result reported" },
  ])
})

it("does not publish success while the caller still owns lifecycle cleanup", async () => {
  const evidenceDir = await directory()
  const report = await runLiveSuites({
    suite: "all",
    evidenceDir,
    deferCompletion: true,
    suites: [
      { id: "probe", covers: ["probe"], run: async () => ({ ok: true }) },
    ],
  })
  expect(
    JSON.parse(await fs.readFile(report.reportFile, "utf8")),
  ).toMatchObject({
    ok: false,
    lifecycle: { status: "pending" },
    scenarios: [{ status: "passed" }],
  })
})

it("persists each nested cleanup failure without serializing error payloads", async () => {
  const evidenceDir = await directory()
  const report = await runLiveSuites({
    suite: "all",
    evidenceDir,
    deferCompletion: true,
    suites: [{ id: "ui", covers: ["ui"], run: async () => ({ ok: true }) }],
  })
  const failure = Object.assign(
    new Error("account cleanup", { cause: new Error("storage locked") }),
    { secret: "do-not-persist" },
  )
  const error = await finalizeLiveSuiteReport(
    report,
    new AggregateError(
      [failure, new Error("page cleanup")],
      "cleanup failures",
    ),
  ).catch((error: any) => error)
  const saved = JSON.parse(await fs.readFile(report.reportFile, "utf8"))
  expect(saved.lifecycle.error).toMatchObject({
    message: "cleanup failures",
    errors: [
      { message: "account cleanup", cause: { message: "storage locked" } },
      { message: "page cleanup" },
    ],
  })
  expect(JSON.stringify(saved)).not.toContain("do-not-persist")
  expect(JSON.stringify(saved)).not.toContain('"stack"')
  expect(error.message).toContain("page cleanup")
})
