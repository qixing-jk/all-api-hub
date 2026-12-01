import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { ApiError } from "~/services/apiTransport/errors"
import { veloeraProvider } from "~/services/checkin/autoCheckin/providers/veloera"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const { mockFetchVeloeraCheckInSupport } = vi.hoisted(() => ({
  mockFetchVeloeraCheckInSupport: vi.fn(),
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: {
    data: vi.fn(),
    envelope: vi.fn(),
  },
}))

vi.mock("~/services/apiService/newApiFamily/variants/veloeraCheckIn", () => ({
  fetchSupportCheckIn: mockFetchVeloeraCheckInSupport,
}))

const mockAccount: SiteAccount = {
  id: "test-id",
  site_name: "Test",
  site_url: "https://test.com",
  site_type: SITE_TYPES.VELOERA,
  authType: AuthTypeEnum.AccessToken,
  exchange_rate: 7.0,
  notes: "",
  tagIds: [],
  disabled: false,
  excludeFromTotalBalance: false,
  excludeFromTodayIncome: false,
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
  last_sync_time: Date.now(),
  created_at: Date.now(),
  updated_at: Date.now(),
  user_updated_at: Date.now(),
}

const DEFAULT_PROVIDER_CONTEXT = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
} as const

const checkInForTest = (
  account: Parameters<typeof veloeraProvider.checkIn>[0],
  context: Parameters<
    typeof veloeraProvider.checkIn
  >[1] = DEFAULT_PROVIDER_CONTEXT,
) => veloeraProvider.checkIn(account, context)

describe("veloeraProvider", () => {
  it("confirms a checked account after a temporary check-in service outage", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message:
        "Check-in unavailable: service temporarily unavailable, please retry later",
      data: null,
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
      can_check_in: false,
    })
    await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
      status: "already_checked",
      messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
    })
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(1)
  })

  it("confirms a checked account after an authentication-service outage", async () => {
    vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
      success: false,
      message: "authentication service temporarily unavailable",
      data: null,
    })
    vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
      can_check_in: false,
    })
    await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
      status: "already_checked",
      messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
    })
    expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(1)
  })

  it("preserves a rejection when neither status read belongs to a stable day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 0, 31, 23, 59, 59))
    try {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "claim rejected",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data).mockImplementation(async () => {
        vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1_000)
        return { can_check_in: false }
      })
      await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
        status: "failed",
        reasonCode: "upstream_rejected",
        rawMessage: "claim rejected",
      })
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    } finally {
      vi.mocked(newApiFamilyRequests.data).mockReset()
      vi.useRealTimers()
    }
  })

  it("discards a checked readback delivered across month-end before settling a rejection", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      mockFetchVeloeraCheckInSupport.mockResolvedValue(true)
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        message: "claim rejected",
        data: null,
      })
      vi.mocked(newApiFamilyRequests.data)
        .mockImplementationOnce(async () => {
          await Promise.resolve()
          vi.setSystemTime(startedAt + 2_000)
          return { can_check_in: false }
        })
        .mockResolvedValueOnce({ can_check_in: true })
      await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
        status: "failed",
        reasonCode: "upstream_rejected",
      })
      expect(newApiFamilyRequests.data).toHaveBeenCalledTimes(2)
      expect(newApiFamilyRequests.envelope).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchVeloeraCheckInSupport.mockReset()
    mockFetchVeloeraCheckInSupport.mockResolvedValue(undefined)
  })

  describe("getReadiness", () => {
    it("returns ready for a valid account", () => {
      expect(veloeraProvider.getReadiness(mockAccount)).toEqual({ ready: true })
    })

    it("leaves automatic-execution intent to the Module", () => {
      const account = {
        ...mockAccount,
        checkIn: buildCheckInConfig(),
      }
      expect(veloeraProvider.getReadiness(account)).toEqual({ ready: true })
    })

    it("explains when saved credentials are missing", () => {
      const account = {
        ...mockAccount,
        account_info: { ...mockAccount.account_info, access_token: "" },
      }
      expect(veloeraProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "credentials_missing",
      })
    })

    it("defaults legacy accounts without auth type to access-token readiness", () => {
      const account = {
        ...mockAccount,
        authType: undefined,
        account_info: { ...mockAccount.account_info, access_token: "" },
      } as unknown as SiteAccount

      expect(veloeraProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "credentials_missing",
      })
    })

    it("allows cookie-auth accounts without an access token", () => {
      const account = {
        ...mockAccount,
        authType: AuthTypeEnum.Cookie,
        account_info: { ...mockAccount.account_info, access_token: "" },
      }

      expect(veloeraProvider.getReadiness(account)).toEqual({ ready: true })
    })
  })

  it("uses only the safe GET reader and rejects malformed status", async () => {
    vi.mocked(newApiFamilyRequests.data)
      .mockResolvedValueOnce({ can_check_in: true })
      .mockResolvedValueOnce({})

    await expect(
      veloeraProvider.detect!({ account: mockAccount, observedAt: 210 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: { outcome: "known", today: "not_checked" },
    })
    await expect(
      veloeraProvider.detect!({ account: mockAccount, observedAt: 211 }),
    ).resolves.toEqual({
      outcome: "unknown",
      reason: "invalid_response",
      attemptedAt: 211,
    })
    expect(
      vi.mocked(newApiFamilyRequests.data).mock.calls[0]?.[1],
    ).toMatchObject({
      endpoint: "/api/user/check_in_status",
    })
    expect(newApiFamilyRequests.envelope).not.toHaveBeenCalled()
  })

  it("uses the public Veloera capability flag before the per-user status", async () => {
    mockFetchVeloeraCheckInSupport.mockResolvedValueOnce(false)

    await expect(
      veloeraProvider.detect!({ account: mockAccount, observedAt: 212 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: { outcome: "known", availability: "disabled" },
    })
    expect(newApiFamilyRequests.data).not.toHaveBeenCalled()
  })

  it("propagates the discovery abort signal to the public support probe", async () => {
    const controller = new AbortController()
    mockFetchVeloeraCheckInSupport.mockResolvedValueOnce(false)

    await veloeraProvider.detect!({
      account: mockAccount,
      observedAt: 213,
      signal: controller.signal,
    })

    expect(mockFetchVeloeraCheckInSupport).toHaveBeenCalledWith(
      expect.any(Object),
      controller.signal,
    )
  })

  describe("checkIn", () => {
    it.each([
      ["permission denied", "permission_denied"],
      ["authentication required", "authentication_required"],
    ])(
      "preserves a definitive %s refusal despite checked readback",
      async (message, reasonCode) => {
        mockFetchVeloeraCheckInSupport.mockResolvedValue(true)
        vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
          success: false,
          message,
          data: null,
        })
        vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
          can_check_in: false,
        })
        await expect(checkInForTest(mockAccount)).resolves.toMatchObject({
          status: "failed",
          reasonCode,
          rawMessage: message,
          confirmation: { kind: "observed", status: { today: "checked" } },
        })
        expect(newApiFamilyRequests.envelope).toHaveBeenCalledOnce()
        expect(newApiFamilyRequests.data).toHaveBeenCalledOnce()
      },
    )

    it("propagates the popup source when the backend omits a message", async () => {
      const mutationLifecycle = createAutoCheckinMutationLifecycle()
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        data: { quota_awarded: 2 },
        message: "",
      })

      const result = await checkInForTest(mockAccount, {
        mutationLifecycle,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      })

      expect(result).toEqual({
        status: "success",
        rawMessage: undefined,
        messageKey: "autoCheckin:providerFallback.checkinSuccessful",
        data: { quota_awarded: 2 },
      })
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[0],
      ).toMatchObject({
        accountId: "test-id",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        observer: mutationLifecycle,
      })
    })

    it("reports the awarded quota as the check-in reward", async () => {
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        message: "签到成功",
        data: { quota: 500000 },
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

    it("returns success on successful check-in", async () => {
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        data: null,
        message: "Success",
      })

      const result = await checkInForTest(mockAccount)
      expect(result.status).toBe("success")
      expect(
        vi.mocked(newApiFamilyRequests.envelope).mock.calls[0]?.[0],
      ).toMatchObject({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      })
    })

    it("returns already_checked when already checked in", async () => {
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: true,
        data: null,
        message: "已签到",
      })

      const result = await checkInForTest(mockAccount)
      expect(result.status).toBe("already_checked")
    })

    it("returns the fallback failure key when the backend fails without a message", async () => {
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        data: { code: 500 },
        message: "",
      })

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "upstream_rejected",
        rawMessage: undefined,
        messageKey: "autoCheckin:providerFallback.checkinFailed",
        data: {
          success: false,
          data: { code: 500 },
          message: "",
        },
      })
    })

    it("uses status readback to recognize an already completed check-in", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockResolvedValueOnce({
        success: false,
        data: null,
        message: "Turnstile 校验失败，请刷新重试！",
      })
      mockFetchVeloeraCheckInSupport.mockResolvedValueOnce(true)
      vi.mocked(newApiFamilyRequests.data).mockResolvedValueOnce({
        can_check_in: false,
      })

      const result = await checkInForTest(mockAccount)
      expect(result).toMatchObject({
        status: "already_checked",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
      })
      expect(result.rawMessage).toBeUndefined()
      expect(result.reasonCode).toBeUndefined()
    })

    it("does not infer endpoint support from unrelated error text", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("Quota bucket 404 is unavailable"),
      )

      const result = await checkInForTest(mockAccount)

      expect(result).toEqual({
        status: "failed",
        reasonCode: "upstream_error",
        rawMessage: "Quota bucket 404 is unavailable",
        messageKey: undefined,
      })
    })

    it("maps a structured 404 response to endpoint-not-supported", async () => {
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new ApiError("Not found", 404, "/api/user/check_in"),
      )

      await expect(checkInForTest(mockAccount)).resolves.toEqual({
        status: "failed",
        messageKey: "autoCheckin:providerFallback.endpointNotSupported",
        reasonCode: "endpoint_unavailable",
      })
    })

    it("handles errors gracefully", async () => {
      const { newApiFamilyRequests } =
        await import("~/services/apiService/newApiFamily/request")
      vi.mocked(newApiFamilyRequests.envelope).mockRejectedValueOnce(
        new Error("Network error"),
      )

      const result = await checkInForTest(mockAccount)
      expect(result.status).toBe("failed")
    })
  })
})
