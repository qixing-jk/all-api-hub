import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import { recoverSub2ApiBrowserAuth } from "~/services/apiService/sub2api/auth/browserAuth"
import { refreshSub2ApiTokens } from "~/services/apiService/sub2api/auth/tokenRefresh"
import { performAiRouterDailyCheckIn } from "~/services/apiService/sub2api/checkin/aiRouterCheckIn"
import { performApiKeyCasaDailyCheckIn } from "~/services/apiService/sub2api/checkin/apiKeyCasaCheckIn"
import { performBaiApiCheckIn } from "~/services/apiService/sub2api/checkin/baiApiCheckIn"
import { performClawhudDailyCheckIn } from "~/services/apiService/sub2api/checkin/clawhudCheckIn"
import { performDaiguaDailyCheckIn } from "~/services/apiService/sub2api/checkin/daiguaCheckIn"
import { performDenxioDailyCheckIn } from "~/services/apiService/sub2api/checkin/denxioCheckIn"
import { performFreeApiDailyCheckIn } from "~/services/apiService/sub2api/checkin/freeApiCheckIn"
import { performGeniusProgrammerDailyCheckIn } from "~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn"
import { performHiyoDailyCheckIn } from "~/services/apiService/sub2api/checkin/hiyoCheckIn"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import { claimOpenMindsDaily } from "~/services/apiService/sub2api/checkin/openMindsCheckIn"
import { performSub2ApiProDailyCheckIn } from "~/services/apiService/sub2api/checkin/proCheckInExecution"
import { performSidruneDailyCheckIn } from "~/services/apiService/sub2api/checkin/sidruneCheckIn"
import { performToolcodeDailyCheckIn } from "~/services/apiService/sub2api/checkin/toolcodeCheckIn"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { performXiaobaiCodeDailyCheckIn } from "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { CHECK_IN_CONFIRMATION_KINDS } from "~/services/checkin/autoCheckin/confirmation"
import { aiRouterProvider } from "~/services/checkin/autoCheckin/providers/aiRouter"
import { baiApiProvider } from "~/services/checkin/autoCheckin/providers/baiApi"
import { clawhudProvider } from "~/services/checkin/autoCheckin/providers/clawhud"
import { daiguaProvider } from "~/services/checkin/autoCheckin/providers/daigua"
import { denxioProvider } from "~/services/checkin/autoCheckin/providers/denxio"
import { freeApiProvider } from "~/services/checkin/autoCheckin/providers/freeApi"
import { geniusProgrammerProvider } from "~/services/checkin/autoCheckin/providers/geniusProgrammer"
import { hiyoProvider } from "~/services/checkin/autoCheckin/providers/hiyo"
import { sidruneProvider } from "~/services/checkin/autoCheckin/providers/sidrune"
import { sub2apiProProvider } from "~/services/checkin/autoCheckin/providers/sub2apiPro"
import { mapSub2ApiCheckInMutationError } from "~/services/checkin/autoCheckin/providers/sub2apiShared"
import { toolcodeProvider } from "~/services/checkin/autoCheckin/providers/toolcode"
import { xiaobaiCodeProvider } from "~/services/checkin/autoCheckin/providers/xiaobaiCode"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

import { expiredCheckInJwt } from "./jwtFixture"

vi.mock(
  "~/services/apiService/sub2api/auth/browserAuth",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/auth/browserAuth")
    >()),
    recoverSub2ApiBrowserAuth: vi.fn(),
  }),
)
vi.mock(
  "~/services/apiService/sub2api/auth/tokenRefresh",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/auth/tokenRefresh")
    >()),
    refreshSub2ApiTokens: vi.fn(),
  }),
)
vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))
vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  createAccountApiRequestFromStoredAccount: () => ({ request }),
}))

const request: ApiServiceRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://relay.example",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "expired",
    userId: "42",
  },
}
const response = (
  data: unknown,
  status = 200,
): ApiTransportResponse<unknown> => ({
  ok: status === 200,
  status,
  headers: {},
  body:
    status === 401 ? expiredCheckInJwt : { code: 0, message: "success", data },
})
const cases = [
  {
    name: "AI-ROUTER",
    perform: performAiRouterDailyCheckIn,
    provider: aiRouterProvider,
    status: (checked: boolean) => ({
      enabled: true,
      checked_today: checked,
      reward_amount: 0.1,
    }),
    award: { checked_today: true, reward_amount: 0.1 },
    text: true,
  },
  {
    name: "小白Code",
    perform: performXiaobaiCodeDailyCheckIn,
    provider: xiaobaiCodeProvider,
    status: (checked: boolean) => ({
      config: { enabled: true },
      signedToday: checked,
    }),
    award: { alreadyChecked: false, record: { reward_amount: 0.1 } },
    text: true,
    xiaobai: true,
  },
  {
    name: "toolcode",
    perform: performToolcodeDailyCheckIn,
    provider: toolcodeProvider,
    status: (checked: boolean) => ({
      checkin_enabled: true,
      checked_in_today: checked,
      can_checkin: !checked,
    }),
    award: { checked_in_today: true, points_reward: 1, reward_amount: 0.1 },
  },
  {
    name: "sidrune",
    perform: performSidruneDailyCheckIn,
    provider: sidruneProvider,
    status: (checked: boolean) => ({
      enabled: true,
      eligible: true,
      checked_in_today: checked,
    }),
    award: { reward_amount: 0.1, milestone_bonus: 0, streak_day: 1 },
  },
  {
    name: "hiyo",
    perform: performHiyoDailyCheckIn,
    provider: hiyoProvider,
    status: (checked: boolean) => ({
      enabled: true,
      daily_claimed: checked,
      daily_available: true,
      can_claim: true,
      tokens_met: true,
    }),
    award: {
      type: "daily",
      amount: 0.1,
      status: {
        enabled: true,
        daily_claimed: true,
        daily_available: true,
        can_claim: true,
        tokens_met: true,
      },
    },
  },
  {
    name: "daigua",
    perform: performDaiguaDailyCheckIn,
    provider: daiguaProvider,
    status: (checked: boolean) => ({
      enabled: true,
      can_checkin: !checked,
      luck_enabled: false,
    }),
    award: { checkin_type: "normal", reward_amount: 0.1 },
  },
  {
    name: "geniusProgrammer",
    perform: performGeniusProgrammerDailyCheckIn,
    provider: geniusProgrammerProvider,
    status: (checked: boolean) => ({
      enabled: true,
      today_checked_in: checked,
    }),
    award: { new_reward: true, reward_amount: 0.1 },
  },
  {
    name: "clawhud",
    perform: performClawhudDailyCheckIn,
    provider: clawhudProvider,
    status: (checked: boolean) => ({
      enabled: true,
      checked_in_today: checked,
    }),
    award: { checked_in_today: true, today_amount: 0.1 },
  },
  {
    name: "柏 API",
    perform: performBaiApiCheckIn,
    provider: baiApiProvider,
    status: (checked: boolean) => ({
      checked_today: checked,
      checkin_date: "2026-11-03",
    }),
    award: { checkin_date: "2026-11-03", cash_amount_usd: 0.1 },
  },
  {
    name: "FreeAPI",
    perform: performFreeApiDailyCheckIn,
    provider: freeApiProvider,
    status: (checked: boolean) => ({
      enabled: true,
      checked_in_today: checked,
      reward_today: 0.1,
    }),
    award: { amount: 0.1 },
  },
]

describe.each(cases)(
  "$name unauthorized check-in recovery",
  ({ perform, provider, status, award, ...format }) => {
    const reply = (data: unknown, status = 200) => {
      const result = response(data, status)
      if ("text" in format)
        result.body = JSON.stringify(
          "xiaobai" in format
            ? status === 401
              ? {
                  ok: false,
                  code: "LOGIN_REQUIRED",
                  message: "请先登录后再签到",
                }
              : { ok: true, data }
            : result.body,
        )
      return result
    }
    beforeEach(() => {
      vi.mocked(fetchApiResponse).mockReset()
      vi.mocked(recoverSub2ApiBrowserAuth).mockReset().mockResolvedValue({
        accessToken: "recovered",
        userId: "42",
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      })
    })
    afterEach(() => vi.useRealTimers())

    it("rechecks with recovered credentials and stops when today is already checked", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(true)))
      await expect(perform(request)).rejects.toMatchObject({
        reason: SUB2API_CHECK_IN_RECOVERY_REASONS.AlreadyChecked,
      })
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, options]) => options.options?.method),
      ).toEqual(["POST", "GET"])
      expect(
        vi.mocked(fetchApiResponse).mock.calls[1]?.[0].auth?.accessToken,
      ).toBe("recovered")
    })

    it("retries one POST only after a recovered GET confirms daily eligibility", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(award))
      await expect(perform(request)).resolves.toBeDefined()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, options]) => options.options?.method),
      ).toEqual(["POST", "GET", "POST"])
      expect(
        vi.mocked(fetchApiResponse).mock.calls[2]?.[0].auth?.accessToken,
      ).toBe("recovered")
    })

    it("blocks replay when recovered status cannot be read", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockRejectedValueOnce(new Error("offline"))
      await expect(perform(request)).rejects.toMatchObject({
        reason: SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })

    it("blocks replay when recovered status is malformed", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply({}))
      await expect(perform(request)).rejects.toMatchObject({
        reason: SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })

    it("does not recover a second unauthorized mutation", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(null, 401))
      await expect(perform(request)).rejects.toMatchObject({ statusCode: 401 })
      expect(fetchApiResponse).toHaveBeenCalledTimes(3)
      expect(recoverSub2ApiBrowserAuth).toHaveBeenCalledOnce()
    })

    it("rechecks current account intent before a recovered POST", async () => {
      const beforeRecoveredMutation = vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValue(false)
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(false)))
      await expect(
        perform(request, { beforeRecoveredMutation }),
      ).rejects.toMatchObject({
        reason: SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
      })
      expect(beforeRecoveredMutation).toHaveBeenCalledTimes(2)
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })

    it("does not replay a lost mutation response or recover authentication", async () => {
      const lost = new Error("response lost")
      vi.mocked(fetchApiResponse).mockRejectedValueOnce(lost)
      await expect(perform(request)).rejects.toBe(lost)
      expect(fetchApiResponse).toHaveBeenCalledOnce()
      expect(recoverSub2ApiBrowserAuth).not.toHaveBeenCalled()
    })
    const account = buildSiteAccount({
      site_url: request.baseUrl,
      site_type: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        ...buildSiteAccount().account_info,
        id: "42",
        access_token: "expired",
      },
    })
    const context = () => ({
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
      statusProof: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
          observedAt: Date.now(),
        },
      },
    })
    it("does not start another credential recovery on a POST after successful admission", async () => {
      const execution = context()
      const operation = provider.forExecution!(execution)
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(award))

      const proof = await operation.getAuthenticatedStatus({
        account,
        observedAt: Date.now(),
      })
      expect(proof).toMatchObject({
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      })
      const result = await operation.checkIn(account, {
        ...execution,
        statusProof:
          proof?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known
            ? proof
            : undefined,
      })
      expect(result.status).toBe("failed")
      expect(recoverSub2ApiBrowserAuth).not.toHaveBeenCalled()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, fetch]) => fetch.options?.method),
      ).toEqual(["GET", "POST"])
    })

    it("keeps the outcome uncertain without replaying an unrecognized HTTP 401 object", async () => {
      const lifecycle = {
        dispatched: false,
        responseReceived: false,
        onDispatch() {
          this.dispatched = true
        },
        onResponse() {
          this.responseReceived = true
        },
        onPreHandlerUnauthorized: vi.fn(),
      }
      vi.mocked(fetchApiResponse)
        .mockImplementationOnce(async (pending) => {
          pending.observer?.onDispatch()
          pending.observer?.onResponse()
          return { ...reply(null, 401), body: "text" in format ? "{}" : {} }
        })
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(award))
      await expect(
        provider.checkIn(account, {
          ...context(),
          mutationLifecycle: lifecycle,
        }),
      ).resolves.toMatchObject({
        status: "uncertain",
        reasonCode: "status_unavailable",
      })
      expect(fetchApiResponse).toHaveBeenCalledOnce()
      expect(lifecycle.onPreHandlerUnauthorized).not.toHaveBeenCalled()
      expect(recoverSub2ApiBrowserAuth).not.toHaveBeenCalled()
    })
    it("reports already checked without an invented reward after recovery", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(true)))
      const result = await provider.checkIn(account, context())
      expect(result).toMatchObject({ status: "already_checked" })
      expect(result.reward).toBeUndefined()
    })
    it("preserves the recovered GET as dated observation evidence", async () => {
      const observedAt = new Date(2026, 10, 15, 12).getTime()
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(observedAt)
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(true)))
      const result = await provider.checkIn(account, context())
      expect(result.confirmation).toMatchObject({
        kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
        accountId: account.id,
        userId: "42",
        observedAt,
        status: { today: CHECK_IN_METHOD_TODAY_STATUSES.Checked },
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })
    it("rereads a recovered GET that crosses midnight before replaying", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 15, 23, 59, 59))
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockImplementationOnce(async () => {
          vi.setSystemTime(new Date(2026, 10, 16, 0, 0, 1))
          return reply(status(true))
        })
        .mockResolvedValueOnce(reply(status(false)))
        .mockResolvedValueOnce(reply(award))
      const result = await provider.checkIn(account, context())
      expect(result.status).toBe("success")
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, o]) => o.options?.method),
      ).toEqual(["POST", "GET", "GET", "POST"])
    })
    it("blocks replay after two recovered reads cross their respective day boundaries", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 15, 23, 59, 59))
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockImplementationOnce(async () => {
          vi.setSystemTime(new Date(2026, 10, 16, 0, 0, 1))
          return reply(status(true))
        })
        .mockImplementationOnce(async () => {
          vi.setSystemTime(new Date(2026, 10, 17, 0, 0, 1))
          return reply(status(false))
        })
      const result = await provider.checkIn(account, context())
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.map(([, o]) => o.options?.method),
      ).toEqual(["POST", "GET", "GET"])
    })
    it("stops recovered submission when current account intent changed", async () => {
      const beforeRecoveredMutation = vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValue(false)
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockResolvedValueOnce(reply(status(false)))
      await expect(
        provider.checkIn(account, { ...context(), beforeRecoveredMutation }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "account_unavailable",
      })
      expect(beforeRecoveredMutation).toHaveBeenCalledTimes(2)
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })

    it("reports an unreadable recovered status without mutation uncertainty", async () => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(reply(null, 401))
        .mockRejectedValueOnce(new Error("status offline"))
      await expect(provider.checkIn(account, context())).resolves.toMatchObject(
        { status: "failed", reasonCode: "status_unavailable" },
      )
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    })
  },
)

describe("OpenMinds mutation admission", () => {
  it.each([
    [true, 0, SUB2API_CHECK_IN_RECOVERY_REASONS.Disabled],
    [false, 2, SUB2API_CHECK_IN_RECOVERY_REASONS.Disabled],
    [true, 2, undefined],
  ] as const)(
    "rechecks eligibility when recovery is explicitly allowed (enabled %s, available %s)",
    async (enabled, available, reason) => {
      vi.mocked(recoverSub2ApiBrowserAuth).mockResolvedValue({
        accessToken: "recovered",
        userId: "42",
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      })
      const transport = vi
        .mocked(fetchApiResponse)
        .mockReset()
        .mockResolvedValueOnce(response(null, 401))
        .mockResolvedValueOnce({
          ...response(null),
          body: { enabled, available, claimed_today: false },
        })
        .mockResolvedValueOnce({
          ...response(null),
          body: { amount: available },
        })
      const result = claimOpenMindsDaily(request, {
        dispatchDeadlineAt: Date.now() + 60_000,
        allowAuthenticationRecovery: true,
      })
      if (reason) await expect(result).rejects.toMatchObject({ reason })
      else await expect(result).resolves.toBe("2")
      expect(
        transport.mock.calls.map(([, init]) => init.options?.method),
      ).toEqual(reason ? ["POST", "GET"] : ["POST", "GET", "POST"])
    },
  )

  it("does not trust a native login match with ambiguous grant data", async () => {
    vi.mocked(fetchApiResponse)
      .mockReset()
      .mockResolvedValueOnce({
        ...response(null, 401),
        body: { error: "Login required", amount: 10 },
      })
    await expect(
      postSub2ApiCheckIn(request, "/claim/api/daily", {
        isNativeLoginRejection: (body) => !!body.error,
      }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })
})

describe("FreeAPI mutation with unverified authentication rejection", () => {
  it.each([
    null,
    "unauthorized",
    [],
    { code: 0, message: "success", data: { amount: 1 } },
    { code: 401, message: "error" },
    { code: "CHECKIN_FAILED", message: "error", reason: "TOKEN_EXPIRED" },
    { code: "TOKEN_EXPIRED" },
    { ...expiredCheckInJwt, data: { amount: 1 } },
    { ...expiredCheckInJwt, success: true },
    { ...expiredCheckInJwt, ok: true },
    { ...expiredCheckInJwt, reason: "ALREADY_CHECKED" },
    { ...expiredCheckInJwt, reward_amount: 1 },
    { code: "SESSION_BINDING_MISMATCH", reward_amount: 1 },
    new ApiError("HTTP 401", 401, undefined, API_ERROR_CODES.HTTP_401),
  ])("leaves the POST dispatched for reconciliation for %j", async (body) => {
    const onPreHandlerUnauthorized = vi.fn()
    vi.mocked(recoverSub2ApiBrowserAuth).mockClear()
    const transport = vi.mocked(fetchApiResponse).mockReset()
    if (body instanceof ApiError) transport.mockRejectedValueOnce(body)
    else transport.mockResolvedValueOnce({ ...response(null, 401), body })

    await expect(
      performFreeApiDailyCheckIn({
        ...request,
        observer: {
          onDispatch: vi.fn(),
          onResponse: vi.fn(),
          onPreHandlerUnauthorized,
        },
      }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
    expect(transport).toHaveBeenCalledOnce()
    expect(onPreHandlerUnauthorized).not.toHaveBeenCalled()
    expect(recoverSub2ApiBrowserAuth).not.toHaveBeenCalled()
  })
})

it.each([
  ["Casa", performApiKeyCasaDailyCheckIn],
  ["Sub2API Pro", performSub2ApiProDailyCheckIn],
  ["Denxio begin", performDenxioDailyCheckIn],
] as const)(
  "keeps a %s POST dispatched after an unrecognized HTTP 401",
  async (_, perform) => {
    const onPreHandlerUnauthorized = vi.fn()
    vi.mocked(recoverSub2ApiBrowserAuth).mockClear()
    vi.mocked(fetchApiResponse)
      .mockReset()
      .mockResolvedValueOnce({ ...response(null, 401), body: {} })
    await expect(
      perform({
        ...request,
        observer: {
          onDispatch: vi.fn(),
          onResponse: vi.fn(),
          onPreHandlerUnauthorized,
        },
      }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
    expect(fetchApiResponse).toHaveBeenCalledOnce()
    expect(onPreHandlerUnauthorized).not.toHaveBeenCalled()
    expect(recoverSub2ApiBrowserAuth).not.toHaveBeenCalled()
  },
)

describe("pre-POST authentication admission", () => {
  it.each(["missing", "expiring"])(
    "blocks the first POST after %s token refresh changes intent",
    async (kind) => {
      let permitted = true
      vi.mocked(fetchApiResponse)
        .mockReset()
        .mockResolvedValue(response({ cash_amount_usd: 0.1 }))
      vi.mocked(refreshSub2ApiTokens).mockImplementationOnce(async () => {
        permitted = false
        return {
          accessToken: "fresh",
          refreshToken: "rotated",
          tokenExpiresAt: Date.now() + 3600000,
        }
      })
      await expect(
        performBaiApiCheckIn(
          {
            ...request,
            auth: {
              ...request.auth,
              accessToken: kind === "missing" ? "" : "expiring",
              refreshToken: "refresh",
              tokenExpiresAt: Date.now() + 1000,
            },
          },
          { beforeRecoveredMutation: async () => permitted },
        ),
      ).rejects.toMatchObject({ reason: "precondition_failed" })
      expect(fetchApiResponse).not.toHaveBeenCalled()
    },
  )
})

describe.each([
  { name: "Pro", perform: performSub2ApiProDailyCheckIn },
  { name: "Denxio", perform: performDenxioDailyCheckIn },
])("$name pre-POST authentication admission", ({ perform }) => {
  it.each(["missing", "expiring"])(
    "blocks the first POST after %s token refresh changes intent",
    async (kind) => {
      let permitted = true
      vi.mocked(fetchApiResponse).mockReset().mockResolvedValue(response({}))
      vi.mocked(refreshSub2ApiTokens).mockImplementationOnce(async () => {
        permitted = false
        return {
          accessToken: "fresh",
          refreshToken: "rotated",
          tokenExpiresAt: Date.now() + 3600000,
        }
      })
      await expect(
        perform(
          {
            ...request,
            auth: {
              ...request.auth,
              accessToken: kind === "missing" ? "" : "expiring",
              refreshToken: "refresh",
              tokenExpiresAt: Date.now() + 1000,
            },
          },
          { beforeRecoveredMutation: async () => permitted },
        ),
      ).resolves.toEqual({ kind: "recovery_precondition_failed" })
      expect(fetchApiResponse).not.toHaveBeenCalled()
    },
  )
})

describe("recovery outcome mapping", () => {
  afterEach(() => vi.useRealTimers())
  it.each([
    {
      provider: baiApiProvider,
      dto: { cash_amount_usd: 0.1, checkin_date: "invalid" },
    },
    {
      provider: baiApiProvider,
      dto: { cash_amount_usd: 0.1, checkin_date: "2026-02-31" },
    },
    {
      provider: baiApiProvider,
      dto: { cash_amount_usd: 0.1, checkin_date: "2026-02-02" },
    },
    {
      provider: sub2apiProProvider,
      dto: {
        message: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
        reward_amount: 0.1,
        new_balance: 1,
        checked_in_at: "invalid",
      },
    },
    {
      provider: sub2apiProProvider,
      dto: {
        message: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
        reward_amount: 0.1,
        new_balance: 1,
        checked_in_at: "2026-02-31T12:00:00Z",
      },
    },
    {
      provider: sub2apiProProvider,
      dto: {
        message: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
        reward_amount: 0.1,
        new_balance: 1,
        checked_in_at: "2026-02-02T12:00:00Z",
      },
    },
  ])(
    "keeps the actual grant when its optional date cannot establish completion",
    async ({ provider, dto }) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 1, 1, 12))
      vi.mocked(fetchApiResponse)
        .mockReset()
        .mockResolvedValueOnce(response(dto))
      const result = await provider.checkIn(buildSiteAccount(), {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: Date.now(),
          },
        },
      })
      expect(result).toMatchObject({
        status: "success",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "0.1" },
          },
        ],
        confirmation: {
          kind: CHECK_IN_CONFIRMATION_KINDS.Response,
          observedAt: Date.now(),
        },
      })
      expect(result.confirmation && "completedAt" in result.confirmation).toBe(
        false,
      )
      expect(fetchApiResponse).toHaveBeenCalledOnce()
    },
  )
  it.each([
    {
      name: "Bai API",
      provider: baiApiProvider,
      dto: { checkin_date: "2026-01-31", cash_amount_usd: 0.1 },
      completedAt: new Date(2026, 1, 1).getTime() - 1,
    },
    {
      name: "Pro",
      provider: sub2apiProProvider,
      dto: {
        message: "applied",
        reward_amount: 0.1,
        new_balance: 1,
        checked_in_at: new Date(2026, 0, 31, 23, 59, 59).toISOString(),
      },
      completedAt: new Date(2026, 0, 31, 23, 59, 59).getTime(),
    },
    {
      name: "Clawhud",
      provider: clawhudProvider,
      dto: {
        checked_in_today: true,
        today_amount: 0.1,
        today: "2026-01-31",
        checked_in_at: new Date(2026, 0, 31, 23, 59, 59).toISOString(),
      },
      completedAt: new Date(2026, 0, 31, 23, 59, 59).getTime(),
    },
    {
      name: "AI-ROUTER",
      provider: aiRouterProvider,
      dto: {
        checked_today: true,
        reward_amount: 0.1,
        checkin_date: "2026-01-31",
      },
      completedAt: new Date(2026, 1, 1).getTime() - 1,
    },
  ])(
    "attributes the delayed $name POST grant to its protocol completion date",
    async ({ provider, dto, completedAt }) => {
      const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(startedAt)
      vi.mocked(fetchApiResponse)
        .mockReset()
        .mockImplementationOnce(async () => {
          vi.setSystemTime(startedAt + 2_000)
          const result = response(dto)
          if (provider === aiRouterProvider)
            result.body = JSON.stringify(result.body)
          return result
        })
      const account = buildSiteAccount({
        site_url: request.baseUrl,
        account_info: { ...buildSiteAccount().account_info, id: "42" },
      })
      const result = await provider.checkIn(account, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: startedAt,
          },
        },
      })
      expect(result).toMatchObject({
        status: "success",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "0.1" },
          },
        ],
        confirmation: {
          kind: CHECK_IN_CONFIRMATION_KINDS.Response,
          observedAt: startedAt + 2_000,
          completedAt,
        },
      })
      expect(fetchApiResponse).toHaveBeenCalledOnce()
    },
  )
  it.each([
    {
      name: "Pro",
      provider: sub2apiProProvider,
      dto: {
        enabled: true,
        checked_in_today: true,
        reward_min: 1,
        reward_max: 3,
      },
    },
    {
      name: "Denxio",
      provider: denxioProvider,
      dto: { config: { normal_checkin_enabled: true }, normal_done: true },
    },
  ])(
    "preserves $name recovered status evidence through its custom result",
    async ({ provider, dto }) => {
      const observedAt = new Date(2026, 10, 15, 12).getTime()
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(observedAt)
      vi.mocked(recoverSub2ApiBrowserAuth).mockResolvedValue({
        accessToken: "recovered",
        userId: "42",
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      })
      vi.mocked(fetchApiResponse)
        .mockReset()
        .mockResolvedValueOnce(response(null, 401))
        .mockResolvedValueOnce(response(dto))
      const account = buildSiteAccount({
        site_url: request.baseUrl,
        account_info: { ...buildSiteAccount().account_info, id: "42" },
      })
      const result = await provider.checkIn(account, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt,
          },
        },
      })
      expect(result.status).toBe("already_checked")
      expect(result.confirmation).toMatchObject({
        kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
        observedAt,
        userId: "42",
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(2)
    },
  )
  it("maps a disabled recovered method to a definite failure", () => {
    expect(
      mapSub2ApiCheckInMutationError(
        new Sub2ApiCheckInRecoveryBlockedError(
          SUB2API_CHECK_IN_RECOVERY_REASONS.Disabled,
        ),
        {
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          ),
        },
        buildSiteAccount(),
      ),
    ).toMatchObject({ status: "failed", reasonCode: "method_disabled" })
  })
  it("returns the native Pro already-checked result without a second POST", async () => {
    vi.mocked(recoverSub2ApiBrowserAuth).mockResolvedValue({
      accessToken: "recovered",
      userId: "42",
      source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
    })
    vi.mocked(fetchApiResponse)
      .mockReset()
      .mockResolvedValueOnce(response(null, 401))
      .mockResolvedValueOnce(
        response({
          enabled: true,
          checked_in_today: true,
          reward_min: 1,
          reward_max: 3,
        }),
      )
    await expect(performSub2ApiProDailyCheckIn(request)).resolves.toMatchObject(
      {
        kind: "already_checked",
        statusObservation: {
          observation: { enabled: true, checkedInToday: true },
          userId: "42",
          siteUrl: request.baseUrl,
        },
      },
    )
    expect(fetchApiResponse).toHaveBeenCalledTimes(2)
  })
})
