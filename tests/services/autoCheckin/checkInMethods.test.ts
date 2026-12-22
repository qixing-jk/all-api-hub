import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"

import {
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_ROUTE_OVERRIDE_SOURCES,
} from "~/constants/checkIn"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { handlePerformTempWindowFetch } from "~/entrypoints/content/messageHandlers/handlers/tempWindowFetch"
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import { NEW_API_OAUTH_PROVIDERS } from "~/services/apiService/newApiFamily/oauth/contracts"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { TempContextTaskLocalHooks } from "~/services/browsingContext/tempPage/contracts"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  discoverCheckInMethods,
  setCheckInSelection,
} from "~/services/checkin/autoCheckin/discovery/discovery"
import {
  getSelectedCheckInStatus,
  isAutomaticCheckInConfiguredForAccount,
  resolveSelectedCheckInMethod,
} from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  executeSelectedCheckIn,
  inspectSelectedCheckInCompatibility,
} from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import type { AutoCheckinProvider } from "~/services/checkin/autoCheckin/providers/contracts"
import {
  createAutoCheckinMethodRegistry,
  getLegacyAutoCheckinMethodIds,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
} from "~/services/checkin/autoCheckin/providers/shared"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import {
  markCheckInMethodExecuted,
  mergeCompatibilityCheckInStatus,
  mergeDiscoveredCheckInDraft,
  mergeRefreshedCheckInStatus,
  mergeUserOwnedCheckInDraft,
  replaceCheckInMethodStatus,
} from "~/services/checkin/autoCheckin/state"
import { buildCheckInFeedbackDetails } from "~/services/checkin/feedback/report"
import {
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
  type ProtectionBypassExecuteRequest,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  isSiteTypeRelatedSkipReason,
} from "~/types/autoCheckin"
import type { CheckInConfig } from "~/types/checkIn"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  type TempWindowFetch,
} from "~/types/tempWindowFetch"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const ALIYUN_SCRIPT_CHALLENGE_HTML =
  '<html><script>const marker = "acw_sc__v2";</script></html>'

function markSelectedCheckInExecuted(input: {
  config: CheckInConfig
  siteType: AccountSiteType
  observedAt: number
}): CheckInConfig {
  const methodId = resolveSelectedCheckInMethod(input)
  if (!methodId) return input.config
  return markCheckInMethodExecuted({
    config: input.config,
    methodId,
    observedAt: input.observedAt,
  })
}

describe("check-in methods compatibility activation", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const getNewApiExecutionRegistration = () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    )
    if (!registration?.provider.getStatus) {
      throw new Error("New API check-in status reader is not registered")
    }
    return registration
  }

  const createNewApiExecutionAccount = () =>
    buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })

  const createUnrecordedMethodAccount = (
    mode: "manual" | "automatic" = "manual",
  ) =>
    buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode, methodId: "new-api:daily-checkin" },
      },
    })

  const createMergingRevalidate = (
    original: ReturnType<typeof buildSiteAccount>,
  ) => {
    let latest = original.checkIn
    return {
      revalidateAccount: vi.fn(async (refreshed?: CheckInConfig) => {
        latest = refreshed
          ? mergeRefreshedCheckInStatus({ latest, refreshed })
          : latest
        return { ...original, checkIn: latest }
      }),
      currentConfig: () => latest,
    }
  }

  const createExecutionContext = () => ({
    tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
  })

  const mockNewApiExecutionDetection = (provider: AutoCheckinProvider) => {
    const createAttempt = provider.forExecution
    if (!createAttempt) throw new Error("New API execution is not registered")
    const detect = vi.fn<NonNullable<AutoCheckinProvider["detect"]>>()
    vi.spyOn(provider, "forExecution").mockImplementation((context) => ({
      ...createAttempt(context),
      detect,
    }))
    return detect
  }

  it.each([
    { recovered: true, expected: CHECKIN_RESULT_STATUS.SUCCESS },
    { recovered: false, expected: "blocked" },
  ])(
    "keeps the daily status admission when the browser receives $expected",
    async ({ recovered, expected }) => {
      const account = {
        ...createNewApiExecutionAccount(),
        site_url: "https://checkin.example.invalid",
      }
      const endpoint = `${account.site_url}${AUTO_CHECKIN_USER_CHECKIN_ENDPOINT}`
      const status = { enabled: true, stats: { checked_in_today: false } }
      const readIdentity = vi.fn(() => new HttpResponse(null, { status: 404 }))
      const claim = vi.fn(() => {
        return HttpResponse.json({
          success: true,
          data: { checkin_date: formatLocalDayKey(), quota_awarded: 500 },
        })
      })
      server.use(
        http.get(endpoint, ({ request }) =>
          request.credentials === "include"
            ? HttpResponse.json({ success: true, data: status })
            : HttpResponse.html(ALIYUN_SCRIPT_CHALLENGE_HTML),
        ),
        http.get(`${account.site_url}/api/user/self`, readIdentity),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
        http.post(endpoint, claim),
      )
      const recover = vi.fn().mockResolvedValue({
        success: true,
        status: 200,
        data: recovered
          ? {
              success: true,
              data: status,
            }
          : ALIYUN_SCRIPT_CHALLENGE_HTML,
      })
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )

      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(outcome).toMatchObject(
        expected === "blocked"
          ? { kind: "blocked" }
          : {
              kind: "executed",
              methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
              result: { status: expected },
            },
      )
      expect(recover).toHaveBeenCalledOnce()
      expect(readIdentity).not.toHaveBeenCalled()
      for (const [message] of recover.mock.calls) {
        expect(message).toMatchObject({
          task: {
            kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
            params: {
              fetchUrl: expect.stringContaining(`${endpoint}?month=`),
              fetchOptions: {
                method: "GET",
                credentials: "include",
                redirect: "error",
                headers: { Authorization: "Bearer test-token" },
              },
            },
          },
        })
      }
      expect(claim).toHaveBeenCalledTimes(recovered ? 1 : 0)
    },
  )

  it.each([true, false])(
    "uses the check-in route's authentication decision after recovery (%s)",
    async (accepted) => {
      const account = createNewApiExecutionAccount()
      const endpoint = `${account.site_url}${AUTO_CHECKIN_USER_CHECKIN_ENDPOINT}`
      const status = { enabled: true, stats: { checked_in_today: false } }
      const claim = vi.fn(({ request }: { request: Request }) =>
        request.credentials === "omit" &&
        request.headers.get("authorization") === "Bearer test-token" &&
        request.headers.get("new-api-user") === String(account.account_info.id)
          ? HttpResponse.json({ success: true })
          : HttpResponse.html("<html>Unexpected request</html>"),
      )
      server.use(
        http.get(endpoint, ({ request }) =>
          request.credentials === "include"
            ? HttpResponse.json({ success: true, data: status })
            : HttpResponse.html(ALIYUN_SCRIPT_CHALLENGE_HTML),
        ),
        http.get(
          `${account.site_url}/api/user/self`,
          () => new HttpResponse(null, { status: 404 }),
        ),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
        http.post(endpoint, claim),
      )
      const recover = vi.fn().mockResolvedValue({
        success: accepted,
        status: accepted ? 200 : 401,
        data: accepted
          ? { success: true, data: status }
          : {
              success: false,
              message: "Saved user does not match login session",
            },
      })
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )

      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(outcome).toMatchObject(
        accepted
          ? {
              kind: "executed",
              result: { status: CHECKIN_RESULT_STATUS.SUCCESS },
            }
          : {
              kind: "skipped",
              reason: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
            },
      )
      expect(recover).toHaveBeenCalledOnce()
      expect(recover.mock.calls[0]![0]).toMatchObject({
        task: {
          kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
          params: {
            fetchOptions: {
              method: "GET",
              credentials: "include",
              redirect: "error",
              headers: {
                Authorization: "Bearer test-token",
                "New-API-User": String(account.account_info.id),
              },
            },
          },
        },
      })
      expect(claim).toHaveBeenCalledTimes(accepted ? 1 : 0)
    },
  )

  function claimChallenge(edgeInterception = false) {
    return edgeInterception
      ? HttpResponse.html("<html>Challenge</html>", {
          headers: { "cf-mitigated": "challenge" },
        })
      : HttpResponse.html(ALIYUN_SCRIPT_CHALLENGE_HTML)
  }

  const unchecked = { enabled: true, stats: { checked_in_today: false } }
  const checked = { enabled: true, stats: { checked_in_today: true } }
  const disabled = { ...unchecked, enabled: false }
  const tokenRequired = "Turnstile token is required"
  const verificationRequired = "Turnstile verification required"
  const readOnly = ["GET", "GET"] as const
  const retryClaim = [...readOnly, "POST"] as const
  const verifyRetry = [...retryClaim, "GET"] as const
  it.each([
    {
      response: "unrecognized HTML",
      readback: checked,
      expected: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      response: "unrecognized HTML",
      readback: unchecked,
      expected: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      response: "unrecognized HTML",
      readback: undefined,
      expected: CHECKIN_RESULT_STATUS.UNCERTAIN,
    },
    {
      response: "invalid JSON",
      readback: checked,
      expected: CHECKIN_RESULT_STATUS.SUCCESS,
    },
  ])(
    "reconciles $response after a daily claim without replay ($expected)",
    async ({ response, readback, expected }) => {
      const account = {
        ...createNewApiExecutionAccount(),
        site_url: ANYROUTER_CONSOLE.origin,
        login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      }
      const endpoint = `${account.site_url}${AUTO_CHECKIN_USER_CHECKIN_ENDPOINT}`
      const methods: string[] = []
      server.use(
        http.get(endpoint, () => {
          methods.push("GET")
          const data = methods.length === 1 ? unchecked : readback
          return data
            ? HttpResponse.json({ success: true, data })
            : HttpResponse.error()
        }),
        http.post(endpoint, () => {
          methods.push("POST")
          if (response === "invalid JSON")
            return new HttpResponse('{"success":', {
              headers: { "content-type": "application/json" },
            })
          return HttpResponse.html(
            "<html><body>Unexpected page</body></html>",
            {
              headers: { "content-type": "text/html; charset=utf-8" },
            },
          )
        }),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
      )
      const recover = vi.fn()
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount: createMergingRevalidate(account).revalidateAccount,
      })
      expect(methods).toEqual(["GET", "POST", "GET"])
      expect(recover).not.toHaveBeenCalled()
      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: expected,
          ...(expected === CHECKIN_RESULT_STATUS.SUCCESS
            ? {}
            : {
                reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
                messageKey: "autoCheckin:skipReasons.checkin_unconfirmed",
              }),
        },
      })
    },
  )

  const configuredClaimScenarios = [
    {
      scenario: "not yet granted",
      methods: retryClaim,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      scenario: "edge interception",
      edgeInterception: true,
      methods: ["GET", "POST"],
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      scenario: "already granted",
      directReadback: checked,
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      scenario: "unknown",
      directReadback: ALIYUN_SCRIPT_CHALLENGE_HTML,
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
    },
    {
      scenario: "missing enabled flag",
      directReadback: { stats: unchecked.stats },
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
    },
    {
      scenario: "disabled",
      directReadback: disabled,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "token changed",
      rotateToken: true,
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.SKIPPED,
    },
    {
      scenario: "still protected",
      browserRejection: ALIYUN_SCRIPT_CHALLENGE_HTML,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "Turnstile required after recovery",
      browserRejection: tokenRequired,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "Turnstile verification wording",
      browserRejection: verificationRequired,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "Turnstile readback unavailable",
      browserRejection: tokenRequired,
      retryReadback: ALIYUN_SCRIPT_CHALLENGE_HTML,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "Turnstile readback checked",
      browserRejection: verificationRequired,
      retryReadback: checked,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    },
    {
      scenario: "Turnstile readback disabled",
      browserRejection: verificationRequired,
      retryReadback: disabled,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.FAILED,
    },
    {
      scenario: "confirmed after recovery",
      browserRejection: ALIYUN_SCRIPT_CHALLENGE_HTML,
      retryReadback: checked,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
  ] as const
  const fixtureOrigin = "https://new-api.example.invalid"
  const lostReply = "Lost browser response"
  it.each([
    { delayMs: 10, injectDeadline: false, dispatched: true },
    { delayMs: 50, injectDeadline: false, dispatched: false },
    { delayMs: 50, injectDeadline: true, dispatched: false },
  ])(
    "bounds a readback-based POST at content dispatch (delay=$delayMs ms, injected deadline=$injectDeadline)",
    async ({ delayMs, injectDeadline, dispatched }) => {
      const account = {
        ...createNewApiExecutionAccount(),
        site_url: fixtureOrigin,
        login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      }
      const endpoint = fixtureOrigin + AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
      const midnight = new Date().setHours(24, 0, 0, 0)
      const beforeSend = midnight - 20
      vi.useFakeTimers({ toFake: ["Date"], now: beforeSend })
      vi.stubGlobal("location", { origin: fixtureOrigin })
      onTestFinished(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      })
      const read = vi.fn(() =>
        HttpResponse.json({ success: true, data: unchecked }),
      )
      const claim = vi.fn(() => claimChallenge())
      server.use(http.get(endpoint, read), http.post(endpoint, claim))

      const browserFetch = vi.fn(async () =>
        Response.json({
          success: true,
          data: { checkin_date: formatLocalDayKey(), quota_awarded: 500 },
        }),
      )
      let receivedOptions: RequestInit | undefined
      let reply: TempWindowFetch | undefined
      const execute = vi
        .fn()
        .mockImplementation(
          async (
            message: ProtectionBypassExecuteRequest,
            hooks?: TempContextTaskLocalHooks,
          ) => {
            if (message.task.kind !== TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch)
              throw new Error("Expected browser API fetch")
            if (!hooks?.beforeFetchDispatch)
              throw new Error("Missing replay guard")
            await hooks.beforeFetchDispatch()
            const { fetchUrl, fetchOptions } = structuredClone(
              message.task.params,
            )
            receivedOptions = fetchOptions
            vi.setSystemTime(beforeSend + delayMs)
            const fetchSpy = vi
              .spyOn(globalThis, "fetch")
              .mockImplementation(browserFetch)
            try {
              reply = await new Promise<TempWindowFetch>((resolve) => {
                handlePerformTempWindowFetch(
                  {
                    expectedOrigin: fixtureOrigin,
                    fetchUrl,
                    fetchOptions: injectDeadline
                      ? { ...fetchOptions, dispatchDeadlineAt: midnight }
                      : fetchOptions,
                  },
                  resolve,
                )
              })
              return reply
            } finally {
              fetchSpy.mockRestore()
            }
          },
        )
      onTestFinished(registerBackgroundProtectionBypassExecutor({ execute }))
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount: createMergingRevalidate(account).revalidateAccount,
      })
      expect(claim).toHaveBeenCalledOnce()
      expect(execute).toHaveBeenCalledOnce()
      expect(browserFetch).toHaveBeenCalledTimes(dispatched ? 1 : 0)
      expect(reply?.transportLifecycle).toEqual({
        upstreamRequestDispatched: dispatched,
        upstreamResponseReceived: dispatched,
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: dispatched
          ? { status: CHECKIN_RESULT_STATUS.SUCCESS }
          : {
              status: CHECKIN_RESULT_STATUS.UNCERTAIN,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
            },
      })
      expect(read).toHaveBeenCalledTimes(2)
      if (!injectDeadline)
        expect(receivedOptions).toMatchObject({
          method: "POST",
          dispatchDeadlineAt: midnight,
        })
    },
  )

  const configuredClaims = [
    {
      siteUrl: ANYROUTER_CONSOLE.origin,
      login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
    },
    ...Object.values(NEW_API_OAUTH_PROVIDERS).map((methodId) => ({
      siteUrl: fixtureOrigin,
      login: { methodId },
    })),
    {
      siteUrl: fixtureOrigin,
      login: {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "target", password: "fixture" },
      },
    },
  ].flatMap(({ siteUrl, login }) =>
    configuredClaimScenarios.map((scenario) => ({
      ...scenario,
      siteUrl,
      login,
      method: login.methodId,
    })),
  )
  it.each([
    ...configuredClaims,
    ...[
      { scenario: "unchecked", directReadback: unchecked },
      { scenario: "checked", directReadback: checked },
      { scenario: "disabled", directReadback: disabled },
    ].map(({ scenario, directReadback }) => ({
      siteUrl: fixtureOrigin,
      login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      method: "Linux DO",
      scenario: `midnight in claim readback: ${scenario}`,
      directReadback,
      rolloverDuringClaimReadback: true,
      methods: ["GET", "GET", "GET"],
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    })),
    {
      siteUrl: fixtureOrigin,
      login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      method: "Linux DO",
      scenario: "midnight before initial dispatch",
      rolloverBeforeClaim: true,
      methods: retryClaim,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    ...[
      { scenario: "lost reply", browserRejection: lostReply },
      {
        scenario: "no login lost reply",
        browserRejection: lostReply,
        tokenOnly: true,
      },
      { scenario: "challenge", browserRejection: ALIYUN_SCRIPT_CHALLENGE_HTML },
      { scenario: "rejection", browserRejection: verificationRequired },
      {
        scenario: "edge block",
        browserRejection: lostReply,
        edgeInterception: true,
      },
      {
        scenario: "no login",
        browserRejection: ALIYUN_SCRIPT_CHALLENGE_HTML,
        tokenOnly: true,
      },
    ].map(({ scenario, browserRejection, edgeInterception, tokenOnly }) => ({
      siteUrl: fixtureOrigin,
      login: tokenOnly
        ? undefined
        : { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      method: tokenOnly ? "token only" : "Linux DO",
      scenario: `midnight during readback: ${scenario}`,
      browserRejection,
      edgeInterception: Boolean(edgeInterception),
      retryReadback: checked,
      rolloverDuringReadback: true,
      methods:
        edgeInterception || tokenOnly
          ? ["GET", "POST", "GET", "GET"]
          : [...verifyRetry, "GET"],
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    })),
    {
      siteUrl: fixtureOrigin,
      login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      method: "Linux DO",
      scenario: "same-day readback after lost reply",
      browserRejection: lostReply,
      retryReadback: checked,
      methods: verifyRetry,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    ...[
      {
        retryReadback: checked,
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        reconciliation: "checked",
      },
      {
        retryReadback: unchecked,
        status: CHECKIN_RESULT_STATUS.FAILED,
        reconciliation: "not_checked",
      },
      {
        retryReadback: ALIYUN_SCRIPT_CHALLENGE_HTML,
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reconciliation: "unavailable",
      },
    ].map(({ retryReadback, status, reconciliation }) => ({
      siteUrl: fixtureOrigin,
      login: undefined,
      method: "token only",
      scenario: `lost reply same day: ${reconciliation}`,
      browserRejection: lostReply,
      retryReadback,
      methods: ["GET", "POST", "GET"],
      status,
      reconciliation,
    })),
    {
      siteUrl: fixtureOrigin,
      login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
      method: "Linux DO",
      scenario: "day changed after readback",
      crossMidnight: true,
      methods: readOnly,
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    },
    {
      siteUrl: ANYROUTER_CONSOLE.origin,
      login: undefined,
      method: "token only",
      scenario: "no login",
      methods: ["GET", "POST"],
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
  ])(
    "reconciles a challenged New API daily claim on $siteUrl with $method ($scenario)",
    async (testCase) => {
      const {
        methods,
        status,
        siteUrl,
        login,
        directReadback,
        retryReadback,
        browserRejection,
        edgeInterception,
        rotateToken,
        crossMidnight,
        rolloverDuringReadback,
        rolloverDuringClaimReadback,
        rolloverBeforeClaim,
      } = {
        directReadback: unchecked,
        retryReadback: unchecked,
        browserRejection: undefined,
        edgeInterception: false,
        rotateToken: false,
        crossMidnight: false,
        rolloverDuringReadback: false,
        rolloverDuringClaimReadback: false,
        rolloverBeforeClaim: false,
        ...testCase,
      }
      const account = {
        ...createNewApiExecutionAccount(),
        site_url: siteUrl,
        login,
      }
      const endpoint = `${account.site_url}${AUTO_CHECKIN_USER_CHECKIN_ENDPOINT}`
      const claim = vi.fn(() => claimChallenge(edgeInterception))
      const read = vi.fn(() => claimChallenge())
      server.use(
        http.get(endpoint, read),
        http.post(endpoint, claim),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
      )
      const requests: string[] = []
      const advanceToTomorrow = () => {
        const tomorrow = new Date()
        tomorrow.setDate(tomorrow.getDate() + 1)
        vi.useFakeTimers({ toFake: ["Date"], now: tomorrow })
        onTestFinished(() => {
          vi.useRealTimers()
        })
      }
      const recover = vi
        .fn()
        .mockImplementation(
          async (
            message: ProtectionBypassExecuteRequest,
            hooks?: TempContextTaskLocalHooks,
          ) => {
            if (message.task.kind !== TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch)
              throw new Error("Expected browser API fetch")
            const { fetchOptions } = message.task.params
            if (!fetchOptions?.method)
              throw new Error("Missing browser request method")
            if (fetchOptions.method === "GET" || !login || edgeInterception)
              expect(fetchOptions).not.toHaveProperty("dispatchDeadlineAt")
            expect(fetchOptions).toMatchObject({
              credentials: "include",
              redirect: "error",
              headers: {
                Authorization: "Bearer test-token",
                "New-API-User": String(account.account_info.id),
              },
            })
            await hooks?.beforeFetchDispatch?.()
            requests.push(fetchOptions.method)
            const ok = { success: true, status: 200 }
            if (fetchOptions.method === "POST") {
              if (browserRejection === lostReply)
                return { success: false, error: lostReply }
              if (browserRejection === ALIYUN_SCRIPT_CHALLENGE_HTML)
                return { ...ok, data: browserRejection }
              return {
                ...ok,
                data: browserRejection
                  ? { success: false, message: browserRejection }
                  : {
                      success: true,
                      data: {
                        checkin_date: formatLocalDayKey(),
                        quota_awarded: 500,
                      },
                    },
              }
            }
            if (
              (rolloverDuringReadback && requests.at(-2) === "POST") ||
              (rolloverDuringClaimReadback && requests.length === 2)
            ) {
              advanceToTomorrow()
              return { ...ok, data: { success: true, data: unchecked } }
            }
            const readback = requests.includes("POST")
              ? retryReadback
              : directReadback
            const data = requests.length === 1 ? unchecked : readback
            return {
              ...ok,
              data:
                data === ALIYUN_SCRIPT_CHALLENGE_HTML
                  ? data
                  : { success: true, data },
            }
          },
        )
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )

      const { revalidateAccount } = createMergingRevalidate(account)
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        async revalidateAccount(config) {
          const latest = await revalidateAccount(config)
          if (rolloverBeforeClaim && requests.length === 1) advanceToTomorrow()
          if (crossMidnight && requests.length >= 2) advanceToTomorrow()
          if (rotateToken && requests.length >= 2) {
            return {
              ...latest,
              account_info: {
                ...latest.account_info,
                access_token: "new-token",
              },
            }
          }
          return latest
        },
      })

      expect(claim).toHaveBeenCalledOnce()
      expect(read).toHaveBeenCalledTimes(
        methods.filter((method) => method === "GET").length,
      )
      expect(requests).toEqual(methods)
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status },
      })
      if (rolloverDuringReadback || rolloverDuringClaimReadback) {
        expect(outcome).toMatchObject({ confirmation: { kind: "unavailable" } })
      }
      if (requests.includes("POST"))
        expect(recover).toHaveBeenCalledTimes(methods.length)
      if (status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED) {
        expect(outcome).toMatchObject({
          confirmation: {
            status: { today: CHECK_IN_METHOD_TODAY_STATUSES.Checked },
          },
        })
      } else if ("reasonCode" in testCase) {
        expect(outcome).toMatchObject({
          result: { reasonCode: testCase.reasonCode },
        })
      } else if ("reconciliation" in testCase) {
        expect(outcome).toMatchObject({
          result: { reconciliation: testCase.reconciliation },
        })
      } else if (status === CHECKIN_RESULT_STATUS.FAILED && browserRejection) {
        expect(outcome).toMatchObject({
          retryable: false,
          confirmation:
            retryReadback === ALIYUN_SCRIPT_CHALLENGE_HTML
              ? { kind: "unavailable" }
              : {
                  status: { today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked },
                },
          result: {
            reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            ...(browserRejection === ALIYUN_SCRIPT_CHALLENGE_HTML
              ? {}
              : { rawMessage: browserRejection }),
            messageKey:
              AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinVerificationRequired,
            messageParams: {
              checkInUrl: `${siteUrl}/console/personal`,
            },
          },
        })
      }
    },
  )

  it.each([
    { scenario: "granted", status: CHECKIN_RESULT_STATUS.SUCCESS },
    {
      scenario: "already recorded",
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    },
    {
      scenario: "route edited",
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    },
    {
      scenario: "token rotated",
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    },
    {
      scenario: "auth changed",
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    },
    {
      scenario: "still protected",
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    },
    {
      scenario: "readback unavailable",
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    },
    {
      scenario: "manual verification",
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    },
    {
      scenario: "account rejected",
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
    },
  ])(
    "uses one browser POST for a challenged New API daily claim ($scenario)",
    async ({ scenario, status, reasonCode }) => {
      const account = createNewApiExecutionAccount()
      const endpoint = `${account.site_url}${AUTO_CHECKIN_USER_CHECKIN_ENDPOINT}`
      const alreadyRecorded = scenario === "already recorded"
      const claim = vi.fn(({ request }: { request: Request }) => {
        expect(request.credentials).toBe("omit")
        expect(request.headers.get("authorization")).toBe("Bearer test-token")
        return HttpResponse.html(ALIYUN_SCRIPT_CHALLENGE_HTML)
      })
      const identity = vi.fn(() => new HttpResponse(null, { status: 404 }))
      let reads = 0
      server.use(
        http.get(endpoint, () => {
          reads++
          if (reads > 1 && scenario === "readback unavailable")
            return new HttpResponse(null, { status: 503 })
          return HttpResponse.json({
            success: true,
            data: {
              enabled: true,
              stats: { checked_in_today: reads > 1 && alreadyRecorded },
            },
          })
        }),
        http.get(`${account.site_url}/api/user/self`, identity),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
        http.post(endpoint, claim),
      )

      const browserClaim = vi.fn()
      const recover = vi
        .fn()
        .mockImplementation(
          async (
            message: { task: { params: unknown } },
            hooks?: { beforeFetchDispatch?: () => Promise<void> },
          ) => {
            expect(message.task.params).toMatchObject({
              fetchUrl: endpoint,
              fetchOptions: {
                method: "POST",
                credentials: "include",
                redirect: "error",
                headers: {
                  Authorization: "Bearer test-token",
                  "New-API-User": String(account.account_info.id),
                },
              },
            })
            await hooks?.beforeFetchDispatch?.()
            browserClaim()
            if (
              scenario === "still protected" ||
              scenario === "readback unavailable"
            )
              return {
                success: true,
                status: 200,
                data: ALIYUN_SCRIPT_CHALLENGE_HTML,
              }
            if (scenario === "account rejected")
              return {
                success: false,
                status: 401,
                data: {
                  success: false,
                  message: "Saved user does not match login session",
                },
              }
            if (scenario === "manual verification")
              return {
                success: true,
                status: 200,
                data: {
                  success: false,
                  message: tokenRequired,
                },
              }
            if (alreadyRecorded)
              return {
                success: true,
                status: 200,
                data: { success: false, message: "Already checked in today" },
              }
            return { success: true, status: 200, data: { success: true } }
          },
        )
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )
      let reloads = 0
      const accountEdited = status === CHECKIN_RESULT_STATUS.SKIPPED
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        ...(accountEdited
          ? {
              async revalidateAccount(checkIn = account.checkIn) {
                reloads++
                if (reloads === 1) return { ...account, checkIn }
                if (scenario === "auth changed")
                  return {
                    ...account,
                    checkIn,
                    authType: AuthTypeEnum.Cookie,
                    cookieAuth: { sessionCookie: "session=updated" },
                  }
                if (scenario === "token rotated")
                  return {
                    ...account,
                    checkIn,
                    account_info: {
                      ...account.account_info,
                      access_token: "updated-token",
                    },
                  }
                return {
                  ...account,
                  checkIn: {
                    ...checkIn,
                    routeOverrides: {
                      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
                        path: "/api/user/other-checkin",
                        source: CHECK_IN_ROUTE_OVERRIDE_SOURCES.Manual,
                        observedAt: Date.now(),
                      },
                    },
                  },
                }
              },
            }
          : {}),
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status, ...(reasonCode ? { reasonCode } : {}) },
      })
      expect(recover).toHaveBeenCalledOnce()
      expect(browserClaim).toHaveBeenCalledTimes(accountEdited ? 0 : 1)
      expect(identity).not.toHaveBeenCalled()
      expect(claim).toHaveBeenCalledOnce()
      if (scenario === "granted") expect(reads).toBe(1)
      if (scenario === "manual verification")
        expect(outcome).toMatchObject({
          result: {
            messageKey: undefined,
            rawMessage: "Turnstile token is required",
          },
        })
    },
  )

  it.each([
    {
      readback: "unavailable",
      checked: undefined,
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    },
    {
      readback: "checked",
      checked: true,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      readback: "configured login with a custom route",
      configured: true,
      checked: false,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    },
    {
      readback: "configured login with Cookie authentication",
      configured: true,
      cookie: true,
      checked: false,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    },
    {
      readback: "unavailable after confirmed edge interception",
      checked: undefined,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      edgeInterception: true,
    },
  ])(
    "does not replay a challenged New API POST outside token recovery ($readback)",
    async ({
      checked,
      status,
      reasonCode,
      edgeInterception,
      configured,
      cookie,
    }) => {
      const account = createNewApiExecutionAccount()
      if (configured)
        account.login = { methodId: ACCOUNT_LOGIN_PROVIDERS.Github }
      const path = cookie
        ? AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
        : "/api/user/custom-checkin"
      if (cookie) {
        account.authType = AuthTypeEnum.Cookie
        account.cookieAuth = { sessionCookie: "session=fixture" }
      } else {
        account.checkIn.routeOverrides = {
          [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
            path,
            source: CHECK_IN_ROUTE_OVERRIDE_SOURCES.Manual,
            observedAt: Date.now(),
          },
        }
      }
      const endpoint = `${account.site_url}${path}`
      const claim = vi.fn(() => claimChallenge(edgeInterception))
      let reads = 0
      server.use(
        http.get(endpoint, () => {
          reads++
          if (reads > 1 && checked === undefined)
            return new HttpResponse(null, { status: 503 })
          return HttpResponse.json({
            success: true,
            data: {
              enabled: true,
              stats: { checked_in_today: reads > 1 && checked },
            },
          })
        }),
        http.get(`${account.site_url}/api/status`, () =>
          HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
        ),
        http.post(endpoint, claim),
      )
      const recover = vi.fn()
      if (edgeInterception)
        recover.mockRejectedValue(
          new ApiError(
            "Browser recovery permission required",
            undefined,
            path,
            API_ERROR_CODES.TEMP_WINDOW_PERMISSION_REQUIRED,
          ),
        )
      onTestFinished(
        registerBackgroundProtectionBypassExecutor({ execute: recover }),
      )

      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(
        outcome,
        JSON.stringify({ outcome, recoveryCalls: recover.mock.calls.length }),
      ).toMatchObject({
        kind: "executed",
        result: {
          status,
          ...(reasonCode ? { reasonCode } : {}),
        },
      })
      expect(reads).toBeGreaterThan(1)
      expect(claim).toHaveBeenCalledOnce()
      expect(recover).toHaveBeenCalledTimes(edgeInterception ? 1 : 0)
    },
  )

  it.each([404, 405])(
    "reports AnyRouter HTTP %s as an endpoint failure without retrying or losing its matched method",
    async (statusCode) => {
      const account = buildSiteAccount({
        site_type: SITE_TYPES.ANYROUTER,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.ANYROUTER,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      })
      const request = vi
        .spyOn(newApiFamilyRequests, "envelope")
        .mockImplementation(async (_request, { endpoint }) => {
          throw new ApiError("Request rejected", statusCode, endpoint)
        })

      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        result: {
          status: "failed",
          reasonCode: "endpoint_unavailable",
          messageKey: "autoCheckin:providerFallback.endpointNotSupported",
        },
        retryable: false,
      })
      expect(request).toHaveBeenCalledTimes(1)
      expect(request.mock.calls[0]?.[1].endpoint).toBe("/api/user/sign_in")
      expect(
        resolveSelectedCheckInMethod({
          config: account.checkIn,
          siteType: account.site_type,
        }),
      ).toBe(AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn)
      if (outcome.kind !== "executed")
        throw new Error("Expected check-in execution")
      expect(isSiteTypeRelatedSkipReason(outcome.result.reasonCode!)).toBe(
        false,
      )
      const details = buildCheckInFeedbackDetails(
        {
          siteType: account.site_type,
          baseUrl: account.site_url,
          checkIn: account.checkIn,
          execution: outcome.result,
        },
        { version: "test", platform: "test" },
      )
      expect(details).toContain("endpoint_unavailable")
      expect(details).not.toContain("no_provider")
    },
  )

  it("retires the hosted legacy method while keeping the saved account intact", async () => {
    const account = buildSiteAccount({
      site_url: "https://anyrouter.top",
      site_type: SITE_TYPES.ANYROUTER,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const claim = vi.spyOn(newApiFamilyRequests, "envelope")

    await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(claim).not.toHaveBeenCalled()
    expect(account.checkIn.selection.methodId).toBe(
      AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
    )
  })

  it("skips the retired hosted method for an account without an Access Token", async () => {
    const base = buildSiteAccount()
    const account = buildSiteAccount({
      site_type: SITE_TYPES.ANYROUTER,
      site_url: "https://anyrouter.top",
      account_info: { ...base.account_info, access_token: "" },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const request = vi.spyOn(newApiFamilyRequests, "envelope")

    const outcome = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(outcome).toEqual({
      kind: "skipped",
      reason: "method_unavailable",
    })
    expect(request).not.toHaveBeenCalled()
  })

  it("keeps generic provider status reads passive during execution admission", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    const context = createExecutionContext()
    const read = vi
      .spyOn(registration.provider, "getStatus")
      .mockImplementation(async () => ({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      }))
    vi.spyOn(registration.provider, "checkIn").mockResolvedValue({
      status: "uncertain",
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })

    await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context,
    })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read.mock.calls[0]?.[0]).not.toHaveProperty("authenticationRecovery")
    expect(read.mock.calls[1]?.[0]).not.toHaveProperty("authenticationRecovery")

    read.mockClear()
    await refreshSelectedStatus({
      config: account.checkIn,
      siteType: account.site_type,
      account,
    })
    expect(read).toHaveBeenCalledOnce()
    expect(read.mock.calls[0]?.[0]).not.toHaveProperty("authenticationRecovery")

    read.mockClear()
    await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: false,
      context,
    })
    expect(read).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: "uses the new day's unchecked admission after yesterday's checked response",
      firstChecked: true,
      secondChecked: false,
      rollover: "once",
    },
    {
      name: "skips mutation after the new day's checked admission replaces yesterday's unchecked response",
      firstChecked: false,
      secondChecked: true,
      rollover: "once",
    },
    {
      name: "blocks authoritative admission when both bounded reads cross midnight",
      firstChecked: false,
      secondChecked: false,
      rollover: "twice",
    },
    {
      name: "uses one status read when ordinary admission stays in the same day",
      firstChecked: false,
      secondChecked: false,
      rollover: "none",
    },
  ])(
    "ordinary status admission: $name",
    async ({ firstChecked, secondChecked, rollover }) => {
      const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
      const nextDayAt = startedAt + 2_000
      vi.useFakeTimers()
      vi.setSystemTime(startedAt)
      try {
        const methodId = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn
        const registration = autoCheckinMethodRegistry.resolveById(methodId)!
        const account = buildSiteAccount({
          site_type: SITE_TYPES.SUB2API,
          checkIn: {
            automaticExecutionEnabled: true,
            selection: { mode: "manual", methodId },
            methodKnowledge: {
              methods: {
                [methodId]: {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt: startedAt },
                  },
                },
              },
            },
          },
        })
        const firstStatus = {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: firstChecked
            ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
            : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: startedAt,
          },
        }
        const secondStatus = {
          ...firstStatus,
          today: secondChecked
            ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
            : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: { ...firstStatus.evidence, observedAt: nextDayAt },
        }
        const read = vi
          .spyOn(registration.provider, "getStatus")
          .mockImplementationOnce(async () => {
            if (rollover !== "none") vi.setSystemTime(nextDayAt)
            return firstStatus
          })
          .mockImplementationOnce(async () => {
            if (rollover === "twice") vi.setSystemTime(nextDayAt + 86_400_000)
            return secondStatus
          })
        const mutate = vi
          .spyOn(registration.provider, "checkIn")
          .mockImplementation(async (_account, context) =>
            context.statusProof?.today ===
            CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
              ? { status: "success" }
              : {
                  status: "failed",
                  reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
                },
          )
        const { revalidateAccount, currentConfig } =
          createMergingRevalidate(account)

        const result = await executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          revalidateAccount,
        })
        if (rollover === "twice") {
          expect(result).toMatchObject({
            kind: "blocked",
            reason: "status_unavailable",
            retryable: true,
          })
          expect(mutate).not.toHaveBeenCalled()
          expect(revalidateAccount).not.toHaveBeenCalled()
        } else {
          const admittedStatus =
            rollover === "none" ? firstStatus : secondStatus
          expect(
            currentConfig().methodKnowledge.methods[methodId]?.status,
          ).toEqual(admittedStatus)
          if (secondChecked) {
            expect(result).toMatchObject({
              kind: "skipped",
              reason: "already_checked",
            })
            expect(mutate).not.toHaveBeenCalled()
          } else {
            expect(result).toMatchObject({
              kind: "executed",
              result: { status: "success" },
            })
            expect(mutate).toHaveBeenCalledOnce()
            expect(mutate.mock.calls[0]?.[1].statusProof).toEqual(
              admittedStatus,
            )
          }
        }
        expect(read).toHaveBeenCalledTimes(rollover === "none" ? 1 : 2)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it.each([false, true])(
    "preserves optional unavailable status policy after admission rollover (requires proof: %s)",
    async (requiresProof) => {
      const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
      vi.useFakeTimers()
      vi.setSystemTime(startedAt)
      try {
        const registration = autoCheckinMethodRegistry.resolveById(
          AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
        )!
        const account = buildSiteAccount({
          site_type: SITE_TYPES.VELOERA,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.VELOERA,
            supported: true,
            automaticExecutionEnabled: true,
          }),
        })
        const read = vi
          .spyOn(registration.provider, "getStatus")
          .mockImplementationOnce(async () => {
            vi.setSystemTime(startedAt + 2_000)
            return {
              outcome: "known",
              availability: "enabled",
              today: "checked",
              evidence: { source: "probe", observedAt: startedAt },
            }
          })
          .mockResolvedValueOnce(undefined)
        const mutate = vi
          .spyOn(registration.provider, "checkIn")
          .mockResolvedValue({ status: "success" })
        const result = await executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          requireStatusConfirmationBeforeMutation: requiresProof,
        })
        if (requiresProof) {
          expect(result).toMatchObject({
            kind: "blocked",
            reason: "status_unavailable",
            retryable: true,
          })
          expect(mutate).not.toHaveBeenCalled()
        } else {
          expect(result).toMatchObject({
            kind: "executed",
            result: { status: "success" },
          })
          expect(mutate).toHaveBeenCalledOnce()
          expect(mutate.mock.calls[0]?.[1].statusProof).toBeUndefined()
        }
        expect(read).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("allows Xingya to confirm status inside its configured login session", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      "xingya:daily-checkin",
    )!
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      site_url: "https://xingya.site",
      authType: AuthTypeEnum.Cookie,
      login: {
        methodId: "password",
        credentials: { username: "fixture", password: "fixture-password" },
      },
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "manual", methodId: "xingya:daily-checkin" },
        methodKnowledge: {
          methods: {
            "xingya:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 100 },
              },
            },
          },
        },
      },
    })
    vi.spyOn(registration.provider, "getStatus").mockRejectedValue({
      statusCode: 401,
    })
    const execute = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(execute).toHaveBeenCalledOnce()
  })

  it.each([
    ["无权进行此操作，权限不足", "permission_denied"],
    ["Permission denied. Insufficient privileges.", "permission_denied"],
    ["Invalid response payload", "status_unavailable"],
  ])(
    "does not send a first New API mutation after a failed read: %s",
    async (message, reason) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
        new ApiError(
          message,
          200,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
      )
      const mutation = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })
      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })
      expect(result).toMatchObject({ reason })
      expect(mutation).not.toHaveBeenCalled()
    },
  )

  it("turns a pre-registry support result into canonical evidence and selection", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })

    expect(
      resolveSelectedCheckInMethod({ config, siteType: SITE_TYPES.NEW_API }),
    ).toBe("new-api:daily-checkin")
    expect(
      config.methodKnowledge.methods["new-api:daily-checkin"]?.detection,
    ).toEqual({
      outcome: "matched",
      evidence: { source: "compatibility_registration" },
    })
  })

  it("does not invent compatibility evidence when Sub2API support is unconfirmed", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.SUB2API,
      supported: false,
      automaticExecutionEnabled: false,
    })

    expect(config).toMatchObject({
      automaticExecutionEnabled: false,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
    })
    expect(config.selection).not.toHaveProperty("methodId")
  })

  it.each([
    {
      name: "selected enabled account",
      supported: true,
      automaticExecutionEnabled: true,
      accountDisabled: false,
      expected: true,
    },
    {
      name: "account without a selection",
      supported: false,
      automaticExecutionEnabled: true,
      accountDisabled: false,
      expected: false,
    },
    {
      name: "account without automatic intent",
      supported: true,
      automaticExecutionEnabled: false,
      accountDisabled: false,
      expected: false,
    },
    {
      name: "disabled account",
      supported: true,
      automaticExecutionEnabled: true,
      accountDisabled: true,
      expected: false,
    },
  ])("derives automatic check-in setup once: $name", (testCase) => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: testCase.supported,
      automaticExecutionEnabled: testCase.automaticExecutionEnabled,
    })

    expect(
      isAutomaticCheckInConfiguredForAccount({
        config,
        siteType: SITE_TYPES.NEW_API,
        accountDisabled: testCase.accountDisabled,
      }),
    ).toBe(testCase.expected)
  })

  it("stores a compatibility status only on the selected method", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.VELOERA,
      supported: true,
      automaticExecutionEnabled: true,
    })
    const updated = mergeCompatibilityCheckInStatus({
      config,
      methodId: "veloera:daily-checkin",
      isCheckedInToday: true,
      observedAt: 123,
    })

    expect(
      getSelectedCheckInStatus({
        config: updated,
        siteType: SITE_TYPES.VELOERA,
      }),
    ).toEqual({
      outcome: "known",
      today: "checked",
      evidence: { source: "probe", observedAt: 123 },
    })
  })
  it("records a successful selected method with execution evidence", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    const originalSnapshot = structuredClone(config)
    const updated = markSelectedCheckInExecuted({
      config,
      siteType: SITE_TYPES.NEW_API,
      observedAt: 456,
    })

    expect(
      getSelectedCheckInStatus({
        config: updated,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toEqual({
      outcome: "known",
      today: "checked",
      evidence: { source: "execution", observedAt: 456 },
    })
    expect(config).toEqual(originalSnapshot)
    expect(updated).not.toBe(config)
  })

  it("preserves the verification metadata recorded by the last probe when an execution completes", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    config.methodKnowledge.methods["new-api:daily-checkin"]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      requiresManualVerification: true,
      evidence: { source: "probe", observedAt: 100 },
    }

    const updated = markSelectedCheckInExecuted({
      config,
      siteType: SITE_TYPES.NEW_API,
      observedAt: 456,
    })

    expect(
      getSelectedCheckInStatus({
        config: updated,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toEqual({
      outcome: "known",
      availability: "enabled",
      today: "checked",
      requiresManualVerification: true,
      evidence: { source: "execution", observedAt: 456 },
    })
  })

  it("preserves known method availability when refreshing boolean daily status", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    config.methodKnowledge.methods["new-api:daily-checkin"]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: "disabled",
      today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
      evidence: { source: "probe", observedAt: 100 },
    }

    const updated = mergeCompatibilityCheckInStatus({
      config,
      methodId: "new-api:daily-checkin",
      isCheckedInToday: false,
      observedAt: 200,
    })

    expect(
      updated.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).toMatchObject({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: "disabled",
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: { source: "probe", observedAt: 200 },
    })
  })

  it("refreshes only the selected method from a canonical account", async () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.WONG_GONGYI,
      supported: true,
      automaticExecutionEnabled: false,
    })
    const seenMethodIds: string[] = []

    const updated = await refreshSelectedStatus({
      config,
      siteType: SITE_TYPES.WONG_GONGYI,
      observedAt: 654,
      readStatus: async (methodId) => {
        seenMethodIds.push(methodId)
        return false
      },
    })

    expect(seenMethodIds).toEqual(["wong-gongyi:daily-checkin"])
    expect(
      updated.methodKnowledge.methods["wong-gongyi:daily-checkin"]?.status,
    ).toEqual({
      outcome: "known",
      today: "not_checked",
      evidence: { source: "probe", observedAt: 654 },
    })
  })

  it("discovers a unique method and reuses its status observation", async () => {
    const getStatus = vi.fn()
    const registry = createAutoCheckinMethodRegistry([
      {
        id: "new-api:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => ({
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 100 },
            },
            status: {
              outcome: "known",
              availability: "disabled",
              today: "not_checked",
              evidence: { source: "probe", observedAt: 100 },
            },
          }),
          getStatus,
          checkIn: async () => ({ status: "success" }),
        },
      },
      {
        id: "veloera:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => ({
            outcome: "unsupported",
            evidence: { source: "probe", observedAt: 100 },
          }),
          checkIn: async () => ({ status: "success" }),
        },
      },
    ])
    const account = buildSiteAccount({ site_type: SITE_TYPES.NEW_API })
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: false,
      automaticExecutionEnabled: false,
    })

    const result = await discoverCheckInMethods({
      account,
      config,
      registry,
      observedAt: 100,
    })

    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: "new-api:daily-checkin",
    })
    expect(result.config.selection).toEqual({
      mode: "automatic",
      methodId: "new-api:daily-checkin",
    })
    expect(
      result.config.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).toMatchObject({ availability: "disabled", today: "not_checked" })
    expect(getStatus).not.toHaveBeenCalled()
  })

  it("flags every candidate as timed out when the deadline is already exhausted", async () => {
    const registry = createAutoCheckinMethodRegistry([
      {
        id: "new-api:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => ({
            outcome: "matched",
            evidence: { source: "probe", observedAt: 200 },
          }),
          checkIn: async () => ({ status: "success" }),
        },
      },
    ])
    const account = buildSiteAccount({ site_type: SITE_TYPES.NEW_API })
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })

    const result = await discoverCheckInMethods({
      account,
      config,
      registry,
      observedAt: 200,
      deadlineMs: 0,
    })

    expect(result.timedOutMethodIds).toEqual(["new-api:daily-checkin"])
    expect(result.decision.outcome).toBe("unknown")
  })

  it("keeps manual selection sticky across an incomplete discovery", async () => {
    const abortSpy = vi.fn()
    const registry = createAutoCheckinMethodRegistry([
      {
        id: "new-api:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => ({
            outcome: "matched",
            evidence: { source: "probe", observedAt: 200 },
          }),
          checkIn: async () => ({ status: "success" }),
        },
      },
      {
        id: "veloera:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async ({ signal }) =>
            new Promise<never>(() =>
              signal?.addEventListener("abort", abortSpy),
            ),
          checkIn: async () => ({ status: "success" }),
        },
      },
    ])
    const account = buildSiteAccount({ site_type: SITE_TYPES.NEW_API })
    const automatic = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    const config = setCheckInSelection({
      config: automatic,
      siteType: SITE_TYPES.NEW_API,
      mode: "manual",
      methodId: "new-api:daily-checkin",
      registry,
    })

    const result = await discoverCheckInMethods({
      account,
      config,
      registry,
      observedAt: 200,
      perAdapterTimeoutMs: 1,
      deadlineMs: 20,
    })

    expect(result.decision.outcome).toBe("unknown")
    expect(result.timedOutMethodIds).toEqual(["veloera:daily-checkin"])
    expect(abortSpy).toHaveBeenCalledOnce()
    expect(result.config.selection).toEqual({
      mode: "manual",
      methodId: "new-api:daily-checkin",
    })
  })

  it.each([
    {
      name: "multiple matches",
      outcomes: ["matched", "matched"] as const,
      decision: "ambiguous",
    },
    {
      name: "a match plus an unknown",
      outcomes: ["matched", "unknown"] as const,
      decision: "unknown",
    },
    {
      name: "all authoritative negatives",
      outcomes: ["unsupported", "unsupported"] as const,
      decision: "unsupported",
    },
  ])(
    "does not create a selection for $name",
    async ({ outcomes, decision }) => {
      const methodIds = [
        "xingya:daily-checkin",
        "veloera:daily-checkin",
      ] as const
      const registry = createAutoCheckinMethodRegistry(
        methodIds.map((id, index) => ({
          id,
          siteTypes: [SITE_TYPES.NEW_API],
          provider: {
            getReadiness: () => ({ ready: true }),
            detect: async () =>
              outcomes[index] === "matched"
                ? {
                    outcome: "matched" as const,
                    evidence: { source: "probe" as const, observedAt: 300 },
                  }
                : outcomes[index] === "unsupported"
                  ? {
                      outcome: "unsupported" as const,
                      evidence: { source: "probe" as const, observedAt: 300 },
                    }
                  : {
                      outcome: "unknown" as const,
                      reason: "network" as const,
                      attemptedAt: 300,
                    },
            checkIn: async () => ({ status: "success" as const }),
          },
        })),
      )

      const result = await discoverCheckInMethods({
        account: buildSiteAccount({ site_type: SITE_TYPES.NEW_API }),
        config: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: false,
          automaticExecutionEnabled: true,
        }),
        registry,
        observedAt: 300,
      })

      expect(result.decision.outcome).toBe(decision)
      expect(result.config.selection).toEqual({ mode: "automatic" })
    },
  )

  it("turns a network adapter failure into unknown without blocking discovery", async () => {
    const registry = createAutoCheckinMethodRegistry([
      {
        id: "new-api:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => {
            throw new TypeError("Failed to fetch")
          },
          checkIn: async () => ({ status: "success" }),
        },
      },
    ])

    const result = await discoverCheckInMethods({
      account: buildSiteAccount({ site_type: SITE_TYPES.NEW_API }),
      config: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: false,
        automaticExecutionEnabled: true,
      }),
      registry,
      observedAt: 400,
    })

    expect(result.detections["new-api:daily-checkin"]).toEqual({
      outcome: "unknown",
      reason: "network",
      attemptedAt: 400,
    })
    expect(result.config.selection).toEqual({ mode: "automatic" })
  })

  it("does not mislabel an unstructured discovery failure as a network problem", async () => {
    const registry = createAutoCheckinMethodRegistry([
      {
        id: "new-api:daily-checkin",
        siteTypes: [SITE_TYPES.NEW_API],
        provider: {
          getReadiness: () => ({ ready: true }),
          detect: async () => {
            throw new Error("Invalid response")
          },
          checkIn: async () => ({ status: "success" }),
        },
      },
    ])

    const result = await discoverCheckInMethods({
      account: buildSiteAccount({ site_type: SITE_TYPES.NEW_API }),
      config: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: false,
        automaticExecutionEnabled: true,
      }),
      registry,
      observedAt: 401,
    })

    expect(result.detections["new-api:daily-checkin"]).toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
  })

  it("keeps the newer confirmed snapshot during a failed-query merge and clears the failure after success", () => {
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })
    const confirmed = (observedAt: number) =>
      mergeCompatibilityCheckInStatus({
        config,
        methodId: "new-api:daily-checkin",
        isCheckedInToday: true,
        observedAt,
      })
    const failed = replaceCheckInMethodStatus({
      config: confirmed(100),
      methodId: "new-api:daily-checkin",
      status: { outcome: "unknown", reason: "network", attemptedAt: 300 },
    })
    const merged = mergeRefreshedCheckInStatus({
      latest: confirmed(200),
      refreshed: failed,
    })
    expect(
      merged.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).toMatchObject({
      outcome: "unknown",
      lastKnown: { evidence: { observedAt: 200 } },
    })
    const recovered = mergeRefreshedCheckInStatus({
      latest: merged,
      refreshed: confirmed(400),
    })
    expect(
      recovered.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).toMatchObject({ outcome: "known", evidence: { observedAt: 400 } })
    expect(
      recovered.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).not.toHaveProperty("lastKnown")
  })

  it.each(["missing", "unknown", "throws"])(
    "records a failed %s read without losing the last confirmed status",
    async (failure) => {
      const config = mergeCompatibilityCheckInStatus({
        config: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: false,
        }),
        methodId: "new-api:daily-checkin",
        isCheckedInToday: true,
        observedAt: 100,
      })
      const registration = autoCheckinMethodRegistry.resolveById(
        "new-api:daily-checkin",
      )!
      const original = registration.provider.getStatus
      registration.provider.getStatus =
        failure === "throws"
          ? vi.fn().mockRejectedValue(new Error("offline"))
          : vi.fn().mockResolvedValue(
              failure === "missing"
                ? undefined
                : {
                    outcome: "unknown",
                    reason: "permission_denied",
                    attemptedAt: 200,
                  },
            )
      const onOutcome = vi.fn()
      try {
        const updated = await refreshSelectedStatus({
          config,
          siteType: SITE_TYPES.NEW_API,
          account: buildSiteAccount({ checkIn: config }),
          observedAt: 200,
          onOutcome,
        })
        expect(onOutcome).toHaveBeenCalledWith("unavailable")
        expect(
          updated.methodKnowledge.methods["new-api:daily-checkin"]?.status,
        ).toMatchObject({
          outcome: "unknown",
          attemptedAt: 200,
          lastKnown: {
            outcome: "known",
            today: "checked",
            evidence: { observedAt: 100 },
          },
        })
      } finally {
        registration.provider.getStatus = original
      }
    },
  )

  it.each(["missing", "throws"])(
    "preserves confirmation after an injected %s status read",
    async (failure) => {
      const config = mergeCompatibilityCheckInStatus({
        config: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: false,
        }),
        methodId: "new-api:daily-checkin",
        isCheckedInToday: true,
        observedAt: 100,
      })
      const onOutcome = vi.fn()
      const updated = await refreshSelectedStatus({
        config,
        siteType: SITE_TYPES.NEW_API,
        observedAt: 200,
        onOutcome,
        readStatus:
          failure === "throws"
            ? vi.fn().mockRejectedValue(new Error("offline"))
            : vi.fn().mockResolvedValue(undefined),
      })
      expect(onOutcome).toHaveBeenCalledExactlyOnceWith("unavailable")
      expect(
        updated.methodKnowledge.methods["new-api:daily-checkin"]?.status,
      ).toMatchObject({
        outcome: "unknown",
        attemptedAt: 200,
        lastKnown: { today: "checked", evidence: { observedAt: 100 } },
      })
    },
  )

  it("leaves a matched method without status readback unchanged on refresh", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.ANYROUTER,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: false,
      }),
    })
    const original = structuredClone(account.checkIn)

    const updated = await refreshSelectedStatus({
      config: account.checkIn,
      siteType: account.site_type,
      account,
    })

    expect(updated).toEqual(original)
    expect(updated.selection).toEqual(account.checkIn.selection)
  })

  it("isolates a selected 404 without enumerating or replacing the selection", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const registration = autoCheckinMethodRegistry.resolveById(
      "new-api:daily-checkin",
    )!
    const originalGetStatus = registration.provider.getStatus
    registration.provider.getStatus = vi
      .fn()
      .mockRejectedValue({ statusCode: 404 })
    const enumerate = vi.spyOn(autoCheckinMethodRegistry, "getCandidates")
    const onOutcome = vi.fn()

    try {
      const updated = await refreshSelectedStatus({
        config: account.checkIn,
        siteType: account.site_type,
        account,
        observedAt: 500,
        onOutcome,
      })

      expect(onOutcome).toHaveBeenCalledOnce()
      expect(onOutcome).toHaveBeenCalledWith("unsupported")
      expect(enumerate).not.toHaveBeenCalled()
      expect(updated.selection).toEqual(account.checkIn.selection)
      expect(updated.methodKnowledge.lastFullDiscoveryAt).toBe(
        account.checkIn.methodKnowledge.lastFullDiscoveryAt,
      )
      expect(
        updated.methodKnowledge.methods["new-api:daily-checkin"]?.detection,
      ).toEqual({
        outcome: "unsupported",
        evidence: { source: "probe", observedAt: 500 },
      })
    } finally {
      registration.provider.getStatus = originalGetStatus
    }
  })

  it("reports an unavailable outcome when a status provider returns no result", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const registration = autoCheckinMethodRegistry.resolveById(
      "new-api:daily-checkin",
    )!
    const originalGetStatus = registration.provider.getStatus
    registration.provider.getStatus = vi.fn().mockResolvedValue(undefined)
    const onOutcome = vi.fn()

    try {
      await expect(
        refreshSelectedStatus({
          config: account.checkIn,
          siteType: account.site_type,
          account,
          onOutcome,
        }),
      ).resolves.toMatchObject({
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": { status: { outcome: "unknown" } },
          },
        },
      })
      expect(onOutcome).toHaveBeenCalledOnce()
      expect(onOutcome).toHaveBeenCalledWith("unavailable")
    } finally {
      registration.provider.getStatus = originalGetStatus
    }
  })

  it("reads a selected provider status and reports a successful outcome", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const registration = autoCheckinMethodRegistry.resolveById(
      "new-api:daily-checkin",
    )!
    const originalGetStatus = registration.provider.getStatus
    registration.provider.getStatus = vi.fn().mockResolvedValue({
      outcome: "known",
      today: "checked",
      evidence: { source: "probe", observedAt: 700 },
    })
    const onOutcome = vi.fn()

    try {
      const updated = await refreshSelectedStatus({
        config: account.checkIn,
        siteType: account.site_type,
        account,
        observedAt: 700,
        onOutcome,
      })

      expect(onOutcome).toHaveBeenCalledOnce()
      expect(onOutcome).toHaveBeenCalledWith("read")
      expect(
        updated.methodKnowledge.methods["new-api:daily-checkin"]?.status,
      ).toMatchObject({
        outcome: "known",
        today: "checked",
        evidence: { source: "probe", observedAt: 700 },
      })
    } finally {
      registration.provider.getStatus = originalGetStatus
    }
  })

  it("reports an unavailable outcome for non-HTTP status provider errors", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const registration = autoCheckinMethodRegistry.resolveById(
      "new-api:daily-checkin",
    )!
    const originalGetStatus = registration.provider.getStatus
    registration.provider.getStatus = vi
      .fn()
      .mockRejectedValue(new Error("network unavailable"))
    const onOutcome = vi.fn()

    try {
      await expect(
        refreshSelectedStatus({
          config: account.checkIn,
          siteType: account.site_type,
          account,
          onOutcome,
        }),
      ).resolves.toMatchObject({
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": { status: { outcome: "unknown" } },
          },
        },
      })
      expect(onOutcome).toHaveBeenCalledOnce()
      expect(onOutcome).toHaveBeenCalledWith("unavailable")
    } finally {
      registration.provider.getStatus = originalGetStatus
    }
  })

  it("merges user-owned draft fields without overwriting newer system facts", () => {
    const original = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
      customCheckIn: {
        url: "https://old.example.invalid/check-in",
        isCheckedInToday: false,
      },
    })
    const latest = markSelectedCheckInExecuted({
      config: original,
      siteType: SITE_TYPES.NEW_API,
      observedAt: 789,
    })
    latest.customCheckIn = {
      ...latest.customCheckIn,
      isCheckedInToday: true,
      lastCheckInDate: "2026-08-10",
    }
    const draft = {
      ...original,
      automaticExecutionEnabled: false,
      customCheckIn: {
        ...original.customCheckIn,
        url: "https://new.example.invalid/check-in",
      },
    }

    const merged = mergeUserOwnedCheckInDraft({ latest, draft })

    expect(merged.automaticExecutionEnabled).toBe(false)
    expect(merged.selection).toEqual(latest.selection)
    expect(merged.methodKnowledge).toEqual(latest.methodKnowledge)
    expect(merged.customCheckIn).toEqual({
      url: "https://new.example.invalid/check-in",
      isCheckedInToday: true,
      lastCheckInDate: "2026-08-10",
      redeemUrl: undefined,
      openRedeemWithCheckIn: undefined,
      turnstilePreTrigger: undefined,
    })
  })

  it("applies the account-level page-assistance override from the draft", () => {
    const latest = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })

    expect(
      mergeUserOwnedCheckInDraft({
        latest,
        draft: { ...latest, continueWhenVerificationRequired: true },
      }).continueWhenVerificationRequired,
    ).toBe(true)
    expect(
      mergeUserOwnedCheckInDraft({
        latest: { ...latest, continueWhenVerificationRequired: true },
        draft: {
          ...latest,
          continueWhenVerificationRequired: undefined,
        },
      }).continueWhenVerificationRequired,
    ).toBeUndefined()
  })

  it("clears a previously saved route when the draft removes it", () => {
    const latest = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    latest.routeOverrides = {
      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
        path: "/api/user/old",
        source: "manual",
        observedAt: 1,
      },
    }
    const draft = { ...latest, routeOverrides: undefined }

    expect(
      mergeUserOwnedCheckInDraft({ latest, draft }).routeOverrides,
    ).toBeUndefined()
    expect(latest.routeOverrides).toBeDefined()
  })

  it("accepts a relearned route when the draft path was not edited during discovery", () => {
    const base = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    base.routeOverrides = {
      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
        path: "/api/user/old",
        source: "discovery",
        observedAt: 1,
      },
    }
    const learnedRouteOverrides = {
      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
        path: "/api/user/new",
        source: "discovery" as const,
        observedAt: 2,
      },
    }
    const merged = mergeUserOwnedCheckInDraft({
      latest: { ...base, routeOverrides: learnedRouteOverrides },
      draft: base,
      learnedRouteOverrides,
      routeDiscoveryBase: base,
    })
    expect(merged.routeOverrides).toEqual(learnedRouteOverrides)
  })

  it("keeps a route the user entered instead of the stored one", () => {
    const latest = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    latest.routeOverrides = {
      "new-api:daily-checkin": {
        path: "/api/user/learned-earlier",
        source: "discovery",
        observedAt: 1,
      },
    }
    const draft = {
      ...latest,
      routeOverrides: {
        "new-api:daily-checkin": {
          path: "/api/user/daily-9f3k",
          source: "manual" as const,
          observedAt: 2,
        },
      },
    }

    const merged = mergeUserOwnedCheckInDraft({ latest, draft })

    expect(merged.routeOverrides).toEqual(draft.routeOverrides)
  })

  it("keeps a cleared route cleared while a learned one fills other methods", () => {
    const latest = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    const draft = {
      ...latest,
      routeOverrides: undefined,
    }

    const merged = mergeUserOwnedCheckInDraft({
      latest,
      draft,
      learnedRouteOverrides: {
        "new-api:daily-checkin": {
          path: "/api/user/daily-9f3k",
          source: "discovery",
          observedAt: 3,
        },
      },
    })

    expect(merged.routeOverrides).toEqual({
      "new-api:daily-checkin": {
        path: "/api/user/daily-9f3k",
        source: "discovery",
        observedAt: 3,
      },
    })
    expect(latest.routeOverrides).toBeUndefined()
  })

  it("does not apply an older discovery round with the same timestamp", () => {
    const latest = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    latest.methodKnowledge.lastFullDiscoveryAt = 500
    const draft = structuredClone(latest)
    draft.methodKnowledge.methods["new-api:daily-checkin"]!.detection = {
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 500 },
    }

    const merged = mergeDiscoveredCheckInDraft({
      latest,
      draft,
      candidateMethodIds: ["new-api:daily-checkin"],
      discoveryBaseSelection: latest.selection,
    })

    expect(
      merged.methodKnowledge.methods["new-api:daily-checkin"]?.detection
        .outcome,
    ).toBe("matched")
  })

  it("does not create detection for a method the account did not select", () => {
    const latest = createUnrecordedMethodAccount().checkIn
    const probe = {
      detection: {
        outcome: "matched" as const,
        evidence: { source: "probe" as const, observedAt: 400 },
      },
    }
    const merged = mergeRefreshedCheckInStatus({
      latest,
      refreshed: {
        ...latest,
        methodKnowledge: {
          methods: {
            "veloera:daily-checkin": probe,
            "new-api:daily-checkin": probe,
          },
        },
      },
    })

    expect(merged.selection).toEqual(latest.selection)
    expect(
      merged.methodKnowledge.methods["veloera:daily-checkin"],
    ).toBeUndefined()
    expect(
      merged.methodKnowledge.methods["new-api:daily-checkin"]?.detection
        .outcome,
    ).toBe("matched")
  })

  it("merges refreshed status without rolling back newer user fields", () => {
    const opened = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    const refreshed = markSelectedCheckInExecuted({
      config: opened,
      siteType: SITE_TYPES.NEW_API,
      observedAt: 987,
    })
    const latest = {
      ...opened,
      automaticExecutionEnabled: false,
      customCheckIn: { url: "https://latest.example.invalid/check-in" },
    }

    const merged = mergeRefreshedCheckInStatus({ latest, refreshed })

    expect(merged.automaticExecutionEnabled).toBe(false)
    expect(merged.customCheckIn).toEqual(latest.customCheckIn)
    expect(
      getSelectedCheckInStatus({
        config: merged,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toMatchObject({
      today: "checked",
      evidence: { source: "execution", observedAt: 987 },
    })
  })

  it("respects recent discovery cooldown during unattended execution with missing detection", async () => {
    const account = createUnrecordedMethodAccount("automatic")
    account.checkIn.methodKnowledge.lastFullDiscoveryAt = Date.now()
    const registration = getNewApiExecutionRegistration()
    const detect = vi.spyOn(registration.provider, "detect")
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      isAutomaticExecutionEnabled: async () => true,
    })
    expect(detect).not.toHaveBeenCalled()
    expect(result.kind).toBe("skipped")
  })

  it.each([
    ["unrecorded", "manual"],
    ["unknown", "manual"],
    ["timeout", "manual"],
    ["unsupported", "manual"],
    ["unrecorded", "automatic"],
    ["unknown", "automatic"],
    ["timeout", "automatic"],
    ["unsupported", "automatic"],
  ] as const)(
    "confirms a %s method in %s mode without changing that selection",
    async (previous, mode) => {
      const registration = getNewApiExecutionRegistration()
      const other = autoCheckinMethodRegistry.resolveById(
        "veloera:daily-checkin",
      )
      if (!other?.provider.detect) {
        throw new Error("Veloera detection is not registered")
      }
      const original = createUnrecordedMethodAccount(mode)
      if (previous !== "unrecorded")
        original.checkIn.methodKnowledge.methods["new-api:daily-checkin"] = {
          detection:
            previous === "unknown" || previous === "timeout"
              ? {
                  outcome: "unknown",
                  reason:
                    previous === "timeout" ? "timeout" : "invalid_response",
                  attemptedAt: 100,
                }
              : {
                  outcome: "unsupported",
                  evidence: { source: "probe", observedAt: 100 },
                },
        }
      const detect = mockNewApiExecutionDetection(
        registration.provider,
      ).mockResolvedValue({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 400 },
        },
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: 400,
          },
        },
      })
      const otherDetect = vi.spyOn(other.provider, "detect").mockResolvedValue({
        outcome: "matched",
        evidence: { source: "probe", observedAt: 400 },
      })
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: 400,
        },
      })
      const checkInRequest = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })
      const persisted = createMergingRevalidate(original)

      const result = await executeSelectedCheckIn({
        account: original,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount: persisted.revalidateAccount,
      })

      expect(result).toMatchObject({
        kind: "executed",
        methodId: "new-api:daily-checkin",
      })
      expect(detect).toHaveBeenCalledOnce()
      expect(otherDetect).not.toHaveBeenCalled()
      expect(checkInRequest).toHaveBeenCalledOnce()
      expect(persisted.currentConfig().selection).toEqual({
        mode,
        methodId: "new-api:daily-checkin",
      })
      expect(
        persisted.currentConfig().methodKnowledge.methods[
          "new-api:daily-checkin"
        ]?.detection,
      ).toMatchObject({
        outcome: "matched",
        evidence: { source: "probe", observedAt: 400 },
      })
    },
  )

  it("does not execute or save an uncertain probe of an unrecorded manual method", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createUnrecordedMethodAccount()
    mockNewApiExecutionDetection(registration.provider).mockResolvedValue({
      outcome: "unknown",
      reason: "invalid_response",
      attemptedAt: 400,
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    const revalidateAccount = vi.fn(async () => account)

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount,
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_not_matched" })
    expect(checkInRequest).not.toHaveBeenCalled()
    expect(revalidateAccount).not.toHaveBeenCalled()
  })

  it.each([
    ["identity", "account_unavailable"],
    ["selection", "no_selected_method"],
    ["disabled account", "account_disabled"],
  ] as const)(
    "honors the changed %s returned while saving a selected method probe",
    async (change, reason) => {
      const registration = getNewApiExecutionRegistration()
      const account = createUnrecordedMethodAccount()
      mockNewApiExecutionDetection(registration.provider).mockResolvedValue({
        outcome: "matched",
        evidence: { source: "probe", observedAt: 400 },
      })
      const read = vi
        .spyOn(registration.provider, "getStatus")
        .mockResolvedValue(undefined)
      const claim = vi.spyOn(registration.provider, "checkIn")
      const persisted = { ...account, checkIn: { ...account.checkIn } }
      if (change === "identity")
        persisted.site_url = "https://different.example"
      if (change === "selection")
        persisted.checkIn.selection = { mode: "automatic" }
      if (change === "disabled account") persisted.disabled = true
      await expect(
        executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          revalidateAccount: async () => persisted,
        }),
      ).resolves.toMatchObject({ kind: "skipped", reason })
      expect(read).not.toHaveBeenCalled()
      expect(claim).not.toHaveBeenCalled()
    },
  )

  it("records an unsupported manual method and does not switch away from it", async () => {
    const registration = getNewApiExecutionRegistration()
    const original = createUnrecordedMethodAccount()
    mockNewApiExecutionDetection(registration.provider).mockResolvedValue({
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 400 },
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    const persisted = createMergingRevalidate(original)

    const result = await executeSelectedCheckIn({
      account: original,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount: persisted.revalidateAccount,
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_unsupported" })
    expect(checkInRequest).not.toHaveBeenCalled()
    expect(persisted.currentConfig().selection).toEqual({
      mode: "manual",
      methodId: "new-api:daily-checkin",
    })
    expect(
      persisted.currentConfig().methodKnowledge.methods["new-api:daily-checkin"]
        ?.detection,
    ).toEqual({
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 400 },
    })
  })

  it("probes an unrecorded automatic selection and stops when support remains unknown", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createUnrecordedMethodAccount("automatic")
    const detect = mockNewApiExecutionDetection(
      registration.provider,
    ).mockResolvedValue({
      outcome: "unknown",
      reason: "invalid_response",
      attemptedAt: 400,
    })
    const checkInRequest = vi.spyOn(registration.provider, "checkIn")

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_not_matched" })
    expect(detect).toHaveBeenCalledTimes(1)
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("keeps a manual method that is no longer a candidate without probing it", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      "veloera:daily-checkin",
    )
    if (!registration?.provider.detect) {
      throw new Error("Veloera check-in detection is not registered")
    }
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: {
          mode: "manual",
          methodId: "veloera:daily-checkin",
        },
      },
    })
    const detect = vi.spyOn(registration.provider, "detect")

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_unavailable" })
    expect(detect).not.toHaveBeenCalled()
  })

  it("skips an unrecorded manual method when its probe throws", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createUnrecordedMethodAccount()
    mockNewApiExecutionDetection(registration.provider).mockRejectedValue(
      new Error("status read failed"),
    )
    const checkInRequest = vi.spyOn(registration.provider, "checkIn")
    const revalidateAccount = vi.fn(async () => account)

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount,
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_not_matched" })
    expect(checkInRequest).not.toHaveBeenCalled()
    expect(revalidateAccount).not.toHaveBeenCalled()
  })

  it("does not execute when the selected manual method cannot be resolved", async () => {
    const account = createUnrecordedMethodAccount()
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue(null)

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toEqual({ kind: "skipped", reason: "method_not_matched" })
  })

  it.each([
    ["returns no account", async (): Promise<null> => null],
    [
      "throws",
      async (): Promise<null> => {
        throw new Error("write failed")
      },
    ],
  ] as const)(
    "blocks check-in when saving a matched manual probe %s",
    async (_name, revalidateAccount): Promise<void> => {
      const registration = getNewApiExecutionRegistration()
      const account = createUnrecordedMethodAccount()
      const detect = mockNewApiExecutionDetection(
        registration.provider,
      ).mockResolvedValue({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 400 },
        },
      })
      const checkInRequest = vi.spyOn(registration.provider, "checkIn")

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount,
      })

      expect(detect).toHaveBeenCalledOnce()
      expect(result).toEqual({
        kind: "blocked",
        reason: "account_unavailable",
        retryable: false,
        completedAt: expect.any(Number),
      })
      expect(checkInRequest).not.toHaveBeenCalled()
    },
  )

  it("rechecks a cached disabled method and executes after the site enables it", async () => {
    const methodId = "new-api:daily-checkin"
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    account.checkIn.methodKnowledge.methods[methodId]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 100,
      },
    }
    const getStatus = vi
      .spyOn(registration.provider, "getStatus")
      .mockResolvedValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: 200,
        },
      })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result.kind).toBe("executed")
    expect(getStatus).toHaveBeenCalledTimes(1)
    expect(checkInRequest).toHaveBeenCalledOnce()
    expect(getStatus.mock.invocationCallOrder[0]).toBeLessThan(
      atIndex(checkInRequest.mock.invocationCallOrder, 0),
    )
  })

  it("lets configured login confirm status despite a cached disabled method", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    account.login = {
      methodId: "password",
      credentials: { username: "target", password: "fixture" },
    }
    account.checkIn.methodKnowledge.methods["new-api:daily-checkin"]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 100,
      },
    }
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })
    expect(result.kind).toBe("executed")
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it("does not reuse skipped status proof when configured login is removed during revalidation", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    account.login = {
      methodId: "password",
      credentials: { username: "target", password: "fixture" },
    }
    const latest = { ...account, login: undefined }
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount: async () => latest,
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("does not post when execution-time status says the method is disabled", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({ kind: "skipped", reason: "method_disabled" })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("blocks the initial New API mutation when status readback cannot connect", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
      new TypeError("Failed to fetch"),
    )
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({
      kind: "blocked",
      reason: "network_error",
      retryable: true,
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("allows a later FreeGG retry after a failed preflight without submitting the claim", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance,
    )!
    const account = buildSiteAccount({
      site_url: "https://freegg.app",
      site_type: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        ...buildSiteAccount().account_info,
        access_token: "freegg-token",
      },
      checkIn: {
        automaticExecutionEnabled: true,
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance,
        },
        methodKnowledge: {
          methods: {
            [AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: Date.now() },
              },
            },
          },
        },
      },
    })
    vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
      new TypeError("Failed to fetch"),
    )
    const claim = vi.spyOn(registration.provider, "checkIn")

    expect(
      await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      }),
    ).toMatchObject({
      kind: "blocked",
      reason: "network_error",
      retryable: true,
    })
    expect(claim).not.toHaveBeenCalled()
  })

  it("blocks the initial New API mutation when status readback is invalid", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
      new Error("Invalid response payload"),
    )
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({
      kind: "blocked",
      reason: "status_unavailable",
      retryable: true,
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it.each([
    [new TypeError("Failed to fetch"), "network_error"],
    [
      Object.assign(new Error("Request timed out"), { statusCode: 408 }),
      "timeout",
    ],
    [new Error("Invalid response payload"), "status_unavailable"],
  ] as const)(
    "requires a confirmed status before a retry mutation after %s",
    async (statusError, expectedReason) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
        statusError,
      )
      const checkInRequest = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        requireStatusConfirmationBeforeMutation: true,
      })

      expect(result).toMatchObject({
        kind: "blocked",
        reason: expectedReason,
        retryable: true,
      })
      expect(checkInRequest).not.toHaveBeenCalled()
    },
  )

  it("requires a usable status observation before a retry mutation", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue(undefined)
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      requireStatusConfirmationBeforeMutation: true,
    })

    expect(result).toMatchObject({
      kind: "blocked",
      reason: "status_unavailable",
      retryable: true,
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("does not treat an unknown status observation as retry confirmation", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
      attemptedAt: 200,
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      requireStatusConfirmationBeforeMutation: true,
    })

    expect(result).toMatchObject({
      kind: "blocked",
      reason: "status_unavailable",
      retryable: true,
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it.each([
    [
      "authentication_required",
      { kind: "skipped", reason: "authentication_required" },
    ],
    ["permission_denied", { kind: "skipped", reason: "permission_denied" }],
    [
      "identity_mismatch",
      { kind: "skipped", reason: "authentication_required" },
    ],
    [
      "credential_persistence_failed",
      { kind: "blocked", reason: "account_unavailable", retryable: false },
    ],
  ] as const)(
    "does not retry a status observation requiring repair: %s",
    async (reason, expected) => {
      const registration = getNewApiExecutionRegistration()
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: "unknown",
        reason,
        attemptedAt: 200,
      })
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })
      for (const requireStatusConfirmationBeforeMutation of [false, true]) {
        const result = await executeSelectedCheckIn({
          account: createNewApiExecutionAccount(),
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          requireStatusConfirmationBeforeMutation,
        })
        expect(result).toEqual({
          ...expected,
          ...(expected.kind === "blocked"
            ? { completedAt: expect.any(Number) }
            : {}),
        })
      }
      expect(mutate).not.toHaveBeenCalled()
    },
  )

  it.each([
    ["network", "network_error"],
    ["timeout", "timeout"],
    ["source_unavailable", "source_unavailable"],
  ] as const)(
    "allows status-only recovery for a transient %s observation",
    async (reason, expectedReason) => {
      const registration = getNewApiExecutionRegistration()
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: "unknown",
        reason,
        attemptedAt: 200,
      })
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })
      await expect(
        executeSelectedCheckIn({
          account: createNewApiExecutionAccount(),
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          requireStatusConfirmationBeforeMutation: true,
        }),
      ).resolves.toEqual({
        kind: "blocked",
        reason: expectedReason,
        retryable: true,
        completedAt: expect.any(Number),
      })
      expect(mutate).not.toHaveBeenCalled()
    },
  )

  it("does not submit a retry when a known observation lacks today's status", async () => {
    const registration = getNewApiExecutionRegistration()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      evidence: { source: "probe", observedAt: Date.now() },
    })
    const mutate = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    await expect(
      executeSelectedCheckIn({
        account: createNewApiExecutionAccount(),
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        requireStatusConfirmationBeforeMutation: true,
      }),
    ).resolves.toMatchObject({
      kind: "blocked",
      reason: "status_unavailable",
      retryable: true,
    })
    expect(mutate).not.toHaveBeenCalled()
  })

  it.each([404, 405])(
    "stops the compatibility first attempt after authoritative status HTTP %s",
    async (statusCode) => {
      const registration = getNewApiExecutionRegistration()
      vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
        new ApiError("unsupported", statusCode),
      )
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })
      await expect(
        executeSelectedCheckIn({
          account: createNewApiExecutionAccount(),
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
        }),
      ).resolves.toEqual({ kind: "skipped", reason: "method_unsupported" })
      expect(mutate).not.toHaveBeenCalled()
    },
  )

  it("marks a failed mutation retryable only when the next attempt can confirm status", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    })
    vi.spyOn(registration.provider, "checkIn").mockResolvedValue({
      status: "failed",
      reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
      rawMessage: "Example deployment failure",
    })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({ kind: "executed", retryable: true })
  })

  it.each(["uncertain", "manual_verification", "upstream_rejection"])(
    "reconciles %s with one authoritative checked read",
    async (outcome) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      const requestOrder: string[] = []
      vi.spyOn(registration.provider, "getStatus")
        .mockImplementationOnce(async () => {
          requestOrder.push("status-before")
          return {
            outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
            availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
            today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
            evidence: {
              source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
              observedAt: Date.now(),
            },
          }
        })
        .mockImplementationOnce(async () => {
          requestOrder.push("status-after")
          return {
            outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
            availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
            today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
            evidence: {
              source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
              observedAt: Date.now(),
            },
          }
        })
      vi.spyOn(registration.provider, "checkIn").mockImplementation(
        async () => {
          requestOrder.push("mutation")
          return {
            status: outcome === "uncertain" ? "uncertain" : "failed",
            reasonCode:
              outcome === "uncertain"
                ? AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
                : outcome === "upstream_rejection"
                  ? AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR
                  : AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            rawMessage: "Turnstile 校验失败，请刷新重试！",
          }
        },
      )

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(result).toMatchObject({
        kind: "executed",
        methodId: "new-api:daily-checkin",
        result: {
          status:
            outcome === "upstream_rejection" ? "already_checked" : "success",
          reconciliation: "checked",
        },
        retryable: false,
      })
      if (result.kind === "executed") {
        expect(result.result.rawMessage).toBeUndefined()
        expect(result.result.reasonCode).toBeUndefined()
      }
      expect(requestOrder).toEqual([
        "status-before",
        "mutation",
        "status-after",
      ])
    },
  )

  it("reuses post-attempt confirmation from the provider without another status query", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    const eligible = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: Date.now(),
      },
    }
    const read = vi
      .spyOn(registration.provider, "getStatus")
      .mockResolvedValue(eligible)
    const mutate = vi
      .spyOn(registration.provider, "checkIn")
      .mockImplementation(async () => ({
        status: "failed",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
        rawMessage: "verification rejected",
        confirmation: {
          kind: "observed",
          accountId: account.id,
          siteUrl: account.site_url,
          userId: String(account.account_info.id),
          observedAt: Date.now(),
          status: {
            ...eligible,
            today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
            evidence: { ...eligible.evidence, observedAt: Date.now() },
          },
        },
      }))

    const outcome = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })
    expect(outcome).toMatchObject({
      kind: "executed",
      confirmation: { kind: "observed" },
      result: {
        status: "already_checked",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
        reconciliation: "checked",
      },
      retryable: false,
    })
    expect(read).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledTimes(1)
    if (outcome.kind === "executed") {
      expect(outcome.result.rawMessage).toBeUndefined()
      expect(outcome.result).not.toHaveProperty("confirmation")
    }
  })

  it.each(
    [
      "identity",
      "account",
      "site",
      "stale",
      "pre_admission",
      "future",
      "legacy",
    ].flatMap((invalidScope) =>
      (["failed", "success", "already_checked"] as const).map((status) => ({
        invalidScope,
        status,
      })),
    ),
  )(
    "does not reuse invalid $invalidScope confirmation for $status",
    async ({ invalidScope, status }) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      const eligible = {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      }
      const read = vi
        .spyOn(registration.provider, "getStatus")
        .mockResolvedValue(eligible)
      vi.spyOn(registration.provider, "checkIn").mockImplementation(
        async () => ({
          ...(status === "failed"
            ? {
                status,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
                rawMessage: "claim rejected",
              }
            : {
                status,
                reward: { quota: 100 },
                rawMessage: "observed completion",
              }),
          confirmation: {
            kind: "observed",
            accountId:
              invalidScope === "account" ? "another-account" : account.id,
            siteUrl:
              invalidScope === "site"
                ? "https://another.example"
                : account.site_url,
            userId:
              invalidScope === "identity"
                ? "another-user"
                : String(account.account_info.id),
            observedAt:
              Date.now() +
              (invalidScope === "stale"
                ? -60_000
                : invalidScope === "future"
                  ? 60_000
                  : 0),
            status: {
              ...eligible,
              today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
              evidence:
                invalidScope === "legacy"
                  ? {
                      source:
                        CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration,
                      legacyObservedAt: Date.now(),
                    }
                  : {
                      ...eligible.evidence,
                      observedAt:
                        Date.now() -
                        (invalidScope === "pre_admission" ? 60_000 : 0),
                    },
            },
          },
        }),
      )
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        result:
          status === "failed"
            ? { status: "failed", rawMessage: "claim rejected" }
            : {
                status: "failed",
                reasonCode: "checkin_unconfirmed",
                reconciliation: "not_checked",
              },
      })
      if (outcome.kind === "executed" && status !== "failed") {
        expect(outcome.result.reward).toBeUndefined()
        expect(outcome.result.rawMessage).toBeUndefined()
      }
      expect(read).toHaveBeenCalledTimes(2)
    },
  )

  it.each([
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
      siteType: SITE_TYPES.ANYROUTER,
      siteUrl: "https://anyrouter-mirror.example.invalid",
    },
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      siteType: SITE_TYPES.NEW_API,
      siteUrl: "https://agentrouter.org",
    },
  ])(
    "records unsupported readback for $methodId without immediately replaying a mutation",
    async ({ methodId, siteType, siteUrl }) => {
      const registration = autoCheckinMethodRegistry.resolveById(methodId)!
      const account = buildSiteAccount({
        site_type: siteType,
        site_url: siteUrl,
        checkIn: {
          ...createCompatibilityCheckInConfig({
            siteType,
            supported: true,
            automaticExecutionEnabled: true,
          }),
          selection: { mode: "manual", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              },
            },
          },
        },
      })
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({
          status: "uncertain",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        })
      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        confirmation: { kind: "unsupported" },
        result: { status: "uncertain" },
        retryable: true,
      })
      expect(registration.provider.getStatus).toBeUndefined()
      expect(mutate).toHaveBeenCalledTimes(1)
    },
  )

  it.each(
    [
      {
        methodId: AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn,
        siteType: SITE_TYPES.WONG_GONGYI,
      },
      {
        methodId: AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
        siteType: SITE_TYPES.VELOERA,
      },
    ].flatMap((method) =>
      ["checked", "not_checked", "unavailable"].map((finalStatus) => ({
        ...method,
        finalStatus,
      })),
    ),
  )(
    "reconciles a rejected $methodId claim with $finalStatus readback",
    async ({ methodId, siteType, finalStatus }) => {
      const registration = autoCheckinMethodRegistry.resolveById(methodId)!
      const account = buildSiteAccount({
        site_type: siteType,
        checkIn: createCompatibilityCheckInConfig({
          siteType,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      })
      const eligible = {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      }
      const read = vi
        .spyOn(registration.provider, "getStatus")
        .mockResolvedValueOnce(eligible)
        .mockResolvedValueOnce(
          finalStatus === "unavailable"
            ? undefined
            : {
                ...eligible,
                today:
                  finalStatus === "checked"
                    ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
                    : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
              },
        )
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({
          status: "failed",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
          rawMessage: "verification rejected",
        })

      const outcome = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })
      if (finalStatus === "checked") {
        expect(outcome).toMatchObject({
          kind: "executed",
          methodId,
          retryable: false,
          result: {
            status: "already_checked",
            messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
            reconciliation: "checked",
          },
        })
      } else {
        expect(outcome).toMatchObject({
          kind: "executed",
          methodId,
          result: {
            status: "failed",
            reasonCode: "upstream_rejected",
            rawMessage: "verification rejected",
          },
        })
      }
      if (outcome.kind === "executed" && finalStatus === "checked") {
        expect(outcome.result.reasonCode).toBeUndefined()
        expect(outcome.result.rawMessage).toBeUndefined()
      }
      expect(read).toHaveBeenCalledTimes(2)
      expect(mutate).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR,
    AUTO_CHECKIN_SKIP_REASON.TIMEOUT,
    AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE,
  ])(
    "confirms completion after a recoverable %s failure",
    async (reasonCode) => {
      const registration = getNewApiExecutionRegistration()
      const eligible = {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      }
      vi.spyOn(registration.provider, "getStatus")
        .mockResolvedValueOnce(eligible)
        .mockResolvedValueOnce({
          ...eligible,
          today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
        })
      const mutate = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({
          status: "failed",
          reasonCode,
          rawMessage: "original transport failure",
          messageKey: `autoCheckin:skipReasons.${reasonCode}`,
        })
      const execution = await executeSelectedCheckIn({
        account: createNewApiExecutionAccount(),
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })
      expect(execution).toMatchObject({
        kind: "executed",
        result: {
          status: "already_checked",
          messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
        },
        retryable: false,
      })
      if (execution.kind === "executed") {
        expect(execution.result.reasonCode).toBeUndefined()
        expect(execution.result.rawMessage).toBeUndefined()
        expect(execution.result.reward).toBeUndefined()
      }
      expect(mutate).toHaveBeenCalledOnce()
    },
  )

  it.each(["unchecked", "unavailable", "repeated_rollover"])(
    "discards a final status response crossing midnight (%s)",
    async (secondRead) => {
      const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
      vi.useFakeTimers()
      vi.setSystemTime(startedAt)
      try {
        const registration = getNewApiExecutionRegistration()
        const status = {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: startedAt,
          },
        }
        const read = vi
          .spyOn(registration.provider, "getStatus")
          .mockResolvedValueOnce(status)
          .mockImplementationOnce(async () => {
            vi.setSystemTime(startedAt + 2_000)
            return { ...status, today: CHECK_IN_METHOD_TODAY_STATUSES.Checked }
          })
          .mockImplementationOnce(async () => {
            if (secondRead === "unavailable") return undefined
            if (secondRead === "repeated_rollover")
              vi.setSystemTime(startedAt + 86_402_000)
            return {
              ...status,
              today:
                secondRead === "unchecked"
                  ? CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
                  : CHECK_IN_METHOD_TODAY_STATUSES.Checked,
              evidence: { ...status.evidence, observedAt: Date.now() },
            }
          })
        const mutate = vi
          .spyOn(registration.provider, "checkIn")
          .mockResolvedValue({
            status: "uncertain",
            reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
          })
        const outcome = await executeSelectedCheckIn({
          account: createNewApiExecutionAccount(),
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
        })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: {
            status: secondRead === "unchecked" ? "failed" : "uncertain",
            reconciliation:
              secondRead === "unchecked" ? "not_checked" : "unavailable",
          },
        })
        expect(read).toHaveBeenCalledTimes(3)
        expect(mutate).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("uses a confirmed grant and its reward without querying status again", async () => {
    const registration = getNewApiExecutionRegistration()
    const eligible = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    }
    const read = vi
      .spyOn(registration.provider, "getStatus")
      .mockResolvedValueOnce(eligible)
    read.mockRejectedValueOnce(new TypeError("no additional query is needed"))
    const grant = {
      status: "success" as const,
      reward: { quota: 95000 },
      messageKey: "autoCheckin:providerFallback.checkinSuccessful",
      data: { rewardAmount: 0.19 },
    }
    vi.spyOn(registration.provider, "checkIn").mockResolvedValue(grant)

    await expect(
      executeSelectedCheckIn({
        account: createNewApiExecutionAccount(),
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: grant,
      confirmation: { kind: "response" },
      retryable: false,
    })
    expect(read).toHaveBeenCalledTimes(1)
  })

  it.each([
    AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
    AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
    AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    AUTO_CHECKIN_SKIP_REASON.ACCOUNT_STATE_WRITE_FAILED,
  ])("preserves definitive %s after a checked readback", async (reasonCode) => {
    const registration = getNewApiExecutionRegistration()
    const eligible = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    }
    const read = vi
      .spyOn(registration.provider, "getStatus")
      .mockResolvedValueOnce(eligible)
      .mockResolvedValueOnce({
        ...eligible,
        today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
      })
    vi.spyOn(registration.provider, "checkIn").mockResolvedValue({
      status: "failed",
      reasonCode,
    })

    await expect(
      executeSelectedCheckIn({
        account: createNewApiExecutionAccount(),
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode },
      retryable: false,
    })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("passes transport lifecycle evidence through the selected-method boundary", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockImplementation(async (_account, context) => {
        context.mutationLifecycle?.onDispatch()
        context.mutationLifecycle?.onResponse()
        expect(context.mutationLifecycle).toMatchObject({
          dispatched: true,
          responseReceived: true,
        })
        return { status: "success" }
      })

    await expect(
      executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      }),
    ).resolves.toMatchObject({ kind: "executed", retryable: false })
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it.each([
    {
      name: "authoritatively not checked",
      status: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      },
      reconciliation: "not_checked",
    },
    {
      name: "unknown",
      status: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
        reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
        attemptedAt: Date.now(),
      },
      reconciliation: "unknown",
    },
    {
      name: "unavailable",
      status: undefined,
      reconciliation: "unavailable",
    },
    {
      name: "known without today's state",
      status: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      },
      reconciliation: "unknown",
    },
  ] as const)(
    "keeps an uncertain mutation unresolved when reconciliation is $name",
    async ({ status, reconciliation }) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus")
        .mockResolvedValueOnce({
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: Date.now(),
          },
        })
        .mockResolvedValueOnce(status)
      const checkInRequest = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({
          status: "uncertain",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        })

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(result).toMatchObject({
        kind: "executed",
        result: {
          status: reconciliation === "not_checked" ? "failed" : "uncertain",
          reconciliation,
        },
        retryable: true,
      })
      expect(checkInRequest).toHaveBeenCalledOnce()
    },
  )

  it("keeps an uncertain mutation unresolved when reconciliation is unavailable", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus")
      .mockResolvedValueOnce({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({
        status: "uncertain",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "uncertain", reconciliation: "unavailable" },
      retryable: true,
    })
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it("retries an uncertain result from a method without status readback", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      "anyrouter:daily-checkin",
    )
    if (!registration) throw new Error("AnyRouter check-in is not registered")
    const account = buildSiteAccount({
      site_type: SITE_TYPES.ANYROUTER,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({
        status: "uncertain",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "uncertain", reconciliation: "unavailable" },
      retryable: true,
    })
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it("starts a later execution with status and does not replay an uncertain mutation", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    const requestOrder: string[] = []
    vi.spyOn(registration.provider, "getStatus")
      .mockImplementationOnce(async () => {
        requestOrder.push("status-before")
        return {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: Date.now(),
          },
        }
      })
      .mockImplementationOnce(async () => {
        requestOrder.push("reconcile")
        return {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
          reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
          attemptedAt: Date.now(),
        }
      })
      .mockImplementationOnce(async () => {
        requestOrder.push("status-after-reentry")
        return {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: Date.now(),
          },
        }
      })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockImplementation(async () => {
        requestOrder.push("mutation")
        return {
          status: "uncertain",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        }
      })

    await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })
    const reentryResult = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
    })

    expect(reentryResult).toMatchObject({
      kind: "skipped",
      reason: "already_checked",
    })
    expect(checkInRequest).toHaveBeenCalledOnce()
    expect(requestOrder).toEqual([
      "status-before",
      "mutation",
      "reconcile",
      "status-after-reentry",
    ])
  })

  it.each(["authentication_required", "permission_denied"] as const)(
    "does not retry a %s mutation failure",
    async (reasonCode) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: 200,
        },
      })
      vi.spyOn(registration.provider, "checkIn").mockResolvedValue({
        status: "failed",
        reasonCode,
      })

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(result).toMatchObject({ kind: "executed", retryable: false })
    },
  )

  it("posts a retry when the method has no status readback", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      "anyrouter:daily-checkin",
    )
    if (!registration) throw new Error("AnyRouter check-in is not registered")
    const account = buildSiteAccount({
      site_type: SITE_TYPES.ANYROUTER,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({
        status: "failed",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
        rawMessage: "Example failure",
      })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      requireStatusConfirmationBeforeMutation: true,
    })

    expect(result).toMatchObject({
      kind: "executed",
      retryable: true,
      result: { status: "failed" },
    })
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it.each([
    [401, "authentication_required", "skipped"],
    [403, "permission_denied", "skipped"],
    [408, "timeout", "blocked"],
    [500, "source_unavailable", "blocked"],
  ] as const)(
    "classifies an HTTP %s status failure as %s without posting",
    async (statusCode, expectedReason, kind) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
        Object.assign(new Error(`Request failed with ${statusCode}`), {
          statusCode,
        }),
      )
      const checkInRequest = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      })

      expect(result).toMatchObject({ kind, reason: expectedReason })
      expect(checkInRequest).not.toHaveBeenCalled()
    },
  )

  it.each([
    ["returns no account", async () => null],
    [
      "cannot reload the account",
      async () => {
        throw new Error("Example storage failure")
      },
    ],
  ])(
    "skips execution when revalidation %s",
    async (_name, revalidateAccount) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
        evidence: { source: "probe", observedAt: Date.now() },
      })
      const checkInRequest = vi
        .spyOn(registration.provider, "checkIn")
        .mockResolvedValue({ status: "success" })

      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount,
      })

      expect(result).toMatchObject({
        kind: "skipped",
        reason: "account_unavailable",
      })
      expect(checkInRequest).not.toHaveBeenCalled()
    },
  )

  it("rechecks the global switch before an initial or recovered mutation", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      evidence: { source: "probe", observedAt: Date.now() },
    })
    const isAutomaticExecutionEnabled = vi.fn(async () => false)
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })
    const input = {
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount: async () => account,
      isAutomaticExecutionEnabled,
    }

    expect(await executeSelectedCheckIn(input)).toEqual({
      kind: "skipped",
      reason: "global_automatic_execution_disabled",
    })
    expect(checkInRequest).not.toHaveBeenCalled()

    isAutomaticExecutionEnabled.mockResolvedValueOnce(true)
    checkInRequest.mockImplementation(async (_account, context) => {
      expect(await context.beforeRecoveredMutation?.()).toBe(false)
      return {
        status: "failed",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
      }
    })
    expect(await executeSelectedCheckIn(input)).toMatchObject({
      kind: "executed",
      result: { status: "failed" },
    })
    expect(checkInRequest).toHaveBeenCalledOnce()
  })

  it.each([
    "identity",
    "intent",
    "account-disabled",
    "readiness",
    "missing",
    "reload-error",
  ] as const)(
    "blocks a recovered POST when latest admission loses %s",
    async (change) => {
      const registration = getNewApiExecutionRegistration()
      const account = createNewApiExecutionAccount()
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      })
      const revalidateAccount = vi.fn(
        async (_config?: CheckInConfig): Promise<typeof account | null> =>
          account,
      )
      const globalSwitch = vi.fn(async () => true)
      vi.spyOn(registration.provider, "checkIn").mockImplementation(
        async (_account, context) => {
          if (change === "reload-error") {
            revalidateAccount.mockRejectedValueOnce(
              new Error("Storage unavailable"),
            )
          } else if (change === "missing") {
            revalidateAccount.mockResolvedValueOnce(null)
          } else if (change === "readiness") {
            vi.spyOn(registration.provider, "getReadiness").mockReturnValue({
              ready: false,
              reason: "credentials_missing",
            })
          } else {
            revalidateAccount.mockResolvedValueOnce({
              ...account,
              ...(change === "identity"
                ? {
                    account_info: {
                      ...account.account_info,
                      id: "another-user",
                    },
                  }
                : {}),
              ...(change === "account-disabled" ? { disabled: true } : {}),
              checkIn: {
                ...account.checkIn,
                ...(change === "intent"
                  ? { automaticExecutionEnabled: false }
                  : {}),
              },
            })
          }
          expect(await context.beforeRecoveredMutation?.()).toBe(false)
          expect(revalidateAccount).toHaveBeenLastCalledWith(
            expect.objectContaining({ methodKnowledge: expect.any(Object) }),
          )
          return {
            status: "failed",
            reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
          }
        },
      )
      expect(
        await executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: createExecutionContext(),
          revalidateAccount,
          isAutomaticExecutionEnabled: globalSwitch,
        }),
      ).toMatchObject({ kind: "executed", result: { status: "failed" } })
      expect(globalSwitch).toHaveBeenCalledOnce()
    },
  )

  it("leaves recovered POST guarding absent without an account reload callback", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: Date.now(),
      },
    })
    vi.spyOn(registration.provider, "checkIn").mockImplementation(
      async (_account, context) => {
        expect(context.beforeRecoveredMutation).toBeUndefined()
        return { status: "success" }
      },
    )
    expect(
      await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
      }),
    ).toMatchObject({ kind: "executed", result: { status: "success" } })
  })

  it("preserves a dispatched unsupported result when the global switch changes", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      evidence: { source: "probe", observedAt: Date.now() },
    })
    let enabled = true
    const revalidateAccount = vi.fn(async (config?: CheckInConfig) => ({
      ...account,
      checkIn: config ?? account.checkIn,
    }))
    vi.spyOn(registration.provider, "checkIn").mockImplementation(
      async (_account, context) => {
        context.mutationLifecycle?.onDispatch()
        enabled = false
        return {
          status: "failed",
          reasonCode: "method_unsupported",
          retryable: false,
        }
      },
    )

    expect(
      await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount,
        isAutomaticExecutionEnabled: async () => enabled,
      }),
    ).toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "method_unsupported" },
    })
    expect(revalidateAccount).toHaveBeenLastCalledWith(
      expect.objectContaining({
        methodKnowledge: expect.objectContaining({
          methods: expect.objectContaining({
            "new-api:daily-checkin": expect.objectContaining({
              detection: expect.objectContaining({ outcome: "unsupported" }),
            }),
          }),
        }),
      }),
    )
  })

  it("does not post after revalidation returns another account identity", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      evidence: { source: "probe", observedAt: Date.now() },
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    expect(
      await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: createExecutionContext(),
        revalidateAccount: async () => ({
          ...account,
          account_info: { ...account.account_info, id: "another-user" },
        }),
      }),
    ).toEqual({ kind: "skipped", reason: "account_unavailable" })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it("exposes unavailable provider readiness without leaking the provider", () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.UNKNOWN,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.UNKNOWN,
        supported: false,
        automaticExecutionEnabled: true,
      }),
    })

    expect(
      inspectSelectedCheckInCompatibility({
        account,
        globalAutomaticExecutionEnabled: true,
      }),
    ).toMatchObject({
      providerReadiness: null,
      providerAvailable: false,
    })
  })

  it("revalidates the latest account intent before posting", async () => {
    const registration = getNewApiExecutionRegistration()
    const account = createNewApiExecutionAccount()
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    })
    const checkInRequest = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({ status: "success" })

    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: createExecutionContext(),
      revalidateAccount: async (refreshedConfig) => ({
        ...account,
        checkIn: {
          ...(refreshedConfig ?? account.checkIn),
          automaticExecutionEnabled: false,
        },
      }),
    })

    expect(result).toMatchObject({
      kind: "skipped",
      reason: "automatic_execution_disabled",
    })
    expect(checkInRequest).not.toHaveBeenCalled()
  })

  it.each([
    {
      siteType: SITE_TYPES.NEW_API,
      missingTokenReady: false,
      cookieWithoutTokenReady: true,
      missingUserReady: false,
      missingAuthTypeWithoutTokenReady: false,
    },
    {
      siteType: SITE_TYPES.VELOERA,
      missingTokenReady: false,
      cookieWithoutTokenReady: true,
      missingUserReady: false,
      missingAuthTypeWithoutTokenReady: false,
    },
    {
      siteType: SITE_TYPES.WONG_GONGYI,
      missingTokenReady: false,
      cookieWithoutTokenReady: true,
      missingUserReady: false,
      missingAuthTypeWithoutTokenReady: false,
    },
    {
      siteType: SITE_TYPES.ANYROUTER,
      missingTokenReady: true,
      cookieWithoutTokenReady: true,
      missingUserReady: false,
      missingAuthTypeWithoutTokenReady: true,
    },
    {
      siteType: SITE_TYPES.VO_API_V2,
      missingTokenReady: false,
      cookieWithoutTokenReady: false,
      missingUserReady: true,
      missingAuthTypeWithoutTokenReady: false,
    },
  ])(
    "preserves V6 runnable and auth parity for $siteType",
    async ({
      siteType,
      missingTokenReady,
      cookieWithoutTokenReady,
      missingUserReady,
      missingAuthTypeWithoutTokenReady,
    }) => {
      const methodId = getLegacyAutoCheckinMethodIds(siteType)[0]
      const registration = methodId
        ? autoCheckinMethodRegistry.resolveById(methodId)
        : null
      expect(registration).toBeDefined()
      if (!registration) throw new Error(`Missing registration for ${siteType}`)
      if (registration.provider.getStatus) {
        vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: 200,
          },
        })
      }

      const cases = [
        {
          name: "valid access-token account",
          automaticExecutionEnabled: true,
          disabled: false,
          authType: AuthTypeEnum.AccessToken,
          userId: "7",
          accessToken: "test-token",
          providerReady: true,
        },
        {
          name: "missing access token",
          automaticExecutionEnabled: true,
          disabled: false,
          authType: AuthTypeEnum.AccessToken,
          userId: "7",
          accessToken: "",
          providerReady: missingTokenReady,
        },
        {
          name: "cookie auth without token",
          automaticExecutionEnabled: true,
          disabled: false,
          authType: AuthTypeEnum.Cookie,
          userId: "7",
          accessToken: "",
          providerReady: cookieWithoutTokenReady,
        },
        {
          name: "missing user id",
          automaticExecutionEnabled: true,
          disabled: false,
          authType: AuthTypeEnum.AccessToken,
          userId: "",
          accessToken: "test-token",
          providerReady: missingUserReady,
        },
        {
          name: "legacy missing auth type without token",
          automaticExecutionEnabled: true,
          disabled: false,
          authType: undefined,
          userId: "7",
          accessToken: "",
          providerReady: missingAuthTypeWithoutTokenReady,
        },
        {
          name: "account disabled",
          automaticExecutionEnabled: true,
          disabled: true,
          authType: AuthTypeEnum.AccessToken,
          userId: "7",
          accessToken: "test-token",
          providerReady: true,
        },
        {
          name: "automatic execution disabled",
          automaticExecutionEnabled: false,
          disabled: false,
          authType: AuthTypeEnum.AccessToken,
          userId: "7",
          accessToken: "test-token",
          providerReady: true,
        },
      ] as const

      for (const testCase of cases) {
        const baseAccount = buildSiteAccount()
        const account = buildSiteAccount({
          site_type: siteType,
          disabled: testCase.disabled,
          authType: testCase.authType,
          account_info: {
            ...baseAccount.account_info,
            id: testCase.userId,
            access_token: testCase.accessToken,
          },
          checkIn: createCompatibilityCheckInConfig({
            siteType,
            supported: true,
            automaticExecutionEnabled: testCase.automaticExecutionEnabled,
          }),
        })
        expect(
          registration.provider.getReadiness(account).ready,
          testCase.name,
        ).toBe(testCase.providerReady)

        const checkIn = vi
          .spyOn(registration.provider, "checkIn")
          .mockResolvedValue({ status: "success" })
        const result = await executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: {
            tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
            protectionBypassExecution: userCommandExecution(
              PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
            ),
          },
        })
        const preMigrationRunnable =
          !testCase.disabled &&
          testCase.automaticExecutionEnabled &&
          testCase.providerReady

        expect(result.kind === "executed", testCase.name).toBe(
          preMigrationRunnable,
        )
        expect(checkIn, testCase.name).toHaveBeenCalledTimes(
          preMigrationRunnable ? 1 : 0,
        )
        checkIn.mockRestore()
      }
    },
  )
})
