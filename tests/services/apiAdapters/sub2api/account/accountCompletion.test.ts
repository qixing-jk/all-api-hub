import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { SITE_TYPES } from "~/constants/siteType"
import { sub2ApiAccountCompletion } from "~/services/apiAdapters/sub2api/account/accountCompletion"
import { API_SERVICE_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
  createAccountCompletionHelpersMock,
  createCheckInConfig,
} from "~~/tests/services/apiAdapters/checkInFixtures"

const {
  mockLoadBootstrapFacts,
  mockFetchSupportCheckIn,
  mockFetchUserInfo,
  mockGetOrCreateAccessToken,
} = vi.hoisted(() => ({
  mockLoadBootstrapFacts: vi.fn(),
  mockFetchSupportCheckIn: vi.fn(),
  mockFetchUserInfo: vi.fn(),
  mockGetOrCreateAccessToken: vi.fn(),
}))

vi.mock("~/services/apiAdapters/sub2api/account/accountBootstrap", () => ({
  sub2ApiAccountBootstrap: {
    fetchCheckInSupport: mockFetchSupportCheckIn,
    loadBootstrapFacts: mockLoadBootstrapFacts,
    fetchUserInfo: mockFetchUserInfo,
    getOrCreateAccessToken: mockGetOrCreateAccessToken,
    resolveRoutePath: vi.fn(),
  },
}))

const currentTabFetchContext = {
  kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
  tabId: 123,
  origin: "https://sub2.example.com",
}

const { helpers, createCompletionError, createInitialCheckInConfig } =
  createAccountCompletionHelpersMock(SITE_TYPES.SUB2API, {
    automaticExecutionEnabled: false,
  })

describe("sub2ApiAccountCompletion", () => {
  it("keeps website-session ownership when completing an account", async () => {
    mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Sub2API" })
    const result = await sub2ApiAccountCompletion.complete(
      {
        url: "https://sub2.example.com",
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          siteType: SITE_TYPES.SUB2API,
          userId: "17",
          user: { id: "17" },
          accessToken: "website-access",
          sub2apiWebsiteSessionBound: true,
        },
        context: {},
      },
      helpers,
    )
    expect(result).toMatchObject({
      sub2apiWebsiteSessionBound: true,
      accessToken: "website-access",
    })
    expect(result.sub2apiAuth).toBeUndefined()
  })
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("uses detected access-token data and disables check-in", async () => {
    const sub2apiAuth = {
      refreshToken: "refresh-token",
      tokenExpiresAt: 1999999999999,
    }
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "  Sub2 Portal  ",
      defaultExchangeRate: 7.2,
    })

    const result = await sub2ApiAccountCompletion.complete(
      {
        url: "https://sub2.example.com",
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          userId: "12",
          user: {
            id: "12",
            username: "  ",
          },
          siteType: SITE_TYPES.SUB2API,
          accessToken: "  jwt-token  ",
          sub2apiAuth,
        },
        context: {
          fetchContext: currentTabFetchContext,
        },
      },
      helpers,
    )

    expect(mockFetchUserInfo).not.toHaveBeenCalled()
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockLoadBootstrapFacts).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://sub2.example.com",
      fetchContext: currentTabFetchContext,
      auth: {
        authType: AuthTypeEnum.AccessToken,
      },
    })

    expect(createInitialCheckInConfig).toHaveBeenCalledWith({
      supported: false,
    })
    expect(result).toEqual({
      username: "",
      siteName: "Sub2 Portal",
      accessToken: "jwt-token",
      userId: "12",
      exchangeRate: 7.2,
      authType: AuthTypeEnum.AccessToken,
      sub2apiAuth,
      checkIn: {
        ...createCheckInConfig(SITE_TYPES.SUB2API, {
          matched: false,
          automaticExecutionEnabled: false,
        }),
        customCheckIn: {
          url: "",
          redeemUrl: "",
          openRedeemWithCheckIn: true,
          isCheckedInToday: false,
        },
      },
    })
  })

  it("completes Luna from its browser cookie session without an access token", async () => {
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Luna AI",
      defaultExchangeRate: 7.1,
    })

    const result = await sub2ApiAccountCompletion.complete(
      {
        url: "https://luna-ai.shop/points",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "123",
          user: { id: "123", username: "luna-user" },
          siteType: SITE_TYPES.SUB2API,
        },
        context: {},
      },
      helpers,
    )

    expect(mockLoadBootstrapFacts).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://luna-ai.shop/points",
        auth: { authType: AuthTypeEnum.Cookie, userId: "123" },
      }),
    )
    expect(result).toMatchObject({
      username: "luna-user",
      siteName: "Luna AI",
      accessToken: "",
      userId: "123",
      exchangeRate: 7.1,
      authType: AuthTypeEnum.Cookie,
    })
  })

  it("classifies missing detected access token", async () => {
    await expect(
      sub2ApiAccountCompletion.complete(
        {
          url: "https://sub2.example.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "12",
            siteType: SITE_TYPES.SUB2API,
            accessToken: "  ",
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
    })

    expect(createCompletionError).toHaveBeenCalledWith(
      AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
      expect.any(Error),
    )
    expect(mockLoadBootstrapFacts).not.toHaveBeenCalled()
  })

  it("retains the cause when the connected Luna tab cannot read site status", async () => {
    const cause = new Error("status unavailable")
    mockLoadBootstrapFacts.mockRejectedValueOnce(cause)
    await expect(
      sub2ApiAccountCompletion.complete(
        {
          url: "https://luna-ai.shop",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: { userId: "42", siteType: SITE_TYPES.SUB2API },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed,
      cause,
    })
  })
  it("classifies site status fetch failures", async () => {
    const siteStatusError = new Error("site status unavailable")
    mockLoadBootstrapFacts.mockRejectedValueOnce(siteStatusError)

    await expect(
      sub2ApiAccountCompletion.complete(
        {
          url: "https://sub2.example.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "12",
            siteType: SITE_TYPES.SUB2API,
            accessToken: "jwt-token",
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed,
      cause: siteStatusError,
    })

    expect(createCompletionError).toHaveBeenCalledWith(
      AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed,
      siteStatusError,
    )
  })
})
