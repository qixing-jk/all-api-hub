import { afterEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import * as browserSessions from "~/services/accountBrowserSession"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { accountSub2ApiAuthSession } from "~/services/accounts/accountSiteProfile/sub2apiAuthSession"
import {
  fetchCurrentUser,
  fetchUserInfo,
} from "~/services/apiService/sub2api/account/accountData"
import * as browserAuth from "~/services/apiService/sub2api/auth/browserAuth"
import {
  resolveSub2ApiBrowserSession,
  resumeSub2ApiCheckInSession,
} from "~/services/apiService/sub2api/auth/browserSessionClient"
import { performLunaAiCheckIn } from "~/services/apiService/sub2api/checkin/lunaAiCheckIn"
import * as transport from "~/services/apiTransport/request"
import * as limiter from "~/services/apiTransport/siteRequestLimiter"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { dispatchBoundCheckIn } from "~/services/browsingContext/tempPage/boundCheckIn"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { setCheckInSelection } from "~/services/checkin/autoCheckin/discovery/discovery"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import { discoverSavedAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/postSaveDiscovery"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { createSub2ApiCheckInReadRequest } from "~/services/checkin/autoCheckin/providers/sub2apiShared"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  TEMP_WINDOW_TURNSTILE_STATUSES,
} from "~/types/tempWindowFetch"
import * as messages from "~/utils/browser/runtimeMessages"
import * as tempWindow from "~/utils/browser/tempWindowFetch"
import { automaticExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const request: ApiServiceRequest = {
  baseUrl: "https://sub2api.example.invalid",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "fixture-access",
    userId: "42",
  },
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
}

function prepareLunaAccessToken() {
  const context = {
    tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    protectionBypassExecution: automaticExecution(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
      PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
    ),
  }
  const account = buildSiteAccount({
    site_url: "https://luna-ai.shop",
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      ...buildSiteAccount().account_info,
      id: "42",
      access_token: "fixture-access",
    },
  })
  return { account, context }
}

function prepareLunaSession() {
  const account = buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: "https://luna-ai.shop",
    authType: AuthTypeEnum.Cookie,
    account_info: {
      ...buildSiteAccount().account_info,
      id: "42",
      access_token: "",
    },
  })
  const session = { id: "document-1", userId: "42", username: "user" }
  vi.spyOn(browserSessions, "getAccountBrowserSessionTabs").mockResolvedValue([
    { id: 12, cookieStoreId: "0" } as browser.tabs.Tab,
  ])
  const readSession = vi
    .spyOn(messages, "sendTabMessageWithRetry")
    .mockResolvedValue({ session })
  return { account, session, readSession }
}

describe("Sub2API check-in read request", () => {
  afterEach(() => vi.restoreAllMocks())

  it("keeps dashboard, profile and verified check-in requests on the same document", async () => {
    const { account, session } = prepareLunaSession()
    const input = {
      ...request,
      baseUrl: account.site_url,
      auth: { authType: AuthTypeEnum.Cookie, userId: session.userId },
    }
    const get = vi.spyOn(transport, "fetchApi").mockResolvedValue({
      code: 0,
      message: "ok",
      data: { id: 42, username: "user", balance: 5 },
    })
    expect(await fetchCurrentUser(input)).toMatchObject({
      balanceUsd: 5,
      username: "user",
    })
    expect(await fetchUserInfo(input)).toMatchObject({
      id: "42",
      username: "user",
    })
    for (const [req] of get.mock.calls)
      expect(req.fetchContext).toMatchObject({
        tabId: 12,
        browserSession: { id: session.id },
      })
    const post = vi.spyOn(transport, "fetchApiResponse").mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {},
      body: {
        code: 0,
        message: "ok",
        data: { attendance: { awarded_points: 4 } },
      },
    })
    expect(await performLunaAiCheckIn(input, " verified ")).toMatchObject({
      awardedPoints: 4,
    })
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        fetchContext: expect.objectContaining({ tabId: 12 }),
      }),
      expect.objectContaining({
        options: expect.objectContaining({
          body: '{"turnstile_token":"verified"}',
        }),
      }),
    )
  })

  it("requires the saved Luna identity and skips tabs without an id", async () => {
    const { account, readSession } = prepareLunaSession()
    vi.mocked(browserSessions.getAccountBrowserSessionTabs).mockResolvedValue([
      {} as browser.tabs.Tab,
      { id: 12 } as browser.tabs.Tab,
    ])
    vi.spyOn(transport, "fetchApi").mockResolvedValue({
      code: 0,
      message: "ok",
      data: { id: 42, username: "user", balance: 5 },
    })
    const input = { ...request, baseUrl: account.site_url }
    await expect(
      fetchCurrentUser({
        ...input,
        auth: { authType: AuthTypeEnum.Cookie },
      }),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(readSession).not.toHaveBeenCalled()
    expect(
      await fetchCurrentUser({
        ...input,
        auth: { authType: AuthTypeEnum.Cookie, userId: "42" },
      }),
    ).toMatchObject({ username: "user" })
    expect(readSession).toHaveBeenCalledOnce()
    expect(readSession.mock.calls[0]?.[0]).toBe(12)
  })

  it("never resumes verification in a different tab, origin, cookie store or identity", async () => {
    const { account, session, readSession } = prepareLunaSession()
    const baseUrl = account.site_url
    const input = {
      ...request,
      baseUrl,
      auth: { authType: AuthTypeEnum.Cookie, userId: session.userId },
    }
    const current = {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
      origin: baseUrl,
      tabId: 12,
      cookieStoreId: "0",
      browserSession: { id: session.id, userId: session.userId },
    } as const
    expect(await resumeSub2ApiCheckInSession(input)).toBeNull()
    for (const fetchContext of [
      { ...current, origin: "https://other.invalid" },
      { ...current, tabId: 23 },
      { ...current, cookieStoreId: "other" },
      { ...current, incognito: true },
      { ...current, browserSession: undefined },
      { ...current, browserSession: { id: session.id, userId: "88" } },
    ]) {
      expect(
        await resumeSub2ApiCheckInSession({ ...input, fetchContext }),
      ).toBeNull()
    }
    expect(await resolveSub2ApiBrowserSession({ baseUrl })).toBeNull()
    expect(readSession).not.toHaveBeenCalled()
    readSession.mockResolvedValueOnce({ session: null })
    expect(
      await resumeSub2ApiCheckInSession({ ...input, fetchContext: current }),
    ).toBeNull()
    expect(readSession).toHaveBeenCalledOnce()
  })

  it("scopes discovery and restored automatic selection to the browser-owned session", async () => {
    const { account } = prepareLunaSession()
    const fetch = vi
      .spyOn(transport, "fetchApiResponse")
      .mockImplementation(async (_, { endpoint }) =>
        endpoint === "/api/v1/user/points"
          ? {
              ok: true,
              status: 200,
              headers: {},
              body: {
                code: 0,
                message: "ok",
                data: {
                  checked_in_today: false,
                  checkin_turnstile_enabled: true,
                },
              },
            }
          : { ok: false, status: 401, headers: {}, body: {} },
      )
    const discovery = await discoverAccountCheckInMethods(account, {})
    expect(discovery.decision).toEqual({
      outcome: "resolved",
      methodId: AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
    })
    expect(discovery.config.selection.methodId).toBe(
      AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
    )
    expect(fetch).toHaveBeenCalledOnce()
    const persisted = { ...account, checkIn: discovery.config }
    expect(await discoverSavedAccountCheckIn(persisted, {})).toBe(persisted)
    expect(fetch).toHaveBeenCalledOnce()
    const saved = {
      siteType: account.site_type,
      siteUrl: account.site_url,
      authType: account.authType,
      config: discovery.config,
    }
    expect(inspectAccountCheckIn(saved).decision).toEqual(discovery.decision)
    const methodId = AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn
    const manual = setCheckInSelection({ ...saved, mode: "manual", methodId })
    expect(manual.selection).toEqual({ mode: "manual", methodId })
    const restored = setCheckInSelection({
      ...saved,
      config: { ...manual, automaticExecutionEnabled: true },
      mode: "automatic",
    })
    expect(restored.selection).toEqual({ mode: "automatic", methodId })
    expect(inspectAccountCheckIn({ ...saved, config: restored })).toMatchObject(
      {
        choices: [{ methodId }],
        executionEligibility: { eligible: true, methodId },
      },
    )
    expect(
      setCheckInSelection({
        ...saved,
        mode: "manual",
        methodId: AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn,
      }),
    ).toBe(saved.config)
    expect(
      inspectAccountCheckIn({ ...saved, authType: AuthTypeEnum.AccessToken })
        .choices.length,
    ).toBeGreaterThan(1)
  })

  it.each([
    "browser session",
    "access token",
    "token replaced",
    "checked",
    "verification enabled",
    "verification unknown",
    "authentication expired",
    "status unavailable",
  ] as const)(
    "rechecks a Luna direct claim before submitting (%s)",
    async (scenario) => {
      const { account: tokenAccount, context } = prepareLunaAccessToken()
      const account =
        scenario === "browser session"
          ? prepareLunaSession().account
          : tokenAccount
      vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockResolvedValue({
        userId: tokenAccount.account_info.id,
        accessToken: tokenAccount.account_info.access_token,
      })
      const challenge = vi
        .spyOn(tempWindow, "tempWindowTurnstileFetch")
        .mockResolvedValue({
          success: false,
          turnstile: {
            status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
            hasTurnstile: true,
          },
        })
      const fetch = vi
        .spyOn(transport, "fetchApiResponse")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: {
            code: 0,
            message: "ok",
            data: { checked_in_today: false, checkin_turnstile_enabled: false },
          },
        })
        .mockResolvedValueOnce(
          scenario === "authentication expired"
            ? {
                ok: false,
                status: 401,
                headers: {},
                body: { code: "INVALID_TOKEN", message: "Invalid token" },
              }
            : {
                ok: true,
                status: 200,
                headers: {},
                body: {
                  code: 0,
                  message: "ok",
                  data:
                    scenario === "status unavailable"
                      ? {}
                      : {
                          checked_in_today: scenario === "checked",
                          ...(scenario === "verification unknown"
                            ? {}
                            : {
                                checkin_turnstile_enabled:
                                  scenario === "verification enabled" ||
                                  scenario === "checked",
                              }),
                        },
                },
              },
        )
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: {
            code: 0,
            message: "ok",
            data: { attendance: { awarded_points: 7 } },
          },
        })
      const execution = autoCheckinMethodRegistry.resolveById(
        AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      )!.provider.forExecution!(context)
      const proof = await execution.getAuthenticatedStatus({
        account,
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      const result = await execution.checkIn(account, {
        ...context,
        statusProof: proof,
        beforeRecoveredMutation: async (onAdmitted) => {
          onAdmitted?.(
            scenario === "token replaced"
              ? {
                  ...account,
                  account_info: {
                    ...account.account_info,
                    access_token: "replacement-access",
                  },
                }
              : account,
          )
          return true
        },
      })
      if (scenario.startsWith("verification")) {
        expect(challenge).toHaveBeenCalledOnce()
        expect(result.reasonCode).toBe("manual_verification_required")
      } else expect(challenge).not.toHaveBeenCalled()
      if (scenario === "token replaced") {
        expect(fetch).toHaveBeenCalledOnce()
        expect(result).toMatchObject({
          status: "failed",
          reasonCode: "account_unavailable",
        })
        return
      }
      expect(
        fetch.mock.calls
          .slice(0, 2)
          .map(([, params]) => params.options?.method),
      ).toEqual(["GET", "GET"])
      if (scenario !== "browser session" && scenario !== "access token") {
        expect(fetch).toHaveBeenCalledTimes(2)
        if (scenario === "checked")
          expect(result.status).toBe("already_checked")
        if (scenario === "authentication expired")
          expect(result.reasonCode).toBe("authentication_required")
        if (scenario === "status unavailable")
          expect(result.reasonCode).toBe("status_unavailable")
        return
      }
      expect(result).toMatchObject({
        status: "success",
        awards: [{ amount: { value: "7" } }],
      })
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(fetch.mock.calls[2]?.[1]).toMatchObject({
        endpoint: "/api/v1/user/points/check-in",
        options: { method: "POST", body: '{"turnstile_token":""}' },
      })
      if (scenario === "browser session") {
        expect(fetch.mock.calls[2]?.[0].fetchContext).toMatchObject({
          tabId: 12,
          browserSession: { id: "document-1", userId: "42" },
        })
      }
    },
  )

  it.each([
    ["direct", "disabled"],
    ["verified", "disabled"],
    ["access token", "disabled"],
    ["access token", "token replaced"],
    ["direct", "day changed"],
    ["verified", "day changed"],
    ["access token", "day changed"],
  ] as const)(
    "cancels a queued Luna claim when admission changes (%s, %s)",
    async (mode, change) => {
      const { account: tokenAccount, context } = prepareLunaAccessToken()
      const {
        account: cookieAccount,
        session,
        readSession,
      } = prepareLunaSession()
      const account = mode === "access token" ? tokenAccount : cookieAccount
      vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockResolvedValue({
        userId: tokenAccount.account_info.id,
        accessToken: tokenAccount.account_info.access_token,
      })
      readSession.mockRestore()
      const tab = vi
        .spyOn(browser.tabs, "sendMessage")
        .mockResolvedValue({ session })
      const network = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValue(new Error("Unexpected POST"))
      const points = {
        ok: true,
        status: 200,
        headers: {},
        body: {
          code: 0,
          message: "ok",
          data: {
            checked_in_today: false,
            checkin_turnstile_enabled: mode === "verified",
          },
        },
      }
      const queued = createDeferred<void>()
      const released = createDeferred<void>()
      // Pause the real POST transport after the final GET, before it receives a slot.
      vi.spyOn(transport, "fetchApiResponse")
        .mockResolvedValueOnce(points)
        .mockImplementationOnce(async () => {
          vi.spyOn(limiter, "withSiteApiRequestLease").mockImplementationOnce(
            async (_key, start) => {
              queued.resolve()
              await released.promise
              return start().result
            },
          )
          return points
        })
      vi.spyOn(tempWindow, "tempWindowTurnstileFetch").mockImplementation(
        async (params, hooks) => ({
          ...(await dispatchBoundCheckIn(
            params,
            params.pageUrl,
            999,
            hooks!.boundCheckIn!,
            "fixture-verification",
          )),
          turnstile: {
            status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
            hasTurnstile: true,
          },
        }),
      )
      const execution = autoCheckinMethodRegistry.resolveById(
        AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      )!.provider.forExecution!(context)
      const proof = await execution.getAuthenticatedStatus({
        account,
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      let eligible = true
      let latest = account
      const claim = execution.checkIn(account, {
        ...context,
        statusProof: proof,
        beforeRecoveredMutation: async (onAdmitted) => {
          if (eligible) onAdmitted?.(latest)
          return eligible
        },
      })
      await queued.promise
      if (change === "disabled") eligible = false
      if (change === "token replaced")
        latest = {
          ...account,
          account_info: {
            ...account.account_info,
            access_token: "different-token",
          },
        }
      if (change === "day changed")
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86_400_000)
      released.resolve()
      const result = await claim
      expect(network).not.toHaveBeenCalled()
      expect(tab.mock.calls.map(([, message]) => message)).not.toContainEqual(
        expect.objectContaining({
          action: RuntimeActionIds.ContentPerformTempWindowFetch,
        }),
      )
      expect(result).toMatchObject({
        status: "failed",
        reasonCode:
          change === "day changed"
            ? "status_unavailable"
            : "account_unavailable",
      })
    },
  )

  it.each([
    "success",
    "document replaced",
    "user switched",
    "lost during verification",
    "verification unavailable",
    "timeout after rotation",
    "session lookup failed",
    "intent revoked after rotation",
    "intent revoked",
    "switched to access token",
    "checked during verification",
    "checked without rotation",
    "limited",
  ] as const)(
    "binds Luna submission to the admitted Cookie document (%s)",
    async (scenario) => {
      const context = {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: automaticExecution(
          PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
        ),
      }
      const { account, session, readSession } = prepareLunaSession()
      const fetch = vi
        .spyOn(transport, "fetchApiResponse")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: {
            code: 0,
            message: "ok",
            data: { checked_in_today: false, checkin_turnstile_enabled: true },
          },
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: {
            code: 0,
            message: "ok",
            data: scenario.startsWith("checked")
              ? { checked_in_today: true }
              : { checked_in_today: false, checkin_turnstile_enabled: true },
          },
        })
      const retryAt = Date.now() + 60000
      if (scenario === "limited")
        vi.spyOn(limiter, "getSiteCooldown")
          .mockReturnValueOnce(undefined)
          .mockReturnValueOnce(undefined)
          .mockReturnValue(retryAt)
      fetch.mockImplementationOnce(async (_request, options) => {
        if (scenario === "success") await options.beforeDispatch?.()
        return scenario === "limited"
          ? {
              ok: false,
              status: 429,
              headers: { "retry-after": "60" },
              body: { code: 429 },
            }
          : {
              ok: true,
              status: 200,
              headers: {} as Record<string, string>,
              body: {
                code: 0,
                message: "ok",
                data: { attendance: { awarded_points: 3 } },
              },
            }
      })
      const challenge = vi
        .spyOn(tempWindow, "tempWindowTurnstileFetch")
        .mockImplementation(async (params, hooks) => ({
          ...(await dispatchBoundCheckIn(
            params,
            params.pageUrl,
            999,
            hooks!.boundCheckIn!,
            "fixture-verification",
          )),
          turnstile: {
            status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
            hasTurnstile: true,
          },
        }))
      const execution = autoCheckinMethodRegistry.resolveById(
        AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      )!.provider.forExecution!(context)
      const proof = await execution.getAuthenticatedStatus({
        account,
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      const beforeRecoveredMutation = vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockImplementation(
          async (onAdmitted?: (latest: typeof account) => void) => {
            if (scenario.startsWith("intent revoked")) return false
            onAdmitted?.(
              scenario === "switched to access token"
                ? { ...account, authType: AuthTypeEnum.AccessToken }
                : account,
            )
            return true
          },
        )
      if (scenario === "document replaced" || scenario === "user switched") {
        readSession.mockResolvedValue({
          session: {
            ...session,
            ...(scenario === "document replaced"
              ? { id: "new" }
              : { userId: "43" }),
          },
        })
      }
      if (
        scenario === "lost during verification" ||
        scenario.endsWith("after rotation")
      )
        readSession
          .mockResolvedValueOnce({ session })
          .mockResolvedValue({ session: null })
      if (
        scenario === "verification unavailable" ||
        scenario === "timeout after rotation" ||
        scenario === "session lookup failed"
      ) {
        challenge.mockImplementation(async () => {
          if (scenario === "session lookup failed") {
            vi.mocked(
              browserSessions.getAccountBrowserSessionTabs,
            ).mockRejectedValueOnce(new Error("Tabs unavailable"))
          }
          return {
            success: false,
            turnstile: {
              status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
              hasTurnstile: true,
            },
          }
        })
      }
      const leases = vi.spyOn(limiter, "withSiteApiRequestLease")
      if (scenario === "checked during verification") {
        readSession.mockResolvedValueOnce({ session }).mockResolvedValue({
          session: { ...session, id: "renewed" },
        })
      }
      const result = await execution.checkIn(account, {
        ...context,
        statusProof: proof,
        beforeRecoveredMutation,
      })
      if (scenario === "limited") {
        expect(result).toMatchObject({
          status: "failed",
          messageKey: "common:siteWait.limited",
          messageParams: { siteRetryAt: retryAt },
        })
        expect(fetch).toHaveBeenCalledTimes(3)
        return
      }
      if (scenario === "success") {
        expect(leases.mock.calls[0]?.[3]).toEqual(
          fetch.mock.calls[1]?.[0].requestScheduling,
        )
        expect(fetch.mock.calls[1]?.[0].requestScheduling).toMatchObject({
          deadlineAt: expect.any(Number),
          deferOnCooldown: true,
        })
        expect(fetch.mock.calls[1]?.[0].requestScheduling).toEqual(
          fetch.mock.calls[2]?.[0].requestScheduling,
        )
      }
      if (scenario.startsWith("checked")) {
        expect(result.status).toBe("already_checked")
        expect(fetch.mock.calls.map(([, params]) => params.endpoint)).toEqual([
          "/api/v1/user/points",
          "/api/v1/user/points",
        ])
        expect(fetch.mock.calls[1]?.[0].fetchContext).toMatchObject({
          tabId: 12,
          browserSession: {
            id:
              scenario === "checked without rotation" ? session.id : "renewed",
            userId: "42",
          },
        })
        return
      }
      if (scenario !== "success") {
        expect(result.status).toBe("failed")
        expect(fetch).toHaveBeenCalledOnce()
        if (scenario === "document replaced" || scenario === "user switched") {
          expect(challenge).not.toHaveBeenCalled()
        } else {
          expect(challenge).toHaveBeenCalledOnce()
          const needsReconnect =
            scenario.endsWith("after rotation") ||
            scenario === "lost during verification" ||
            scenario === "session lookup failed"
          expect(result.messageParams?.browserSessionReconnect).toBe(
            needsReconnect ? true : undefined,
          )
          if (scenario === "lost during verification") return
          for (const [, message] of readSession.mock.calls) {
            expect(message).toMatchObject({
              action: RuntimeActionIds.ContentDescribeSub2ApiBrowserSession,
              expectedUserId: "42",
            })
          }
          expect(result.reasonCode).toBe(
            scenario.startsWith("intent revoked") ||
              scenario === "switched to access token"
              ? "account_unavailable"
              : "manual_verification_required",
          )
        }
        return
      }
      expect(challenge).toHaveBeenCalledOnce()
      expect(result).toMatchObject({
        status: "success",
        awards: [{ amount: { value: "3" } }],
      })
      expect(readSession).toHaveBeenCalledTimes(4)
      expect(readSession.mock.calls[2]?.[1]).toMatchObject({
        checkInLeaseId: session.id,
        expectedUserId: session.userId,
      })
      expect(fetch).toHaveBeenCalledTimes(3)
      for (const [pending] of fetch.mock.calls) {
        expect(pending).toMatchObject({
          fetchContext: {
            kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
            tabId: 12,
            origin: account.site_url,
            cookieStoreId: "0",
            browserSession: { id: "document-1", userId: "42" },
          },
          currentTabFallback: API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
        })
      }
      expect(fetch.mock.calls[2]?.[1]).toMatchObject({
        endpoint: "/api/v1/user/points/check-in",
        options: {
          method: "POST",
          body: '{"turnstile_token":"fixture-verification"}',
        },
      })
    },
  )

  it.each([
    "revoked",
    "revoked during read",
    "replaced during verification",
    "replaced during read",
    "changed auth method",
    "renewed before verification",
    "day changed",
    "checked",
    "unavailable",
    "allowed",
  ])(
    "rechecks Luna access-token admission after verification (%s)",
    async (scenario) => {
      const { account, context } = prepareLunaAccessToken()
      let admitted = true
      let latest = account
      const replaceToken = () => {
        latest = {
          ...account,
          account_info: {
            ...account.account_info,
            access_token: "replacement-access",
          },
        }
      }
      vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockImplementation(
        async () => ({
          accessToken: latest.account_info.access_token,
          userId: latest.account_info.id,
        }),
      )
      const status = (checked: boolean) => ({
        ok: true,
        status: 200,
        headers: {},
        body: { code: 0, message: "ok", data: { checked_in_today: checked } },
      })
      const get = vi
        .spyOn(transport, "fetchApiResponse")
        .mockResolvedValueOnce(status(false))
        .mockImplementation(async () => {
          if (scenario === "revoked during read") admitted = false
          if (scenario === "replaced during read") replaceToken()
          if (scenario === "unavailable") throw new Error("offline")
          return status(scenario === "checked")
        })
      const submit = vi.fn()
      vi.spyOn(tempWindow, "tempWindowTurnstileFetch").mockImplementation(
        async (params, hooks) => {
          if (scenario === "revoked") admitted = false
          if (scenario === "replaced during verification") replaceToken()
          if (scenario === "changed auth method")
            latest = { ...account, authType: AuthTypeEnum.Cookie }
          await hooks!.withFetchDispatch!(
            async (recheck) => recheck(),
            Date.now(),
          )
          submit(params.fetchOptions)
          return {
            success: true,
            status: 200,
            data: {
              code: 0,
              message: "success",
              data: { attendance: { awarded_points: 3 } },
            },
            turnstile: {
              status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
              hasTurnstile: true,
            },
          }
        },
      )
      const execution = autoCheckinMethodRegistry.resolveById(
        AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      )!.provider.forExecution!(context)
      const proof = await execution.getAuthenticatedStatus({
        account,
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      if (scenario === "renewed before verification") replaceToken()
      const result = await execution.checkIn(account, {
        ...context,
        statusProof: proof,
        beforeRecoveredMutation: async (onAdmitted) => {
          if (scenario === "day changed" && get.mock.calls.length === 2)
            vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86_400_000)
          if (admitted) onAdmitted?.(latest)
          return admitted
        },
      })
      const allowed =
        scenario === "allowed" || scenario === "renewed before verification"
      expect(submit).toHaveBeenCalledTimes(allowed ? 1 : 0)
      const changedBeforeRead = [
        "revoked",
        "replaced during verification",
        "changed auth method",
      ].includes(scenario)
      expect(get).toHaveBeenCalledTimes(changedBeforeRead ? 1 : 2)
      if (allowed) {
        expect(result.status).toBe("success")
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            method: "POST",
            headers: expect.objectContaining({
              Authorization: "Bearer " + latest.account_info.access_token,
            }),
          }),
        )
      } else if (scenario === "checked")
        expect(result.status).toBe("already_checked")
      else
        expect(result).toMatchObject({
          status: "failed",
          reasonCode:
            scenario === "unavailable" || scenario === "day changed"
              ? "status_unavailable"
              : "account_unavailable",
        })
    },
  )

  it("does not enqueue a nested Luna page when a protected points read occurs during verification", async () => {
    const { account, context } = prepareLunaAccessToken()
    const direct = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({
          code: 0,
          message: "ok",
          data: { checked_in_today: false },
        }),
      )
      .mockImplementation(
        async () =>
          new Response("<html>Verification required</html>", {
            headers: {
              "content-type": "text/html",
              "cf-mitigated": "challenge",
            },
          }),
      )
    const fallback = vi
      .spyOn(messages, "sendRuntimeMessage")
      .mockResolvedValue({
        success: true,
        status: 200,
        data: { code: 0, message: "ok", data: { checked_in_today: false } },
      })
    const submit = vi.fn()
    vi.spyOn(tempWindow, "tempWindowTurnstileFetch").mockImplementation(
      async (_params, hooks) => {
        await hooks!.withFetchDispatch!(
          async (recheck) => recheck(),
          Date.now(),
        )
        submit()
        throw new Error("Unexpected submission")
      },
    )
    const execution = autoCheckinMethodRegistry.resolveById(
      AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
    )!.provider.forExecution!(context)
    const proof = await execution.getAuthenticatedStatus({
      account,
      observedAt: Date.now(),
    })
    expect(fallback).not.toHaveBeenCalled()
    if (proof?.outcome !== "known") throw new Error("Expected known status")
    const result = await execution.checkIn(account, {
      ...context,
      statusProof: proof,
    })
    expect(direct).toHaveBeenCalledTimes(2)
    expect(fallback).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
  })

  it.each(["initial", "recheck"])(
    "hands a token session bound to a tab back to the Luna points page on %s verification",
    async (step) => {
      const context = {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: automaticExecution(
          PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
        ),
      }
      const fetch = vi.spyOn(transport, "fetchApiResponse").mockResolvedValue({
        ok: true,
        status: 200,
        headers: {},
        body: { code: 0, message: "ok", data: { checked_in_today: false } },
      })
      if (step === "recheck") {
        fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: {
            code: 0,
            message: "ok",
            data: { checked_in_today: false, checkin_turnstile_enabled: false },
          },
        })
      }
      const execution = autoCheckinMethodRegistry.resolveById(
        AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      )!.provider.forExecution!(context)
      const proof = await execution.getAuthenticatedStatus({
        request: {
          ...request,
          fetchContext: {
            kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
            tabId: 12,
            origin: request.baseUrl,
          },
        },
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      const result = await execution.checkIn(
        buildSiteAccount({
          site_url: request.baseUrl,
          account_info: {
            ...buildSiteAccount().account_info,
            id: "42",
            access_token: "fixture-access",
          },
          authType: AuthTypeEnum.AccessToken,
        }),
        { ...context, statusProof: proof },
      )
      expect(result).toMatchObject({
        status: "failed",
        messageParams: { checkInUrl: request.baseUrl + "/points" },
      })
      expect(fetch).toHaveBeenCalledTimes(step === "initial" ? 1 : 2)
    },
  )

  it.each([
    {
      method: AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn,
      status: {
        code: 0,
        message: "ok",
        data: { enabled: true, claimed_today: false },
      },
    },
    {
      method: AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn,
      status: {
        code: 0,
        message: "ok",
        data: { normal_done: false, config: { normal_checkin_enabled: true } },
      },
      begin: {
        code: 0,
        message: "ok",
        data: { token: "challenge", wait_seconds: 0 },
      },
    },
    {
      method: AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn,
      status: JSON.stringify({
        code: 0,
        message: "ok",
        data: { enabled: true, checked_today: false },
      }),
    },
    {
      method: AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn,
      status: JSON.stringify({
        ok: true,
        data: { signedToday: false, config: { enabled: true } },
      }),
    },
    {
      method: AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
      status: {
        code: 0,
        message: "ok",
        data: {
          enabled: true,
          checked_in_today: false,
          captcha_required: false,
        },
      },
    },
  ])(
    "keeps $method submission on the browser session admitted by the first GET",
    async ({ method, status, begin }) => {
      const context = {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: automaticExecution(
          PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
        ),
      }
      const fetchContext = {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 12,
        origin: request.baseUrl,
      } as const
      const recover = vi
        .spyOn(browserAuth, "recoverSub2ApiBrowserAuth")
        .mockResolvedValue({
          source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
          accessToken: "fresh",
          userId: "42",
          fetchContext,
        })
      const rejected = { code: "SESSION_BINDING_MISMATCH" }
      const unauthorized = {
        ok: false,
        status: 401,
        headers: {},
        body: typeof status === "string" ? JSON.stringify(rejected) : rejected,
      }
      const fetch = vi
        .spyOn(transport, "fetchApiResponse")
        .mockResolvedValueOnce(unauthorized)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: status,
        })
      if (begin)
        fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {},
          body: begin,
        })
      fetch.mockResolvedValue(unauthorized)
      const execution =
        autoCheckinMethodRegistry.resolveById(method)!.provider.forExecution!(
          context,
        )
      const proof = await execution.getAuthenticatedStatus({
        request: {
          ...request,
          auth: { ...request.auth, refreshToken: "refresh" },
        },
        observedAt: Date.now(),
      })
      if (proof?.outcome !== "known") throw new Error("Expected known status")
      const account = buildSiteAccount({ site_url: request.baseUrl })
      const result = await execution.checkIn(account, {
        ...context,
        statusProof: proof,
      })
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "authentication_required",
      })
      expect(recover).toHaveBeenCalledOnce()
      expect(
        fetch.mock.calls.map(([, options]) => options.options?.method),
      ).toEqual(
        begin
          ? ["GET", "GET", "POST", "POST"]
          : [
              "GET",
              "GET",
              "POST",
              ...(method === AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn
                ? ["GET"]
                : []),
            ],
      )
      for (const [pending] of fetch.mock.calls.slice(1)) {
        expect(pending).toMatchObject({
          fetchContext,
          currentTabFallback: API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
        })
      }
    },
  )

  it.each([
    AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn,
  ] as const)(
    "keeps %s discovery passive when a saved access token is missing",
    async (methodId) => {
      const recover = vi
        .spyOn(browserAuth, "recoverSub2ApiBrowserAuth")
        .mockResolvedValue(null)
      const detection = await autoCheckinMethodRegistry
        .resolveById(methodId)
        ?.provider.detect?.({
          request: { ...request, auth: { ...request.auth, accessToken: "" } },
          observedAt: 1,
        })
      expect(detection).toMatchObject({
        outcome: "unknown",
        reason: "authentication_required",
      })
      expect(recover).not.toHaveBeenCalled()
    },
  )

  it("preserves passive reads and their cancellation", () => {
    const signal = new AbortController().signal
    expect(
      createSub2ApiCheckInReadRequest({ request, signal, observedAt: 1 }),
    ).toEqual({ ...request, abortSignal: signal })
  })

  it("binds only execution admission to its existing background protection policy", () => {
    const authenticationRecovery = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: automaticExecution(
        PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
        PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
      ),
    }
    const signal = new AbortController().signal
    expect(
      createSub2ApiCheckInReadRequest({
        request,
        signal,
        authenticationRecovery,
        observedAt: 1,
      }),
    ).toEqual({
      ...request,
      ...authenticationRecovery,
      abortSignal: signal,
      directRequestReason: undefined,
    })
    expect(
      createSub2ApiCheckInReadRequest(
        { request, signal, observedAt: 1 },
        authenticationRecovery,
      ),
    ).toEqual({
      ...request,
      ...authenticationRecovery,
      abortSignal: signal,
      directRequestReason: undefined,
    })
  })
})
