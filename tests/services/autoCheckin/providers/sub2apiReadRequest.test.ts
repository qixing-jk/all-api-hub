import { afterEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import * as browserSessions from "~/services/accountBrowserSession"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import * as browserAuth from "~/services/apiService/sub2api/auth/browserAuth"
import * as transport from "~/services/apiTransport/request"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { setCheckInSelection } from "~/services/checkin/autoCheckin/discovery/discovery"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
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
    "success",
    "document replaced",
    "user switched",
    "verification unavailable",
    "intent revoked",
    "checked during verification",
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
            data:
              scenario === "checked during verification"
                ? { checked_in_today: true }
                : { attendance: { awarded_points: 3 } },
          },
        })
      const challenge = vi
        .spyOn(tempWindow, "tempWindowTurnstileFetch")
        .mockImplementation(async (_params, hooks) => ({
          ...(await hooks!.dispatchTurnstileFetch!("fixture-verification")),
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
        .mockResolvedValue(scenario !== "intent revoked")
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
      if (scenario === "verification unavailable") {
        challenge.mockResolvedValue({
          success: false,
          turnstile: {
            status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
            hasTurnstile: true,
          },
        })
      }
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
      if (scenario === "checked during verification") {
        expect(result.status).toBe("already_checked")
        expect(fetch.mock.calls.map(([, params]) => params.endpoint)).toEqual([
          "/api/v1/user/points",
          "/api/v1/user/points",
        ])
        expect(fetch.mock.calls[1]?.[0].fetchContext).toMatchObject({
          tabId: 12,
          browserSession: { id: "renewed", userId: "42" },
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
          expect(result.reasonCode).toBe(
            scenario === "intent revoked"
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
      expect(readSession).toHaveBeenCalledTimes(3)
      expect(readSession.mock.calls[2]?.[1]).toMatchObject({
        checkInLeaseId: session.id,
        expectedUserId: session.userId,
      })
      expect(fetch).toHaveBeenCalledTimes(2)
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
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({
        endpoint: "/api/v1/user/points/check-in",
        options: {
          method: "POST",
          body: '{"turnstile_token":"fixture-verification"}',
        },
      })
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

  it.each(["denxio:daily-checkin", "ai-router:daily-checkin"] as const)(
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
