import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { LOXO_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { LOXO_CHECK_IN_ERROR_CODES } from "~/services/apiService/sub2api/checkin/loxoCheckInProtocol"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_TRANSPORT_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import { loxoProvider } from "~/services/checkin/autoCheckin/providers/loxo"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { tempWindowTriggerCheckinPageAction } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiService/sub2api/auth/authLifecycle", () => ({
  executeAuthenticatedSub2ApiRequest: vi.fn(),
}))
vi.mock("~/services/apiTransport/request", async (original) => ({
  ...(await original<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))
vi.mock("~/utils/browser/tempWindowFetch", async (original) => ({
  ...(await original<typeof import("~/utils/browser/tempWindowFetch")>()),
  tempWindowTriggerCheckinPageAction: vi.fn(),
}))

const endpoint = "/api/v1/user/check-in"
const account = buildSiteAccount({
  site_url: LOXO_ORIGIN,
  site_type: SITE_TYPES.SUB2API,
  authType: AuthTypeEnum.AccessToken,
})
account.account_info.id = "42"
account.account_info.access_token = "test-access-token"
account.checkIn = {
  automaticExecutionEnabled: true,
  selection: {
    mode: "automatic",
    methodId: AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
  },
  methodKnowledge: {
    methods: {
      [AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn]: {
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 123 },
        },
      },
    },
  },
}
const status = {
  enabled: true,
  checked_in_today: false,
  captcha_required: false,
}
const context = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
  statusProof: {
    outcome: "known",
    availability: "enabled",
    today: "not_checked",
    requiresManualVerification: false,
    evidence: { source: "probe", observedAt: 123 },
  },
} as const
const respond = (data: unknown, reason?: string) =>
  vi
    .mocked(fetchApiResponse)
    .mockImplementationOnce(async (request, options) => {
      if (options.options?.method === "POST") {
        request.observer?.onDispatch()
        request.observer?.onResponse()
      }
      return {
        ok: !reason,
        status: reason ? 400 : 200,
        headers: {},
        body: { code: reason ? 400 : 0, message: reason ?? "OK", reason, data },
      }
    })

describe("Loxo check-in", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
      autoCheckin: { continueWhenVerificationRequired: false },
    } as Awaited<ReturnType<typeof userPreferences.getPreferences>>)
    vi.mocked(executeAuthenticatedSub2ApiRequest).mockImplementation(
      (request, _path, execute) => execute(request),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it("uses the native browser timezone for both status and feedback GETs", async () => {
    const options = Intl.DateTimeFormat().resolvedOptions()
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...options,
      timeZone: "Asia/Kathmandu",
    })
    respond(status)
    await loxoProvider.getStatus?.({ account, observedAt: 123 })
    const path = "/api/v1/user/check-in?timezone=Asia%2FKathmandu"
    expect(fetchApiResponse).toHaveBeenCalledWith(expect.anything(), {
      endpoint: path,
      options: { method: "GET", cache: "no-store" },
    })
    const routes = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      account.site_url,
    )
    expect(routes).toContainEqual({ path })
    expect(routes).not.toContainEqual({ path: endpoint })
  })

  it("discovers through a passive GET and carries forward the site's verification gate", async () => {
    respond({ ...status, captcha_required: true })
    await expect(
      loxoProvider.detect?.({ account, observedAt: 123 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: {
        availability: "enabled",
        today: "not_checked",
        requiresManualVerification: true,
      },
    })
    expect(fetchApiResponse).toHaveBeenCalledWith(expect.anything(), {
      endpoint: `${endpoint}?timezone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
      options: { method: "GET", cache: "no-store" },
    })
    expect(executeAuthenticatedSub2ApiRequest).toHaveBeenCalledWith(
      expect.anything(),
      endpoint,
      expect.any(Function),
      {
        proactiveRefresh: false,
        recoverMissingAccessToken: false,
        recoverUnauthorized: false,
      },
    )
  })

  it("allows authentication renewal only for the admitted execution status read", async () => {
    respond(status)
    respond({ reward: 0.12, streak_days: 3 })
    await expect(
      executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context,
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    const [admissionRequest, admissionEndpoint, , admissionOptions] = vi.mocked(
      executeAuthenticatedSub2ApiRequest,
    ).mock.calls[0]!
    expect(admissionEndpoint).toBe(endpoint)
    expect(admissionOptions).toMatchObject({
      singleRecovery: true,
      prepareRecoveryRequest: expect.any(Function),
    })
    const prepareRecoveryRequest = admissionOptions?.prepareRecoveryRequest
    if (!prepareRecoveryRequest)
      throw new Error("Expected the admitted status read to prepare recovery")
    const recoveryRequest = prepareRecoveryRequest(admissionRequest)
    expect(recoveryRequest).toMatchObject({
      tempWindowRequestSource: context.tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
      directRequestReason: undefined,
    })

    const [mutationRequest, , , mutationOptions] = vi.mocked(
      executeAuthenticatedSub2ApiRequest,
    ).mock.calls[1]!
    expect(mutationRequest).toMatchObject({
      tempWindowRequestSource: context.tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
      directRequestReason: undefined,
    })
    expect(mutationOptions).toEqual({
      proactiveRefresh: false,
      recoverMissingAccessToken: false,
      recoverUnauthorized: false,
    })
  })

  it("keeps discovery and ordinary refresh passive", async () => {
    respond(status)
    await loxoProvider.detect?.({
      account,
      observedAt: 123,
    })
    respond(status)
    await loxoProvider.getStatus?.({ account, observedAt: 123 })
    for (const call of vi.mocked(executeAuthenticatedSub2ApiRequest).mock
      .calls) {
      expect(call[3]).toEqual({
        proactiveRefresh: false,
        recoverMissingAccessToken: false,
        recoverUnauthorized: false,
      })
    }
  })

  it.each([
    [
      { ...status, checked_in_today: true },
      { availability: "enabled", today: "checked" },
    ],
    [
      { ...status, enabled: false },
      { availability: "disabled", today: "not_checked" },
    ],
    [{ enabled: true, checked_in_today: false }, { outcome: "unknown" }],
  ])(
    "distinguishes checked, disabled and incomplete replies",
    async (data, expected) => {
      respond(data)
      const result = await loxoProvider.detect?.({ account, observedAt: 123 })
      expect(
        result && "detection" in result ? result.status : result,
      ).toMatchObject(expected)
    },
  )

  it("only submits the native empty body once with explicit, unchallenged status", async () => {
    respond({ reward: 0.12, streak_days: 3 })
    await expect(loxoProvider.checkIn(account, context)).resolves.toMatchObject(
      { status: "success", data: { reward: 0.12 } },
    )
    expect(fetchApiResponse).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { endpoint, options: { method: "POST", cache: "no-store", body: "{}" } },
    )
  })

  it.each([0, 0.0938])(
    "preserves the native USD wallet award %s in the execution result",
    async (reward) => {
      respond(status)
      respond({ reward, streak_days: 1 })
      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context,
      })
      expect(result).toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: {
                status: "known",
                value: String(reward),
                source: { operation: endpoint, inputs: ["reward"] },
              },
              target: "wallet",
              fulfillment: "credited",
            },
          ],
        },
      })
    },
  )

  it("ends without a page or reminder when verification continuation is disabled", async () => {
    await expect(
      loxoProvider.checkIn(account, {
        ...context,
        statusProof: {
          ...context.statusProof,
          requiresManualVerification: true,
        },
      }),
    ).resolves.toMatchObject({
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:skipReasons.manual_verification_required",
      messageParams: { checkInUrl: "https://loxo.cc/check-in" },
    })
    expect(fetchApiResponse).not.toHaveBeenCalled()
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("continues the same attempt on the native page when verification assistance is enabled", async () => {
    const assistedAccount = {
      ...account,
      checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
    }
    respond({ ...status, captcha_required: true })
    const admissionCheck = vi.fn()
    vi.mocked(tempWindowTriggerCheckinPageAction).mockImplementation(
      async (_params, hooks) => {
        admissionCheck(await hooks?.beforeNativePageAction?.())
        return { success: true, reason: "clicked" }
      },
    )
    respond({ ...status, checked_in_today: true, today_reward: 0.0938 })
    const outcome = await executeSelectedCheckIn({
      account: assistedAccount,
      globalAutomaticExecutionEnabled: true,
      context,
    })
    expect(outcome).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            amount: {
              value: "0.0938",
              source: { operation: endpoint, inputs: ["today_reward"] },
            },
          },
        ],
      },
    })
    expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        pageUrl: "https://loxo.cc/check-in",
        expectedUserId: "42",
        waitForVerificationBeforeClick: true,
        trigger: expect.objectContaining({
          selector: 'button[data-testid="check-in-button"]',
          throttle: { maxAttempts: 1 },
        }),
      }),
      expect.objectContaining({ beforeNativePageAction: expect.any(Function) }),
    )
    expect(admissionCheck).toHaveBeenCalledExactlyOnceWith(undefined)
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map((call) => call[1].options?.method),
    ).toEqual(["GET", "GET"])
  })

  it.each([
    { todayReward: 0, loss: "rejected request" },
    { todayReward: 0.0938, loss: "missing content reply" },
  ])(
    "retains the $todayReward USD award after a $loss",
    async ({ todayReward, loss }) => {
      const assistedAccount = {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      }
      respond({ ...status, captcha_required: true })
      if (loss === "rejected request")
        vi.mocked(tempWindowTriggerCheckinPageAction).mockRejectedValueOnce(
          new Error("Native action reply was lost"),
        )
      else
        vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
          success: false,
          reason: "trigger_failed",
          clickUnconfirmed: true,
        })
      respond({ ...status, checked_in_today: true, today_reward: todayReward })

      const outcome = await executeSelectedCheckIn({
        account: assistedAccount,
        globalAutomaticExecutionEnabled: true,
        context,
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          awards: [
            {
              amount: {
                value: String(todayReward),
                source: { operation: endpoint, inputs: ["today_reward"] },
              },
            },
          ],
        },
      })
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, request]) => request.options?.method),
      ).toEqual(["GET", "GET"])
    },
  )

  it.each(["unchecked", "unavailable"])(
    "keeps a lost native reply unconfirmed when readback is %s",
    async (readback) => {
      const assistedAccount = {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      }
      respond({ ...status, captcha_required: true })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValueOnce({
        success: false,
        reason: "trigger_failed",
        clickUnconfirmed: true,
      })
      if (readback === "unchecked")
        respond({ ...status, captcha_required: true })
      else
        vi.mocked(fetchApiResponse).mockRejectedValueOnce(
          new Error("Status read unavailable"),
        )

      const outcome = await executeSelectedCheckIn({
        account: assistedAccount,
        globalAutomaticExecutionEnabled: true,
        context,
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "failed",
          reasonCode: "manual_verification_required",
          messageKey:
            "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
        },
      })
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    },
  )

  it.each([
    ["CHECK_IN_ALREADY_DONE", { status: "already_checked" }],
    ["CHECK_IN_DISABLED", { reasonCode: "method_disabled" }],
    [
      "CHECK_IN_CAPTCHA_REQUIRED",
      { reasonCode: "manual_verification_required" },
    ],
  ])("recognizes the native reason %s", async (reason, expected) => {
    respond(null, reason as string)
    await expect(loxoProvider.checkIn(account, context)).resolves.toMatchObject(
      expected,
    )
    expect(fetchApiResponse).toHaveBeenCalledOnce()
  })

  it("reports the shared verification timeout when the inline challenge remains unfinished", async () => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      success: false,
      reason: "trigger_failed",
      trigger: {
        status: "error",
        clicked: false,
        reason: "verificationRequired",
        detection: {
          hasTurnstile: true,
          score: 1,
          reasons: [],
          title: "",
          url: account.site_url,
        },
        verification: { status: "required", provider: "turnstile" },
      },
    })
    const result = await loxoProvider.checkIn(
      {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      {
        ...context,
        statusProof: {
          ...context.statusProof,
          requiresManualVerification: true,
        },
      },
    )
    expect(result).toMatchObject({
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.nativePageVerificationRequired",
    })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it.each([undefined, false])(
    "uses the global preference unless the account overrides it (%s)",
    async (override) => {
      vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
        autoCheckin: { continueWhenVerificationRequired: true },
      } as Awaited<ReturnType<typeof userPreferences.getPreferences>>)
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
        success: true,
        reason: "clicked",
      })
      respond({ ...status, checked_in_today: true, today_reward: 0 })
      const result = await loxoProvider.checkIn(
        {
          ...account,
          checkIn: {
            ...account.checkIn,
            continueWhenVerificationRequired: override,
            nativePagePath: "/custom/daily",
          },
        },
        {
          ...context,
          statusProof: {
            ...context.statusProof,
            requiresManualVerification: true,
          },
        },
      )
      expect(result).toMatchObject({
        status: override === false ? "failed" : "success",
      })
      if (override === false) {
        expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
        expect(result.messageParams).toEqual({
          checkInUrl: "https://loxo.cc/custom/daily",
        })
      } else {
        expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledWith(
          expect.objectContaining({ pageUrl: "https://loxo.cc/custom/daily" }),
          expect.objectContaining({
            beforeNativePageAction: expect.any(Function),
          }),
        )
        expect(result.awards?.[0]?.amount).toMatchObject({
          status: "known",
          value: "0",
        })
      }
    },
  )

  it("continues after an explicit CAPTCHA refusal without resubmitting the API claim", async () => {
    respond(status)
    respond(null, LOXO_CHECK_IN_ERROR_CODES.CaptchaRequired)
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      success: true,
      reason: "clicked",
    })
    respond({ ...status, checked_in_today: true })
    const result = await executeSelectedCheckIn({
      account: {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      globalAutomaticExecutionEnabled: true,
      context,
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledOnce()
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map((call) => call[1].options?.method),
    ).toEqual(["GET", "POST", "GET"])
  })

  it.each([
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
      tabId: 123,
      origin: account.site_url,
    },
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
      incognito: true,
    },
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
      cookieStoreId: "firefox-container-2",
    },
  ] as const)(
    "does not move a bound session to the default native page: %j",
    async (fetchContext) => {
      vi.mocked(executeAuthenticatedSub2ApiRequest).mockImplementation(
        (request, _path, execute) => execute({ ...request, fetchContext }),
      )
      respond({ ...status, captcha_required: true })
      respond({ ...status, captcha_required: true })
      const result = await executeSelectedCheckIn({
        account: {
          ...account,
          checkIn: {
            ...account.checkIn,
            continueWhenVerificationRequired: true,
          },
        },
        globalAutomaticExecutionEnabled: true,
        context,
      })
      expect(result).toMatchObject({
        kind: "executed",
        result: { reasonCode: "manual_verification_required" },
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.every((call) => call[1].options?.method === "GET"),
      ).toBe(true)
    },
  )

  it("preserves the admitted browser transport for native status readback", async () => {
    const fetchContext = {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
    }
    vi.mocked(executeAuthenticatedSub2ApiRequest).mockImplementationOnce(
      (request, _path, execute) =>
        execute({ ...request, fetchContext, forceTempWindow: true }),
    )
    respond({ ...status, captcha_required: true })
    respond({ ...status, checked_in_today: true })
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      success: true,
      reason: "clicked",
    })
    await executeSelectedCheckIn({
      account: {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      globalAutomaticExecutionEnabled: true,
      context,
    })
    expect(
      vi.mocked(executeAuthenticatedSub2ApiRequest).mock.calls[1]?.[0],
    ).toMatchObject({
      fetchContext,
      forceTempWindow: true,
      observer: undefined,
    })
  })

  it("cancels before opening a verification page", async () => {
    const result = await loxoProvider.checkIn(
      {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      {
        ...context,
        statusProof: {
          ...context.statusProof,
          requiresManualVerification: true,
        },
        beforeRecoveredMutation: async () => false,
      },
    )
    expect(result).toMatchObject({ status: "skipped" })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("requires a configured page on a deployment without a preset", async () => {
    const result = await loxoProvider.checkIn(
      {
        ...account,
        site_url: "https://unknown-sub2.invalid",
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      {
        ...context,
        statusProof: {
          ...context.statusProof,
          requiresManualVerification: true,
        },
      },
    )
    expect(result).toMatchObject({ reasonCode: "checkin_page_unavailable" })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("passes current admission to the native action and honors a revoked attempt", async () => {
    const guard = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    vi.mocked(tempWindowTriggerCheckinPageAction).mockImplementation(
      async (_params, hooks) => {
        expect(await hooks?.beforeNativePageAction?.()).toBe(
          "account_unavailable",
        )
        return { success: false, reason: "account_unavailable" }
      },
    )
    const result = await loxoProvider.checkIn(
      {
        ...account,
        checkIn: { ...account.checkIn, continueWhenVerificationRequired: true },
      },
      {
        ...context,
        statusProof: {
          ...context.statusProof,
          requiresManualVerification: true,
        },
        beforeRecoveredMutation: guard,
      },
    )
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "account_unavailable",
    })
    expect(guard).toHaveBeenCalledTimes(2)
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it.each(["account", "global"])(
    "stops the native action when the %s verification preference is disabled during the wait",
    async (setting) => {
      const preference = (enabled: boolean) =>
        ({
          autoCheckin: { continueWhenVerificationRequired: enabled },
        }) as Awaited<ReturnType<typeof userPreferences.getPreferences>>
      vi.mocked(userPreferences.getPreferences).mockResolvedValue(
        preference(true),
      )
      const original = {
        ...account,
        checkIn: {
          ...account.checkIn,
          continueWhenVerificationRequired:
            setting === "account" ? true : undefined,
        },
      }
      let current = original
      const blocked = vi.fn()
      respond({ ...status, captcha_required: true })
      vi.mocked(tempWindowTriggerCheckinPageAction).mockImplementation(
        async (_params, hooks) => {
          if (setting === "account") {
            current = {
              ...original,
              checkIn: {
                ...original.checkIn,
                continueWhenVerificationRequired: false,
              },
            }
          } else {
            vi.mocked(userPreferences.getPreferences).mockResolvedValue(
              preference(false),
            )
          }
          blocked(await hooks?.beforeNativePageAction?.())
          return {
            success: false,
            reason: "verification_continuation_disabled",
          }
        },
      )
      const result = await executeSelectedCheckIn({
        account: original,
        globalAutomaticExecutionEnabled: true,
        revalidateAccount: async () => current,
        context,
      })
      expect(result).toMatchObject({
        result: { reasonCode: "manual_verification_required" },
      })
      expect(blocked).toHaveBeenCalledExactlyOnceWith(
        "verification_continuation_disabled",
      )
      expect(fetchApiResponse).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          options: expect.objectContaining({ method: "POST" }),
        }),
      )
    },
  )

  it("leaves ambiguous dispatched claims for readback without replay", async () => {
    respond({})
    await expect(
      loxoProvider.checkIn(account, {
        ...context,
        mutationLifecycle: {
          dispatched: true,
          responseReceived: true,
          onDispatch: () => {},
          onResponse: () => {},
        },
      }),
    ).resolves.toMatchObject({ status: "uncertain" })
    expect(fetchApiResponse).toHaveBeenCalledOnce()
  })

  it.each([
    ["transport failure", new Error("Connection closed")],
    [
      "unattributed already-done code",
      Object.assign(
        new ApiError(
          "Proxy response",
          502,
          endpoint,
          undefined,
          LOXO_CHECK_IN_ERROR_CODES.AlreadyDone,
        ),
        { unattributedMessage: true },
      ),
    ],
  ])(
    "reconciles %s without treating it as a native result or replaying the claim",
    async (_label, error) => {
      respond(status)
      vi.mocked(fetchApiResponse).mockImplementationOnce(async (request) => {
        request.observer?.onDispatch()
        throw error
      })
      respond(status)
      const result = await executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context,
      })
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "failed" },
      })
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map((call) => call[1].options?.method),
      ).toEqual(["GET", "POST", "GET"])
    },
  )

  it.each([
    undefined,
    { ...context.statusProof, requiresManualVerification: undefined },
    { ...context.statusProof, today: "checked" as const },
  ])(
    "does not mutate without an eligible status proof",
    async (statusProof) => {
      await loxoProvider.checkIn(account, { ...context, statusProof })
      expect(fetchApiResponse).not.toHaveBeenCalled()
    },
  )

  it("honors a cancellation after status admission", async () => {
    await expect(
      loxoProvider.checkIn(account, {
        ...context,
        beforeRecoveredMutation: async () => false,
      }),
    ).resolves.toMatchObject({ reasonCode: "account_unavailable" })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("reconciles an ambiguous claim with today's GET instead of replaying POST", async () => {
    respond(status)
    respond({})
    respond({ ...status, checked_in_today: true })
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: {
        ...context,
        statusProof: undefined,
        mutationLifecycle: {
          dispatched: true,
          responseReceived: true,
          onDispatch: () => {},
          onResponse: () => {},
        },
      },
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map((call) => call[1].options?.method),
    ).toEqual(["GET", "POST", "GET"])
    expect(executeAuthenticatedSub2ApiRequest).toHaveBeenLastCalledWith(
      expect.anything(),
      endpoint,
      expect.any(Function),
      {
        proactiveRefresh: false,
        recoverMissingAccessToken: false,
        recoverUnauthorized: false,
      },
    )
  })

  it("reports failure after readback confirms an inconclusive claim did not check in", async () => {
    respond(status)
    respond({})
    respond(status)
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: {
        ...context,
        statusProof: undefined,
        mutationLifecycle: {
          dispatched: true,
          responseReceived: true,
          onDispatch: () => {},
          onResponse: () => {},
        },
      },
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed" },
    })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map((call) => call[1].options?.method),
    ).toEqual(["GET", "POST", "GET"])
  })
})
