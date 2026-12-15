import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import {
  fetchSub2ApiKey,
  fetchSub2ApiKeys,
} from "~/services/apiService/sub2api/keys"
import { fetchSub2ApiRuntimeModels } from "~/services/apiService/sub2api/models/runtimeModels"
import { SUB2API_PANEL_KEY_ERRORS } from "~/services/apiService/sub2api/type"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { loadAccountRuntimeKeyFallbackPricingResponse } from "~/services/modelList/accountSources/runtimeKeyFallback"
import {
  createAutomaticProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_SURFACES,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"

const modelListExecution = createAutomaticProtectionBypassExecution(
  PROTECTION_BYPASS_FEATURES.ModelList,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
  PROTECTION_BYPASS_SURFACES.Options,
)

const { fetchAuthenticatedMock, fetchApiMock, recoverBrowserAuthMock } =
  vi.hoisted(() => ({
    fetchAuthenticatedMock: vi.fn(),
    fetchApiMock: vi.fn(),
    recoverBrowserAuthMock: vi.fn(),
  }))

vi.mock("~/services/apiService/sub2api/account/dashboardRequest", () => ({
  fetchSub2ApiDataWithRequest: (...args: unknown[]) =>
    fetchAuthenticatedMock(...args),
  fetchSub2ApiData: vi.fn(),
}))

vi.mock("~/services/apiService/sub2api/auth/browserAuth", () => ({
  recoverSub2ApiBrowserAuth: (...args: unknown[]) =>
    recoverBrowserAuthMock(...args),
}))

vi.mock("~/services/apiTransport/request", () => ({
  fetchApi: (...args: unknown[]) => fetchApiMock(...args),
}))

vi.mock("~/services/apiService/sub2api/models/runtimeModels", () => ({
  fetchSub2ApiRuntimeModels: vi.fn().mockResolvedValue(["key-model"]),
}))

vi.mock("~/services/modelPricing/modelPriceTable", () => ({
  loadModelPriceTable: vi
    .fn()
    .mockResolvedValue({ source: "test", models: {} }),
}))

const createRequest = (): ApiServiceRequest => ({
  siteType: SITE_TYPES.SUB2API,
  baseUrl: "https://sub2api.example",
  accountId: "account-1",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "17",
    accessToken: "saved-access-token",
    refreshToken: "saved-refresh-token",
  },
  protectionBypassExecution: modelListExecution,
})

describe("Sub2API key inventory website-session recovery", () => {
  beforeEach(() => {
    fetchAuthenticatedMock.mockReset()
    fetchApiMock.mockReset()
    recoverBrowserAuthMock.mockReset()
  })

  it("reads keys with a matching website session without persisting it", async () => {
    const originalError = new ApiError(
      "Could not sign this request with the current website session",
      401,
      "/api/v1/keys?page=1&page_size=1000",
      API_ERROR_CODES.HTTP_401,
      SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired,
    )
    fetchAuthenticatedMock.mockRejectedValueOnce(originalError)
    recoverBrowserAuthMock.mockResolvedValueOnce({
      accessToken: "website-access-token",
      userId: "17",
      source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      fetchContext: {
        kind: "current-tab",
        tabId: 42,
        origin: "https://sub2api.example",
      },
    })
    fetchApiMock
      .mockResolvedValueOnce({
        code: 0,
        message: "success",
        data: {
          items: [{ id: 3, key: "sk-test", user_id: 17, status: 1 }],
          page: 1,
          pages: 2,
        },
      })
      .mockResolvedValueOnce({
        code: 0,
        message: "success",
        data: {
          items: [{ id: 4, key: "sk-test-2", user_id: 17, status: 1 }],
          page: 2,
          pages: 2,
        },
      })

    const keys = await fetchDisplayAccountRuntimeKeys(
      {
        id: "account-1",
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example",
        userId: "17",
        authType: AuthTypeEnum.AccessToken,
        token: "saved-access-token",
      },
      { protectionBypassExecution: modelListExecution },
    )
    expect(keys).toMatchObject([
      { resourceRef: { resourceId: "3" }, secret: "sk-test" },
      { resourceRef: { resourceId: "4" }, secret: "sk-test-2" },
    ])

    expect(fetchAuthenticatedMock.mock.calls[0]?.[0]).toMatchObject({
      allowAccountCredentialRecovery: true,
      protectionBypassExecution: modelListExecution,
      directRequestReason: undefined,
      sub2apiAuthSession: expect.any(Object),
    })
    expect(recoverBrowserAuthMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2api.example",
        expectedUserId: "17",
        protectionBypassExecution: modelListExecution,
      }),
    )
    expect(fetchApiMock).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: expect.objectContaining({
          accessToken: "website-access-token",
          userId: "17",
          refreshToken: undefined,
        }),
        fetchContext: {
          kind: "current-tab",
          tabId: 42,
          origin: "https://sub2api.example",
        },
        currentTabFallback: "forbid",
      }),
      expect.objectContaining({
        endpoint: "/api/v1/keys?page=1&page_size=1000",
      }),
    )
    expect(fetchApiMock).toHaveBeenCalledTimes(2)
    expect(fetchApiMock.mock.calls[1]?.[1]).toMatchObject({
      endpoint: "/api/v1/keys?page=2&page_size=1000",
    })
    expect(fetchAuthenticatedMock).toHaveBeenCalledOnce()
  })

  it("keeps the browser context and request source when the key list omits the page count", async () => {
    const fetchContext = { kind: "browser-context", incognito: false } as const
    const request: ApiServiceRequest = {
      ...createRequest(),
      tempWindowRequestSource: "options",
      fetchContext,
    }
    fetchAuthenticatedMock.mockRejectedValueOnce(
      new ApiError(
        "Session required",
        401,
        "/api/v1/keys",
        API_ERROR_CODES.HTTP_401,
        SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired,
      ),
    )
    recoverBrowserAuthMock.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
      userId: "17",
      accessToken: "website-access-token",
      fetchContext,
    })
    fetchApiMock.mockResolvedValueOnce({
      code: 0,
      message: "success",
      data: {
        items: [{ id: 5, user_id: 17, key: "sk-test", status: 1 }],
        page: 1,
      },
    })

    const keys = await fetchSub2ApiKeys(request)

    expect(keys.map((key) => key.id)).toEqual([5])
    expect(recoverBrowserAuthMock).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedUserId: "17",
        fetchContext,
        tempWindowRequestSource: "options",
        protectionBypassExecution: modelListExecution,
      }),
    )
    expect(fetchApiMock).toHaveBeenCalledTimes(1)
    expect(fetchApiMock.mock.calls[0]?.[0]).toMatchObject({
      fetchContext,
      forceTempWindow: true,
      auth: {
        userId: "17",
        accessToken: "website-access-token",
        refreshToken: undefined,
      },
    })
    expect(request.auth.accessToken).toBe("saved-access-token")
  })

  it("resolves a masked key through a matching website session before loading its catalog", async () => {
    const account = {
      id: "account-1",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2api.example",
      userId: "17",
      authType: AuthTypeEnum.AccessToken,
      token: "saved-access-token",
    }
    const key = { id: 3, key: "sk-****-test", user_id: 17, status: 1 }
    const rejected = new ApiError(
      "Independent session required",
      401,
      "/api/v1/keys/3",
      API_ERROR_CODES.HTTP_401,
      SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired,
    )
    fetchAuthenticatedMock.mockRejectedValue(rejected)
    recoverBrowserAuthMock.mockResolvedValue({
      accessToken: "website-access-token",
      userId: "17",
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
    })
    fetchApiMock.mockImplementation(async (_request, { endpoint }) => ({
      code: 0,
      message: "success",
      data:
        endpoint === "/api/v1/keys/3"
          ? { ...key, key: "sk-resolved-test" }
          : [key],
    }))
    const [runtimeKey] = await fetchDisplayAccountRuntimeKeys(account, {
      protectionBypassExecution: modelListExecution,
    })
    const result = await loadAccountRuntimeKeyFallbackPricingResponse({
      account,
      runtimeKey: runtimeKey!,
    })
    expect(result.data).toMatchObject([{ model_name: "key-model" }])
    const reads = fetchApiMock.mock.calls.filter(([, options]) =>
      options.endpoint.startsWith("/api/v1/keys"),
    )
    expect(reads.map(([, options]) => options.endpoint)).toEqual(
      expect.arrayContaining([
        "/api/v1/keys?page=1&page_size=1000",
        "/api/v1/keys/3",
      ]),
    )
    for (const [request, options] of reads) {
      expect(request).toMatchObject({
        siteType: SITE_TYPES.SUB2API,
        protectionBypassExecution: modelListExecution,
        forceTempWindow: true,
      })
      expect(options.options.method).toBe("GET")
    }
    expect(fetchApiMock).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: expect.objectContaining({
          accessToken: "website-access-token",
          refreshToken: undefined,
        }),
      }),
      expect.objectContaining({
        endpoint: "/api/v1/keys/3",
        options: { method: "GET", cache: "no-store" },
      }),
    )
    expect(fetchSub2ApiRuntimeModels).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: {
          authType: AuthTypeEnum.AccessToken,
          apiKey: "sk-resolved-test",
        },
      }),
    )
  })

  it("does not retry unrelated key detail reads or regular authorization failures", async () => {
    for (const [request, reason] of [
      [
        {
          ...createRequest(),
          protectionBypassExecution: undefined,
          directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
        },
        SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired,
      ],
      [createRequest(), "unrelated"],
    ] as const) {
      const error = new ApiError(
        "denied",
        401,
        "/api/v1/keys/3",
        API_ERROR_CODES.HTTP_401,
        reason,
      )
      fetchAuthenticatedMock.mockRejectedValueOnce(error)
      await expect(fetchSub2ApiKey(request, 3)).rejects.toBe(error)
    }
    expect(recoverBrowserAuthMock).not.toHaveBeenCalled()
  })

  it.each([
    { userId: "17", session: null },
    { userId: "", session: null },
    { userId: "  ", session: null },
    {
      userId: "17",
      session: {
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        accessToken: "unbound-tab-token",
      },
    },
  ])(
    "keeps the original sign-in error without a usable account-bound session (%#)",
    async ({ userId, session }) => {
      const originalError = new ApiError(
        "Could not sign this request with the current website session",
        401,
        "/api/v1/keys?page=1&page_size=1000",
        API_ERROR_CODES.HTTP_401,
        SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired,
      )
      fetchAuthenticatedMock.mockRejectedValueOnce(originalError)
      recoverBrowserAuthMock.mockResolvedValueOnce(session)

      const request = createRequest()
      request.auth.userId = userId
      await expect(fetchSub2ApiKeys(request)).rejects.toBe(originalError)
      expect(recoverBrowserAuthMock).toHaveBeenCalledTimes(
        userId.trim() ? 1 : 0,
      )
      expect(fetchApiMock).not.toHaveBeenCalled()
    },
  )
})
