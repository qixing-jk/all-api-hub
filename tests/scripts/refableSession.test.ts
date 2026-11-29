import { afterEach, expect, it, vi } from "vitest"

import { runRefableProbe } from "~~/scripts/suites/refable/probe.mjs"
import { readConsoleSession } from "~~/scripts/suites/refable/session.mjs"

/** Execute the browser callback against an in-memory HTTP boundary. */
function browserPage() {
  return {
    goto: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    evaluate: async <T, A>(fn: (arg: A) => T, arg: A) => fn(arg),
    evaluateHandle: async <T, A>(fn: (arg: A) => T, arg: A) => {
      const value = await fn(arg)
      return {
        evaluate: async <R, B>(fn: (value: Awaited<T>, arg: B) => R, arg: B) =>
          fn(value, arg),
        dispose: vi.fn(async () => {}),
      }
    },
  }
}

function consoleHttp(overrides: Record<string, unknown> = {}) {
  const getItem = vi.fn(() => JSON.stringify({ accessToken: "expired-token" }))
  vi.stubGlobal("localStorage", { getItem })
  const routes: Record<string, unknown> = {
    "/api/auth/me": { id: 424242 },
    "/api/account": { has_password: false },
    "/api/usage/summary": { totals: {}, series: [] },
    "/api/usage/logs": { list: [], summary: { cost: 0 } },
    "/api/keys": { list: [] },
    "/api/keys/options": { models: [], groups: [], models_by_group: {} },
    "/api/models/available": { list: [{ input_price: 1, output_price: 2 }] },
    "/api/invite": {
      code: "ABC123",
      invite_url: "https://refable.ai/signup?ref=ABC123",
    },
    "/api/notices": { list: [] },
    "/api/checkin/status": { enabled: false },
    "/api/billing/plans": [],
    "/api/status/channels": [],
    ...overrides,
  }
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "https://refable.ai").pathname
    if (path === "/api/auth/refresh")
      return Response.json({ code: 1, data: { access_token: "fresh-token" } })
    if (
      new Headers(init?.headers).get("Authorization") !== "Bearer fresh-token"
    )
      return Response.json({ code: 0, message: "expired" }, { status: 401 })
    return Response.json({ code: 1, data: routes[path] })
  })
  vi.stubGlobal("fetch", fetch)
  return { fetch, getItem }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([null, undefined, false, 0, ""])(
  "rejects successful account responses with invalid data: %s",
  async (data) => {
    consoleHttp({ "/api/account": data })
    const page = browserPage()
    await expect(
      runRefableProbe({ context: { newPage: async () => page } }),
    ).rejects.toThrow(/account/)
    expect(page.close).toHaveBeenCalledOnce()
  },
)

it("uses its refreshed bearer throughout the protocol probe despite stale site storage", async () => {
  const { fetch, getItem } = consoleHttp()
  const page = browserPage()
  const result = await runRefableProbe({
    context: { newPage: async () => page },
    expectedUserId: "424242",
  })
  expect(Array.isArray(result)).toBe(true)
  expect(
    fetch.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
  ).toHaveLength(1)
  expect(getItem).not.toHaveBeenCalled()
  expect(JSON.stringify(result)).not.toContain("fresh-token")
  expect(page.close).toHaveBeenCalledOnce()
})

it.each(["session", "probe"])(
  "reports owned-tab cleanup failure in the %s flow",
  async (flow) => {
    consoleHttp()
    const page = browserPage()
    page.close.mockRejectedValue(new Error("tab close denied"))
    const context = { newPage: async () => page }
    await expect(
      flow === "session"
        ? readConsoleSession(context)
        : runRefableProbe({ context }),
    ).rejects.toThrow("tab close denied")
  },
)

it("retains the original navigation failure when closing its tab also fails", async () => {
  const page = browserPage()
  page.goto.mockRejectedValue(new Error("site navigation failed"))
  page.close.mockRejectedValue(new Error("tab close denied"))
  await expect(
    readConsoleSession({ newPage: async () => page }),
  ).rejects.toThrow(/site navigation failed.*tab close denied/)
})
