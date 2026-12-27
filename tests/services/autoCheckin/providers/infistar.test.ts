import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import {
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { infistarProvider as provider } from "~/services/checkin/autoCheckin/providers/infistar"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types/auth"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: { envelope: vi.fn() },
}))

const account = buildSiteAccount({
  site_type: SITE_TYPES.NEW_API,
  site_url: "https://infistar.cc",
})
const auth = {
  authType: AuthTypeEnum.AccessToken,
  userId: "1",
  accessToken: "refresh-fixture",
}
const refreshRequest = {
  baseUrl: account.site_url,
  auth,
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
}
const executionContext = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}
const observedAt = Date.parse("2026-12-25T16:01:00Z")
const evidence = {
  source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
  observedAt,
} as const
const claimableStatus = {
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  evidence,
} as const
const envelope = vi.mocked(newApiFamilyRequests.envelope)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(observedAt)
  onTestFinished(() => {
    vi.useRealTimers()
  })
  envelope.mockReset()
})

describe("Infistar Rewards Center", () => {
  it.each([
    { eligible: "false" },
    { eligible: true },
    { eligible: true, checked_today: 0 },
    { eligible: true, checked_today: false, budget_used_up: false },
    { eligible: true, checked_today: false, reward_blocked: false },
    { stats: { checked_in_today: true } },
  ])(
    "does not infer eligibility from incomplete or foreign data %j",
    async (data) => {
      envelope.mockResolvedValueOnce({ success: true, message: "", data })
      expect(await provider.detect({ account, observedAt })).toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
    },
  )

  it("does not trust an error envelope or turn a permission failure into eligibility", async () => {
    envelope.mockResolvedValueOnce({
      success: false,
      message: "",
      data: { eligible: false },
    })
    expect(await provider.getStatus({ account, observedAt })).toBeUndefined()
    envelope.mockRejectedValueOnce(new ApiError("Forbidden", 403))
    expect(await provider.detect({ account, observedAt })).toMatchObject({
      outcome: "unknown",
      reason: "permission_denied",
    })
  })

  it("does not probe other origins, missing credentials or cancelled reads", async () => {
    const abort = new AbortController()
    abort.abort()
    const missing = {
      ...account,
      account_info: { ...account.account_info, access_token: "" },
    }
    expect(provider.getReadiness(missing)).toEqual({
      ready: false,
      reason: "credentials_missing",
    })
    for (const context of [
      { account: missing },
      { account: { ...account, authType: AuthTypeEnum.None } },
      {
        request: {
          ...refreshRequest,
          auth: { ...auth, accessToken: "" },
        },
      },
      { account: { ...account, site_url: "https://infistar.ai" } },
      { account, signal: abort.signal },
      {
        account,
        request: { ...refreshRequest, baseUrl: "https://infistar.cc.example" },
      },
    ]) {
      expect(await provider.detect({ ...context, observedAt })).toMatchObject({
        outcome: "unknown",
      })
    }
    expect(envelope).not.toHaveBeenCalled()
  })

  it("discards a late response after cancellation", async () => {
    const controller = new AbortController()
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { eligible: false },
    })
    const pending = provider.getStatus({
      account,
      observedAt,
      signal: controller.signal,
    })
    controller.abort()
    expect(await pending).toBeUndefined()
    expect(envelope).toHaveBeenCalledTimes(1)
  })

  it("reads the saved refresh request without substituting a different session", async () => {
    const request = refreshRequest
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { eligible: true, checked_today: true },
    })
    expect(await provider.getStatus({ request, observedAt })).toMatchObject({
      today: "checked",
    })
    expect(envelope).toHaveBeenCalledWith(
      request,
      expect.objectContaining({ endpoint: "/api/user/rewards" }),
    )
  })

  // The field names and precedence come from the Rewards Center frontend.
  it.each([
    [true, true, true, "checked", "checked", "disabled"],
    [false, true, true, "not_checked", "blocked", "disabled"],
    [false, false, true, "not_checked", "exhausted", "disabled"],
    [false, false, false, "not_checked", "manual", "enabled"],
  ] as const)(
    "maps checked=%s, blocked=%s and exhausted=%s to %s (%s, %s)",
    async (
      checked_today,
      reward_blocked,
      budget_used_up,
      today,
      explanation,
      availability,
    ) => {
      envelope.mockResolvedValueOnce({
        success: true,
        message: "",
        data: { eligible: true, checked_today, reward_blocked, budget_used_up },
      })
      const status = await provider.getStatus({ account, observedAt })
      expect(status).toMatchObject({
        outcome: "known",
        today,
        availability,
      })
      if (explanation === "manual") {
        expect(status?.availabilityMessage).toBeUndefined()
      } else {
        expect(status?.availabilityMessage).toEqual({
          messageKey: `autoCheckin:methods.infistar.${explanation}`,
        })
      }
      expect(envelope).toHaveBeenCalledTimes(1)
    },
  )

  it("recognizes the first-payment condition without assuming today's status", async () => {
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { eligible: false },
    })
    const signal = new AbortController().signal
    expect(await provider.detect({ account, observedAt, signal })).toEqual({
      detection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt },
      },
      status: {
        outcome: "known",
        availability: "disabled",
        availabilityMessage: {
          messageKey: "autoCheckin:methods.infistar.paymentRequired",
        },
        evidence: { source: "probe", observedAt },
      },
    })
    expect(envelope).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        baseUrl: account.site_url,
        auth: expect.objectContaining({
          userId: "1",
          accessToken: "test-token",
        }),
      }),
      {
        endpoint: "/api/user/rewards",
        options: { method: "GET", cache: "no-store", signal },
      },
    )
  })

  it("does not submit a claim without a current Beijing-day observation", async () => {
    vi.setSystemTime(Date.parse("2026-12-26T16:00:00Z"))
    for (const statusProof of [undefined, claimableStatus]) {
      expect(
        await provider.checkIn(account, { ...executionContext, statusProof }),
      ).toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
    }
    expect(envelope).not.toHaveBeenCalled()
  })

  it("accepts a standalone claim without scheduler lifecycle callbacks", async () => {
    envelope.mockImplementationOnce(async (_, options) => {
      await options.beforeDispatch?.()
      return { success: true, message: "Claimed", data: undefined }
    })
    expect(
      await provider.checkIn(account, {
        ...executionContext,
        statusProof: claimableStatus,
      }),
    ).toMatchObject({ status: "success", rawMessage: "Claimed" })
  })

  it("claims the daily reward through the Rewards Center endpoint", async () => {
    envelope.mockResolvedValueOnce({
      success: true,
      message: "签到成功",
      data: { amount: 0.1, streak: 3, streak_bonus: 0.15 },
    })
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
    })
    expect(result).toMatchObject({
      status: "success",
      rawMessage: "签到成功",
      awards: [
        {
          id: "reward",
          amount: {
            status: "known",
            value: "0.1",
            source: {
              operation: "/api/user/rewards/checkin",
              inputs: ["data.amount"],
            },
          },
          asset: { kind: "currency", code: "CNY" },
          target: "wallet",
          fulfillment: "credited",
        },
        {
          id: "streak_bonus",
          amount: {
            status: "known",
            value: "0.15",
            source: {
              operation: "/api/user/rewards/checkin",
              inputs: ["data.streak_bonus"],
            },
          },
          asset: { kind: "currency", code: "CNY" },
          target: "wallet",
          fulfillment: "credited",
        },
      ],
      confirmation: {
        kind: "response",
        accountId: account.id,
        userId: String(account.account_info.id),
      },
    })
    expect(envelope).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ baseUrl: "https://infistar.cc" }),
      expect.objectContaining({
        endpoint: "/api/user/rewards/checkin",
        options: expect.objectContaining({
          method: "POST",
          dispatchDeadlineAt: Date.parse("2026-12-26T16:00:00Z"),
          body: "null",
          headers: { "Content-Type": "application/json" },
        }),
      }),
    )
  })

  it.each([
    [{ streak_bonus: 0.15 }, "streak_bonus", "0.15"],
    [{ amount: -1, streak_bonus: 0.15 }, "streak_bonus", "0.15"],
    [{ amount: 0.1, streak_bonus: 0 }, "reward", "0.1"],
    [{ amount: 0.1, streak_bonus: "0.15" }, "reward", "0.1"],
  ] as const)(
    "keeps only the independently reported positive amount for %j",
    async (data, id, value) => {
      envelope.mockResolvedValueOnce({ success: true, message: "", data })
      expect(
        await provider.checkIn(account, {
          ...executionContext,
          statusProof: claimableStatus,
        }),
      ).toMatchObject({
        status: "success",
        awards: [{ id, amount: { value } }],
      })
    },
  )

  it("confirms a claim without inventing an award when the amount is missing", async () => {
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { streak: 1 },
    })
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
    })
    expect(result).toMatchObject({
      status: "success",
      messageKey: "autoCheckin:providerFallback.checkinSuccessful",
    })
    expect((result as { awards?: unknown }).awards).toBeUndefined()
  })

  it("reports a message-only refusal without calling the endpoint twice", async () => {
    envelope.mockResolvedValueOnce({
      success: false,
      message: "充值过任意金额后即可每天签到",
      data: null,
    })
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
    })
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "upstream_rejected",
      rawMessage: "充值过任意金额后即可每天签到",
    })
    expect(envelope).toHaveBeenCalledTimes(1)
  })

  it("classifies an already-checked refusal as already checked", async () => {
    envelope.mockResolvedValueOnce({
      success: false,
      message: "今天已经签到过了",
      data: null,
    })
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
    })
    expect(result).toMatchObject({
      status: "already_checked",
      rawMessage: "今天已经签到过了",
    })
  })

  it.each([
    ["Access token already expired", "authentication_required"],
    [
      "The monthly reward budget has already been exhausted",
      "upstream_rejected",
    ],
    ["You already claimed a referral reward", "upstream_rejected"],
    ["You already checked in yesterday", "upstream_rejected"],
    ["昨日已签到", "upstream_rejected"],
  ])(
    "keeps unrelated refusals as failures on both paths: %s",
    async (message, reasonCode) => {
      envelope.mockResolvedValueOnce({ success: false, message, data: null })
      envelope.mockRejectedValueOnce(new ApiError(message, 400))
      const context = { ...executionContext, statusProof: claimableStatus }
      const refusal = await provider.checkIn(account, context)
      const error = await provider.checkIn(account, context)
      expect.soft(refusal).toMatchObject({
        status: "failed",
        reasonCode,
        rawMessage: message,
      })
      expect(error).toMatchObject({ status: "failed" })
    },
  )

  it("recognizes an explicit check-in duplicate in an API error", async () => {
    envelope.mockRejectedValueOnce(
      new ApiError("You have already checked in today.", 409),
    )
    expect(
      await provider.checkIn(account, {
        ...executionContext,
        statusProof: claimableStatus,
      }),
    ).toMatchObject({ status: "already_checked" })
  })

  it("does not post unless the authoritative status is claimable", async () => {
    expect(
      await provider.checkIn(account, {
        ...executionContext,
        statusProof: {
          ...claimableStatus,
          today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
        },
      }),
    ).toMatchObject({ status: "skipped", reasonCode: "already_checked_today" })
    expect(
      await provider.checkIn(account, {
        ...executionContext,
        statusProof: {
          ...claimableStatus,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
          availabilityMessage: {
            messageKey:
              CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
          },
        },
      }),
    ).toMatchObject({ status: "failed", reasonCode: "method_disabled" })
    expect(
      await provider.checkIn(
        { ...account, site_url: "https://infistar.ai" },
        { ...executionContext, statusProof: claimableStatus },
      ),
    ).toMatchObject({ status: "failed", reasonCode: "credentials_missing" })
    expect(envelope).not.toHaveBeenCalled()
  })

  it("stops if automatic execution is disabled during account revalidation", async () => {
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
      beforeRecoveredMutation: async () => false,
    })
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(envelope).not.toHaveBeenCalled()
  })

  it("maps an invalid access token to an authentication failure", async () => {
    envelope.mockRejectedValueOnce(
      new ApiError("Unauthorized, invalid access token", 401),
    )
    const result = await provider.checkIn(account, {
      ...executionContext,
      statusProof: claimableStatus,
    })
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
  })
})
