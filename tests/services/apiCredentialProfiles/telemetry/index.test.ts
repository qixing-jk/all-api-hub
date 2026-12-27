import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildAllowanceSignals } from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { refreshApiCredentialProfileTelemetry } from "~/services/apiCredentialProfiles/telemetry"
import {
  apiCredentialTelemetryBackoff,
  scheduledContext,
} from "~/services/apiCredentialProfiles/telemetryRefreshBackoff"
import { credentialTelemetryScheduler } from "~/services/apiCredentialProfiles/telemetryScheduler"
import * as headerTransport from "~/services/apiTransport/headerOverrides"
import * as notifications from "~/services/notifications/taskNotificationService"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { SiteHealthStatus } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"

const { fetchApiCredentialModelIdsMock, storageData } = vi.hoisted(() => ({
  fetchApiCredentialModelIdsMock: vi.fn(),
  storageData: new Map<string, any>(),
}))

vi.mock("@plasmohq/storage", () => {
  class Storage {
    async set(key: string, value: any) {
      storageData.set(key, value)
    }

    async get(key: string) {
      return storageData.get(key)
    }

    async remove(key: string) {
      storageData.delete(key)
    }
  }

  return { Storage }
})

vi.mock("~/services/apiCredentialProfiles/modelCatalog", () => ({
  fetchApiCredentialModelIds: (...args: any[]) =>
    fetchApiCredentialModelIdsMock(...args),
}))

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function knownAmount(value: string) {
  return expect.objectContaining({
    status: OBSERVATION_STATUSES.Known,
    value,
    observedAt: Date.now(),
  })
}

/** Compare the wire header regardless of the transport's HeadersInit shape. */
function authorizationHeader(expected: string | null) {
  return {
    asymmetricMatch: (actual: HeadersInit) =>
      new Headers(actual).get("authorization") === expected,
    toString: () => "authorizationHeader",
  }
}

describe("api credential profile telemetry", () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-04-19T00:00:00.000Z"))
    storageData.clear()
    fetchApiCredentialModelIdsMock.mockResolvedValue(["gpt-4o", "o3"])
    await apiCredentialProfilesStorage.clearAllData()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("refreshes PM-Plan models without probing incompatible key usage endpoints", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "PM-Plan",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://plan.pmcat.top",
      apiKey: "sk-pm-example",
    })
    await apiCredentialProfilesStorage.updateTelemetrySnapshot(profile.id, {
      schemaVersion: 2,
      health: { status: SiteHealthStatus.Warning },
      lastSyncTime: Date.now() - 1_000,
      lastError:
        "响应 content type mismatch: expected JSON but got text/html; charset=utf-8",
      attempts: [],
    })
    const fetchMock = vi.fn(
      async () =>
        new Response("<html>PM-Plan</html>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(snapshot.lastError).toBeUndefined()
    expect(snapshot.health.status).toBe(SiteHealthStatus.Healthy)
    expect(snapshot.facts).toEqual({
      models: { count: 2, preview: ["gpt-4o", "o3"] },
    })
    expect(snapshot.attempts).toEqual([
      expect.objectContaining({ source: "models", status: "success" }),
    ])
    const saved = await apiCredentialProfilesStorage.getProfileById(profile.id)
    expect(saved?.telemetrySnapshot).toEqual(snapshot)
    expect(saved?.apiKey).toBe(profile.apiKey)
  })

  it.each(["failure", "empty"])(
    "retains PM-Plan model %s feedback without usage fallbacks",
    async (outcome) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "PM-Plan",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://plan.pmcat.top/v1",
        apiKey: "sk-pm-example",
      })
      if (outcome === "failure")
        fetchApiCredentialModelIdsMock.mockRejectedValueOnce(
          new Error("Models unauthorized"),
        )
      else fetchApiCredentialModelIdsMock.mockResolvedValueOnce([])
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)

      const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

      expect(fetchMock).not.toHaveBeenCalled()
      expect(snapshot.health.status).toBe(SiteHealthStatus.Warning)
      expect(snapshot.lastError).toBe(
        outcome === "failure" ? "Models unauthorized" : undefined,
      )
      expect(snapshot.attempts).toEqual([
        expect.objectContaining({
          source: "models",
          status: outcome === "failure" ? "error" : "unsupported",
        }),
      ])
    },
  )

  it("refreshes DeepSeek balance telemetry with provider currency facts", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "DeepSeek",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-deepseek",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/user/balance")) {
        return jsonResponse({
          is_available: true,
          balance_infos: [
            {
              currency: "CNY",
              total_balance: "12.34",
              granted_balance: "2.00",
              topped_up_balance: "10.34",
            },
          ],
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.deepseek.com/user/balance",
      expect.objectContaining({
        method: "GET",
        headers: authorizationHeader("Bearer sk-deepseek"),
      }),
    )
    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "deepSeekBalance",
        facts: expect.objectContaining({
          balanceSnapshot: expect.objectContaining({
            schemaVersion: 2,
            subject: { kind: "credential", profileId: profile.id },
            capturedAt: Date.now(),
            positions: [
              expect.objectContaining({
                id: "available:CNY",
                asset: { kind: "currency", code: "CNY" },
                amount: knownAmount("12.34"),
                cashClassification: "unknown",
                scope: expect.objectContaining({
                  subject: { kind: "credential", profileId: profile.id },
                  authority: "https://api.deepseek.com",
                }),
              }),
              expect.objectContaining({
                parentId: "available:CNY",
                relation: "component",
                funding: "granted",
                cashClassification: "not-cash",
                amount: knownAmount("2"),
              }),
              expect.objectContaining({
                parentId: "available:CNY",
                relation: "component",
                funding: "purchased",
                cashClassification: "unknown",
                amount: knownAmount("10.34"),
              }),
            ],
          }),
        }),
      }),
    )
  })

  it("marks an unavailable DeepSeek account as a warning", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Unavailable DeepSeek",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-deepseek-unavailable",
      telemetryConfig: { mode: "deepSeekBalance" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/user/balance")) {
        return jsonResponse({ is_available: false, balance_infos: [] })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        health: {
          status: SiteHealthStatus.Warning,
          reason: "insufficient-balance",
        },
        source: "deepSeekBalance",
        facts: expect.objectContaining({
          balanceSnapshot: expect.objectContaining({
            schemaVersion: 2,
            subject: { kind: "credential", profileId: profile.id },
            positions: [],
          }),
        }),
      }),
    )
  })

  it("rejects a malformed DeepSeek balance response instead of inventing zero", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Malformed DeepSeek",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-deepseek-malformed",
      telemetryConfig: { mode: "deepSeekBalance" },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ is_available: false })),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBeUndefined()
    expect(snapshot.facts?.balanceSnapshot).toBeUndefined()
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "deepSeekBalance",
          status: "unsupported",
        }),
      ]),
    )
  })

  it("auto-detects OpenCode Go usage and converts provider used-percent to remaining quota", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "OpenCode Go",
      apiType: API_TYPES.ANTHROPIC,
      baseUrl: "https://opencode.ai/zen/go",
      apiKey: "sk-opencode-go",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/zen/go/v1/usage")) {
        return jsonResponse({
          usage: {
            rolling: {
              status: "ok",
              percent: 25,
              resetsAt: "2026-04-19T05:00:00.000Z",
            },
            weekly: { status: "ok", percent: 40, resetsAt: "invalid" },
            monthly: { status: "ok", percent: 0 },
          },
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://opencode.ai/zen/go/v1/usage",
      expect.objectContaining({
        method: "GET",
        headers: authorizationHeader("Bearer sk-opencode-go"),
      }),
    )
    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "openCodeGoUsage",
        facts: expect.objectContaining({
          quota: {
            windows: [
              expect.objectContaining({
                type: "fiveHour",
                unit: { kind: "percent" },
                remainingPercent: 75,
                resetTime: new Date("2026-04-19T05:00:00.000Z").getTime(),
              }),
              expect.objectContaining({
                type: "weekly",
                unit: { kind: "percent" },
                remainingPercent: 60,
              }),
              expect.objectContaining({
                type: "monthly",
                unit: { kind: "percent" },
                remainingPercent: 100,
              }),
            ],
          },
        }),
      }),
    )
    // The weekly fixture's invalid resetsAt must not leak through as a
    // garbage resetTime on that window.
    const weeklyWindow = snapshot.facts?.quota?.windows?.find(
      (window) => window.type === "weekly",
    )
    expect(weeklyWindow?.resetTime).toBeUndefined()
  })

  it("ignores OpenCode windows whose provider status is not ok", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "OpenCode stale",
      apiType: API_TYPES.ANTHROPIC,
      baseUrl: "https://opencode.ai/zen/go",
      apiKey: "sk-opencode-stale",
      telemetryConfig: { mode: "openCodeGoUsage" },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          usage: {
            rolling: { status: "error", percent: 1 },
            weekly: { status: "ok", percent: 20 },
          },
        }),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.facts?.quota?.windows).toEqual([
      expect.objectContaining({ type: "weekly", remainingPercent: 80 }),
    ])
  })

  it("does not treat an incompatible OpenCode usage payload as quota data", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Invalid OpenCode",
      apiType: API_TYPES.ANTHROPIC,
      baseUrl: "https://opencode.ai/zen/go",
      apiKey: "sk-opencode-invalid",
      telemetryConfig: { mode: "openCodeGoUsage" },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          usage: {
            rolling: { status: "ok", percent: 125 },
            weekly: { status: "ok", percent: "unknown" },
            monthly: { status: "ok" },
          },
        }),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBeUndefined()
    expect(snapshot.facts?.quota).toBeUndefined()
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "openCodeGoUsage",
          status: "unsupported",
          message: "No usage fields returned",
        }),
      ]),
    )
  })

  it("auto-detects GLM and normalizes five-hour and weekly quota windows", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "GLM",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://open.bigmodel.cn",
      apiKey: "glm.example-key",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/api/monitor/usage/quota/limit")) {
        return jsonResponse({
          success: true,
          data: {
            level: "pro",
            limits: [
              {
                type: "TOKENS_LIMIT",
                unit: 3,
                number: 5,
                percentage: 25,
                nextResetTime: 1776556800000,
              },
              {
                type: "CREDIT_LIMIT",
                unit: 6,
                number: 1,
                usage: 10000,
                currentValue: 2500,
                remaining: 7500,
              },
              {
                type: "TIME_LIMIT",
                percentage: 10,
                usage: 100,
                currentValue: 10,
                nextResetTime: 1779235200000,
              },
            ],
          },
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "glmQuota",
        facts: expect.objectContaining({
          quota: {
            membershipLevel: "pro",
            windows: [
              expect.objectContaining({
                type: "fiveHour",
                remainingPercent: 75,
                unit: { kind: "percent" },
              }),
              expect.objectContaining({
                type: "weekly",
                remainingPercent: 75,
                used: 2500,
                limit: 10000,
                remaining: 7500,
                unit: {
                  kind: "quota",
                  code: "glm-credit",
                  label: "GLM credits",
                },
              }),
              expect.objectContaining({
                type: "monthly",
                remainingPercent: 90,
                used: 10,
                limit: 100,
                remaining: 90,
                unit: {
                  kind: "quota",
                  code: "glm-credit",
                  label: "GLM credits",
                },
              }),
            ],
          },
        }),
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      "https://open.bigmodel.cn/api/monitor/usage/quota/limit",
      expect.objectContaining({
        headers: authorizationHeader("glm.example-key"),
      }),
    )
  })

  it("auto-detects the international GLM quota endpoint", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "GLM International",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.z.ai/api/coding/paas/v4",
      apiKey: "zai.example-key",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/api/monitor/usage/quota/limit")) {
        return jsonResponse({
          success: true,
          data: {
            level: "pro",
            limits: [
              {
                type: "TOKENS_LIMIT",
                unit: 3,
                number: 5,
                percentage: 20,
              },
            ],
          },
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBe("glmQuota")
    expect(snapshot.facts?.quota?.windows).toEqual([
      expect.objectContaining({ type: "fiveHour", remainingPercent: 80 }),
    ])
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.z.ai/api/monitor/usage/quota/limit",
      expect.objectContaining({
        headers: authorizationHeader("zai.example-key"),
      }),
    )
  })

  it("does not treat a general Z.AI API endpoint as a Coding Plan", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Z.AI General API",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.z.ai/api/paas/v4",
      apiKey: "zai-general-key",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).not.toBe("glmQuota")
    expect(fetchMock).not.toHaveBeenCalledWith(
      "https://api.z.ai/api/monitor/usage/quota/limit",
      expect.anything(),
    )
  })

  it("refreshes Kimi quota windows and an enabled booster balance", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Kimi",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.kimi.com/coding/v1",
      apiKey: "kimi.example-key",
      telemetryConfig: { mode: "kimiQuota" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/coding/v1/usages")) {
        return jsonResponse({
          usage: {
            limit: "1000",
            used: "200",
            remaining: "800",
            resetTime: "2026-05-01T00:00:00.000Z",
          },
          limits: [
            {
              window: { duration: 300 },
              detail: {
                limit: "500",
                used: "125",
                remaining: "375",
                resetTime: "2026-04-20T00:00:00.000Z",
              },
            },
          ],
          totalQuota: { limit: "1500", remaining: "1175" },
          user: { membership: { level: "LEVEL_PRO" } },
          boosterWallet: {
            status: "STATUS_ACTIVE",
            balance: { amountLeft: "315250700" },
          },
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "kimiQuota",
        facts: expect.objectContaining({
          balanceSnapshot: expect.objectContaining({
            subject: { kind: "credential", profileId: profile.id },
            positions: [
              expect.objectContaining({
                asset: { kind: "currency", code: "CNY" },
                amount: knownAmount("3.152507"),
                cashClassification: "unknown",
              }),
            ],
          }),
          quota: {
            membershipLevel: "LEVEL_PRO",
            windows: [
              expect.objectContaining({
                type: "weekly",
                remainingPercent: 80,
                remaining: 800,
              }),
              expect.objectContaining({
                type: "fiveHour",
                remainingPercent: 75,
                remaining: 375,
              }),
              expect.objectContaining({
                type: "total",
                remainingPercent: 78.33333333333333,
                remaining: 1175,
              }),
            ],
          },
        }),
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.kimi.com/coding/v1/usages",
      expect.objectContaining({
        headers: authorizationHeader("Bearer kimi.example-key"),
      }),
    )
  })

  it("auto-detects Kimi CN Open Platform balance telemetry", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Kimi Open Platform",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.moonshot.cn",
      apiKey: "sk-moonshot-cn",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/v1/users/me/balance")) {
        return jsonResponse({
          code: 0,
          data: {
            available_balance: 49.58894,
            voucher_balance: 46.58893,
            cash_balance: 3.00001,
          },
          scode: "0x0",
          status: true,
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "kimiOpenPlatformBalance",
        facts: expect.objectContaining({
          balanceSnapshot: expect.objectContaining({
            subject: { kind: "credential", profileId: profile.id },
            positions: expect.arrayContaining([
              expect.objectContaining({
                id: "available",
                asset: { kind: "currency", code: "CNY" },
                amount: knownAmount("49.58894"),
                cashClassification: "unknown",
              }),
              expect.objectContaining({
                parentId: "available",
                relation: "component",
                funding: "unknown",
                instrument: "voucher",
                cashClassification: "not-cash",
                amount: knownAmount("46.58893"),
              }),
              expect.objectContaining({
                parentId: "available",
                relation: "component",
                funding: "unknown",
                cashClassification: "reported-cash",
                amount: knownAmount("3.00001"),
              }),
            ]),
          }),
        }),
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.moonshot.cn/v1/users/me/balance",
      expect.objectContaining({
        headers: authorizationHeader("Bearer sk-moonshot-cn"),
      }),
    )
  })

  it("auto-detects Kimi international Open Platform balance in USD", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Kimi Open Platform International",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.moonshot.ai",
      apiKey: "sk-moonshot-intl",
      telemetryConfig: { mode: "auto" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/v1/users/me/balance")) {
        return jsonResponse({
          code: 0,
          data: {
            available_balance: 4.25,
            voucher_balance: 1.25,
            cash_balance: 3,
          },
          status: true,
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.facts?.balanceSnapshot?.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "available",
          asset: { kind: "currency", code: "USD" },
          amount: knownAmount("4.25"),
          cashClassification: "unknown",
        }),
        expect.objectContaining({
          parentId: "available",
          relation: "component",
          funding: "unknown",
          instrument: "voucher",
          cashClassification: "not-cash",
          amount: knownAmount("1.25"),
        }),
        expect.objectContaining({
          parentId: "available",
          relation: "component",
          funding: "unknown",
          cashClassification: "reported-cash",
          amount: knownAmount("3"),
        }),
      ]),
    )
    expect(snapshot.facts?.balanceSnapshot?.positions).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.moonshot.ai/v1/users/me/balance",
      expect.objectContaining({
        headers: authorizationHeader("Bearer sk-moonshot-intl"),
      }),
    )
  })

  it("rejects Kimi Open Platform balances without a successful envelope", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Kimi invalid balance",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.moonshot.cn",
      apiKey: "sk-moonshot-invalid",
      telemetryConfig: { mode: "kimiOpenPlatformBalance" },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 1001,
          data: { available_balance: 99 },
          status: false,
        }),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBeUndefined()
    expect(snapshot.facts?.balanceSnapshot).toBeUndefined()
  })

  it("keeps every DeepSeek currency balance in provider order", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "DeepSeek USD",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-deepseek-usd",
      telemetryConfig: { mode: "deepSeekBalance" },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/user/balance")) {
        return jsonResponse({
          is_available: true,
          balance_infos: [
            {
              currency: "CNY",
              total_balance: "0",
              granted_balance: "0",
              topped_up_balance: "0",
            },
            {
              currency: "USD",
              total_balance: "10.50",
              granted_balance: "1.50",
              topped_up_balance: "9.00",
            },
          ],
        })
      }
      return jsonResponse({ data: [] })
    })
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.facts?.balanceSnapshot?.positions).toEqual([
      expect.objectContaining({
        id: "available:CNY",
        amount: knownAmount("0"),
        asset: { kind: "currency", code: "CNY" },
      }),
      expect.objectContaining({
        parentId: "available:CNY",
        relation: "component",
        funding: "granted",
        amount: knownAmount("0"),
      }),
      expect.objectContaining({
        parentId: "available:CNY",
        relation: "component",
        funding: "purchased",
        amount: knownAmount("0"),
      }),
      expect.objectContaining({
        id: "available:USD",
        amount: knownAmount("10.5"),
        asset: { kind: "currency", code: "USD" },
      }),
      expect.objectContaining({
        parentId: "available:USD",
        relation: "component",
        funding: "granted",
        amount: knownAmount("1.5"),
      }),
      expect.objectContaining({
        parentId: "available:USD",
        relation: "component",
        funding: "purchased",
        amount: knownAmount("9"),
      }),
    ])
  })

  it("captures the new-api account wallet when the token exposes it", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI User Quota",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi-userquota.example.com",
      apiKey: "sk-newapi-userquota",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })

    // new-api returns user_quota only when the token sets
    // allow_user_quota_query; its total_available is the account wallet that
    // funds requests behind the token's own quota.
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        code: true,
        message: "ok",
        data: {
          object: "token_usage",
          total_granted: 1000000,
          total_used: 250000,
          total_available: 750000,
          unlimited_quota: false,
          expires_at: -1,
          user_quota: {
            total_available: 400000,
            total_used: 600000,
          },
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.facts?.budgets?.[0]).toMatchObject({
      limit: knownAmount("2"),
      remaining: knownAmount("1.5"),
    })
    const stored = await apiCredentialProfilesStorage.getProfileById(profile.id)
    expect(
      stored?.telemetrySnapshot?.facts?.usage?.userAvailable,
    ).toMatchObject({
      value: "0.8",
      unit: { kind: "money", currency: "USD" },
    })
  })

  it("refreshes NewAPI token telemetry and persists a healthy snapshot", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        success: true,
        message: "",
        data: {
          total_granted: 5000000,
          total_used: 1250000,
          total_available: 3750000,
          expires_at: 1776556800,
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://newapi.example.com/api/usage/token/",
      expect.objectContaining({
        method: "GET",
        headers: authorizationHeader("Bearer sk-newapi"),
      }),
    )
    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "newApiTokenUsage",
        facts: expect.objectContaining({
          models: { count: 2, preview: ["gpt-4o", "o3"] },
          budgets: [
            expect.objectContaining({
              asset: {
                kind: "currency",
                code: "USD",
              },
              scope: expect.objectContaining({
                authority: "https://newapi.example.com",
                subject: { kind: "credential", profileId: profile.id },
                keys: { kind: "restricted", ids: [profile.id] },
              }),
              limitState: "finite",
              limit: knownAmount("10"),
              used: knownAmount("2.5"),
              remaining: knownAmount("7.5"),
            }),
          ],
          usage: {
            expiresAt: 1776556800000,
          },
        }),
      }),
    )

    await expect(
      apiCredentialProfilesStorage.getProfileById(profile.id),
    ).resolves.toEqual(
      expect.objectContaining({
        telemetrySnapshot: expect.objectContaining({
          facts: expect.objectContaining({
            budgets: [
              expect.objectContaining({
                remaining: knownAmount("7.5"),
                used: knownAmount("2.5"),
                limit: knownAmount("10"),
              }),
            ],
          }),
        }),
      }),
    )
  })

  it("treats NewAPI unlimited token quota as unlimited instead of negative balance", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI Unlimited",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi-unlimited.example.com",
      apiKey: "sk-newapi-unlimited",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        code: true,
        message: "ok",
        data: {
          expires_at: 0,
          model_limits: {},
          model_limits_enabled: false,
          name: "test",
          object: "token_usage",
          total_available: -940656,
          total_granted: -1,
          total_used: 940655,
          unlimited_quota: true,
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        health: { status: SiteHealthStatus.Healthy },
        source: "newApiTokenUsage",
        facts: expect.objectContaining({
          budgets: [
            expect.objectContaining({
              asset: expect.objectContaining({
                kind: "currency",
                code: "USD",
              }),
              limitState: "unlimited",
              limit: expect.objectContaining({ status: "unknown" }),
              used: knownAmount("1.88131"),
              remaining: expect.objectContaining({ status: "unknown" }),
            }),
          ],
          usage: {
            unlimited: true,
          },
        }),
      }),
    )
    expect(snapshot.facts?.usage?.totalGranted).toBeUndefined()
    expect(snapshot.facts?.usage?.totalAvailable).toBeUndefined()
    expect(snapshot.facts?.budgets?.[0]?.limit).not.toHaveProperty("value")
    expect(snapshot.facts?.budgets?.[0]?.remaining).not.toHaveProperty("value")

    await expect(
      apiCredentialProfilesStorage.getProfileById(profile.id),
    ).resolves.toEqual(
      expect.objectContaining({
        telemetrySnapshot: expect.objectContaining({
          facts: expect.objectContaining({
            budgets: [
              expect.objectContaining({
                limitState: "unlimited",
                used: knownAmount("1.88131"),
                remaining: expect.objectContaining({ status: "unknown" }),
              }),
            ],
            usage: expect.objectContaining({
              unlimited: true,
            }),
          }),
        }),
      }),
    )
  })

  it("preserves signed overdrawn NewAPI quota in the credential budget", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI Overdrawn",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi-overdrawn.example.com",
      apiKey: "sk-newapi-overdrawn",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        success: true,
        message: "",
        data: {
          total_granted: 1000000,
          total_used: 1250000,
          total_available: -250000,
          unlimited_quota: false,
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        source: "newApiTokenUsage",
        facts: expect.objectContaining({
          budgets: [
            expect.objectContaining({
              limitState: "finite",
              remaining: knownAmount("-0.5"),
              limit: knownAmount("2"),
              used: knownAmount("2.5"),
            }),
          ],
        }),
      }),
    )
    expect(snapshot.facts?.usage?.unlimited).toBeUndefined()
  })

  it("falls through auto presets after unsupported usage endpoint responses", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Auto",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://auto.example.com",
      apiKey: "sk-auto",
    })
    fetchApiCredentialModelIdsMock.mockRejectedValue(new Error("models failed"))

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<!doctype html><title>Not found</title>", {
          status: 404,
          headers: { "content-type": "text/html" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          balance: 12,
          usage: { today: { requests: 3, cost: 1.25, tokens: 4000 } },
        }),
      )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBe("sub2apiUsage")
    expect(snapshot.facts?.balanceSnapshot?.positions).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({
          status: "known",
          value: "12",
          observedAt: Date.now(),
          source: expect.objectContaining({
            kind: "reported",
            adapter: "sub2apiUsage",
          }),
        }),
        cashClassification: "unknown",
      }),
    ])
    expect(snapshot.facts?.usage?.todayCost).toEqual(
      expect.objectContaining({
        value: "1.25",
        unit: { kind: "money", currency: "USD", decimalPlaces: 2 },
      }),
    )
    expect(snapshot.facts?.usage?.todayRequests).toEqual(
      expect.objectContaining({ value: 3 }),
    )
    expect(snapshot.facts?.usage?.todayTokens).toEqual(
      expect.objectContaining({ total: 4000 }),
    )
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "newApiTokenUsage",
          status: "unsupported",
        }),
        expect.objectContaining({
          source: "sub2apiUsage",
          status: "success",
        }),
      ]),
    )
  })

  it("prefers NewAPI token telemetry before OpenAI billing in auto mode", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI Auto",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi-auto.example.com",
      apiKey: "sk-newapi-auto",
    })

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        success: true,
        message: "",
        data: {
          total_granted: 5000000,
          total_used: 1250000,
          total_available: 3750000,
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      "https://newapi-auto.example.com/api/usage/token/",
      expect.objectContaining({
        method: "GET",
        headers: authorizationHeader("Bearer sk-newapi-auto"),
      }),
    )
    expect(snapshot.source).toBe("newApiTokenUsage")
    expect(snapshot.facts?.budgets).toEqual([
      expect.objectContaining({
        remaining: knownAmount("7.5"),
        used: knownAmount("2.5"),
        limit: knownAmount("10"),
      }),
    ])
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "newApiTokenUsage",
          status: "success",
        }),
      ]),
    )
  })

  it("preserves total usage when huge OpenAI billing hard limits are sentinel values", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Gateway",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://gateway.example.com",
      apiKey: "sk-gateway",
      telemetryConfig: { mode: "openaiBilling" },
    })

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          object: "billing_subscription",
          has_payment_method: true,
          soft_limit_usd: 100000000,
          hard_limit_usd: 100000000,
          system_hard_limit_usd: 100000000,
          access_until: 0,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          object: "list",
          total_usage: 188.131,
        }),
      )
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.source).toBe("openaiBilling")
    expect(snapshot.facts?.balanceSnapshot).toBeUndefined()
    expect(snapshot.facts?.usage?.totalGranted).toBeUndefined()
    expect(snapshot.facts?.budgets).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        limitState: "unknown",
        used: knownAmount("1.88131"),
        limit: expect.objectContaining({ status: "unknown" }),
        remaining: expect.objectContaining({ status: "unknown" }),
      }),
    ])
    expect(snapshot.facts?.budgets?.[0]?.limit).not.toHaveProperty("value")
    expect(snapshot.facts?.budgets?.[0]?.remaining).not.toHaveProperty("value")
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "openaiBilling",
          status: "success",
        }),
      ]),
    )
  })

  it("skips credentialed network calls when telemetry is disabled", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Disabled",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://disabled.example.com",
      apiKey: "sk-disabled",
      telemetryConfig: { mode: "disabled" },
    })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchApiCredentialModelIdsMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(snapshot).toEqual(
      expect.objectContaining({
        attempts: [],
        health: { status: SiteHealthStatus.Warning },
      }),
    )
  })

  it("accepts custom total-only telemetry as a successful refresh", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Totals",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-total.example.com",
      apiKey: "sk-custom-total",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "/usage/totals",
          jsonPaths: {
            expiresAt: "data.expiresAt",
            totalUsedUsd: "data.total.used",
          },
        },
      },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          data: {
            expiresAt: 1776556800,
            total: { used: 8.75 },
          },
        }),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot).toEqual(
      expect.objectContaining({
        source: "customReadOnlyEndpoint",
        facts: expect.objectContaining({
          usage: {
            expiresAt: 1776556800000,
            totalUsed: expect.objectContaining({
              value: "8.75",
              unit: { kind: "unknown" },
              source: expect.objectContaining({ kind: "reported" }),
            }),
          },
        }),
      }),
    )
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          endpoint: "/usage/totals",
          source: "customReadOnlyEndpoint",
          status: "success",
        }),
      ]),
    )
  })

  it("resolves root-relative custom telemetry endpoints from the profile origin", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Subpath",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-subpath.example.com/api/agents",
      apiKey: "sk-custom-subpath",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "/api/telemetry/usage",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })
    const fetchMock = vi.fn(async () => jsonResponse({ balance: 6.25 }))
    vi.stubGlobal("fetch", fetchMock)

    await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://custom-subpath.example.com/api/telemetry/usage",
      expect.objectContaining({
        headers: authorizationHeader("Bearer sk-custom-subpath"),
      }),
    )
  })

  it("uses a dedicated bearer token for a cross-origin custom telemetry URL", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Bearer",
      requestHeaders: { "x-private": "profile-only" },
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-bearer.example.com/api/agents",
      apiKey: "sk-custom-bearer",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint:
            "https://telemetry.example.com/api/telemetry/usage?period=today",
          bearerToken: "dedicated-telemetry-token",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })
    const fetchMock = vi.fn(async () => jsonResponse({ balance: 7.5 }))
    vi.stubGlobal("fetch", fetchMock)

    await refreshApiCredentialProfileTelemetry(profile.id)

    const requestHeaders = new Headers(
      (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>)[0]?.[1]
        ?.headers,
    )
    expect(requestHeaders.get("x-private")).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://telemetry.example.com/api/telemetry/usage?period=today",
      expect.objectContaining({
        headers: authorizationHeader("Bearer dedicated-telemetry-token"),
      }),
    )
  })

  it("omits authentication for a cross-origin custom telemetry URL when no dedicated token is set", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Cross-Origin Anonymous",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.example.com/v1/models",
      apiKey: "sk-cross-origin-profile",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "https://telemetry.example.com/usage",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })
    const fetchMock = vi.fn(async () => jsonResponse({ balance: 8.5 }))
    vi.stubGlobal("fetch", fetchMock)

    await refreshApiCredentialProfileTelemetry(profile.id)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://telemetry.example.com/usage",
      expect.objectContaining({
        headers: authorizationHeader(null),
      }),
    )
  })

  it("redacts custom endpoint query values before persisting attempts", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Query",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-query.example.com",
      apiKey: "sk-custom-query",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "/usage?token=sk-custom-query&cursor=secret-cursor",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ balance: 4.5 })),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    const customAttempt = snapshot.attempts.find(
      (attempt) => attempt.source === "customReadOnlyEndpoint",
    )

    expect(customAttempt?.endpoint).toContain("/usage?")
    expect(customAttempt?.endpoint).not.toContain("sk-custom-query")
    expect(customAttempt?.endpoint).not.toContain("secret-cursor")
    expect(customAttempt?.endpoint).toContain("REDACTED")
  })

  it("does not retain provider bodies in custom telemetry errors", async () => {
    const apiKey = "shared-telemetry-secret"
    const dedicatedBearerToken = `${apiKey}-private-tail`
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Custom Error Redaction",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-error.example.com",
      apiKey,
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "/usage",
          bearerToken: dedicatedBearerToken,
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { message: `Authorization: Bearer ${dedicatedBearerToken}` },
          401,
        ),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    const serializedSnapshot = JSON.stringify(snapshot)

    expect(serializedSnapshot).not.toContain(dedicatedBearerToken)
    expect(serializedSnapshot).not.toContain("private-tail")
    expect(serializedSnapshot).not.toContain("Authorization")
    expect(serializedSnapshot).toContain("请求失败: 401")
  })

  it("prefers the custom configuration error when malformed custom endpoints are dropped during coercion", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Malformed Custom Endpoint",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://custom-malformed.example.com",
      apiKey: "sk-malformed",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "http://%",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })

    fetchApiCredentialModelIdsMock.mockRejectedValueOnce(
      new Error("models failed"),
    )
    vi.stubGlobal("fetch", vi.fn())

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.health).toEqual({ status: SiteHealthStatus.Warning })
    expect(snapshot.lastError).toBe("Custom endpoint is not configured")
    expect(snapshot.attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          endpoint: "/custom",
          message: "Custom endpoint is not configured",
          source: "customReadOnlyEndpoint",
          status: "error",
        }),
      ]),
    )
  })

  it("prefers the fixed absolute custom endpoint error when model discovery also fails", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Absolute Custom Error",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-absolute-custom-error",
      telemetryConfig: {
        mode: "customReadOnlyEndpoint",
        customEndpoint: {
          endpoint: "https://telemetry.example.com/usage",
          bearerToken: "dedicated-token",
          jsonPaths: {
            balanceUsd: "balance",
          },
        },
      },
    })

    fetchApiCredentialModelIdsMock.mockRejectedValueOnce(
      new Error("models failed"),
    )
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "custom failed" }, 500)),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    const customAttempt = snapshot.attempts.find(
      (attempt) => attempt.source === "customReadOnlyEndpoint",
    )

    expect(customAttempt).toEqual(
      expect.objectContaining({
        status: "error",
        message: "请求失败: 500",
      }),
    )
    expect(snapshot.lastError).toBe(customAttempt?.message)
  })

  it("records empty model discovery as unsupported", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Empty Model Catalog",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://empty-models.example.invalid",
      apiKey: "sk-empty-models",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    fetchApiCredentialModelIdsMock.mockResolvedValueOnce([])
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          data: {
            total_granted: 10,
            total_used: 4,
            total_available: 6,
          },
        }),
      ),
    )

    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)

    expect(snapshot.facts?.models).toEqual({ count: 0, preview: [] })
    expect(snapshot.attempts).toContainEqual(
      expect.objectContaining({
        source: "models",
        status: "unsupported",
        message: "No models returned",
      }),
    )
  })
  it("reports exhausted finite zero grants without dividing by zero", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: true,
          data: {
            object: "token_usage",
            total_granted: "0",
            total_used: "0",
            total_available: "0",
            unlimited_quota: false,
          },
        }),
      ),
    )
    const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
    expect(buildAllowanceSignals(snapshot.facts)[0]).toMatchObject({
      level: "critical",
      id: "grant:total",
    })
  })
  it("retains only confirmed expiry through failed reads and clears it on a successful response without a date", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const refresh = () => refreshApiCredentialProfileTelemetry(profile.id)
    let expires = 1900000000
    const success = () =>
      jsonResponse({
        code: true,
        data: {
          object: "token_usage",
          total_granted: 500000,
          total_used: 0,
          total_available: 500000,
          unlimited_quota: false,
          expires_at: expires,
        },
      })
    const fetchMock = vi.fn(async () => success())
    vi.stubGlobal("fetch", fetchMock)
    expect((await refresh()).facts?.usage?.expiresAt).toBe(1900000000000)
    fetchMock.mockImplementation(
      async () => new Response("{}", { status: 401 }),
    )
    expect((await refresh()).facts?.usage?.expiresAt).toBeUndefined()
    expect((await refresh()).lastConfirmedExpiry).toBe(1900000000000)
    expires = -1
    fetchMock.mockImplementation(async () => success())
    expect((await refresh()).lastConfirmedExpiry).toBeUndefined()
    fetchMock.mockImplementation(
      async () => new Response("{}", { status: 401 }),
    )
    expect((await refresh()).lastConfirmedExpiry).toBeUndefined()
  })
  it("without Web Locks, only the manual check can write and the alarm still evaluates expiry", async () => {
    vi.stubGlobal("navigator", {})
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const started = createDeferred<void>()
    const release = createDeferred<void>()
    const fetchMock = vi.fn(async (): Promise<Response> => {
      if (fetchMock.mock.calls.length === 1) {
        started.resolve()
        await release.promise
        return jsonResponse({
          code: true,
          data: {
            object: "token_usage",
            total_granted: 500000,
            total_available: 0,
            total_used: 500000,
            unlimited_quota: false,
            expires_at: 1700000000,
          },
        })
      }
      return jsonResponse({}, 401)
    })
    vi.stubGlobal("fetch", fetchMock)
    const manual = refreshApiCredentialProfileTelemetry(profile.id)
    await started.promise
    const during = await apiCredentialProfilesStorage.getProfileById(profile.id)
    const sweep = await credentialTelemetryScheduler.runScheduledRefresh()
    const afterSweep = await apiCredentialProfilesStorage.getProfileById(
      profile.id,
    )
    release.resolve()
    await expect(manual).resolves.toMatchObject({ source: "newApiTokenUsage" })
    expect(sweep).toMatchObject({ skipped: 1, notified: 0 })
    expect(afterSweep).toEqual(during)

    const notify = vi
      .spyOn(notifications, "notifyTaskResult")
      .mockResolvedValue(true)
    try {
      const saved = await apiCredentialProfilesStorage.getProfileById(
        profile.id,
      )
      expect(
        await credentialTelemetryScheduler.runScheduledRefresh(),
      ).toMatchObject({ skipped: 1, notified: 1 })
      expect(notify.mock.calls[0]![0].message).not.toContain("\n")
      expect(
        await apiCredentialProfilesStorage.getProfileById(profile.id),
      ).toEqual(saved)
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(fetchApiCredentialModelIdsMock).toHaveBeenCalledOnce()
    } finally {
      notify.mockRestore()
    }
  })

  it.each(["manual", "scheduled"])(
    "keeps the foreground result when a %s check starts first",
    async (first) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "NewAPI",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://newapi.example.com",
        apiKey: "sk-newapi",
        telemetryConfig: { mode: "newApiTokenUsage" },
      })
      const started = createDeferred<void>()
      const release = createDeferred<void>()
      const fetchMock = vi.fn(async (): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          started.resolve()
          await release.promise
          if (first === "scheduled")
            return new Response("{}", {
              status: 429,
              headers: { "Retry-After": "7200" },
            })
        }
        return jsonResponse({
          code: true,
          data: {
            object: "token_usage",
            total_granted: 500000,
            total_used: 0,
            total_available: 500000,
            unlimited_quota: false,
            expires_at: 1900000000,
          },
        })
      })
      vi.stubGlobal("fetch", fetchMock)
      const manual = () =>
        refreshApiCredentialProfileTelemetry(profile.id, profile)
      const scheduled = () => credentialTelemetryScheduler.runScheduledRefresh()
      if (first === "manual") {
        const pending = manual()
        await started.promise
        const sweep = await scheduled()
        release.resolve()
        await expect(pending).resolves.toMatchObject({
          source: "newApiTokenUsage",
        })
        expect(sweep.skipped).toBe(1)
        expect(fetchMock).toHaveBeenCalledOnce()
      } else {
        const pending = scheduled()
        await started.promise
        expect((await manual()).source).toBe("newApiTokenUsage")
        release.resolve()
        await pending
        const entry = await apiCredentialTelemetryBackoff.getEntry(
          profile.id,
          await scheduledContext(profile),
        )
        expect(entry?.retryAfterMs).toBe(7200000)
        vi.advanceTimersByTime(3600000)
        expect((await scheduled()).skipped).toBe(1)
        expect(fetchMock).toHaveBeenCalledTimes(2)
      }
      const current = await apiCredentialProfilesStorage.getProfileById(
        profile.id,
      )
      expect(current?.telemetrySnapshot?.facts?.usage?.expiresAt).toBe(
        1900000000000,
      )
    },
  )

  it.each([true, false])(
    "checks for a saved stop before the second scheduled billing request (disabled %s)",
    async (disabled) => {
      const storage = apiCredentialProfilesStorage
      const profile = await storage.createProfile({
        name: "Billing",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://billing.example.com",
        apiKey: "sk-billing",
        telemetryConfig: { mode: "openaiBilling" },
      })
      const fetchMock = vi
        .fn()
        .mockImplementationOnce(async () => {
          if (disabled)
            await storage.updateProfile(profile.id, {
              telemetryConfig: { mode: "disabled" },
            })
          return jsonResponse({ hard_limit_usd: 25 })
        })
        .mockResolvedValueOnce(jsonResponse({ total_usage: 200 }))
      vi.stubGlobal("fetch", fetchMock)
      await credentialTelemetryScheduler.runScheduledRefresh()
      expect(fetchMock).toHaveBeenCalledTimes(disabled ? 1 : 2)
      expect(
        (await storage.getProfileById(profile.id))?.telemetrySnapshot?.source,
      ).toBe(disabled ? undefined : "openaiBilling")
    },
  )

  it.each(["manual", "scheduled"] as const)(
    "honors Retry-After during automatic probing for a %s check",
    async (trigger) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "Auto",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://newapi.example.com",
        apiKey: "sk-newapi",
      })
      const fetchMock = vi.fn(
        async () =>
          new Response(null, {
            status: 429,
            headers: { "Retry-After": "7200" },
          }),
      )
      vi.stubGlobal("fetch", fetchMock)
      const snapshot = await refreshApiCredentialProfileTelemetry(
        profile.id,
        profile,
        trigger,
      )
      expect(fetchMock).toHaveBeenCalledTimes(trigger === "scheduled" ? 1 : 3)
      expect(snapshot.attempts).toContainEqual(
        expect.objectContaining({ retryAfterMs: 7200000 }),
      )
      await expect(
        refreshApiCredentialProfileTelemetry(profile.id, profile, "scheduled"),
      ).rejects.toThrow()
      expect(fetchMock).toHaveBeenCalledTimes(trigger === "scheduled" ? 1 : 3)
    },
  )

  it("does not start model discovery after disabling the query during cooldown revalidation", async () => {
    const storage = apiCredentialProfilesStorage
    const profile = await storage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const entry = vi
      .spyOn(apiCredentialTelemetryBackoff, "getEntry")
      .mockImplementationOnce(async () => {
        await storage.updateProfile(profile.id, {
          telemetryConfig: { mode: "disabled" },
        })
        return undefined
      })
    try {
      await expect(
        refreshApiCredentialProfileTelemetry(profile.id, profile, "scheduled"),
      ).rejects.toThrow()
      expect(fetchApiCredentialModelIdsMock).not.toHaveBeenCalled()
    } finally {
      entry.mockRestore()
    }
  })

  it.each(["models", "usage"])(
    "invalidates the scheduled query when disabled during %s",
    async (stage) => {
      const storage = apiCredentialProfilesStorage
      const profile = await storage.createProfile({
        name: "NewAPI",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://newapi.example.com",
        apiKey: "sk-newapi",
        telemetryConfig: { mode: "newApiTokenUsage" },
      })
      const disable = () =>
        storage.updateProfile(profile.id, {
          telemetryConfig: { mode: "disabled" },
        })
      fetchApiCredentialModelIdsMock.mockImplementationOnce(async () => {
        if (stage === "models") await disable()
        return []
      })
      const fetchMock = vi.fn(async () => {
        if (stage === "usage") {
          await disable()
          await storage.updateProfile(profile.id, {
            telemetryConfig: profile.telemetryConfig,
          })
        }
        return jsonResponse({}, 401)
      })
      vi.stubGlobal("fetch", fetchMock)
      await credentialTelemetryScheduler.runScheduledRefresh()
      expect(fetchMock).toHaveBeenCalledTimes(stage === "models" ? 0 : 1)
      expect(
        (await storage.getProfileById(profile.id))?.telemetrySnapshot,
      ).toBeUndefined()
    },
  )

  it.each(["manual", "scheduled"] as const)(
    "retains the longer cooldown when an older %s request finishes last",
    async (trigger) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "NewAPI",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://newapi.example.com",
        apiKey: "sk-newapi",
        telemetryConfig: { mode: "newApiTokenUsage" },
      })
      const started = createDeferred<void>()
      const release = createDeferred<void>()
      const fetchMock = vi.fn(async (): Promise<Response> => {
        const first = fetchMock.mock.calls.length === 1
        if (first) {
          started.resolve()
          await release.promise
        }
        const long = trigger === "manual" ? first : !first
        return new Response("{}", {
          status: 429,
          headers: { "Retry-After": long ? "7200" : "60" },
        })
      })
      vi.stubGlobal("fetch", fetchMock)
      const manual = () => refreshApiCredentialProfileTelemetry(profile.id)
      const scheduled = () => credentialTelemetryScheduler.runScheduledRefresh()
      const older =
        trigger === "manual" ? manual().catch((error) => error) : scheduled()
      await started.promise
      await manual()
      vi.advanceTimersByTime(1000)
      const write = vi.spyOn(
        apiCredentialTelemetryBackoff,
        "recordManualCooldown",
      )
      try {
        if (trigger === "manual") write.mockRejectedValueOnce(new Error("busy"))
        release.resolve()
        const outcome = await older
        if (trigger === "manual") {
          expect(outcome).toMatchObject({
            name: "TelemetryRefreshSupersededError",
            retryAfterMs: 7200000,
          })
          expect(write).toHaveBeenCalledTimes(2)
        }
      } finally {
        write.mockRestore()
      }
      const entry = await apiCredentialTelemetryBackoff.getEntry(
        profile.id,
        await scheduledContext(profile),
      )
      expect(entry?.retryAfterMs).toBe(trigger === "manual" ? 7200000 : 7199000)
      vi.advanceTimersByTime(3600000)
      expect((await scheduled()).skipped).toBe(1)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it.each([
    [API_TYPES.OPENAI_COMPATIBLE, {}, 404],
    [
      API_TYPES.GOOGLE,
      { models: [{ name: "models/one" }], nextPageToken: "next" },
      200,
    ],
    [
      API_TYPES.ANTHROPIC,
      { data: [{ id: "one" }], has_more: true, last_id: "one" },
      200,
    ],
  ] as const)(
    "stops scheduled %s discovery before a fallback or next page",
    async (apiType, body, status) => {
      const catalog = await vi.importActual<
        typeof import("~/services/apiCredentialProfiles/modelCatalog")
      >("~/services/apiCredentialProfiles/modelCatalog")
      fetchApiCredentialModelIdsMock.mockImplementationOnce(
        catalog.fetchApiCredentialModelIds,
      )
      const storage = apiCredentialProfilesStorage
      const profile = await storage.createProfile({
        name: "Discovery",
        apiType,
        baseUrl: "https://models.example",
        apiKey: "test-key",
      })
      const fetchMock = vi.fn(async () => {
        await storage.updateProfile(profile.id, {
          telemetryConfig: { mode: "disabled" },
        })
        return jsonResponse(body, status)
      })
      vi.stubGlobal("fetch", fetchMock)
      await credentialTelemetryScheduler.runScheduledRefresh()
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(
        (await storage.getProfileById(profile.id))?.telemetrySnapshot,
      ).toBeUndefined()
    },
  )

  it("checks the next profile while the first scheduled model discovery remains stalled", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "Discovery",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://stall.example",
      apiKey: "test-key",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const next = await apiCredentialProfilesStorage.createProfile({
      name: "Next",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://next.example",
      apiKey: "next-key",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const started = createDeferred<AbortSignal | undefined>()
    fetchApiCredentialModelIdsMock.mockImplementationOnce(({ abortSignal }) => {
      started.resolve(abortSignal)
      // Ignore cancellation entirely. Progress must not depend on this settling.
      return new Promise<string[]>(() => {})
    })
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        code: true,
        data: {
          total_granted: 1000000,
          total_used: 100000,
          total_available: 900000,
          unlimited_quota: false,
        },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const sweep = credentialTelemetryScheduler.runScheduledRefresh()
    const signal = await started.promise
    await vi.advanceTimersByTimeAsync(10001)
    expect(signal?.aborted).toBe(true)
    await expect(sweep).resolves.toMatchObject({ refreshed: 2 })
    expect(fetchApiCredentialModelIdsMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ baseUrl: profile.baseUrl }),
    )
    expect(fetchApiCredentialModelIdsMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ baseUrl: next.baseUrl }),
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(
      (await apiCredentialProfilesStorage.getProfileById(next.id))
        ?.telemetrySnapshot?.source,
    ).toBe("newApiTokenUsage")
    expect(
      (await apiCredentialProfilesStorage.getProfileById(profile.id))
        ?.telemetrySnapshot?.attempts[0],
    ).toMatchObject({ status: "error" })
  })

  it("rechecks queued usage after the profile is disabled at the transport", async () => {
    const storage = apiCredentialProfilesStorage
    const profile = await storage.createProfile({
      name: "Usage",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://models.example",
      apiKey: "test-key",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    const transport = headerTransport.fetchWithHeaderOverrides
    const send = vi
      .spyOn(headerTransport, "fetchWithHeaderOverrides")
      .mockImplementationOnce(async (...args) => {
        await storage.updateProfile(profile.id, {
          telemetryConfig: { mode: "disabled" },
        })
        return transport(...args)
      })
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)
    try {
      await credentialTelemetryScheduler.runScheduledRefresh()
      expect(send).toHaveBeenCalledOnce()
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      send.mockRestore()
    }
  })

  it("keeps a manual cooldown after a transient write failure and snapshot replacement", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response("{}", {
          status: 503,
          headers: { "Retry-After": "7200" },
        }),
    )
    const write = vi
      .spyOn(apiCredentialTelemetryBackoff, "recordManualCooldown")
      .mockRejectedValueOnce(new Error("busy"))
    try {
      const result = await refreshApiCredentialProfileTelemetry(profile.id)
      expect(result.attempts).toContainEqual(
        expect.objectContaining({ retryAfterMs: 7200000 }),
      )
      vi.stubGlobal("fetch", async () => jsonResponse({}))
      await refreshApiCredentialProfileTelemetry(profile.id)
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).skipped,
      ).toBe(1)
    } finally {
      write.mockRestore()
    }
  })

  it.each([true, false])(
    "rechecks the manual cooldown after listing, including when a later check clears the snapshot delay (%s)",
    async (replaceSnapshot) => {
      const profile = await apiCredentialProfilesStorage.createProfile({
        name: "NewAPI",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://newapi.example.com",
        apiKey: "sk-newapi",
        telemetryConfig: { mode: "newApiTokenUsage" },
      })
      const fetchMock = vi.fn(
        async () =>
          new Response("{}", {
            status: 503,
            headers: { "Retry-After": "7200" },
          }),
      )
      vi.stubGlobal("fetch", fetchMock)
      await refreshApiCredentialProfileTelemetry(profile.id)
      if (replaceSnapshot) {
        fetchMock.mockImplementationOnce(async () => jsonResponse({}, 401))
        await refreshApiCredentialProfileTelemetry(profile.id)
      }
      await expect(
        refreshApiCredentialProfileTelemetry(profile.id, profile, "scheduled"),
      ).rejects.toThrow()
      expect(fetchMock).toHaveBeenCalledTimes(replaceSnapshot ? 2 : 1)
    },
  )

  it("does not start a scheduled query for a key replaced since listing", async () => {
    const profile = await apiCredentialProfilesStorage.createProfile({
      name: "NewAPI",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://newapi.example.com",
      apiKey: "sk-newapi",
      telemetryConfig: { mode: "newApiTokenUsage" },
    })
    await apiCredentialProfilesStorage.updateProfile(profile.id, {
      apiKey: "sk-new",
    })
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)
    await expect(
      refreshApiCredentialProfileTelemetry(profile.id, profile),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
