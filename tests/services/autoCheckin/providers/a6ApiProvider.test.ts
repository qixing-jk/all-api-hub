import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import type {
  A6ApiFreeTokenCaptcha,
  A6ApiFreeTokenStatusData,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenConfig"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { a6ApiProvider } from "~/services/checkin/autoCheckin/providers/a6Api"
import type {
  AutoCheckinProviderContext,
  KnownCheckInMethodStatus,
} from "~/services/checkin/autoCheckin/providers/contracts"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  getAutoCheckinCandidateMethodIds,
  getCheckInMethodPresentationMetadata,
  getCheckInResetTimeZone,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
} from "~/services/checkin/autoCheckin/providers/registry"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const protocol = vi.hoisted(() => ({
  fetchA6ApiFreeTokenStatus: vi.fn(),
  fetchA6ApiFreeTokenCaptcha: vi.fn(),
  solveA6ApiFreeTokenCaptcha: vi.fn(),
  submitA6ApiFreeTokenCheckin: vi.fn(),
}))

vi.mock(
  "~/services/apiService/newApiFamily/variants/a6apiFreeTokenCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/newApiFamily/variants/a6apiFreeTokenCheckIn")
    >()),
    ...protocol,
  }),
)

const origin = "https://a6api.cc"
const methodId = AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
const now = Date.parse("2026-12-27T00:10:00.000Z")
const account = () =>
  buildSiteAccount({
    id: "account-a6api",
    site_name: "A6API",
    site_type: SITE_TYPES.NEW_API,
    site_url: origin,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      ...buildSiteAccount().account_info,
      id: "17",
      access_token: "fixture-token",
    },
  })
const statusData = (
  changes: Partial<A6ApiFreeTokenStatusData> = {},
): A6ApiFreeTokenStatusData => ({
  enabled: true,
  checkedInToday: false,
  today: "2026-12-27",
  captchaRequired: true,
  quotaPerUnit: 500_000,
  ...changes,
})
const challenge: A6ApiFreeTokenCaptcha = {
  captchaId: "a".repeat(32),
  background: "data:image/jpeg;base64,bg",
  piece: "data:image/png;base64,piece",
  pieceY: 24,
  pieceSize: 56,
  width: 320,
  height: 160,
  expiresIn: 120,
}
const solution = {
  captchaX: 137.4,
  captchaTrack: [
    [0, 0, 0],
    [1240, 137.4, 0],
  ],
}
const readContext: AutoCheckinProviderContext = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}
const proof = (
  changes: Partial<KnownCheckInMethodStatus> = {},
): KnownCheckInMethodStatus => ({
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  resetTimeZone: "Asia/Shanghai",
  evidence: {
    source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
    observedAt: Date.now(),
    periodKey: "2026-12-27",
  },
  ...changes,
})
const selectedAccount = () => {
  const site = account()
  site.checkIn = {
    automaticExecutionEnabled: true,
    selection: { mode: CHECK_IN_SELECTION_MODES.Manual, methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence: {
              source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
              observedAt: Date.now(),
            },
          },
        },
      },
    },
  }
  return site
}

/** Only the first read after the POST can reach the site. */
function crossMidnightReceipt(success: boolean, checkedInToday = true) {
  const readback = vi
    .fn()
    .mockResolvedValueOnce(statusData({ checkedInToday, today: "2026-12-28" }))
    .mockRejectedValue(new TypeError("Network offline"))
  protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
    async (request: ApiServiceRequest) => {
      request.observer?.onDispatch()
      vi.setSystemTime(Date.parse("2026-12-27T16:00:00Z"))
      protocol.fetchA6ApiFreeTokenStatus.mockImplementation(readback)
      return success ? { success } : { success, code: "already_checked_in" }
    },
  )
  return readback
}

describe("a6ApiProvider", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(now)
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValue(statusData())
    protocol.fetchA6ApiFreeTokenCaptcha.mockResolvedValue(challenge)
    protocol.solveA6ApiFreeTokenCaptcha.mockResolvedValue(solution)
    protocol.submitA6ApiFreeTokenCheckin.mockImplementation(
      async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        request.observer?.onResponse()
        return {
          success: true,
          message: "",
          data: {
            rewards: [{ id: 1, status: "issued", amount_quota: 500_000 }],
            quota_per_unit: 500_000,
          },
        }
      },
    )
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("declares reviewed readiness, metadata, and candidate constraints", () => {
    expect(autoCheckinMethodRegistry.resolveById(methodId)?.provider).toBe(
      a6ApiProvider,
    )
    expect(AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]).toMatchObject({
      supportsStatusReadback: true,
      resetTimeZone: "Asia/Shanghai",
      nativePagePath: "/#/free-token",
      feedbackStatusRoutes: [{ path: "/api/free-token/checkin" }],
      legacy: false,
      newAccountCompatibility: false,
      origins: [origin],
      source: { kind: "third-party", sourceName: "A6API" },
    })
    expect(NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)).toBe(true)
    expect(getCheckInResetTimeZone(methodId)).toBe("Asia/Shanghai")
    expect(
      getAutoCheckinCandidateMethodIds(SITE_TYPES.NEW_API, origin),
    ).toContain(methodId)
    expect(
      getAutoCheckinCandidateMethodIds(
        SITE_TYPES.NEW_API,
        "https://other.example",
      ),
    ).not.toContain(methodId)
    expect(getCheckInMethodPresentationMetadata(methodId)).toMatchObject({
      labelKey: "methods.a6ApiFreeToken.name",
      disclosureKey: "methods.a6ApiFreeToken.description",
      sourceNameKey: "methods.sources.a6Api",
    })
    expect(a6ApiProvider.requiresAuthoritativeStatusBeforeMutation).toBe(true)
    expect(a6ApiProvider.requiresPositiveReadback).toBe(true)
    expect(a6ApiProvider.revalidateDisabledStatusOnRun).toBe(true)

    expect(a6ApiProvider.getReadiness(account())).toEqual({ ready: true })
    const missingId = account()
    missingId.account_info.id = ""
    expect(a6ApiProvider.getReadiness(missingId)).toMatchObject({
      ready: false,
      reason: "account_data_missing",
    })
    const missingToken = account()
    missingToken.account_info.access_token = ""
    expect(a6ApiProvider.getReadiness(missingToken)).toMatchObject({
      ready: false,
      reason: "credentials_missing",
    })
    const otherOrigin = account()
    otherOrigin.site_url = "https://other.example"
    expect(a6ApiProvider.getReadiness(otherOrigin)).toMatchObject({
      ready: false,
    })
    const cookieAccount = { ...account(), authType: AuthTypeEnum.Cookie }
    cookieAccount.account_info.access_token = ""
    expect(a6ApiProvider.getReadiness(cookieAccount)).toMatchObject({
      ready: false,
      reason: "credentials_missing",
    })
  })

  it("rejects a stale site date even for a checked status", async () => {
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValue(
      statusData({ checkedInToday: true, today: "2026-12-26" }),
    )
    await expect(
      a6ApiProvider.getStatus?.({ account: account(), observedAt: now }),
    ).resolves.toMatchObject({ outcome: "unknown", reason: "invalid_response" })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
  })

  it("maps status and classifies malformed or authentication failures", async () => {
    await expect(
      a6ApiProvider.getStatus?.({ account: account(), observedAt: now }),
    ).resolves.toMatchObject({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      resetTimeZone: "Asia/Shanghai",
      evidence: { source: "probe", observedAt: now, periodKey: "2026-12-27" },
    })
    expect(protocol.fetchA6ApiFreeTokenStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: origin,
        observer: undefined,
        auth: expect.objectContaining({ userId: "17" }),
      }),
    )

    protocol.fetchA6ApiFreeTokenStatus.mockRejectedValueOnce(
      new ApiError(
        "Unauthorized, New-Api-User header not provided",
        undefined,
        "/api/free-token/checkin",
        API_ERROR_CODES.BUSINESS_ERROR,
        "dashboard_auth_user_id_missing",
      ),
    )
    await expect(
      a6ApiProvider.getStatus?.({ account: account(), observedAt: now }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })

    protocol.fetchA6ApiFreeTokenStatus.mockRejectedValueOnce(
      new ApiError(
        "Invalid response",
        200,
        "/api/free-token/checkin",
        API_ERROR_CODES.BUSINESS_ERROR,
      ),
    )
    await expect(
      a6ApiProvider.getStatus?.({ account: account(), observedAt: now }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
  })

  it("does not probe missing credentials, mismatched contexts, cancellations or foreign origins", async () => {
    const noToken = account()
    noToken.account_info.access_token = ""
    expect(
      await a6ApiProvider.getStatus?.({ account: noToken, observedAt: now }),
    ).toBeUndefined()

    const controller = new AbortController()
    controller.abort()
    expect(
      await a6ApiProvider.getStatus?.({
        account: account(),
        observedAt: now,
        signal: controller.signal,
      }),
    ).toBeUndefined()

    expect(
      await a6ApiProvider.getStatus?.({
        account: account(),
        observedAt: now,
        request: {
          baseUrl: origin,
          auth: {
            authType: AuthTypeEnum.AccessToken,
            userId: "999",
            accessToken: "fixture-token",
          },
          directRequestReason: "provider_protocol",
        },
      }),
    ).toBeUndefined()

    expect(
      await a6ApiProvider.getStatus?.({
        account: { ...account(), site_url: "https://other.example" },
        observedAt: now,
      }),
    ).toBeUndefined()
    expect(protocol.fetchA6ApiFreeTokenStatus).not.toHaveBeenCalled()
  })

  it("detects a matched origin and rejects foreign or missing origins without a request", async () => {
    await expect(
      a6ApiProvider.detect?.({
        account: account(),
        observedAt: now,
      }),
    ).resolves.toMatchObject({
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
        evidence: { source: "probe", observedAt: now },
      },
      status: { outcome: "known", today: "not_checked" },
    })

    const other = { ...account(), site_url: "https://other.example" }
    await expect(
      a6ApiProvider.detect?.({ account: other, observedAt: now }),
    ).resolves.toMatchObject({
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
    })
    await expect(
      a6ApiProvider.detect?.({ observedAt: now }),
    ).resolves.toMatchObject({
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
    })
    expect(protocol.fetchA6ApiFreeTokenStatus).toHaveBeenCalledTimes(1)
  })

  it.each(["solve", "reservation", "intent check", "retry"])(
    "stops before dispatch when %s crosses Beijing midnight",
    async (stage) => {
      const lifecycle = createAutoCheckinMutationLifecycle()
      const midnight = Date.parse("2026-12-27T16:00:00Z")
      vi.useFakeTimers({ now: midnight - 450, toFake: ["Date", "setTimeout"] })
      const reset = () => vi.setSystemTime(midnight)
      if (stage === "solve")
        protocol.solveA6ApiFreeTokenCaptcha.mockImplementationOnce(async () => {
          reset()
          return solution
        })
      if (stage === "reservation")
        lifecycle.reserveClaim = async () => {
          reset()
        }
      if (stage === "retry")
        protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
          async (request: ApiServiceRequest) => {
            request.observer?.onDispatch()
            request.observer?.onResponse()
            return { success: false, code: "captcha_invalid" }
          },
        )
      const pending = a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: lifecycle,
        statusProof: proof(),
        beforeRecoveredMutation: async () => {
          if (stage === "intent check") reset()
          return true
        },
      })
      await vi.advanceTimersByTimeAsync(900)
      const result = await pending
      expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(
        stage === "retry" ? 1 : 0,
      )
      expect(protocol.fetchA6ApiFreeTokenCaptcha).toHaveBeenCalledTimes(1)
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
    },
  )

  it.each([true, false])(
    "keeps the first next-day readback when the network then fails (success %s)",
    async (success) => {
      const readback = crossMidnightReceipt(success)
      const executed = await executeSelectedCheckIn({
        account: selectedAccount(),
        globalAutomaticExecutionEnabled: true,
        context: readContext,
      })
      expect(executed).toMatchObject({
        kind: "executed",
        siteDay: "2026-12-27",
        result: { status: "uncertain" },
        confirmation: {
          kind: "observed",
          status: {
            outcome: "known",
            today: "checked",
            evidence: { periodKey: "2026-12-28" },
          },
        },
      })
      expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(1)
      expect(readback).toHaveBeenCalledTimes(1)
    },
  )

  it.each([true, false])(
    "persists the next day's status separately from an uncertain claim (checked %s)",
    async (checked) => {
      const site = {
        ...selectedAccount(),
        configVersion: CURRENT_CONFIG_VERSION,
      }
      await accountConfigStore.mutate((config) => {
        config.accounts = [site]
        return { changed: true, result: undefined }
      })
      const readback = crossMidnightReceipt(true, checked)
      const { result } = await executeAccountCheckin(
        site,
        site.site_name,
        readContext.tempWindowRequestSource,
        readContext.protectionBypassExecution,
      )
      expect(result).toMatchObject({
        siteDay: "2026-12-27",
        status: "uncertain",
      })
      const saved = await accountQueries.getAccountById(site.id)
      expect(
        saved?.checkIn.methodKnowledge.methods[methodId]?.status,
      ).toMatchObject({
        outcome: "known",
        today: checked ? "checked" : "not_checked",
        evidence: { periodKey: "2026-12-28" },
      })
      expect(readback).toHaveBeenCalledTimes(1)
      expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(1)
    },
  )

  it("does not use an undated checked duplicate across a reset", async () => {
    protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.parse("2026-12-27T16:00:00Z"))
      protocol.fetchA6ApiFreeTokenStatus.mockResolvedValue(
        statusData({ checkedInToday: true, today: undefined }),
      )
      return { success: false, code: "already_checked_in" }
    })
    const result = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
      statusProof: proof(),
    })
    expect(result.status).toBe("uncertain")
  })

  it("auto-solves the slider captcha, submits once, and confirms with a fresh status read", async () => {
    const lifecycle = createAutoCheckinMutationLifecycle()
    const reserveClaim = vi.fn(async () => {})
    lifecycle.reserveClaim = reserveClaim
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))

    const result = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: lifecycle,
      statusProof: proof(),
    })

    expect(result).toMatchObject({
      status: "success",
      messageKey: "autoCheckin:providerFallback.checkinSuccessful",
      confirmation: {
        kind: "observed",
        status: {
          outcome: "known",
          today: "checked",
          evidence: { periodKey: "2026-12-27" },
        },
      },
    })
    expect(result).not.toHaveProperty("awards")
    expect(result).not.toHaveProperty("reward")
    expect(reserveClaim).toHaveBeenCalledWith({
      siteDay: "2026-12-27",
      startedAt: now,
      resetTimeZone: "Asia/Shanghai",
    })
    expect(lifecycle.admittedMutation).toEqual({
      startedAt: now,
      resetTimeZone: "Asia/Shanghai",
    })
    expect(lifecycle.admittedSiteDay).toBe("2026-12-27")
    expect(lifecycle.dispatched).toBe(true)
    expect(protocol.fetchA6ApiFreeTokenCaptcha).toHaveBeenCalledWith(
      expect.objectContaining({ observer: undefined }),
    )
    expect(protocol.solveA6ApiFreeTokenCaptcha).toHaveBeenCalledWith(challenge)
    const submitRequest = protocol.submitA6ApiFreeTokenCheckin.mock
      .calls[0]![0] as ApiServiceRequest
    expect(submitRequest.observer).toBe(lifecycle)
    expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledWith(
      expect.anything(),
      {
        captchaId: "a".repeat(32),
        captchaX: 137.4,
        captchaTrack: solution.captchaTrack,
      },
      Date.parse("2026-12-27T16:00:00Z"),
    )
  })

  it("retries once with a fresh captcha after a captcha rejection, then succeeds", async () => {
    vi.useFakeTimers({ now, toFake: ["Date", "setTimeout"] })
    const lifecycle = createAutoCheckinMutationLifecycle()
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.fetchA6ApiFreeTokenCaptcha
      .mockResolvedValueOnce({ ...challenge, captchaId: "a".repeat(32) })
      .mockResolvedValueOnce({ ...challenge, captchaId: "b".repeat(32) })
    protocol.submitA6ApiFreeTokenCheckin
      .mockImplementationOnce(async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        return {
          success: false,
          code: "captcha_invalid",
          message: "验证未通过，请重新拖动滑块",
          data: null,
        }
      })
      .mockImplementationOnce(async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        return { success: true, message: "", data: {} }
      })

    const pending = a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: lifecycle,
      statusProof: proof(),
    })
    await vi.advanceTimersByTimeAsync(900)
    const result = await pending

    expect(result).toMatchObject({
      status: "success",
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(2)
    expect(protocol.fetchA6ApiFreeTokenCaptcha).toHaveBeenCalledTimes(2)
    expect(protocol.solveA6ApiFreeTokenCaptcha).toHaveBeenCalledTimes(2)
    expect(
      protocol.submitA6ApiFreeTokenCheckin.mock.calls[1]![1],
    ).toMatchObject({
      captchaId: "b".repeat(32),
    })
  })

  it("fetches a captcha when the claim says verification is required despite the status flag", async () => {
    vi.useFakeTimers({ now, toFake: ["Date", "setTimeout"] })
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData({ captchaRequired: false }))
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.submitA6ApiFreeTokenCheckin
      .mockImplementationOnce(async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        return {
          success: false,
          code: "captcha_required",
          message: "请先完成滑块验证",
          data: null,
        }
      })
      .mockImplementationOnce(async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        return { success: true, message: "", data: {} }
      })

    const pending = a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
      statusProof: proof(),
    })
    await vi.advanceTimersByTimeAsync(900)
    await expect(pending).resolves.toMatchObject({
      status: "success",
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
    expect(protocol.fetchA6ApiFreeTokenCaptcha).toHaveBeenCalledTimes(1)
    expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(2)
    expect(protocol.submitA6ApiFreeTokenCheckin.mock.calls[1]![1]).toEqual({
      captchaId: "a".repeat(32),
      captchaX: 137.4,
      captchaTrack: solution.captchaTrack,
    })
  })

  it("falls back to the site check-in page when captcha solving fails", async () => {
    protocol.solveA6ApiFreeTokenCaptcha.mockResolvedValue(undefined)
    const result = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
      statusProof: proof(),
    })
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.checkinVerificationRequired",
      messageParams: { checkInUrl: "https://a6api.cc/#/free-token" },
    })
    expect(protocol.fetchA6ApiFreeTokenCaptcha).toHaveBeenCalledTimes(2)
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
    expect(protocol.fetchA6ApiFreeTokenStatus).toHaveBeenCalledTimes(1)
  })

  it("maps a captcha fetch authentication failure without manual guidance", async () => {
    protocol.fetchA6ApiFreeTokenCaptcha.mockRejectedValueOnce(
      new ApiError(
        "Unauthorized",
        401,
        "/api/free-token/checkin/captcha",
        API_ERROR_CODES.HTTP_401,
      ),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
  })

  it("gives localized guidance after a rate limit without echoing arbitrary server text", async () => {
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "captcha_too_frequent",
      message: "untrusted text",
    })
    const result = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      statusProof: proof(),
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
    })
    expect(result).toMatchObject({
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.checkinVerificationLimited",
      messageParams: {
        checkInUrl: "https://a6api.cc/#/free-token",
        cooldown: "",
      },
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledTimes(1)
  })

  it("keeps a retry delay in seconds independent of display language", async () => {
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "captcha_too_frequent",
      message: "等待 30 秒后再试",
    })
    const result = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      statusProof: proof(),
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
    })
    expect(result.messageParams).toEqual({
      checkInUrl: "https://a6api.cc/#/free-token",
      cooldown: "30",
      cooldownUnit: "second",
    })
  })

  it("maps locked captcha, already-checked, disabled, and rejected claim responses", async () => {
    protocol.fetchA6ApiFreeTokenCaptcha.mockRejectedValueOnce(
      new ApiError(
        "验证失败次数过多，请 10 分钟后再试",
        200,
        "/api/free-token/checkin/captcha",
        API_ERROR_CODES.BUSINESS_ERROR,
        "captcha_locked",
      ),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.checkinVerificationLimited",
      messageParams: {
        checkInUrl: "https://a6api.cc/#/free-token",
        cooldown: "10",
        cooldownUnit: "minute",
      },
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()

    protocol.fetchA6ApiFreeTokenCaptcha.mockResolvedValue(challenge)
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "already_checked_in",
      message: "今日已打卡",
      data: null,
    })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "already_checked",
      messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
      confirmation: { kind: "observed", status: { today: "checked" } },
    })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "checkin_disabled",
      message: "签到功能未启用",
      data: null,
    })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "method_disabled",
    })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin
      .mockResolvedValueOnce({
        success: false,
        code: "captcha_invalid",
        message: "验证未通过，请重新拖动滑块",
        data: null,
      })
      .mockResolvedValueOnce({
        success: false,
        code: "captcha_invalid",
        message: "验证未通过，请重新拖动滑块",
        data: null,
      })
    vi.useFakeTimers({ now, toFake: ["Date", "setTimeout"] })
    const pending = a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: createAutoCheckinMutationLifecycle(),
      statusProof: proof(),
    })
    await vi.advanceTimersByTimeAsync(900)
    await expect(pending).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.checkinVerificationRequired",
      rawMessage: "验证未通过，请重新拖动滑块",
      messageParams: { checkInUrl: "https://a6api.cc/#/free-token" },
    })
  })

  it("keeps a lost POST response uncertain and lets the shared executor confirm it by readback", async () => {
    const lifecycle = createAutoCheckinMutationLifecycle()
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
      async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      },
    )

    const direct = await a6ApiProvider.checkIn(account(), {
      ...readContext,
      mutationLifecycle: lifecycle,
      statusProof: proof(),
    })
    expect(direct).toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
    expect(lifecycle.dispatched).toBe(true)

    protocol.fetchA6ApiFreeTokenStatus
      .mockReset()
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.submitA6ApiFreeTokenCheckin
      .mockReset()
      .mockImplementationOnce(async (request: ApiServiceRequest) => {
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      })
    const executed = await executeSelectedCheckIn({
      account: selectedAccount(),
      globalAutomaticExecutionEnabled: true,
      context: readContext,
    })
    expect(executed).toMatchObject({
      kind: "executed",
      result: { status: "already_checked", reconciliation: "checked" },
    })
  })

  it("executes through shared admission without attributing unverified wallet credit", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    const executed = await executeSelectedCheckIn({
      account: selectedAccount(),
      globalAutomaticExecutionEnabled: true,
      context: readContext,
    })
    expect(executed).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
      },
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
    expect(executed).not.toHaveProperty("result.awards")
    expect(executed).not.toHaveProperty("result.reward")
    expect(
      protocol.fetchA6ApiFreeTokenStatus.mock.calls.every(
        ([request]) => (request as ApiServiceRequest).observer === undefined,
      ),
    ).toBe(true)
    expect(
      (
        protocol.submitA6ApiFreeTokenCheckin.mock
          .calls[0]![0] as ApiServiceRequest
      ).observer,
    ).toBeDefined()
  })

  it("does not submit when the authoritative proof is checked or disabled, or intent changes", async () => {
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof({ today: CHECK_IN_METHOD_TODAY_STATUSES.Checked }),
      }),
    ).resolves.toMatchObject({
      status: "already_checked",
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof({
          availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
        }),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "method_disabled",
    })
    expect(protocol.fetchA6ApiFreeTokenStatus).not.toHaveBeenCalled()
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()

    const lifecycle = createAutoCheckinMutationLifecycle()
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: lifecycle,
        statusProof: proof(),
        beforeRecoveredMutation: async () => false,
      }),
    ).resolves.toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
    expect(lifecycle.dispatched).toBe(false)
  })

  it("rechecks automatic check-in intent at POST dispatch", async () => {
    let checks = 0
    const beforeRecoveredMutation = vi.fn(async () => {
      checks += 1
      return checks === 1
    })
    const lifecycle = createAutoCheckinMutationLifecycle()
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
      async (request: ApiServiceRequest) => {
        await request.beforeDispatch?.()
        request.observer?.onDispatch()
        return { success: true, message: "", data: {} }
      },
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: lifecycle,
        beforeRecoveredMutation,
      }),
    ).resolves.toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(beforeRecoveredMutation).toHaveBeenCalledTimes(2)
    expect(lifecycle.dispatched).toBe(false)

    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
      async (request: ApiServiceRequest) => {
        await request.beforeDispatch?.()
        request.observer?.onDispatch()
        return { success: true, message: "", data: {} }
      },
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({ status: "success" })
  })

  it("maps authentication failures before dispatch and keeps pre-mutation read failures failed", async () => {
    protocol.fetchA6ApiFreeTokenStatus.mockRejectedValueOnce(
      new ApiError(
        "Unauthorized",
        undefined,
        "/api/free-token/checkin",
        API_ERROR_CODES.BUSINESS_ERROR,
        "dashboard_auth_user_id_missing",
      ),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()

    protocol.fetchA6ApiFreeTokenStatus.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({ status: "failed" })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
  })

  it("maps unauthorized POST responses without leaving an unconfirmed claim", async () => {
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new ApiError(
        "Unauthorized",
        401,
        "/api/free-token/checkin",
        API_ERROR_CODES.HTTP_401,
      ),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
  })

  it.each([
    { rewards: [{ id: 1, status: "issued", amount_quota: 1_000_000 }] },
    {
      rewards: [
        { id: 1, status: "issued", amount_quota: 500_000 },
        { id: 2, status: "pending", amount_quota: 100_000 },
        { id: 3, status: "issued", amount_quota: 0 },
      ],
      quota_per_unit: 500_000,
    },
    {},
    { id: 1, status: "issued", amount_quota: 500_000 },
    {
      rewards: [{ id: 1, status: "issued", amount_quota: 500_000 }],
      quota_per_unit: 0,
    },
  ])(
    "keeps receipt %# without assuming issued quota is wallet credit",
    async (data) => {
      protocol.fetchA6ApiFreeTokenStatus
        .mockResolvedValueOnce(statusData({ quotaPerUnit: 500_000 }))
        .mockResolvedValueOnce(statusData({ checkedInToday: true }))
      protocol.submitA6ApiFreeTokenCheckin.mockImplementationOnce(
        async (request: ApiServiceRequest) => {
          request.observer?.onDispatch()
          return { success: true, message: "", data }
        },
      )
      const result = await a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      })
      expect(result).toMatchObject({ status: "success", data })
      expect(result).not.toHaveProperty("awards")
      expect(result).not.toHaveProperty("reward")
    },
  )

  it("omits a captcha payload when the site does not require one", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData({ captchaRequired: false }))
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({ status: "success" })
    expect(protocol.fetchA6ApiFreeTokenCaptcha).not.toHaveBeenCalled()
    expect(protocol.solveA6ApiFreeTokenCaptcha).not.toHaveBeenCalled()
    expect(protocol.submitA6ApiFreeTokenCheckin).toHaveBeenCalledWith(
      expect.anything(),
      { captchaId: "", captchaX: 0, captchaTrack: [] },
      Date.parse("2026-12-27T16:00:00Z"),
    )
  })

  it("keeps a successful claim uncertain when readback is not yet checked", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: false }))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
  })

  it("ignores legacy account shapes without dispatching", async () => {
    await expect(
      a6ApiProvider.checkIn(
        { site_url: origin, account_info: { id: 17 } },
        readContext,
      ),
    ).resolves.toMatchObject({ status: "failed" })
    expect(protocol.fetchA6ApiFreeTokenStatus).not.toHaveBeenCalled()
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
  })

  it("reads status from a valid request-only context and ignores incomplete request contexts", async () => {
    const validRequest: ApiServiceRequest = {
      baseUrl: origin,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "17",
        accessToken: "fixture-token",
      },
      directRequestReason: "provider_protocol",
    }
    await expect(
      a6ApiProvider.getStatus?.({
        request: validRequest,
        observedAt: now,
      }),
    ).resolves.toMatchObject({ outcome: "known", today: "not_checked" })

    await expect(
      a6ApiProvider.getStatus?.({
        account: account(),
        observedAt: now,
        signal: new AbortController().signal,
      }),
    ).resolves.toMatchObject({ outcome: "known" })

    await expect(
      a6ApiProvider.getStatus?.({ observedAt: now }),
    ).resolves.toBeUndefined()

    for (const request of [
      {
        ...validRequest,
        baseUrl: "https://other.example",
      },
      {
        ...validRequest,
        auth: { ...validRequest.auth, userId: "" },
      },
      {
        ...validRequest,
        auth: { ...validRequest.auth, authType: AuthTypeEnum.Cookie },
      },
      {
        ...validRequest,
        auth: { ...validRequest.auth, accessToken: "   " },
      },
    ] satisfies ApiServiceRequest[]) {
      await expect(
        a6ApiProvider.getStatus?.({ request, observedAt: now }),
      ).resolves.toBeUndefined()
    }
  })

  it("maps permission, endpoint, and upstream rejection errors from the claim", async () => {
    const checkIn = () =>
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new ApiError(
        "Forbidden",
        403,
        "/api/free-token/checkin",
        API_ERROR_CODES.HTTP_403,
      ),
    )
    await expect(checkIn()).resolves.toMatchObject({
      status: "failed",
      reasonCode: "permission_denied",
    })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new ApiError(
        "Not found",
        404,
        "/api/free-token/checkin",
        API_ERROR_CODES.HTTP_OTHER,
      ),
    )
    await expect(checkIn()).resolves.toMatchObject({
      status: "failed",
      reasonCode: "endpoint_unavailable",
      messageKey: "autoCheckin:providerFallback.endpointNotSupported",
      rawMessage: "Not found",
    })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new ApiError(
        "",
        405,
        "/api/free-token/checkin",
        API_ERROR_CODES.HTTP_OTHER,
      ),
    )
    await expect(checkIn()).resolves.toMatchObject({
      status: "failed",
      reasonCode: "endpoint_unavailable",
      rawMessage: undefined,
    })
  })

  it("reads an authoritative status when no current proof is provided", async () => {
    const staleProof = proof({
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: Date.parse("2026-12-25T00:00:00.000Z"),
        periodKey: "2026-12-25",
      },
    })
    for (const statusProof of [undefined, staleProof]) {
      protocol.fetchA6ApiFreeTokenStatus
        .mockResolvedValueOnce(statusData())
        .mockResolvedValueOnce(statusData())
        .mockResolvedValueOnce(statusData({ checkedInToday: true }))
      await expect(
        a6ApiProvider.checkIn(account(), {
          ...readContext,
          statusProof,
          mutationLifecycle: createAutoCheckinMutationLifecycle(),
        }),
      ).resolves.toMatchObject({ status: "success" })
      expect(protocol.fetchA6ApiFreeTokenStatus).toHaveBeenCalledTimes(3)
      protocol.fetchA6ApiFreeTokenStatus.mockReset()
    }
  })

  it("guides to the site when captcha decoding throws", async () => {
    protocol.solveA6ApiFreeTokenCaptcha.mockRejectedValueOnce(
      new Error("decode failed"),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      rawMessage: "decode failed",
    })

    protocol.solveA6ApiFreeTokenCaptcha.mockRejectedValueOnce("decode failed")
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      rawMessage: undefined,
    })
  })

  it("classifies captcha fetch errors from plain objects and unknown values", async () => {
    protocol.fetchA6ApiFreeTokenCaptcha.mockRejectedValueOnce({
      upstreamCode: "captcha_locked",
    })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageKey: "autoCheckin:providerFallback.checkinVerificationLimited",
      rawMessage: undefined,
    })

    protocol.fetchA6ApiFreeTokenCaptcha.mockRejectedValueOnce("boom")
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({ status: "failed" })
  })

  it("keeps a claim uncertain when the reservation fails", async () => {
    const lifecycle = createAutoCheckinMutationLifecycle()
    lifecycle.reserveClaim = vi.fn().mockRejectedValue(new Error("locked"))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: lifecycle,
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
    expect(protocol.submitA6ApiFreeTokenCheckin).not.toHaveBeenCalled()
  })

  it.each([null, "ok", { success: "yes" }])(
    "keeps an invalid claim response uncertain (%#)",
    async (response) => {
      protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
      protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce(response)
      await expect(
        a6ApiProvider.checkIn(account(), {
          ...readContext,
          statusProof: proof(),
          mutationLifecycle: createAutoCheckinMutationLifecycle(),
        }),
      ).resolves.toMatchObject({
        status: "uncertain",
        reasonCode: "checkin_unconfirmed",
      })
    },
  )

  it("maps an unauthorized claim response without leaving an unconfirmed claim", async () => {
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "dashboard_auth_user_id_missing",
      message: "Unauthorized",
      data: { reason: "user" },
    })
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
      rawMessage: "Unauthorized",
      data: { reason: "user" },
    })
  })

  it.each(["captcha_unavailable", "checkin_failed"])(
    "maps %s claim responses as upstream errors",
    async (code) => {
      protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
      protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
        success: false,
        code,
        message: "site error",
        data: { code },
      })
      await expect(
        a6ApiProvider.checkIn(account(), {
          ...readContext,
          statusProof: proof(),
          mutationLifecycle: createAutoCheckinMutationLifecycle(),
        }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "upstream_error",
        rawMessage: "site error",
        data: { code },
      })
    },
  )

  it("classifies an unrecognized claim refusal with and without server text", async () => {
    const checkIn = () =>
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "unexpected_code",
      message: "",
      data: null,
    })
    await expect(checkIn()).resolves.toMatchObject({
      status: "failed",
      reasonCode: "upstream_rejected",
      rawMessage: undefined,
      messageKey: "autoCheckin:providerFallback.checkinFailed",
    })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "unexpected_code",
      message: "  try later  ",
      data: null,
    })
    await expect(checkIn()).resolves.toMatchObject({
      status: "failed",
      reasonCode: "upstream_rejected",
      rawMessage: "try later",
      messageKey: undefined,
    })
  })

  it("completes a claim without mutation lifecycle and classifies pre-dispatch failures", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ checkedInToday: true }))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({ status: "success" })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new TypeError("offline"),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({ status: "failed" })

    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockRejectedValueOnce(
      new TypeError("offline"),
    )
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
  })

  it("keeps a claim uncertain when the readback status is unavailable", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockResolvedValueOnce(statusData({ today: "2026-12-26" }))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
  })

  it("keeps a claim uncertain when the readback request rejects", async () => {
    protocol.fetchA6ApiFreeTokenStatus
      .mockResolvedValueOnce(statusData())
      .mockRejectedValueOnce(new TypeError("offline"))
    await expect(
      a6ApiProvider.checkIn(account(), {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
  })

  it("fails without dispatching when account credentials are missing", async () => {
    const missingToken = account()
    missingToken.account_info.access_token = ""
    await expect(
      a6ApiProvider.checkIn(missingToken, {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "credentials_missing",
    })
    expect(protocol.fetchA6ApiFreeTokenStatus).not.toHaveBeenCalled()
  })

  it("falls back to the A6API check-in page when the account site type has no check-in route", async () => {
    const routed = { ...account(), site_type: SITE_TYPES.KRILL }
    protocol.fetchA6ApiFreeTokenStatus.mockResolvedValueOnce(statusData())
    protocol.submitA6ApiFreeTokenCheckin.mockResolvedValueOnce({
      success: false,
      code: "captcha_too_frequent",
      message: "等待 30 秒后再试",
    })
    await expect(
      a6ApiProvider.checkIn(routed, {
        ...readContext,
        statusProof: proof(),
        mutationLifecycle: createAutoCheckinMutationLifecycle(),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "manual_verification_required",
      messageParams: {
        checkInUrl: "https://a6api.cc/#/free-token",
        cooldown: "30",
        cooldownUnit: "second",
      },
    })
  })
})
