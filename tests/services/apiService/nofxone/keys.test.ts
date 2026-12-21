import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fetchNofxoneApiKeys } from "~/services/apiService/nofxone/keys"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://nofxone.com"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "user-1",
  },
}

const key = (id: number, name: string) => ({
  id,
  user_id: 1,
  key: `secret-${id}`,
  name,
  group_id: 2,
  status: "active",
  ip_whitelist: [],
  ip_blacklist: [],
  quota: 100,
  quota_used: 12,
  expires_at: null,
  last_used_at: null,
  last_used_ip: null,
  updated_at: "2026-12-01T10:00:00.000Z",
  current_concurrency: 1,
  rate_limit_5h: 0,
  rate_limit_1d: 0,
  rate_limit_7d: 0,
  usage_5h: 3,
  usage_1d: 7,
  usage_7d: 9,
  reset_5h_at: null,
  reset_1d_at: null,
  reset_7d_at: null,
  created_at: "2026-11-20T10:00:00.000Z",
  window_5h_start: null,
  window_1d_start: null,
  window_7d_start: null,
  group: {
    id: 2,
    name: "Example group",
    platform: "openai",
    rate_multiplier: 1,
    status: "active",
  },
})

describe("NofxOne API key inventory", () => {
  beforeEach(() => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(`${origin}/api/auth/get-session`, () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "Nofx User" },
        }),
      ),
    )
  })

  afterEach(() => vi.restoreAllMocks())

  it("reads every inventory page after verifying the bound account", async () => {
    const pages: number[] = []
    server.use(
      http.get(`${origin}/api/portal/api-keys`, ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page")) || 1
        pages.push(page)
        return HttpResponse.json({
          items:
            page === 1
              ? Array.from({ length: 20 }, (_, index) =>
                  key(
                    10 + index,
                    index === 0 ? "First key" : `Key ${index + 1}`,
                  ),
                )
              : [key(30, "Second page key")],
          total: 21,
          page,
          page_size: 20,
          pages: 2,
          usage: {},
        })
      }),
    )

    const inventory = await fetchNofxoneApiKeys(request)

    expect(pages).toEqual([1, 2])
    expect(inventory.total).toBe(21)
    expect(inventory.items[0]).toMatchObject({
      id: "10",
      key: "secret-10",
      name: "First key",
      status: "active",
      group: {
        id: "2",
        name: "Example group",
        platform: "openai",
      },
      quota: 100,
      quotaUsed: 12,
    })
    expect(inventory.items.at(-1)).toMatchObject({
      id: "30",
      name: "Second page key",
    })
    expect(inventory.items).toHaveLength(21)
  })

  it("keeps the verified session when the browser switches accounts between pages", async () => {
    const headers: (string | null)[] = []
    const cookie = (await browser.cookies.getAll({}))[0]!
    server.use(
      http.get(origin + "/api/portal/api-keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        headers.push(request.headers.get("cookie"))
        vi.mocked(browser.cookies.getAll).mockResolvedValue([
          { ...cookie, value: "other-user" },
        ])
        return HttpResponse.json({
          items: [key(page, "Project")],
          total: 2,
          page,
          pages: 2,
        })
      }),
    )
    await fetchNofxoneApiKeys(request)
    expect(headers).toEqual(
      Array(2).fill("__Secure-better-auth.session_token=browser-account"),
    )
  })

  it("rejects malformed inventory pages rather than publishing partial data", async () => {
    server.use(
      http.get(`${origin}/api/portal/api-keys`, () =>
        HttpResponse.json({ items: [{ id: "bad" }], pages: 1 }),
      ),
    )

    await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })

  it("rejects page counts above the supported inventory limit without requesting them", async () => {
    const pages: number[] = []
    server.use(
      http.get(`${origin}/api/portal/api-keys`, ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page")) || 1
        pages.push(page)
        return HttpResponse.json({
          items: [key(10, "First key")],
          total: 2,
          page,
          pages: 101,
        })
      }),
    )

    await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
    expect(pages).toEqual([1])
  })

  it("rejects totals above the supported inventory limit", async () => {
    server.use(
      http.get(`${origin}/api/portal/api-keys`, () =>
        HttpResponse.json({
          items: [key(10, "First key")],
          total: 10_001,
          page: 1,
          pages: 1,
        }),
      ),
    )

    await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })

  it("rejects an incomplete inventory rather than returning the fetched subset", async () => {
    server.use(
      http.get(`${origin}/api/portal/api-keys`, ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page")) || 1
        return HttpResponse.json({
          items: page === 1 ? [key(10, "First key")] : [],
          total: 2,
          page,
          pages: 2,
        })
      }),
    )

    await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })

  it.each([
    ["a missing group", [{ ...key(10, "Project"), group: null }]],
    ["an invalid quota", [{ ...key(10, "Project"), quota: "invalid" }]],
    ["more rows than declared", [key(10, "Project"), key(11, "Project")]],
  ] as const)("rejects a page with %s", async (_, items) => {
    server.use(
      http.get(origin + "/api/portal/api-keys", () =>
        HttpResponse.json({
          items,
          total: 1,
          page: 1,
          pages: 1,
        }),
      ),
    )
    await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })

  it.each([
    ["overlapping IDs", 2, 2, 10],
    ["a changed total", 2, 3, 11],
    ["a short final page", 3, 3, 11],
  ] as const)(
    "rejects inventories with %s",
    async (_, firstTotal, secondTotal, secondId) => {
      server.use(
        http.get(`${origin}/api/portal/api-keys`, ({ request }) => {
          const page = Number(new URL(request.url).searchParams.get("page"))
          return HttpResponse.json({
            items: [key(page === 1 ? 10 : secondId, "Project")],
            total: page === 1 ? firstTotal : secondTotal,
            page,
            pages: 2,
          })
        }),
      )
      await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
        code: "JSON_PARSE_ERROR",
      })
    },
  )

  it("accepts a valid empty inventory", async () => {
    server.use(
      http.get(`${origin}/api/portal/api-keys`, () =>
        HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          page_size: 20,
          pages: 0,
          usage: {},
        }),
      ),
    )

    await expect(fetchNofxoneApiKeys(request)).resolves.toEqual({
      items: [],
      total: 0,
    })
  })
})
