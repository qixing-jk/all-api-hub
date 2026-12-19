import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  buildServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { MODEL_PRICING_RUNTIME_KEY_FALLBACKS } from "~/services/apiAdapters/contracts/modelPricing"
import { sub2ApiModelCatalog } from "~/services/apiAdapters/sub2api/models/modelCatalog"
import { sub2ApiPlazaPricing } from "~/services/apiAdapters/sub2api/models/plazaCatalog"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  ACCOUNT_RUNTIME_KEY_FALLBACK_LOAD_FAILED,
  loadAccountRuntimeKeyFallbackPricingResponse,
} from "~/services/modelList/accountSources/runtimeKeyFallback"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import { AuthTypeEnum } from "~/types"
import { modelListExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { loadAccountRuntimeKeyFallbackPricingResponseFromToken } from "./runtimeKeyFallbackTestUtils"

const {
  fetchOpenAICompatibleModelIdsMock,
  fetchSub2ApiKeysMock,
  fetchSub2ApiAvailableGroupsMock,
  fetchSub2ApiGroupRatesMock,
  fetchSub2ApiRuntimeModelsMock,
  fetchSub2ApiPricingCatalogsMock,
  getSiteTypeCapabilitiesMock,
  loadModelPriceTableMock,
  resolveDisplayAccountRuntimeKeySecretMock,
} = vi.hoisted(() => ({
  fetchOpenAICompatibleModelIdsMock: vi.fn(),
  fetchSub2ApiKeysMock: vi.fn(),
  fetchSub2ApiAvailableGroupsMock: vi.fn(),
  fetchSub2ApiGroupRatesMock: vi.fn(),
  fetchSub2ApiRuntimeModelsMock: vi.fn(),
  fetchSub2ApiPricingCatalogsMock: vi.fn(),
  getSiteTypeCapabilitiesMock: vi.fn(),
  loadModelPriceTableMock: vi.fn(),
  resolveDisplayAccountRuntimeKeySecretMock: vi.fn(),
}))

vi.mock("~/services/modelPricing/modelPriceTable", () => ({
  loadModelPriceTable: (...args: unknown[]) => loadModelPriceTableMock(...args),
}))

vi.mock(
  "~/services/apiCredentialProfiles/modelCatalog",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiCredentialProfiles/modelCatalog")
      >()

    return {
      ...actual,
      fetchApiCredentialModelIds: (...args: unknown[]) =>
        fetchOpenAICompatibleModelIdsMock(...args),
    }
  },
)

vi.mock(
  "~/services/apiService/sub2api/account/groups",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/account/groups")
    >()),
    fetchSub2ApiAvailableGroups: fetchSub2ApiAvailableGroupsMock,
    fetchSub2ApiGroupRates: fetchSub2ApiGroupRatesMock,
  }),
)
vi.mock("~/services/apiService/sub2api/keys", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/apiService/sub2api/keys")
  >()),
  fetchSub2ApiKeys: fetchSub2ApiKeysMock,
}))
vi.mock(
  "~/services/apiService/sub2api/models/pricingCatalog",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/models/pricingCatalog")
    >()),
    fetchSub2ApiPricingCatalogs: fetchSub2ApiPricingCatalogsMock,
  }),
)

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: getSiteTypeCapabilitiesMock,
}))

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()

    return {
      ...actual,
      resolveDisplayAccountRuntimeKeySecret: (...args: unknown[]) =>
        resolveDisplayAccountRuntimeKeySecretMock(...args),
    }
  },
)

const ACCOUNT = {
  id: "account-1",
  name: "Example Account",
  username: "tester",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  health: { status: 1 },
  siteType: "new-api",
  baseUrl: "https://example.com",
  token: "account-token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
} as const

const TOKEN = {
  id: 10,
  user_id: 1,
  key: "sk-********",
  status: 1,
  name: "Fallback Key",
  created_time: 0,
  accessed_time: 0,
  expired_time: -1,
  remain_quota: 0,
  unlimited_quota: true,
  used_quota: 0,
  models: "",
} as const

const PUBLISHER_EVIDENCE = {
  kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
  name: "Example Publisher",
  externalId: "publisher-1",
} as const

const createSub2ApiModelCatalogAdapter = (
  fetchModels = fetchSub2ApiRuntimeModelsMock,
) => ({
  siteType: SITE_TYPES.SUB2API,
  family: "sub2api" as const,
  account: {
    keyResourceManagement: {},
    modelPricing: sub2ApiPlazaPricing,
    modelCatalog: {
      ...sub2ApiModelCatalog,
      fetchModels,
    },
  },
})

const createModelCatalogAdapter = (
  siteType: typeof SITE_TYPES.SHAREDCHAT | typeof SITE_TYPES.FREEMODEL,
  fetchModels = fetchSub2ApiRuntimeModelsMock,
) => ({
  siteType,
  account: {
    modelCatalog: {
      fetchModels,
    },
  },
})

const mockSub2ApiModelCatalogAdapter = (
  fetchModels = fetchSub2ApiRuntimeModelsMock,
) => {
  getSiteTypeCapabilitiesMock.mockImplementation((siteType) =>
    siteType === SITE_TYPES.SUB2API
      ? createSub2ApiModelCatalogAdapter(fetchModels)
      : {
          siteType,
          account: { modelPricing: { fetchPricing: vi.fn() } },
        },
  )
}

describe("loadAccountRuntimeKeyFallbackPricingResponseFromToken", () => {
  beforeEach(() => {
    fetchOpenAICompatibleModelIdsMock.mockReset()
    fetchSub2ApiPricingCatalogsMock.mockReset().mockResolvedValue(undefined)
    fetchSub2ApiKeysMock.mockReset()
    fetchSub2ApiAvailableGroupsMock.mockReset()
    fetchSub2ApiGroupRatesMock.mockReset()
    fetchSub2ApiRuntimeModelsMock.mockReset()
    getSiteTypeCapabilitiesMock.mockReset()
    loadModelPriceTableMock.mockReset()
    resolveDisplayAccountRuntimeKeySecretMock.mockReset()
    mockSub2ApiModelCatalogAdapter()
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementation(
      async (_account, runtimeKey) => runtimeKey,
    )
    fetchSub2ApiAvailableGroupsMock.mockRejectedValue(
      new Error("dashboard auth unavailable"),
    )
    fetchSub2ApiGroupRatesMock.mockResolvedValue({})
    fetchSub2ApiKeysMock.mockResolvedValue([])
    loadModelPriceTableMock.mockResolvedValue({
      source: "synthetic-test",
      models: {},
    })
  })

  it("preserves the local inference route fallback notice in the model snapshot", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce(
      createModelCatalogAdapter(SITE_TYPES.FREEMODEL),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce({
      models: [{ id: "gpt-live" }],
      inferenceRouteFallback: true,
    })
    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: { ...ACCOUNT, siteType: SITE_TYPES.FREEMODEL },
      token: TOKEN,
    })
    expect(result.data.map((model) => model.model_name)).toEqual(["gpt-live"])
    expect(result.model_list_source).toMatchObject({
      inferenceRouteFallback: true,
      supportsPricing: false,
    })
  })

  it("merges token-declared and upstream model ids into a normalized catalog", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce([
      "gpt-4o",
      " gpt-4o-mini ",
      "gpt-4o",
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: ACCOUNT,
      token: {
        ...TOKEN,
        models: "gpt-4o-mini, claude-3-haiku",
      },
    })

    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        apiType: "openai-compatible",
        baseUrl: "https://example.com",
        apiKey: "sk-real-secret",
      }),
    )
    expect(getSiteTypeCapabilitiesMock).toHaveBeenCalledWith("new-api")
    expect(result.data.map((item) => item.model_name)).toEqual([
      "gpt-4o-mini",
      "claude-3-haiku",
      "gpt-4o",
    ])
  })

  it("uses the selected token key for compatible account-token fallback even when the adapter exposes model pricing", async () => {
    const fetchPricingMock = vi
      .fn()
      .mockRejectedValue(new Error("account-scoped pricing should not run"))
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.NEW_API,
      account: {
        modelPricing: {
          fetchPricing: fetchPricingMock,
        },
      },
    })
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-selected-token-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce([
      "selected-token-model",
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.NEW_API,
      },
      token: {
        ...TOKEN,
        key: "sk-compatible-****",
      },
    })

    expect(fetchPricingMock).not.toHaveBeenCalled()
    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledWith(
      expect.objectContaining({ siteType: SITE_TYPES.NEW_API }),
      expect.objectContaining({
        secret: "sk-compatible-****",
        source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
        resourceRef: expect.objectContaining({ resourceId: String(TOKEN.id) }),
      }),
      expect.objectContaining({
        protectionBypassExecution: modelListExecution,
      }),
    )
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        apiType: "openai-compatible",
        baseUrl: "https://example.com",
        apiKey: "sk-selected-token-secret",
      }),
    )
    expect(result.data.map((item) => item.model_name)).toEqual([
      "selected-token-model",
    ])
  })

  it("falls back to token-declared models when the upstream key lookup fails", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockRejectedValueOnce(
      new Error("temporary upstream failure"),
    )

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: ACCOUNT,
      token: {
        ...TOKEN,
        models: "gpt-4o-mini",
      },
    })

    expect(result.data.map((item) => item.model_name)).toEqual(["gpt-4o-mini"])
  })

  it("preserves caller aborts from upstream model lookup even when declared models exist", async () => {
    const abortController = new AbortController()
    const abortError = new DOMException("Aborted", "AbortError")
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockImplementationOnce(() => {
      abortController.abort(abortError)
      return Promise.reject(abortError)
    })

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: ACCOUNT,
        token: {
          ...TOKEN,
          models: "gpt-4o-mini",
        },
        abortSignal: abortController.signal,
      }),
    ).rejects.toBe(abortError)
  })

  it("loads AIHubMix account-key fallback models without revealing masked keys", async () => {
    const aihubmixPricing: ModelCatalogSnapshot = {
      success: true,
      groupRatios: {},
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
      model_list_source: {
        kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
        provider: SITE_TYPES.AIHUBMIX,
      },
      data: [
        {
          model_name: "gpt-aihubmix-catalog",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        },
      ],
    }
    const fetchPricingMock = vi.fn().mockResolvedValueOnce(aihubmixPricing)
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AIHUBMIX,
      account: {
        modelPricing: {
          fetchPricing: fetchPricingMock,
          runtimeKeyFallback:
            MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
        },
      },
    })
    resolveDisplayAccountRuntimeKeySecretMock.mockRejectedValueOnce(
      new Error("AIHubMix cannot reveal masked keys"),
    )

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.AIHUBMIX,
        baseUrl: "https://aihubmix.com",
      },
      token: {
        ...TOKEN,
        key: "sk-****masked",
        models: "",
      },
    })

    expect(result).toBe(aihubmixPricing)
    expect(getSiteTypeCapabilitiesMock).toHaveBeenCalledWith(
      SITE_TYPES.AIHUBMIX,
    )
    expect(fetchPricingMock).toHaveBeenCalledWith({
      allowAccountCredentialRecovery: true,
      siteType: SITE_TYPES.AIHUBMIX,
      protectionBypassExecution: modelListExecution,
      baseUrl: "https://aihubmix.com",
      accountId: "account-1",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "1",
        accessToken: "account-token",
        cookie: undefined,
      },
    })
    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(fetchOpenAICompatibleModelIdsMock).not.toHaveBeenCalled()
  })

  it("sanitizes a missing AIHubMix model pricing capability failure", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AIHUBMIX,
    })

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.AIHUBMIX,
          baseUrl: "https://aihubmix.com",
        },
        token: {
          ...TOKEN,
          key: "sk-****masked",
          models: "",
        },
      }),
    ).rejects.toThrow(
      "No model-list source capability is registered for AIHubMix",
    )

    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(fetchOpenAICompatibleModelIdsMock).not.toHaveBeenCalled()
  })

  it("reports unsupported when a compatible account has no registered model-list source", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.NEW_API,
    })
    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://compatible.example.invalid",
        },
        token: {
          ...TOKEN,
          key: "sk-compatible-****",
          models: "",
        },
      }),
    ).rejects.toThrow(
      "No model-list source capability is registered for new-api",
    )

    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(fetchOpenAICompatibleModelIdsMock).not.toHaveBeenCalled()
    expect(fetchSub2ApiRuntimeModelsMock).not.toHaveBeenCalled()
  })

  it("preserves Sub2API evidence when estimate fetching fails", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      {
        id: "example-runtime-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
      },
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example.invalid",
      },
      token: {
        ...TOKEN,
        key: "sk-sub2api-****",
      },
    })

    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledWith(
      expect.objectContaining({
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example.invalid",
      }),
      expect.objectContaining({
        secret: "sk-sub2api-****",
        source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
        resourceRef: expect.objectContaining({ resourceId: String(TOKEN.id) }),
      }),
      expect.objectContaining({
        protectionBypassExecution: modelListExecution,
      }),
    )
    expect(getSiteTypeCapabilitiesMock).toHaveBeenCalledWith(SITE_TYPES.SUB2API)
    expect(fetchSub2ApiRuntimeModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2api.example.invalid",
        accountId: "account-1",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          apiKey: "sk-real-sub2api-secret",
        },
      }),
      {
        accountRequest: expect.objectContaining({
          baseUrl: "https://sub2api.example.invalid",
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
            accessToken: ACCOUNT.token,
            userId: ACCOUNT.userId,
          }),
        }),
      },
    )
    expect(fetchOpenAICompatibleModelIdsMock).not.toHaveBeenCalled()
    expect(fetchSub2ApiAvailableGroupsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2api.example.invalid",
        accountId: "account-1",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          userId: "1",
          accessToken: "account-token",
          cookie: undefined,
        },
      }),
    )
    expect(result.model_list_source).toEqual({
      kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
      provider: SITE_TYPES.SUB2API,
      supportsRuntimeModelList: true,
      supportsPricing: false,
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        model_name: "example-runtime-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
        },
      }),
    ])
  })

  it("forwards catalog evidence without deriving it from the account site type", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce(
      createModelCatalogAdapter(SITE_TYPES.SHAREDCHAT),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      { id: " gpt-5.5 ", vendorEvidence: PUBLISHER_EVIDENCE },
      { id: "gpt-5.4-mini" },
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SHAREDCHAT,
        baseUrl: "https://new.sharedchat.cc",
      },
      token: {
        ...TOKEN,
        id: -1,
        key: "sk-sharedchat-codex",
        name: "Codex",
      },
    })

    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(fetchSub2ApiRuntimeModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://new.sharedchat.cc",
        accountId: "account-1",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          apiKey: "sk-sharedchat-codex",
        },
      }),
      {
        accountRequest: expect.objectContaining({
          baseUrl: "https://new.sharedchat.cc",
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
            accessToken: ACCOUNT.token,
            userId: ACCOUNT.userId,
          }),
        }),
      },
    )
    expect(fetchSub2ApiAvailableGroupsMock).not.toHaveBeenCalled()
    expect(loadModelPriceTableMock).not.toHaveBeenCalled()
    expect(result.model_list_source).toEqual({
      kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
      provider: SITE_TYPES.SHAREDCHAT,
      supportsRuntimeModelList: true,
      supportsPricing: false,
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        model_name: "gpt-5.5",
        vendorEvidence: PUBLISHER_EVIDENCE,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        },
      }),
      expect.objectContaining({
        model_name: "gpt-5.4-mini",
      }),
    ])
  })

  it("keeps service-credential Sub2API models unpriced without account-key group lookup", async () => {
    const runtimeKey = buildServiceCredentialRuntimeKey(ACCOUNT, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "service-secret",
      isAuthenticated: true,
      baseUrl: ACCOUNT.baseUrl,
    })
    const result = await sub2ApiModelCatalog.enrichPricing!({
      accountRequest: {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: ACCOUNT.baseUrl,
        auth: {
          authType: AuthTypeEnum.AccessToken,
          accessToken: ACCOUNT.token,
        },
      },
      runtimeKey,
      models: [{ id: "claude-sonnet-4" }],
    })
    expect(result.data.map((model) => model.model_name)).toEqual([
      "claude-sonnet-4",
    ])
    expect(atIndex(result.data, 0).price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
    expect(fetchSub2ApiAvailableGroupsMock).not.toHaveBeenCalled()
    expect(fetchSub2ApiKeysMock).not.toHaveBeenCalled()
  })

  it("loads runtime catalog from a service-credential runtime key without token secret resolution", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce(
      createModelCatalogAdapter(SITE_TYPES.SHAREDCHAT),
    )
    const runtimeKey = buildServiceCredentialRuntimeKey(
      {
        ...ACCOUNT,
        siteType: SITE_TYPES.SHAREDCHAT,
      },
      {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "service-secret",
        isAuthenticated: true,
        baseUrl: "https://runtime.example.invalid",
      },
    )

    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      { id: "claude-sonnet-4" },
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponse({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SHAREDCHAT,
      },
      runtimeKey,
    })

    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(fetchSub2ApiRuntimeModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://runtime.example.invalid",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          apiKey: "service-secret",
        },
      }),
      {
        accountRequest: expect.objectContaining({
          baseUrl: "https://example.com",
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
            accessToken: ACCOUNT.token,
            userId: ACCOUNT.userId,
          }),
        }),
      },
    )
    expect(result.data.map((model) => model.model_name)).toEqual([
      "claude-sonnet-4",
    ])
  })

  it("passes abort signals through runtime-key catalog fallback requests", async () => {
    const abortController = new AbortController()
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce(["gpt-compatible"])

    await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: ACCOUNT,
      token: TOKEN,
      abortSignal: abortController.signal,
    })

    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenLastCalledWith(
      ACCOUNT,
      expect.objectContaining({
        secret: TOKEN.key,
        resourceRef: expect.objectContaining({ resourceId: String(TOKEN.id) }),
      }),
      {
        abortSignal: abortController.signal,
        protectionBypassExecution: modelListExecution,
      },
    )
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
    )

    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      { id: "example-runtime-model" },
    ])
    fetchSub2ApiAvailableGroupsMock.mockResolvedValueOnce([])
    fetchSub2ApiGroupRatesMock.mockResolvedValueOnce({})
    fetchSub2ApiKeysMock.mockResolvedValueOnce([])

    await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example.invalid",
      },
      token: TOKEN,
      abortSignal: abortController.signal,
    })

    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example.invalid",
      }),
      expect.objectContaining({
        secret: TOKEN.key,
        resourceRef: expect.objectContaining({ resourceId: String(TOKEN.id) }),
      }),
      {
        abortSignal: abortController.signal,
        protectionBypassExecution: modelListExecution,
      },
    )
    expect(fetchSub2ApiRuntimeModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
      {
        accountRequest: expect.objectContaining({
          baseUrl: "https://sub2api.example.invalid",
          auth: expect.objectContaining({
            authType: AuthTypeEnum.AccessToken,
            accessToken: ACCOUNT.token,
            userId: ACCOUNT.userId,
          }),
          abortSignal: abortController.signal,
        }),
      },
    )
    expect(fetchSub2ApiAvailableGroupsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        abortSignal: abortController.signal,
        allowAccountCredentialRecovery: true,
        sub2apiAuthSession: expect.any(Object),
        protectionBypassExecution: expect.objectContaining({
          feature: "model_list",
        }),
      }),
    )
    expect(loadModelPriceTableMock).toHaveBeenCalledWith(abortController.signal)
  })

  it("preserves station pricing catalogs through dashboard estimate loading", async () => {
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      { id: "station-model" },
    ])
    fetchSub2ApiAvailableGroupsMock.mockResolvedValueOnce([
      { id: 9, name: "vip", rate_multiplier: 1 },
    ])
    fetchSub2ApiGroupRatesMock.mockResolvedValueOnce({ "9": 1 })
    fetchSub2ApiKeysMock.mockResolvedValueOnce([
      { ...TOKEN, key: "sk-station", group_name: "vip", group_id: 9 },
    ])
    loadModelPriceTableMock.mockResolvedValueOnce({
      source: "synthetic-test",
      models: { "station-model": { input: 1, output: 2 } },
    })
    fetchSub2ApiPricingCatalogsMock.mockResolvedValueOnce({
      channels: [
        {
          platforms: [
            {
              groups: [{ id: 9 }],
              supported_models: [
                {
                  name: "station-model",
                  pricing: {
                    billing_mode: "token",
                    input_price: 0.000003,
                    output_price: 0.000015,
                  },
                },
              ],
            },
          ],
        },
      ],
    })
    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: { ...ACCOUNT, siteType: SITE_TYPES.SUB2API },
      token: { ...TOKEN, key: "sk-station" },
    })
    expect(fetchSub2ApiPricingCatalogsMock).toHaveBeenCalledTimes(1)
    expect(atIndex(result.data, 0).pricingPlan?.rates.input?.amount).toBe(
      0.000003,
    )
    expect(atIndex(result.data, 0).pricingPlan?.rates.output?.amount).toBe(
      0.000015,
    )
  })

  const dashboardAccounts = [
    {
      baseUrl: "https://sub2api.example.invalid",
      authType: AuthTypeEnum.AccessToken,
      token: ACCOUNT.token,
    },
    {
      baseUrl: "https://luna-ai.shop",
      authType: AuthTypeEnum.Cookie,
      token: "",
    },
  ]
  it.each(dashboardAccounts)("prices $authType keys", async (dashboard) => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      {
        id: "example-priced-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
      },
      { id: "example-unpriced-model" },
    ])
    fetchSub2ApiAvailableGroupsMock.mockResolvedValueOnce([
      { id: 9, name: "vip", rate_multiplier: 1.5 },
    ])
    fetchSub2ApiGroupRatesMock.mockResolvedValueOnce({ "9": 2 })
    fetchSub2ApiKeysMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        id: 99,
        key: "sk-real-sub2api-secret",
        group_name: "vip",
        group_id: 9,
      },
    ])
    loadModelPriceTableMock.mockResolvedValueOnce({
      source: "synthetic-test",
      source_date: "2026-06-14",
      models: {
        "example-priced-model": {
          input: 2,
          output: 6,
        },
        "example-unpriced-model": {},
      },
    })

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SUB2API,
        ...dashboard,
      },
      token: {
        ...TOKEN,
        key: "sk-sub2api-****",
      },
    })

    expect(result.model_list_source).toEqual({
      kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
      provider: SITE_TYPES.SUB2API,
      supportsRuntimeModelList: true,
      supportsPricing: true,
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        model_name: "example-priced-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
        token_price_usd_per_million: {
          input: 4,
          output: 12,
        },
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
          precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
          source_date: "2026-06-14",
        },
      }),
      expect.objectContaining({
        model_name: "example-unpriced-model",
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
      }),
    ])
  })

  it("keeps a known group's models without advertising pricing when the price table fails", async () => {
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([{ id: "unpriced" }])
    fetchSub2ApiAvailableGroupsMock.mockResolvedValueOnce([
      { id: 9, name: "vip" },
    ])
    fetchSub2ApiKeysMock.mockResolvedValueOnce([
      { ...TOKEN, group_id: 9, group_name: "vip" },
    ])
    loadModelPriceTableMock.mockRejectedValueOnce(
      new Error("price table offline"),
    )

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: { ...ACCOUNT, siteType: SITE_TYPES.SUB2API },
      token: TOKEN,
    })
    expect(result.model_list_source?.supportsPricing).toBe(false)
    expect(result.data).toMatchObject([
      { model_name: "unpriced", enable_groups: ["9"] },
    ])
  })

  const authTypes = [AuthTypeEnum.AccessToken, AuthTypeEnum.Cookie]
  it.each(authTypes)("skips unbound %s pricing", async (authType) => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      {
        id: "example-runtime-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
      },
    ])

    const result = await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://sub2api.example.invalid",
        authType,
        token: "",
      },
      token: {
        ...TOKEN,
        key: "sk-sub2api-****",
      },
    })

    expect(fetchSub2ApiAvailableGroupsMock).not.toHaveBeenCalled()
    expect(loadModelPriceTableMock).not.toHaveBeenCalled()
    expect(result.model_list_source).toMatchObject({
      kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
      provider: SITE_TYPES.SUB2API,
      supportsPricing: false,
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        model_name: "example-runtime-model",
        vendorEvidence: PUBLISHER_EVIDENCE,
        price_metadata: expect.objectContaining({
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        }),
      }),
    ])
  })

  it("sanitizes a missing Sub2API model catalog capability failure", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.SUB2API,
      family: "sub2api",
    })

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.SUB2API,
          baseUrl: "https://sub2api.example.invalid",
        },
        token: {
          ...TOKEN,
          key: "sk-sub2api-****",
        },
      }),
    ).rejects.toThrow(
      "No model-list source capability is registered for sub2api",
    )

    expect(fetchSub2ApiRuntimeModelsMock).not.toHaveBeenCalled()
  })

  it("redacts the resolved key and base URL when fallback loading fails", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    fetchOpenAICompatibleModelIdsMock.mockRejectedValueOnce(
      new Error("401 for sk-real-secret at https://example.com/v1/models"),
    )

    let caughtError: unknown

    try {
      await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: ACCOUNT,
        token: {
          ...TOKEN,
          models: "",
        },
      })
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(Error)

    const message = caughtError instanceof Error ? caughtError.message : ""
    expect(message).not.toContain("sk-real-secret")
    expect(message).not.toContain("https://example.com")
    expect(message.length).toBeGreaterThan(0)
    expect(message).not.toBe(ACCOUNT_RUNTIME_KEY_FALLBACK_LOAD_FAILED)
  })

  it("redacts account auth secrets when account-scoped pricing fails", async () => {
    const fetchPricingMock = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          "401 for account-token and session=sensitive-cookie at https://example.com/api/pricing",
        ),
      )
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AIHUBMIX,
      account: {
        modelPricing: {
          fetchPricing: fetchPricingMock,
          runtimeKeyFallback:
            MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
        },
      },
    })

    let caughtError: unknown

    try {
      await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.AIHUBMIX,
          cookieAuthSessionCookie: "session=sensitive-cookie",
        },
        token: {
          ...TOKEN,
          models: "",
        },
      })
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(Error)

    const message = caughtError instanceof Error ? caughtError.message : ""
    expect(message).not.toContain("account-token")
    expect(message).not.toContain("session=sensitive-cookie")
    expect(message).not.toContain("https://example.com")
    expect(message.length).toBeGreaterThan(0)
  })

  it("passes abort signals through direct pricing fallback requests", async () => {
    const abortController = new AbortController()
    const fetchPricingMock = vi.fn().mockResolvedValue({
      data: [],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AIHUBMIX,
      account: {
        modelPricing: {
          fetchPricing: fetchPricingMock,
          runtimeKeyFallback:
            MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
        },
      },
    })

    await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
      account: {
        ...ACCOUNT,
        siteType: SITE_TYPES.AIHUBMIX,
      },
      token: {
        ...TOKEN,
        models: "",
      },
      abortSignal: abortController.signal,
    })

    expect(fetchPricingMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
    )
  })

  it("preserves caller aborts from direct pricing fallback requests", async () => {
    const abortController = new AbortController()
    abortController.abort(new DOMException("Aborted", "AbortError"))
    const abortError = new DOMException("Aborted", "AbortError")
    const fetchPricingMock = vi.fn().mockRejectedValueOnce(abortError)
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AIHUBMIX,
      account: {
        modelPricing: {
          fetchPricing: fetchPricingMock,
          runtimeKeyFallback:
            MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
        },
      },
    })

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.AIHUBMIX,
        },
        token: {
          ...TOKEN,
          models: "",
        },
        abortSignal: abortController.signal,
      }),
    ).rejects.toBe(abortError)
  })

  it("preserves structured fallback load failure metadata for analytics", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-secret",
      }),
    )
    const authError = new ApiError(
      "401 for sk-real-secret at https://example.com/v1/models",
      401,
      "https://example.com/v1/models",
      API_ERROR_CODES.HTTP_401,
    )
    fetchOpenAICompatibleModelIdsMock.mockRejectedValueOnce(authError)

    let caughtError: unknown

    try {
      await loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: ACCOUNT,
        token: {
          ...TOKEN,
          models: "",
        },
      })
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(Error)
    expect((caughtError as Error & { cause?: unknown }).cause).toBe(authError)
    expect(
      caughtError instanceof Error ? caughtError.message : "",
    ).not.toContain("sk-real-secret")
  })

  it("surfaces Sub2API runtime key business errors for fallback catalog loading", async () => {
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    const groupDeletedError = new ApiError(
      "API Key 所属分组已删除",
      undefined,
      "/v1/models",
      API_ERROR_CODES.BUSINESS_ERROR,
    )
    fetchSub2ApiRuntimeModelsMock.mockRejectedValueOnce(groupDeletedError)

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.SUB2API,
          baseUrl: "https://sub2api.example.invalid",
        },
        token: {
          ...TOKEN,
          key: "sk-sub2api-****",
        },
      }),
    ).rejects.toMatchObject({
      message: "API Key 所属分组已删除",
      cause: groupDeletedError,
    })
  })

  it("preserves caller aborts during Sub2API dashboard price estimation", async () => {
    const abortController = new AbortController()
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementationOnce(
      async (_account, runtimeKey) => ({
        ...runtimeKey,
        secret: "sk-real-sub2api-secret",
      }),
    )
    fetchSub2ApiRuntimeModelsMock.mockResolvedValueOnce([
      { id: "example-runtime-model" },
    ])
    const abortError = new DOMException("Aborted", "AbortError")
    fetchSub2ApiAvailableGroupsMock.mockImplementationOnce(() => {
      abortController.abort(abortError)
      return Promise.reject(abortError)
    })
    loadModelPriceTableMock.mockRejectedValueOnce(abortError)

    await expect(
      loadAccountRuntimeKeyFallbackPricingResponseFromToken({
        account: {
          ...ACCOUNT,
          siteType: SITE_TYPES.SUB2API,
          baseUrl: "https://sub2api.example.invalid",
        },
        token: {
          ...TOKEN,
          key: "sk-sub2api-****",
        },
        abortSignal: abortController.signal,
      }),
    ).rejects.toBe(abortError)
  })
})
