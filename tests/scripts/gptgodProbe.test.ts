import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

import { runGptGodProbe } from "~~/scripts/suites/gptgod/probe.mjs"

vi.mock("@playwright/test", () => ({
  request: {
    newContext: async () => ({
      fetch: async () => ({
        status: () => 200,
        text: async () =>
          JSON.stringify({ code: 0, data: { feature: {}, settings: {} } }),
      }),
      dispose: async () => undefined,
    }),
  },
}))

it("accepts the current metadata-only key inventory in the read-only protocol probe", async () => {
  const evidenceDir = await mkdtemp(path.join(os.tmpdir(), "gptgod-probe-"))
  const context = {
    request: {
      fetch: async (url: string) => ({
        status: () => 200,
        text: async () =>
          JSON.stringify({
            code: 0,
            data: url.includes("/info")
              ? {
                  uid: 100,
                  email: "fixture@example.invalid",
                  tokens: 10000,
                  checkin: false,
                }
              : url.includes("/list")
                ? {
                    rows: [
                      {
                        id: 10,
                        title: "fixture",
                        secret_hint: "sk-ab…yz",
                        state: "active",
                        tokens: null,
                        models: "",
                        is_admin: 0,
                        group_code: "default",
                        create_time: "2026-11-27 12:00:00",
                        ip_whitelist: "",
                      },
                    ],
                  }
                : [{ code: "default", models: ["*"] }],
          }),
      }),
    },
  }
  try {
    await expect(
      runGptGodProbe({ context: context as never, evidenceDir }),
    ).resolves.toEqual({
      ok: true,
    })
  } finally {
    await rm(evidenceDir, { recursive: true, force: true })
  }
})

it("rejects a mismatched expected identity before probing account resources", async () => {
  const evidenceDir = await mkdtemp(path.join(os.tmpdir(), "gptgod-probe-"))
  const fetch = vi.fn(async (url: string) => {
    if (!url.includes("/info")) throw new Error("Unexpected followup read")
    return {
      status: () => 200,
      text: async () =>
        JSON.stringify({
          code: 0,
          data: {
            uid: 200,
            email: "other@example.invalid",
            tokens: 10000,
            checkin: false,
          },
        }),
    }
  })
  try {
    await expect(
      runGptGodProbe({
        context: { request: { fetch } } as never,
        evidenceDir,
        expectedUserId: "100",
      }),
    ).rejects.toThrow("Unexpected console identity")
    expect(fetch).toHaveBeenCalledOnce()
  } finally {
    await rm(evidenceDir, { recursive: true, force: true })
  }
})
