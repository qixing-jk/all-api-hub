import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import {
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import { LOGIN_VERIFICATION_REASONS } from "~/constants/browserLogin"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_ROUTE_OVERRIDE_SOURCES,
} from "~/constants/checkIn"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { normalizeSiteAccount } from "~/services/accounts/editing/accountDefaults"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import { STELLAISLE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { SiteRequestDeferred } from "~/services/apiTransport/siteRequestLimiter"
import { ProtectionPageTimeoutError } from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { isCheckInMethodStatusCurrent } from "~/services/checkin/autoCheckin/domain"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { canAutomaticallyRetryCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { newApiProvider } from "~/services/checkin/autoCheckin/providers/newApi"
import {
  createCheckInRequest,
  readNewApiAwards,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import { isVerificationRequiredMessage } from "~/services/checkin/autoCheckin/providers/newApiVerification"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  TEMP_WINDOW_REQUEST_SOURCES,
  TEMP_WINDOW_TURNSTILE_STATUSES,
  type TempWindowTurnstileFetch,
} from "~/types/tempWindowFetch"
import {
  PAGE_VERIFICATION_PROVIDERS,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import {
  tempWindowTriggerCheckinPageAction,
  tempWindowTurnstileFetch,
} from "~/utils/browser/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { safeRandomUUID } from "~/utils/core/identifier"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const { mockFetchSupportCheckIn } = vi.hoisted(() => ({
  mockFetchSupportCheckIn: vi.fn(),
}))
const login = vi.hoisted(() => ({ loginAccount: vi.fn() }))
vi.mock("~/services/accountLogin", () => login)

vi.mock("~/services/apiService/newApiFamily/request", () => {
  const requests = { data: vi.fn(), envelope: vi.fn(), payload: vi.fn() }
  return {
    newApiFamilyRequests: requests,
    createNewApiFamilyRequests: () => requests,
  }
})

vi.mock(
  "~/services/apiService/newApiFamily/default/accountBootstrap",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/newApiFamily/default/accountBootstrap")
      >()
    return { ...actual, fetchSupportCheckIn: mockFetchSupportCheckIn }
  },
)

vi.mock("~/utils/browser/tempWindowFetch", () => ({
  tempWindowTriggerCheckinPageAction: vi.fn(),
  tempWindowTurnstileFetch: vi.fn(),
}))

vi.mock("~/utils/browser/runtime", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtime")>()
  return { ...actual, isAllowedIncognitoAccess: vi.fn() }
})

vi.mock("~/utils/core/identifier", () => ({
  safeRandomUUID: vi.fn(),
}))

vi.mock("~/services/accounts/utils/siteRouteResolver", () => ({
  SITE_ROUTE_KINDS: {
    CheckIn: "checkIn",
  },
  resolveAccountSiteRouteUrl: vi.fn(() =>
    Promise.resolve("https://site.example.invalid/console/personal"),
  ),
}))

const mockAccount = buildSiteAccount({
  id: "test-id",
  site_name: "Test",
  site_url: "https://site.example.invalid",
  site_type: SITE_TYPES.NEW_API,
  authType: AuthTypeEnum.AccessToken,
  exchange_rate: 7.0,
  notes: "",
  tagIds: [],
  checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
  health: { status: SiteHealthStatus.Healthy },
  account_info: {
    id: "123",
    access_token: "test-token",
    username: "test",
    quota: 1000,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_income: 0,
  },
})

// Token-only cases explicitly disable the native entry; native-first cases use mockAccount.
const tokenAssistedAccount = {
  ...mockAccount,
  checkIn: {
    ...mockAccount.checkIn,
    customCheckIn: {
      ...mockAccount.checkIn.customCheckIn,
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    },
  },
}

const DEFAULT_PROVIDER_CONTEXT = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
} as const

const checkInForTest = (
  account: Parameters<typeof newApiProvider.checkIn>[0],
  context: Parameters<
    typeof newApiProvider.checkIn
  >[1] = DEFAULT_PROVIDER_CONTEXT,
) => newApiProvider.checkIn(account, context)

const mockCheckInStatusSequence = (...checkedInToday: boolean[]) => {
  const mock = vi.mocked(newApiFamilyRequests.data)
  for (const checked of checkedInToday) {
    mock.mockResolvedValueOnce({
      stats: { checked_in_today: checked },
    } as any)
  }
}

/** Configure one independently verified session without invoking a real browser. */
function prepareAccountSession(
  pageIdentity = "123",
  loseTriggerReply = false,
  beforeTrigger?: () => void,
  abortSignal?: AbortSignal,
) {
  const clicked = vi.fn()
  const sendSiteAction = vi.fn(async (action, details?) => {
    if (action === RuntimeActionIds.ContentNewApiDashboardSessionAuth)
      return {
        success: true,
        data: {
          access_token: "dashboard-target",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 900,
          session: { sid: "target-session", current: true },
          user: { id: "123" },
        },
      }
    if (action === RuntimeActionIds.ContentGetUserFromLocalStorage)
      return { success: true, data: { userId: pageIdentity } }
    if (action === RuntimeActionIds.ContentInspectCheckinPage)
      return { success: true, hasTarget: true, candidates: [] }
    beforeTrigger?.()
    if (details?.prepareOnly === true) return { success: true, clicked: false }
    if (typeof details === "function") await details()
    clicked()
    if (loseTriggerReply) throw new Error("Receiver disappeared after dispatch")
    return {
      success: true,
      status: "clicked",
      clicked: true,
      reason: "clicked",
    }
  })
  login.loginAccount.mockImplementation(async (request) => {
    await request.onAuthenticated({
      tabId: 11,
      abortSignal,
      assertOrigin: async () => {},
      sendSiteAction,
      navigate: vi.fn(),
      waitForReadyPage: vi.fn(),
      setVerificationReason: vi.fn(),
    })
    return { status: "authenticated", identity: "123" }
  })
  vi.mocked(newApiFamilyRequests.envelope)
    .mockResolvedValueOnce({
      success: false,
      message: "Proof of work required",
      data: null,
    })
    .mockResolvedValueOnce({
      success: true,
      message: "",
      data: { id: pageIdentity },
    })
  return {
    clicked,
    sendSiteAction,
    account: {
      ...mockAccount,
      checkIn: structuredClone(mockAccount.checkIn),
      login: {
        methodId: "password",
        credentials: { username: "target", password: "fixture" },
      },
    },
  }
}

describe("newApiProvider", () => {
  describe("verification message classification", () => {
    it.each([
      "ALTCHA token missing",
      "ALTCHA verification required",
      "ALTCHA 验证失败",
      "Turnstile token invalid",
    ])("recognizes proof-required response text %s", (message) => {
      expect(isVerificationRequiredMessage(mockAccount, message)).toBe(true)
    })

    it.each(["ALTCHA ready", "Turnstile enabled", "captcha passed"])(
      "does not classify unrelated response text %s as proof-required",
      (message) => {
        expect(isVerificationRequiredMessage(mockAccount, message)).toBe(false)
      },
    )
  })
  describe("Stellaisle check-in", () => {
    const account = {
      ...mockAccount,
      site_url: STELLAISLE_ORIGIN,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }
    const passwordLogin = {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "test", password: "test" },
    }
    const locked = {
      enabled: true,
      checked_today: false,
      recharge_required: true,
      recharged: false,
    }

    const eligible = { ...locked, recharged: true }
    const successfulReplay = (): TempWindowTurnstileFetch => ({
      success: true,
      status: 200,
      headers: { "content-type": "application/json" },
      data: {
        success: true,
        message: "",
        data: { month: { today: "2026-12-27" }, cents: 100, milestones: [] },
      },
      turnstile: { status: "token_obtained", hasTurnstile: true },
    })
    const siteStart = "https://token.stellaisle.com/start"
    const runStellaisle = (
      site: typeof account = account,
      extra: Partial<Parameters<typeof executeSelectedCheckIn>[0]> = {},
    ) =>
      executeSelectedCheckIn({
        account: site,
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
        ...extra,
      })
    const detect = () =>
      newApiProvider.detect!({ account, observedAt: Date.now() })

    it("matches the method while explaining the monthly account restriction", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(locked)
      expect(await detect()).toMatchObject({
        detection: { outcome: "matched" },
        status: {
          availability: "disabled",
          availabilityMessage: {
            messageKey: "autoCheckin:methods.stellaisle.monthlyRecharge",
          },
          today: "not_checked",
        },
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it.each([
      [{ ...locked, checked_today: true }, "enabled", "checked", false],
      [{ ...locked, enabled: false }, "disabled", "not_checked", false],
      [{ ...locked, recharge_required: false }, "enabled", "not_checked", true],
      [{ ...locked, recharged: true }, "enabled", "not_checked", true],
    ] as const)(
      "distinguishes current eligibility and completion for %j",
      async (data, availability, today, verify) => {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(data)
        const status = await newApiProvider.getStatus!({
          account,
          observedAt: Date.now(),
        })
        expect(status).toMatchObject({ availability, today })
        expect(status).not.toHaveProperty("availabilityMessage")
        expect(
          status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
            !!status.requiresManualVerification,
        ).toBe(verify)
      },
    )
    it("leaves eligibility unknown for an empty calendar response", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(null)
      expect(await detect()).toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
    })
    it.each(Object.keys(locked))("rejects a non-boolean %s", async (field) => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        ...locked,
        [field]: "true",
      })
      expect(await detect()).toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
    })
    it("does not infer support on another origin", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(locked)
      expect(
        await newApiProvider.detect!({
          account: { ...account, site_url: account.site_url + ".example.org" },
          observedAt: Date.now(),
        }),
      ).toMatchObject({ outcome: "unknown", reason: "invalid_response" })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })
    it("requires the same flat calendar when probing a replacement route", async () => {
      const probe = () =>
        newApiProvider.probeRouteOverride!({ account, path: "/api/user/daily" })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce(locked)
      await expect(probe()).resolves.toBeUndefined()
      await expect(probe()).resolves.toMatchObject({
        availability: "disabled",
        availabilityMessage: {
          messageKey: "autoCheckin:methods.stellaisle.monthlyRecharge",
        },
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("skips without opening a page or posting when fresh proof is missing", async () => {
      await expect(checkInForTest(account)).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
      })
      expect(resolveAccountSiteRouteUrl).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    })

    it("falls back to the site when no check-in page can be resolved", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(null)
      expect(await runStellaisle()).toMatchObject({
        kind: "executed",
        result: {
          status: "failed",
          reasonCode: "checkin_page_unavailable",
        },
        retryable: true,
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    })

    it("keeps an unknown replay outcome when post-dispatch calendar reads are denied even when public check-in is disabled", async () => {
      vi.useFakeTimers()
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce(eligible)
        .mockRejectedValue(new Error("denied"))
      mockFetchSupportCheckIn.mockResolvedValue(false)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        status: 503,
        error: "Replay response unavailable",
        turnstile: {
          status: "token_obtained",
          hasTurnstile: true,
          replayDispatchedAt: Date.now(),
        },
        transportLifecycle: {
          upstreamRequestDispatched: true,
          upstreamResponseReceived: false,
        },
      })
      const result = runStellaisle()
      await vi.advanceTimersByTimeAsync(9000)
      expect(await result).toMatchObject({
        kind: "executed",
        result: { status: "uncertain" },
        confirmation: { kind: "unavailable" },
      })
      expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    })

    it("replays the page-borrowed Turnstile token in the X-Turnstile-Token header", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce(
        successfulReplay(),
      )
      const result = await runStellaisle()
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          originUrl: STELLAISLE_ORIGIN,
          pageUrl: siteStart,
          fetchUrl: `${STELLAISLE_ORIGIN}/api/user/checkin`,
          fetchOptions: expect.objectContaining({
            method: "POST",
            body: "{}",
            headers: expect.objectContaining({
              Authorization: "Bearer test-token",
            }),
          }),
          turnstileTokenPlacement: "header",
          turnstileParamName: "X-Turnstile-Token",
          turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("maps a deferred verified replay to a retryable verification result", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      vi.mocked(tempWindowTurnstileFetch).mockRejectedValueOnce(
        new SiteRequestDeferred(),
      )
      await expect(runStellaisle()).resolves.toMatchObject({
        kind: "executed",
        retryable: true,
        result: {
          status: "failed",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
        },
      })
    })

    it("rethrows unrelated errors from the assisted replay", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      vi.mocked(tempWindowTurnstileFetch).mockRejectedValueOnce(
        new TypeError("network connection reset"),
      )

      await expect(runStellaisle()).rejects.toThrow("network connection reset")
    })

    it.each([true, false])(
      "keeps the replay path with configured login %s",
      async (configured) => {
        const site = configured ? { ...account, login: passwordLogin } : account
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
        vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce(
          successfulReplay(),
        )
        await expect(runStellaisle(site)).resolves.toMatchObject({
          kind: "executed",
          result: { status: "success" },
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
        expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
        expect(login.loginAccount).not.toHaveBeenCalled()
      },
    )

    it.each([
      [
        true,
        "timeout",
        "autoCheckin:providerFallback.nativePageVerificationRequired",
      ],
      [
        false,
        "manual_required",
        "autoCheckin:providerFallback.verificationAssistanceDisabled",
      ],
    ] as const)(
      "keeps verification failure or expiry as a manual retry result (continue=%s)",
      async (continueWhenVerificationRequired, status, messageKey) => {
        const site = {
          ...account,
          checkIn: {
            ...account.checkIn,
            continueWhenVerificationRequired,
          },
        }
        vi.mocked(newApiFamilyRequests.data).mockResolvedValue(eligible)
        vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
          success: false,
          error: "Turnstile token unavailable",
          turnstile: { status, hasTurnstile: true },
        })
        await expect(runStellaisle(site)).resolves.toMatchObject({
          kind: "executed",
          result: {
            status: "failed",
            reasonCode: "manual_verification_required",
            messageKey,
            messageParams: { checkInUrl: siteStart },
          },
          confirmation: { kind: "observed" },
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
          expect.objectContaining({
            allowManualVerification: continueWhenVerificationRequired,
          }),
          expect.anything(),
        )
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
        expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      },
    )

    it("stops the verified replay when admission is revoked before dispatch", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      const guard = vi.fn(async () => false)
      const send = vi.fn()
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          await hooks!.withFetchDispatch!(async () => {
            send()
            throw new Error("Replay must not be sent")
          })
          throw new Error("Replay dispatch did not settle")
        },
      )
      await expect(
        runStellaisle(account, {
          context: {
            ...DEFAULT_PROVIDER_CONTEXT,
            beforeRecoveredMutation: guard,
          },
        }),
      ).resolves.toMatchObject({
        kind: "executed",
        result: {
          status: "skipped",
          reasonCode: "account_unavailable",
        },
      })
      expect(send).not.toHaveBeenCalled()
      expect(guard).toHaveBeenCalled()
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("keeps an overridden status route for the header replay request", async () => {
      const site = {
        ...account,
        checkIn: {
          ...account.checkIn,
          routeOverrides: {
            [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
              path: "/api/user/checkin/",
              observedAt: Date.now(),
              source: CHECK_IN_ROUTE_OVERRIDE_SOURCES.Manual,
            },
          },
        },
      }
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(eligible)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(siteStart)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce(
        successfulReplay(),
      )
      await expect(runStellaisle(site)).resolves.toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      expect(newApiFamilyRequests.data).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          endpoint: expect.stringMatching(/^\/api\/user\/checkin\/\?month=/),
        }),
      )
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          fetchUrl: `${STELLAISLE_ORIGIN}/api/user/checkin/`,
          turnstileTokenPlacement: "header",
          turnstileParamName: "X-Turnstile-Token",
        }),
        expect.anything(),
      )
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("does not interpret a denied read as site disablement", async () => {
      mockFetchSupportCheckIn.mockResolvedValue(false)
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError("Forbidden", 403),
      )
      expect(await detect()).toMatchObject({
        outcome: "unknown",
        reason: "permission_denied",
      })
    })

    it("requires saved status credentials even with login configured", () => {
      const site = {
        ...account,
        account_info: { ...account.account_info, access_token: "" },
        login: passwordLogin,
      }
      expect(newApiProvider.getReadiness(site)).toMatchObject({ ready: false })
    })
  })

  describe("Qulink points check-in", () => {
    const qulinkAccount = buildSiteAccount({
      ...mockAccount,
      site_url: "https://qulink.cyou",
      account_info: { ...mockAccount.account_info, id: "35852" },
    })
    const preview = {
      day: "2026-12-02",
      timeZone: "Asia/Shanghai",
      rewardPoints: 10,
      rawQuotaPerPoint: 500_000,
      rewardRaw: 5_000_000,
      checkedIn: false,
      claimedAt: null,
      serverTime: "2026-12-01T22:59:56.814Z",
      nextCheckInAt: "2026-12-02T16:00:00.000Z",
      token: "preview-token",
    }

    const executableAccount = {
      ...qulinkAccount,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }
    const runQulink = () =>
      executeSelectedCheckIn({
        account: executableAccount,
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })

    it.each([false, true])(
      "does not reconcile a lost claim with tomorrow's status (checked=%s)",
      async (checkedIn) => {
        vi.useFakeTimers()
        try {
          vi.setSystemTime("2026-12-02T15:59:59Z")
          const tomorrow = {
            ...preview,
            day: "2026-12-03",
            serverTime: "2026-12-02T16:00:02Z",
            nextCheckInAt: "2026-12-03T16:00:00Z",
            checkedIn,
            claimedAt: checkedIn ? "2026-12-02T16:00:01Z" : null,
          }
          const payload = vi.mocked(newApiFamilyRequests.payload)
          payload.mockImplementation(async (request, options) => {
            if (options.options?.method === "POST") {
              request.observer?.onDispatch()
              vi.setSystemTime(tomorrow.serverTime)
              throw new Error("response lost")
            }
            return Date.now() < Date.parse(preview.nextCheckInAt)
              ? preview
              : tomorrow
          })
          await expect(runQulink()).resolves.toMatchObject({
            kind: "executed",
            result: {
              status: "uncertain",
              reasonCode: "mutation_outcome_unknown",
              reconciliation: "unavailable",
            },
            confirmation: { kind: "unavailable" },
            retryable: false,
          })
          expect(
            payload.mock.calls.map(
              ([, options]) => options.options?.method ?? "GET",
            ),
          ).toEqual(["GET", "GET", "POST", "GET"])
        } finally {
          vi.useRealTimers()
        }
      },
    )

    it("refreshes a preview that crosses Shanghai midnight before reporting today", async () => {
      vi.useFakeTimers()
      try {
        const observedAt = Date.parse("2026-12-02T15:59:59Z")
        vi.setSystemTime(observedAt)
        const serverTime = "2026-12-02T16:00:02Z"
        const payload = vi.mocked(newApiFamilyRequests.payload)
        payload
          .mockImplementationOnce(async () => {
            vi.setSystemTime(serverTime)
            return {
              ...preview,
              checkedIn: true,
              claimedAt: preview.serverTime,
            }
          })
          .mockResolvedValueOnce({
            ...preview,
            day: "2026-12-03",
            serverTime,
            nextCheckInAt: "2026-12-03T16:00:00Z",
          })
        await expect(
          newApiProvider.getStatus!({ account: qulinkAccount, observedAt }),
        ).resolves.toMatchObject({
          today: "not_checked",
          resetTimeZone: "Asia/Shanghai",
          evidence: { observedAt: Date.parse(serverTime) },
        })
        expect(payload).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it("expires persisted Qulink status at Shanghai midnight even on a UTC device", async () => {
      const methodId = "new-api:daily-checkin"
      const observedAt = Date.parse("2026-12-02T15:59:59Z")
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce({
        ...preview,
        checkedIn: true,
        claimedAt: "2026-12-02T00:00:01+08:00",
      })
      const status = await newApiProvider.getStatus!({
        account: qulinkAccount,
        observedAt,
      })
      const { checkIn: config } = normalizeSiteAccount({
        ...qulinkAccount,
        checkIn: {
          ...qulinkAccount.checkIn,
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt },
                },
                status,
              },
            },
          },
        },
      })
      const ordinary = normalizeSiteAccount({
        ...qulinkAccount,
        site_url: "https://qulink.cyou.example.org",
        checkIn: config,
      })
      expect(
        ordinary.checkIn.methodKnowledge.methods[methodId]?.status,
      ).not.toHaveProperty("resetTimeZone")
      const stored = config.methodKnowledge.methods[methodId]?.status
      expect(stored).toMatchObject({
        today: "checked",
        resetTimeZone: "Asia/Shanghai",
      })
      expect(isCheckInMethodStatusCurrent(methodId, stored, observedAt)).toBe(
        true,
      )
      expect(
        isCheckInMethodStatusCurrent(
          methodId,
          stored,
          Date.parse("2026-12-02T16:00:00Z"),
        ),
      ).toBe(false)
    })

    it("retains the grant's Shanghai date when the response arrives after reset", async () => {
      vi.useFakeTimers()
      try {
        const claimedAt = "2026-12-02T15:59:59Z"
        vi.setSystemTime(claimedAt)
        vi.mocked(newApiFamilyRequests.payload)
          .mockResolvedValueOnce(preview)
          .mockResolvedValueOnce(preview)
          .mockImplementationOnce(async () => {
            vi.setSystemTime("2026-12-02T16:00:02Z")
            return {
              ...preview,
              serverTime: claimedAt,
              claimedAt,
              checkedIn: true,
              claimed: true,
            }
          })
        await expect(runQulink()).resolves.toMatchObject({
          kind: "executed",
          result: { status: "success" },
          confirmation: {
            kind: "response",
            completedAt: Date.parse(claimedAt),
            resetTimeZone: "Asia/Shanghai",
          },
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it("attributes a negative readback received after Shanghai midnight to its server day", async () => {
      const account = executableAccount
      const prepare = vi
        .spyOn(accountCheckInState, "prepareAccountForSelectedCheckIn")
        .mockResolvedValue(account)
      vi.useFakeTimers()
      try {
        vi.setSystemTime("2026-12-02T23:59:59.800+08:00")
        const receivedAt = Date.parse("2026-12-03T00:00:00.100+08:00")
        const payload = vi.mocked(newApiFamilyRequests.payload)
        payload
          .mockResolvedValueOnce(preview)
          .mockResolvedValueOnce(preview)
          .mockImplementationOnce(async (request) => {
            request.observer?.onDispatch()
            throw new Error("response lost")
          })
          .mockImplementationOnce(async () => {
            vi.setSystemTime(receivedAt)
            return { ...preview, serverTime: "2026-12-02T23:59:59.950+08:00" }
          })

        const { result } = await executeAccountCheckin(
          account,
          account.site_name,
          DEFAULT_PROVIDER_CONTEXT.tempWindowRequestSource,
          DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution,
        )
        expect(result).toMatchObject({
          status: "failed",
          siteDay: "2026-12-02",
          resetTimeZone: "Asia/Shanghai",
          timestamp: receivedAt,
          retryable: true,
        })
        expect(
          payload.mock.calls.map(
            ([, options]) => options.options?.method ?? "GET",
          ),
        ).toEqual(["GET", "GET", "POST", "GET"])
      } finally {
        prepare.mockRestore()
        vi.useRealTimers()
      }
    })

    it("keeps an unresolved execution on the original site day in account history", async () => {
      const account = executableAccount
      const prepare = vi
        .spyOn(accountCheckInState, "prepareAccountForSelectedCheckIn")
        .mockResolvedValue(account)
      vi.useFakeTimers()
      try {
        vi.setSystemTime("2026-12-02T15:59:59Z")
        vi.mocked(newApiFamilyRequests.payload)
          .mockResolvedValueOnce(preview)
          .mockResolvedValueOnce(preview)
          .mockImplementationOnce(async (request) => {
            request.observer?.onDispatch()
            vi.setSystemTime("2026-12-02T16:00:02Z")
            throw new Error("response lost")
          })
          .mockRejectedValue(new Error("unavailable"))
        const { result } = await executeAccountCheckin(
          account,
          account.site_name,
          DEFAULT_PROVIDER_CONTEXT.tempWindowRequestSource,
          DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution,
        )
        expect(result).toMatchObject({
          status: "uncertain",
          siteDay: "2026-12-02",
          resetTimeZone: "Asia/Shanghai",
          retryable: false,
        })
        expect(result.timestamp).toBe(Date.now())
      } finally {
        prepare.mockRestore()
        vi.useRealTimers()
      }
    })

    it.each([true, false])(
      "keeps a same-day final readback without another GET (checked=%s)",
      async (checkedIn) => {
        const payload = vi.mocked(newApiFamilyRequests.payload)
        payload
          .mockResolvedValueOnce(preview)
          .mockResolvedValueOnce(preview)
          .mockResolvedValueOnce({})
          .mockResolvedValueOnce({
            ...preview,
            checkedIn,
            claimedAt: checkedIn ? "2026-12-02T00:00:01+08:00" : null,
          })
        await expect(runQulink()).resolves.toMatchObject({
          kind: "executed",
          result: {
            status: checkedIn ? "already_checked" : "failed",
            ...(checkedIn
              ? {
                  awards: [
                    {
                      amount: { value: "10" },
                      event: {
                        namespace: "new-api-checkin-day",
                        id: preview.day,
                      },
                    },
                  ],
                }
              : {}),
          },
          retryable: !checkedIn,
        })
        expect(payload).toHaveBeenCalledTimes(4)
      },
    )

    it("does not count preview dispatch as a submitted claim when POST permission is denied", async () => {
      const mutationLifecycle = createAutoCheckinMutationLifecycle()
      const denied = new Error("Missing host permission")
      const payload = vi.mocked(newApiFamilyRequests.payload)
      payload
        .mockImplementationOnce(async (request) => {
          request.observer?.onDispatch()
          request.observer?.onResponse()
          return preview
        })
        .mockRejectedValueOnce(denied)
        .mockRejectedValue(new Error("readback unavailable"))
      await expect(
        checkInForTest(qulinkAccount, {
          ...DEFAULT_PROVIDER_CONTEXT,
          mutationLifecycle,
        }),
      ).rejects.toBe(denied)
      expect(mutationLifecycle.dispatched).toBe(false)
      expect(payload).toHaveBeenCalledTimes(2)
    })

    it("observes the POST alone when its response is lost and readback succeeds", async () => {
      const mutationLifecycle = createAutoCheckinMutationLifecycle()
      const payload = vi.mocked(newApiFamilyRequests.payload)
      payload.mockImplementation(async (request, options) => {
        request.observer?.onDispatch()
        if (options.options?.method === "POST")
          throw new Error("connection reset")
        request.observer?.onResponse()
        return preview
      })
      await expect(
        checkInForTest(qulinkAccount, {
          ...DEFAULT_PROVIDER_CONTEXT,
          mutationLifecycle,
        }),
      ).resolves.toMatchObject({ status: "failed" })
      expect(payload.mock.calls.map(([request]) => request.observer)).toEqual([
        undefined,
        mutationLifecycle,
        undefined,
      ])
      expect(mutationLifecycle).toMatchObject({
        dispatched: true,
        responseReceived: false,
      })
    })

    it("discovers check-in status from Qulink's points route", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce(preview)

      await expect(
        newApiProvider.detect!({ account: qulinkAccount, observedAt: 701 }),
      ).resolves.toMatchObject({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 701 },
        },
        status: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: 701 },
        },
      })
      expect(newApiFamilyRequests.payload).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://qulink.cyou",
          auth: expect.objectContaining({ userId: "35852" }),
        }),
        { endpoint: "/api/points/check-in" },
      )
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("reads the checked-in state from Qulink's bare points response", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce({
        ...preview,
        checkedIn: true,
        claimedAt: "2026-12-02T00:00:01.000+08:00",
      })

      await expect(
        newApiProvider.getStatus!({
          account: qulinkAccount,
          observedAt: 702,
        }),
      ).resolves.toMatchObject({
        outcome: "known",
        availability: "enabled",
        today: "checked",
        evidence: { source: "probe", observedAt: 702 },
      })
      expect(newApiFamilyRequests.payload).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://qulink.cyou",
          auth: expect.objectContaining({ userId: "35852" }),
        }),
        { endpoint: "/api/points/check-in" },
      )
    })

    it("claims the previewed reward with the native request contract", async () => {
      vi.mocked(newApiFamilyRequests.payload)
        .mockResolvedValueOnce(preview)
        .mockResolvedValueOnce({
          ...preview,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
          claimed: true,
        })

      const result = await newApiProvider.checkIn(
        {
          ...qulinkAccount,
          site_type: SITE_TYPES.QULINK,
          authType: AuthTypeEnum.Cookie,
        },
        DEFAULT_PROVIDER_CONTEXT,
      )
      expect(result).toMatchObject({ status: CHECKIN_RESULT_STATUS.SUCCESS })
      expect(JSON.stringify(result)).not.toContain("preview-token")
      expect(
        vi.mocked(newApiFamilyRequests.payload).mock.calls[1]?.[0]
          .requestHeaders,
      ).toBeUndefined()
      expect(newApiFamilyRequests.payload).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          auth: expect.objectContaining({ userId: "35852" }),
        }),
        { endpoint: "/api/points/check-in" },
      )
      expect(newApiFamilyRequests.payload).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          forceTempWindow: true,
          auth: expect.objectContaining({ userId: "35852" }),
        }),
        {
          endpoint: "/api/points/check-in",
          options: {
            method: "POST",
            body: "{}",
            headers: { "x-preview-token": "preview-token" },
          },
        },
      )
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it.each([
      ["network failure", new Error("connection reset")],
      ["timeout", new Error("request timed out")],
    ])("reads back after a dispatched Qulink POST %s", async (_case, error) => {
      const lifecycle = createAutoCheckinMutationLifecycle()
      vi.mocked(newApiFamilyRequests.payload)
        .mockResolvedValueOnce(preview)
        .mockImplementationOnce(async (_request, options) => {
          if (options?.options?.method === "POST") lifecycle.onDispatch()
          throw error
        })
        .mockResolvedValueOnce({
          ...preview,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        })

      const result = await checkInForTest(qulinkAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        mutationLifecycle: lifecycle,
      })

      expect(result.status).toBe(CHECKIN_RESULT_STATUS.ALREADY_CHECKED)
      expect(result.awards).toMatchObject([
        {
          amount: { value: "10" },
          event: { namespace: "new-api-checkin-day", id: preview.day },
        },
      ])
      expect(lifecycle.dispatched).toBe(true)
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(3)
      expect(newApiFamilyRequests.payload).toHaveBeenNthCalledWith(
        3,
        expect.anything(),
        { endpoint: "/api/points/check-in" },
      )
    })

    it.each([
      {
        name: "matching-day not-checked state",
        readback: { ...preview, checkedIn: false },
        expected: CHECKIN_RESULT_STATUS.FAILED,
      },
      {
        name: "matching-day checked state",
        readback: {
          ...preview,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        },
        expected: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      },
      {
        name: "different-day checked state",
        readback: {
          ...preview,
          day: "2026-12-01",
          serverTime: "2026-12-01T12:00:00.000+08:00",
          nextCheckInAt: "2026-12-02T00:00:00.000+08:00",
          checkedIn: true,
          claimedAt: "2026-12-01T12:00:01.000+08:00",
        },
        expected: CHECKIN_RESULT_STATUS.UNCERTAIN,
      },
      {
        name: "missing-day checked state",
        readback: {
          ...preview,
          day: undefined,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        },
        expected: CHECKIN_RESULT_STATUS.UNCERTAIN,
      },
      {
        name: "missing-token checked state",
        readback: {
          ...preview,
          token: undefined,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        },
        expected: CHECKIN_RESULT_STATUS.UNCERTAIN,
      },
      {
        name: "malformed checked state",
        readback: {
          ...preview,
          rewardPoints: 0,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        },
        expected: CHECKIN_RESULT_STATUS.UNCERTAIN,
      },
    ])(
      "only permits retry after a valid readback for the previewed day ($name)",
      async ({ readback, expected }) => {
        const lifecycle = createAutoCheckinMutationLifecycle()
        vi.mocked(newApiFamilyRequests.payload)
          .mockResolvedValueOnce(preview)
          .mockImplementationOnce(async (_request, options) => {
            if (options?.options?.method === "POST") lifecycle.onDispatch()
            return { checkedIn: false }
          })
          .mockResolvedValueOnce(readback)

        const result = await checkInForTest(qulinkAccount, {
          ...DEFAULT_PROVIDER_CONTEXT,
          mutationLifecycle: lifecycle,
        })

        expect(result.status).toBe(expected)
        expect(
          canAutomaticallyRetryCheckinResult(result, "new-api:daily-checkin"),
        ).toBe(expected === CHECKIN_RESULT_STATUS.FAILED)
        expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(3)
      },
    )

    it("reads back when a successful HTTP response has an incomplete claim body", async () => {
      const lifecycle = createAutoCheckinMutationLifecycle()
      vi.mocked(newApiFamilyRequests.payload)
        .mockResolvedValueOnce(preview)
        .mockImplementationOnce(async (_request, options) => {
          if (options?.options?.method === "POST") lifecycle.onDispatch()
          lifecycle.onResponse()
          return { checkedIn: true }
        })
        .mockResolvedValueOnce({
          ...preview,
          checkedIn: true,
          claimedAt: "2026-12-02T00:00:01.000+08:00",
        })

      const result = await checkInForTest(qulinkAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        mutationLifecycle: lifecycle,
      })

      expect(result.status).toBe(CHECKIN_RESULT_STATUS.ALREADY_CHECKED)
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(3)
    })

    it("does not retry when Qulink readback cannot establish today's status", async () => {
      const lifecycle = createAutoCheckinMutationLifecycle()
      vi.mocked(newApiFamilyRequests.payload)
        .mockResolvedValueOnce(preview)
        .mockImplementationOnce(async (_request, options) => {
          if (options?.options?.method === "POST") lifecycle.onDispatch()
          throw new Error("response lost")
        })
        .mockResolvedValueOnce({ checkedIn: "false" })

      const result = await checkInForTest(qulinkAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        mutationLifecycle: lifecycle,
      })

      expect(result.status).toBe(CHECKIN_RESULT_STATUS.UNCERTAIN)
      expect(
        canAutomaticallyRetryCheckinResult(result, "new-api:daily-checkin"),
      ).toBe(false)
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(3)
    })

    it("does not attribute an existing grant to a rejected duplicate claim", async () => {
      vi.mocked(newApiFamilyRequests.payload)
        .mockResolvedValueOnce(preview)
        .mockResolvedValueOnce({
          ...preview,
          checkedIn: true,
          claimed: false,
          claimedAt: preview.serverTime,
        })
      const result = await newApiProvider.checkIn(
        qulinkAccount,
        DEFAULT_PROVIDER_CONTEXT,
      )
      expect(result.status).toBe(CHECKIN_RESULT_STATUS.ALREADY_CHECKED)
      expect(result.awards).toBeUndefined()
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(2)
    })

    it("does not post again when the status preview says today's reward is claimed", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce({
        ...preview,
        checkedIn: true,
        claimedAt: "2026-12-02T00:00:01.000+08:00",
      })

      await expect(
        newApiProvider.checkIn(qulinkAccount, DEFAULT_PROVIDER_CONTEXT),
      ).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      })
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(1)
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("stops the recovered mutation if the user disabled it after the preview", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce(preview)
      const result = await newApiProvider.checkIn(qulinkAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation: async () => false,
      })
      expect(result.status).toBe(CHECKIN_RESULT_STATUS.SKIPPED)
      expect(newApiFamilyRequests.payload).toHaveBeenCalledOnce()
    })
    it("does not trust a checked preview missing the claimed timestamp", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce({
        ...preview,
        checkedIn: true,
        claimedAt: null,
      })
      const result = await newApiProvider.checkIn(
        qulinkAccount,
        DEFAULT_PROVIDER_CONTEXT,
      )
      expect(result.status).toBe(CHECKIN_RESULT_STATUS.FAILED)
      expect(result.awards).toBeUndefined()
      expect(newApiFamilyRequests.payload).toHaveBeenCalledOnce()
    })

    it("rejects malformed status without sending a claim", async () => {
      vi.mocked(newApiFamilyRequests.payload).mockResolvedValueOnce({
        ...preview,
        rewardPoints: 0,
      })

      await expect(
        newApiProvider.checkIn(qulinkAccount, DEFAULT_PROVIDER_CONTEXT),
      ).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "checkin_unconfirmed",
      })
      expect(newApiFamilyRequests.payload).toHaveBeenCalledTimes(1)
    })
  })

  it.each([
    "flowbee.top",
    "https://flowbee.top.other.example",
    "https://other.example/flowbee.top",
  ])(
    "keeps ordinary New API award units outside the verified Flowbee host: %s",
    (siteUrl) => {
      const awards = readNewApiAwards(
        { ...mockAccount, site_url: siteUrl },
        {
          checkin_date: formatLocalDayKey(),
          quota_awarded: 500,
          points_awarded: 214,
        },
      )
      expect(awards?.[0]?.asset).toMatchObject({
        kind: "currency",
        code: "USD",
      })
    },
  )

  it.each([
    { identity: "123", source: "navigation", complete: true },
    { identity: "another-user", source: "navigation", complete: true },
    { identity: "123", source: "script", complete: true },
    { identity: "123", source: "script", complete: false },
  ])(
    "uses $source evidence with configured login (complete=$complete, identity=$identity)",
    async ({ identity, source, complete }) => {
      const { account, clicked, sendSiteAction } =
        prepareAccountSession(identity)
      const navigate = vi.fn()
      const original = sendSiteAction.getMockImplementation()!
      let inspections = 0
      sendSiteAction.mockImplementation(async (action, details) => {
        if (action === RuntimeActionIds.ContentInspectCheckinPage) {
          inspections++
          return {
            success: true,
            hasTarget: inspections > 1,
            candidates:
              inspections === 1 && source === "navigation"
                ? ["/rewards/daily"]
                : [],
          } as any
        }
        if (action === RuntimeActionIds.ContentCheckinFeedbackScan)
          return {
            success: true,
            data: {
              status: complete ? "completed" : "partial",
              pageCandidates: [{ path: "/rewards/daily", sources: ["script"] }],
            },
          } as any
        return original(action, details)
      })
      login.loginAccount.mockImplementation(async (request) => {
        await request.onAuthenticated({
          tabId: 11,
          assertOrigin: async () => {},
          sendSiteAction,
          navigate,
          waitForReadyPage: vi.fn(),
          setVerificationReason: vi.fn(),
        })
        return { status: "authenticated", identity: "123" }
      })
      vi.mocked(newApiFamilyRequests.data).mockImplementation(
        async () =>
          ({
            enabled: true,
            stats: { checked_in_today: clicked.mock.calls.length > 0 },
          }) as any,
      )
      const result = await checkInForTest(account)
      const destination = "https://site.example.invalid/rewards/daily"
      if (complete)
        expect(navigate).toHaveBeenCalledWith(destination, {
          reuseCurrentPage: true,
        })
      else
        expect(navigate).not.toHaveBeenCalledWith(
          destination,
          expect.anything(),
        )
      if (source === "script")
        expect(sendSiteAction).toHaveBeenCalledWith(
          RuntimeActionIds.ContentCheckinFeedbackScan,
          {
            params: {
              originUrl: "https://site.example.invalid",
              requestId: expect.any(String),
              input: {
                baseUrl: "https://site.example.invalid",
                siteType: SITE_TYPES.NEW_API,
                purpose: "native_page",
              },
            },
          },
        )
      expect(account.checkIn.nativePagePath).toBeUndefined()
      const canClick = complete && identity === "123"
      expect(clicked).toHaveBeenCalledTimes(canClick ? 1 : 0)
      expect(result.status).toBe(canClick ? "success" : "failed")
      if (!complete)
        expect(result.messageKey).toBe(
          "autoCheckin:providerFallback.nativePageTargetNotFound",
        )
      if (identity !== "123")
        expect(result.messageParams).toEqual({
          checkInUrl: "https://site.example.invalid/rewards/daily",
        })
    },
  )

  it.each([undefined, "/rewards/custom"])(
    "allows target-based discovery even with a manual page path (%s)",
    async (path) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
      })
      await checkInForTest({
        ...mockAccount,
        checkIn: { ...mockAccount.checkIn, nativePagePath: path },
      })
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledWith(
        expect.objectContaining({ discoverCheckInPage: true }),
      )
    },
  )
  it("revalidates a matching remembered native path without replacing the manual destination", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "missing check-in signature header",
      data: null,
    })
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
      success: false,
      reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
    })
    const account = {
      ...mockAccount,
      checkIn: {
        ...mockAccount.checkIn,
        nativePagePath: "/broken",
        nativePageHint: {
          path: "/invite",
          configuredPath: "/broken",
          origin: new URL(mockAccount.site_url).origin,
          siteType: mockAccount.site_type,
          userId: String(mockAccount.account_info.id),
          observedAt: Date.now(),
        },
      },
    }
    await checkInForTest(account)
    expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledWith(
      expect.objectContaining({ learnedPagePath: "/invite" }),
    )
    expect(account.checkIn.nativePagePath).toBe("/broken")
  })
  it.each([
    "already-checked",
    "native-readback",
    "duplicate-response",
    "duplicate-without-record",
  ])("preserves Flowbee points through %s reconciliation", async (mode) => {
    const record = {
      checkin_date: formatLocalDayKey(),
      quota_awarded: 0,
      points_awarded: 214,
    }
    const status = {
      enabled: true,
      stats: { checked_in_today: true, records: [record] },
    }
    if (mode === "already-checked") {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(status)
    } else {
      mockCheckInStatusSequence(false)
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: mode.startsWith("duplicate")
          ? "今日已签到"
          : "ALTCHA verification required",
        data: mode === "duplicate-response" ? record : null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue(status)
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
      })
    }
    const result = await checkInForTest({
      ...mockAccount,
      site_url: "https://flowbee.top",
      ...(mode === "native-readback" ? { authType: AuthTypeEnum.Cookie } : {}),
      ...(mode === "already-checked"
        ? {
            login: {
              methodId: "password",
              credentials: { username: "target", password: "fixture" },
            },
          }
        : {}),
    })
    expect(result.status).toBe(
      mode === "native-readback"
        ? CHECKIN_RESULT_STATUS.SUCCESS
        : CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    )
    if (mode === "duplicate-without-record")
      expect(result.awards).toBeUndefined()
    else
      expect(result.awards).toMatchObject([
        {
          amount: { status: "known", value: "214" },
          asset: { kind: "quota", id: "flowbee:daily-points" },
          event: { namespace: "new-api-checkin-day", id: formatLocalDayKey() },
        },
      ])
    if (mode === "already-checked")
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
  })
  it("preserves Flowbee's native points from a successful check-in instead of quota", async () => {
    mockCheckInStatusSequence(false)
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: true,
      message: "",
      data: {
        checkin_date: formatLocalDayKey(),
        quota_awarded: 0,
        points_awarded: 214,
      },
    })
    const result = await checkInForTest({
      ...mockAccount,
      site_url: "https://flowbee.top",
    })
    expect(result.status).toBe(CHECKIN_RESULT_STATUS.SUCCESS)
    expect(result.awards).toMatchObject([
      {
        amount: {
          status: "known",
          value: "214",
          source: { inputs: ["points_awarded"] },
        },
        asset: {
          kind: "quota",
          id: "flowbee:daily-points",
          label: "Flowbee daily points",
          displayScale: 1,
          displayLabel: "points",
        },
        event: { namespace: "new-api-checkin-day", id: formatLocalDayKey() },
        fulfillment: "credited",
      },
    ])
  })
  it("retains a rate-limit refusal with its final not-checked observation", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "too many requests",
      data: null,
    })
    mockCheckInStatusSequence(false)
    await expect(checkInForTest(tokenAssistedAccount)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "upstream_error",
      rawMessage: "too many requests",
      confirmation: { kind: "observed", status: { today: "not_checked" } },
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("returns a dispatched HTTP 429 promptly for background retry, without replaying the claim inline", async () => {
    const rateLimit = new ApiError("Too many requests", 429)
    vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(rateLimit)
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    mutationLifecycle.onDispatch()
    mutationLifecycle.onResponse()

    const result = await checkInForTest(tokenAssistedAccount, {
      ...DEFAULT_PROVIDER_CONTEXT,
      mutationLifecycle,
    })

    expect(result).toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
      rawMessage: "Too many requests",
    })
    expect(
      canAutomaticallyRetryCheckinResult(result, "new-api:daily-checkin"),
    ).toBe(true)
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    expect(newApiFamilyRequests.data).not.toHaveBeenCalled()
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("explains a message-less refusal when check-in has been disabled", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "",
      data: null,
    })
    mockFetchSupportCheckIn.mockResolvedValueOnce(false)
    const result = await checkInForTest(tokenAssistedAccount)
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "method_disabled",
    })
    expect(result.rawMessage).toBeUndefined()
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("keeps a message-less refusal failed when its final status is unavailable", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "",
      data: null,
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(undefined)
    const result = await checkInForTest(tokenAssistedAccount)
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "upstream_error",
      messageKey: "autoCheckin:providerFallback.checkinFailed",
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it.each(["not_present", "token_obtained"] as const)(
    "retains the upstream verification message after assistance omits its own error (%s)",
    async (status) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      mockCheckInStatusSequence(false, false)
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "",
        turnstile: { status, hasTurnstile: status === "token_obtained" },
      })
      await expect(checkInForTest(tokenAssistedAccount)).resolves.toMatchObject(
        {
          status: status === "not_present" ? "failed" : "uncertain",
          rawMessage: "Turnstile token invalid",
        },
      )
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
    },
  )

  it("rechecks account admission after the verified status read when there is no custom dispatch guard", async () => {
    const { resolveAssistedCheckinResult } =
      await import("~/services/checkin/autoCheckin/providers/newApiVerification")
    const post = vi.fn()
    vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
      async (_params, hooks) => {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        return hooks!.withFetchDispatch!(post)
      },
    )
    const beforeRecoveredMutation = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    await expect(
      resolveAssistedCheckinResult({
        ...DEFAULT_PROVIDER_CONTEXT,
        account: tokenAssistedAccount,
        responseMessage: "Turnstile token invalid",
        beforeRecoveredMutation,
      }),
    ).rejects.toMatchObject({
      result: { status: "skipped", reasonCode: "account_unavailable" },
    })
    expect(post).not.toHaveBeenCalled()
  })

  it.each([
    "disabled",
    "checked",
    "unknown",
    "rejected",
    "day changed",
    "guarded",
  ] as const)(
    "rechecks eligibility before verified delivery (%s)",
    async (scenario) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      mockCheckInStatusSequence(false, false)
      const post = vi.fn()
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          vi.mocked(newApiFamilyRequests.data)
            .mockReset()
            .mockResolvedValue(
              scenario === "unknown"
                ? undefined
                : {
                    enabled: scenario !== "disabled",
                    stats: { checked_in_today: scenario === "checked" },
                  },
            )
          return hooks!.withFetchDispatch!(async (recheck, onReply) => {
            if (scenario === "day changed") {
              const clock = vi
                .spyOn(Date, "now")
                .mockReturnValue(Date.now() + 86400000)
              onTestFinished(() => clock.mockRestore())
            }
            await recheck()
            post()
            const reply = {
              success: false,
              status: 429,
              turnstile: {
                status: "token_obtained" as const,
                hasTurnstile: true,
              },
              transportLifecycle: {
                upstreamRequestDispatched: true,
                upstreamResponseReceived: true,
              },
            }
            onReply(reply)
            return reply
          })
        },
      )
      const beforeRecoveredMutation = vi.fn(async () => true)
      const result = await checkInForTest(
        tokenAssistedAccount,
        scenario === "guarded"
          ? { ...DEFAULT_PROVIDER_CONTEXT, beforeRecoveredMutation }
          : DEFAULT_PROVIDER_CONTEXT,
      )
      if (scenario === "guarded")
        expect(beforeRecoveredMutation).toHaveBeenCalled()
      expect(post).toHaveBeenCalledTimes(
        scenario === "rejected" || scenario === "guarded" ? 1 : 0,
      )
      expect(result).toMatchObject(
        scenario === "checked"
          ? { status: "already_checked" }
          : {
              reasonCode:
                scenario === "disabled"
                  ? "method_disabled"
                  : scenario === "rejected" || scenario === "guarded"
                    ? "upstream_rejected"
                    : "status_unavailable",
            },
      )
    },
  )

  it("allows automatic Turnstile but stops on interaction without a second context", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "Turnstile token invalid",
      data: null,
    })
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
      success: false,
      error: "Turnstile token unavailable",
      turnstile: { status: "manual_required", hasTurnstile: true },
    })
    mockCheckInStatusSequence(false, false)
    const result = await checkInForTest({
      ...tokenAssistedAccount,
      checkIn: {
        ...tokenAssistedAccount.checkIn,
        continueWhenVerificationRequired: false,
      },
    })

    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageParams: {
        checkInUrl: "https://site.example.invalid/console/personal",
      },
    })
    expect(tempWindowTurnstileFetch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ allowManualVerification: false }),
      expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
    )
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("reports an unavailable check-in route before attempting verification assistance", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "Turnstile token invalid",
      data: null,
    })
    mockCheckInStatusSequence(false)
    vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(null)
    await expect(checkInForTest(tokenAssistedAccount)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "checkin_page_unavailable",
    })
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("discards the initial observation when fallback verification cannot read status", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "Turnstile token invalid",
      data: null,
    })
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    vi.mocked(tempWindowTurnstileFetch)
      .mockResolvedValueOnce({
        success: false,
        error: "initial verification error",
        turnstile: { status: "not_present", hasTurnstile: false },
      })
      .mockResolvedValueOnce({
        success: false,
        error: "fallback verification error",
        turnstile: { status: "not_present", hasTurnstile: false },
      })
    mockCheckInStatusSequence(false, false)
    vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
      new Error("final read failed"),
    )
    const result = await checkInForTest(tokenAssistedAccount)
    expect(result).toMatchObject({
      status: "failed",
      rawMessage: "initial verification error",
    })
    expect(result).toMatchObject({ confirmation: { kind: "unavailable" } })
    expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
    expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
  })

  it("discards the initial observation when the fallback window returns no reply", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "Turnstile token invalid",
      data: null,
    })
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    vi.mocked(tempWindowTurnstileFetch)
      .mockResolvedValueOnce({
        success: false,
        error: "initial verification error",
        turnstile: { status: "not_present", hasTurnstile: false },
      })
      // The browser message boundary can return no usable payload.
      .mockResolvedValueOnce(null as unknown as TempWindowTurnstileFetch)
    mockCheckInStatusSequence(false, false)
    const result = await checkInForTest(tokenAssistedAccount)
    expect(result).toMatchObject({
      status: "failed",
      rawMessage: "initial verification error",
    })
    expect(result).not.toHaveProperty("confirmation")
    expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
    expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
  })

  it.each(["checked", "repeated_rollover"])(
    "uses one rollover guard for lost-response final readback (%s)",
    async (finalRead) => {
      const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
      vi.useFakeTimers()
      vi.setSystemTime(startedAt)
      try {
        vi.mocked(newApiFamilyRequests.envelope).mockImplementationOnce(
          async (request) => {
            request.observer?.onDispatch()
            throw new TypeError("Failed to fetch")
          },
        )
        vi.mocked(newApiFamilyRequests.data)
          .mockResolvedValueOnce({
            enabled: true,
            stats: { checked_in_today: false },
          })
          .mockImplementationOnce(async () => {
            vi.setSystemTime(startedAt + 2_000)
            return { enabled: true, stats: { checked_in_today: true } }
          })
          .mockImplementationOnce(async () => {
            if (finalRead === "repeated_rollover")
              vi.setSystemTime(startedAt + 86_402_000)
            return { enabled: true, stats: { checked_in_today: true } }
          })
          .mockResolvedValue(undefined)
        const outcome = await executeSelectedCheckIn({
          account: {
            ...tokenAssistedAccount,
            checkIn: createCompatibilityCheckInConfig({
              siteType: SITE_TYPES.NEW_API,
              supported: true,
              automaticExecutionEnabled: true,
              customCheckIn: {
                turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
              },
            }),
          },
          globalAutomaticExecutionEnabled: true,
          context: DEFAULT_PROVIDER_CONTEXT,
        })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: {
            status: finalRead === "checked" ? "success" : "uncertain",
            reconciliation: finalRead === "checked" ? "checked" : "unavailable",
          },
          ...(finalRead === "checked" ? { retryable: false } : {}),
        })
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
        expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("keeps current-day checked admission after rereading a response crossing midnight", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      vi.mocked(newApiFamilyRequests.data)
        .mockImplementationOnce(async () => {
          vi.setSystemTime(startedAt + 2_000)
          return { enabled: true, stats: { checked_in_today: true } }
        })
        .mockResolvedValue({ enabled: true, stats: { checked_in_today: true } })
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValue({
        success: true,
        message: "",
        data: null,
      })
      const outcome = await executeSelectedCheckIn({
        account: {
          ...tokenAssistedAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
            customCheckIn: {
              turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            },
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })
      expect(outcome).toMatchObject({
        kind: "skipped",
        reason: "already_checked",
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["day", "month"])(
    "rereads a status response crossing a %s boundary before confirming completion",
    async (boundary) => {
      const startedAt = new Date(
        2026,
        0,
        boundary === "month" ? 31 : 2,
        23,
        59,
        59,
      ).getTime()
      const nextDay = startedAt + 2_000
      vi.useFakeTimers()
      vi.setSystemTime(startedAt)
      try {
        const data = vi.mocked(newApiFamilyRequests.data)
        data.mockImplementationOnce(async () => {
          vi.setSystemTime(nextDay)
          return {
            enabled: true,
            stats: {
              checked_in_today: true,
              records: [
                {
                  checkin_date: formatLocalDayKey(new Date(startedAt)),
                  quota_awarded: 500,
                },
              ],
            },
          }
        })
        data.mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        await expect(
          newApiProvider.getStatus!({
            account: tokenAssistedAccount,
            observedAt: startedAt,
          }),
        ).resolves.toMatchObject({ today: "not_checked" })
        expect(data).toHaveBeenCalledTimes(2)
        const secondOptions = data.mock.calls[1]![1]
        expect(secondOptions.endpoint).toContain(
          boundary === "month" ? "month=2026-02" : "month=2026-01",
        )
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("uses the check-in command to read status before sending the claim", async () => {
    vi.mocked(newApiFamilyRequests.data).mockImplementation(async (request) => {
      if (
        request.protectionBypassExecution !==
        DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution
      ) {
        throw new ApiError(
          "Expected JSON",
          200,
          undefined,
          API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
        )
      }
      return { enabled: true, stats: { checked_in_today: false } }
    })
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValue({
      success: true,
      message: "",
      data: { checkin_date: formatLocalDayKey(), quota_awarded: 500 },
    })

    const outcome = await executeSelectedCheckIn({
      account: {
        ...tokenAssistedAccount,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
          customCheckIn: {
            turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
          },
        }),
      },
      globalAutomaticExecutionEnabled: true,
      context: DEFAULT_PROVIDER_CONTEXT,
    })

    expect(outcome).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
  })

  it("creates a caller request when execution status has no supplied request", async () => {
    vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
      enabled: true,
      stats: { checked_in_today: false },
    })

    const executionProvider = newApiProvider.forExecution!(
      DEFAULT_PROVIDER_CONTEXT,
    )
    const status = await executionProvider.getStatus({
      account: tokenAssistedAccount,
      observedAt: 100,
    })

    expect(status).toMatchObject({
      outcome: "known",
      today: "not_checked",
    })
    expect(newApiFamilyRequests.data).toHaveBeenCalledOnce()
    expect(
      vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[1].endpoint,
    ).toContain("/api/user/checkin")
  })

  it("binds a supplied status request to the active execution context", async () => {
    vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
      enabled: true,
      stats: { checked_in_today: false },
    })

    const request = createCheckInRequest(
      tokenAssistedAccount,
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
      DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution,
    )
    const executionProvider = newApiProvider.forExecution!(
      DEFAULT_PROVIDER_CONTEXT,
    )
    const status = await executionProvider.getStatus({
      account: tokenAssistedAccount,
      request,
      observedAt: 100,
    })

    expect(status).toMatchObject({
      outcome: "known",
      today: "not_checked",
    })
    expect(
      vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[0],
    ).toMatchObject({
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution:
        DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution,
    })
  })

  it("attributes a delayed successful record to its confirmed date", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      vi.mocked(newApiFamilyRequests.envelope).mockImplementationOnce(
        async () => {
          vi.setSystemTime(startedAt + 2_000)
          return {
            success: true,
            message: "",
            data: { checkin_date: "2026-01-31", quota_awarded: 500 },
          }
        },
      )
      const outcome = await executeSelectedCheckIn({
        account: {
          ...tokenAssistedAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
            customCheckIn: {
              turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            },
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: { status: "known", value: "0.001" },
            },
          ],
        },
      })
      if (outcome.kind === "executed")
        expect(formatLocalDayKey(new Date(outcome.completedAt!))).toBe(
          "2026-01-31",
        )
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(
    [
      ["permission denied for check-in", "permission_denied"],
      ["unauthorized check-in request", "authentication_required"],
    ].flatMap(([message, reason]) =>
      [200, 401, 403].flatMap((status) =>
        [true, false, undefined].flatMap((checked) =>
          [false, true].map((fallback) => ({
            message,
            reason,
            status,
            checked,
            fallback,
          })),
        ),
      ),
    ),
  )(
    "preserves terminal assisted replay refusals (HTTP: $status, reason: $reason, checked: $checked, fallback: $fallback)",
    async ({ message, reason, status, checked, fallback }) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      const data = vi.mocked(newApiFamilyRequests.data)
      data.mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      data.mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      data.mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      if (fallback) {
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
          success: false,
          error: "Turnstile token unavailable",
          turnstile: { status: "not_present", hasTurnstile: false },
        })
        data.mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
      }
      data.mockResolvedValueOnce(
        checked === undefined
          ? undefined
          : {
              enabled: true,
              stats: { checked_in_today: checked },
            },
      )
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: status === 200,
        status,
        headers: { "content-type": "application/json" },
        data: { success: false, message, data: null },
        ...(status === 200 ? {} : { error: message }),
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })
      const outcome = await executeSelectedCheckIn({
        account: {
          ...tokenAssistedAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
            customCheckIn: {
              turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            },
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "failed",
          reasonCode: reason,
          rawMessage: message,
          retryable: false,
        },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(fallback ? 2 : 1)
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(fallback ? 4 : 3)
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(login.loginAccount).not.toHaveBeenCalled()
    },
  )

  it.each(
    [
      {
        body: "HTML",
        payload: "<html>403 Forbidden: permission denied for check-in</html>",
        message: "<html>403 Forbidden: permission denied for check-in</html>",
      },
      { body: "bare", payload: null, message: "HTTP 403 Forbidden" },
      {
        body: "Turnstile challenge",
        payload: {
          success: false,
          message: "Turnstile token invalid",
          data: null,
        },
        message: "Turnstile token invalid",
      },
    ].flatMap((response) =>
      [true, false, undefined].map((checked) => ({ ...response, checked })),
    ),
  )(
    "reconciles an unresolved assisted HTTP 403 response (body: $body, checked: $checked)",
    async ({ payload, message, checked }) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValue({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce(
          checked === undefined
            ? undefined
            : { enabled: true, stats: { checked_in_today: checked } },
        )
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        status: 403,
        headers: {},
        data: payload,
        error: message,
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })

      const outcome = await executeSelectedCheckIn({
        account: {
          ...tokenAssistedAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
            customCheckIn: {
              turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            },
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        result:
          checked === true
            ? { status: "already_checked", retryable: false }
            : checked === undefined &&
                (typeof payload !== "object" || payload?.success !== false)
              ? {
                  status: "uncertain",
                  reasonCode: "upstream_error",
                  rawMessage: message,
                  reconciliation: "unavailable",
                  retryable: true,
                }
              : {
                  status: "failed",
                  reasonCode: "upstream_error",
                  rawMessage: message,
                  retryable: true,
                },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(login.loginAccount).not.toHaveBeenCalled()
    },
  )

  it.each(["permission denied for check-in", "unauthorized check-in request"])(
    "preserves a positive assisted grant despite refusal-like copy: %s",
    async (message) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: { success: true, message, data: { quota_awarded: 500 } },
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })

      const outcome = await executeSelectedCheckIn({
        account: {
          ...tokenAssistedAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
            customCheckIn: {
              turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            },
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          rawMessage: message,
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: { status: "known", value: "0.001" },
            },
          ],
          retryable: false,
        },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    },
  )

  it("retains readback when incognito permission guidance ends the execution", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "Turnstile token invalid",
      data: null,
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
      success: false,
      error: "Turnstile token unavailable",
      turnstile: { status: "not_present", hasTurnstile: false },
    })
    const outcome = await executeSelectedCheckIn({
      account: {
        ...tokenAssistedAccount,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
          customCheckIn: {
            turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
          },
        }),
      },
      globalAutomaticExecutionEnabled: true,
      context: DEFAULT_PROVIDER_CONTEXT,
    })
    expect(outcome).toMatchObject({
      kind: "executed",
      result: {
        status: "failed",
        reasonCode: "manual_verification_required",
        messageKey:
          "autoCheckin:providerFallback.turnstileIncognitoAccessRequired",
        retryable: false,
      },
      confirmation: { kind: "observed" },
    })
    // Admission, direct rejection, and final assisted readback; no fourth outer GET.
    expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
    expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
  })

  it("retains a native pre-admission checked observation across login cleanup at midnight", async () => {
    const observedAt = new Date(2026, 0, 2, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(observedAt)
    try {
      const { account, clicked } = prepareAccountSession()
      const runLogin = login.loginAccount.getMockImplementation()!
      login.loginAccount.mockImplementation(async (request) => {
        const result = await runLogin(request)
        vi.setSystemTime(observedAt + 2_000)
        return result
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: true },
        })

      await expect(checkInForTest(account)).resolves.toMatchObject({
        status: "already_checked",
        confirmation: { kind: "observed", observedAt },
      })
      expect(clicked).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["required", "absent", "lost-reply"])(
    "retains an unconfirmed native click with verification %s",
    async (verification) => {
      vi.useFakeTimers()
      try {
        const { account, clicked, sendSiteAction } = prepareAccountSession(
          "123",
          verification === "lost-reply",
        )
        const original = sendSiteAction.getMockImplementation()!
        sendSiteAction.mockImplementation(async (action, details) => {
          const result = await original(action, details)
          return typeof details === "function" && verification === "required"
            ? ({ ...result, verification: { status: "required" } } as any)
            : result
        })
        vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
          enabled: true,
          stats: { checked_in_today: false },
        })
        const result = checkInForTest(account)
        await vi.advanceTimersByTimeAsync(8500)
        await expect(result).resolves.toMatchObject({
          status: "uncertain",
          reasonCode:
            verification === "required"
              ? "manual_verification_required"
              : "checkin_unconfirmed",
        })
        expect(clicked).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    },
  )
  it("prepares a custom selector before dispatching one immediate native click", async () => {
    const { account, clicked, sendSiteAction } = prepareAccountSession()
    account.checkIn.customCheckIn = {
      turnstilePreTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: "#check-in",
        targetWaitMs: 1000,
      },
    }
    const original = sendSiteAction.getMockImplementation()!
    const dispatchOptions = vi.fn()
    sendSiteAction.mockImplementation((action, details) =>
      original(
        action,
        typeof details === "function"
          ? async () => {
              const options = await details()
              dispatchOptions(options)
              return options
            }
          : details,
      ),
    )
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValue({ enabled: true, stats: { checked_in_today: true } })
    await expect(checkInForTest(account)).resolves.toMatchObject({
      status: "success",
    })
    expect(sendSiteAction).toHaveBeenCalledWith(
      RuntimeActionIds.ContentTriggerCheckinPageAction,
      {
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#check-in",
          targetWaitMs: 1000,
        },
        prepareOnly: true,
      },
    )
    expect(dispatchOptions).toHaveBeenCalledExactlyOnceWith({
      allowManualVerification: true,
      trigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: "#check-in",
        targetWaitMs: 0,
        throttle: { maxAttempts: 1 },
      },
    })
    expect(clicked).toHaveBeenCalledOnce()
  })

  it("waits for a guarded custom selector before native page action dispatch", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "server rejected the check-in request",
      data: null,
    })
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
      success: true,
      reason: "clicked",
      identity: { userId: "123", user: { id: "123" } },
    })
    mockCheckInStatusSequence(false, true)
    const account = {
      ...mockAccount,
      checkIn: {
        ...mockAccount.checkIn,
        customCheckIn: {
          ...mockAccount.checkIn.customCheckIn,
          turnstilePreTrigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#check-in",
          },
        },
      },
    }

    await expect(
      checkInForTest(account, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation: async () => true,
      }),
    ).resolves.toMatchObject({ status: "success" })
    expect(
      vi.mocked(tempWindowTriggerCheckinPageAction).mock.calls[0]?.[1],
    ).toMatchObject({
      beforeNativePageAction: expect.any(Function),
      waitForTargetBeforeGuard: true,
    })
  })
  it.each(["initial", "learned", "candidate"])(
    "preserves manual recovery when protection blocks the %s page during login-backed discovery",
    async (stage) => {
      const { account } = prepareAccountSession()
      account.checkIn.continueWhenVerificationRequired = false
      const path = "/rewards/daily"
      if (stage === "learned") {
        account.checkIn.nativePageHint = {
          path,
          origin: new URL(account.site_url).origin,
          siteType: account.site_type,
          userId: String(account.account_info.id),
          observedAt: Date.now(),
        }
      }
      const sendSiteAction = vi.fn(async (_action: string) => {
        if (stage === "initial") throw new ProtectionPageTimeoutError()
        return {
          success: true,
          hasTarget: false,
          candidates: stage === "candidate" ? [path] : [],
        }
      })
      const waitForReadyPage = vi.fn(async (url: string) => {
        if (url.endsWith(path)) throw new ProtectionPageTimeoutError()
      })
      login.loginAccount.mockImplementation(async (input) => {
        await input.onAuthenticated({
          navigate: vi.fn(),
          waitForReadyPage,
          setVerificationReason: vi.fn(),
          sendSiteAction,
        })
        return { status: "authenticated" }
      })
      const remember = vi.spyOn(
        accountCheckInState,
        "rememberNativeCheckInPage",
      )
      try {
        await expect(checkInForTest(account)).resolves.toMatchObject({
          status: "failed",
          reasonCode: "manual_verification_required",
          messageKey:
            "autoCheckin:providerFallback.verificationAssistanceDisabled",
          messageParams: {
            checkInUrl:
              stage === "initial"
                ? "https://site.example.invalid/console/personal"
                : "https://site.example.invalid/rewards/daily",
          },
        })
        expect(remember).not.toHaveBeenCalled()
      } finally {
        remember.mockRestore()
      }
      expect(sendSiteAction.mock.calls.map(([action]) => action)).toEqual([
        RuntimeActionIds.ContentInspectCheckinPage,
      ])
      expect(waitForReadyPage).toHaveBeenCalledTimes(
        stage === "initial" ? 1 : 2,
      )
    },
  )

  it("stops a protected check-in page before dispatch when manual assistance is off", async () => {
    const { account } = prepareAccountSession()
    account.checkIn.continueWhenVerificationRequired = false
    const setVerificationReason = vi.fn()
    const sendSiteAction = vi.fn()
    login.loginAccount.mockImplementation(async (input) => {
      await input.onAuthenticated({
        navigate: vi.fn(),
        waitForReadyPage: vi
          .fn()
          .mockRejectedValue(new ProtectionPageTimeoutError()),
        setVerificationReason,
        sendSiteAction,
      })
      return { status: "authenticated" }
    })
    await expect(checkInForTest(account)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.verificationAssistanceDisabled",
    })
    expect(setVerificationReason).toHaveBeenCalledWith(
      LOGIN_VERIFICATION_REASONS.CheckIn,
      false,
    )
    expect(sendSiteAction).not.toHaveBeenCalled()
  })

  it.each(["unknown-status", "login-message"])(
    "prepares target login for %s and performs one native claim",
    async (mode) => {
      const { account, clicked } = prepareAccountSession()
      vi.mocked(newApiFamilyRequests.data)
        .mockReset()
        .mockResolvedValueOnce(
          mode === "unknown-status"
            ? {}
            : { enabled: true, stats: { checked_in_today: false } },
        )
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValue({ enabled: true, stats: { checked_in_today: true } })
      vi.mocked(newApiFamilyRequests.envelope).mockReset()
      if (mode === "login-message")
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Login required",
          data: null,
        })
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValue({
        success: true,
        message: "",
        data: { id: "123" },
      })
      await expect(checkInForTest(account)).resolves.toMatchObject({
        status: "success",
      })
      expect(clicked).toHaveBeenCalledOnce()
    },
  )

  it.each([false, true])(
    "preserves native session cancellation with dispatched=%s",
    async (dispatched) => {
      const { account } = prepareAccountSession()
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      login.loginAccount.mockImplementation(async (input) => {
        if (dispatched)
          await input.onAuthenticated({
            navigate: vi.fn(),
            waitForReadyPage: vi.fn(),
            setVerificationReason: vi.fn(),
            assertOrigin: vi.fn(),
            sendSiteAction: async (
              _action: string,
              details?:
                | Record<string, unknown>
                | (() => Promise<Record<string, unknown>>),
            ) => {
              if (_action === RuntimeActionIds.ContentInspectCheckinPage)
                return { success: true, hasTarget: true, candidates: [] }
              if (typeof details !== "function")
                return {
                  success: true,
                  data: {
                    access_token: "test",
                    token_type: "Bearer",
                    access_expires_at: Date.now() / 1000 + 600,
                    session: { sid: "test", current: true },
                    user: { id: "123" },
                  },
                }
              await details()
              return { clicked: false, status: "target_not_found" }
            },
          })
        return { status: "cancelled" }
      })
      await expect(checkInForTest(account)).resolves.toMatchObject({
        status: dispatched ? "uncertain" : "failed",
      })
    },
  )

  it.each([
    {
      data: { enabled: true, stats: { checked_in_today: true } },
      status: "already_checked",
    },
    {
      data: { enabled: false, stats: { checked_in_today: false } },
      status: "failed",
    },
  ])(
    "stops configured login before mutation for status $status",
    async ({ data, status }) => {
      const { account, clicked } = prepareAccountSession()
      vi.mocked(newApiFamilyRequests.envelope).mockReset()
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue(data)
      await expect(checkInForTest(account)).resolves.toMatchObject({ status })
      expect(login.loginAccount).not.toHaveBeenCalled()
      expect(clicked).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    },
  )

  it("does not start a login or mutation when configured-login status is rate limited", async () => {
    const { account } = prepareAccountSession()
    vi.mocked(newApiFamilyRequests.envelope).mockReset()
    vi.mocked(newApiFamilyRequests.data).mockRejectedValue(
      new ApiError("Too many requests", 429),
    )
    await expect(checkInForTest(account)).resolves.toMatchObject({
      status: "failed",
    })
    expect(login.loginAccount).not.toHaveBeenCalled()
    expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
  })

  it("checks current execution intent before the configured-login direct mutation", async () => {
    const { account } = prepareAccountSession()
    vi.mocked(newApiFamilyRequests.envelope).mockReset()
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    await expect(
      checkInForTest(account, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation: async () => false,
      }),
    ).resolves.toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
  })

  it.each([
    { enabled: true, stats: { checked_in_today: true } },
    { enabled: false, stats: { checked_in_today: false } },
    {},
  ])(
    "does not click the authenticated native page without an eligible status %j",
    async (status) => {
      const { account, clicked } = prepareAccountSession()
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockResolvedValue(status)
      await checkInForTest(account)
      expect(login.loginAccount).toHaveBeenCalledOnce()
      expect(clicked).not.toHaveBeenCalled()
    },
  )

  it("reports an unavailable native target without dispatching a claim", async () => {
    const { account, clicked, sendSiteAction } = prepareAccountSession()
    account.checkIn.customCheckIn = {
      turnstilePreTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: "#missing",
      },
    }
    const original = sendSiteAction.getMockImplementation()!
    sendSiteAction.mockImplementation(async (action, details) =>
      details?.prepareOnly
        ? ({ success: false } as any)
        : original(action, details),
    )
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    await expect(checkInForTest(account)).resolves.toMatchObject({
      status: "failed",
    })
    expect(clicked).not.toHaveBeenCalled()
  })

  it.each([
    { readback: "checked", expected: "success" },
    { readback: "not_checked", expected: "uncertain" },
    { readback: "unavailable", expected: "uncertain" },
  ])(
    "reconciles a lost direct claim with configured login ($readback)",
    async ({ readback, expected }) => {
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        .mockImplementationOnce(async () => {
          if (readback === "unavailable") throw new TypeError("Failed to fetch")
          return {
            enabled: true,
            stats: { checked_in_today: readback === "checked" },
          }
        })
      vi.mocked(newApiFamilyRequests.envelope).mockImplementationOnce(
        async (request) => {
          request.observer?.onDispatch()
          throw new TypeError("Failed to fetch")
        },
      )
      await expect(
        checkInForTest(
          {
            ...mockAccount,
            login: {
              methodId: "password",
              credentials: { username: "target", password: "fixture" },
            },
          },
          {
            ...DEFAULT_PROVIDER_CONTEXT,
            mutationLifecycle: createAutoCheckinMutationLifecycle(),
          },
        ),
      ).resolves.toMatchObject({ status: expected })
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
      expect(login.loginAccount).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    },
  )

  it("does not click a delayed target after intent is withdrawn while it renders", async () => {
    let allowed = true
    const { account, clicked } = prepareAccountSession("123", false, () => {
      allowed = false
    })
    account.checkIn.customCheckIn = {
      turnstilePreTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: "#check-in",
        targetWaitMs: 1000,
      },
    }
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    const lifecycle = createAutoCheckinMutationLifecycle()
    const result = await checkInForTest(account, {
      ...DEFAULT_PROVIDER_CONTEXT,
      mutationLifecycle: lifecycle,
      beforeRecoveredMutation: async () => allowed,
    })
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(clicked).not.toHaveBeenCalled()
    expect(lifecycle.dispatched).toBe(false)
  })

  it("reads back an ambiguous content failure after a native click without replay", async () => {
    const { account, clicked, sendSiteAction } = prepareAccountSession()
    const original = sendSiteAction.getMockImplementation()!
    sendSiteAction.mockImplementation(async (action, details?) => {
      const result = await original(action, details)
      return action === RuntimeActionIds.ContentTriggerCheckinPageAction
        ? ({ success: false, error: "Verification observer failed" } as any)
        : result
    })
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      })
    expect((await checkInForTest(account)).status).toBe("success")
    expect(clicked).toHaveBeenCalledTimes(1)
  })

  it("does not click when the page account changes during protection clearance", async () => {
    const { account, clicked } = prepareAccountSession("123", false, () => {
      vi.mocked(newApiFamilyRequests.envelope)
        .mockReset()
        .mockResolvedValueOnce({
          success: true,
          message: "",
          data: { id: "another-user" },
        })
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    expect(
      (
        await checkInForTest(account, {
          ...DEFAULT_PROVIDER_CONTEXT,
          mutationLifecycle,
        })
      ).status,
    ).toBe("failed")
    expect(clicked).not.toHaveBeenCalled()
    expect(mutationLifecycle.dispatched).toBe(false)
  })

  it("keeps a native click uncertain when authenticated readback fails", async () => {
    const { account, clicked } = prepareAccountSession()
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockRejectedValueOnce(new ApiError("unauthorized", 401))
    const result = await checkInForTest(account)
    expect(result).toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
    expect(clicked).toHaveBeenCalledTimes(1)
  })

  it.each(["401", "login required", "invalid access token"])(
    "does not start a native submission after AnyRouter browser recovery returns %s",
    async (message) => {
      const { account, clicked } = prepareAccountSession()
      const mutationLifecycle = createAutoCheckinMutationLifecycle()
      vi.mocked(newApiFamilyRequests.envelope)
        .mockReset()
        .mockImplementationOnce(async (_request, options) => {
          mutationLifecycle.onDispatch()
          await options.browserSessionFallback?.beforeMutationReplay?.()
          mutationLifecycle.onResponse()
          if (message === "401") {
            throw new ApiError(
              "Unauthorized",
              401,
              options.endpoint,
              API_ERROR_CODES.HTTP_401,
            )
          }
          return { success: false, message, data: null }
        })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      const result = await checkInForTest(
        {
          ...account,
          site_url: ANYROUTER_CONSOLE.origin,
          login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
        },
        { ...DEFAULT_PROVIDER_CONTEXT, mutationLifecycle },
      )
      expect(login.loginAccount).not.toHaveBeenCalled()
      expect(clicked).not.toHaveBeenCalled()
      expect(result).toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      })
    },
  )

  it.each(["missing dispatch", "challenge after midnight"])(
    "keeps a claim pending without a matching dispatch day (%s)",
    async (scenario) => {
      const { account } = prepareAccountSession()
      const midnight = new Date(2026, 1, 1).getTime()
      vi.useFakeTimers({ toFake: ["Date"], now: midnight - 20 })
      try {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
          enabled: true,
          stats: { checked_in_today: false },
        })
        const admission = vi.fn()
        vi.mocked(newApiFamilyRequests.envelope)
          .mockReset()
          .mockImplementationOnce(async (request, options) => {
            if (scenario === "challenge after midnight") {
              request.observer?.onDispatch()
              vi.setSystemTime(midnight)
              request.observer?.onResponse()
            }
            admission(
              await options.browserSessionFallback?.shouldReplayMutation?.(),
            )
            throw new ApiError(
              "Verification required",
              200,
              options.endpoint,
              API_ERROR_CODES.ROBOT_CHALLENGE,
            )
          })
        const result = await checkInForTest(account)
        expect(admission).toHaveBeenCalledWith(false)
        expect(result).toMatchObject({
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
          confirmation: { kind: "unavailable" },
        })
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("retains the manual verification error when the check-in URL is unavailable", async () => {
    const { account } = prepareAccountSession()
    vi.mocked(resolveAccountSiteRouteUrl).mockRejectedValueOnce(
      new Error("No route"),
    )
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    vi.mocked(newApiFamilyRequests.envelope)
      .mockReset()
      .mockImplementationOnce(async (request, options) => {
        request.observer?.onDispatch()
        throw new ApiError(
          "Verification required",
          200,
          options.endpoint,
          API_ERROR_CODES.ROBOT_CHALLENGE,
        )
      })
    const result = await checkInForTest(account, {
      ...DEFAULT_PROVIDER_CONTEXT,
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
    })
    expect(result).toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      rawMessage: "Verification required",
    })
    expect(result.messageKey).toBeUndefined()
    expect(result.messageParams).toBeUndefined()
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
  })

  it("prepares the configured login after an attributed HTTP 401 rejection", async () => {
    const { account, clicked } = prepareAccountSession()
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    vi.mocked(newApiFamilyRequests.envelope)
      .mockReset()
      .mockImplementationOnce(async () => {
        mutationLifecycle.onDispatch()
        mutationLifecycle.onResponse()
        throw new ApiError(
          "Unauthorized",
          401,
          "/api/user/checkin",
          API_ERROR_CODES.HTTP_401,
        )
      })
      .mockResolvedValueOnce({
        success: true,
        message: "",
        data: { id: "123" },
      })
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      })
    expect(
      (
        await checkInForTest(account, {
          ...DEFAULT_PROVIDER_CONTEXT,
          mutationLifecycle,
        })
      ).status,
    ).toBe("success")
    expect(login.loginAccount).toHaveBeenCalledTimes(1)
    expect(clicked).toHaveBeenCalledTimes(1)
  })

  it("does not dispatch a native click when intent is withdrawn during page protection", async () => {
    let allowed = true
    const { account, clicked } = prepareAccountSession("123", false, () => {
      allowed = false
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    const result = await checkInForTest(account, {
      ...DEFAULT_PROVIDER_CONTEXT,
      mutationLifecycle,
      beforeRecoveredMutation: async () => allowed,
    })
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(clicked).not.toHaveBeenCalled()
    expect(mutationLifecycle.dispatched).toBe(false)
  })

  it.each(["another-user", ""])(
    "does not click a page belonging to %s",
    async (identity) => {
      const { account, clicked } = prepareAccountSession(identity)
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      expect(await checkInForTest(account)).toMatchObject({
        status: "failed",
        reasonCode: "authentication_required",
        messageKey: identity
          ? "autoCheckin:providerFallback.nativePageIdentityMismatch"
          : "autoCheckin:providerFallback.nativePageIdentityMissing",
      })
      expect(clicked).not.toHaveBeenCalled()
    },
  )

  it("confirms a lost native action reply without clicking again", async () => {
    const { account, sendSiteAction } = prepareAccountSession("123", true)
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      })
    expect((await checkInForTest(account)).status).toBe("success")
    expect(
      sendSiteAction.mock.calls.filter(
        ([action]) =>
          action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      ),
    ).toHaveLength(1)
  })

  it("does not click after execution intent is withdrawn during login", async () => {
    const { account, clicked } = prepareAccountSession()
    vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
      enabled: true,
      stats: { checked_in_today: false },
    })
    const beforeRecoveredMutation = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    await expect(
      checkInForTest(account, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation,
      }),
    ).resolves.toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(clicked).not.toHaveBeenCalled()
  })

  it("uses the configured login directly when saved credentials cannot read status", async () => {
    const { account, sendSiteAction } = prepareAccountSession()
    vi.mocked(newApiFamilyRequests.envelope)
      .mockReset()
      .mockResolvedValueOnce({
        success: true,
        message: "",
        data: { id: "123" },
      })
    vi.mocked(newApiFamilyRequests.data)
      .mockRejectedValueOnce(new ApiError("unauthorized", 401))
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      })
    expect(
      (
        await checkInForTest({
          ...account,
          account_info: { ...account.account_info, access_token: "" },
        })
      ).status,
    ).toBe("success")
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
    expect(
      sendSiteAction.mock.calls.filter(
        ([action]) =>
          action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      ),
    ).toHaveLength(1)
  })
  it("can prepare a configured login without a saved API credential", () => {
    expect(
      newApiProvider.getReadiness({
        ...mockAccount,
        account_info: { ...mockAccount.account_info, access_token: "" },
        login: {
          methodId: "password",
          credentials: { username: "target", password: "fixture" },
        },
      }),
    ).toEqual({ ready: true })
  })
  it.each([
    "dynamic check-in requires page action",
    "Turnstile token invalid",
    "authentication required",
  ])("uses the target login and native page for %s", async (message) => {
    const sendSiteAction = vi.fn(async (action, details?) => {
      if (action === RuntimeActionIds.ContentNewApiDashboardSessionAuth)
        return {
          success: true,
          data: {
            access_token: "dashboard-target",
            token_type: "Bearer",
            access_expires_at: Date.now() / 1000 + 900,
            session: { sid: "target-session", current: true },
            user: { id: "123" },
          },
        }
      if (action === RuntimeActionIds.ContentGetUserFromLocalStorage)
        return { success: true, data: { userId: "123" } }
      if (action === RuntimeActionIds.ContentInspectCheckinPage)
        return { success: true, hasTarget: true, candidates: [] }
      if (typeof details === "function") await details()
      return {
        success: true,
        data: {
          access_token: "dashboard-target",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 900,
          session: { sid: "target-session", current: true },
          user: { id: "123" },
        },
      }
      if (action === RuntimeActionIds.ContentGetUserFromLocalStorage)
        return { success: true, data: { userId: "123" } }
      if (typeof details === "function") await details()
      return {
        success: true,
        status: "clicked",
        clicked: true,
        reason: "clicked",
        verification: { status: "not_present" },
      }
    })
    const navigate = vi.fn(),
      waitForReadyPage = vi.fn(),
      setVerificationReason = vi.fn()
    login.loginAccount.mockImplementation(async (request) => {
      await request.onAuthenticated({
        tabId: 11,
        assertOrigin: async () => {},
        sendSiteAction,
        navigate,
        waitForReadyPage,
        setVerificationReason,
      })
      return { status: "authenticated", identity: "123" }
    })
    vi.mocked(newApiFamilyRequests.envelope)
      .mockResolvedValueOnce({ success: false, message, data: null })
      .mockResolvedValueOnce({
        success: true,
        message: "",
        data: { id: "123" },
      })
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      .mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      })
    const account = {
      ...mockAccount,
      login: {
        methodId: "password",
        credentials: { username: "target", password: "fixture" },
      },
    }
    const result = await checkInForTest(account)
    expect(result.status).toBe("success")
    expect(login.loginAccount).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith(
      "https://site.example.invalid/console/personal",
      { reuseCurrentPage: true },
    )
    expect(
      sendSiteAction.mock.calls.filter(
        ([action]) =>
          action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      ),
    ).toHaveLength(1)
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    expect(newApiFamilyRequests.data).toHaveBeenLastCalledWith(
      expect.objectContaining({
        fetchContext: expect.objectContaining({ tabId: 11 }),
        auth: expect.objectContaining({ accessToken: "dashboard-target" }),
      }),
      expect.anything(),
    )
  })
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      success: false,
      reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
    })
    mockFetchSupportCheckIn.mockResolvedValue(undefined)
    vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
      autoCheckin: { continueWhenVerificationRequired: true },
    } as never)
    vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(
      "https://site.example.invalid/console/personal",
    )
    vi.mocked(safeRandomUUID).mockImplementation((prefix?: string) =>
      prefix ? `${prefix}-mock-uuid` : "mock-uuid",
    )
  })

  it("registers the shared provider for ModelFlare accounts", () => {
    expect(
      autoCheckinMethodRegistry.getCandidates(SITE_TYPES.MODELFLARE),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ provider: newApiProvider }),
      ]),
    )
  })

  describe("getReadiness", () => {
    it("returns ready for a valid account", () => {
      expect(newApiProvider.getReadiness(mockAccount)).toEqual({ ready: true })
    })

    it("leaves automatic-execution intent to the Module", () => {
      const account = {
        ...mockAccount,
        checkIn: buildCheckInConfig(),
      }
      expect(newApiProvider.getReadiness(account)).toEqual({ ready: true })
    })

    it("explains when account data is missing", () => {
      const account = {
        ...mockAccount,
        account_info: { ...mockAccount.account_info, id: "" },
      }
      expect(newApiProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "account_data_missing",
      })
    })

    it("explains when saved credentials are missing", () => {
      const account = {
        ...mockAccount,
        authType: AuthTypeEnum.AccessToken,
        account_info: { ...mockAccount.account_info, access_token: "" },
      }
      expect(newApiProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "credentials_missing",
      })
    })

    it("treats missing authType as access-token auth", () => {
      const account = {
        ...mockAccount,
        authType: undefined as any,
      }
      expect(newApiProvider.getReadiness(account)).toEqual({ ready: true })
    })

    it("requires an access token when authType is missing", () => {
      const account = {
        ...mockAccount,
        authType: undefined as any,
        account_info: { ...mockAccount.account_info, access_token: "" },
      }
      expect(newApiProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "credentials_missing",
      })
    })

    it("allows cookie-auth accounts to check in without an access token", () => {
      const account = {
        ...mockAccount,
        authType: AuthTypeEnum.Cookie,
        account_info: { ...mockAccount.account_info, access_token: "" },
      }
      expect(newApiProvider.getReadiness(account)).toEqual({ ready: true })
    })
  })

  describe("read-only status", () => {
    it.each([
      {
        error: new ApiError(
          "localized denial",
          200,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
          "AUTH_INSUFFICIENT_PRIVILEGE",
        ),
        reason: "permission_denied",
      },
      {
        error: new ApiError(
          "Permission denied. Insufficient privileges.",
          503,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
        reason: "source_unavailable",
      },
      {
        error: new Error("Permission denied. Insufficient privileges."),
        reason: "invalid_response",
      },
    ])(
      "preserves structured error evidence as $reason",
      async ({ error, reason }) => {
        vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(error)
        await expect(
          newApiProvider.detect!({ account: mockAccount, observedAt: 202 }),
        ).resolves.toEqual({
          outcome: "unknown",
          reason,
          attemptedAt: 202,
        })
      },
    )

    it.each([
      "无权进行此操作，权限不足",
      "Permission denied. Insufficient privileges.",
    ])("classifies a message-only permission denial: %s", async (message) => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError(
          message,
          200,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
      )
      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 202 }),
      ).resolves.toEqual({
        outcome: "unknown",
        reason: "permission_denied",
        attemptedAt: 202,
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("uses public site status to classify a disabled deployment independently of error copy", async () => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError(
          "check-in unavailable",
          undefined,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
      )
      mockFetchSupportCheckIn.mockResolvedValueOnce(false)

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 199 }),
      ).resolves.toEqual({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 199 },
        },
        status: {
          outcome: "known",
          availability: "disabled",
          evidence: { source: "probe", observedAt: 199 },
        },
      })
      expect(mockFetchSupportCheckIn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: mockAccount.site_url,
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
          }),
        }),
        undefined,
      )
    })

    it("does not misclassify other business errors while public status remains enabled", async () => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError(
          "failed to update quota",
          undefined,
          "/api/user/checkin",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
      )
      mockFetchSupportCheckIn.mockResolvedValueOnce(true)

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 200 }),
      ).resolves.toEqual({
        outcome: "unknown",
        reason: "invalid_response",
        attemptedAt: 200,
      })
    })

    it("selects a valid disabled deployment without issuing POST", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: false,
        stats: { checked_in_today: false },
      } as any)

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 200 }),
      ).resolves.toEqual({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 200 },
        },
        status: {
          outcome: "known",
          availability: "disabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: 200 },
        },
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("treats a malformed status envelope as unknown", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: true,
        stats: {},
      } as any)

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 201 }),
      ).resolves.toEqual({
        outcome: "unknown",
        reason: "invalid_response",
        attemptedAt: 201,
      })
    })

    it("classifies an authenticated status read failure without hiding it", async () => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError("authentication required", 401),
      )

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 202 }),
      ).resolves.toEqual({
        outcome: "unknown",
        reason: "authentication_required",
        attemptedAt: 202,
      })
    })
  })

  describe("Xmiaom dashboard check-in", () => {
    const account = {
      ...mockAccount,
      site_url: "https://ai.xmiaom.com/",
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=fixture" },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }
    const execute = () =>
      executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })

    it("discovers and submits the dashboard reward on a Cookie account", async () => {
      vi.mocked(newApiFamilyRequests.data).mockImplementation(
        async (_, options) => {
          if (!options.endpoint.startsWith("/api/user/daily-reward?month="))
            throw new ApiError(
              "Permission denied. Insufficient privileges.",
              200,
              options.endpoint,
              API_ERROR_CODES.BUSINESS_ERROR,
            )
          return {
            stats: { checked_in_today: false },
            rule: { requires_confirmation: false },
          }
        },
      )
      mockFetchSupportCheckIn.mockResolvedValue(true)
      vi.mocked(newApiFamilyRequests.envelope)
        .mockResolvedValueOnce({
          success: true,
          message: "",
          data: { id: "123" },
        })
        .mockResolvedValue({
          success: true,
          message: "",
          data: { quota_awarded: 10, checkin_date: formatLocalDayKey() },
        })
      await expect(
        newApiProvider.detect!({ account, observedAt: 100 }),
      ).resolves.toMatchObject({
        detection: { outcome: "matched" },
        status: { availability: "enabled", today: "not_checked" },
      })
      await expect(execute()).resolves.toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          awards: [
            {
              kind: "gift-credit",
              scope: { walletId: "xmiaom:temporary-balance" },
              amount: { value: "0.00002" },
              validity: { kind: "unknown" },
            },
          ],
        },
      })
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(2)
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[1]?.[1],
      ).toEqual({
        endpoint: "/api/user/daily-reward",
        options: { method: "POST" },
      })
    })
    it("keeps the rules link without posting when the version is missing", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        stats: { checked_in_today: false },
        rule: { requires_confirmation: true },
      })
      mockFetchSupportCheckIn.mockResolvedValue(true)
      const checkInUrl = "https://ai.xmiaom.com/dashboard/overview"
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(checkInUrl)
      await expect(execute()).resolves.toMatchObject({
        kind: "executed",
        result: {
          status: "failed",
          reasonCode: "manual_verification_required",
          messageKey: "autoCheckin:providerFallback.checkinRulesConfirmation",
          messageParams: { checkInUrl },
        },
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    })

    it.each([
      ["session_required", "authentication_required"],
      ["checkin_login_required", "authentication_required"],
      ["checkin_rule_confirmation_required", "manual_verification_required"],
    ])(
      "handles %s without a page click if readback is unavailable",
      async (error_code, reasonCode) => {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false },
        })
        const denied = {
          success: false,
          error_code,
          message: "Site-specific refusal",
          data: null,
        }
        vi.mocked(newApiFamilyRequests.envelope)
          .mockResolvedValueOnce({
            success: true,
            message: "",
            data: { id: "123" },
          })
          .mockResolvedValue(denied)
        await expect(execute()).resolves.toMatchObject({
          kind: "executed",
          result: { status: "failed", reasonCode },
        })
        expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(2)
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      },
    )

    it.each(["session_required", "checkin_login_required"])(
      "only falls back to a same-account click for a missing session (%s)",
      async (error_code) => {
        const checkInUrl = "https://ai.xmiaom.com/dashboard/overview"
        vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValue(checkInUrl)
        mockFetchSupportCheckIn.mockResolvedValue(true)
        mockCheckInStatusSequence(false, false, true)
        const denied = {
          success: false,
          error_code,
          message: "Login required",
          data: null,
        }
        vi.mocked(newApiFamilyRequests.envelope).mockImplementation(
          async (_, { endpoint }) =>
            endpoint === "/api/user/self"
              ? {
                  success: true,
                  message: "",
                  data: { id: "123" },
                }
              : denied,
        )
        vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
          success: true,
          reason: "clicked",
          identity: { userId: "123", user: { id: "123" } },
        })
        if (error_code === "checkin_login_required") {
          await expect(execute()).resolves.toMatchObject({
            kind: "executed",
            result: {
              status: "failed",
              messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
            },
          })
          expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
          expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
          return
        }
        await expect(execute()).resolves.toMatchObject({
          kind: "executed",
          result: { status: "success" },
        })
        expect(
          tempWindowTriggerCheckinPageAction,
        ).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            pageUrl: checkInUrl,
            expectedUserId: "123",
          }),
        )
        expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(4)
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
      },
    )

    it("preserves the ordinary permission skip if the dashboard denies access", async () => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValue(
        new ApiError(
          "Permission denied. Insufficient privileges.",
          200,
          "/api/user/daily-reward",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
      )
      mockFetchSupportCheckIn.mockResolvedValue(true)
      await expect(execute()).resolves.toMatchObject({
        kind: "skipped",
        reason: "permission_denied",
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
    })

    it("stops before clicking if a configured login reveals unversioned rules", async () => {
      const session = prepareAccountSession()
      vi.mocked(newApiFamilyRequests.envelope)
        .mockReset()
        .mockResolvedValue({ success: true, message: "", data: { id: "123" } })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
        rule: { requires_confirmation: true },
      })
      await expect(
        checkInForTest({
          ...account,
          authType: AuthTypeEnum.AccessToken,
          login: session.account.login,
        }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "manual_verification_required",
        messageKey: "autoCheckin:providerFallback.checkinRulesConfirmation",
      })
      expect(login.loginAccount).toHaveBeenCalledOnce()
      expect(session.clicked).not.toHaveBeenCalled()
    })

    it.each(["success", "cancelled", "switched"])(
      "confirms rules in the authenticated tab before one native click (%s)",
      async (scenario) => {
        const controller = new AbortController()
        const session = prepareAccountSession(
          "123",
          false,
          undefined,
          controller.signal,
        )
        let confirmed = false
        const confirmations = vi.fn()
        vi.mocked(newApiFamilyRequests.envelope)
          .mockReset()
          .mockImplementation(async (request, options) => {
            if (options.endpoint === "/api/user/daily-reward")
              return {
                success: false,
                message: "Login required",
                error_code: "session_required",
                data: null,
              }
            if (options.endpoint.endsWith("/rules/confirm")) {
              confirmations(
                request.fetchContext,
                JSON.parse(String(options.options?.body)),
              )
              confirmed = true
              if (scenario === "cancelled") controller.abort()
            }
            return {
              success: true,
              message: "",
              data: {
                id: confirmed && scenario === "switched" ? "456" : "123",
              },
            }
          })
        mockFetchSupportCheckIn.mockResolvedValue(true)
        vi.mocked(newApiFamilyRequests.data).mockImplementation(async () => ({
          enabled: true,
          stats: { checked_in_today: session.clicked.mock.calls.length > 0 },
          rule: { requires_confirmation: !confirmed, version: 7 },
        }))
        const result = await checkInForTest({
          ...account,
          authType: AuthTypeEnum.AccessToken,
          login: session.account.login,
        })
        expect(confirmations).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ tabId: 11 }),
          { version: 7, confirmed: true },
        )
        expect(session.clicked).toHaveBeenCalledTimes(
          scenario === "success" ? 1 : 0,
        )
        expect(result.status).toBe(
          scenario === "success" ? "success" : "skipped",
        )
      },
    )

    it("leaves an already claimed reward alone", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "",
        data: { id: "123" },
      })
      mockCheckInStatusSequence(true)
      mockFetchSupportCheckIn.mockResolvedValue(true)
      await expect(execute()).resolves.toMatchObject({
        kind: "skipped",
        reason: "already_checked",
      })
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ endpoint: "/api/user/self" }),
      )
    })

    it("does not claim if the dashboard returns incomplete status", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({ stats: {} })
      mockFetchSupportCheckIn.mockResolvedValue(true)
      await execute()
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    })
  })

  describe("deployment-renamed route", () => {
    const accountWithRoute = buildSiteAccount({
      ...mockAccount,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        routeOverrides: {
          "new-api:daily-checkin": {
            path: "/api/user/daily-9f3k",
            source: "manual",
            observedAt: 1,
          },
        },
      }),
    })

    it("reads status from the account's own path", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      })
      mockFetchSupportCheckIn.mockResolvedValueOnce(true)

      await expect(
        newApiProvider.detect!({ account: accountWithRoute, observedAt: 700 }),
      ).resolves.toEqual({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 700 },
        },
        status: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: 700 },
        },
      })
      expect(vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[1]).toEqual({
        endpoint: expect.stringMatching(/^\/api\/user\/daily-9f3k\?month=/),
      })
    })

    it("reports no availability when neither the body nor the public switch answers", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: true },
      })
      mockFetchSupportCheckIn.mockResolvedValueOnce(undefined)

      await expect(
        newApiProvider.detect!({ account: accountWithRoute, observedAt: 702 }),
      ).resolves.toEqual({
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 702 },
        },
        status: {
          outcome: "known",
          today: "checked",
          evidence: { source: "probe", observedAt: 702 },
        },
      })
    })

    it("posts the mutation to the account's own path", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: false },
      })
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "ok",
        data: { quota_awarded: 10, checkin_date: formatLocalDayKey() },
      })

      const result = await newApiProvider.checkIn(
        accountWithRoute,
        DEFAULT_PROVIDER_CONTEXT,
      )
      expect(result.awards?.[0]?.amount.source).toMatchObject({
        operation: "/api/user/daily-9f3k",
        inputs: ["quota_awarded"],
      })

      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[1],
      ).toEqual({
        endpoint: "/api/user/daily-9f3k",
        options: { method: "POST", body: "{}" },
      })
    })

    it("keeps the canonical path and its strict payload for other accounts", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      })
      mockFetchSupportCheckIn.mockResolvedValueOnce(true)

      await expect(
        newApiProvider.detect!({ account: mockAccount, observedAt: 701 }),
      ).resolves.toEqual({
        outcome: "unknown",
        reason: "invalid_response",
        attemptedAt: 701,
      })
      expect(vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[1]).toEqual({
        endpoint: expect.stringMatching(/^\/api\/user\/checkin\?month=/),
      })
    })

    it.each([true, false])(
      "preserves candidate availability %s and cancellation without mutating",
      async (enabled) => {
        const signal = new AbortController().signal
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
          enabled,
          stats: { checked_in_today: false },
        })
        await expect(
          newApiProvider.probeRouteOverride!({
            account: mockAccount,
            path: "/api/user/custom",
            signal,
          }),
        ).resolves.toMatchObject({
          outcome: "known",
          availability: enabled ? "enabled" : "disabled",
          today: "not_checked",
        })
        expect(newApiFamilyRequests.data).toHaveBeenCalledWith(
          expect.anything(),
          {
            endpoint: expect.stringMatching(/^\/api\/user\/custom\?month=/),
            options: { signal },
          },
        )
        expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      },
    )

    it("keeps status evidence when the public availability switch cannot be read", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      })
      mockFetchSupportCheckIn.mockRejectedValueOnce(new Error("offline"))
      await expect(
        newApiProvider.detect!({ account: accountWithRoute, observedAt: 703 }),
      ).resolves.toMatchObject({
        status: { outcome: "known", today: "not_checked" },
      })
    })

    it("does not fetch availability after the status request is cancelled", async () => {
      const controller = new AbortController()
      vi.mocked(newApiFamilyRequests.data).mockImplementationOnce(async () => {
        controller.abort()
        return { stats: { checked_in_today: false } }
      })
      await expect(
        newApiProvider.getStatus!({
          account: accountWithRoute,
          observedAt: 704,
          signal: controller.signal,
        }),
      ).resolves.toMatchObject({
        outcome: "known",
        today: "not_checked",
      })
      expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    })

    it("probes a candidate path without mutating", async () => {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: true, records: [] },
      })

      await expect(
        newApiProvider.probeRouteOverride!({
          account: mockAccount,
          path: "/api/user/daily-9f3k",
        }),
      ).resolves.toEqual({
        outcome: "known",
        today: "checked",
        evidence: { source: "probe", observedAt: expect.any(Number) },
      })
      expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
      expect(vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[1]).toEqual({
        endpoint: expect.stringMatching(/^\/api\/user\/daily-9f3k\?month=/),
      })
    })

    it.each([
      { payload: { success: true, data: null } },
      { payload: { stats: {} } },
      { payload: { data: { checked_in_today: true } } },
    ])(
      "rejects a candidate path without a status body",
      async ({ payload }) => {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(payload)

        await expect(
          newApiProvider.probeRouteOverride!({
            account: mockAccount,
            path: "/api/user/decoy",
          }),
        ).resolves.toBeUndefined()
      },
    )

    it("treats a failed candidate probe as no evidence", async () => {
      vi.mocked(newApiFamilyRequests.data).mockRejectedValueOnce(
        new ApiError("not found", 404, "/api/user/decoy"),
      )

      await expect(
        newApiProvider.probeRouteOverride!({
          account: mockAccount,
          path: "/api/user/decoy",
        }),
      ).resolves.toBeUndefined()
    })
  })

  describe("checkIn", () => {
    it("preserves the popup source through native page check-in and status polling", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
        trigger: {
          status: "clicked",
          clicked: true,
          reason: "clicked",
          detection: {
            hasTurnstile: false,
            reasons: [],
            score: 0,
            title: "Check in",
            url: "https://site.example.invalid/console/personal",
          },
        },
      })
      mockCheckInStatusSequence(false, true)

      const result = await checkInForTest(mockAccount, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      })

      expect(result).toMatchObject({
        status: "success",
        messageKey: "autoCheckin:providerFallback.checkinSuccessful",
        data: expect.objectContaining({
          reason: "clicked",
        }),
      })
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[0],
      ).toMatchObject({
        accountId: "test-id",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution:
          DEFAULT_PROVIDER_CONTEXT.protectionBypassExecution,
      })
      expect(
        vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[0],
      ).toMatchObject({
        accountId: "test-id",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: expect.objectContaining({
          kind: "user_command",
          command: "manual_checkin",
          surface: "options",
        }),
      })
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledWith(
        expect.objectContaining({
          originUrl: "https://site.example.invalid",
          pageUrl: "https://site.example.invalid/console/personal",
          siteType: SITE_TYPES.NEW_API,
          expectedUserId: "123",
          accountId: "test-id",
          authType: AuthTypeEnum.AccessToken,
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
          protectionBypassExecution: expect.objectContaining({
            kind: "user_command",
            command: "manual_checkin",
            surface: "options",
          }),
        }),
      )
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it.each([true, false])(
      "retains only today's reward from native page polling (today: %s)",
      async (isToday) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "missing check-in signature header",
          data: null,
        })
        vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
          success: true,
          reason: "clicked",
          identity: { userId: "123", user: { id: "123" } },
        })
        mockCheckInStatusSequence(false)
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
          enabled: true,
          stats: {
            checked_in_today: true,
            records: [
              {
                checkin_date: formatLocalDayKey(
                  isToday
                    ? new Date()
                    : new Date(Date.now() - 48 * 60 * 60 * 1000),
                ),
                quota_awarded: 500_000,
              },
            ],
          },
        } as any)
        const result = await checkInForTest(mockAccount)
        expect(result.status).toBe(CHECKIN_RESULT_STATUS.SUCCESS)
        expect(result.awards ?? []).toMatchObject(
          isToday
            ? [
                {
                  asset: { kind: "currency", code: "USD" },
                  amount: { status: "known", value: "1" },
                },
              ]
            : [],
        )
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
      },
    )

    it("uses native page check-in for generic check-in API failures", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "server rejected the check-in request",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
      })
      mockCheckInStatusSequence(false, true)

      const result = await checkInForTest(mockAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation: async () => true,
      })
      const hooks = vi.mocked(tempWindowTriggerCheckinPageAction).mock
        .calls[0]?.[1]
      expect(hooks?.beforeNativePageAction).toBeTypeOf("function")
      expect(hooks?.waitForTargetBeforeGuard).toBeUndefined()

      expect(result.status).toBe("success")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("does not treat unrelated authority errors as auth blocks for native fallback", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "upstream authority rejected the dynamic signature",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
      })
      mockCheckInStatusSequence(false, true)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("success")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
    })

    it("keeps native page action request ids scoped to each provider attempt", async () => {
      vi.mocked(safeRandomUUID)
        .mockReturnValueOnce("native-checkin-test-id-first")
        .mockReturnValueOnce("native-checkin-test-id-second")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValue({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
      })
      mockCheckInStatusSequence(false, true, false, true)

      await checkInForTest(mockAccount)
      await checkInForTest(mockAccount)

      const requestIds = vi
        .mocked(tempWindowTriggerCheckinPageAction)
        .mock.calls.map(([params]) => params.requestId)

      expect(safeRandomUUID).toHaveBeenCalledWith("native-checkin-test-id")
      expect(requestIds).toEqual([
        "native-checkin-test-id-first",
        "native-checkin-test-id-second",
      ])
    })

    it("keeps a failed response when public site status reports check-in disabled", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "check-in unavailable",
        data: null,
      })
      mockFetchSupportCheckIn.mockResolvedValueOnce(false)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "method_disabled",
        messageKey: "autoCheckin:providerWong.checkinDisabled",
        rawMessage: "check-in unavailable",
        data: {
          success: false,
          message: "check-in unavailable",
          data: null,
        },
        confirmation: {
          kind: "observed",
          status: { outcome: "known", availability: "disabled" },
        },
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("keeps a pre-dispatch error failed when public status disables check-in", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("missing check-in signature header"),
      )
      mockFetchSupportCheckIn.mockResolvedValueOnce(false)

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "upstream_error",
        rawMessage: "missing check-in signature header",
        messageKey: undefined,
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it.each(
      [false, true].flatMap((configuredLogin) =>
        [false, true].map((checked) => ({ configuredLogin, checked })),
      ),
    )(
      "carries a direct rejection's readback while preserving permission failure (configured login: $configuredLogin, checked: $checked)",
      async ({ configuredLogin, checked }) => {
        vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
          enabled: true,
          stats: { checked_in_today: checked },
        })
        if (configuredLogin)
          vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
            enabled: true,
            stats: { checked_in_today: false },
          })
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "permission denied for check-in",
          data: null,
        })
        const account = configuredLogin
          ? {
              ...mockAccount,
              login: {
                methodId: "password",
                credentials: { username: "target", password: "fixture" },
              },
            }
          : mockAccount

        await expect(checkInForTest(account)).resolves.toMatchObject({
          status: "failed",
          reasonCode: "permission_denied",
          rawMessage: "permission denied for check-in",
          confirmation: {
            kind: "observed",
            accountId: "test-id",
            status: {
              outcome: "known",
              today: checked ? "checked" : "not_checked",
            },
          },
        })
        expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(
          configuredLogin ? 2 : 1,
        )
        expect(login.loginAccount).not.toHaveBeenCalled()
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      },
    )

    it.each([
      ["check-in endpoint unsupported", "endpoint_unavailable"],
      ["unauthorized check-in request", "authentication_required"],
      ["authentication required for check-in", "authentication_required"],
      ["authenticate before check-in", "authentication_required"],
      ["permission denied for check-in", "permission_denied"],
      ["rate limit exceeded for check-in", "upstream_error"],
      ["too many requests for check-in", "upstream_error"],
    ])(
      "does not use native page check-in for blocked failure message: %s",
      async (message, expectedReason) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message,
          data: null,
        })

        const result = await checkInForTest(mockAccount)

        expect(result).toMatchObject({
          status: "failed",
          reasonCode: expectedReason,
          rawMessage: message,
          data: {
            success: false,
            message,
            data: null,
          },
        })
        expect(result.messageKey).toBeUndefined()
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
        expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
      },
    )

    it("does not use native page check-in when the API endpoint rejects POST with 405", async () => {
      const error = new ApiError("请求失败: 405", 405, "/api/user/checkin")

      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(error)

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "endpoint_unavailable",
        messageKey: "autoCheckin:providerFallback.endpointNotSupported",
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("refuses native page check-in when temp page identity is missing", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
        identity: null,
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "authentication_required",
        messageKey: "autoCheckin:providerFallback.nativePageIdentityMissing",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        rawMessage: undefined,
        data: {
          success: false,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
          identity: null,
        },
      })
    })

    it("refuses native page check-in when temp page identity does not match", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch,
        identity: { userId: "456", user: { id: "456" } },
        expectedUserId: "123",
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "authentication_required",
        messageKey: "autoCheckin:providerFallback.nativePageIdentityMismatch",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        rawMessage: undefined,
        data: expect.objectContaining({
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch,
          expectedUserId: "123",
        }),
      })
    })

    it("returns manual-required messaging when native page trigger target is missing", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
        identity: { userId: "123", user: { id: "123" } },
        trigger: {
          status: "target_not_found",
          clicked: false,
          reason: "noTarget",
          detection: {
            hasTurnstile: false,
            reasons: [],
            score: 0,
            title: "Check in",
            url: "https://site.example.invalid/console/personal",
          },
        },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("failed")
      expect(result.messageKey).toBe(
        "autoCheckin:providerFallback.nativePageTargetNotFound",
      )
      expect(result.messageParams).toEqual({
        checkInUrl: "https://site.example.invalid/console/personal",
      })
      expect(result.rawMessage).toBeUndefined()
    })

    it("maps throttled native page actions to trigger failure messaging", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: "throttled",
        pageUrl: "https://site.example.invalid/rewards/daily",
        error: "native action recently attempted",
        identity: { userId: "123", user: { id: "123" } },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("failed")
      expect(result.messageKey).toBe(
        "autoCheckin:providerFallback.nativePageTriggerFailed",
      )
      expect(result.messageParams).toEqual({
        checkInUrl: "https://site.example.invalid/rewards/daily",
      })
      expect(result.rawMessage).toBe("native action recently attempted")
      expect(result.rawMessage).not.toBe("missing check-in signature header")
    })

    it("returns native trigger failure messaging when native page action rejects after response signature failure", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "missing check-in signature header",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockRejectedValueOnce(
        new Error("temp window closed"),
      )

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        reasonCode: "checkin_page_unavailable",
        status: "failed",
        messageKey: "autoCheckin:providerFallback.nativePageTriggerFailed",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        rawMessage: "temp window closed",
      })
    })

    it("returns manual-required messaging when native click is not confirmed by status polling", async () => {
      vi.useFakeTimers()

      try {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "missing check-in signature header",
          data: null,
        })
        vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
          success: true,
          reason: "clicked",
          identity: { userId: "123", user: { id: "123" } },
          trigger: {
            status: "clicked",
            clicked: true,
            reason: "clicked",
            detection: {
              hasTurnstile: false,
              reasons: [],
              score: 0,
              title: "Check in",
              url: "https://site.example.invalid/console/personal",
            },
          },
        })
        vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
          stats: { checked_in_today: false },
        } as any)

        const resultPromise = checkInForTest(mockAccount)
        await vi.advanceTimersByTimeAsync(9_000)
        const result = await resultPromise

        expect(result.status).toBe("failed")
        expect(result.reasonCode).toBe("checkin_unconfirmed")
        // Whether that may be retried is the policy's decision, asserted in
        // resultPolicy.test.ts from the reason code alone.
        expect(result.messageKey).toBe(
          "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
        )
        expect(result.messageParams).toEqual({
          checkInUrl: "https://site.example.invalid/console/personal",
        })
        expect(result.rawMessage).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    it.each([
      ["required", false, "failed", "manual_verification_required", true],
      ["required", false, "failed", "manual_verification_required", false],
      ["completed", false, "failed", "checkin_unconfirmed", false],
      ["required", true, "success", undefined, false],
    ] as const)(
      "classifies native verification %s with checked-in status %s using server evidence",
      async (
        verificationStatus,
        checkedInToday,
        expectedStatus,
        expectedReason,
        allowManualVerification,
      ) => {
        vi.useFakeTimers()
        try {
          vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
            success: false,
            message: "missing check-in signature header",
            data: null,
          })
          vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
            success: true,
            reason: "clicked",
            trigger: {
              status: "clicked",
              clicked: true,
              reason: "clicked",
              detection: {
                hasTurnstile: false,
                reasons: [],
                score: 0,
                title: "Check in",
                url: null,
              },
              verification: {
                status: verificationStatus,
                provider: "hcaptcha",
              },
            },
          })
          mockCheckInStatusSequence(false)
          vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
            stats: { checked_in_today: checkedInToday },
          } as any)
          const pending = checkInForTest({
            ...mockAccount,
            checkIn: {
              ...mockAccount.checkIn,
              continueWhenVerificationRequired: allowManualVerification,
            },
          })
          await vi.advanceTimersByTimeAsync(9_000)
          const result = await pending
          expect(result.status).toBe(expectedStatus)
          expect(result.reasonCode).toBe(expectedReason)
          if (!checkedInToday) {
            expect(result.messageKey).toBe(
              verificationStatus === "required"
                ? allowManualVerification
                  ? "autoCheckin:providerFallback.nativePageVerificationRequired"
                  : "autoCheckin:providerFallback.verificationAssistanceDisabled"
                : "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
            )
            expect(result.messageParams).toEqual({
              checkInUrl: "https://site.example.invalid/console/personal",
            })
          }
        } finally {
          vi.useRealTimers()
        }
      },
    )

    it("does not retry the native page after a separate Turnstile replay fails", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(false)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token not available",
        turnstile: { status: "timeout", hasTurnstile: true },
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("failed")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
      expect(
        vi.mocked(tempWindowTriggerCheckinPageAction).mock
          .invocationCallOrder[0]!,
      ).toBeLessThan(
        vi.mocked(tempWindowTurnstileFetch).mock.invocationCallOrder[0]!,
      )
    })

    it("uses native page check-in for thrown dynamic signature errors", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("missing check-in signature header"),
      )
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: true,
        reason: "clicked",
        identity: { userId: "123", user: { id: "123" } },
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: true },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("success")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
    })

    it("reports today's award on an already-checked row from the month records it already fetches", async () => {
      const today = formatLocalDayKey()
      const yesterday = formatLocalDayKey(
        new Date(Date.now() - 24 * 60 * 60 * 1000),
      )
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "今日已签到",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: true,
        stats: {
          checked_in_today: true,
          records: [
            { checkin_date: today, quota_awarded: 500_000 },
            { checkin_date: yesterday, quota_awarded: 250_000 },
          ],
        },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("already_checked")
      // Only today's record counts; an older day's award must not be shown.
      expect(result.awards).toMatchObject([
        {
          id: "daily-checkin",
          asset: { kind: "currency", code: "USD" },
          amount: {
            status: "known",
            value: "1",
            source: { inputs: ["stats.records[].quota_awarded"] },
          },
        },
      ])
    })

    it("omits the reward on an already-checked row without a record for today", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "今日已签到",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: true,
        stats: {
          checked_in_today: true,
          records: [
            {
              checkin_date: formatLocalDayKey(
                new Date(Date.now() - 24 * 60 * 60 * 1000),
              ),
              quota_awarded: 250_000,
            },
          ],
        },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("already_checked")
      expect(result.reward).toBeUndefined()
    })

    it("does not start a second mutation after a dispatched request loses its result", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("missing check-in signature header"),
      )
      const mutationLifecycle = createAutoCheckinMutationLifecycle()
      mutationLifecycle.onDispatch()

      const result = await checkInForTest(mockAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        mutationLifecycle,
      })

      expect(result).toMatchObject({
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        rawMessage: "missing check-in signature header",
      })
      expect(newApiFamilyRequests.data).not.toHaveBeenCalled()
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("returns native trigger failure messaging when native page action rejects after thrown signature error", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("missing check-in signature header"),
      )
      vi.mocked(tempWindowTriggerCheckinPageAction).mockRejectedValueOnce(
        new Error("native page unavailable"),
      )

      await expect(checkInForTest(mockAccount)).resolves.toEqual({
        status: "failed",
        reasonCode: "checkin_page_unavailable",
        messageKey: "autoCheckin:providerFallback.nativePageTriggerFailed",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        rawMessage: "native page unavailable",
      })
    })

    it("returns the default success message key when the upstream check-in succeeds without a message", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "",
        data: { checkin_date: "2026-01-01", quota_awarded: 1 },
      })
      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "success",
        rawMessage: undefined,
        messageKey: "autoCheckin:providerFallback.checkinSuccessful",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "0.000002" },
          },
        ],
        data: { checkin_date: "2026-01-01", quota_awarded: 1 },
      })
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[0],
      ).toMatchObject({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      })
    })

    it.each([
      ["0", { status: OBSERVATION_STATUSES.Known, value: "0" }],
      [
        "0.1234567890123456789",
        {
          status: OBSERVATION_STATUSES.Known,
          value: "0.0000002469135780246913578",
        },
      ],
      [-1, { status: "unavailable", reason: "negative-grant" }],
      ["invalid", { status: "unavailable" }],
      [null, { status: "unknown" }],
      [`0.${"0".repeat(254)}1`, { status: "unavailable" }],
    ])("preserves grant semantics for raw quota %s", async (quota, amount) => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "ok",
        data: { checkin_date: "2026-01-01", quota_awarded: quota },
      })
      const result = await checkInForTest(mockAccount)
      expect(result).toMatchObject({
        status: "success",
        awards: [
          {
            amount,
            event: { namespace: "new-api-checkin-day", id: "2026-01-01" },
            validity: { kind: "unknown" },
          },
        ],
      })
      expect(result.reward).toBeUndefined()
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    })

    it("does not assign event identity to an invalid upstream calendar date", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "ok",
        data: { checkin_date: "2026-02-31", quota_awarded: 0 },
      })
      const result = await checkInForTest(mockAccount)
      expect(result.status).toBe("success")
      expect(result.awards?.[0]?.amount).toMatchObject({
        status: "known",
        value: "0",
      })
      expect(result.awards?.[0]?.event).toBeUndefined()
    })

    it("treats upstream already-checked responses as already_checked results", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "今日已签到",
        data: { checkin_date: "2026-01-01" },
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "already_checked",
        rawMessage: "今日已签到",
        data: { checkin_date: "2026-01-01" },
      })
    })

    it("uses status readback to recognize already checked independently of error copy", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile 校验失败，请刷新重试！",
        data: null,
      })
      mockFetchSupportCheckIn.mockResolvedValueOnce(true)
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        enabled: true,
        stats: { checked_in_today: true },
      } as any)

      await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
        status: "already_checked",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
        data: null,
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("keeps the native Turnstile callback as the only submission owner", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
        success: false,
        turnstile: { status: "not_present", hasTurnstile: false },
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockImplementationOnce(
        async () => {
          vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
            enabled: true,
            stats: { checked_in_today: true },
          })
          return {
            success: true,
            reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Clicked,
            trigger: {
              clicked: true,
              status: "clicked",
              reason: "clicked",
              detection: {
                hasTurnstile: true,
                score: 1,
                reasons: [],
                title: "",
                url: null,
              },
              verification: { status: "completed", provider: "turnstile" },
            },
          }
        },
      )
      const result = await checkInForTest(mockAccount)
      expect(result.status).toBe("success")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
    })

    it("does not replay through a token after losing the native action response", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockRejectedValueOnce(
        new Error("Native action receiver disappeared"),
      )
      expect((await checkInForTest(mockAccount)).status).toBe("failed")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    /** Return the saved account's final status only after the Cap replay. */
    function executeSignInCap(
      today: boolean | undefined,
      options: {
        receipt?: { checkin_date?: string; quota_awarded?: number }
        records?: { checkin_date: string; quota_awarded: number }[]
        duplicate?: boolean
        dispatchedAt?: number
        receivedAt?: number
        unreadable?: boolean
        turnstileFallback?: boolean
        failure?: "refused" | "before dispatch" | "lost reply"
      } = {},
    ) {
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue({
        enabled: true,
        stats: { checked_in_today: false },
      })
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "请完成人机验证",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(
        Boolean(options.turnstileFallback),
      )
      if (options.turnstileFallback)
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
          success: false,
          transportLifecycle: {
            upstreamRequestDispatched: false,
            upstreamResponseReceived: false,
          },
          turnstile: {
            provider: PAGE_VERIFICATION_PROVIDERS.Cap,
            status: "timeout",
            hasTurnstile: false,
          },
        })
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(async () => {
        if (options.receivedAt !== undefined)
          vi.setSystemTime(options.receivedAt)
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce(
          today === undefined
            ? undefined
            : {
                enabled: true,
                stats: { checked_in_today: today, records: options.records },
              },
        )
        const delivered = !options.failure || options.failure === "refused"
        return {
          success: delivered,
          transportLifecycle:
            options.failure === "lost reply"
              ? undefined
              : {
                  upstreamRequestDispatched: delivered,
                  upstreamResponseReceived: delivered,
                },
          data:
            !delivered || options.unreadable
              ? null
              : options.failure === "refused"
                ? { success: false, message: "Rejected" }
                : {
                    success: !options.duplicate,
                    message: options.duplicate ? "今日已签到" : "签到成功",
                    data: options.receipt,
                  },
          turnstile: {
            provider: options.turnstileFallback
              ? undefined
              : PAGE_VERIFICATION_PROVIDERS.Cap,
            replayDispatchedAt: options.dispatchedAt ?? Date.now(),
            status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
            hasTurnstile: false,
          },
        }
      })
      return executeSelectedCheckIn({
        account: {
          ...mockAccount,
          checkIn: createCompatibilityCheckInConfig({
            siteType: SITE_TYPES.NEW_API,
            supported: true,
            automaticExecutionEnabled: true,
          }),
        },
        globalAutomaticExecutionEnabled: true,
        context: DEFAULT_PROVIDER_CONTEXT,
      })
    }

    it.each(["refused", "before dispatch"] as const)(
      "preserves a known sign-in Cap failure (%s)",
      async (failure) => {
        const outcome = await executeSignInCap(false, { failure })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: { status: "failed", reasonCode: "upstream_error" },
          retryable: true,
        })
      },
    )

    it("keeps a lost sign-in Cap reply unconfirmed without retry", async () => {
      const outcome = await executeSignInCap(false, { failure: "lost reply" })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "uncertain", reasonCode: "mutation_outcome_unknown" },
        retryable: false,
      })
    })

    it.each([false, undefined, true])(
      "does not retry a lost Turnstile fallback reply (today=%s)",
      async (today) => {
        const outcome = await executeSignInCap(today, {
          turnstileFallback: true,
          failure: "lost reply",
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
        expect(outcome).toMatchObject({
          kind: "executed",
          result: today
            ? { status: "already_checked" }
            : { status: "uncertain", reasonCode: "mutation_outcome_unknown" },
          retryable: false,
        })
      },
    )

    it("uses the server date for a sign-in Cap grant completed after midnight", async () => {
      const midnight = new Date(2026, 11, 24).getTime()
      vi.useFakeTimers({ toFake: ["Date"], now: midnight - 100 })
      try {
        const day = formatLocalDayKey(new Date(midnight))
        const outcome = await executeSignInCap(true, {
          dispatchedAt: midnight - 50,
          receivedAt: midnight + 100,
          receipt: { checkin_date: day },
          records: [{ checkin_date: day, quota_awarded: 500_000 }],
        })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: { status: "success", awards: [{ event: { id: day } }] },
          confirmation: { kind: "response" },
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it.each([false, true])(
      "does not settle a sign-in Cap replay with tomorrow's record (unreadable=%s)",
      async (unreadable) => {
        const midnight = new Date(2026, 11, 24).getTime()
        vi.useFakeTimers({ toFake: ["Date"], now: midnight - 100 })
        try {
          const tomorrow = formatLocalDayKey(new Date(midnight))
          const outcome = await executeSignInCap(true, {
            dispatchedAt: midnight - 50,
            receivedAt: midnight + 100,
            unreadable,
            records: [{ checkin_date: tomorrow, quota_awarded: 500_000 }],
          })
          expect(outcome).toMatchObject({
            kind: "executed",
            result: {
              status: "uncertain",
              reasonCode: "mutation_outcome_unknown",
            },
            confirmation: { kind: "unavailable" },
            retryable: false,
          })
          if (outcome.kind === "executed")
            expect(outcome.result.awards).toBeUndefined()
          expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
        } finally {
          vi.useRealTimers()
        }
      },
    )

    it.each([false, undefined])(
      "does not retry a sign-in Cap POST after an unreadable response (today=%s)",
      async (today) => {
        const outcome = await executeSignInCap(today, { unreadable: true })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: {
            status: "uncertain",
            reasonCode: "mutation_outcome_unknown",
          },
          confirmation: {
            kind: today === undefined ? "unavailable" : "observed",
          },
          retryable: false,
        })
      },
    )

    it("confirms an unreadable sign-in Cap response from the replay day's record", async () => {
      const outcome = await executeSignInCap(true, { unreadable: true })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "already_checked" },
        confirmation: { kind: "observed" },
        retryable: false,
      })
    })

    it.each([true, false, undefined])(
      "checks the original account after sign-in Cap (today=%s)",
      async (today) => {
        const outcome = await executeSignInCap(today)
        expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
          expect.objectContaining({
            allowSignInCap: true,
            accountId: mockAccount.id,
            fetchOptions: expect.objectContaining({ credentials: "omit" }),
          }),
          expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
        )
        expect(outcome).toMatchObject({
          kind: "executed",
          result: today
            ? { status: "success" }
            : {
                status: "uncertain",
                reasonCode: "mutation_outcome_unknown",
                reconciliation: today === false ? "unknown" : "unavailable",
              },
          confirmation: {
            kind: today === undefined ? "unavailable" : "observed",
          },
          retryable: false,
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
      },
    )

    it.each(["undated", "dated", "duplicate"] as const)(
      "includes today's recorded award after sign-in Cap when the %s reply omits it",
      async (kind) => {
        const today = formatLocalDayKey()
        const outcome = await executeSignInCap(true, {
          duplicate: kind === "duplicate",
          receipt: kind === "dated" ? { checkin_date: today } : undefined,
          records: [
            { checkin_date: "2000-01-01", quota_awarded: 250_000 },
            { checkin_date: today, quota_awarded: 500_000 },
          ],
        })
        expect(outcome).toMatchObject({
          kind: "executed",
          result: {
            status: kind === "duplicate" ? "already_checked" : "success",
            rawMessage: kind === "duplicate" ? "今日已签到" : "签到成功",
            awards: [
              {
                amount: {
                  value: "1",
                  source: { inputs: ["stats.records[].quota_awarded"] },
                },
                event: { id: today },
              },
            ],
          },
          confirmation: { kind: kind === "dated" ? "response" : "observed" },
          retryable: false,
        })
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
      },
    )

    it("keeps the original zero award after sign-in Cap when the record disagrees", async () => {
      const outcome = await executeSignInCap(true, {
        receipt: { quota_awarded: 0 },
        records: [
          { checkin_date: formatLocalDayKey(), quota_awarded: 500_000 },
        ],
      })
      expect(outcome).toMatchObject({
        result: {
          status: "success",
          awards: [
            { amount: { value: "0", source: { inputs: ["quota_awarded"] } } },
          ],
        },
      })
    })

    it("does not attach today's award to a previous day's sign-in Cap grant", async () => {
      const outcome = await executeSignInCap(true, {
        receipt: { checkin_date: "2000-01-01" },
        records: [
          { checkin_date: formatLocalDayKey(), quota_awarded: 500_000 },
        ],
      })
      expect(outcome).toMatchObject({
        result: { status: "success", awards: undefined },
        confirmation: { kind: "response" },
      })
    })

    it("keeps custom check-in routes on the existing Turnstile path", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        data: { success: true },
        turnstile: {
          status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
          hasTurnstile: true,
        },
      })
      await checkInForTest({
        ...mockAccount,
        checkIn: {
          ...mockAccount.checkIn,
          routeOverrides: {
            [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
              path: "/api/rewards",
              source: CHECK_IN_ROUTE_OVERRIDE_SOURCES.Manual,
              observedAt: Date.now(),
            },
          },
        },
      })
      const request = vi.mocked(tempWindowTurnstileFetch).mock.calls[0]?.[0]
      expect(request?.fetchUrl).toBe(mockAccount.site_url + "/api/rewards")
      expect(request?.allowSignInCap).toBeUndefined()
    })

    it("rejects a replaced access token before submitting from a sign-in page", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      const submit = vi.fn()
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          await hooks!.withFetchDispatch!(async () => undefined)
          submit()
          return {
            success: true,
            data: { success: true },
            turnstile: {
              provider: PAGE_VERIFICATION_PROVIDERS.Cap,
              status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
              hasTurnstile: false,
            },
          }
        },
      )
      const result = await checkInForTest(mockAccount, {
        ...DEFAULT_PROVIDER_CONTEXT,
        beforeRecoveredMutation: async (admit) => {
          admit?.({
            ...mockAccount,
            account_info: {
              ...mockAccount.account_info,
              access_token: "replacement",
            },
          })
          return true
        },
      })
      expect(submit).not.toHaveBeenCalled()
      expect(result.reasonCode).toBe(
        AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
      )
    })

    it("keeps the dated Cap grant if the status check lags", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(async () => {
        mockCheckInStatusSequence(false)
        return {
          success: true,
          data: {
            success: true,
            data: { checkin_date: "2026-01-01", quota_awarded: 7 },
          },
          turnstile: {
            provider: PAGE_VERIFICATION_PROVIDERS.Cap,
            status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
            hasTurnstile: false,
          },
        }
      })
      expect(await checkInForTest(mockAccount)).toMatchObject({
        status: "success",
        confirmation: { kind: "response" },
        data: { quota_awarded: 7 },
      })
    })

    it("does not open sign-in Cap for a rate limit mentioning verification", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "人机验证请求过于频繁",
        data: null,
      })
      await checkInForTest(mockAccount)
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it.each([
      {
        label: "remembers the verified page",
        pageUrl: "https://flowbee.top/invite",
        rejectRemember: false,
        shouldRemember: true,
        withoutAccountId: false,
      },
      {
        label: "continues when page remembrance fails",
        pageUrl: "https://flowbee.top/invite",
        rejectRemember: true,
        shouldRemember: true,
        withoutAccountId: false,
      },
      {
        label: "ignores a malformed verified page URL",
        pageUrl: "https://[",
        rejectRemember: false,
        shouldRemember: false,
        withoutAccountId: false,
      },
      {
        label: "omits expected identity when the saved account has no id",
        pageUrl: "https://flowbee.top/invite",
        rejectRemember: false,
        shouldRemember: true,
        withoutAccountId: true,
      },
    ])("replays Flowbee ALTCHA proof and $label", async (pageCase) => {
      const today = formatLocalDayKey()
      const rememberSpy = vi.spyOn(
        accountCheckInState,
        "rememberNativeCheckInPage",
      )
      if (pageCase.rejectRemember)
        rememberSpy.mockRejectedValueOnce(new Error("storage unavailable"))
      else rememberSpy.mockResolvedValue(true)
      onTestFinished(() => rememberSpy.mockRestore())
      const flowbeeAccount = {
        ...mockAccount,
        site_url: "https://flowbee.top",
        ...(pageCase.withoutAccountId
          ? {
              account_info: { ...mockAccount.account_info, id: "" },
            }
          : {}),
      }
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA verification failed",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: {
            checked_in_today: true,
            records: [
              {
                checkin_date: today,
                quota_awarded: 0,
                points_awarded: 197,
              },
            ],
          },
        })
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          await hooks!.withFetchDispatch!(async () => undefined)
          return {
            success: true,
            status: 200,
            pageUrl: pageCase.pageUrl,
            data: { success: true, message: "签到成功" },
            turnstile: {
              provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
              status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
              hasTurnstile: false,
              replayDispatchedAt: Date.now(),
            },
          }
        },
      )
      const result = await checkInForTest(flowbeeAccount)
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          allowSignInCap: true,
          allowDialogAltcha: true,
          discoverCheckInPage: true,
          ...(pageCase.withoutAccountId
            ? {}
            : { expectedUserId: String(flowbeeAccount.account_info.id) }),
          turnstilePreTrigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          },
          fetchUrl: "https://flowbee.top/api/user/checkin",
          fetchOptions: expect.objectContaining({ credentials: "omit" }),
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(result).toMatchObject({
        status: "success",
        awards: [
          {
            asset: { kind: "quota", id: "flowbee:daily-points" },
            amount: {
              value: "197",
              source: { inputs: ["stats.records[].points_awarded"] },
            },
            event: { id: today },
          },
        ],
        confirmation: { kind: "observed" },
      })
      if (pageCase.shouldRemember)
        expect(rememberSpy).toHaveBeenCalledWith(
          flowbeeAccount,
          pageCase.pageUrl,
        )
      else expect(rememberSpy).not.toHaveBeenCalled()
    })

    it("retries Flowbee nativeSubmitted status readback without dispatching a second fallback attempt", async () => {
      vi.useFakeTimers()
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const today = formatLocalDayKey()
      const rememberSpy = vi
        .spyOn(accountCheckInState, "rememberNativeCheckInPage")
        .mockRejectedValueOnce(new Error("storage unavailable"))
      onTestFinished(() => rememberSpy.mockRestore())
      const flowbeeAccount = {
        ...mockAccount,
        site_url: "https://flowbee.top",
      }
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA verification failed",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockRejectedValueOnce(new Error("temporary readback failure"))
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: {
            checked_in_today: true,
            records: [
              {
                checkin_date: today,
                quota_awarded: 0,
                points_awarded: 150,
              },
            ],
          },
        })
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token unavailable",
        pageUrl: "https://flowbee.top/invite",
        turnstile: {
          provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
          status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
          hasTurnstile: false,
          nativeSubmitted: true,
        },
      })
      const pendingResult = checkInForTest(flowbeeAccount)
      await vi.runAllTimersAsync()
      const result = await pendingResult
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
      expect(result).toMatchObject({
        status: "success",
        awards: [
          {
            asset: { kind: "quota", id: "flowbee:daily-points" },
            amount: { value: "150" },
            event: { id: today },
          },
        ],
        confirmation: { kind: "observed" },
      })
      expect(rememberSpy).toHaveBeenCalledWith(
        flowbeeAccount,
        "https://flowbee.top/invite",
      )
    })

    it("returns the final status observation after nativeSubmitted readback reaches its deadline", async () => {
      vi.useFakeTimers()
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const flowbeeAccount = {
        ...mockAccount,
        site_url: "https://flowbee.top",
      }
      const notCheckedIn = {
        enabled: true,
        stats: { checked_in_today: false, records: [] },
      }
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA verification failed",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValue(notCheckedIn)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token unavailable",
        pageUrl: "https://flowbee.top/invite",
        turnstile: {
          provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
          status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
          hasTurnstile: false,
          nativeSubmitted: true,
        },
      })

      const pendingResult = checkInForTest(flowbeeAccount)
      await vi.runAllTimersAsync()
      const result = await pendingResult

      expect(
        vi.mocked(newApiFamilyRequests.data).mock.calls.length,
      ).toBeGreaterThan(8)
      expect(result).toMatchObject({
        status: "failed",
        confirmation: { kind: "observed" },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
    })

    it("does not overwrite nativePageHint with /sign-in when Flowbee borrows sign-in ALTCHA proof", async () => {
      const today = formatLocalDayKey()
      const rememberSpy = vi
        .spyOn(accountCheckInState, "rememberNativeCheckInPage")
        .mockResolvedValue(true)
      const flowbeeAccount = {
        ...mockAccount,
        site_url: "https://flowbee.top",
        checkIn: {
          ...mockAccount.checkIn,
          nativePageHint: {
            path: "/invite",
            origin: "https://flowbee.top",
            siteType: SITE_TYPES.NEW_API,
            userId: String(mockAccount.account_info.id),
            observedAt: Date.now() - 60_000,
          },
        },
      }
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA token is empty",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: { checked_in_today: false, records: [] },
        })
        .mockResolvedValueOnce({
          enabled: true,
          stats: {
            checked_in_today: true,
            records: [
              {
                checkin_date: today,
                quota_awarded: 0,
                points_awarded: 92,
              },
            ],
          },
        })
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          await hooks!.withFetchDispatch!(async () => undefined)
          return {
            success: true,
            status: 200,
            pageUrl: "https://flowbee.top/sign-in?redirect=%2Fprofile",
            data: { success: true, message: "Check-in successful" },
            turnstile: {
              provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
              status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
              hasTurnstile: false,
              replayDispatchedAt: Date.now(),
            },
          }
        },
      )
      try {
        const result = await checkInForTest(flowbeeAccount)
        expect(result.status).toBe("success")
        expect(rememberSpy).not.toHaveBeenCalled()
      } finally {
        rememberSpy.mockRestore()
      }
    })

    it("falls back to regular context after a proven pre-dispatch sign-in ALTCHA failure", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA token is empty",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.mocked(tempWindowTurnstileFetch)
        .mockResolvedValueOnce({
          success: false,
          transportLifecycle: {
            upstreamRequestDispatched: false,
            upstreamResponseReceived: false,
          },
          turnstile: {
            provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
            status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
            hasTurnstile: false,
          },
        })
        .mockResolvedValueOnce({
          success: true,
          data: { success: true, message: "Check-in successful" },
          turnstile: { status: "token_obtained", hasTurnstile: true },
        })
      const flowbeeAccount = { ...mockAccount, site_url: "https://flowbee.top" }
      const result = await checkInForTest(flowbeeAccount)
      expect(result.status).toBe("success")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
      const [first, second] = vi.mocked(tempWindowTurnstileFetch).mock.calls
      expect(first?.[0].useIncognito).toBe(true)
      expect(first?.[0]).toMatchObject({
        allowSignInCap: true,
        allowDialogAltcha: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
      })
      expect(second?.[0].useIncognito).not.toBe(true)
      expect(second?.[0].allowSignInCap).toBe(false)
      expect(second?.[0].allowDialogAltcha).toBe(false)
      expect(second?.[0].turnstilePreTrigger).toEqual({
        kind: TURNSTILE_PRE_TRIGGER_KINDS.None,
      })
      expect(second?.[0].afterSignInCap).toBe(true)
    })

    it("does not retry a stalled incognito sign-in ALTCHA when dispatch evidence is missing", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "ALTCHA verification failed",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        turnstile: {
          provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
          status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
          hasTurnstile: false,
        },
      })
      const result = await checkInForTest(mockAccount)
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
      expect(result.reasonCode).toBe("manual_verification_required")
    })

    it("does not retry a stalled incognito Cap when dispatch evidence is missing", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        turnstile: {
          provider: PAGE_VERIFICATION_PROVIDERS.Cap,
          status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
          hasTurnstile: false,
        },
      })
      const result = await checkInForTest(mockAccount)
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
      expect(result.reasonCode).toBe("manual_verification_required")
    })

    it.each([
      [true, "timeout"],
      [false, "timeout"],
      [false, "manual_required"],
    ] as const)(
      "restores the account reminder preference for regular Turnstile (enabled=%s, status=%s)",
      async (enabled, status) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Turnstile token is empty",
          data: null,
        })
        vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
        vi.mocked(tempWindowTurnstileFetch)
          .mockResolvedValueOnce({
            success: false,
            transportLifecycle: {
              upstreamRequestDispatched: false,
              upstreamResponseReceived: false,
            },
            turnstile: {
              provider: PAGE_VERIFICATION_PROVIDERS.Cap,
              status,
              hasTurnstile: false,
            },
          })
          .mockResolvedValueOnce({
            success: true,
            data: { success: true, message: "Check-in successful" },
            turnstile: { status: "token_obtained", hasTurnstile: true },
          })
        const result = await checkInForTest({
          ...mockAccount,
          checkIn: {
            ...mockAccount.checkIn,
            continueWhenVerificationRequired: enabled,
          },
        })
        expect(result.status).toBe("success")
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
        const [first, second] = vi.mocked(tempWindowTurnstileFetch).mock.calls
        expect(first?.[0].useIncognito).toBe(true)
        expect(second?.[0].useIncognito).not.toBe(true)
        expect(second?.[0].allowSignInCap).toBe(false)
        expect(second?.[0].afterSignInCap).toBe(true)
        expect(second?.[0].allowManualVerification).toBe(enabled)
      },
    )

    it("captures an existing Turnstile token without clicking a native submission control", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token is empty",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        data: { success: true, message: "Check-in successful" },
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })
      expect((await checkInForTest(mockAccount)).status).toBe("success")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
    })

    it("uses an incognito Turnstile temp context first for access-token accounts", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: {
          success: true,
          message: "签到成功",
          data: { checkin_date: "2026-01-01", quota_awarded: 1 },
        },
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(true)

      const account = {
        ...mockAccount,
        checkIn: {
          ...mockAccount.checkIn,
          customCheckIn: { url: "https://site.example.invalid/custom-checkin" },
        },
      }

      const result = await checkInForTest(account)

      expect(result.status).toBe("success")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          originUrl: "https://site.example.invalid",
          pageUrl: "https://site.example.invalid/console/personal",
          fetchUrl: "https://site.example.invalid/api/user/checkin",
          responseType: "json",
          authType: AuthTypeEnum.AccessToken,
          useIncognito: true,
          turnstileTimeoutMs: 12000,
          turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
    })

    it("uses the theme-aware New API route for Turnstile-assisted verification pages", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(false)
      vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(
        "https://site.example.invalid/profile",
      )
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "need manual verification",
        turnstile: { status: "timeout", hasTurnstile: true },
      })

      await checkInForTest(mockAccount)

      expect(resolveAccountSiteRouteUrl).toHaveBeenCalledWith(
        {
          baseUrl: "https://site.example.invalid",
          checkIn: mockAccount.checkIn,
          siteType: SITE_TYPES.NEW_API,
        },
        SITE_ROUTE_KINDS.CheckIn,
      )
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          pageUrl: "https://site.example.invalid/profile",
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
    })

    it("falls back to normal Turnstile temp context when access-token incognito access is unavailable", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(false)
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: {
          success: true,
          message: "签到成功",
          data: { checkin_date: "2026-01-01", quota_awarded: 1 },
        },
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("success")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.not.objectContaining({ useIncognito: true }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
    })

    it("defaults missing authType to AccessToken for direct check-in requests", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "签到成功",
        data: { checkin_date: "2026-01-01", quota_awarded: 1 },
      })

      await checkInForTest({
        ...mockAccount,
        authType: undefined as any,
      })

      expect(newApiFamilyRequests.envelope).toHaveBeenCalledWith(
        expect.objectContaining({
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
          }),
        }),
        expect.any(Object),
      )
    })

    it("reports the awarded quota as the check-in reward", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "签到成功",
        data: { checkin_date: "2026-01-01", quota_awarded: 500000 },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("success")
      expect(result.awards).toMatchObject([
        {
          asset: { kind: "currency", code: "USD" },
          amount: { status: "known", value: "1" },
        },
      ])
    })

    it("omits the reward when the success payload carries no awarded quota", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "签到成功",
        data: { checkin_date: "2026-01-01" },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("success")
      expect(result.reward).toBeUndefined()
    })

    it("uses cookie-auth temp-context options when Turnstile assistance runs for cookie-auth accounts", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile verify failed",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "need manual verification",
        turnstile: { status: "timeout", hasTurnstile: true },
      })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      const account = {
        ...mockAccount,
        authType: AuthTypeEnum.Cookie,
        cookieAuth: { sessionCookie: "session=abc" },
        account_info: { ...mockAccount.account_info, access_token: "" },
        checkIn: {
          ...mockAccount.checkIn,
          customCheckIn: {
            turnstilePreTrigger: {
              kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
              selector: "#checkin",
            },
          },
        },
      }

      await checkInForTest(account)

      expect(
        vi.mocked(tempWindowTurnstileFetch).mock.calls[0]?.[0].allowSignInCap,
      ).toBeUndefined()
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          authType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "session=abc",
          turnstilePreTrigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.None,
          },
          fetchOptions: expect.objectContaining({
            credentials: "include",
          }),
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(tempWindowTurnstileFetch).toHaveBeenCalledWith(
        expect.objectContaining({
          fetchOptions: expect.objectContaining({
            headers: expect.not.objectContaining({
              Authorization: expect.anything(),
            }),
          }),
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
    })

    it("reports a required verification without claiming an assistance wait when assistance is disabled", async () => {
      vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
        autoCheckin: { continueWhenVerificationRequired: false },
      } as never)
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile 校验失败，请刷新重试！",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Manual verification",
        turnstile: { status: "manual_required", hasTurnstile: true },
      })
      const account = {
        ...mockAccount,
        checkIn: {
          ...mockAccount.checkIn,
          continueWhenVerificationRequired: false,
          customCheckIn: { url: "https://site.example.invalid/custom-checkin" },
        },
      }

      await expect(checkInForTest(account)).resolves.toMatchObject({
        status: "failed",
        reasonCode: "manual_verification_required",
        messageKey:
          "autoCheckin:providerFallback.verificationAssistanceDisabled",
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
    })

    it("returns manual-required messaging with the site check-in URL when Turnstile token cannot be obtained", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile 校验失败，请刷新重试！",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token not available",
        turnstile: { status: "timeout", hasTurnstile: true },
      })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      const account = {
        ...mockAccount,
        checkIn: {
          ...mockAccount.checkIn,
          customCheckIn: { url: "https://site.example.invalid/custom-checkin" },
        },
      }

      const result = await checkInForTest(account)

      expect(result.status).toBe("failed")
      expect(result.messageKey).toBe(
        "autoCheckin:providerFallback.nativePageVerificationRequired",
      )
      expect(result.messageParams?.checkInUrl).toBe(
        "https://site.example.invalid/console/personal",
      )
    })

    it.each(["token_obtained", "missing_widget_status", "transport_failure"])(
      "reports already checked when the page completes check-in before the Turnstile replay is rejected (%s)",
      async (mode) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Turnstile 校验失败，请刷新重试！",
          data: null,
        })
        const assisted = {
          success: mode !== "transport_failure",
          status: 200,
          headers: {},
          data: {
            success: false,
            message: "Turnstile 校验失败，请刷新重试！",
            data: null,
          },
          ...(mode === "missing_widget_status"
            ? {}
            : {
                turnstile: {
                  status: "token_obtained" as const,
                  hasTurnstile: true,
                },
              }),
        }
        // Older or malformed transport replies can omit the widget metadata.
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce(
          assisted as TempWindowTurnstileFetch,
        )
        mockCheckInStatusSequence(false, true)

        const result = await checkInForTest(mockAccount)

        expect(result.status).toBe("already_checked")
        expect(result.messageKey).toBe(
          "autoCheckin:providerFallback.alreadyCheckedToday",
        )
        expect(result.rawMessage).toBeUndefined()
        expect(result.reasonCode).toBeUndefined()
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
      },
    )

    it.each([true, false])(
      "rechecks the target account after a fallback page completes check-in (initial incognito: %s)",
      async (initialIncognito) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Turnstile 校验失败，请刷新重试！",
          data: null,
        })
        vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
        vi.mocked(tempWindowTurnstileFetch)
          .mockResolvedValueOnce({
            success: false,
            error: "Turnstile token not available",
            turnstile: { status: "not_present", hasTurnstile: false },
          })
          .mockResolvedValueOnce({
            success: false,
            error: "Turnstile 校验失败，请刷新重试！",
            turnstile: { status: "token_obtained", hasTurnstile: true },
          })
        mockCheckInStatusSequence(false, false, true)

        const result = await checkInForTest({
          ...mockAccount,
          authType: initialIncognito
            ? AuthTypeEnum.AccessToken
            : AuthTypeEnum.Cookie,
        })

        expect(result.status).toBe("already_checked")
        expect(result.rawMessage).toBeUndefined()
        expect(result.reasonCode).toBeUndefined()
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
      },
    )

    it.each([
      "not_checked",
      "missing",
      "malformed",
      "read_error",
      "all_reads_error",
    ])(
      "preserves the replay rejection when final status is %s",
      async (readback) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Turnstile 校验失败，请刷新重试！",
          data: null,
        })
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
          success: true,
          status: 200,
          headers: {},
          data: {
            success: false,
            message: "Turnstile 校验失败，请刷新重试！",
            data: null,
          },
          turnstile: { status: "token_obtained", hasTurnstile: true },
        })
        mockCheckInStatusSequence(false)
        const status = vi.mocked(newApiFamilyRequests.data)
        if (readback === "read_error" || readback === "all_reads_error") {
          status.mockRejectedValueOnce(new Error("status request unavailable"))
          if (readback === "all_reads_error") {
            mockFetchSupportCheckIn.mockRejectedValue(
              new Error("site unavailable"),
            )
          }
        } else {
          status.mockResolvedValueOnce(
            readback === "missing"
              ? undefined
              : {
                  stats: {
                    checked_in_today: readback === "malformed" ? "true" : false,
                  },
                },
          )
        }

        const result = await checkInForTest(mockAccount)

        expect(result).toMatchObject({
          status: "failed",
          reasonCode: "upstream_error",
          rawMessage: "Turnstile 校验失败，请刷新重试！",
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
      },
    )

    it("returns already-checked when Turnstile token is missing but status confirms checked_in_today", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token not available",
        turnstile: { status: "not_present", hasTurnstile: false },
      })

      mockCheckInStatusSequence(false, true)

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("already_checked")
      expect(result.messageKey).toBe(
        "autoCheckin:providerFallback.alreadyCheckedToday",
      )
    })

    it("returns manual-required when Turnstile assistance succeeds but still cannot obtain a usable token", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: {
          success: false,
          message: "",
          data: null,
        },
        turnstile: { status: "timeout", hasTurnstile: true },
      })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "failed",
        messageKey:
          "autoCheckin:providerFallback.nativePageVerificationRequired",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        reasonCode: "manual_verification_required",
        rawMessage: "Turnstile token invalid",
        data: {
          success: false,
          message: "",
          data: null,
        },
      })
    })

    it("returns already-checked when assisted success payload still shows a non-token-obtained Turnstile status", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile verify failed",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: {
          success: false,
          message: "manual confirmation",
          data: { checkin_date: "2026-01-01" },
        },
        turnstile: { status: "timeout", hasTurnstile: true },
      })

      mockCheckInStatusSequence(false, true)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "already_checked",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
        data: {
          success: false,
          message: "manual confirmation",
          data: { checkin_date: "2026-01-01" },
        },
      })
    })

    it("surfaces the assisted backend failure when Turnstile replay returns a concrete rejection without widget status", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile verify failed",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: {
          success: false,
          message: "daily quota exhausted",
          data: null,
        },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "upstream_error",
        rawMessage: "daily quota exhausted",
        messageKey: undefined,
        data: {
          success: false,
          message: "daily quota exhausted",
          data: null,
        },
      })
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
    })

    it("keeps uncertainty with generic feedback when assisted replay returns no usable payload", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile verify failed",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: {},
        data: undefined,
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "uncertain",
        reasonCode: "upstream_error",
        rawMessage: undefined,
        messageKey: "autoCheckin:skipReasons.upstream_error",
        data: undefined,
      })
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
    })

    it("keeps uncertainty with generic feedback when token capture is followed by an unusable answer", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        turnstile: { status: "token_obtained", hasTurnstile: true },
      } as any)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        reasonCode: "upstream_error",
        status: "uncertain",
        rawMessage: "Turnstile token invalid",
        messageKey: "autoCheckin:skipReasons.upstream_error",
        data: {
          success: false,
          turnstile: { status: "token_obtained", hasTurnstile: true },
        },
      })
    })

    it("preserves the assisted error while token capture leaves the replay outcome uncertain", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "server rejected assisted replay",
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        reasonCode: "upstream_error",
        status: "uncertain",
        rawMessage: "server rejected assisted replay",
        messageKey: undefined,
        data: {
          success: false,
          error: "server rejected assisted replay",
          turnstile: { status: "token_obtained", hasTurnstile: true },
        },
      })
    })

    it.each([AuthTypeEnum.AccessToken, AuthTypeEnum.Cookie])(
      "retains the fallback replay's concrete rejection after obtaining a token (%s)",
      async (authType) => {
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message: "Turnstile token invalid",
          data: null,
        })
        vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
        vi.mocked(tempWindowTurnstileFetch)
          .mockResolvedValueOnce({
            success: false,
            error: "Turnstile token not available",
            turnstile: { status: "not_present", hasTurnstile: false },
          })
          .mockResolvedValueOnce({
            success: true,
            status: 200,
            headers: {},
            data: {
              success: false,
              message: "daily quota exhausted",
              data: null,
            },
            turnstile: { status: "token_obtained", hasTurnstile: true },
          })
        mockCheckInStatusSequence(false, false, false)

        await expect(
          checkInForTest({ ...mockAccount, authType }),
        ).resolves.toMatchObject({
          status: "failed",
          reasonCode: "upstream_error",
          rawMessage: "daily quota exhausted",
        })
        expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
        expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
      },
    )

    it("uses the fallback observation when retaining the initial verification message", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.mocked(tempWindowTurnstileFetch)
        .mockResolvedValueOnce({
          success: false,
          error: "initial verification error",
          turnstile: { status: "not_present", hasTurnstile: false },
        })
        .mockResolvedValueOnce({
          success: false,
          error: "fallback verification error",
          turnstile: { status: "not_present", hasTurnstile: false },
        })
      mockCheckInStatusSequence(false, false)
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({} as never)
      const result = await checkInForTest(mockAccount)
      expect(result).toMatchObject({
        status: "failed",
        confirmation: { kind: "unavailable" },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(3)
    })

    it("preserves the popup source across preferred and fallback Turnstile attempts", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch)
        .mockResolvedValueOnce({
          success: false,
          error: "Turnstile token not available",
          turnstile: { status: "not_present", hasTurnstile: false },
        })
        .mockResolvedValueOnce({
          success: true,
          status: 200,
          headers: {},
          data: {
            success: true,
            message: "签到成功",
            data: { checkin_date: "2026-01-01", quota_awarded: 1 },
          },
          turnstile: { status: "token_obtained", hasTurnstile: true },
        })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(true)

      const result = await checkInForTest(mockAccount, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      })

      expect(result.status).toBe("success")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(2)
      expect(tempWindowTurnstileFetch).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          useIncognito: true,
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(tempWindowTurnstileFetch).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
      expect(
        vi.mocked(tempWindowTurnstileFetch).mock.calls[1]?.[0].useIncognito,
      ).toBeUndefined()
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[0],
      ).toMatchObject({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      })
      expect(
        vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[0],
      ).toMatchObject({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      })
    })

    it("falls back to manual verification when the incognito retry still cannot complete the assisted request", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch)
        .mockResolvedValueOnce({
          success: false,
          error: "Turnstile token not available",
          turnstile: { status: "not_present", hasTurnstile: false },
        })
        .mockResolvedValueOnce({
          success: false,
          error: "incognito replay failed",
          turnstile: { status: "error", hasTurnstile: true },
        })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(true)

      const result = await checkInForTest(mockAccount)

      expect(result).toMatchObject({
        status: "failed",
        messageKey:
          "autoCheckin:providerFallback.nativePageVerificationRequired",
        messageParams: {
          checkInUrl: "https://site.example.invalid/console/personal",
        },
        reasonCode: "manual_verification_required",
        rawMessage: "Turnstile token not available",
        data: {
          success: false,
          error: "Turnstile token not available",
          turnstile: { status: "not_present", hasTurnstile: false },
        },
      })
    })

    it("offers native identity recovery when no widget exists and incognito access is unavailable", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token 为空",
        data: null,
      })

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        error: "Turnstile token not available",
        turnstile: { status: "not_present", hasTurnstile: false },
      })

      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        stats: { checked_in_today: false },
      } as any)

      vi.mocked(isAllowedIncognitoAccess).mockResolvedValueOnce(false)

      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
      })
      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("failed")
      expect(result.messageKey).toBe(
        "autoCheckin:providerFallback.nativePageIdentityMissing",
      )
      expect(result.messageParams?.checkInUrl).toBe(
        "https://site.example.invalid/console/personal",
      )
      expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
    })

    it("does not trigger Turnstile flow for non-Turnstile failures", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Something went wrong",
        data: null,
      })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
        identity: { userId: "123", user: { id: "123" } },
      })

      const result = await checkInForTest(mockAccount)

      expect(result.status).toBe("failed")
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("does not treat every Turnstile mention as a Turnstile-required failure", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile challenge rendered on page",
        data: { reason: "manual step still needed" },
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "manual_verification_required",
        rawMessage: "Turnstile challenge rendered on page",
        messageKey: undefined,
        data: {
          success: false,
          message: "Turnstile challenge rendered on page",
          data: { reason: "manual step still needed" },
        },
      })
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    })

    it("maps endpoint-style errors from the direct request to endpoint-not-supported", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce({
        statusCode: 404,
        message: "Not found",
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        messageKey: "autoCheckin:providerFallback.endpointNotSupported",
        reasonCode: "endpoint_unavailable",
      })
    })

    it("returns a generic failed result when the Turnstile-assisted fetch cannot start", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "Turnstile token invalid",
        data: null,
      })
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce(null as any)

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        reasonCode: "checkin_page_unavailable",
        status: "failed",
        messageKey: "autoCheckin:providerFallback.checkinFailed",
        rawMessage: "Turnstile token invalid",
        data: undefined,
      })
    })

    it("uses the generic failure key when the direct request fails without any upstream message", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "",
        data: { details: "unknown failure" },
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        reasonCode: "upstream_error",
        status: "failed",
        rawMessage: undefined,
        messageKey: "autoCheckin:providerFallback.checkinFailed",
        data: {
          success: false,
          message: "",
          data: { details: "unknown failure" },
        },
      })
    })
  })
})
