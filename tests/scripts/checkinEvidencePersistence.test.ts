import { EventEmitter } from "node:events"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

const fixture = vi.hoisted(() => ({ parent: "", connect: vi.fn() }))
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectWorktreeExtension: fixture.connect,
}))
vi.mock("~~/scripts/utils/local-env.mjs", () => ({ loadLocalEnv: vi.fn() }))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({ createUiCapture: vi.fn() }))
vi.mock("~~/scripts/cdp/live-suites.mjs", async (original) => {
  const suites =
    await original<typeof import("~~/scripts/cdp/live-suites.mjs")>()
  return {
    ...suites,
    runLiveSuites: (options: Parameters<typeof suites.runLiveSuites>[0]) =>
      suites.runLiveSuites({ ...options, evidenceDir: fixture.parent }),
  }
})

const tokenFuture = () =>
  // @ts-expect-error The CLI module executes at import time and has no typed exports.
  import("~~/scripts/test-tokenfuture-checkin-e2e-live.mjs")
const xingchi = () =>
  // @ts-expect-error The CLI module executes at import time and has no typed exports.
  import("~~/scripts/test-xingchi-checkin-e2e-live.mjs")

it.each([
  ["TokenFuture", tokenFuture],
  ["Xingchi", xingchi],
] as const)(
  "preserves both %s reports after a failed check",
  async (_name, run) => {
    fixture.parent = await fs.mkdtemp(
      path.join(os.tmpdir(), "aah-checkin-reports-"),
    )
    const previousArgv = process.argv
    process.argv = previousArgv.slice(0, 2)
    vi.stubEnv("TOKENFUTURE_EXPECTED_USER_ID", "fixture")
    vi.stubEnv("XINGCHI_EXPECTED_USER_ID", "fixture")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", fixture.parent)
    vi.spyOn(console, "log").mockImplementation(() => {})
    const context = Object.assign(new EventEmitter(), {
      pages: () => [],
      newPage: async () => ({ close: async () => {} }),
      route: async () => {
        throw new Error("Fixture has no site session")
      },
    })
    fixture.connect.mockResolvedValue({
      context,
      extensionId: "synthetic-fixture",
      browser: { version: () => "fixture" },
      close: async () => {},
    })
    try {
      await expect(run()).rejects.toThrow(/onboarding-checkin \(failed\)/)
      const [name] = await fs.readdir(fixture.parent)
      const directory = path.join(fixture.parent, name!)
      const read = async (file: string) =>
        JSON.parse(await fs.readFile(path.join(directory, file), "utf8"))
      expect(await read("report.json")).toMatchObject({
        scenarios: [{ id: "onboarding-checkin", status: "failed" }],
      })
      expect(await read("onboarding-checkin/report.json")).toMatchObject({
        extensionId: "synthetic-fixture",
        coverage: { onboarding: "pending" },
      })
    } finally {
      process.argv = previousArgv
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
      await fs.rm(fixture.parent, { recursive: true, force: true })
    }
  },
)
