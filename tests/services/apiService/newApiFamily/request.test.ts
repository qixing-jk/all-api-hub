import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import type { executeWithAccountCredentialRecovery } from "~/services/accountCredentialRecovery"
import { fetchCurrentUserGroup } from "~/services/apiService/newApiFamily/default/keyManagement"
import { resolveNewApiFamilyEndpoint } from "~/services/apiService/newApiFamily/dialect"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { triggerFreeggDailyAllowance } from "~/services/apiService/newApiFamily/variants/freeggDailyAllowance"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

vi.mock("~/services/accountCredentialRecovery", () => ({
  executeWithAccountCredentialRecovery: vi.fn<
    typeof executeWithAccountCredentialRecovery
  >(async (request, run) => {
    try {
      return await run(request)
    } catch {
      return run({
        ...request,
        auth: { ...request.auth, accessToken: "renewed" },
      })
    }
  }),
}))

const baseUrl = "https://new-api.example.invalid"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl,
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "token" },
}

describe("newApiFamilyRequests", () => {
  it.each([
    ["/api/user/self", "/api/dist/user/self"],
    ["/api/user/models", "/api/dist/site/models"],
    ["/api/log/self", "/api/dist/user/logs"],
    ["/api/user/aff", "/api/dist/aff"],
    ["/api/log/self/stat", "/api/dist/user/logs/stat"],
    ["/api/token/?p=1&size=100", "/api/dist/token/list?p=1&size=100"],
  ])("resolves Qulink %s to %s", async (endpoint, resolvedEndpoint) => {
    const expected = new URL(resolvedEndpoint, "https://qulink.cyou")
    let query: URLSearchParams | undefined
    server.use(
      http.get(expected.origin + expected.pathname, ({ request }) => {
        query = new URL(request.url).searchParams
        return HttpResponse.json({ success: true, data: [] })
      }),
    )

    await expect(
      newApiFamilyRequests.data(
        { ...request, baseUrl: "https://qulink.cyou" },
        { endpoint },
      ),
    ).resolves.toEqual([])
    expect(Array.from(query ?? [])).toEqual(Array.from(expected.searchParams))
  })

  it.each(["qulink.cyou", "https://qulink.cyou.example"])(
    "does not apply Qulink paths to invalid or lookalike origins %s",
    (baseUrl) => {
      expect(resolveNewApiFamilyEndpoint(baseUrl, "/api/user/self")).toBe(
        "/api/user/self",
      )
    },
  )

  it("routes Qulink account endpoints through its dist API prefix", async () => {
    server.use(
      http.get("https://qulink.cyou/api/dist/user/self", () =>
        HttpResponse.json({
          success: true,
          data: { id: 42 },
        }),
      ),
    )

    await expect(
      newApiFamilyRequests.data(
        { ...request, baseUrl: "https://qulink.cyou" },
        { endpoint: "/api/user/self" },
      ),
    ).resolves.toEqual({ id: 42 })
  })

  it("preserves Qulink points routes and sends the preview token on claim", async () => {
    let observed: {
      method: string
      userId: string | null
      previewToken: string | null
      body: string
    } | null = null
    server.use(
      http.post(
        "https://qulink.cyou/api/points/check-in",
        async ({ request }) => {
          observed = {
            method: request.method,
            userId: request.headers.get("New-Api-User"),
            previewToken: request.headers.get("x-preview-token"),
            body: await request.text(),
          }
          return HttpResponse.json({ claimed: true })
        },
      ),
    )

    await expect(
      newApiFamilyRequests.payload(
        {
          ...request,
          baseUrl: "https://qulink.cyou",
          auth: { ...request.auth, userId: "42" },
        },
        {
          endpoint: "/api/points/check-in",
          options: {
            method: "POST",
            body: "{}",
            headers: { "x-preview-token": "fixture-preview" },
          },
        },
      ),
    ).resolves.toEqual({ claimed: true })
    expect(observed).toEqual({
      method: "POST",
      userId: "42",
      previewToken: "fixture-preview",
      body: "{}",
    })
  })

  it("returns Qulink's bare points check-in status as a payload", async () => {
    const status = {
      day: "2026-12-04",
      timeZone: "Asia/Shanghai",
      rewardPoints: 10,
      checkedIn: true,
      claimedAt: "2026-12-04T04:22:18.978Z",
      serverTime: "2026-12-04T05:55:29.196Z",
      nextCheckInAt: "2026-12-04T16:00:00.000Z",
      token: "fixture-preview-token",
    }
    server.use(
      http.get("https://qulink.cyou/api/points/check-in", () =>
        HttpResponse.json(status),
      ),
    )

    await expect(
      newApiFamilyRequests.payload(
        {
          ...request,
          baseUrl: "https://qulink.cyou",
          auth: { ...request.auth, userId: "42" },
        },
        { endpoint: "/api/points/check-in" },
      ),
    ).resolves.toEqual(status)
  })

  it("returns Qulink's bare points-wallet JSON from payload mode", async () => {
    const wallet = {
      micro_per_point: 1_000_000,
      wallets: { available: { free: 30_000_000 } },
    }
    server.use(
      http.get("https://qulink.cyou/api/points/wallets", () =>
        HttpResponse.json(wallet),
      ),
    )

    await expect(
      newApiFamilyRequests.payload(
        { ...request, baseUrl: "https://qulink.cyou" },
        { endpoint: "/api/points/wallets" },
      ),
    ).resolves.toEqual(wallet)
  })

  it("routes Qulink paid marketplace pricing through its public catalog API", async () => {
    server.use(
      http.get(
        "https://qulink.cyou/api/dist/marketplace/models",
        ({ request }) => {
          expect(new URL(request.url).search).toBe(
            "?mode=paid&page=1&page_size=5000",
          )
          return HttpResponse.json({ success: true, data: [] })
        },
      ),
    )

    await expect(
      newApiFamilyRequests.data(
        { ...request, baseUrl: "https://qulink.cyou" },
        {
          endpoint: "/api/marketplace/models?mode=paid&page=1&page_size=5000",
        },
      ),
    ).resolves.toEqual([])
  })

  it("sends the detected Qulink identity with Cookie-authenticated account reads", async () => {
    let observed: {
      userId: string | null
      authorization: string | null
      credentials: RequestCredentials
    } | null = null
    server.use(
      http.get("https://qulink.cyou/api/dist/user/self", ({ request }) => {
        observed = {
          userId: request.headers.get("New-API-User"),
          authorization: request.headers.get("Authorization"),
          credentials: request.credentials,
        }
        return HttpResponse.json({ success: true, data: { id: 42 } })
      }),
    )

    await expect(
      newApiFamilyRequests.data(
        {
          ...request,
          baseUrl: "https://qulink.cyou",
          auth: { authType: AuthTypeEnum.Cookie, userId: "42" },
        },
        { endpoint: "/api/user/self" },
      ),
    ).resolves.toEqual({ id: 42 })
    expect(observed).toEqual({
      userId: "42",
      authorization: null,
      credentials: "include",
    })
  })

  it("maps Qulink token create and item mutations to native routes", async () => {
    server.use(
      http.post("https://qulink.cyou/api/dist/token/create", () =>
        HttpResponse.json({ success: true }),
      ),
      http.put("https://qulink.cyou/api/dist/token/7", () =>
        HttpResponse.json({ success: true }),
      ),
      http.delete("https://qulink.cyou/api/dist/token/7", () =>
        HttpResponse.json({ success: true }),
      ),
    )
    const qulinkRequest = { ...request, baseUrl: "https://qulink.cyou" }

    await expect(
      newApiFamilyRequests.envelope(qulinkRequest, {
        endpoint: "/api/token/",
        options: { method: "POST", body: "{}" },
      }),
    ).resolves.toMatchObject({ success: true })
    await expect(
      newApiFamilyRequests.envelope(qulinkRequest, {
        endpoint: "/api/token/7",
        options: { method: "PUT", body: "{}" },
      }),
    ).resolves.toMatchObject({ success: true })
    await expect(
      newApiFamilyRequests.envelope(qulinkRequest, {
        endpoint: "/api/token/7",
        options: { method: "DELETE" },
      }),
    ).resolves.toMatchObject({ success: true })
  })

  it("allows ordinary FreeGG group lookups to recover expired credentials", async () => {
    const authorizations: (string | null)[] = []
    server.use(
      http.get("https://freegg.app/api/user/self", ({ request }) => {
        const authorization = request.headers.get("Authorization")
        authorizations.push(authorization)
        return authorization === "Bearer renewed"
          ? HttpResponse.json({ success: true, data: { group: "default" } })
          : HttpResponse.json(
              { success: false, message: "Expired" },
              { status: 401 },
            )
      }),
    )

    await expect(
      fetchCurrentUserGroup({
        ...request,
        baseUrl: "https://freegg.app",
        allowAccountCredentialRecovery: true,
      }),
    ).resolves.toBe("default")
    expect(authorizations).toEqual(["Bearer token", "Bearer renewed"])
  })

  it("keeps credential recovery out of an explicit FreeGG allowance request", async () => {
    let requestCount = 0
    server.use(
      http.get("https://freegg.app/api/user/self", () => {
        requestCount++
        return HttpResponse.json(
          { success: false, message: "Expired" },
          { status: 401 },
        )
      }),
    )

    await expect(
      triggerFreeggDailyAllowance({
        ...request,
        baseUrl: "https://freegg.app",
        allowAccountCredentialRecovery: true,
      }),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(requestCount).toBe(1)
  })

  it("owns New API authentication errors at the request seam", async () => {
    server.use(
      http.get(`${baseUrl}/api/user/self`, () =>
        HttpResponse.json(
          {
            success: false,
            code: "AUTH_SESSION_LIMIT",
            message: "Active session limit reached",
          },
          { status: 401 },
        ),
      ),
    )

    await expect(
      newApiFamilyRequests.data(request, { endpoint: "/api/user/self" }),
    ).rejects.toMatchObject({
      message: "Active session limit reached",
      statusCode: 401,
      code: API_ERROR_CODES.HTTP_401,
      upstreamCode: "AUTH_SESSION_LIMIT",
    })
  })

  it("keeps successful HTTP envelopes when the caller owns classification", async () => {
    server.use(
      http.post(`${baseUrl}/api/user/checkin`, () =>
        HttpResponse.json({ success: false, message: "Already checked in" }),
      ),
    )

    await expect(
      newApiFamilyRequests.envelope(request, {
        endpoint: "/api/user/checkin",
        options: { method: "POST" },
      }),
    ).resolves.toEqual({ success: false, message: "Already checked in" })
  })

  it("unwraps envelopes in payload mode", async () => {
    server.use(
      http.get(`${baseUrl}/api/pricing`, () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: { model: "example-model" },
        }),
      ),
    )

    await expect(
      newApiFamilyRequests.payload(request, { endpoint: "/api/pricing" }),
    ).resolves.toEqual({ model: "example-model" })
  })
})
