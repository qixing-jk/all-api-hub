import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { main, parseArgs } from "~~/scripts/test-gptgod-e2e-live.mjs"

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  probe: vi.fn(),
  detection: vi.fn(),
  onboarding: vi.fn(),
  keys: vi.fn(),
  checkin: vi.fn(),
  close: vi.fn(),
}))
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectWorktreeExtension: mocks.connect,
  defaultCdpUrl: () => "http://localhost:9337",
}))
vi.mock("~~/scripts/suites/gptgod/probe.mjs", () => ({
  runGptGodProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/gptgod/onboarding.mjs", () => ({
  runGptGodDetection: mocks.detection,
  runGptGodOnboarding: mocks.onboarding,
}))
vi.mock("~~/scripts/suites/gptgod/keys.mjs", () => ({
  runGptGodKeyLifecycle: mocks.keys,
}))
vi.mock("~~/scripts/suites/gptgod/checkin.mjs", () => ({
  runGptGodCheckIn: mocks.checkin,
}))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, "log").mockImplementation(() => {})
  mocks.connect.mockResolvedValue({
    close: mocks.close,
    extensionId: "test-extension",
    context: {},
  })
  mocks.probe.mockResolvedValue({ ok: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it("rejects an unknown suite before connecting to a browser", async () => {
  await expect(main(["--suite=typo"])).rejects.toThrow(/Invalid suite/)
  expect(mocks.connect).not.toHaveBeenCalled()
})

it("all selects every registered suite, including the mutating ones", async () => {
  await main(["--suite=all"])
  for (const run of [
    mocks.probe,
    mocks.detection,
    mocks.onboarding,
    mocks.keys,
    mocks.checkin,
  ])
    expect(run).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalledOnce()
})

it("an explicit selection does not run the omitted suites", async () => {
  await main(["--suite=detection"])
  expect(mocks.detection).toHaveBeenCalledOnce()
  for (const run of [mocks.probe, mocks.onboarding, mocks.keys, mocks.checkin])
    expect(run).not.toHaveBeenCalled()
})

it("retains a blocked session gap and still runs the other suites", async () => {
  mocks.onboarding.mockResolvedValue({
    skipped: true,
    reason: "missing_authenticated_console_session",
  })
  await expect(main(["--suite=all"])).rejects.toThrow(
    /onboarding \(blocked\).*missing_authenticated_console_session/,
  )
  expect(mocks.keys).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalledOnce()
})

it("retains a failure and continues later suites", async () => {
  mocks.keys.mockRejectedValue(new Error("key lifecycle assertion failed"))
  await expect(main(["--suite=all"])).rejects.toThrow("keys (failed)")
  expect(mocks.checkin).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalledOnce()
})

it("retains both the scenario failure and a detach failure", async () => {
  mocks.keys.mockRejectedValue(new Error("key lifecycle assertion failed"))
  mocks.close.mockRejectedValue(new Error("detach failed"))
  await expect(main(["--suite=keys"])).rejects.toThrow(
    /key lifecycle assertion failed.*detach failed/,
  )
})

it("passes --execute through and defaults to the production build", () => {
  expect(parseArgs(["--suite=checkin", "--execute"])).toMatchObject({
    suite: "checkin",
    execute: true,
  })
  expect(parseArgs(["--suite=checkin"])).toMatchObject({ execute: false })
  expect(parseArgs(["--suite=checkin"]).extensionPath).toMatch(
    /\.output[\\/]chrome-mv3$/,
  )
})

it("requires an explicit key mutation mode independently of a check-in grant", () => {
  expect(parseArgs(["--suite=keys"], {})).toMatchObject({
    mutate: false,
    execute: false,
  })
  expect(parseArgs(["--suite=all", "--mutate"], {})).toMatchObject({
    mutate: true,
    execute: false,
  })
  expect(parseArgs(["--execute"], {})).toMatchObject({
    mutate: false,
    execute: true,
  })
})

it("reads the optional session seed and expected identity from the environment", () => {
  expect(
    parseArgs(["--suite=probe"], {
      GPTGOD_SESSION_FILE: "C:/local/session.json",
      GPTGOD_USER_ID: "66348",
    }),
  ).toMatchObject({
    sessionFile: "C:/local/session.json",
    expectedUserId: "66348",
  })
  expect(parseArgs(["--suite=probe"], {}).sessionFile).toBeUndefined()
})

it("accepts the verified .chat console origin and rejects unrelated hosts", () => {
  expect(
    parseArgs(["--suite=onboarding"], {
      GPTGOD_CONSOLE_ORIGIN: "https://gptgod.chat",
    }).consoleOrigin,
  ).toBe("https://gptgod.chat")
  expect(() =>
    parseArgs(["--suite=onboarding"], {
      GPTGOD_CONSOLE_ORIGIN: "https://gptgod.chat.example.invalid",
    }),
  ).toThrow(/must be https/)
})

it("passes the selected .chat origin to the live suite", async () => {
  vi.stubEnv("GPTGOD_CONSOLE_ORIGIN", "https://gptgod.chat")
  await main(["--suite=onboarding"])
  expect(mocks.onboarding).toHaveBeenCalledWith(
    expect.objectContaining({ consoleOrigin: "https://gptgod.chat" }),
  )
})

it("keeps each run's suite evidence inside its allocated directory", async () => {
  const parent = parseArgs(["--suite=keys"]).evidenceDir
  vi.stubEnv("GPTGOD_EVIDENCE_DIR", parent)
  try {
    await main(["--suite=keys"])
    await main(["--suite=keys"])
    const dirs = mocks.keys.mock.calls.map(([options]) => options.evidenceDir)
    expect(new Set(dirs).size).toBe(2)
    expect(dirs.map((dir) => path.dirname(dir))).toEqual([parent, parent])
  } finally {
    vi.unstubAllEnvs()
  }
})
