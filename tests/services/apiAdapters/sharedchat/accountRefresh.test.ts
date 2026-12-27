import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { SITE_TYPES } from "~/constants/siteType"
import { sharedChatAccountRefresh } from "~/services/apiAdapters/sharedchat/accountRefresh"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"

import { createCheckInConfig } from "../checkInFixtures"

const { mockFetchAccountData } = vi.hoisted(() => ({
  mockFetchAccountData: vi.fn(),
}))

vi.mock("~/services/apiService/sharedchat", () => ({
  fetchAccountData: mockFetchAccountData,
  fetchUserInfo: async () => ({ id: "sharedchat-user" }),
}))

const refreshRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://new.sharedchat.cc",
  accountId: "sharedchat-account",
  siteType: SITE_TYPES.SHAREDCHAT,
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "sharedchat-user",
    accessToken: "user-token",
    cookie: "session=abc",
  },
  checkIn: createCheckInConfig(SITE_TYPES.SHAREDCHAT, { matched: false }),
  includeTodayCashflow: true,
}

describe("sharedChatAccountRefresh", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("refreshes account data through the SharedChat quota endpoint adapter", async () => {
    const accountData = {
      quota: 9800,
      today_prompt_tokens: 0,
      today_completion_tokens: 4000,
      today_quota_consumption: 12.5,
      today_requests_count: 8,
      today_income: 0,
      usage: {
        scope: ACCOUNT_USAGE_SCOPES.CurrentPeriod,
        totalRequests: 8,
        totalTokens: 4000,
        totalCost: 12.5,
      },
      checkIn: createCheckInConfig(SITE_TYPES.SHAREDCHAT, { matched: false }),
    }
    mockFetchAccountData.mockResolvedValueOnce(accountData)

    await expect(
      sharedChatAccountRefresh.refreshAccount(refreshRequest),
    ).resolves.toEqual({
      success: true,
      data: accountData,
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "account:healthStatus.normal",
      },
    })

    expect(mockFetchAccountData).toHaveBeenCalledWith({
      ...refreshRequest,
      allowAccountCredentialRecovery: false,
    })
  })

  it("returns a failed health result when the SharedChat quota fetch fails", async () => {
    mockFetchAccountData.mockRejectedValueOnce(new TypeError("failed to fetch"))

    await expect(
      sharedChatAccountRefresh.refreshAccount(refreshRequest),
    ).resolves.toEqual({
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Error,
        message: "account:healthStatus.networkFailed",
      },
    })
  })
})
