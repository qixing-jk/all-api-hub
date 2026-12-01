import path from "node:path"
import { beforeEach, expect, it, vi } from "vitest"

import { runAimlapiKeyParity } from "~~/scripts/suites/aimlapi/key-parity.mjs"
import { runAimlapiUiTest } from "~~/scripts/suites/aimlapi/ui.mjs"

const mocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  page: {
    evaluate: vi.fn(),
    emulateMedia: vi.fn(),
    on: vi.fn(),
    close: vi.fn(),
    getByRole: vi.fn(),
  },
}))
vi.mock("node:fs/promises", () => ({
  default: { mkdir: mocks.mkdir },
}))
vi.mock("~~/scripts/cdp/sandbox.mjs", () => ({
  withTemporaryAccount: async (
    _worker: unknown,
    fixture: unknown,
    run: (fixture: unknown) => Promise<void>,
  ) => run(fixture),
}))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage: async () => mocks.page,
  configureExtensionPage: vi.fn(),
  dismissModals: vi.fn(),
}))
vi.mock("~~/scripts/flows/account-card.mjs", () => ({
  testAccountCardFlow: async () => ({ ok: true }),
}))
vi.mock("~~/scripts/flows/model-catalog.mjs", () => ({
  testModelCatalogFlow: async () => ({ ok: true }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.page.evaluate.mockResolvedValue("en")
  mocks.page.close.mockResolvedValue(undefined)
})

it("creates the pricing evidence parent on a clean checkout before making a unique directory", async () => {
  mocks.page.getByRole.mockImplementation(() => {
    throw new Error("evidence directory ready")
  })
  await expect(
    runAimlapiUiTest({
      context: {} as never,
      extensionId: "test",
      serviceWorker: {} as never,
    }),
  ).rejects.toThrow("evidence directory ready")
  const root = path.resolve(".scratch/aimlapi-integration/artifacts")
  expect(mocks.mkdir).toHaveBeenNthCalledWith(1, root, {
    recursive: true,
    mode: 0o700,
  })
  const [runDirectory] = mocks.mkdir.mock.calls[1]!
  expect(path.dirname(runDirectory)).toBe(root)
  expect(path.basename(runDirectory)).toMatch(/^\d{8}T\d{6}Z-cdp-pricing$/)
})

it("keeps key parity screenshots under the ignored feature artifacts directory", async () => {
  mocks.mkdir
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("stop before live requests"))
  await expect(
    runAimlapiKeyParity({
      context: {} as never,
      extensionId: "test",
      serviceWorker: {} as never,
      managementKey: "test",
    }),
  ).rejects.toThrow("stop before live requests")
  const [runDirectory] = mocks.mkdir.mock.calls[1]!
  expect(path.dirname(runDirectory)).toBe(
    path.resolve(".scratch/aimlapi-integration/artifacts"),
  )
  expect(path.basename(runDirectory)).toMatch(/^\d{8}T\d{6}Z-cdp-keys$/)
})

it("reserves a fresh key parity run under a caller-supplied evidence parent", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("network is disabled in this test"))
  const parent = path.resolve("recorded-evidence")
  mocks.mkdir
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("stop before live requests"))
  try {
    await expect(
      runAimlapiKeyParity({
        context: {} as never,
        serviceWorker: {} as never,
        extensionId: "test",
        managementKey: "test",
        evidenceDir: parent,
      }),
    ).rejects.toThrow("stop before live requests")
    const [runDirectory] = mocks.mkdir.mock.calls[1]!
    expect(path.dirname(runDirectory)).toBe(parent)
    expect(path.basename(runDirectory)).toMatch(/^\d{8}T\d{6}Z-cdp-keys$/)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
