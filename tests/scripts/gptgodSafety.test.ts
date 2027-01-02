import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

import { withTemporaryAccount } from "~~/scripts/cdp/sandbox.mjs"
import { openExtensionPage } from "~~/scripts/cdp/ui-driver.mjs"
import {
  withGptGodOwnedKeys,
  withGptGodTestAccount,
} from "~~/scripts/suites/gptgod/resources.mjs"

vi.mock("~~/scripts/cdp/sandbox.mjs", () => ({
  withTemporaryAccount: vi.fn(),
  getAccounts: vi.fn().mockResolvedValue([]),
  withUiCreatedAccount: vi.fn(),
}))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage: vi.fn(),
  createUiCapture: vi.fn(),
  dismissModals: vi.fn(),
  navigateExtensionPage: vi.fn(),
}))

it("cleans a dispatched create when the first post-create assertion fails", async () => {
  const before = { id: 1, title: "existing" }
  let keys = [before]
  const remove = vi.fn(async (id: number) => {
    keys = keys.filter((key) => key.id !== id)
  })
  await expect(
    withGptGodOwnedKeys({
      name: "test-owned",
      list: async () => keys,
      remove,
      run: async ({ markCreateAttempt }: { markCreateAttempt: () => void }) => {
        markCreateAttempt()
        keys.push({ id: 2, title: "test-owned" })
        throw new Error("create readback assertion")
      },
    }),
  ).rejects.toThrow("create readback assertion")
  expect(remove).toHaveBeenCalledExactlyOnceWith(2)
  expect(keys).toEqual([before])
})

it("retains both execution and cleanup errors", async () => {
  let keys: { id: number; title: string }[] = []
  await expect(
    withGptGodOwnedKeys({
      name: "owned",
      list: async () => keys,
      remove: async () => {
        throw new Error("delete failed")
      },
      run: async ({ markCreateAttempt }: { markCreateAttempt: () => void }) => {
        markCreateAttempt()
        keys = [{ id: 2, title: "owned" }]
        throw new Error("assert failed")
      },
    }),
  ).rejects.toThrow(/assert failed.*delete failed/)
})

it("reports successful owned cleanup independently of a failed scenario", async () => {
  vi.mocked(withTemporaryAccount).mockImplementation(
    async (_worker, _fixture, run) => run({ id: "owned-account" }),
  )
  const keyCleanup = vi.fn()
  const accountCleanup = vi.fn()
  await expect(
    withGptGodTestAccount(
      { serviceWorker: {} as never },
      { userId: "100", email: "fixture@example.invalid" },
      () =>
        withGptGodOwnedKeys({
          name: "owned",
          list: async () => [],
          remove: vi.fn(),
          onCleanup: keyCleanup,
          run: async () => {
            throw new Error("scenario assertion failed")
          },
        }),
      { onCleanup: accountCleanup },
    ),
  ).rejects.toThrow("scenario assertion failed")
  expect(keyCleanup).toHaveBeenCalledExactlyOnceWith(true)
  expect(accountCleanup).toHaveBeenCalledExactlyOnceWith(true)
})

it("does not delete pre-existing or unrelated keys", async () => {
  const keys = [{ id: 1, title: "owned" }]
  const remove = vi.fn()
  await withGptGodOwnedKeys({
    name: "owned",
    list: async () => keys,
    remove,
    run: async () => {
      keys.push({ id: 2, title: "foreign" })
    },
  })
  expect(remove).not.toHaveBeenCalled()
})

it("always uses an owned temporary account and never reuses existing automation settings", async () => {
  const create = vi
    .mocked(withTemporaryAccount)
    .mockClear()
    .mockImplementation(async (_worker, fixture, run) => {
      expect(fixture.checkIn).toMatchObject({
        automaticExecutionEnabled: false,
      })
      return run({ id: "owned-account" } as never)
    })
  const run = vi.fn()
  await withGptGodTestAccount(
    { serviceWorker: {} as never },
    { userId: "100", email: "a@example.invalid" },
    run,
  )
  expect(create).toHaveBeenCalledOnce()
  expect(run).toHaveBeenCalledExactlyOnceWith(
    "owned-account",
    "run-created-account",
  )
})

it("attempts every owned key cleanup when one delete fails", async () => {
  let keys = [{ id: 1, title: "existing" }]
  const remove = vi.fn(async (id: number) => {
    if (id === 2) throw new Error("first delete failed")
    keys = keys.filter((key) => key.id !== id)
  })
  await expect(
    withGptGodOwnedKeys({
      name: "owned",
      list: async () => keys,
      remove,
      run: async ({ owned }: { owned: Set<number> }) => {
        keys.push({ id: 2, title: "owned" }, { id: 3, title: "owned second" })
        owned.add(2)
        owned.add(3)
      },
    }),
  ).rejects.toThrow("first delete failed")
  expect(remove).toHaveBeenCalledWith(3)
  expect(keys.map((key) => key.id)).toEqual([1, 2])
})

it("cleans known owned IDs even when the cleanup inventory request fails", async () => {
  let keys = [{ id: 1, title: "existing" }]
  let reads = 0
  const list = vi.fn(async () => {
    reads += 1
    if (reads === 2) throw new Error("cleanup inventory unavailable")
    return keys
  })
  const remove = vi.fn(async (id: number) => {
    keys = keys.filter((key) => key.id !== id)
  })
  await expect(
    withGptGodOwnedKeys({
      name: "owned",
      list,
      remove,
      run: async ({ owned }: { owned: Set<number> }) => {
        keys = [...keys, { id: 2, title: "owned" }]
        owned.add(2)
      },
    }),
  ).rejects.toThrow("cleanup inventory unavailable")
  expect(remove).toHaveBeenCalledExactlyOnceWith(2)
  expect(keys.map((key) => key.id)).toEqual([1])
})

it("retains account work and account cleanup errors together", async () => {
  vi.mocked(withTemporaryAccount).mockImplementation(
    async (_worker, _fixture, run) => {
      await run({ id: "owned-account" }).catch(() => undefined)
      throw new Error("account cleanup failed")
    },
  )
  await expect(
    withGptGodTestAccount(
      { serviceWorker: {} as never },
      { userId: "100", email: "a@example.invalid" },
      async () => {
        throw new Error("key cleanup failed")
      },
    ),
  ).rejects.toThrow(/key cleanup failed.*account cleanup failed/)
})

it.each(["keys", "checkin"])(
  "closes the %s page when initial UI setup fails",
  async (suite) => {
    const evidenceDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "gptgod-safety-"),
    )
    const close = vi.fn().mockResolvedValue(undefined)
    vi.mocked(openExtensionPage).mockResolvedValue({
      emulateMedia: vi.fn().mockRejectedValue(new Error("UI setup failed")),
      getByTestId: vi.fn(() => ({})),
      close,
      screenshot: vi.fn().mockResolvedValue(undefined),
    } as never)
    const context = {
      on: vi.fn(),
      off: vi.fn(),
      request: {
        fetch: vi.fn(async (url: string) => ({
          status: () => 200,
          text: async () =>
            JSON.stringify({
              code: 0,
              data: url.includes("/info")
                ? { uid: 1, tokens: 2000 }
                : url.includes("/groups")
                  ? [{ code: "default", models: ["model-a", "model-b"] }]
                  : { rows: [], total: 0 },
            }),
        })),
      },
      newPage: vi.fn().mockResolvedValue({
        goto: vi.fn(),
        evaluate: vi.fn().mockResolvedValue({ userId: "1" }),
        close: vi.fn(),
      }),
    }
    try {
      const run =
        suite === "keys"
          ? (await import("~~/scripts/suites/gptgod/keys.mjs"))
              .runGptGodKeyLifecycle
          : (await import("~~/scripts/suites/gptgod/checkin.mjs"))
              .runGptGodCheckIn
      await expect(
        run({
          context,
          evidenceDir,
          extensionId: "test",
          mutate: true,
        } as never),
      ).rejects.toThrow("UI setup failed")
      expect(close).toHaveBeenCalledOnce()
    } finally {
      await fs.rm(evidenceDir, { recursive: true, force: true })
    }
  },
)

it("closes an onboarding page even when its initial UI setup fails", async () => {
  const evidenceDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "gptgod-onboarding-"),
  )
  const close = vi.fn().mockResolvedValue(undefined)
  vi.mocked(openExtensionPage).mockResolvedValue({
    emulateMedia: vi
      .fn()
      .mockRejectedValue(new Error("onboarding setup failed")),
    close,
  } as never)
  const context = {
    newPage: vi.fn().mockResolvedValue({
      goto: vi.fn(),
      evaluate: vi.fn().mockResolvedValue({
        userId: "100",
        email: "fixture@example.invalid",
      }),
      close: vi.fn(),
    }),
  }
  try {
    const { runGptGodOnboarding } =
      await import("~~/scripts/suites/gptgod/onboarding.mjs")
    await expect(
      runGptGodOnboarding({ context, evidenceDir } as never),
    ).rejects.toThrow("onboarding setup failed")
    expect(close).toHaveBeenCalledOnce()
  } finally {
    await fs.rm(evidenceDir, { recursive: true, force: true })
  }
})

it("requires explicit mutation mode before setting up the key lifecycle", async () => {
  const { runGptGodKeyLifecycle } =
    await import("~~/scripts/suites/gptgod/keys.mjs")
  await expect(
    runGptGodKeyLifecycle({ mutate: false } as never),
  ).resolves.toEqual({
    skipped: true,
    reason: "explicit_mutation_mode_required",
  })
})

it("blocks key mutations when the console inventory exceeds the verified first page", async () => {
  vi.mocked(openExtensionPage).mockReset()
  vi.mocked(openExtensionPage).mockRejectedValue(
    new Error("Writable UI must not open"),
  )
  const context = {
    request: {
      fetch: vi.fn(async (url: string) => ({
        status: () => 200,
        text: async () =>
          JSON.stringify({
            code: 0,
            data: url.includes("/info")
              ? { uid: 100, tokens: 200000 }
              : { rows: [{ id: 1, title: "existing" }], total: 51 },
          }),
      })),
    },
  }
  const { runGptGodKeyLifecycle } =
    await import("~~/scripts/suites/gptgod/keys.mjs")
  await expect(
    runGptGodKeyLifecycle({
      context,
      mutate: true,
      evidenceDir: os.tmpdir(),
    } as never),
  ).resolves.toMatchObject({
    skipped: true,
    reason: "complete_key_inventory_required_before_mutation",
  })
  expect(openExtensionPage).not.toHaveBeenCalled()
})

it.each([false, true])(
  "blocks a key lifecycle without two models in the default group's catalogue (wildcard=%s)",
  async (wildcard) => {
    vi.mocked(openExtensionPage).mockReset()
    vi.mocked(openExtensionPage).mockRejectedValue(
      new Error("Writable UI must not open"),
    )
    const fetch = vi.fn(async (url: string) => {
      const data = url.includes("/info")
        ? { uid: 100, tokens: 200000 }
        : url.includes("/list")
          ? { rows: [], total: 0 }
          : url.includes("/groups")
            ? [
                {
                  code: "default",
                  is_default: 1,
                  models: wildcard ? ["*"] : ["scoped-model"],
                },
              ]
            : wildcard
              ? [{ model: "account-model" }]
              : [{ model: "wrong-model-a" }, { model: "wrong-model-b" }]
      return {
        status: () => 200,
        text: async () => JSON.stringify({ code: 0, data }),
        json: async () => ({ code: 0, data }),
      }
    })
    const { runGptGodKeyLifecycle } =
      await import("~~/scripts/suites/gptgod/keys.mjs")
    await expect(
      runGptGodKeyLifecycle({
        context: { request: { fetch } },
        mutate: true,
        evidenceDir: os.tmpdir(),
      } as never),
    ).resolves.toMatchObject({
      skipped: true,
      reason: "lifecycle_requires_two_models_in_default_group",
    })
    expect(openExtensionPage).not.toHaveBeenCalled()
    expect(fetch.mock.calls.some(([url]) => url.endsWith("/models"))).toBe(
      wildcard,
    )
  },
)

it.each(["keys", "checkin"])(
  "rejects a mismatched expected identity before the %s suite can open writable UI",
  async (suite) => {
    vi.mocked(openExtensionPage).mockReset()
    vi.mocked(openExtensionPage).mockRejectedValue(
      new Error("Writable UI must not open"),
    )
    const context = {
      request: {
        fetch: vi.fn().mockResolvedValue({
          status: () => 200,
          text: async () =>
            JSON.stringify({
              code: 0,
              data: { uid: 200, email: "other@example.invalid", tokens: 2000 },
            }),
        }),
      },
      newPage: vi.fn().mockResolvedValue({
        goto: vi.fn(),
        evaluate: vi.fn().mockResolvedValue({
          userId: "200",
          email: "other@example.invalid",
        }),
        close: vi.fn(),
      }),
    }
    const run =
      suite === "keys"
        ? (await import("~~/scripts/suites/gptgod/keys.mjs"))
            .runGptGodKeyLifecycle
        : (await import("~~/scripts/suites/gptgod/checkin.mjs"))
            .runGptGodCheckIn
    await expect(
      run({
        context,
        evidenceDir: os.tmpdir(),
        expectedUserId: "100",
        mutate: true,
        execute: true,
      } as never),
    ).rejects.toThrow("Unexpected console identity")
    expect(openExtensionPage).not.toHaveBeenCalled()
  },
)

it("reports the check-in scenario, evidence write and page cleanup failures together", async () => {
  const { runGptGodCheckIn } =
    await import("~~/scripts/suites/gptgod/checkin.mjs")
  const context = {
    newPage: async () => ({
      goto: vi.fn(),
      evaluate: async () => ({ userId: "100" }),
      close: vi.fn(),
    }),
  }
  const close = vi.fn().mockRejectedValue(new Error("page cleanup"))
  vi.mocked(openExtensionPage).mockResolvedValueOnce({
    emulateMedia: vi.fn().mockRejectedValue(new Error("scenario failed")),
    close,
  } as never)
  const evidenceDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "gptgod-checkin-"),
  )
  try {
    await fs.mkdir(path.join(evidenceDir, "checkin.json"))
    await expect(
      runGptGodCheckIn({
        context,
        evidenceDir,
        expectedUserId: "100",
      } as never),
    ).rejects.toMatchObject({
      errors: [
        expect.objectContaining({ message: "scenario failed" }),
        expect.objectContaining({
          errors: [
            expect.any(Error),
            expect.objectContaining({ message: "page cleanup" }),
          ],
        }),
      ],
    })
    expect(close).toHaveBeenCalledOnce()
  } finally {
    await fs.rm(evidenceDir, { recursive: true, force: true })
  }
})
