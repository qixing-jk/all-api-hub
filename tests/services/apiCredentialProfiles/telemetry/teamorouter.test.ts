import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { refreshApiCredentialProfileTelemetry } from "~/services/apiCredentialProfiles/telemetry"
import { queryTeamorouterUsage } from "~/services/apiCredentialProfiles/telemetry/teamorouter"

const { storageData } = vi.hoisted(() => ({ storageData: new Map() }))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    async set(key: string, value: unknown) {
      storageData.set(key, value)
    }
    async get(key: string) {
      return storageData.get(key)
    }
    async remove(key: string) {
      storageData.delete(key)
    }
  },
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

describe("TeamoRouter API credential telemetry", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 27, 14, 35, 20))
    storageData.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([false, true])(
    "keeps endpoint priority when reads settle in reverse order (all failed: %s)",
    async (allFailed) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "TeamoRouter",
        apiType: "openai-compatible",
        baseUrl: "https://api.teamorouter.com",
        apiKey: "sk-order-test",
      })
      const pending = new Map<
        string,
        { url: URL; resolve: (response: Response) => void }
      >()
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (input: RequestInfo | URL) =>
            new Promise<Response>((resolve) => {
              const url = new URL(String(input))
              pending.set(url.pathname, { url, resolve })
            }),
        ),
      )
      const result = queryTeamorouterUsage(profile).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      )
      await vi.waitFor(() => expect(pending.size).toBe(3))
      for (const endpoint of [
        "/v1/usage",
        "/v1/billing/costs",
        "/v1/billing/balance",
      ]) {
        const { url, resolve } = pending.get(endpoint)!
        resolve(
          !allFailed && endpoint === "/v1/billing/costs"
            ? json({
                start_time: Number(url.searchParams.get("start_time")),
                end_time: Number(url.searchParams.get("end_time")),
                total_amount: { value: "1.25000001", currency: "USD" },
              })
            : json(
                { error: { message: `Unavailable: ${endpoint}` } },
                endpoint === "/v1/billing/balance" ? 401 : 503,
              ),
        )
      }
      const settled = await result
      if (allFailed) {
        expect(settled).toMatchObject({
          error: {
            message: expect.stringContaining("401"),
            endpoint: "/v1/billing/balance",
          },
        })
      } else {
        expect(settled).toMatchObject({
          value: {
            endpoint: "/v1/billing/costs",
            data: { todayCostUsd: "1.25000001" },
            attempts: [
              { endpoint: "/v1/billing/balance" },
              { endpoint: expect.stringMatching(/^\/v1\/usage\?/) },
            ],
          },
        })
      }
    },
  )

  it("refreshes account balance and today's key usage using the native read-only APIs", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "TeamoRouter",
      apiType: "openai-compatible",
      baseUrl: "https://api.teamorouter.com",
      apiKey: "sk-test",
      requestHeaders: { "X-Test-Route": "test-route" },
      telemetryConfig: { mode: "auto" },
    })
    const requested: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input))
        requested.push(url.pathname)
        expect(url.origin).toBe("https://api.teamorouter.com")
        expect(init?.method ?? "GET").toBe("GET")
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer sk-test",
        )
        expect(new Headers(init?.headers).get("X-Test-Route")).toBe(
          "test-route",
        )
        if (url.pathname === "/v1/models")
          return json({ data: [{ id: "example-model" }] })
        if (url.pathname === "/v1/billing/balance")
          return json({ balance: { value: "12.34000001", currency: "USD" } })
        if (["/v1/billing/costs", "/v1/usage"].includes(url.pathname)) {
          const start = Number(url.searchParams.get("start_time"))
          const end = Number(url.searchParams.get("end_time"))
          if (!start || !end)
            return json(
              {
                error: {
                  message: "start_time must be a Unix timestamp in seconds",
                },
              },
              400,
            )
          expect(new Date(start * 1000)).toEqual(new Date(2026, 10, 27))
          expect(end * 1000).toBe(Date.now())
          const range = { start_time: start, end_time: end }
          return url.pathname === "/v1/billing/costs"
            ? json({
                ...range,
                total_amount: { value: "1.28000001", currency: "USD" },
                requests: 86,
              })
            : json({
                ...range,
                usage: {
                  input_tokens: 120000,
                  output_tokens: 30000,
                  cached_write_tokens: 10000,
                  cached_read_tokens: 80000,
                  total_tokens: 240000,
                },
                requests: 86,
              })
        }
        return json({}, 404)
      }),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(snapshot.health.status).toBe("healthy")
    expect(snapshot.source).toBe("teamorouterUsage")
    expect(snapshot.lastError).toBeUndefined()
    expect(snapshot.facts?.balanceSnapshot?.positions).toEqual([
      expect.objectContaining({
        role: "available",
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({ value: "12.34000001" }),
        cashClassification: "unknown",
        scope: expect.objectContaining({ keys: { kind: "unknown" } }),
      }),
    ])
    expect(snapshot.facts?.usage).toMatchObject({
      todayCost: {
        value: "1.28000001",
        unit: { kind: "money", currency: "USD" },
        source: { kind: "reported" },
        scope: { keys: { kind: "restricted", ids: [profile.id] } },
      },
      todayRequests: { value: 86 },
      todayTokens: { upload: 210000, download: 30000, total: 240000 },
    })
    expect(snapshot.facts?.models?.count).toBe(1)
    expect(requested.sort()).toEqual([
      "/v1/billing/balance",
      "/v1/billing/costs",
      "/v1/models",
      "/v1/usage",
    ])
    expect(
      (await apiCredentialProfilesStorage.getProfileById(profile.id))
        ?.telemetrySnapshot,
    ).toEqual(snapshot)
  })

  it("retains successful reads when billing fails and recovers on the next refresh", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "TeamoRouter",
      apiType: "openai-compatible",
      baseUrl: "https://api.teamorouter.com/v1",
      apiKey: "sk-test",
    })
    let failCosts = true
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        if (url.pathname === "/v1/models")
          return json({ data: [{ id: "example-model" }] })
        if (url.pathname === "/v1/billing/balance")
          return json({ balance: { value: "0", currency: "USD" } })
        const range = Object.fromEntries(
          [...url.searchParams].map(([key, value]) => [key, Number(value)]),
        )
        if (url.pathname === "/v1/billing/costs")
          return failCosts
            ? json({ error: { message: "Unavailable" } }, 503)
            : json({
                ...range,
                total_amount: { value: "0", currency: "USD" },
                requests: 0,
              })
        if (url.pathname === "/v1/usage")
          return json({
            ...range,
            usage: {
              input_tokens: 0,
              output_tokens: 0,
              cached_write_tokens: 0,
              cached_read_tokens: 0,
              total_tokens: 0,
            },
            requests: 0,
          })
        return json({}, 404)
      }),
    )
    const failed = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(failed.health.status).toBe("warning")
    expect(failed.facts?.balanceSnapshot?.positions[0]?.amount).toMatchObject({
      value: "0",
      status: "known",
    })
    expect(failed.facts?.usage?.todayTokens?.total).toBe(0)
    expect(failed.facts?.usage?.todayCost).toBeUndefined()
    expect(failed.attempts).toContainEqual(
      expect.objectContaining({
        status: "error",
        endpoint: expect.stringContaining("/v1/billing/costs"),
      }),
    )
    failCosts = false
    const recovered = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(recovered.health.status).toBe("healthy")
    expect(recovered.lastError).toBeUndefined()
    expect(recovered.facts?.usage?.todayCost?.value).toBe("0")
  })

  it.each([
    [
      "invalid balance",
      "/v1/billing/balance",
      { balance: { value: "", currency: "USD" } },
    ],
    [
      "wrong currency",
      "/v1/billing/balance",
      { balance: { value: "20", currency: "CNY" } },
    ],
    ["non-object wallet", "/v1/billing/balance", null],
    [
      "different billing window",
      "/v1/billing/costs",
      {
        start_time: 1,
        end_time: 2,
        total_amount: { value: "99", currency: "USD" },
      },
    ],
    ["missing token counters", "/v1/usage", { usage: {}, requests: 0 }],
    ["missing usage record", "/v1/usage", { usage: null, requests: 0 }],
  ])(
    "does not fabricate data for %s",
    async (_name, failedEndpoint, invalidBody) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "TeamoRouter",
        apiType: "openai-compatible",
        baseUrl: "https://teamorouter.cn",
        apiKey: "sk-test",
      })
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = new URL(String(input))
          const range = Object.fromEntries(
            [...url.searchParams].map(([key, value]) => [key, Number(value)]),
          )
          if (url.pathname === failedEndpoint)
            return json(
              invalidBody === null ? null : { ...range, ...invalidBody },
            )
          if (url.pathname === "/v1/models")
            return json({ data: [{ id: "example-model" }] })
          if (url.pathname === "/v1/billing/balance")
            return json({ balance: { value: "5", currency: "USD" } })
          if (url.pathname === "/v1/billing/costs")
            return json({
              ...range,
              total_amount: { value: "0", currency: "USD" },
            })
          if (url.pathname === "/v1/usage")
            return json({
              ...range,
              usage: {
                input_tokens: 0,
                output_tokens: 0,
                cached_write_tokens: 0,
                cached_read_tokens: 0,
                total_tokens: 0,
              },
              requests: 0,
            })
          return json({}, 404)
        }),
      )
      const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
      expect(snapshot.health.status).toBe("warning")
      expect(snapshot.attempts).toContainEqual(
        expect.objectContaining({ endpoint: failedEndpoint, status: "error" }),
      )
      if (failedEndpoint === "/v1/billing/balance")
        expect(snapshot.facts?.balanceSnapshot).toBeUndefined()
      if (failedEndpoint === "/v1/billing/costs")
        expect(snapshot.facts?.usage?.todayCost).toBeUndefined()
      if (failedEndpoint === "/v1/usage")
        expect(snapshot.facts?.usage?.todayTokens).toBeUndefined()
    },
  )

  it("reports rejected credentials without probing unrelated protocols", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "TeamoRouter",
      apiType: "openai-compatible",
      baseUrl: "https://teamorouter.com",
      apiKey: "sk-expired",
    })
    const requested: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        requested.push(new URL(String(input)).pathname)
        return json({ error: { message: "Invalid API key" } }, 401)
      }),
    )
    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(snapshot.health.status).toBe("warning")
    expect(snapshot.lastError).toBe("Invalid API key")
    expect(snapshot.facts?.balanceSnapshot).toBeUndefined()
    expect(requested.sort()).toEqual([
      "/v1/billing/balance",
      "/v1/billing/costs",
      "/v1/models",
      "/v1/usage",
    ])
  })

  it("removes an entire overlapping header secret from persisted telemetry failures", async () => {
    const apiKey = "sk-example"
    const routingSecret = `${apiKey}-private-routing-suffix`
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "TeamoRouter",
      apiType: "openai-compatible",
      baseUrl: "https://teamorouter.com",
      apiKey,
      requestHeaders: { "X-Test-Route": routingSecret },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const pathname = new URL(String(input)).pathname
        if (pathname === "/v1/models") return json({ data: [{ id: "test" }] })
        if (pathname === "/v1/billing/balance")
          return json({ balance: { value: "5", currency: "USD" } })
        throw new Error(`Routing rejected: ${routingSecret}`)
      }),
    )
    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(snapshot.attempts).toContainEqual(
      expect.objectContaining({
        endpoint: expect.stringMatching(/^\/v1\/billing\/costs\?/),
        message: expect.stringContaining("Routing rejected: [REDACTED]"),
      }),
    )
    expect(JSON.stringify(snapshot)).not.toContain("private-routing-suffix")
  })
  it.each(["{}", ""])(
    "keeps the longest cooldown when every read fails with body %j",
    async (body) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "TeamoRouter",
        apiType: "openai-compatible",
        baseUrl: "https://teamorouter.com",
        apiKey: "sk-example",
      })
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async (input: RequestInfo | URL) =>
            new Response(body, {
              status: 503,
              headers: {
                "content-type": "application/json",
                "retry-after": String(input).includes("costs") ? "7200" : "60",
              },
            }),
        ),
      )
      const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
      expect(snapshot.attempts).toContainEqual(
        expect.objectContaining({ retryAfterMs: 7200000 }),
      )
    },
  )
})
