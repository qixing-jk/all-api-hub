import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  applyIsolate: vi.fn(),
  connect: vi.fn(),
  legacyConnect: vi.fn(),
  writeFile: vi.fn(),
}))
vi.mock("node:fs/promises", () => ({
  default: { writeFile: mocks.writeFile },
}))
vi.mock("playwright", () => ({
  chromium: { connectOverCDP: mocks.legacyConnect },
}))
vi.mock("@playwright/test", () => ({
  expect: vi.fn(),
  chromium: { connectOverCDP: mocks.legacyConnect },
}))
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectWorktreeExtension: mocks.connect,
}))
vi.mock("~~/scripts/cdp/dev-profile.mjs", () => ({
  applyIsolateFlag: mocks.applyIsolate,
}))
vi.mock("~~/scripts/cdp/run-directory.mjs", () => ({
  createCdpRunDirectory: async () => "fixture-evidence",
}))
vi.mock("~~/scripts/utils/local-env.mjs", () => ({ loadLocalEnv: vi.fn() }))

const loadAudit = () =>
  // @ts-expect-error The scratch CLI runs at import and has no typed exports.
  import("~~/.scratch/vercel-parity-audit/audit-ui.mjs")
const loadWorkflows = () =>
  // @ts-expect-error The scratch CLI runs at import and has no typed exports.
  import("~~/.scratch/vercel-parity-audit/verify-workflows.mjs")
const nativeUrl = "https://vercel.com/fixture/~/ai-gateway/api-keys"
const extensionUrl =
  "chrome-extension://fixture/options.html?accountId=vercel&workspace=account#keys"
const originalArgv = process.argv

beforeEach(() => {
  vi.resetModules()
  process.argv = [
    ...originalArgv.slice(0, 2),
    "--isolate",
    `--native-url=${nativeUrl}`,
    `--extension-url=${extensionUrl}`,
  ]
  vi.spyOn(console, "log").mockImplementation(() => {})
})
afterEach(() => {
  process.argv = originalArgv
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it.each([
  ["inspection", loadAudit],
  ["workflows", loadWorkflows],
] as const)(
  "uses the current worktree build for Vercel parity %s",
  async (_kind, run) => {
    const error = new Error("stop before attaching to any browser")
    mocks.connect.mockRejectedValue(error)
    mocks.legacyConnect.mockRejectedValue(error)

    await expect(run()).rejects.toBe(error)
    expect(mocks.applyIsolate).toHaveBeenCalledOnce()
    expect(mocks.connect).toHaveBeenCalledExactlyOnceWith({
      extensionPath: path.resolve(".output/chrome-mv3-dev"),
    })
    expect(mocks.legacyConnect).not.toHaveBeenCalled()
  },
)

it("reports the original failure if the workflows page cannot be created", async () => {
  const error = new Error("fixture: context closed")
  const close = vi.fn()
  mocks.connect.mockResolvedValue({
    context: { newPage: vi.fn().mockRejectedValue(error) },
    close,
  })
  await expect(loadWorkflows()).rejects.toBe(error)
  expect(close).toHaveBeenCalledOnce()
  expect(JSON.parse(mocks.writeFile.mock.calls[0]![1]).error).toBe(
    error.message,
  )
})

it("uses the selected parity tabs and reports failed captures", async () => {
  const tabs = [
    "https://vercel.com/dashboard",
    "chrome-extension://fixture/options.html#account",
    nativeUrl,
    extensionUrl,
  ].map((url) => ({ url: () => url }))
  const goto = vi
    .fn()
    .mockRejectedValueOnce(new Error("fixture stops after native navigation"))
    .mockResolvedValueOnce(undefined)
  const getByRole = vi.fn(() => ({
    waitFor: vi
      .fn()
      .mockRejectedValue(new Error("Vercel budget switch missing")),
  }))
  const waitFor = vi.fn()
  const dialog = {
    getByRole,
    waitFor,
    innerText: vi.fn(),
    locator: () => ({ first: () => ({ waitFor }), evaluateAll: vi.fn() }),
  }
  const page = {
    goto,
    close: vi.fn().mockResolvedValue(undefined),
    emulateMedia: vi.fn(),
    setViewportSize: vi.fn(),
    getByTestId: () => ({ waitFor }),
    locator: () => ({ first: () => ({ click: vi.fn() }) }),
    getByRole: () => ({ last: () => dialog }),
    screenshot: vi.fn(),
  }
  const close = vi.fn()
  mocks.connect.mockResolvedValue({
    extensionId: "fixture",
    serviceWorker: { evaluate: vi.fn().mockResolvedValue("vercel-ai-gateway") },
    context: { pages: () => tabs, newPage: async () => page },
    close,
  })
  await expect(loadAudit()).rejects.toThrow(
    "Vercel parity inspection incomplete",
  )

  expect(goto.mock.calls.map(([url]) => url)).toEqual([nativeUrl, extensionUrl])
  expect(getByRole).toHaveBeenCalledWith("switch", {
    name: "Spend budget",
    exact: true,
  })
  expect(page.screenshot).not.toHaveBeenCalled()
  expect(JSON.parse(mocks.writeFile.mock.calls[0]![1])).toMatchObject({
    native: { error: "fixture stops after native navigation" },
    extension: { error: "Vercel budget switch missing" },
  })
  expect(close).toHaveBeenCalledOnce()
})

it("rejects a matching Keys URL when the selected account is another provider", async () => {
  const close = vi.fn()
  const newPage = vi
    .fn()
    .mockRejectedValue(new Error("should never open a page"))
  mocks.connect.mockResolvedValue({
    extensionId: "fixture",
    serviceWorker: { evaluate: vi.fn().mockResolvedValue("dayaai") },
    context: {
      pages: () => [nativeUrl, extensionUrl].map((url) => ({ url: () => url })),
      newPage,
    },
    close,
  })
  await expect(loadAudit()).rejects.toThrow(
    "must select a Vercel AI Gateway account",
  )
  expect(newPage).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})

it("rejects a Keys URL whose duplicate accountIds could select a different account", async () => {
  process.argv[process.argv.length - 1] =
    `--extension-url=${extensionUrl.replace("#keys", "&accountId=other#keys")}`
  mocks.connect.mockRejectedValue(new Error("should never attach to a browser"))
  await expect(loadAudit()).rejects.toThrow("must select an account's Keys tab")
  expect(mocks.connect).not.toHaveBeenCalled()
})
