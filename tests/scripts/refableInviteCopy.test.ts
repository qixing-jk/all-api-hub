import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

import { runRefableReadOnlyUi } from "~~/scripts/suites/refable/ui.mjs"

const mocks = vi.hoisted(() => ({ openPage: vi.fn() }))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage: mocks.openPage,
  dismissModals: async () => {},
  createUiCapture: () => async () => {},
}))
vi.mock("~~/scripts/flows/model-catalog.mjs", () => ({
  readModelCatalog: async () => {},
}))
vi.mock("~~/scripts/cdp/sandbox.mjs", () => ({
  withTemporaryAccount: async (
    _worker: unknown,
    _fixture: unknown,
    work: (account: { id: string }) => Promise<void>,
  ) => work({ id: "temporary" }),
}))

it.each(["unrelated clipboard text", "https://refable.ai/signup?ref=OLD"])(
  "waits for this account's delayed copy with prefilled clipboard %s",
  async (initialClipboard) => {
    const expectedUrl = "https://refable.ai/signup?ref=CURRENT"
    let clipboard = initialClipboard
    let completed = false
    let copyTimer: ReturnType<typeof setTimeout> | undefined
    let finish: (() => void) | undefined
    const completion = new Promise<void>((resolve) => {
      finish = resolve
    })
    const response = {
      url: () => "https://refable.ai/api/invite",
      status: () => 200,
      request: () => ({ method: () => "GET" }),
      json: async () => ({ code: 1, data: { invite_url: expectedUrl } }),
    }
    const control = {
      click: async () => {},
      waitFor: async () => {},
      hover: async () => {},
      isVisible: async () => false,
    }
    const copy = {
      ...control,
      click: async () => {
        copyTimer = setTimeout(() => {
          clipboard = expectedUrl
          completed = true
          finish!()
        }, 20)
      },
    }
    const row = {
      ...control,
      getByTestId: () => control,
      getByTitle: () => control,
      getByRole: () => control,
    }
    const page = {
      getByTestId: (id: string) =>
        id.endsWith("copy-invite-link-menu-item")
          ? copy
          : id.includes("manual-copy")
            ? control
            : row,
      getByRole: () => ({ first: () => control }),
      getByText: () => ({ ...control, isVisible: async () => completed }),
      waitForResponse: async (
        predicate: (value: typeof response) => boolean,
      ) => {
        await completion
        expect(predicate(response)).toBe(true)
        return response
      },
      evaluate: async () => clipboard,
      goto: async () => {},
      close: async () => {},
    }
    mocks.openPage.mockResolvedValue(page)
    const evidenceDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "refable-invite-"),
    )
    try {
      await expect(
        runRefableReadOnlyUi({
          context: {},
          serviceWorker: {},
          extensionId: "test",
          identity: "1",
          evidenceDir,
        }),
      ).resolves.toMatchObject({ ok: true })
      expect(completed).toBe(true)
      expect(clipboard).toBe(expectedUrl)
    } finally {
      clearTimeout(copyTimer)
      await fs.rm(evidenceDir, { recursive: true, force: true })
    }
  },
)
