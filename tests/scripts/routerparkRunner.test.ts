import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { main, parseArgs } from "~~/scripts/test-routerpark-e2e-live.mjs"

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  close: vi.fn(),
  getAccounts: vi.fn(),
  openExtensionPage: vi.fn(),
  dismissModals: vi.fn(),
  probe: vi.fn(),
  onboarding: vi.fn(),
  surfaces: vi.fn(),
  keys: vi.fn(),
  checkin: vi.fn(),
}))
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectWorktreeExtension: mocks.connect,
}))
vi.mock("~~/scripts/cdp/sandbox.mjs", () => ({
  getAccounts: mocks.getAccounts,
}))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage: mocks.openExtensionPage,
  dismissModals: mocks.dismissModals,
}))
vi.mock("~~/scripts/suites/routerpark/protocol.mjs", () => ({
  runRouterParkProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/routerpark/onboarding.mjs", () => ({
  runRouterParkOnboarding: mocks.onboarding,
}))
vi.mock("~~/scripts/suites/routerpark/surfaces.mjs", () => ({
  runRouterParkAccountSurfaces: mocks.surfaces,
}))
vi.mock("~~/scripts/suites/routerpark/keys.mjs", () => ({
  runRouterParkKeys: mocks.keys,
}))
vi.mock("~~/scripts/suites/routerpark/checkin.mjs", () => ({
  runRouterParkCheckIn: mocks.checkin,
}))

const sitePage = {
  goto: vi.fn(),
  evaluate: vi.fn(),
  close: vi.fn(async () => {}),
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
  sitePage.goto.mockImplementation(async () => {})
  sitePage.evaluate.mockResolvedValue("console-user-id")
  mocks.connect.mockResolvedValue({
    extensionId: "routerpark-extension",
    context: {
      newPage: async () => sitePage,
      setDefaultTimeout: () => {},
      setDefaultNavigationTimeout: () => {},
    },
    serviceWorker: {},
    close: mocks.close,
  })
  mocks.getAccounts.mockResolvedValue([])
  // A permissive stand-in for Playwright locators: every chainable call returns
  // the same node so cleanup navigation can run without a real browser.
  const locator = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === "waitFor" || key === "click" || key === "hover"
          ? async () => {}
          : () => locator,
    },
  ) as Record<string, (...args: unknown[]) => unknown>
  mocks.openExtensionPage.mockResolvedValue({
    reload: async () => {},
    screenshot: async () => {},
    waitForTimeout: async () => {},
    getByTestId: vi.fn(() => locator),
    close: async () => {},
  })
  mocks.probe.mockResolvedValue({ identity: "console-user-id" })
  mocks.onboarding.mockResolvedValue({
    accountId: "account-1",
    rows: { "onboarding.save": "passed" },
  })
  mocks.surfaces.mockResolvedValue({ "balance.display": "passed" })
  mocks.keys.mockResolvedValue({ "keys.create": "passed" })
  mocks.checkin.mockResolvedValue({
    "checkin.discovery": "passed",
    "checkin.status": "passed",
    "checkin.grant": "passed",
    "checkin.grant.reward": "passed",
    "checkin.grant.readback": "passed",
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

it("rejects an unknown suite before any browser or protocol access", () => {
  expect(() => parseArgs(["--suite=typo"])).toThrow(/Invalid suite/)
  expect(mocks.connect).not.toHaveBeenCalled()
})

it("all runs every registered suite and closes the connection", async () => {
  const report = await main(["--mutate", "--execute"])
  for (const run of [
    mocks.probe,
    mocks.onboarding,
    mocks.surfaces,
    mocks.keys,
    mocks.checkin,
  ])
    expect(run).toHaveBeenCalledOnce()
  expect(report.scenarios.find(({ id }) => id === "checkin")).toMatchObject({
    status: "passed",
    coverage: expect.arrayContaining([
      { id: "checkin.grant", status: "passed" },
      { id: "checkin.grant.reward", status: "passed" },
      { id: "checkin.grant.readback", status: "passed" },
    ]),
  })
  expect(mocks.close).toHaveBeenCalledOnce()
})

it("retains a failed suite and still runs the independent ones", async () => {
  mocks.surfaces.mockRejectedValue(new Error("balance mismatch"))
  await expect(main(["--mutate", "--execute"])).rejects.toThrow(/balance/)
  expect(mocks.keys).toHaveBeenCalledOnce()
  expect(mocks.checkin).toHaveBeenCalledOnce()
})

it("reports a missing console session without opening account cleanup", async () => {
  sitePage.evaluate.mockResolvedValue(null)
  mocks.getAccounts.mockResolvedValue([{ id: "pre-existing" }])
  mocks.openExtensionPage.mockRejectedValue(new Error("Unexpected cleanup"))
  await expect(main(["--suite=protocol"])).rejects.toThrow(
    /console session|blocked/i,
  )
  expect(mocks.probe).not.toHaveBeenCalled()
  expect(mocks.openExtensionPage).not.toHaveBeenCalled()
})

it("keeps protocol artifacts beside the report under the selected parent", async () => {
  const parent = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-routerpark-test-"),
  )
  try {
    const report = await main(["--suite=protocol", `--evidence-dir=${parent}`])
    const runDirectory = path.dirname(report.reportFile)
    expect(path.dirname(runDirectory)).toBe(parent)
    expect(mocks.probe).toHaveBeenCalledWith({
      site: sitePage,
      evidenceDir: runDirectory,
    })
  } finally {
    await fs.rm(parent, { recursive: true, force: true })
  }
})

it("writes detection and reopened-account screenshots beside the onboarding report", async () => {
  const parent = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-routerpark-test-"),
  )
  try {
    const page = {
      screenshot: ({ path: filePath }: { path: string }) =>
        fs.writeFile(filePath, "mock screenshot"),
      close: async () => {},
    }
    mocks.openExtensionPage.mockResolvedValue(page)
    mocks.onboarding.mockImplementation(async ({ capture }) => {
      await capture("detected")
      await capture("reopen")
      return { accountId: "account-1", rows: { "onboarding.save": "passed" } }
    })

    const report = await main([
      "--suite=onboarding",
      `--evidence-dir=${parent}`,
    ])
    const files = await fs.readdir(path.dirname(report.reportFile))
    expect(files).toEqual(
      expect.arrayContaining([
        "onboarding-before.png",
        "onboarding-detected.png",
        "onboarding-reopen.png",
        "report.json",
      ]),
    )
  } finally {
    await fs.rm(parent, { recursive: true, force: true })
  }
})

it("does not count unwritten key coverage as complete without --mutate", async () => {
  mocks.onboarding.mockResolvedValue({
    accountId: "account-1",
    rows: { "onboarding.save": "passed" },
  })
  mocks.keys.mockResolvedValue({
    blocked: "Pass --mutate to exercise disposable key create/edit/delete",
  })
  await expect(main(["--suite=all", "--execute"])).rejects.toThrow(
    /incomplete|blocked/i,
  )
})

it("does not count an unclaimed grant as complete without --execute", async () => {
  mocks.checkin.mockResolvedValue({
    "checkin.discovery": "passed",
    blocked: "Pass --execute to claim the irreversible daily grant",
  })
  await expect(main(["--suite=all", "--mutate"])).rejects.toThrow(
    /incomplete|blocked/i,
  )
})

it("reports already checked in as passing status with fresh grant coverage unrun", async () => {
  mocks.checkin.mockResolvedValue({
    "checkin.discovery": "passed",
    "checkin.status": "passed",
    noGrant: true,
  })
  await expect(
    main(["--suite=all", "--mutate", "--execute"]),
  ).rejects.toMatchObject({
    report: {
      ok: false,
      environment: { checkinGrant: "already-checked-today" },
      scenarios: expect.arrayContaining([
        expect.objectContaining({
          id: "checkin",
          status: "blocked",
          coverage: [
            { id: "checkin.discovery", status: "passed" },
            { id: "checkin.status", status: "passed" },
            expect.objectContaining({
              id: "checkin.grant",
              status: "not_run",
              reason: expect.stringMatching(/already checked in/i),
            }),
            expect.objectContaining({
              id: "checkin.grant.reward",
              status: "not_run",
            }),
            expect.objectContaining({
              id: "checkin.grant.readback",
              status: "not_run",
            }),
          ],
        }),
      ]),
    },
  })
})

it("leaves an account that existed before the run untouched", async () => {
  mocks.getAccounts.mockResolvedValue([{ id: "pre-existing" }])
  // Onboarding is not selected, so the only account-looking id is cleanup bait.
  mocks.probe.mockResolvedValue({
    identity: "console-user-id",
    balanceCents: 3000,
  })
  await main(["--suite=protocol"])
  expect(mocks.openExtensionPage).not.toHaveBeenCalled()
})

it("provisions an account for a standalone key run without passing the onboarding suite", async () => {
  const report = await main(["--suite=keys", "--mutate"])
  expect(mocks.onboarding).toHaveBeenCalledOnce()
  expect(mocks.keys).toHaveBeenCalledWith(
    expect.objectContaining({ accountId: "account-1" }),
  )
  expect(report.selected).toEqual(["keys"])
  expect(report.scenarios.find(({ id }) => id === "onboarding")?.status).toBe(
    "not_selected",
  )
})

it("persists a failed lifecycle if the suites pass and cleanup fails", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "routerpark-cleanup-"))
  try {
    mocks.close.mockRejectedValue(new Error("detach failed"))
    await expect(
      main(["--suite=protocol", `--evidence-dir=${parent}`]),
    ).rejects.toThrow("detach failed")
    const [runDirectory] = await fs.readdir(parent)
    if (!runDirectory) throw new Error("Expected a retained run directory")
    const saved = JSON.parse(
      await fs.readFile(path.join(parent, runDirectory, "report.json"), "utf8"),
    )
    expect(saved).toMatchObject({
      ok: false,
      lifecycle: {
        status: "failed",
        reason: expect.stringContaining("detach failed"),
      },
    })
  } finally {
    await fs.rm(parent, { recursive: true, force: true })
  }
})

it("cleans up only the account from this run when onboarding fails after save", async () => {
  mocks.onboarding.mockImplementation(
    async ({ accountName, origin, identity, readSavedAccount }) => {
      const owned = {
        id: "saved-in-this-run",
        site_name: accountName,
        site_type: "routerpark",
        site_url: origin,
        account_info: { id: identity },
      }
      const unrelated = {
        ...owned,
        id: "other-account",
        site_name: "My Router Park",
      }
      mocks.getAccounts
        .mockResolvedValueOnce([unrelated, owned])
        .mockResolvedValueOnce([unrelated, owned])
        .mockResolvedValue([unrelated])
      expect(await readSavedAccount()).toEqual(owned)
      throw new Error("post-save check failed")
    },
  )

  await expect(main(["--suite=onboarding"])).rejects.toThrow(
    "post-save check failed",
  )
  expect(mocks.openExtensionPage).toHaveBeenCalledTimes(2)
  const cleanupPage = await mocks.openExtensionPage.mock.results[1]?.value
  expect(cleanupPage.getByTestId.mock.calls.flat()).toContain(
    "account-management-account-list-item-saved-in-this-run",
  )
  expect(cleanupPage.getByTestId.mock.calls.flat()).not.toContain(
    "account-management-account-list-item-other-account",
  )
})

it("retains a suite failure when the CDP detach also fails", async () => {
  mocks.checkin.mockRejectedValue(new Error("grant not confirmed"))
  mocks.close.mockRejectedValue(new Error("detach failed"))
  await expect(main(["--suite=all"])).rejects.toThrow(
    /grant not confirmed.*detach failed/,
  )
  expect(mocks.close).toHaveBeenCalled()
})
