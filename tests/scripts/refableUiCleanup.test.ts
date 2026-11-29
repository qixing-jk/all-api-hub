import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

import { withRefableCleanup } from "~~/scripts/suites/refable/cleanup.mjs"
import { runRefableReadOnlyUi } from "~~/scripts/suites/refable/ui.mjs"

const mocks = vi.hoisted(() => ({ openPage: vi.fn(), cleanup: vi.fn() }))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage: mocks.openPage,
  dismissModals: async () => {},
  createUiCapture: () => async () => {},
}))
vi.mock("~~/scripts/cdp/sandbox.mjs", () => ({
  withTemporaryAccount: async (
    _worker: unknown,
    _fixture: unknown,
    work: (account: { id: string }) => Promise<void>,
  ) => {
    try {
      await work({ id: "temporary" })
    } finally {
      await mocks.cleanup()
    }
  },
}))

it("retains execution, page closure, and fixture restoration failures", async () => {
  const evidenceDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "refable-ui-cleanup-"),
  )
  const close = vi.fn().mockRejectedValue(new Error("page close failed"))
  mocks.openPage.mockResolvedValue({
    getByTestId: () => ({
      waitFor: async () => {
        throw new Error("account never rendered")
      },
    }),
    close,
  })
  mocks.cleanup.mockRejectedValue(new Error("account restoration failed"))
  try {
    await expect(
      runRefableReadOnlyUi({
        context: {},
        serviceWorker: {},
        extensionId: "test",
        identity: "1",
        evidenceDir,
      }),
    ).rejects.toThrow(
      /account never rendered.*page close failed.*account restoration failed/,
    )
    expect(close).toHaveBeenCalledOnce()
    expect(mocks.openPage).toHaveBeenCalledWith(
      expect.objectContaining({ language: "en" }),
    )
  } finally {
    await fs.rm(evidenceDir, { recursive: true, force: true })
  }
})

it("preserves non-Error failures alongside cleanup failures", async () => {
  const cleanupError = new Error("cleanup failed")
  await expect(
    withRefableCleanup(
      () => Promise.reject(null),
      () => Promise.reject(cleanupError),
    ),
  ).rejects.toMatchObject({
    message: "null; cleanup failed",
    errors: [null, cleanupError],
  })
})
