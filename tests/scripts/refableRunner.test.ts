import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { REFABLE_SESSION_STATUSES } from "~~/scripts/suites/refable/constants.mjs"
import { main, parseArgs } from "~~/scripts/test-refable-e2e-live.mjs"

const mocks = vi.hoisted(() => ({
  connectExtension: vi.fn(),
  connectBrowser: vi.fn(),
  probe: vi.fn(),
  readOnly: vi.fn(),
  keys: vi.fn(),
  readSession: vi.fn(),
  close: vi.fn(),
}))

vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectWorktreeExtension: mocks.connectExtension,
  connectDevBrowser: mocks.connectBrowser,
  defaultCdpUrl: () => "http://localhost:9337",
}))
vi.mock("~~/scripts/suites/refable/probe.mjs", () => ({
  runRefableProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/refable/session.mjs", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~~/scripts/suites/refable/session.mjs")
    >()
  return {
    ...actual,
    readConsoleSession: mocks.readSession,
    // Keep the real blocker copy so failures name the missing prerequisite.
  }
})
vi.mock("~~/scripts/suites/refable/ui.mjs", () => ({
  runRefableReadOnlyUi: mocks.readOnly,
  runRefableKeyLifecycle: mocks.keys,
}))

const session = {
  status: REFABLE_SESSION_STATUSES.Authenticated,
  identity: "424242",
}
const connection = {
  context: {},
  extensionId: "worktree-extension",
  serviceWorker: {},
  close: mocks.close,
}

let evidenceDir: string
const run = (args: string[]) => main([...args, `--evidence-dir=${evidenceDir}`])

beforeEach(async () => {
  evidenceDir = await fs.mkdtemp(path.join(os.tmpdir(), "refable-runner-test-"))
  vi.resetAllMocks()
  vi.spyOn(console, "log").mockImplementation(() => {})
  mocks.connectExtension.mockResolvedValue(connection)
  mocks.close.mockResolvedValue(undefined)
  mocks.connectBrowser.mockResolvedValue({ context: {}, close: mocks.close })
  mocks.readSession.mockResolvedValue(session)
  mocks.probe.mockResolvedValue([{ name: "identity", status: "passed" }])
  mocks.readOnly.mockResolvedValue({ ok: true, screenshots: [] })
  mocks.keys.mockResolvedValue({ ok: true, screenshots: [] })
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await fs.rm(evidenceDir, { recursive: true, force: true })
})

it("accepts the shared-profile option", () => {
  vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
  expect(() => parseArgs(["--shared"])).not.toThrow()
  expect(process.env.AAH_DEV_PROFILE_PER_WORKTREE).toBe("0")
})

it("all runs every registered suite and closes each connection once", async () => {
  await run(["--suite=all", "--mutate"])
  for (const run of [mocks.probe, mocks.readOnly, mocks.keys])
    expect(run).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalled()
})

it("rejects an unknown selection before any browser access", async () => {
  await expect(run(["--suite=typo"])).rejects.toThrow("Invalid suite")
  expect(mocks.connectBrowser).not.toHaveBeenCalled()
  expect(mocks.connectExtension).not.toHaveBeenCalled()
})

it("blocks a suite whose console session is missing instead of reporting a pass", async () => {
  mocks.readSession.mockResolvedValue({
    status: REFABLE_SESSION_STATUSES.Unauthenticated,
  })
  await expect(run(["--suite=keys", "--mutate"])).rejects.toThrow(
    /keys \(failed\)/,
  )
  // The prerequisite failed before the key lifecycle could write anything.
  expect(mocks.keys).not.toHaveBeenCalled()
})

it("names the exact missing session prerequisite", async () => {
  mocks.readSession.mockResolvedValue({
    status: REFABLE_SESSION_STATUSES.Unauthenticated,
  })
  await expect(run(["--suite=read-only"])).rejects.toThrow(
    /sign in to refable\.ai/,
  )
})

it("rejects a console session that belongs to another account", async () => {
  mocks.readSession.mockResolvedValue({
    status: REFABLE_SESSION_STATUSES.IdentityMismatch,
    identity: "999",
  })
  await expect(run(["--suite=keys", "--mutate"])).rejects.toThrow(
    /different account/,
  )
  expect(mocks.keys).not.toHaveBeenCalled()
})

it("retains a failing protocol probe and still runs the independent suites", async () => {
  mocks.probe.mockRejectedValue(new Error("usage logs returned HTML"))
  await expect(run(["--suite=all", "--mutate"])).rejects.toThrow(
    /probe \(failed\)/,
  )
  expect(mocks.readOnly).toHaveBeenCalledOnce()
  expect(mocks.keys).toHaveBeenCalledOnce()
})

it("limits an explicit selection to the requested suite", async () => {
  await run(["--suite=probe"])
  expect(mocks.probe).toHaveBeenCalledOnce()
  expect(mocks.readOnly).not.toHaveBeenCalled()
  expect(mocks.keys).not.toHaveBeenCalled()
})

it("does not silently downgrade a run without the extension build", async () => {
  mocks.connectExtension.mockRejectedValue(
    new Error("Current-worktree extension is not installed"),
  )
  await expect(run(["--suite=all", "--mutate"])).rejects.toThrow(
    /not installed/,
  )
})

it.each([[], ["--preflight-only"], ["--preflight-only", "--mutate"]])(
  "keeps the legacy preflight read-only for %j",
  async (...args: string[]) => {
    await run(args)
    expect(mocks.probe).toHaveBeenCalledOnce()
    expect(mocks.readOnly).not.toHaveBeenCalled()
    expect(mocks.keys).not.toHaveBeenCalled()
  },
)

it("preserves the legacy explicit mutation selection", () => {
  expect(parseArgs(["--mutate"]).suite).toBe("all")
})

it.each(["--suite=keys", "--suite=all"])(
  "requires explicit mutation authorization for %s",
  async (suite) => {
    await expect(run([suite])).rejects.toThrow(/--mutate/)
    expect(mocks.connectBrowser).not.toHaveBeenCalled()
    expect(mocks.keys).not.toHaveBeenCalled()
  },
)

it("rejects unknown flags before any browser access", async () => {
  await expect(run(["--prefligth-only"])).rejects.toThrow(/Unknown argument/)
  expect(mocks.connectBrowser).not.toHaveBeenCalled()
})

it("rejects a conflicting preflight and explicit mutating selection", () => {
  expect(() =>
    parseArgs(["--preflight-only", "--suite=keys", "--mutate"]),
  ).toThrow(/preflight/)
})

it("reports a real unauthenticated probe as blocked and rejects CLI completion", async () => {
  const { runRefableProbe } = await vi.importActual<
    typeof import("~~/scripts/suites/refable/probe.mjs")
  >("~~/scripts/suites/refable/probe.mjs")
  mocks.probe.mockImplementation(runRefableProbe)
  mocks.connectBrowser.mockResolvedValue({
    close: mocks.close,
    context: {
      newPage: async () => ({
        goto: async () => {},
        close: async () => {},
        evaluateHandle: async () => ({
          evaluate: async () => ({
            status: REFABLE_SESSION_STATUSES.Unauthenticated,
          }),
          dispose: async () => {},
        }),
      }),
    },
  })
  await expect(run(["--suite=probe"])).rejects.toThrow(
    /probe \(blocked\).*sign in to refable\.ai/,
  )
})

it("keeps screenshots from successive runs in separate directories", async () => {
  await run(["--suite=read-only"])
  await run(["--suite=read-only"])
  const directories = mocks.readOnly.mock.calls.map(
    ([options]) => options.evidenceDir,
  )
  expect(new Set(directories).size).toBe(2)
})

it("reports browser cleanup failure together with an earlier suite failure", async () => {
  mocks.probe.mockRejectedValue(new Error("probe unavailable"))
  mocks.close.mockRejectedValue(new Error("disconnect failed"))
  await expect(run(["--suite=probe"])).rejects.toThrow(
    /probe unavailable.*disconnect failed/s,
  )
})

it("does not turn failed connection cleanup into a successful run", async () => {
  mocks.close.mockRejectedValue(new Error("disconnect failed"))
  await expect(run(["--suite=probe"])).rejects.toThrow(/disconnect failed/)
})
