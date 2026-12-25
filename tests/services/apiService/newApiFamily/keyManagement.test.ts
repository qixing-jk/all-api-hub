import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  createApiToken,
  defaultKeyManagementImplementation,
  deleteApiToken,
  fetchAccountAvailableModels,
  fetchAccountTokens,
  fetchCurrentUserGroup,
  fetchSiteUserGroups,
  fetchTokenById,
  fetchUserGroups,
  updateApiToken,
} from "~/services/apiService/newApiFamily/default/keyManagement"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { PaginationLimitError } from "~/services/apiTransport/pagination"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

const {
  mockFetchApi,
  mockFetchApiData,
  mockInvalidateResolvedApiTokenKeyCache,
  mockResolveApiTokenKey,
  mockSyncResolvedApiTokenKeyCache,
} = vi.hoisted(() => ({
  mockFetchApi: vi.fn(),
  mockFetchApiData: vi.fn(),
  mockInvalidateResolvedApiTokenKeyCache: vi.fn(),
  mockResolveApiTokenKey: vi.fn(),
  mockSyncResolvedApiTokenKeyCache: vi.fn(),
}))
const mockLogger = vi.hoisted(() => ({
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}))

vi.mock("~/services/accountTokens/tokenKeyResolver", () => ({
  invalidateResolvedApiTokenKeyCache: mockInvalidateResolvedApiTokenKeyCache,
  syncResolvedApiTokenKeyCache: mockSyncResolvedApiTokenKeyCache,
}))

vi.mock("~/services/apiService/newApiFamily/default/tokenKeyResolver", () => ({
  resolveApiTokenKey: mockResolveApiTokenKey,
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: {
    data: mockFetchApiData,
    envelope: mockFetchApi,
  },
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: vi.fn(() => mockLogger),
}))

describe("newApiFamily keyManagement", () => {
  const request = {
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    baseUrl: "https://api.example.invalid",
    accountId: "account-1",
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: "access-token",
      userId: "user-1",
    },
  }

  const token: NewApiToken = {
    id: 123,
    user_id: 1,
    key: "sk-abcd************wxyz",
    status: 1,
    name: "Example token",
    created_time: 0,
    accessed_time: 0,
    expired_time: -1,
    remain_quota: 500000,
    unlimited_quota: false,
    model_limits_enabled: false,
    model_limits: "",
    allow_ips: "",
    used_quota: 0,
    group: "",
  }
  const tokenKeyReference: Pick<NewApiToken, "id" | "key"> = {
    id: token.id,
    key: token.key,
  }

  it.each(["items", "tokens"])(
    "reads a Qulink %s inventory and rejects invalid pages",
    async (key) => {
      const account = { ...request, baseUrl: "https://qulink.cyou" }
      mockFetchApiData
        .mockResolvedValueOnce({ [key]: [{ id: 4, key: " sk-demo " }] })
        .mockResolvedValueOnce({ tokens: "invalid" })
      await expect(fetchAccountTokens(account)).resolves.toMatchObject([
        { id: 4, key: "sk-demo" },
      ])
      await expect(fetchAccountTokens(account)).rejects.toThrow(
        "invalid_token_page_payload",
      )
    },
  )
  it("reads alternate model ids and drops malformed rows", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        data: [
          null,
          { id: 1 },
          { name: "demo" },
          { model_name: " " },
          { id: "other" },
        ],
      })
      .mockResolvedValueOnce({})
    await expect(fetchAccountAvailableModels(request)).resolves.toEqual([
      "demo",
      "other",
    ])
    await expect(fetchAccountAvailableModels(request)).resolves.toEqual([])
  })

  it("uses Qulink token routes and normalizes its site model catalog", async () => {
    const qulinkRequest = {
      ...request,
      baseUrl: "https://qulink.cyou",
    }
    mockFetchApiData
      .mockResolvedValueOnce([
        { id: 1, key: " sk-qulink ", name: "Qulink key" },
      ])
      .mockResolvedValueOnce({
        data: [{ model_name: "gpt-4o" }, { model_name: "claude-3-7-sonnet" }],
      })
    mockFetchApi
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })

    await expect(fetchAccountTokens(qulinkRequest)).resolves.toMatchObject([
      { id: 1, key: "sk-qulink" },
    ])
    await expect(fetchAccountAvailableModels(qulinkRequest)).resolves.toEqual([
      "gpt-4o",
      "claude-3-7-sonnet",
    ])
    await expect(createApiToken(qulinkRequest, tokenData)).resolves.toBe(true)
    await expect(updateApiToken(qulinkRequest, 1, tokenData)).resolves.toBe(
      true,
    )
    await expect(deleteApiToken(qulinkRequest, 1)).resolves.toBe(true)

    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, qulinkRequest, {
      credentialRecovery: "read",
      endpoint: "/api/token/list",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, qulinkRequest, {
      credentialRecovery: "read",
      endpoint: "/api/user/models",
    })
    expect(mockFetchApi).toHaveBeenCalledWith(qulinkRequest, {
      endpoint: "/api/token/",
      options: {
        method: "POST",
        body: JSON.stringify(tokenData),
      },
    })
    expect(mockFetchApi).toHaveBeenNthCalledWith(2, qulinkRequest, {
      endpoint: "/api/token/1",
      options: {
        method: "PUT",
        body: JSON.stringify(tokenData),
      },
    })
    expect(mockFetchApi).toHaveBeenNthCalledWith(3, qulinkRequest, {
      endpoint: "/api/token/1",
      options: { method: "DELETE" },
    })
  })

  it("uses the Qulink site context for Cookie-authenticated token creation and deletion", async () => {
    const cookieRequest = {
      ...request,
      baseUrl: "https://qulink.cyou",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: 35852,
        cookie: "ql_dist_session=fixture",
      },
    }
    mockFetchApi
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })

    await expect(createApiToken(cookieRequest, tokenData)).resolves.toBe(true)
    await expect(deleteApiToken(cookieRequest, 1)).resolves.toBe(true)

    expect(mockFetchApi).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        ...cookieRequest,
        forceTempWindow: true,
      }),
      expect.objectContaining({
        endpoint: "/api/token/",
        options: expect.objectContaining({ method: "POST" }),
      }),
    )
    expect(mockFetchApi).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        ...cookieRequest,
        forceTempWindow: true,
      }),
      expect.objectContaining({
        endpoint: "/api/token/1",
        options: { method: "DELETE" },
      }),
    )
  })

  it("uses the Qulink site context when updating Cookie-authenticated tokens", async () => {
    const cookieRequest = {
      ...request,
      baseUrl: "https://qulink.cyou",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: 35852,
        cookie: "ql_dist_session=fixture",
      },
    }
    mockFetchApi
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, message: "update failed" })

    await expect(updateApiToken(cookieRequest, 1, tokenData)).resolves.toBe(
      true,
    )
    await expect(
      updateApiToken(cookieRequest, 1, tokenData),
    ).rejects.toMatchObject({
      message: "update failed",
      code: API_ERROR_CODES.BUSINESS_ERROR,
    })

    expect(mockFetchApi).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        ...cookieRequest,
        forceTempWindow: true,
      }),
      {
        endpoint: "/api/token/1",
        options: {
          method: "PUT",
          body: JSON.stringify(tokenData),
        },
      },
    )
    expect(mockFetchApi).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        ...cookieRequest,
        forceTempWindow: true,
      }),
      {
        endpoint: "/api/token/1",
        options: {
          method: "PUT",
          body: JSON.stringify(tokenData),
        },
      },
    )
    expect(mockInvalidateResolvedApiTokenKeyCache).toHaveBeenCalledTimes(1)
  })

  const tokenData = {
    name: "Example token",
    remain_quota: 500000,
    expired_time: -1,
    unlimited_quota: false,
    model_limits_enabled: false,
    model_limits: "",
    allow_ips: "",
    group: "",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchApi.mockReset()
    mockFetchApiData.mockReset()
  })

  it("fetchAccountTokens stops at the New API total without probing an empty page", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [
          { id: 1, key: " plain-key " },
          { id: 2, key: "sk-already" },
        ],
        page: 1,
        page_size: 2,
        total: 3,
      })
      .mockResolvedValueOnce({
        items: [{ id: 3, key: " sk-final " }],
        page: 2,
        page_size: 2,
        total: 3,
      })

    await expect(fetchAccountTokens(request)).resolves.toEqual([
      { id: 1, key: "plain-key" },
      { id: 2, key: "sk-already" },
      { id: 3, key: "sk-final" },
    ])
    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=1&size=100",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=2&size=100",
    })
    expect(mockFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("fetchAccountTokens does not request page two for a complete New API first page", async () => {
    mockFetchApiData.mockResolvedValueOnce({
      items: [{ id: 1, key: "sk-only" }],
      page: 1,
      page_size: 100,
      total: 1,
    })

    await expect(fetchAccountTokens(request)).resolves.toEqual([
      { id: 1, key: "sk-only" },
    ])
    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
  })

  it("fetchAccountTokens negotiates a New API response from p=0 without repeating page one", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [
          { id: 1, key: " first " },
          { id: 2, key: "second" },
        ],
        page: 1,
        page_size: 2,
        total: 3,
      })
      .mockResolvedValueOnce({
        items: [{ id: 3, key: " final " }],
        page: 2,
        page_size: 2,
        total: 3,
      })

    await expect(
      fetchAccountTokens(request, {
        startPage: 0,
        detectsNormalizedFirstPage: true,
      }),
    ).resolves.toEqual([
      { id: 1, key: "first" },
      { id: 2, key: "second" },
      { id: 3, key: "final" },
    ])
    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=0&size=100",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=2&size=100",
    })
    expect(mockFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("fetchAccountTokens stops after a complete New API page negotiated from p=0", async () => {
    mockFetchApiData.mockResolvedValueOnce({
      items: [{ id: 1, key: "sk-only" }],
      page: 1,
      page_size: 100,
      total: 1,
    })

    await expect(
      fetchAccountTokens(request, {
        startPage: 0,
        detectsNormalizedFirstPage: true,
      }),
    ).resolves.toEqual([{ id: 1, key: "sk-only" }])
    expect(mockFetchApiData).toHaveBeenCalledWith(request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=0&size=100",
    })
    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
  })

  it("fetchAccountTokens reads zero-based legacy array pages until the empty sentinel", async () => {
    mockFetchApiData
      .mockResolvedValueOnce([{ id: 1, key: " first " }])
      .mockResolvedValueOnce([{ id: 2, key: " second " }])
      .mockResolvedValueOnce([])

    await expect(fetchAccountTokens(request, 0)).resolves.toEqual([
      { id: 1, key: "first" },
      { id: 2, key: "second" },
    ])
    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=0&size=100",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=1&size=100",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(3, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=2&size=100",
    })
  })

  it("fetchAccountTokens keeps zero-based array pagination during compatibility negotiation", async () => {
    mockFetchApiData
      .mockResolvedValueOnce([{ id: 1, key: " first " }])
      .mockResolvedValueOnce([{ id: 2, key: " second " }])
      .mockResolvedValueOnce([])

    await expect(
      fetchAccountTokens(request, {
        startPage: 0,
        detectsNormalizedFirstPage: true,
      }),
    ).resolves.toEqual([
      { id: 1, key: "first" },
      { id: 2, key: "second" },
    ])
    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=0&size=100",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=1&size=100",
    })
  })

  it("fetchAccountTokens stops on a short array page when the site honors the requested size", async () => {
    mockFetchApiData.mockResolvedValueOnce([{ id: 1, key: " only " }])

    await expect(
      fetchAccountTokens(request, {
        startPage: 0,
        trustsRequestedPageSize: true,
      }),
    ).resolves.toEqual([{ id: 1, key: "only" }])
    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
    expect(mockFetchApiData).toHaveBeenCalledWith(request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=0&size=100",
    })
  })

  it("fetchAccountTokens ignores stale page and total metadata", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ id: 1, key: "sk-first" }],
        page: 1,
        total: 2,
      })
      .mockResolvedValueOnce({
        items: [{ id: 2, key: "sk-second" }],
        page: 1,
        total: 99,
      })
      .mockResolvedValueOnce({ items: [], page: 1, total: 0 })

    await expect(fetchAccountTokens(request)).resolves.toHaveLength(2)
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=2&size=100",
    })
  })

  it("fetchAccountTokens returns the complete normalized transport inventory without applying native reconciliation validation", async () => {
    mockFetchApiData
      .mockResolvedValueOnce([{ id: 1, key: "first" }])
      .mockResolvedValueOnce([{ id: 1, key: "first" }])
      .mockResolvedValueOnce([])

    await expect(fetchAccountTokens(request)).resolves.toEqual([
      { id: 1, key: "first" },
      { id: 1, key: "first" },
    ])
  })

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])(
    "fetchAccountTokens ignores invalid pagination totals: %s",
    async (total) => {
      mockFetchApiData
        .mockResolvedValueOnce({
          items: [{ id: 1, key: "sk-invalid-total" }],
          page: 1,
          page_size: 100,
          total,
        })
        .mockResolvedValueOnce({ items: [], page: 2, total })

      await expect(fetchAccountTokens(request)).resolves.toHaveLength(1)
    },
  )

  it("fetchAccountTokens ignores totals that change mid-inventory", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ id: 1, key: "sk-first" }],
        page: 1,
        total: 2,
      })
      .mockResolvedValueOnce({
        items: [{ id: 2, key: "sk-second" }],
        page: 2,
        total: 3,
      })
      .mockResolvedValueOnce({ items: [], page: 3, total: 0 })

    await expect(fetchAccountTokens(request)).resolves.toHaveLength(2)
  })

  it("fetchAccountTokens treats an empty page as complete despite a stale total", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ id: 1, key: "sk-first" }],
        page: 1,
        total: 2,
      })
      .mockResolvedValueOnce({ items: [], page: 2, total: 2 })

    await expect(fetchAccountTokens(request)).resolves.toEqual([
      { id: 1, key: "sk-first" },
    ])
  })

  it("fetchAccountTokens rejects unexpected payload shapes", async () => {
    mockFetchApiData.mockResolvedValueOnce({ unexpected: true })

    await expect(fetchAccountTokens(request)).rejects.toThrow(
      "invalid_token_page_payload",
    )
  })

  it("fetchAccountTokens syncs the complete normalized inventory", async () => {
    mockFetchApiData.mockResolvedValueOnce({
      items: [{ id: 3, key: "  sk-trim  " }],
      page: 1,
      page_size: 50,
      total: 1,
    })

    const result = await fetchAccountTokens(request)

    expect(result.map((item) => item.key)).toEqual(["sk-trim"])
    expect(mockSyncResolvedApiTokenKeyCache).toHaveBeenCalledWith(
      request,
      result,
    )
  })

  it("fetchAccountTokens rejects an inventory that reaches the page cap without syncing its cache", async () => {
    mockFetchApiData.mockResolvedValue({
      items: [{ id: 1, key: "sk-still-present" }],
    })

    await expect(fetchAccountTokens(request)).rejects.toBeInstanceOf(
      PaginationLimitError,
    )
    expect(mockFetchApiData).toHaveBeenCalledTimes(100)
    expect(mockSyncResolvedApiTokenKeyCache).not.toHaveBeenCalled()
  })

  it("fetchAccountTokens and related fetch helpers rethrow upstream failures", async () => {
    const tokensError = new Error("tokens unavailable")
    const modelsError = new Error("models unavailable")
    const groupsError = new Error("groups unavailable")
    const siteGroupsError = new Error("site groups unavailable")
    const tokenError = new Error("token unavailable")

    mockFetchApiData
      .mockRejectedValueOnce(tokensError)
      .mockRejectedValueOnce(modelsError)
      .mockRejectedValueOnce(groupsError)
      .mockRejectedValueOnce(siteGroupsError)
      .mockRejectedValueOnce(tokenError)

    await expect(fetchAccountTokens(request)).rejects.toBe(tokensError)
    await expect(fetchAccountAvailableModels(request)).rejects.toBe(modelsError)
    await expect(fetchUserGroups(request)).rejects.toBe(groupsError)
    await expect(fetchSiteUserGroups(request)).rejects.toBe(siteGroupsError)
    await expect(fetchTokenById(request, 9)).rejects.toBe(tokenError)
  })

  it("does not log response-provided token details on a failed detail read", async () => {
    const tokenError = new Error("sk-ResponseSecretMustNotBeLogged")
    mockFetchApiData.mockRejectedValueOnce(tokenError)
    mockLogger.error.mockClear()

    await expect(fetchTokenById(request, 9)).rejects.toBe(tokenError)

    expect(mockLogger.error).toHaveBeenCalledWith("获取令牌详情失败")
    expect(mockLogger.error).not.toHaveBeenCalledWith(
      "获取令牌详情失败",
      expect.anything(),
    )

    mockLogger.error.mockClear()
    const abortError = new DOMException("sk-AbortMarker", "AbortError")
    mockFetchApiData.mockRejectedValueOnce(abortError)
    await expect(fetchTokenById(request, 9)).rejects.toBe(abortError)
    expect(mockLogger.error).toHaveBeenCalledWith("获取令牌详情失败")
  })

  it("fetchAccountAvailableModels and fetchUserGroups delegate to their endpoints", async () => {
    mockFetchApiData
      .mockResolvedValueOnce(["gpt-4.1", "claude-3.7"])
      .mockResolvedValueOnce({ default: { quota: 1 } })
      .mockResolvedValueOnce(["default", "vip"])

    await expect(fetchAccountAvailableModels(request)).resolves.toEqual([
      "gpt-4.1",
      "claude-3.7",
    ])
    await expect(fetchUserGroups(request)).resolves.toEqual({
      default: { quota: 1 },
    })
    await expect(fetchSiteUserGroups(request)).resolves.toEqual([
      "default",
      "vip",
    ])
    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/user/models",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, request, {
      credentialRecovery: "read",
      endpoint: "/api/user/self/groups",
    })
    expect(mockFetchApiData).toHaveBeenNthCalledWith(3, request, {
      credentialRecovery: "read",
      endpoint: "/api/group",
    })
  })

  it("reads and validates the current user group used by empty-group tokens", async () => {
    mockFetchApiData.mockResolvedValueOnce({ group: " default " })

    await expect(fetchCurrentUserGroup(request)).resolves.toBe("default")
    expect(mockFetchApiData).toHaveBeenCalledWith(request, {
      credentialRecovery: "read",
      endpoint: "/api/user/self",
    })

    mockFetchApiData.mockResolvedValueOnce({ group: "" })
    await expect(fetchCurrentUserGroup(request)).rejects.toThrow(
      "invalid_current_user_group_payload",
    )

    for (const payload of [null, 7, [], { group: 7 }]) {
      mockFetchApiData.mockResolvedValueOnce(payload)
      await expect(fetchCurrentUserGroup(request)).rejects.toThrow(
        "invalid_current_user_group_payload",
      )
    }
  })

  it("createApiToken, fetchTokenById, updateApiToken, and deleteApiToken manage token flows", async () => {
    mockFetchApi
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, message: "update failed" })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, message: "delete failed" })
    mockFetchApiData.mockResolvedValueOnce({ id: 9, key: "  sk-123  " })

    await expect(createApiToken(request, tokenData)).resolves.toBe(true)
    await expect(fetchTokenById(request, 9)).resolves.toMatchObject({
      id: 9,
      key: "sk-123",
    })
    await expect(updateApiToken(request, 9, tokenData)).resolves.toBe(true)
    await expect(updateApiToken(request, 9, tokenData)).rejects.toMatchObject({
      message: "update failed",
      code: API_ERROR_CODES.BUSINESS_ERROR,
    })
    await expect(deleteApiToken(request, 9)).resolves.toBe(true)
    await expect(deleteApiToken(request, 9)).rejects.toMatchObject({
      message: "delete failed",
      code: API_ERROR_CODES.BUSINESS_ERROR,
    })

    expect(mockFetchApi).toHaveBeenNthCalledWith(1, request, {
      endpoint: "/api/token/",
      options: {
        method: "POST",
        body: JSON.stringify(tokenData),
      },
    })
    expect(mockFetchApiData).toHaveBeenCalledWith(request, {
      credentialRecovery: "read",
      endpoint: "/api/token/9",
    })
    expect(mockFetchApi).toHaveBeenNthCalledWith(2, request, {
      endpoint: "/api/token/",
      options: {
        method: "PUT",
        body: JSON.stringify({ ...tokenData, id: 9 }),
      },
    })
    expect(mockFetchApi).toHaveBeenNthCalledWith(4, request, {
      endpoint: "/api/token/9",
      options: {
        method: "DELETE",
      },
    })
    expect(mockInvalidateResolvedApiTokenKeyCache).toHaveBeenCalledTimes(3)
  })

  it("createApiToken rethrows failed create responses and transport failures", async () => {
    const transportError = new Error("create transport failed")

    mockFetchApi
      .mockResolvedValueOnce({ success: false, message: "create failed" })
      .mockRejectedValueOnce(transportError)

    await expect(createApiToken(request, tokenData)).rejects.toMatchObject({
      message: "create failed",
      code: API_ERROR_CODES.BUSINESS_ERROR,
    })
    await expect(createApiToken(request, tokenData)).rejects.toBe(
      transportError,
    )
  })

  it("uses New API-family helpers by default", async () => {
    const keyManagement = defaultKeyManagementImplementation

    mockFetchApiData
      .mockResolvedValueOnce([token])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ default: { desc: "", ratio: 1 } })
      .mockResolvedValueOnce(["gpt-4o"])
    mockFetchApi
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })
    mockResolveApiTokenKey.mockResolvedValue("sk-resolved")

    await expect(keyManagement.fetchAccountTokens(request)).resolves.toEqual([
      token,
    ])
    await expect(
      keyManagement.createApiToken(request, tokenData),
    ).resolves.toBe(true)
    await expect(
      keyManagement.updateApiToken(request, token.id, tokenData),
    ).resolves.toBe(true)
    await expect(
      keyManagement.resolveApiTokenKey(request, tokenKeyReference),
    ).resolves.toBe("sk-resolved")
    await expect(keyManagement.deleteApiToken(request, token.id)).resolves.toBe(
      true,
    )
    await expect(keyManagement.fetchUserGroups(request)).resolves.toEqual({
      default: { desc: "", ratio: 1 },
    })
    await expect(
      keyManagement.fetchAccountAvailableModels(request),
    ).resolves.toEqual(["gpt-4o"])

    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, request, {
      credentialRecovery: "read",
      endpoint: "/api/token/?p=1&size=100",
    })
    expect(mockResolveApiTokenKey).toHaveBeenCalledWith(
      request,
      tokenKeyReference,
    )
  })
  it("preserves a native creation record instead of discarding it as a boolean", async () => {
    const created = { id: 92, name: "Created", key: "  sk-created  " }
    mockFetchApi.mockResolvedValueOnce({ success: true, data: created })
    await expect(createApiToken(request, tokenData)).resolves.toMatchObject({
      ...created,
      key: "sk-created",
    })
  })
})
