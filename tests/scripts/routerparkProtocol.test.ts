import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, expect, it, vi } from "vitest"

import { runRouterParkProbe } from "~~/scripts/suites/routerpark/protocol.mjs"

afterEach(() => vi.unstubAllGlobals())

it("only reads Router Park and retains evidence without console identities or API keys", async () => {
  const evidenceDir = await fs.mkdtemp(path.join(os.tmpdir(), "routerpark-"))
  const identity = "disposable-console-identity"
  const secret = "sk-disposable-protocol-fixture"
  const responses: Record<string, unknown> = {
    "/api/auth/session": {
      user: { id: identity, email: "fixture@example.invalid" },
    },
    "/api/user/stats": {
      success: true,
      data: { balance: { amount: 3000, amount_usd: "30.00" } },
    },
    "/api/user/api-keys": [{ key: secret, unlimitedQuota: false }],
    "/api/user/check-in": { success: true, data: { hasCheckedInToday: false } },
    "/api/posts?type=announcement": { data: [] },
    "/v1/models": { data: [{ id: "model-fixture" }] },
    "/v1/messages": { error: { code: "unexpected_inference" } },
  }
  const fetchMock = vi.fn(async (endpoint: string, _init: RequestInit) =>
    Response.json(responses[endpoint]),
  )
  vi.stubGlobal("fetch", fetchMock)
  try {
    const result = await runRouterParkProbe({
      site: {
        evaluate: async (read: () => Promise<unknown>) => read(),
      } as unknown as Parameters<typeof runRouterParkProbe>[0]["site"],
      evidenceDir,
    })
    expect(result).toMatchObject({ keyCount: 1, modelIds: ["model-fixture"] })
    const saved = await fs.readFile(
      path.join(evidenceDir, "protocol.json"),
      "utf8",
    )
    expect(fetchMock.mock.calls.map(([endpoint]) => endpoint)).not.toContain(
      "/v1/messages",
    )
    expect(
      fetchMock.mock.calls.every(
        ([, init]) => (init.method ?? "GET") === "GET",
      ),
    ).toBe(true)
    expect(saved).not.toContain(secret)
    expect(saved).not.toContain(identity)
    expect(saved).not.toContain("fixture@example.invalid")
  } finally {
    await fs.rm(evidenceDir, { recursive: true, force: true })
  }
})
