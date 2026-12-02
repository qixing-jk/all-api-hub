import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { AutoDetectCompletionError } from "~/services/accounts/autoDetectCompletion/types"
import { NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND } from "~/services/accountSiteOnboarding/contracts"
import { createNewApiAccountCompletion } from "~/services/apiAdapters/newApi/account/accountCompletion"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_SERVICE_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
  createAccountCompletionHelpersMock,
  createCheckInConfig,
} from "~~/tests/services/apiAdapters/checkInFixtures"

const {
  mockCreateNewApiAccountBootstrap,
  mockFetchCheckInSupport,
  mockLoadBootstrapFacts,
  mockFetchUserInfo,
  mockGetOrCreateAccessToken,
} = vi.hoisted(() => ({
  mockCreateNewApiAccountBootstrap: vi.fn(),
  mockFetchCheckInSupport: vi.fn(),
  mockLoadBootstrapFacts: vi.fn(),
  mockFetchUserInfo: vi.fn(),
  mockGetOrCreateAccessToken: vi.fn(),
}))

vi.mock("~/services/apiAdapters/newApi/account/accountBootstrap", () => ({
  createNewApiAccountBootstrap: mockCreateNewApiAccountBootstrap,
}))

const newApiAccountCompletion = createNewApiAccountCompletion(
  SITE_TYPES.NEW_API,
)

const currentTabFetchContext = {
  kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
  tabId: 123,
  origin: "https://new.example.com",
}

const {
  helpers,
  createServiceRequest,
  fetchSiteName,
  createCompletionError,
  trimString,
  createInitialCheckInConfig,
  handleCheckInSupportFetchFailure,
  captureRecoveryData,
} = createAccountCompletionHelpersMock(SITE_TYPES.NEW_API, {
  automaticExecutionEnabled: true,
  isCheckedInToday: false,
})

describe("newApiAccountCompletion", () => {
  beforeEach(() => {
    mockCreateNewApiAccountBootstrap.mockReset()
    mockFetchCheckInSupport.mockReset()
    mockFetchCheckInSupport.mockImplementation(
      async (_request, facts) => facts?.checkInSupported,
    )
    mockLoadBootstrapFacts.mockReset()
    mockFetchUserInfo.mockReset()
    mockGetOrCreateAccessToken.mockReset()
    createServiceRequest.mockClear()
    fetchSiteName.mockClear()
    createCompletionError.mockClear()
    trimString.mockClear()
    createInitialCheckInConfig.mockClear()
    handleCheckInSupportFetchFailure.mockClear()
    captureRecoveryData.mockClear()
    mockCreateNewApiAccountBootstrap.mockReturnValue({
      fetchCheckInSupport: mockFetchCheckInSupport,
      loadBootstrapFacts: mockLoadBootstrapFacts,
      fetchUserInfo: mockFetchUserInfo,
      getOrCreateAccessToken: mockGetOrCreateAccessToken,
      resolveRoutePath: vi.fn(),
    })
  })

  it("completes access-token accounts with cookie token fetch and site status check-in config", async () => {
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "  token-user  ",
      access_token: "  generated-token  ",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "  Token Portal  ",
      checkInSupported: true,
      defaultExchangeRate: 6.8,
    })

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://new.example.com",
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          userId: "7",
          siteType: SITE_TYPES.NEW_API,
        },
        context: {
          fetchContext: currentTabFetchContext,
        },
      },
      helpers,
    )

    expect(mockCreateNewApiAccountBootstrap).toHaveBeenCalledWith(
      SITE_TYPES.NEW_API,
    )
    expect(mockGetOrCreateAccessToken).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://new.example.com",
      fetchContext: currentTabFetchContext,
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "7",
      },
    })
    expect(mockLoadBootstrapFacts).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://new.example.com",
      fetchContext: currentTabFetchContext,
      auth: {
        authType: AuthTypeEnum.AccessToken,
      },
    })

    expect(createInitialCheckInConfig).toHaveBeenCalledWith({
      supported: true,
    })
    expect(result).toEqual({
      username: "token-user",
      siteName: "Token Portal",
      accessToken: "generated-token",
      userId: "7",
      exchangeRate: 6.8,
      authType: AuthTypeEnum.AccessToken,
      checkIn: {
        ...createCheckInConfig(SITE_TYPES.NEW_API, {
          isCheckedInToday: false,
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

  it("uses the rc22 dashboard bearer to get or create the persisted PAT", async () => {
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "  rc22-user  ",
      access_token: "  management-pat  ",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "  rc22 portal  ",
      checkInSupported: false,
    })

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://panel.example.invalid/settings",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "42",
          siteType: SITE_TYPES.NEW_API,
          transientAuth: {
            kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
            token: "dashboard-jwt",
            expiresAt: 4_102_444_800,
            sessionId: "session-example",
            origin: "https://panel.example.invalid",
          },
        },
        context: {
          fetchContext: currentTabFetchContext,
        },
      },
      helpers,
    )

    expect(mockCreateNewApiAccountBootstrap).toHaveBeenCalledWith(
      SITE_TYPES.NEW_API,
      {
        expectedUserId: "42",
      },
    )
    expect(mockGetOrCreateAccessToken).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://panel.example.invalid/settings",
      fetchContext: currentTabFetchContext,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: "dashboard-jwt",
      },
    })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      username: "rc22-user",
      accessToken: "management-pat",
      authType: AuthTypeEnum.AccessToken,
    })
    expect(result).not.toHaveProperty("transientAuth")
    expect(JSON.stringify(result)).not.toContain("dashboard-jwt")
  })

  it("guides the upgraded AnyRouter account to scoped token setup after its old token is retired", async () => {
    mockFetchUserInfo.mockRejectedValueOnce(
      Object.assign(new ApiError("retired", 401, "/api/user/self"), {
        upstreamCode: "ACCESS_TOKEN_LEGACY_RETIRED",
      }),
    )
    mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Any Router" })

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://anyrouter.top",
          requestedAuthType: AuthTypeEnum.AccessToken,
          existingAccessToken: "legacy-pat",
          detected: { userId: "42", siteType: SITE_TYPES.NEW_API },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
    })
    expect(mockFetchUserInfo).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        auth: {
          authType: AuthTypeEnum.AccessToken,
          accessToken: "legacy-pat",
          userId: "42",
        },
      }),
    )
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(captureRecoveryData).toHaveBeenCalledWith({
      authType: AuthTypeEnum.AccessToken,
    })
  })

  it("preserves Cookie authentication for AnyRouter console accounts", async () => {
    mockFetchUserInfo.mockResolvedValueOnce({ username: "cookie-user" })
    mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Any Router" })

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://anyrouter.top",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: { userId: "42", siteType: SITE_TYPES.NEW_API },
        context: {},
      },
      helpers,
    )

    expect(mockFetchUserInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: { authType: AuthTypeEnum.Cookie, userId: "42" },
      }),
    )
    expect(result).toMatchObject({ authType: AuthTypeEnum.Cookie })
  })

  it.each([
    SITE_TYPES.SUPER_API,
    SITE_TYPES.MODELFLARE,
    SITE_TYPES.APIYI,
    SITE_TYPES.LAOZHANG,
    SITE_TYPES.RIX_API,
  ])(
    "does not exchange New API dashboard auth for the %s variant",
    async (siteType) => {
      mockFetchUserInfo.mockResolvedValueOnce({
        username: "owner",
        access_token: "",
      })
      mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })
      const result = await createNewApiAccountCompletion(siteType).complete(
        {
          url: "https://panel.example.invalid",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "42",
            siteType,
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: "dashboard-jwt",
              expiresAt: 4_102_444_800,
              sessionId: "session-example",
              origin: "https://panel.example.invalid",
            },
          },
          context: {},
        },
        helpers,
      )
      expect(result.authType).toBe(AuthTypeEnum.Cookie)
      expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).toHaveBeenCalledWith(
        expect.objectContaining({
          auth: { authType: AuthTypeEnum.Cookie, userId: "42" },
        }),
      )
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUPER_API])(
    "interprets scoped-token verification only for its %s issuer",
    async (siteType) => {
      mockGetOrCreateAccessToken.mockRejectedValueOnce(
        new ApiError(
          "reflected-secret",
          403,
          "/api/user/access_tokens",
          API_ERROR_CODES.ACCESS_TOKEN_VERIFICATION_REQUIRED,
        ),
      )
      mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })
      await expect(
        createNewApiAccountCompletion(siteType).complete(
          {
            url: "https://scoped.example.invalid",
            requestedAuthType: AuthTypeEnum.AccessToken,
            detected: { userId: "42", siteType },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason:
          siteType === SITE_TYPES.NEW_API
            ? AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired
            : AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
      })
      const cause = createCompletionError.mock.calls.at(-1)?.[1] as Error
      expect(cause.message).not.toContain("reflected-secret")
      expect(captureRecoveryData).toHaveBeenCalledWith({
        exchangeRate: DEFAULT_USD_TO_CNY_RATE,
      })
      expect(captureRecoveryData).not.toHaveBeenCalledWith(
        expect.objectContaining({ accessToken: expect.anything() }),
      )
    },
  )

  it.each([
    [
      "expired",
      {
        expiresAt: 1,
        origin: "https://panel.example.invalid",
      },
    ],
    [
      "bound to another origin",
      {
        expiresAt: 4_102_444_800,
        origin: "https://other.example.invalid",
      },
    ],
  ])(
    "rejects %s rc22 dashboard auth before token bootstrap",
    async (_case, transientAuthOverrides) => {
      await expect(
        newApiAccountCompletion.complete(
          {
            url: "https://panel.example.invalid",
            requestedAuthType: AuthTypeEnum.Cookie,
            detected: {
              userId: "42",
              siteType: SITE_TYPES.NEW_API,
              transientAuth: {
                kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
                token: "dashboard-jwt",
                sessionId: "session-example",
                ...transientAuthOverrides,
              },
            },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
      })

      expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
      expect(mockLoadBootstrapFacts).not.toHaveBeenCalled()
    },
  )

  it("rejects rc22 dashboard auth that expires within the completion margin", async () => {
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(2_000_000_000_000)
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "rc22-user",
      access_token: "management-pat",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "rc22 portal",
      checkInSupported: false,
    })

    try {
      await expect(
        newApiAccountCompletion.complete(
          {
            url: "https://panel.example.invalid",
            requestedAuthType: AuthTypeEnum.Cookie,
            detected: {
              userId: "42",
              siteType: SITE_TYPES.NEW_API,
              transientAuth: {
                kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
                token: "dashboard-jwt",
                expiresAt: 2_000_000_030,
                sessionId: "session-example",
                origin: "https://panel.example.invalid",
              },
            },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
      })
    } finally {
      dateNowSpy.mockRestore()
    }

    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(mockLoadBootstrapFacts).not.toHaveBeenCalled()
  })

  it("sanitizes rc22 bootstrap failures before creating the completion error", async () => {
    const dashboardToken = "dashboard-jwt-sensitive-example"
    const reflectedMessage = `upstream reflected ${dashboardToken}`
    mockGetOrCreateAccessToken.mockRejectedValueOnce(
      new ApiError(
        reflectedMessage,
        503,
        "/api/user/token",
        API_ERROR_CODES.HTTP_OTHER,
      ),
    )
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "rc22 portal",
      checkInSupported: false,
    })

    const error = await newApiAccountCompletion
      .complete(
        {
          url: "https://panel.example.invalid",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "42",
            siteType: SITE_TYPES.NEW_API,
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: dashboardToken,
              expiresAt: 4_102_444_800,
              sessionId: "session-example",
              origin: "https://panel.example.invalid",
            },
          },
          context: {},
        },
        helpers,
      )
      .catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(AutoDetectCompletionError)
    const completionError = error as AutoDetectCompletionError
    expect(completionError).toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
      message: "New API dashboard authentication could not be exchanged",
      cause: {
        name: "ApiError",
        message: "New API dashboard authentication could not be exchanged",
        statusCode: 503,
        endpoint: "/api/user/token",
        code: API_ERROR_CODES.HTTP_OTHER,
      },
    })
    expect(completionError.cause).toBeInstanceOf(Error)
    expect(String(completionError.cause)).not.toContain(dashboardToken)
    expect(String(completionError.cause)).not.toContain(reflectedMessage)
  })

  it("asks for verification when the deployment only issues tokens after one", async () => {
    mockGetOrCreateAccessToken.mockRejectedValueOnce(
      new ApiError(
        "The deployment issues an access token only after a security check",
        undefined,
        "/api/user/access_tokens",
        API_ERROR_CODES.ACCESS_TOKEN_VERIFICATION_REQUIRED,
      ),
    )
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "rc41 portal",
      checkInSupported: false,
    })

    const error = await newApiAccountCompletion
      .complete(
        {
          url: "https://panel.example.invalid",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "42",
            siteType: SITE_TYPES.NEW_API,
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: "dashboard-jwt",
              expiresAt: 4_102_444_800,
              sessionId: "session-example",
              origin: "https://panel.example.invalid",
            },
          },
          context: {},
        },
        helpers,
      )
      .catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(AutoDetectCompletionError)
    expect(error as AutoDetectCompletionError).toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
      message:
        "This deployment issues an access token only after a security check",
    })
  })

  it("classifies an invalid rc22 target URL without retaining parser details", async () => {
    const error = await newApiAccountCompletion
      .complete(
        {
          url: "not a valid URL",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "42",
            siteType: SITE_TYPES.NEW_API,
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: "dashboard-jwt",
              expiresAt: 4_102_444_800,
              sessionId: "session-example",
              origin: "https://panel.example.invalid",
            },
          },
          context: {},
        },
        helpers,
      )
      .catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(AutoDetectCompletionError)
    const completionError = error as AutoDetectCompletionError
    expect(completionError).toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.UnexpectedException,
      message: "New API dashboard authentication is invalid",
      cause: {
        message: "New API dashboard authentication is invalid",
      },
    })
    expect(String(completionError.cause)).not.toContain("not a valid URL")
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(mockLoadBootstrapFacts).not.toHaveBeenCalled()
  })

  it("ignores dashboard transient auth for other New API-family variants", async () => {
    mockFetchUserInfo.mockResolvedValueOnce({
      username: "legacy-family-user",
      access_token: "legacy-visible-token",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Legacy Family Portal",
      checkInSupported: false,
    })

    const result = await createNewApiAccountCompletion(
      SITE_TYPES.VELOERA,
    ).complete(
      {
        url: "https://family.example.invalid",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "43",
          siteType: SITE_TYPES.VELOERA,
          transientAuth: {
            kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
            token: "dashboard-jwt",
            expiresAt: 4_102_444_800,
            sessionId: "session-example",
            origin: "https://family.example.invalid",
          },
        },
        context: {},
      },
      helpers,
    )

    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://family.example.invalid",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "43",
      },
    })
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(result.authType).toBe(AuthTypeEnum.Cookie)
  })

  it("completes cookie accounts with support probing and default exchange rate", async () => {
    mockFetchUserInfo.mockResolvedValueOnce({
      username: "  cookie-user  ",
      access_token: "  cookie-visible-token  ",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Cookie Portal",
    })
    mockFetchCheckInSupport.mockResolvedValueOnce(true)

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://cookie.example.com",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "8",
          siteType: SITE_TYPES.NEW_API,
        },
        context: {},
      },
      helpers,
    )

    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://cookie.example.com",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "8",
      },
    })
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(mockLoadBootstrapFacts).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://cookie.example.com",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
    })
    expect(mockFetchCheckInSupport).toHaveBeenCalledWith(
      {
        directRequestReason: "caller_managed" as const,
        baseUrl: "https://cookie.example.com",
        auth: {
          authType: AuthTypeEnum.None,
        },
      },
      { displayName: "Cookie Portal" },
    )
    expect(result).toMatchObject({
      username: "cookie-user",
      siteName: "Cookie Portal",
      accessToken: "cookie-visible-token",
      userId: "8",
      exchangeRate: DEFAULT_USD_TO_CNY_RATE,
      authType: AuthTypeEnum.Cookie,
      checkIn: expect.objectContaining({
        automaticExecutionEnabled: true,
        selection: expect.objectContaining({
          methodId: "new-api:daily-checkin",
        }),
      }),
    })
  })

  it.each([
    ["", "  Example Account  ", "Example Account"],
    ["  primary-user  ", "Fallback Account", "primary-user"],
  ])(
    "resolves ModelFlare username %j before display name %j",
    async (username, displayName, expectedUsername) => {
      mockFetchUserInfo.mockResolvedValueOnce({
        username,
        access_token: "",
        user: {
          id: 8,
          username,
          access_token: null,
          display_name: displayName,
          email: "owner@example.invalid",
        },
      })
      mockLoadBootstrapFacts.mockResolvedValueOnce({
        displayName: "Example Portal",
        checkInSupported: false,
        defaultExchangeRate: 1,
      })

      const result = await createNewApiAccountCompletion(
        SITE_TYPES.MODELFLARE,
      ).complete(
        {
          url: "https://portal.example.invalid/dashboard/overview",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "8",
            siteType: SITE_TYPES.MODELFLARE,
          },
          context: {},
        },
        helpers,
      )

      expect(result).toMatchObject({
        username: expectedUsername,
        accessToken: "",
        authType: AuthTypeEnum.Cookie,
      })
      expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    },
  )

  it("classifies missing access token for access-token completion", async () => {
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "token-user",
      access_token: "  ",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Broken Portal",
      checkInSupported: false,
    })

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://broken.example.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "9",
            siteType: SITE_TYPES.NEW_API,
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
  })

  it.each([SITE_TYPES.APIYI, SITE_TYPES.LAOZHANG])(
    "keeps %s token issuance verification separate from a missing generic token",
    async (siteType) => {
      mockGetOrCreateAccessToken.mockResolvedValueOnce({
        username: "owner",
        access_token: "",
      })
      mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })
      await expect(
        createNewApiAccountCompletion(siteType).complete(
          {
            url: "https://read-only-token.example.invalid",
            requestedAuthType: AuthTypeEnum.AccessToken,
            detected: { userId: "9", siteType },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
      })
    },
  )

  it.each([
    {
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      endpoint: "/api/user/token",
      upstreamCode: "SECURITY_PROOF_REQUIRED",
      expected: AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      endpoint: "/api/user/self",
      upstreamCode: "SECURITY_PROOF_REQUIRED",
      expected: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
    },
    {
      siteType: SITE_TYPES.SUPER_API,
      authType: AuthTypeEnum.AccessToken,
      endpoint: "/api/user/token",
      upstreamCode: "SECURITY_PROOF_REQUIRED",
      expected: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      endpoint: "/api/user/token",
      upstreamCode: undefined,
      expected: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
    },
    {
      siteType: SITE_TYPES.RIX_API,
      authType: AuthTypeEnum.Cookie,
      endpoint: "/api/user/self",
      upstreamCode: undefined,
      expected: AUTO_DETECT_FAILURE_REASONS.CookieSessionUnavailable,
    },
  ])(
    "scopes credential recovery to $siteType $authType $endpoint $upstreamCode",
    async ({ siteType, authType, endpoint, upstreamCode, expected }) => {
      const failure = new ApiError(
        "reflected-private-credential",
        403,
        endpoint,
        API_ERROR_CODES.HTTP_OTHER,
        upstreamCode,
      )
      failure.originalCode = API_ERROR_CODES.HTTP_403
      if (authType === AuthTypeEnum.Cookie)
        mockFetchUserInfo.mockRejectedValueOnce(failure)
      else mockGetOrCreateAccessToken.mockRejectedValueOnce(failure)
      mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })
      await expect(
        createNewApiAccountCompletion(siteType).complete(
          {
            url: "https://failure.example.invalid",
            requestedAuthType: authType,
            detected: { userId: "9", siteType },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason: expected,
        cause: {
          statusCode: 403,
          endpoint,
          code: API_ERROR_CODES.HTTP_OTHER,
          upstreamCode,
          originalCode: API_ERROR_CODES.HTTP_403,
        },
      })
      const cause = createCompletionError.mock.calls.at(-1)?.[1] as Error
      expect(cause.message).not.toContain("reflected-private-credential")
    },
  )

  it.each([
    [
      "a deployment without the token endpoint",
      new ApiError("Invalid URL (GET /api/user/token)", 404, "/api/user/token"),
    ],
    [
      "an account the deployment will not issue a credential to",
      new ApiError(
        "Set up two-factor authentication, a passkey, or bind a phone number before performing sensitive actions",
        403,
        "/api/user/admin-keys",
      ),
    ],
  ])(
    "guides the account instead of downgrading it when Rix reports %s",
    async (_label, failure) => {
      const rixCompletion = createNewApiAccountCompletion(SITE_TYPES.RIX_API)
      mockGetOrCreateAccessToken.mockRejectedValueOnce(failure)
      mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "ePhone AI" })

      await expect(
        rixCompletion.complete(
          {
            url: "https://platform.ephone.ai",
            requestedAuthType: AuthTypeEnum.AccessToken,
            detected: {
              userId: "white-label-owner",
              siteType: SITE_TYPES.RIX_API,
            },
            context: {},
          },
          helpers,
        ),
      ).rejects.toMatchObject({
        reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
      })

      expect(mockFetchUserInfo).not.toHaveBeenCalled()
      expect(createCompletionError).toHaveBeenCalledWith(
        AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
        expect.any(Error),
      )
    },
  )

  it("keeps the token failure for other New API-family sites", async () => {
    mockGetOrCreateAccessToken.mockRejectedValueOnce(
      new ApiError("Invalid URL (GET /api/user/token)", 404, "/api/user/token"),
    )
    mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://no-token.example.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "9",
            siteType: SITE_TYPES.NEW_API,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toBeInstanceOf(Error)
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("does not fetch token info for unsupported auth and classifies missing username", async () => {
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "None Auth Portal",
      checkInSupported: false,
    })

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://none.example.com",
          requestedAuthType: AuthTypeEnum.None,
          detected: {
            userId: "10",
            siteType: SITE_TYPES.NEW_API,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.UsernameMissing,
    })

    expect(mockFetchUserInfo).not.toHaveBeenCalled()
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    expect(createCompletionError).toHaveBeenCalledWith(
      AUTO_DETECT_FAILURE_REASONS.UsernameMissing,
      expect.any(Error),
    )
  })

  it("classifies a rejected cookie session without reporting a token failure", async () => {
    mockFetchUserInfo.mockRejectedValueOnce(
      new ApiError(
        "reflected-private-cookie",
        401,
        "/api/user/self",
        API_ERROR_CODES.HTTP_401,
      ),
    )
    mockLoadBootstrapFacts.mockResolvedValueOnce({ displayName: "Portal" })

    const completion = newApiAccountCompletion.complete(
      {
        url: "https://cookie.example.invalid",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: { userId: "42", siteType: SITE_TYPES.NEW_API },
        context: {},
      },
      helpers,
    )

    await expect(completion).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.CookieSessionRejected,
    })
    expect(mockGetOrCreateAccessToken).not.toHaveBeenCalled()
    const cause = createCompletionError.mock.calls.at(-1)?.[1] as Error
    expect(cause.message).not.toContain("reflected-private-cookie")
  })

  it("classifies missing username for cookie completion", async () => {
    mockFetchUserInfo.mockResolvedValueOnce({
      username: "  ",
      access_token: "cookie-token",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Missing Username Portal",
      checkInSupported: false,
    })

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://missing-user.example.com",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "11",
            siteType: SITE_TYPES.NEW_API,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.UsernameMissing,
    })

    expect(createCompletionError).toHaveBeenCalledWith(
      AUTO_DETECT_FAILURE_REASONS.UsernameMissing,
      expect.any(Error),
    )
  })

  it("classifies site status fetch failures", async () => {
    const siteStatusError = new Error("site status unavailable")
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "token-user",
      access_token: "generated-token",
    })
    mockLoadBootstrapFacts.mockRejectedValueOnce(siteStatusError)

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://status-failure.example.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "12",
            siteType: SITE_TYPES.NEW_API,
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
    expect(mockFetchCheckInSupport).not.toHaveBeenCalled()
  })

  it("preserves completed probes when site metadata resolution fails", async () => {
    const siteNameError = new Error("site name unavailable")
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "token-user",
      access_token: "generated-token",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Fallback Portal",
      checkInSupported: false,
      defaultExchangeRate: 7,
    })
    fetchSiteName.mockRejectedValueOnce(siteNameError)

    await expect(
      newApiAccountCompletion.complete(
        {
          url: "https://metadata-failure.example.invalid",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "12",
            siteType: SITE_TYPES.NEW_API,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toBe(siteNameError)

    expect(captureRecoveryData).toHaveBeenCalledWith({
      username: "token-user",
      accessToken: "generated-token",
      authType: AuthTypeEnum.AccessToken,
    })
    expect(captureRecoveryData).toHaveBeenCalledWith({ exchangeRate: 7 })
  })

  it("falls back to disabled check-in detection when support probing fails", async () => {
    const supportError = new Error("support probe unavailable")
    mockGetOrCreateAccessToken.mockResolvedValueOnce({
      username: "token-user",
      access_token: "generated-token",
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({
      displayName: "Token Portal",
    })
    mockFetchCheckInSupport.mockRejectedValueOnce(supportError)

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://support-failure.example.com",
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          userId: "13",
          siteType: SITE_TYPES.NEW_API,
        },
        context: {},
      },
      helpers,
    )

    expect(handleCheckInSupportFetchFailure).toHaveBeenCalledWith(supportError)
    expect(createInitialCheckInConfig).toHaveBeenCalledWith({
      supported: false,
    })
    expect(result.checkIn.selection).not.toHaveProperty("methodId")
  })

  it("preselects the AgentRouter login provider proven by the account binding", async () => {
    const {
      helpers: agentRouterHelpers,
      createInitialCheckInConfig: agentRouterCheckInConfig,
    } = createAccountCompletionHelpersMock(SITE_TYPES.NEW_API, {
      automaticExecutionEnabled: true,
    })
    mockFetchUserInfo.mockResolvedValueOnce({
      id: "9",
      username: "  alice  ",
      access_token: "  session-token  ",
      loginProviders: ["linuxdo"],
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({ checkInSupported: true })

    const result = await newApiAccountCompletion.complete(
      {
        url: "https://agentrouter.org",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "9",
          siteType: SITE_TYPES.NEW_API,
        },
        context: {},
      },
      agentRouterHelpers,
    )

    expect(agentRouterCheckInConfig).toHaveBeenCalledWith({
      supported: true,
    })
    expect(result.login).toEqual({ methodId: "linuxdo" })
    expect(result.checkIn).not.toHaveProperty("loginCheckIn")
  })

  it.each([
    ["an ambiguous binding", { loginProviders: ["github", "linuxdo"] }],
    ["no binding evidence", {}],
  ])(
    "does not preselect a login provider with %s",
    async (_case, bindingFacts) => {
      const {
        helpers: agentRouterHelpers,
        createInitialCheckInConfig: agentRouterCheckInConfig,
      } = createAccountCompletionHelpersMock(SITE_TYPES.NEW_API, {
        automaticExecutionEnabled: true,
      })
      mockFetchUserInfo.mockResolvedValueOnce({
        id: "9",
        username: "  alice  ",
        access_token: "  session-token  ",
        ...bindingFacts,
      })
      mockLoadBootstrapFacts.mockResolvedValueOnce({ checkInSupported: true })

      const result = await newApiAccountCompletion.complete(
        {
          url: "https://agentrouter.org",
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: {
            userId: "9",
            siteType: SITE_TYPES.NEW_API,
          },
          context: {},
        },
        agentRouterHelpers,
      )

      expect(agentRouterCheckInConfig).toHaveBeenCalledWith({
        supported: true,
      })
      expect(result.checkIn).not.toHaveProperty("loginCheckIn")
    },
  )

  it("keeps other New API-family sites free of login check-in defaults", async () => {
    mockFetchUserInfo.mockResolvedValueOnce({
      id: "9",
      username: "  alice  ",
      access_token: "  session-token  ",
      loginProviders: ["github"],
    })
    mockLoadBootstrapFacts.mockResolvedValueOnce({ checkInSupported: true })

    await newApiAccountCompletion.complete(
      {
        url: "https://new.example.com",
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: {
          userId: "9",
          siteType: SITE_TYPES.NEW_API,
        },
        context: {},
      },
      helpers,
    )

    expect(createInitialCheckInConfig).toHaveBeenCalledWith({ supported: true })
  })
})
