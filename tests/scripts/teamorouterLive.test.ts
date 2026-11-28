import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, expect, it, vi } from "vitest"

import {
  MissingTeamorouterConsoleSession,
  readConsolePayload,
} from "~~/scripts/suites/teamorouter/console.mjs"
import { main, parseArgs } from "~~/scripts/test-teamorouter-e2e-live.mjs"

const suites = vi.hoisted(() => ({
  probe: vi.fn(),
  onboarding: vi.fn(),
  handoff: vi.fn(),
  keys: vi.fn(),
  models: vi.fn(),
  telemetry: vi.fn(),
  cleanup: vi.fn(),
  close: vi.fn(),
}))
vi.mock("node:child_process", () => ({ execFileSync: vi.fn() }))
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  defaultCdpUrl: () => "http://127.0.0.1:9999",
  connectWorktreeExtension: async () => ({
    extensionId: "test-extension",
    close: suites.close,
  }),
}))
vi.mock("~~/scripts/suites/teamorouter/probe.mjs", () => ({
  runTeamorouterProbe: suites.probe,
}))
vi.mock("~~/scripts/suites/teamorouter/onboarding.mjs", () => ({
  runTeamorouterOnboarding: suites.onboarding,
}))
vi.mock("~~/scripts/suites/teamorouter/handoff.mjs", () => ({
  runTeamorouterPopupHandoff: suites.handoff,
}))
vi.mock("~~/scripts/suites/teamorouter/keys.mjs", () => ({
  runTeamorouterKeys: suites.keys,
  cleanupTeamorouterKeys: suites.cleanup,
}))
vi.mock("~~/scripts/suites/teamorouter/models.mjs", () => ({
  runTeamorouterModels: suites.models,
}))

vi.mock("~~/scripts/suites/teamorouter/telemetry.mjs", () => ({
  runTeamorouterTelemetry: suites.telemetry,
}))

let directory: string | undefined
afterEach(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true })
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it("rejects key fault injection when key acceptance is not selected", () => {
  expect(() =>
    parseArgs(["--suite=telemetry", "--simulate-key-readback-failure"]),
  ).toThrow(/requires.*keys/)
})

it("rejects a misspelled suite option before starting live browser work", async () => {
  await expect(main(["--", "--isolate", "--sutie=telemetry"])).rejects.toThrow(
    "Unknown option: --sutie",
  )
  expect(suites.keys).not.toHaveBeenCalled()
  expect(suites.telemetry).not.toHaveBeenCalled()
})

it("runs saved API credential refresh independently of console onboarding", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-telemetry-"))
  suites.telemetry.mockResolvedValue({ ok: true })
  const report = await main([
    "--suite=telemetry",
    `--evidence-dir=${directory}`,
  ])
  expect(report.selected).toEqual(["telemetry"])
  expect(suites.telemetry).toHaveBeenCalledOnce()
  expect(suites.onboarding).not.toHaveBeenCalled()
  expect(suites.cleanup).not.toHaveBeenCalled()
  expect(suites.close).toHaveBeenCalledOnce()
})

it("runs popup credential handoff without creating any site keys", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-handoff-"))
  suites.handoff.mockResolvedValue({ ok: true })
  const report = await main(["--suite=handoff", `--evidence-dir=${directory}`])
  expect(report.selected).toEqual(["handoff"])
  expect(suites.handoff).toHaveBeenCalledOnce()
  expect(suites.keys).not.toHaveBeenCalled()
  expect(suites.cleanup).not.toHaveBeenCalled()
  expect(
    report.scenarios.find((row) => row.id === "handoff")?.covers,
  ).toContain("teamorouter.popup-credential-handoff")
})

it("labels explicit key readback fault injection and keeps run-owned cleanup", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-readback-"))
  suites.keys.mockResolvedValue({ ok: true })
  const report = await main([
    "--suite=keys",
    "--simulate-key-readback-failure",
    `--evidence-dir=${directory}`,
  ])
  expect(suites.keys).toHaveBeenCalledWith(
    expect.objectContaining({
      simulateReadbackFailure: true,
    }),
  )
  expect(report.environment).toMatchObject({ keyReadbackFailureInjected: true })
  expect(report.scenarios.find((row) => row.id === "keys")?.covers).toContain(
    "teamorouter.one-time-secret-after-readback-failure",
  )
  expect(report.scenarios.find((row) => row.id === "keys")?.covers).toContain(
    "teamorouter.unattributed-secret-without-fabricated-link",
  )
  expect(
    report.scenarios.find((row) => row.id === "keys")?.covers,
  ).not.toContain("teamorouter.linked-key-disclosure")
  expect(
    report.scenarios.find((row) => row.id === "keys")?.covers,
  ).not.toContain("teamorouter.manual-api-key-onboarding")
  expect(
    report.scenarios.find((row) => row.id === "keys")?.covers,
  ).not.toContain("teamorouter.dual-credential-preservation")
  expect(
    report.scenarios.find((row) => row.id === "keys")?.covers,
  ).not.toContain("teamorouter.key-identity-candidate")
  expect(suites.cleanup).toHaveBeenCalledWith(
    expect.objectContaining({
      ownedKeyNames: [suites.keys.mock.calls[0]![0].keyName],
    }),
  )
})

it("all dispatches automatic, manual-key, resource and pricing acceptance and scopes cleanup to the created name", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-acceptance-"))
  for (const suite of [
    suites.probe,
    suites.onboarding,
    suites.handoff,
    suites.keys,
    suites.models,
    suites.telemetry,
  ])
    suite.mockResolvedValue({ ok: true })
  const report = await main(["--suite=all", `--evidence-dir=${directory}`])
  expect(report.selected).toEqual([
    "probe",
    "onboarding",
    "handoff",
    "keys",
    "telemetry",
    "models",
  ])
  expect(report.scenarios.every((row) => row.status === "passed")).toBe(true)
  expect(report.scenarios.find((row) => row.id === "keys")?.covers).toContain(
    "teamorouter.manual-api-key-onboarding",
  )
  expect(report.scenarios.find((row) => row.id === "keys")?.covers).toContain(
    "teamorouter.dual-credential-preservation",
  )
  expect(report.scenarios.find((row) => row.id === "keys")?.covers).toEqual(
    expect.arrayContaining([
      "teamorouter.key-identity-candidate",
      "teamorouter.linked-key-disclosure",
      "teamorouter.current-credential-revoke-warning",
      "teamorouter.credential-profile-cleanup",
      "teamorouter.paired-credential-read-fallback",
      "teamorouter.unchanged-credential-note-save",
    ]),
  )
  for (const suite of [
    suites.probe,
    suites.onboarding,
    suites.handoff,
    suites.keys,
    suites.models,
    suites.telemetry,
  ])
    expect(suite).toHaveBeenCalledOnce()
  expect(suites.cleanup).toHaveBeenCalledWith(
    expect.objectContaining({
      ownedKeyNames: [suites.keys.mock.calls[0]![0].keyName],
    }),
  )
  expect(suites.close).toHaveBeenCalledOnce()
})

it("reports missing credentials as incomplete and still attempts independent suites and cleanup", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-blocked-"))
  suites.onboarding.mockResolvedValue({
    skipped: true,
    reason: "No console session",
  })
  suites.keys.mockRejectedValue(new Error("No credential"))
  await expect(
    main(["--suite=all", `--evidence-dir=${directory}`]),
  ).rejects.toThrow(/incomplete/)
  expect(suites.models).toHaveBeenCalledOnce()
  expect(suites.cleanup).toHaveBeenCalledOnce()
  expect(suites.close).toHaveBeenCalledOnce()
})

it("uses one unique ignored directory for suite evidence and its report", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-evidence-"))
  suites.telemetry.mockResolvedValue({ ok: true })
  const args = ["--suite=telemetry", `--evidence-dir=${directory}`]
  const first = await main(args)
  const second = await main(args)
  expect(first.reportFile).not.toBe(second.reportFile)
  expect(
    suites.telemetry.mock.calls.map(([input]) => input.evidenceDir),
  ).toEqual([path.dirname(first.reportFile), path.dirname(second.reportFile)])
})

it("blocks an unignored directory in the worktree before running any suite", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(
    path.join(process.cwd(), ".scratch", "teamo-unignored-"),
  )
  vi.mocked(execFileSync).mockImplementationOnce(() => {
    throw new Error("Directory would be tracked")
  })
  let reportFile: string | undefined
  try {
    await main(["--suite=telemetry", `--evidence-dir=${directory}`]).catch(
      (error: Error) => {
        expect(error.message).toContain(
          "Run evidence directory must be ignored by Git",
        )
        reportFile = error.message.split("; report: ").at(-1)
      },
    )
    expect(suites.telemetry).not.toHaveBeenCalled()
    expect(reportFile).toBeDefined()
    const relative = path.relative(directory, reportFile!)
    expect(
      path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`),
    ).toBe(true)
    const report = JSON.parse(await fs.readFile(reportFile!, "utf8"))
    expect(
      report.scenarios.find(({ id }: { id: string }) => id === "telemetry"),
    ).toMatchObject({ status: "blocked" })
  } finally {
    if (reportFile) {
      await fs.rm(reportFile)
      await fs.rmdir(path.dirname(reportFile))
    }
  }
})

it("reports an absent console session as blocked even when key cleanup also needs login", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "teamo-no-console-"))
  suites.keys.mockRejectedValue(new MissingTeamorouterConsoleSession())
  suites.cleanup.mockRejectedValue(new MissingTeamorouterConsoleSession())
  await expect(
    main(["--suite=keys", `--evidence-dir=${directory}`]),
  ).rejects.toThrow(/keys \(blocked\): TeamoRouter console session/)
})

it("accepts raw and wrapped identity responses but rejects unsuccessful envelopes", () => {
  const endpoint = "/api/user/me"
  const identity = { user_id: "u-example" }
  expect(readConsolePayload(identity, endpoint)).toEqual(identity)
  expect(readConsolePayload({ code: "ok", data: identity }, endpoint)).toEqual(
    identity,
  )
  expect(readConsolePayload({ code: 0, data: identity }, endpoint)).toEqual(
    identity,
  )
  expect(() =>
    readConsolePayload({ code: "error", data: identity }, endpoint),
  ).toThrow(endpoint)
  expect(() => readConsolePayload({ code: "ok" }, endpoint)).toThrow(endpoint)
})
