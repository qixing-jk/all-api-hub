import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createModelPricingQueryKey } from "~/features/ModelList/catalog/modelDataQueryPolicy"
import {
  createAccountSource,
  createAllAccountsSource,
  createProfileSource,
  type ModelManagementSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useAllAccountsModelData } from "~/features/ModelList/catalog/useAllAccountsModelData"
import { useModelData } from "~/features/ModelList/catalog/useModelData"
import {
  buildAccountKeyResourceRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  loadAccountCatalogModelSource,
  loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
} from "~/services/modelList/pricingModel"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  type ProductAnalyticsResult,
  type ProductAnalyticsSourceKind,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum, SiteHealthStatus, type DisplaySiteData } from "~/types"
import { modelListExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildNewApiToken } from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const { toastSuccessMock, toastErrorMock } = vi.hoisted(() => ({
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

const { mockTrackProductAnalyticsActionCompleted } = vi.hoisted(() => ({
  mockTrackProductAnalyticsActionCompleted: vi.fn(),
}))

const {
  mockFetchDisplayAccountRuntimeKeys,
  mockLoadAccountRuntimeKeyFallbackPricingResponse,
} = vi.hoisted(() => ({
  mockFetchDisplayAccountRuntimeKeys: vi.fn(),
  mockLoadAccountRuntimeKeyFallbackPricingResponse: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}))

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/productAnalytics/actions")>()

  return {
    ...actual,
    trackProductAnalyticsActionCompleted: (...args: unknown[]) =>
      mockTrackProductAnalyticsActionCompleted(...args),
  }
})

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()
    const { buildNewApiRuntimeKey } =
      await import("~~/tests/test-utils/accountKeyFixtures")
    const { buildAccountRuntimeKeyAccount, buildServiceCredentialRuntimeKey } =
      await import("~/services/accounts/keys/accountRuntimeKeys")

    return {
      ...actual,
      fetchDisplayAccountRuntimeKeys: async (
        ...args: Parameters<typeof actual.fetchDisplayAccountRuntimeKeys>
      ) => {
        const [account] = args
        const runtimeKeys: (AccountRuntimeKey | NewApiToken)[] =
          await mockFetchDisplayAccountRuntimeKeys(...args)
        return runtimeKeys.map((runtimeKey) =>
          "source" in runtimeKey
            ? runtimeKey
            : account.siteType === SITE_TYPES.SHAREDCHAT
              ? buildServiceCredentialRuntimeKey(
                  buildAccountRuntimeKeyAccount(account),
                  {
                    kind: "singleton_service_key",
                    service: "codex",
                    label: runtimeKey.name,
                    key: runtimeKey.key,
                    baseUrl: account.baseUrl,
                    isAuthenticated: true,
                  },
                )
              : buildNewApiRuntimeKey(account, runtimeKey),
        )
      },
    }
  },
)

const modelListKeyRead = expect.objectContaining({
  protectionBypassExecution: modelListExecution,
})

const mockFetchApiCredentialModelIds = vi.fn()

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
        mockFetchApiCredentialModelIds(...args),
    }
  },
)

vi.mock("~/services/modelList/accountSources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/modelList/accountSources")>()

  return {
    ...actual,
    ACCOUNT_RUNTIME_KEY_FALLBACK_LOAD_FAILED:
      "ACCOUNT_RUNTIME_KEY_FALLBACK_LOAD_FAILED",
    loadAccountRuntimeKeyFallbackPricingResponse: (...args: unknown[]) =>
      mockLoadAccountRuntimeKeyFallbackPricingResponse(...args),
  }
})

const createDisplayAccount = (
  overrides: Partial<DisplaySiteData>,
): DisplaySiteData => ({
  id: "account",
  name: "Account",
  username: "user",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  todayStatsAvailability: buildCompleteTodayStatsAvailability(),
  health: { status: SiteHealthStatus.Healthy },
  siteType: SITE_TYPES.UNKNOWN,
  baseUrl: "https://example.com",
  token: "token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
  ...overrides,
})

const createMockSiteTypeCapabilities = (
  fetchPricing: ReturnType<typeof vi.fn>,
  overrides: {
    siteType?: DisplaySiteData["siteType"]
    modelPricing?: false
    modelCatalog?: false
    keyResourceManagement?: false
    serviceCredential?: false
  } = {},
) => {
  const shouldIncludeKeyManagement =
    overrides.keyResourceManagement !== false &&
    (!overrides.siteType ||
      overrides.siteType === SITE_TYPES.NEW_API ||
      overrides.siteType === SITE_TYPES.SUB2API)

  return {
    siteType: overrides.siteType ?? SITE_TYPES.NEW_API,
    account: {
      ...(overrides.modelPricing === false
        ? {}
        : {
            modelPricing: {
              fetchPricing,
            },
          }),
      ...(overrides.siteType === SITE_TYPES.SUB2API &&
      overrides.modelPricing === false &&
      overrides.modelCatalog !== false
        ? {
            modelCatalog: {
              fetchModels: vi.fn(),
            },
          }
        : {}),
      ...(shouldIncludeKeyManagement
        ? {
            keyResourceManagement: {},
          }
        : {}),
      ...(overrides.siteType === SITE_TYPES.SHAREDCHAT &&
      overrides.serviceCredential !== false
        ? {
            serviceCredential: {
              fetch: vi.fn(),
            },
          }
        : {}),
    },
  } as ReturnType<typeof getSiteTypeCapabilities>
}

const createProviderCatalogModelListSource = () => ({
  kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
  provider: SITE_TYPES.OPENROUTER,
  supportsRuntimeModelList: false,
  supportsPricing: true,
  actionPolicy: {
    supportsGroupFiltering: false,
    supportsAccountSummary: false,
    supportsTokenCompatibility: false,
    supportsCredentialVerification: false,
    supportsBatchCredentialVerification: false,
    supportsCliVerification: false,
  },
})

const createProviderCatalogModel = (modelName: string) => ({
  model_name: modelName,
  quota_type: 0,
  model_ratio: 0,
  model_price: 0,
  token_price_usd_per_million: { input: 1, output: 2 },
  price_metadata: {
    source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
    precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
  },
  completion_ratio: 1,
  enable_groups: [],
  supported_endpoint_types: [],
})

const createWrapper = (
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        retryDelay: 0,
      },
    },
  }),
) => {
  return ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={testI18n}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </I18nextProvider>
  )
}

const expectLastModelDataAnalyticsCompletion = (expected: {
  result: ProductAnalyticsResult
  sourceKind: ProductAnalyticsSourceKind
  modelCount?: number
  successCount?: number
  failureCount?: number
  errorCategory?: string
  failureStage?: string
  failureReason?: string
  siteType?: string
  requestedAuthMode?: string
  apiType?: string
  cacheHit?: boolean
  fallbackAvailable?: boolean
  fallbackUsed?: boolean
}) => {
  const lastCall = mockTrackProductAnalyticsActionCompleted.mock.lastCall?.[0]

  expect(lastCall).toEqual({
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
    actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelPricingData,
    surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListPage,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    result: expected.result,
    ...(expected.errorCategory
      ? { errorCategory: expected.errorCategory }
      : {}),
    diagnostics: {
      context: {
        sourceKind: expected.sourceKind,
        ...(expected.siteType ? { siteType: expected.siteType } : {}),
        ...(expected.requestedAuthMode
          ? { requestedAuthMode: expected.requestedAuthMode }
          : {}),
        ...(expected.apiType ? { apiType: expected.apiType } : {}),
      },
      ...(typeof expected.cacheHit === "boolean" ||
      typeof expected.fallbackAvailable === "boolean" ||
      typeof expected.fallbackUsed === "boolean"
        ? {
            execution: {
              ...(typeof expected.cacheHit === "boolean"
                ? { cacheHit: expected.cacheHit }
                : {}),
              ...(typeof expected.fallbackAvailable === "boolean"
                ? { fallbackAvailable: expected.fallbackAvailable }
                : {}),
              ...(typeof expected.fallbackUsed === "boolean"
                ? { fallbackUsed: expected.fallbackUsed }
                : {}),
            },
          }
        : {}),
      ...(typeof expected.modelCount === "number" ||
      typeof expected.successCount === "number" ||
      typeof expected.failureCount === "number"
        ? {
            outcome: {
              ...(typeof expected.modelCount === "number"
                ? { modelCount: expected.modelCount }
                : {}),
              ...(typeof expected.successCount === "number"
                ? { successCount: expected.successCount }
                : {}),
              ...(typeof expected.failureCount === "number"
                ? { failureCount: expected.failureCount }
                : {}),
            },
          }
        : {}),
      ...(expected.errorCategory ||
      expected.failureStage ||
      expected.failureReason
        ? {
            failure: {
              ...(expected.errorCategory
                ? { category: expected.errorCategory }
                : {}),
              ...(expected.failureStage
                ? { stage: expected.failureStage }
                : {}),
              ...(expected.failureReason
                ? { reason: expected.failureReason }
                : {}),
            },
          }
        : {}),
    },
  })
  expect(lastCall).not.toHaveProperty("error")
  expect(lastCall).not.toHaveProperty("message")
  expect(lastCall).not.toHaveProperty("accountId")
  expect(lastCall).not.toHaveProperty("accountName")
  expect(lastCall).not.toHaveProperty("profileName")
  expect(lastCall).not.toHaveProperty("baseUrl")
  expect(lastCall).not.toHaveProperty("modelId")
}

describe("useModelData all-accounts loading", () => {
  beforeEach(() => {
    mockFetchApiCredentialModelIds.mockReset()
    mockFetchDisplayAccountRuntimeKeys.mockReset()
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockReset()
    mockTrackProductAnalyticsActionCompleted.mockReset()
    vi.mocked(getSiteTypeCapabilities).mockReset()
  })

  it("does not fetch all-account pricing until selectedAccount is 'all'", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    const fetchPricing = vi.fn().mockResolvedValue({
      data: [],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    const mockedgetSiteTypeCapabilities = vi.mocked(getSiteTypeCapabilities)
    mockedgetSiteTypeCapabilities.mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "a",
        baseUrl: "https://a.example.com",
        userId: "1",
      }),
      createDisplayAccount({
        id: "b",
        baseUrl: "https://b.example.com",
        userId: "2",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: null,
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    // Yield at least one tick; with the pre-fix behaviour this would start queries immediately.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fetchPricing).not.toHaveBeenCalled()
  })

  it("fetches all-account pricing when selectedAccount is 'all'", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    const fetchPricing = vi.fn().mockResolvedValue({
      data: [],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    const mockedgetSiteTypeCapabilities = vi.mocked(getSiteTypeCapabilities)
    mockedgetSiteTypeCapabilities.mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "a",
        baseUrl: "https://a.example.com",
        userId: "1",
      }),
      createDisplayAccount({
        id: "b",
        baseUrl: "https://b.example.com",
        userId: "2",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(2))
    const calledAccountIds = fetchPricing.mock.calls.map(
      (call) => call[0]?.accountId,
    )
    expect(calledAccountIds).toEqual(expect.arrayContaining(["a", "b"]))
  })

  const pricedCatalog = (model: string) => ({
    data: [createProviderCatalogModel(model)],
    groupRatios: {},
    success: true,
    groupAccess: {
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
      usableGroups: [],
    },
  })

  it("updates favorite observation times independently of unchanged aggregate prices", async () => {
    const account = createDisplayAccount({ id: "same-price" })
    const accounts = [account]
    const catalog = pricedCatalog("unchanged")
    const fetchPricing = vi.fn().mockResolvedValue(catalog)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const read = vi
      .spyOn(modelPricingCache, "get")
      .mockResolvedValueOnce(catalog)
    onTestFinished(() => read.mockRestore())
    const { result, rerender } = renderHook(
      () =>
        useModelData({ selectedSource: createAllAccountsSource(), accounts }),
      { wrapper: createWrapper() },
    )
    const observedAt = () => result.current.catalogTimes?.get(account.id)
    await waitFor(() => expect(observedAt()).toBe(0))
    expect(fetchPricing).not.toHaveBeenCalled()
    const initial = result.current.pricingContexts

    await act(() => result.current.loadPricingData())
    await waitFor(() => expect(observedAt()).toBeGreaterThan(0))
    const first = observedAt()!
    await act(() => result.current.loadPricingData())
    await waitFor(() => expect(observedAt()).toBeGreaterThan(first))
    expect(result.current.pricingContexts).toBe(initial)

    const times = result.current.catalogTimes
    rerender()
    expect(result.current.catalogTimes).toBe(times)
  })

  it("keeps a stable aggregate across observer renders and rebinds edited accounts in order", async () => {
    const accounts = ["first", "second"].map((id) =>
      createDisplayAccount({ id }),
    )
    const fetchPricing = vi.fn().mockResolvedValue(pricedCatalog("original"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const { result, rerender } = renderHook(
      (current: DisplaySiteData[]) =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts: current,
        }),
      { initialProps: accounts, wrapper: createWrapper() },
    )
    await waitFor(() => expect(result.current.pricingContexts).toHaveLength(2))
    const initial = result.current.pricingContexts
    rerender(accounts)
    expect(result.current.pricingContexts).toBe(initial)

    const edited = accounts
      .map((account) => ({ ...account, name: account.id, exchangeRate: 4 }))
      .reverse()
    rerender(edited)
    expect(
      result.current.pricingContexts.map(({ account }) => account),
    ).toEqual(edited)
    expect(fetchPricing).toHaveBeenCalledTimes(2)
  })

  const switchProfile = (id: string) =>
    createProfileSource({
      id,
      name: "Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "fixture",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

  it.each(["single", "profile", "shared"])(
    "resumes only observed pricing after an offline switch to %s",
    async (destination) => {
      const a = createDisplayAccount({ id: "paused-a" })
      const b = createDisplayAccount({ id: "paused-b" })
      const accounts = [a, b]
      const fetchPricing = vi.fn().mockResolvedValue(pricedCatalog("price"))
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing),
      )
      mockFetchApiCredentialModelIds.mockResolvedValue(["profile-model"])
      const wrapper = createWrapper()
      const observe = (initialProps: ModelManagementSource) =>
        renderHook(
          (selectedSource) => useModelData({ accounts, selectedSource }),
          { initialProps, wrapper },
        )
      onlineManager.setOnline(false)
      try {
        const view = observe(createAllAccountsSource())
        const shared =
          destination === "shared" ? observe(createAccountSource(a)) : null
        view.rerender(
          destination === "profile"
            ? switchProfile("offline-profile")
            : createAccountSource(b),
        )
        expect(fetchPricing).not.toHaveBeenCalled()
        await act(async () => onlineManager.setOnline(true))
        await waitFor(() => {
          expect(view.result.current.pricingData?.data[0]?.model_name).toBe(
            destination === "profile" ? "profile-model" : "price",
          )
          if (shared)
            expect(shared.result.current.pricingData?.data[0]?.model_name).toBe(
              "price",
            )
        })
        const ids = () =>
          fetchPricing.mock.calls.map(([request]) => request.accountId).sort()
        expect(ids()).toEqual(
          destination === "profile" ? [] : shared ? [a.id, b.id] : [b.id],
        )
        view.rerender(createAllAccountsSource())
        await waitFor(() =>
          expect(view.result.current.pricingContexts).toHaveLength(2),
        )
        expect(ids()).toEqual([a.id, b.id])
      } finally {
        onlineManager.setOnline(true)
      }
    },
  )

  it("drops paused pricing when the last view unmounts offline", async () => {
    const accounts = [createDisplayAccount({ id: "unmounted" })]
    const fetchPricing = vi.fn().mockResolvedValue(pricedCatalog("price"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const client = new QueryClient()
    // Keep the app client listening to reconnect after the view is gone.
    client.mount()
    onlineManager.setOnline(false)
    try {
      const view = renderHook(
        () =>
          useModelData({ accounts, selectedSource: createAllAccountsSource() }),
        { wrapper: createWrapper(client) },
      )
      const paused = () =>
        client.getQueryCache().findAll({ fetchStatus: "paused" })
      expect(paused()).toHaveLength(1)
      view.unmount()
      await act(async () => onlineManager.setOnline(true))
      expect(paused()).toHaveLength(0)
      expect(fetchPricing).not.toHaveBeenCalled()
    } finally {
      onlineManager.setOnline(true)
      client.unmount()
      client.clear()
    }
  })

  it("does not fetch an abandoned offline profile on reconnect", async () => {
    const account = createDisplayAccount({ id: "online-target" })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(
        vi.fn().mockResolvedValue(pricedCatalog("live")),
      ),
    )
    const accounts = [account]
    onlineManager.setOnline(false)
    try {
      const view = renderHook(
        (selectedSource: ModelManagementSource) =>
          useModelData({ accounts, selectedSource }),
        {
          initialProps: switchProfile(
            "paused-profile",
          ) as ModelManagementSource,
          wrapper: createWrapper(),
        },
      )
      view.rerender(createAccountSource(account))
      await act(async () => onlineManager.setOnline(true))
      await waitFor(() =>
        expect(view.result.current.pricingData?.data[0]?.model_name).toBe(
          "live",
        ),
      )
      expect(mockFetchApiCredentialModelIds).not.toHaveBeenCalled()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it("releases only the last aggregate observer when switching to a profile", async () => {
    const account = createDisplayAccount({ id: "aggregate-to-profile" })
    const pending = createDeferred<ReturnType<typeof pricedCatalog>>()
    const fetchPricing = vi.fn().mockReturnValue(pending.promise)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    mockFetchApiCredentialModelIds.mockResolvedValue(["profile-model"])
    const profile = switchProfile("profile-switch")
    const wrapper = createWrapper()
    const observe = () =>
      renderHook(
        (all: boolean) =>
          useModelData({
            accounts: [account],
            selectedSource: all ? createAllAccountsSource() : profile,
          }),
        { initialProps: true, wrapper },
      )
    const first = observe()
    const second = observe()
    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(1))
    const { abortSignal } = fetchPricing.mock.calls[0]![0]
    first.rerender(false)
    expect(abortSignal.aborted).toBe(false)
    second.rerender(false)
    expect(abortSignal.aborted).toBe(true)
    await act(async () => pending.resolve(pricedCatalog("abandoned")))
    await waitFor(() =>
      expect(second.result.current.pricingData?.data[0]?.model_name).toBe(
        "profile-model",
      ),
    )
    expect(mockTrackProductAnalyticsActionCompleted).not.toHaveBeenCalledWith(
      expect.objectContaining({ result: PRODUCT_ANALYTICS_RESULTS.Failure }),
    )
  })

  it("reuses dispatched prices across multiple selections but releases queued work", async () => {
    const first = createDisplayAccount({ id: "first" })
    const other = createDisplayAccount({
      id: "other",
      baseUrl: "https://other.example",
    })
    const queued = createDisplayAccount({ id: "queued" })
    const accounts = [first, other, queued]
    const pending = createDeferred<void>()
    const fetchPricing = vi.fn(async ({ accountId, fetchObserver }) => {
      if (accountId !== queued.id) fetchObserver?.onDispatch()
      await pending.promise
      return pricedCatalog(accountId)
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const { result, rerender } = renderHook(
      (selectedSource: ModelManagementSource) =>
        useModelData({ accounts, selectedSource }),
      {
        initialProps: createAllAccountsSource() as ModelManagementSource,
        wrapper: createWrapper(),
      },
    )
    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(3))
    rerender(createAccountSource(first))
    rerender(createAccountSource(other))
    expect(
      fetchPricing.mock.calls.map(([req]) => req.abortSignal.aborted),
    ).toEqual([false, false, true])
    rerender(createAllAccountsSource())
    await act(async () => pending.resolve())
    await waitFor(() => expect(result.current.pricingContexts).toHaveLength(3))
    expect(fetchPricing.mock.calls.map(([req]) => req.accountId)).toEqual([
      "first",
      "other",
      "queued",
      "queued",
    ])
  })

  it("releases a retained price after it settles so the cache can collect it", async () => {
    const accounts = ["selected", "retained"].map((id) =>
      createDisplayAccount({ id }),
    )
    const pending = createDeferred<void>()
    const fetchPricing = vi.fn(async ({ accountId, fetchObserver }) => {
      fetchObserver.onDispatch()
      await pending.promise
      return pricedCatalog(accountId)
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: 0 } },
    })
    const { result, rerender } = renderHook(
      (selectedSource: ModelManagementSource) =>
        useModelData({ accounts, selectedSource }),
      {
        initialProps: createAllAccountsSource() as ModelManagementSource,
        wrapper: createWrapper(client),
      },
    )
    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(2))
    rerender(createAccountSource(accounts[0]!))
    await act(async () => pending.resolve())
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe("selected"),
    )
    expect(fetchPricing.mock.calls[1]![0].abortSignal.aborted).toBe(false)
    await waitFor(() =>
      expect(
        client.getQueryState(createModelPricingQueryKey(accounts[1])),
      ).toBeUndefined(),
    )
  })

  it.each([
    "stalled",
    "retry stalled",
    "parallel stalled",
    "parallel one received",
    "all active",
    "responded",
    "target dispatched",
    "shared settled",
  ])(
    "yields only a stalled slot for a waiting selection, protecting active views and received prices (%s)",
    async (state) => {
      const accounts = ["shared", "stalled", "target", "remote"].map((id) =>
        createDisplayAccount({
          id,
          baseUrl:
            id === "remote" ? "https://other.example" : "https://example.com",
        }),
      )
      const pending = createDeferred<void>()
      const shared = createDeferred<void>()
      const fetchPricing = vi.fn(async ({ accountId, fetchObserver }) => {
        if (accountId !== "target" || state === "target dispatched")
          fetchObserver.onDispatch()
        // BananaRouter reads the model list and account groups concurrently.
        if (accountId === "stalled" && state.startsWith("parallel")) {
          fetchObserver.onDispatch()
          if (state === "parallel one received") fetchObserver.onSettled()
        }
        if (accountId === "stalled" && state === "retry stalled") {
          fetchObserver.onSettled()
          fetchObserver.onDispatch()
        }
        if (accountId === "stalled" && state === "responded")
          fetchObserver.onSettled()
        await (accountId === "shared" ? shared : pending).promise
        return pricedCatalog(accountId)
      })
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing),
      )
      const wrapper = createWrapper()
      const { rerender } = renderHook(
        (selectedSource: ModelManagementSource) =>
          useModelData({ accounts, selectedSource }),
        {
          initialProps: createAllAccountsSource() as ModelManagementSource,
          wrapper,
        },
      )
      renderHook(
        () =>
          useModelData({
            accounts,
            selectedSource: createAccountSource(accounts[0]!),
          }),
        { wrapper },
      )
      await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(4))
      if (state === "all active")
        renderHook(
          () =>
            useModelData({
              accounts,
              selectedSource: createAccountSource(accounts[1]!),
            }),
          { wrapper },
        )
      const cancelled = () =>
        fetchPricing.mock.calls
          .filter(([request]) => request.abortSignal.aborted)
          .map(([request]) => request.accountId)
      vi.useFakeTimers()
      try {
        rerender(createAccountSource(accounts[2]!))
        expect(cancelled()).toEqual([])
        await act(async () => {
          if (state === "shared settled" || state === "parallel stalled")
            shared.resolve()
          await vi.advanceTimersByTimeAsync(349)
        })
        expect(cancelled()).toEqual([])
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1)
        })
        expect(cancelled()).toEqual(
          [
            "stalled",
            "retry stalled",
            "parallel stalled",
            "parallel one received",
          ].includes(state)
            ? ["stalled"]
            : [],
        )
      } finally {
        vi.useRealTimers()
        await act(async () => {
          shared.resolve()
          pending.resolve()
        })
      }
    },
  )

  it("keeps the selected direct request and drops obsolete results on a quick return", async () => {
    const selected = createDisplayAccount({ id: "switch-selected" })
    const other = createDisplayAccount({ id: "switch-other" })
    const accounts = [selected, other]
    const current = createDeferred<ReturnType<typeof pricedCatalog>>()
    const obsolete = createDeferred<ReturnType<typeof pricedCatalog>>()
    const fetchPricing = vi
      .fn()
      .mockReturnValueOnce(current.promise)
      .mockReturnValueOnce(obsolete.promise)
      .mockResolvedValue(pricedCatalog("restarted"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const { result, rerender } = renderHook(
      (all: boolean) =>
        useModelData({
          accounts,
          selectedSource: all
            ? createAllAccountsSource()
            : createAccountSource(selected),
        }),
      { initialProps: true, wrapper: createWrapper() },
    )
    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(2))
    rerender(false)
    expect(fetchPricing.mock.calls[1]![0].abortSignal.aborted).toBe(true)
    expect(fetchPricing.mock.calls[0]![0].abortSignal.aborted).toBe(false)
    rerender(true)
    // A delayed adapter notification must not revive the cancelled attempt.
    fetchPricing.mock.calls[1]![0].fetchObserver.onDispatch()
    await act(async () => current.resolve(pricedCatalog("retained")))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => obsolete.resolve(pricedCatalog("old")))
    expect(
      result.current.pricingContexts.map(
        ({ pricing }) => pricing.data[0]?.model_name,
      ),
    ).toEqual(["retained", "restarted"])
    expect(fetchPricing).toHaveBeenCalledTimes(3)
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      failureCount: 0,
      successCount: 2,
      modelCount: 2,
    })
  })

  it("does not let a late public response replace a newer selected catalog", async () => {
    const sourceId = "public-late-response"
    const key = "provider-catalog|" + sourceId
    const response = (name: string) => ({
      ...pricedCatalog(name),
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })
    const obsolete = createDeferred<ReturnType<typeof response>>()
    const fetchPricing = vi
      .fn()
      .mockReturnValueOnce(obsolete.promise)
      .mockResolvedValueOnce(response("fresh"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: sourceId,
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing,
        },
      },
    } as ReturnType<typeof getSiteTypeCapabilities>)
    const account = createDisplayAccount({
      id: "switch-catalog",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const { result, rerender } = renderHook(
      (all: boolean) =>
        useModelData({
          accounts: [account],
          selectedSource: all
            ? createAllAccountsSource()
            : createAccountSource(account),
        }),
      { initialProps: true, wrapper: createWrapper() },
    )
    await waitFor(() => expect(fetchPricing).toHaveBeenCalledOnce())
    rerender(false)
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe("fresh"),
    )
    await act(async () => obsolete.resolve(response("old")))
    expect((await modelPricingCache.get(key))?.data[0]?.model_name).toBe(
      "fresh",
    )
  })

  it("keeps valid direct prices on refresh failure, then shares the retry with both views", async () => {
    const account = createDisplayAccount({ id: "switch-retry" })
    let failing = false
    let current = "before"
    const fetchPricing = vi.fn(async () => {
      if (failing) throw new Error("temporary outage")
      return pricedCatalog(current)
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const { result, rerender } = renderHook(
      (all: boolean) =>
        useModelData({
          accounts: [account],
          selectedSource: all
            ? createAllAccountsSource()
            : createAccountSource(account),
        }),
      { initialProps: false, wrapper: createWrapper() },
    )
    const model = () =>
      result.current.pricingContexts[0]?.pricing.data[0]?.model_name
    await waitFor(() => expect(model()).toBe("before"))
    rerender(true)
    failing = true
    await act(async () => result.current.loadPricingData())
    await waitFor(() =>
      expect(result.current.accountQueryStates[0]?.hasError).toBe(true),
    )
    expect(model()).toBe("before")
    failing = false
    current = "after"
    await act(async () => result.current.retryFailedAccounts?.())
    await waitFor(() => expect(model()).toBe("after"))
    expect(result.current.accountQueryStates[0]?.hasError).toBe(false)
    rerender(false)
    expect(model()).toBe("after")
    expect(result.current.loadErrorMessage).toBeNull()
    expect(fetchPricing).toHaveBeenCalledTimes(4)
  })

  it("keeps all refresh targets while aggregate observers are inactive", async () => {
    const accounts = ["inactive-first", "inactive-second"].map((id) =>
      createDisplayAccount({ id }),
    )
    const fetchPricing = vi.fn().mockResolvedValue(pricedCatalog("original"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const { result, rerender } = renderHook(
      (active: boolean) => useAllAccountsModelData(accounts, active),
      { initialProps: true, wrapper: createWrapper() },
    )
    await waitFor(() => expect(result.current.pricingContexts).toHaveLength(2))
    rerender(false)
    fetchPricing.mockResolvedValue(pricedCatalog("refreshed"))
    await act(async () => result.current.loadPricingData())
    expect(fetchPricing).toHaveBeenCalledTimes(2)
    rerender(true)
    await waitFor(() =>
      expect(
        result.current.pricingContexts.map(
          ({ pricing }) => pricing.data[0]?.model_name,
        ),
      ).toEqual(["refreshed", "refreshed"]),
    )
  })

  it.each(["single", "all"] as const)(
    "refreshes the inactive %s catalog when its source is selected again",
    async (scope) => {
      const account = createDisplayAccount({
        id: `inactive-${scope}`,
        siteType: SITE_TYPES.SUB2API,
      })
      const source =
        scope === "all"
          ? createAllAccountsSource()
          : createAccountSource(account)
      const fetchPricing = vi
        .fn()
        .mockResolvedValueOnce(pricedCatalog("before"))
        .mockResolvedValueOnce(pricedCatalog("after"))
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing, {
          siteType: SITE_TYPES.SUB2API,
        }),
      )
      const { result, rerender } = renderHook(
        (active: boolean) =>
          useModelData({
            accounts: [account],
            selectedSource: active ? source : null,
          }),
        { initialProps: true, wrapper: createWrapper() },
      )
      const model = () =>
        result.current.pricingContexts[0]?.pricing.data[0]?.model_name
      await waitFor(() => expect(model()).toBe("before"))
      const invalidation = createDeferred<void>()
      const invalidate = vi
        .spyOn(modelPricingCache, "invalidate")
        .mockReturnValueOnce(invalidation.promise)
      try {
        const pending = result.current.loadPricingData()
        rerender(false)
        await act(async () => {
          invalidation.resolve()
          await pending
        })
        expect(fetchPricing).toHaveBeenCalledTimes(1)
        rerender(true)
        await waitFor(() => expect(model()).toBe("after"))
      } finally {
        invalidate.mockRestore()
      }
    },
  )

  it("does not refetch the next account when a plaza retry invalidates its cache slowly", async () => {
    const accounts = ["plaza-a", "plaza-b"].map((id) =>
      createDisplayAccount({ id, siteType: SITE_TYPES.SUB2API }),
    )
    const fetchPricing = vi
      .fn()
      .mockImplementation(async ({ accountId }) => pricedCatalog(accountId))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.SUB2API,
      }),
    )
    const { result, rerender } = renderHook(
      (index: number) =>
        useModelData({
          accounts,
          selectedSource: createAccountSource(atIndex(accounts, index)),
        }),
      { initialProps: 0, wrapper: createWrapper() },
    )
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe("plaza-a"),
    )
    const invalidation = createDeferred<void>()
    const invalidate = vi
      .spyOn(modelPricingCache, "invalidate")
      .mockReturnValueOnce(invalidation.promise)
    try {
      let retry: Promise<void>
      act(() => {
        retry = result.current.accountFallback!.retryPrimary!()
      })
      expect(result.current.isLoading).toBe(true)
      expect(fetchPricing).toHaveBeenCalledTimes(1)
      rerender(1)
      await waitFor(() =>
        expect(result.current.pricingData?.data[0]?.model_name).toBe("plaza-b"),
      )
      expect(result.current.isLoading).toBe(false)
      const read = vi.spyOn(modelPricingCache, "get")
      try {
        await act(async () => {
          invalidation.resolve()
          await retry
        })
        expect(read).not.toHaveBeenCalled()
        expect(fetchPricing).toHaveBeenCalledTimes(2)
      } finally {
        read.mockRestore()
      }
    } finally {
      invalidate.mockRestore()
    }
  })

  it("requests new plaza data even if persisted cache invalidation is a no-op", async () => {
    const account = createDisplayAccount({
      id: "plaza-stale",
      siteType: SITE_TYPES.SUB2API,
    })
    const fetchPricing = vi
      .fn()
      .mockResolvedValueOnce(pricedCatalog("initial"))
      .mockResolvedValueOnce(pricedCatalog("refreshed"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.SUB2API,
      }),
    )
    const { result } = renderHook(
      () =>
        useModelData({
          accounts: [account],
          selectedSource: createAccountSource(account),
        }),
      { wrapper: createWrapper() },
    )
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe("initial"),
    )
    const invalidate = vi
      .spyOn(modelPricingCache, "invalidate")
      .mockRejectedValueOnce(new Error("invalidation failed"))
      .mockResolvedValueOnce(undefined)
    try {
      await act(async () => {
        await expect(
          result.current.accountFallback!.retryPrimary!(),
        ).rejects.toThrow("invalidation failed")
      })
      expect(result.current.isLoading).toBe(false)
      await act(async () => {
        await result.current.accountFallback!.retryPrimary!()
      })
      expect(fetchPricing).toHaveBeenCalledTimes(2)
      await waitFor(() =>
        expect(result.current.pricingData?.data[0]?.model_name).toBe(
          "refreshed",
        ),
      )
      expect(result.current.isLoading).toBe(false)
    } finally {
      invalidate.mockRestore()
    }
  })

  it("keeps the oldest retained data timestamp after an all-accounts refresh fails", async () => {
    const later = createDeferred<ReturnType<typeof pricedCatalog>>()
    let refreshing = false
    const fetchPricing = vi.fn().mockImplementation(async ({ accountId }) => {
      if (accountId === "all-retained-time") {
        if (refreshing) throw new Error("refresh failed")
        return pricedCatalog("retained")
      }
      return refreshing ? pricedCatalog("updated") : later.promise
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const accounts = ["all-retained-time", "all-newer-time"].map((id) =>
      createDisplayAccount({ id }),
    )
    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => expect(result.current.pricingContexts).toHaveLength(1))
    const successfulLoadAt = result.current.dataUpdatedAt
    expect(successfulLoadAt).toBeGreaterThan(0)
    await waitFor(() => expect(Date.now()).toBeGreaterThan(successfulLoadAt!))
    later.resolve(pricedCatalog("newer"))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.dataUpdatedAt).toBe(successfulLoadAt)

    refreshing = true
    await act(async () => {
      await result.current.loadPricingData()
    })

    await waitFor(() => expect(result.current.loadErrorMessage).toBeTruthy())
    expect(
      result.current.pricingContexts
        .map((context) => context.pricing.data[0]?.model_name)
        .sort(),
    ).toEqual(["retained", "updated"])
    expect(result.current.dataUpdatedAt).toBe(successfulLoadAt)
  })

  it("refreshes one favorite through catalog fallback without reloading active query data", async () => {
    const catalog = (price: number) => ({
      data: [
        { model_name: "gpt-4o", model_ratio: price },
        { model_name: "unrelated-model", model_ratio: 99 },
      ],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    })
    const fetchPricing = vi
      .fn()
      .mockResolvedValueOnce(catalog(1))
      .mockResolvedValueOnce(catalog(2))
      .mockResolvedValueOnce(catalog(3))
      .mockResolvedValueOnce(catalog(4))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const accounts = [
      createDisplayAccount({ id: "a", baseUrl: "https://a.example.com" }),
      createDisplayAccount({ id: "b", baseUrl: "https://b.example.com" }),
    ]
    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(2))
    const before = result.current.pricingContexts.map(
      (context) => context.pricing.data[0]?.model_ratio,
    )

    let outcome: Awaited<
      ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
    >
    await act(async () => {
      outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (modelId) => modelId,
      )
    })

    expect(fetchPricing).toHaveBeenCalledTimes(4)
    expect(outcome!.successfulContexts).toHaveLength(2)
    expect(
      outcome!.successfulContexts.every(
        (context) =>
          context.pricing.data.length === 1 &&
          context.pricing.data[0]?.model_name === "gpt-4o",
      ),
    ).toBe(true)
    expect(
      result.current.pricingContexts.map(
        (context) => context.pricing.data[0]?.model_ratio,
      ),
    ).toEqual(before)
    await waitFor(() => {
      expect(result.current.refreshPricingContexts).toHaveLength(2)
    })

    fetchPricing.mockResolvedValue(catalog(5))
    await act(async () => {
      await result.current.refreshModelPricingData!(
        "unrelated-model",
        (id) => id,
      )
    })
    expect(
      result.current.refreshPricingContexts.map(
        ({ pricing }) => pricing.data[0]?.model_ratio,
      ),
    ).toEqual([3, 4, 99, 99])
    await act(async () => {
      await result.current.refreshModelPricingData!("gpt-4o", (id) => id)
    })
    expect(
      result.current.refreshPricingContexts
        .map(({ pricing }) => pricing.data[0]?.model_ratio)
        .sort(),
    ).toEqual([5, 5, 99, 99])
  })

  it("loads a selected provider catalog without passing saved account secrets", async () => {
    const cacheKey = "provider-catalog|example-provider-public"
    await modelPricingCache.invalidate(cacheKey)

    try {
      const fetchProviderPricing = vi.fn().mockResolvedValue({
        data: [createProviderCatalogModel("example/provider-model")],
        groupRatios: {},
        success: true,
        groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
        model_list_source: createProviderCatalogModelListSource(),
      })
      const providerModelCatalog = {
        source: {
          id: "example-provider-public",
          provider: SITE_TYPES.OPENROUTER,
          displayName: "Example Provider",
          cacheTtlMs: 300000,
        },
        fetchPricing: fetchProviderPricing,
      }
      vi.mocked(getSiteTypeCapabilities).mockReturnValue({
        siteType: SITE_TYPES.OPENROUTER,
        account: { providerModelCatalog },
      } as any)
      const account = createDisplayAccount({
        id: "provider-account",
        name: "Saved provider account",
        siteType: SITE_TYPES.OPENROUTER,
        baseUrl: "https://provider-console.example.invalid",
        token: "management-secret-placeholder",
        userId: "provider-user-placeholder",
      })

      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() => {
        expect(result.current.pricingData?.data[0]?.model_name).toBe(
          "example/provider-model",
        )
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(1)
      expect(fetchProviderPricing).toHaveBeenCalledWith({
        abortSignal: expect.any(AbortSignal),
      })
      expect(result.current.pricingContexts).toEqual([
        {
          account,
          pricing: expect.objectContaining({
            data: [
              expect.objectContaining({ model_name: "example/provider-model" }),
            ],
          }),
          sourceIdentity: {
            kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG,
            id: "provider-catalog:example-provider-public",
            provider: SITE_TYPES.OPENROUTER,
            providerName: "Example Provider",
          },
        },
      ])
    } finally {
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("reuses and refreshes one provider catalog across account and aggregate query scopes", async () => {
    const sourceId = "shared-provider-cache"
    const cacheKey = `provider-catalog|${sourceId}`
    const createProviderPricing = (modelName: string) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })
    const fetchProviderPricing = vi
      .fn()
      .mockResolvedValueOnce(createProviderPricing("example/cached-model"))
      .mockResolvedValueOnce(createProviderPricing("example/refreshed-model"))
      .mockResolvedValueOnce(createProviderPricing("example/aggregate-refresh"))
    const providerModelCatalog = {
      source: {
        id: sourceId,
        provider: SITE_TYPES.OPENROUTER,
        displayName: "Example Provider",
        cacheTtlMs: 300000,
      },
      fetchPricing: fetchProviderPricing,
    }
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: { providerModelCatalog },
    } as any)
    const firstAccount = createDisplayAccount({
      id: "provider-cache-a",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const secondAccount = createDisplayAccount({
      id: "provider-cache-b",
      siteType: SITE_TYPES.OPENROUTER,
    })

    await modelPricingCache.invalidate(cacheKey)
    try {
      const { result, rerender } = renderHook<
        ReturnType<typeof useModelData>,
        { selectedSource: ModelManagementSource; accounts: DisplaySiteData[] }
      >(
        ({
          selectedSource,
          accounts,
        }: {
          selectedSource: ModelManagementSource
          accounts: DisplaySiteData[]
        }) => useModelData({ selectedSource, accounts }),
        {
          initialProps: {
            selectedSource: createAccountSource(firstAccount),
            accounts: [firstAccount, secondAccount],
          },
          wrapper: createWrapper(),
        },
      )

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/cached-model")
      })

      rerender({
        selectedSource: createAllAccountsSource(),
        accounts: [firstAccount, secondAccount],
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/cached-model")
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(1)

      rerender({
        selectedSource: createAccountSource(secondAccount),
        accounts: [firstAccount, secondAccount],
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/cached-model")
      })
      expect(result.current.pricingContexts[0]?.account.id).toBe(
        secondAccount.id,
      )
      expect(fetchProviderPricing).toHaveBeenCalledTimes(1)

      await act(async () => {
        await result.current.loadPricingData()
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/refreshed-model")
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(2)

      rerender({
        selectedSource: createAllAccountsSource(),
        accounts: [firstAccount, secondAccount],
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/refreshed-model")
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(2)

      await act(async () => {
        await result.current.loadPricingData()
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/aggregate-refresh")
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(3)

      rerender({
        selectedSource: createAccountSource(firstAccount),
        accounts: [firstAccount, secondAccount],
      })

      await waitFor(() => {
        expect(
          result.current.pricingContexts[0]?.pricing.data[0]?.model_name,
        ).toBe("example/aggregate-refresh")
      })
      expect(fetchProviderPricing).toHaveBeenCalledTimes(3)
    } finally {
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("classifies malformed provider responses as invalid format without caching them", async () => {
    const sourceId = "invalid-provider-public"
    const cacheKey = `provider-catalog|${sourceId}`
    const fetchProviderPricing = vi
      .fn()
      .mockRejectedValue(
        new ApiError(
          "Invalid provider response",
          undefined,
          "/models",
          API_ERROR_CODES.JSON_PARSE_ERROR,
        ),
      )
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: sourceId,
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchProviderPricing,
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "invalid-provider-account",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const cacheSetSpy = vi.spyOn(modelPricingCache, "set")

    await modelPricingCache.invalidate(cacheKey)
    try {
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() => expect(result.current.dataFormatError).toBe(true), {
        timeout: 3000,
      })
      expect(result.current.pricingData).toBeNull()
      expect(cacheSetSpy).not.toHaveBeenCalled()
    } finally {
      cacheSetSpy.mockRestore()
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("rejects unsuccessful provider envelopes even when they contain rows", async () => {
    const sourceId = "unsuccessful-provider-public"
    const cacheKey = `provider-catalog|${sourceId}`
    const fetchProviderPricing = vi.fn().mockResolvedValue({
      data: [createProviderCatalogModel("example/provider-model")],
      groupRatios: {},
      success: false,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: sourceId,
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchProviderPricing,
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "unsuccessful-provider-account",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const cacheSetSpy = vi.spyOn(modelPricingCache, "set")

    await modelPricingCache.invalidate(cacheKey)
    try {
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() => expect(result.current.dataFormatError).toBe(true), {
        timeout: 3000,
      })
      expect(result.current.pricingData).toBeNull()
      expect(cacheSetSpy).not.toHaveBeenCalled()
    } finally {
      cacheSetSpy.mockRestore()
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("refetches after rejecting a successful provider cache entry with malformed canonical facts", async () => {
    const sourceId = "poisoned-provider-public"
    const cacheKey = `provider-catalog|${sourceId}`
    const fetchProviderPricing = vi.fn().mockResolvedValue({
      data: [createProviderCatalogModel("example/refetched-provider-model")],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: sourceId,
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchProviderPricing,
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "poisoned-provider-account",
      siteType: SITE_TYPES.OPENROUTER,
    })

    await modelPricingCache.invalidate(cacheKey)
    await modelPricingCache.set(cacheKey, {
      data: [
        {
          ...createProviderCatalogModel("example/poisoned-model"),
          presentation: {
            summaryFacts: [
              {
                type: "token-quantity",
                label: { fallback: "Context limit" },
                value: "not-a-number" as unknown as number,
              },
            ],
          },
        },
      ],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })

    try {
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() =>
        expect(result.current.pricingData?.data[0]?.model_name).toBe(
          "example/refetched-provider-model",
        ),
      )
      expect(fetchProviderPricing).toHaveBeenCalledTimes(1)
    } finally {
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("rejects a successful provider response without a complete source action policy", async () => {
    const sourceId = "incomplete-provider-source"
    const cacheKey = `provider-catalog|${sourceId}`
    const fetchProviderPricing = vi.fn().mockResolvedValue({
      data: [createProviderCatalogModel("example/provider-model")],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
        provider: SITE_TYPES.OPENROUTER,
        supportsRuntimeModelList: false,
        supportsPricing: true,
      },
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: sourceId,
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchProviderPricing,
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "incomplete-provider-source-account",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const cacheSetSpy = vi.spyOn(modelPricingCache, "set")

    await modelPricingCache.invalidate(cacheKey)
    try {
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() => expect(result.current.dataFormatError).toBe(true), {
        timeout: 3000,
      })
      expect(result.current.pricingData).toBeNull()
      expect(cacheSetSpy).not.toHaveBeenCalled()
    } finally {
      cacheSetSpy.mockRestore()
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it.each(["single", "all"])(
    "invalidates shared direct-pricing data once before a %s refresh",
    async (scope) => {
      const events: string[] = []
      const fetchPricing = vi.fn(async () => {
        events.push("fetch")
        return {
          data: [],
          groupRatios: {},
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
          success: true,
        }
      })
      const capabilities = createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.AIHUBMIX,
      })
      capabilities.account!.modelPricing!.invalidateCache = () => {
        events.push("invalidate")
      }
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(capabilities)
      const accounts = ["a", "b"].map((id) =>
        createDisplayAccount({
          id: `shared-refresh-${scope}-${id}`,
          siteType: SITE_TYPES.AIHUBMIX,
        }),
      )
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource:
              scope === "single"
                ? createAccountSource(atIndex(accounts, 0))
                : createAllAccountsSource(),
            accounts,
          }),
        { wrapper: createWrapper() },
      )
      const expectedFetches = scope === "single" ? 1 : 2
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
        expect(fetchPricing).toHaveBeenCalledTimes(expectedFetches)
      })
      events.length = 0
      await act(async () => {
        await result.current.loadPricingData()
      })
      expect(events).toEqual([
        "invalidate",
        ...Array(expectedFetches).fill("fetch"),
      ])
    },
  )

  it("keeps shared AIHubMix snapshots when retrying one failed account", async () => {
    const fetchPricing = vi.fn().mockImplementation(async ({ accountId }) => {
      if (accountId === "retry-failed") throw new Error("offline")
      return pricedCatalog("healthy")
    })
    const invalidate = vi.fn()
    const capabilities = createMockSiteTypeCapabilities(fetchPricing, {
      siteType: SITE_TYPES.AIHUBMIX,
    })
    capabilities.account!.modelPricing!.invalidateCache = invalidate
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(capabilities)
    const accounts = ["retry-healthy", "retry-failed"].map((id) =>
      createDisplayAccount({ id, siteType: SITE_TYPES.AIHUBMIX }),
    )
    const { result } = renderHook(
      () =>
        useModelData({ selectedSource: createAllAccountsSource(), accounts }),
      { wrapper: createWrapper() },
    )
    await waitFor(
      () =>
        expect(
          result.current.accountQueryStates.map(({ hasError }) => hasError),
        ).toEqual([false, true]),
      { timeout: 3000 },
    )
    fetchPricing.mockClear().mockResolvedValue(pricedCatalog("recovered"))
    await act(async () => {
      await result.current.retryFailedAccounts!()
    })
    expect(fetchPricing).toHaveBeenCalledOnce()
    expect(fetchPricing).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "retry-failed" }),
    )
    expect(invalidate).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(
        result.current.pricingContexts.map(
          ({ pricing }) => pricing.data[0]?.model_name,
        ),
      ).toEqual(["healthy", "recovered"]),
    )
  })

  it("combines ordinary pricing with one provider-wide catalog for repeated provider accounts", async () => {
    const fetchOrdinaryPricing = vi.fn().mockResolvedValue({
      data: [
        {
          model_name: "example/ordinary-model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { default: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    })
    const providerPricing = {
      data: [createProviderCatalogModel("example/provider-model")],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    }
    const fetchProviderPricing = vi.fn().mockResolvedValue(providerPricing)
    const providerModelCatalog = {
      source: {
        id: "shared-provider-public",
        provider: SITE_TYPES.OPENROUTER,
        displayName: "Example Provider",
        cacheTtlMs: 300000,
      },
      fetchPricing: fetchProviderPricing,
    }
    vi.mocked(getSiteTypeCapabilities).mockImplementation((siteType) =>
      siteType === SITE_TYPES.OPENROUTER
        ? ({
            siteType,
            account: { providerModelCatalog },
          } as any)
        : createMockSiteTypeCapabilities(fetchOrdinaryPricing, {
            siteType: siteType as DisplaySiteData["siteType"],
          }),
    )

    const ordinaryAccount = createDisplayAccount({
      id: "ordinary-account",
      name: "Ordinary Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://ordinary.example.invalid",
    })
    const firstProviderAccount = createDisplayAccount({
      id: "provider-account-a",
      name: "Provider Account A",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://provider-a.example.invalid",
      token: "management-secret-a",
    })
    const secondProviderAccount = createDisplayAccount({
      id: "provider-account-b",
      name: "Provider Account B",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://provider-b.example.invalid",
      token: "management-secret-b",
    })
    const accounts = [
      ordinaryAccount,
      firstProviderAccount,
      secondProviderAccount,
    ]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
      expect(result.current.pricingContexts).toHaveLength(2)
    })
    expect(fetchOrdinaryPricing).toHaveBeenCalledTimes(1)
    expect(fetchProviderPricing).toHaveBeenCalledTimes(1)
    expect(result.current.pricingContexts).toEqual([
      {
        account: ordinaryAccount,
        pricing: expect.objectContaining({
          data: [
            expect.objectContaining({ model_name: "example/ordinary-model" }),
          ],
        }),
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT,
          id: ordinaryAccount.id,
        },
      },
      {
        account: firstProviderAccount,
        pricing: providerPricing,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG,
          id: "provider-catalog:shared-provider-public",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "Example Provider",
        },
      },
    ])
    expect(result.current.accountQueryStates).toEqual(
      accounts.map((account) =>
        expect.objectContaining({
          account,
          hasData: true,
          hasError: false,
        }),
      ),
    )

    const invalidateSpy = vi.spyOn(modelPricingCache, "invalidate")
    try {
      await act(async () => {
        await result.current.loadPricingData()
      })
      expect(invalidateSpy).toHaveBeenCalledWith(
        [
          ordinaryAccount.id,
          ordinaryAccount.baseUrl,
          ordinaryAccount.userId,
          ordinaryAccount.siteType,
          ordinaryAccount.authType,
        ].join("|"),
      )
    } finally {
      invalidateSpy.mockRestore()
    }
  })

  it("keeps personalized provider catalogs isolated by saved account identity", async () => {
    const createPricing = (modelName: string) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    })
    const fetchPublicPricing = vi
      .fn()
      .mockResolvedValue(createPricing("example/public-model"))
    const fetchPersonalizedPricing = vi
      .fn()
      .mockImplementation(({ accountId }: { accountId: string }) =>
        Promise.resolve({
          ...createPricing(`example/personalized-${accountId}`),
          model_list_source: {
            ...createProviderCatalogModelListSource(),
            catalogScope: MODEL_CATALOG_SCOPES.PERSONALIZED,
          },
        }),
      )
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "personalized-provider",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const firstAccount = createDisplayAccount({
      id: "account-example-a",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-a",
      userId: "provider-user-a",
    })
    const secondAccount = createDisplayAccount({
      id: "account-example-b",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-b",
      userId: "provider-user-b",
    })

    const { result, rerender } = renderHook(
      ({ account }) =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [firstAccount, secondAccount],
        }),
      { initialProps: { account: firstAccount }, wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/personalized-account-example-a",
      ),
    )
    rerender({ account: secondAccount })
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/personalized-account-example-b",
      ),
    )

    expect(fetchPersonalizedPricing).toHaveBeenCalledWith({
      accountId: firstAccount.id,
      credential: firstAccount.token,
      userId: firstAccount.userId,
      abortSignal: expect.any(AbortSignal),
    })
    expect(fetchPersonalizedPricing).toHaveBeenCalledWith({
      accountId: secondAccount.id,
      credential: secondAccount.token,
      userId: secondAccount.userId,
      abortSignal: expect.any(AbortSignal),
    })
    await act(async () => {
      await result.current.loadPricingData()
    })
    expect(
      fetchPersonalizedPricing.mock.calls.filter(
        ([request]) => request.accountId === firstAccount.id,
      ),
    ).toHaveLength(1)
    expect(
      fetchPersonalizedPricing.mock.calls.filter(
        ([request]) => request.accountId === secondAccount.id,
      ),
    ).toHaveLength(2)
    await expect(
      modelPricingCache.get("provider-catalog|personalized-provider", 300000),
    ).resolves.toBeNull()
    expect(fetchPublicPricing).not.toHaveBeenCalled()
  })

  /** The same provider can serve a personalized quote or a shared public fallback. */
  function setupFavoriteProvider() {
    const account = createDisplayAccount({
      id: "saved",
      siteType: SITE_TYPES.OPENROUTER,
      token: "fixture",
    })
    const modelId = "example/favorite"
    const personalized = vi.fn().mockRejectedValue(new Error("unavailable"))
    const pricing = {
      data: [
        createProviderCatalogModel("other"),
        createProviderCatalogModel(modelId),
      ],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      },
    }
    const fetchPricing = vi.fn().mockResolvedValue(pricing)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      ...createMockSiteTypeCapabilities(fetchPricing),
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "public",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing,
          personalized: { cacheTtlMs: 0, fetchPricing: personalized },
        },
      },
    })

    return { account, modelId, personalized, fetchPricing, pricing }
  }

  it("keeps the public favorite quote separate when personalized pricing fails", async () => {
    const { account, modelId, personalized, fetchPricing } =
      setupFavoriteProvider()
    const result = await loadAccountCatalogModelSource({ account, modelId })
    expect(personalized).toHaveBeenCalledWith(
      expect.objectContaining({ credential: account.token }),
    )
    expect(fetchPricing).toHaveBeenCalledWith({ abortSignal: undefined })
    expect(result.failedSourceIds).toEqual(["personalized-catalog:saved"])
    expect(result.contexts).toMatchObject([
      {
        sourceIdentity: { id: "provider-catalog:public" },
        pricing: { data: [{ model_name: modelId }] },
      },
    ])
  })

  it.each(["rejected", "invalid"])(
    "reports both attempted favorite sources when the public fallback is %s",
    async (failure) => {
      const { account, modelId, fetchPricing, pricing } =
        setupFavoriteProvider()
      if (failure === "rejected")
        fetchPricing.mockRejectedValue(new Error("offline"))
      else
        fetchPricing.mockResolvedValue(
          failure === "invalid"
            ? {}
            : { ...pricing, data: [createProviderCatalogModel("other")] },
        )
      const result = await loadAccountCatalogModelSource({ account, modelId })
      expect(result.contexts).toEqual([])
      expect(result.failedSourceIds).toEqual([
        "personalized-catalog:saved",
        "provider-catalog:public",
      ])
      expect(fetchPricing).toHaveBeenCalledTimes(1)
    },
  )

  it("classifies a valid public provider catalog without the favorite as not found", async () => {
    const { account, modelId, fetchPricing, pricing } = setupFavoriteProvider()
    fetchPricing.mockResolvedValue({
      ...pricing,
      data: [createProviderCatalogModel("other")],
    })
    const result = await loadAccountCatalogModelSource({ account, modelId })
    expect(result.contexts).toEqual([])
    expect(result.failedSourceIds).toEqual(["personalized-catalog:saved"])
    expect(result.notFoundSourceIds).toEqual(["provider-catalog:public"])
  })

  it.each(["invalid", "missing"])(
    "does not attribute an %s personalized favorite to the unrequested public source",
    async (failure) => {
      const { account, modelId, personalized, fetchPricing, pricing } =
        setupFavoriteProvider()
      personalized.mockResolvedValue(
        failure === "invalid"
          ? {}
          : {
              ...pricing,
              model_list_source: {
                ...pricing.model_list_source,
                catalogScope: MODEL_CATALOG_SCOPES.PERSONALIZED,
              },
              data: [createProviderCatalogModel("other")],
            },
      )
      const result = await loadAccountCatalogModelSource({ account, modelId })
      expect(result.contexts).toEqual([])
      if (failure === "missing") {
        expect(result.failedSourceIds).toBeUndefined()
        expect(result.notFoundSourceIds).toEqual(["personalized-catalog:saved"])
      } else {
        expect(result.failedSourceIds).toEqual(["personalized-catalog:saved"])
      }
      expect(fetchPricing).not.toHaveBeenCalled()
    },
  )

  it("reports only the public favorite failure without a saved credential", async () => {
    const { account, modelId, personalized, fetchPricing } =
      setupFavoriteProvider()
    fetchPricing.mockRejectedValue(new Error("offline"))
    const result = await loadAccountCatalogModelSource({
      account: { ...account, token: "" },
      modelId,
    })
    expect(result.failedSourceIds).toEqual(["provider-catalog:public"])
    expect(personalized).not.toHaveBeenCalled()
  })

  it("propagates a cancelled favorite load without trying another source", async () => {
    const { account, modelId, personalized, fetchPricing } =
      setupFavoriteProvider()
    const error = new DOMException("cancelled", "AbortError")
    personalized.mockRejectedValue(error)
    await expect(
      loadAccountCatalogModelSource({ account, modelId }),
    ).rejects.toBe(error)
    expect(fetchPricing).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "keeps the shared public favorite success (failure first: %s)",
    async (failureFirst) => {
      const { account, modelId, fetchPricing, pricing } =
        setupFavoriteProvider()
      const accounts = [account, { ...account, id: "second" }]
      const { result } = renderHook(
        () =>
          useModelData({ selectedSource: createAllAccountsSource(), accounts }),
        { wrapper: createWrapper() },
      )
      await waitFor(() =>
        expect(result.current.pricingContexts).toHaveLength(1),
      )
      const success = createDeferred<typeof pricing>()
      const failure = createDeferred<typeof pricing>()
      fetchPricing
        .mockClear()
        .mockReturnValueOnce(failure.promise)
        .mockReturnValueOnce(success.promise)
      await act(async () => {
        const refresh = result.current.refreshModelPricingData!(
          modelId,
          (id) => id,
        )
        await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(2))
        const reject = () => failure.reject(new Error("offline"))
        const resolve = () => success.resolve(pricing)
        const [first, second] = failureFirst
          ? ([reject, resolve] as const)
          : ([resolve, reject] as const)
        first()
        await Promise.resolve()
        second()
        const outcome = await refresh
        expect(outcome.successfulSourceIds).toEqual(["provider-catalog:public"])
        expect(outcome.failedSourceIds).toEqual([
          "personalized-catalog:saved",
          "personalized-catalog:second",
        ])
      })
    },
  )

  it("uses the public provider catalog without an auth failure when the saved credential is absent", async () => {
    const publicPricing = {
      data: [createProviderCatalogModel("example/public-model")],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      },
    }
    const fetchPublicPricing = vi.fn().mockResolvedValue(publicPricing)
    const fetchPersonalizedPricing = vi.fn()
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-without-saved-credential",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "account-without-saved-credential",
      siteType: SITE_TYPES.OPENROUTER,
      token: "",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/public-model",
      ),
    )
    expect(fetchPersonalizedPricing).not.toHaveBeenCalled()
    expect(fetchPublicPricing).toHaveBeenCalledTimes(1)
    expect(result.current.personalizedCatalogFallback).toBeNull()
  })

  it("cancels an obsolete personalized request without loading the public fallback", async () => {
    const createPricing = (modelName: string) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope: MODEL_CATALOG_SCOPES.PERSONALIZED,
      },
    })
    const fetchPublicPricing = vi
      .fn()
      .mockResolvedValue(createPricing("example/public-model"))
    const fetchPersonalizedPricing = vi.fn(
      ({
        accountId,
        abortSignal,
      }: {
        accountId: string
        abortSignal?: AbortSignal
      }) =>
        accountId === "account-example-obsolete"
          ? new Promise((_, reject) => {
              abortSignal?.addEventListener(
                "abort",
                () => reject(new DOMException("Aborted", "AbortError")),
                { once: true },
              )
            })
          : Promise.resolve(
              createPricing("example/current-personalized-model"),
            ),
    )
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-cancellation-example",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const obsoleteAccount = createDisplayAccount({
      id: "account-example-obsolete",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-obsolete",
    })
    const currentAccount = createDisplayAccount({
      id: "account-example-current",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-current",
    })

    const { result, rerender } = renderHook(
      ({ account }) =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [obsoleteAccount, currentAccount],
        }),
      { initialProps: { account: obsoleteAccount }, wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(fetchPersonalizedPricing).toHaveBeenCalledTimes(1),
    )
    rerender({ account: currentAccount })
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/current-personalized-model",
      ),
    )

    expect(fetchPublicPricing).not.toHaveBeenCalled()
    expect(result.current.personalizedCatalogFallback).toBeNull()
    expect(toastErrorMock).not.toHaveBeenCalled()
  })

  it("keeps an obsolete account cancellation isolated while a shared public fallback finishes", async () => {
    const createPricing = (
      modelName: string,
      catalogScope: (typeof MODEL_CATALOG_SCOPES)[keyof typeof MODEL_CATALOG_SCOPES],
    ) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope,
      },
    })
    const publicPricing = createPricing(
      "example/public-model",
      MODEL_CATALOG_SCOPES.PROVIDER,
    )
    const publicLoad = createDeferred<typeof publicPricing>()
    const fetchPublicPricing = vi.fn(() => publicLoad.promise)
    const fetchPersonalizedPricing = vi.fn(
      ({ accountId }: { accountId: string }) =>
        accountId === "account-fallback-obsolete"
          ? Promise.reject(new Error("upstream unavailable"))
          : Promise.resolve(
              createPricing(
                "example/current-personalized-model",
                MODEL_CATALOG_SCOPES.PERSONALIZED,
              ),
            ),
    )
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-fallback-cancellation-example",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const obsoleteAccount = createDisplayAccount({
      id: "account-fallback-obsolete",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-obsolete",
    })
    const currentAccount = createDisplayAccount({
      id: "account-fallback-current",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-current",
    })

    const { result, rerender } = renderHook(
      ({ account }) =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [obsoleteAccount, currentAccount],
        }),
      { initialProps: { account: obsoleteAccount }, wrapper: createWrapper() },
    )

    await waitFor(() => expect(fetchPublicPricing).toHaveBeenCalledTimes(1))
    rerender({ account: currentAccount })
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/current-personalized-model",
      ),
    )

    await act(async () => {
      publicLoad.resolve(publicPricing)
      await publicLoad.promise
    })
    expect(result.current.pricingData?.data[0]?.model_name).toBe(
      "example/current-personalized-model",
    )
    expect(result.current.personalizedCatalogFallback).toBeNull()
  })

  it("keeps a public fallback usable while retrying the selected account personalized source", async () => {
    const createPricing = (
      modelName: string,
      catalogScope: (typeof MODEL_CATALOG_SCOPES)[keyof typeof MODEL_CATALOG_SCOPES],
    ) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope,
      },
    })
    const publicPricing = createPricing(
      "example/public-model",
      MODEL_CATALOG_SCOPES.PROVIDER,
    )
    const personalizedPricing = createPricing(
      "example/personalized-model",
      MODEL_CATALOG_SCOPES.PERSONALIZED,
    )
    const fetchPublicPricing = vi.fn().mockResolvedValue(publicPricing)
    const personalizedFailure = Object.assign(
      new ApiError(
        "raw-upstream-error-example",
        401,
        "/models/user",
        API_ERROR_CODES.HTTP_401,
      ),
      { responseBody: { diagnostic: "raw-upstream-payload-example" } },
    )
    const fetchPersonalizedPricing = vi
      .fn()
      .mockRejectedValueOnce(personalizedFailure)
      .mockResolvedValueOnce(personalizedPricing)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-with-fallback",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "account-example-fallback",
      name: "Private account label",
      baseUrl: "https://private-account.example.invalid",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-example",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/public-model",
      ),
    )
    expect(result.current.personalizedCatalogFallback).toEqual(
      expect.objectContaining({
        affectedAccountCount: 1,
        failureCategory: "auth",
        message: "modelList:personalizedCatalogFallback.failures.auth",
      }),
    )
    expect(fetchPublicPricing).toHaveBeenCalledWith({ abortSignal: undefined })

    await act(async () => {
      await result.current.personalizedCatalogFallback?.retry()
    })
    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/personalized-model",
      ),
    )
    expect(result.current.personalizedCatalogFallback).toBeNull()
    expect(fetchPublicPricing).toHaveBeenCalledTimes(1)
    const analyticsPayload = JSON.stringify(
      mockTrackProductAnalyticsActionCompleted.mock.calls,
    )
    for (const privateValue of [
      "management-secret-example",
      "account-example-fallback",
      "Private account label",
      "https://private-account.example.invalid",
      "example/public-model",
      "example/personalized-model",
      "/models/user",
      "raw-upstream-error-example",
      "raw-upstream-payload-example",
    ]) {
      expect(analyticsPayload).not.toContain(privateValue)
    }
  })

  it("classifies an invalid personalized adapter result before using the public fallback", async () => {
    const publicPricing = {
      data: [createProviderCatalogModel("example/public-model")],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      },
    }
    const fetchPublicPricing = vi.fn().mockResolvedValue(publicPricing)
    const fetchPersonalizedPricing = vi.fn().mockResolvedValue({
      ...publicPricing,
      model_list_source: {
        ...publicPricing.model_list_source,
        provider: SITE_TYPES.NEW_API,
        catalogScope: MODEL_CATALOG_SCOPES.PERSONALIZED,
      },
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-invalid-personalized-result",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "account-example-invalid-personalized-result",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-example",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "example/public-model",
      ),
    )
    expect(result.current.personalizedCatalogFallback).toEqual(
      expect.objectContaining({
        failureCategory: "invalid-response",
        message:
          "modelList:personalizedCatalogFallback.failures.invalidResponse",
      }),
    )
  })

  it.each([
    {
      name: "JSON parse",
      error: new ApiError(
        "invalid JSON",
        undefined,
        "/models/user",
        API_ERROR_CODES.JSON_PARSE_ERROR,
      ),
      category: "invalid-response",
      message: "modelList:personalizedCatalogFallback.failures.invalidResponse",
    },
    {
      name: "content type",
      error: new ApiError(
        "unexpected content type",
        undefined,
        "/models/user",
        API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
      ),
      category: "invalid-response",
      message: "modelList:personalizedCatalogFallback.failures.invalidResponse",
    },
    {
      name: "rate limit",
      error: new ApiError(
        "rate limited",
        429,
        "/models/user",
        API_ERROR_CODES.HTTP_429,
      ),
      category: "rate-limit",
      message: "modelList:personalizedCatalogFallback.failures.rateLimit",
    },
    {
      name: "structured network",
      error: new ApiError(
        "network unavailable",
        undefined,
        "/models/user",
        API_ERROR_CODES.NETWORK_ERROR,
      ),
      category: "network",
      message: "modelList:personalizedCatalogFallback.failures.network",
    },
    {
      name: "unclassified upstream",
      error: new Error("upstream unavailable"),
      category: "upstream",
      message: "modelList:personalizedCatalogFallback.failures.upstream",
    },
  ])(
    "classifies a $name personalized failure",
    async ({ error, category, message }) => {
      const publicPricing = {
        data: [createProviderCatalogModel("example/public-model")],
        groupRatios: {},
        success: true as const,
        groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
        model_list_source: {
          ...createProviderCatalogModelListSource(),
          catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
        },
      }
      const fetchPublicPricing = vi.fn().mockResolvedValue(publicPricing)
      const fetchPersonalizedPricing = vi.fn().mockRejectedValue(error)
      vi.mocked(getSiteTypeCapabilities).mockReturnValue({
        siteType: SITE_TYPES.OPENROUTER,
        account: {
          providerModelCatalog: {
            source: {
              id: `provider-${category}-${error.message}`,
              provider: SITE_TYPES.OPENROUTER,
              displayName: "Example Provider",
              cacheTtlMs: 300000,
            },
            fetchPricing: fetchPublicPricing,
            personalized: {
              cacheTtlMs: 0,
              fetchPricing: fetchPersonalizedPricing,
            },
          },
        },
      } as any)
      const account = createDisplayAccount({
        id: `account-${category}-${error.message}`,
        siteType: SITE_TYPES.OPENROUTER,
        token: "management-secret-example",
      })

      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() =>
        expect(result.current.personalizedCatalogFallback).toEqual(
          expect.objectContaining({ failureCategory: category, message }),
        ),
      )
    },
  )

  it("does not share pending public fallback requests across query clients", async () => {
    const publicPricing = {
      data: [createProviderCatalogModel("example/public-model")],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      },
    }
    const publicLoads = [
      createDeferred<typeof publicPricing>(),
      createDeferred<typeof publicPricing>(),
    ]
    const fetchPublicPricing = vi
      .fn()
      .mockImplementationOnce(() => publicLoads[0]!.promise)
      .mockImplementationOnce(() => publicLoads[1]!.promise)
    const fetchPersonalizedPricing = vi
      .fn()
      .mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "provider-query-client-isolation",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const account = createDisplayAccount({
      id: "account-query-client-isolation",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-example",
    })

    const first = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )
    const second = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => expect(fetchPublicPricing).toHaveBeenCalledTimes(2))
    publicLoads.forEach((load) => load.resolve(publicPricing))
    await waitFor(() => {
      expect(first.result.current.pricingData?.data).toEqual(publicPricing.data)
      expect(second.result.current.pricingData?.data).toEqual(
        publicPricing.data,
      )
    })
  })

  it("preserves personalized accounts while representing multiple public fallbacks once", async () => {
    const createPricing = (
      modelName: string,
      catalogScope: (typeof MODEL_CATALOG_SCOPES)[keyof typeof MODEL_CATALOG_SCOPES],
    ) => ({
      data: [createProviderCatalogModel(modelName)],
      groupRatios: {},
      success: true as const,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: {
        ...createProviderCatalogModelListSource(),
        catalogScope,
      },
    })
    const publicPricing = createPricing(
      "example/public-model",
      MODEL_CATALOG_SCOPES.PROVIDER,
    )
    const fetchPublicPricing = vi.fn().mockResolvedValue(publicPricing)
    const fetchPersonalizedPricing = vi
      .fn()
      .mockImplementation(({ accountId }: { accountId: string }) => {
        if (accountId === "personalized-account") {
          return Promise.resolve(
            createPricing(
              "example/personalized-model",
              MODEL_CATALOG_SCOPES.PERSONALIZED,
            ),
          )
        }
        if (accountId === "fallback-account-a") {
          return Promise.reject(
            new ApiError(
              "safe local permission failure",
              403,
              "/models/user",
              API_ERROR_CODES.HTTP_403,
            ),
          )
        }
        return Promise.reject(new TypeError("Failed to fetch"))
      })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.OPENROUTER,
      account: {
        providerModelCatalog: {
          source: {
            id: "mixed-personalized-provider",
            provider: SITE_TYPES.OPENROUTER,
            displayName: "Example Provider",
            cacheTtlMs: 300000,
          },
          fetchPricing: fetchPublicPricing,
          personalized: {
            cacheTtlMs: 0,
            fetchPricing: fetchPersonalizedPricing,
          },
        },
      },
    } as any)
    const personalizedAccount = createDisplayAccount({
      id: "personalized-account",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-personalized",
    })
    const firstFallbackAccount = createDisplayAccount({
      id: "fallback-account-a",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-fallback-a",
    })
    const secondFallbackAccount = createDisplayAccount({
      id: "fallback-account-b",
      siteType: SITE_TYPES.OPENROUTER,
      token: "management-secret-fallback-b",
    })
    const accounts = [
      personalizedAccount,
      firstFallbackAccount,
      secondFallbackAccount,
    ]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
      expect(result.current.pricingContexts).toHaveLength(2)
    })
    expect(result.current.pricingContexts).toEqual([
      expect.objectContaining({
        account: personalizedAccount,
        pricing: expect.objectContaining({
          data: [
            expect.objectContaining({
              model_name: "example/personalized-model",
            }),
          ],
        }),
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PERSONALIZED_CATALOG,
          id: `personalized-catalog:${personalizedAccount.id}`,
          accountId: personalizedAccount.id,
        },
      }),
      expect.objectContaining({
        pricing: expect.objectContaining({
          data: [
            expect.objectContaining({ model_name: "example/public-model" }),
          ],
        }),
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG,
          id: "provider-catalog:mixed-personalized-provider",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "Example Provider",
        },
      }),
    ])
    expect(result.current.accountQueryStates).toEqual([
      expect.objectContaining({
        account: personalizedAccount,
        hasData: true,
        hasError: false,
      }),
      expect.objectContaining({
        account: firstFallbackAccount,
        hasData: true,
        hasError: true,
        errorType: "partial-load-failed",
        errorMessage:
          "modelList:personalizedCatalogFallback.failures.permission",
      }),
      expect.objectContaining({
        account: secondFallbackAccount,
        hasData: true,
        hasError: true,
        errorType: "partial-load-failed",
        errorMessage: "modelList:personalizedCatalogFallback.failures.network",
      }),
    ])
    expect(result.current.personalizedCatalogFallback).toEqual(
      expect.objectContaining({ affectedAccountCount: 2 }),
    )
    await waitFor(() =>
      expect(
        mockTrackProductAnalyticsActionCompleted.mock.lastCall?.[0],
      ).toEqual(
        expect.objectContaining({
          diagnostics: expect.objectContaining({
            execution: expect.objectContaining({
              fallbackAvailable: true,
              fallbackUsed: true,
            }),
          }),
        }),
      ),
    )
    expect(fetchPublicPricing).toHaveBeenCalledTimes(1)

    await act(async () => {
      await result.current.personalizedCatalogFallback?.retry()
    })
    await waitFor(() =>
      expect(fetchPersonalizedPricing).toHaveBeenCalledTimes(5),
    )

    // Retrying personalized requests must not evict the public fallback shared by both accounts.
    fetchPublicPricing.mockRejectedValue(new Error("public catalog offline"))
    await act(async () => {
      await result.current.retryFailedAccounts!()
    })
    await waitFor(() =>
      expect(fetchPersonalizedPricing).toHaveBeenCalledTimes(7),
    )
    expect(fetchPublicPricing).toHaveBeenCalledTimes(1)
    expect(
      result.current.personalizedCatalogFallback?.affectedAccountCount,
    ).toBe(2)
  })

  it("keeps ordinary results when one shared provider catalog fails", async () => {
    const fetchOrdinaryPricing = vi.fn().mockResolvedValue({
      data: [
        {
          model_name: "example/ordinary-model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { default: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    })
    const fetchProviderPricing = vi
      .fn()
      .mockRejectedValue(new Error("provider unavailable"))
    const providerModelCatalog = {
      source: {
        id: "failing-provider-public",
        provider: SITE_TYPES.OPENROUTER,
        displayName: "Example Provider",
        cacheTtlMs: 300000,
      },
      fetchPricing: fetchProviderPricing,
    }
    vi.mocked(getSiteTypeCapabilities).mockImplementation((siteType) =>
      siteType === SITE_TYPES.OPENROUTER
        ? ({
            siteType,
            account: { providerModelCatalog },
          } as any)
        : createMockSiteTypeCapabilities(fetchOrdinaryPricing, {
            siteType: siteType as DisplaySiteData["siteType"],
          }),
    )
    const ordinaryAccount = createDisplayAccount({
      id: "partial-ordinary",
      siteType: SITE_TYPES.NEW_API,
    })
    const providerAccounts = [
      createDisplayAccount({
        id: "partial-provider-a",
        siteType: SITE_TYPES.OPENROUTER,
      }),
      createDisplayAccount({
        id: "partial-provider-b",
        siteType: SITE_TYPES.OPENROUTER,
      }),
    ]
    const accounts = [ordinaryAccount, ...providerAccounts]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false), {
      timeout: 3000,
    })
    expect(fetchProviderPricing).toHaveBeenCalledTimes(2)
    expect(result.current.pricingContexts).toEqual([
      expect.objectContaining({
        account: ordinaryAccount,
        pricing: expect.objectContaining({
          data: [
            expect.objectContaining({ model_name: "example/ordinary-model" }),
          ],
        }),
      }),
    ])
    expect(result.current.accountQueryStates).toEqual([
      expect.objectContaining({
        account: ordinaryAccount,
        hasData: true,
        hasError: false,
      }),
      ...providerAccounts.map((account) =>
        expect.objectContaining({
          account,
          hasData: false,
          hasError: true,
          errorType: "load-failed",
        }),
      ),
    ])
    const publicPricing = {
      data: [createProviderCatalogModel("example/recovered")],
      groupRatios: {},
      success: true,
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      model_list_source: createProviderCatalogModelListSource(),
    }
    fetchProviderPricing.mockResolvedValue(publicPricing)
    await act(async () => {
      await result.current.retryFailedAccounts!()
    })
    await waitFor(() => expect(result.current.pricingContexts).toHaveLength(2))
    expect(fetchProviderPricing).toHaveBeenCalledTimes(3)
    expect(fetchOrdinaryPricing).toHaveBeenCalledOnce()
  })

  it.each([
    [401, API_ERROR_CODES.HTTP_401, "modelList:status.failureReasons.auth"],
    [
      404,
      API_ERROR_CODES.HTTP_OTHER,
      "modelList:status.failureReasons.unavailable",
    ],
    [
      503,
      API_ERROR_CODES.HTTP_OTHER,
      "modelList:status.failureReasons.network",
    ],
    [
      undefined,
      API_ERROR_CODES.NETWORK_ERROR,
      "modelList:status.failureReasons.network",
    ],
  ])(
    "explains plaza failure %s inline without duplicate notifications",
    async (status, code, reason) => {
      const fetchPricing = vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            "private diagnostic",
            status as number | undefined,
            undefined,
            code,
          ),
        )
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing, {
          siteType: SITE_TYPES.SUB2API,
        }),
      )
      const account = createDisplayAccount({
        id: "failed-plaza",
        siteType: SITE_TYPES.SUB2API,
      })
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )
      await waitFor(
        () => expect(result.current.loadErrorMessage).toBe(testI18n.t(reason)),
        { timeout: 3000 },
      )
      expect(toastErrorMock).not.toHaveBeenCalled()
    },
  )

  it("offers the Sub2API runtime-key catalog after plaza support is unavailable", async () => {
    const fetchPricing = vi.fn()
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.SUB2API,
        modelPricing: false,
      }),
    )

    const account = createDisplayAccount({
      id: "unsupported-sub2api",
      baseUrl: "https://sub2api.example.com",
      siteType: SITE_TYPES.SUB2API,
      userId: "sub2api-user",
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([])

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountFallback?.isAvailable).toBe(true)
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledOnce()
    })
    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledWith(
      account,
      modelListKeyRead,
    )
    expect(
      mockLoadAccountRuntimeKeyFallbackPricingResponse,
    ).not.toHaveBeenCalled()
    expect(fetchPricing).not.toHaveBeenCalled()
  })

  it("marks any account without a model-list source capability as unsupported", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    const fetchPricing = vi
      .fn()
      .mockRejectedValue(new Error("fetch should not be called"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.UNKNOWN,
        modelPricing: false,
      }),
    )

    const account = createDisplayAccount({
      id: "unsupported-unknown",
      baseUrl: "https://unsupported-unknown.example.invalid",
      siteType: SITE_TYPES.UNKNOWN,
      userId: "unsupported-unknown-user",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.unsupportedSource).toBe(true)
      },
      { timeout: 3000 },
    )
    expect(result.current.loadErrorMessage).toBeNull()
    expect(fetchPricing).not.toHaveBeenCalled()
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
  })

  it("marks VoAPI v2 model lists as unsupported even when account keys are listable", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    const fetchPricing = vi
      .fn()
      .mockRejectedValue(new Error("fetch should not be called"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.VO_API_V2,
      account: {
        keyResourceManagement: {},
      },
    } as any)

    const account = createDisplayAccount({
      id: "unsupported-voapi-v2",
      baseUrl: "https://voapi-v2.example.invalid",
      siteType: SITE_TYPES.VO_API_V2,
      userId: "unsupported-voapi-v2-user",
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([])

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.unsupportedSource).toBe(true)
      },
      { timeout: 3000 },
    )
    expect(result.current.loadErrorMessage).toBeNull()
    expect(result.current.accountFallback?.isAvailable).toBe(false)
    expect(fetchPricing).not.toHaveBeenCalled()
    expect(result.current.refreshModelPricingData).toBeUndefined()
  })

  it.each([true, false])(
    "skips unsupported favorite sources without reporting a partial failure (unsupported first: %s)",
    async (unsupportedFirst) => {
      const fetchPricing = vi.fn().mockResolvedValue(pricedCatalog("terra"))
      vi.mocked(getSiteTypeCapabilities).mockImplementation((siteType) =>
        createMockSiteTypeCapabilities(
          fetchPricing,
          siteType === SITE_TYPES.VO_API_V2
            ? { siteType, modelPricing: false }
            : {},
        ),
      )
      const unsupported = createDisplayAccount({
        id: "vo",
        siteType: SITE_TYPES.VO_API_V2,
      })
      const good = createDisplayAccount({ id: "good" })
      const accounts = unsupportedFirst
        ? [unsupported, good]
        : [good, unsupported]
      const { result } = renderHook(
        () => useModelData({ selectedSource: null, accounts }),
        { wrapper: createWrapper() },
      )
      await act(async () => {
        const outcome = await result.current.refreshModelPricingData!(
          "terra",
          (id) => id,
        )
        expect(outcome.successfulSourceIds).toEqual(["good"])
        expect(outcome.failedSourceIds).toEqual([])
      })
      expect(fetchPricing).toHaveBeenCalledOnce()
    },
  )

  it("does not load runtime-key catalogs for Sub2API aggregate model lists", async () => {
    const fetchPricing = vi.fn()
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType: SITE_TYPES.SUB2API,
        modelPricing: false,
      }),
    )

    const accounts = [
      createDisplayAccount({
        id: "unsupported-all-a",
        baseUrl: "https://unsupported-a.example.com",
        siteType: SITE_TYPES.SUB2API,
        userId: "unsupported-a-user",
      }),
      createDisplayAccount({
        id: "unsupported-all-b",
        baseUrl: "https://unsupported-b.example.com",
        siteType: SITE_TYPES.SUB2API,
        userId: "unsupported-b-user",
      }),
    ]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountQueryStates).toHaveLength(2)
    })
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
    expect(
      mockLoadAccountRuntimeKeyFallbackPricingResponse,
    ).not.toHaveBeenCalled()
    expect(fetchPricing).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "shares direct pricing after refreshing from all=%s without a second fetch",
    async (fromAll) => {
      const account = createDisplayAccount({ id: `direct-refresh-${fromAll}` })
      const fetchPricing = vi
        .fn()
        .mockResolvedValueOnce(pricedCatalog("original"))
        .mockResolvedValueOnce(pricedCatalog("fresh"))
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing),
      )
      const { result, rerender } = renderHook(
        (all: boolean) =>
          useModelData({
            accounts: [account],
            selectedSource: all
              ? createAllAccountsSource()
              : createAccountSource(account),
          }),
        { initialProps: !fromAll, wrapper: createWrapper() },
      )
      const model = () =>
        result.current.pricingContexts[0]?.pricing.data[0]?.model_name
      await waitFor(() => expect(model()).toBe("original"))
      rerender(fromAll)
      await waitFor(() => expect(model()).toBe("original"))
      await act(async () => result.current.loadPricingData())
      await waitFor(() => expect(model()).toBe("fresh"))
      const refreshedAt = result.current.dataUpdatedAt
      rerender(!fromAll)
      await waitFor(() => expect(model()).toBe("fresh"))
      expect(result.current.dataUpdatedAt).toBe(refreshedAt)
      expect(result.current.pricingContexts[0]?.sourceIdentity).toEqual({
        id: account.id,
        kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT,
      })
      expect(fetchPricing).toHaveBeenCalledTimes(2)

      // Switch back while the next refresh is still on the wire. Both views
      // should retain the previous quote until the new snapshot is ready.
      const pending = createDeferred<ReturnType<typeof pricedCatalog>>()
      fetchPricing.mockReturnValueOnce(pending.promise)
      const refresh = result.current.loadPricingData()
      await waitFor(() => expect(fetchPricing).toHaveBeenCalledTimes(3))
      rerender(fromAll)
      expect(model()).toBe("fresh")
      expect(fetchPricing.mock.calls[2]![0].abortSignal.aborted).toBe(false)
      await act(async () => {
        pending.resolve(pricedCatalog("latest"))
        await refresh
      })
      await waitFor(() => expect(model()).toBe("latest"))
      expect(fetchPricing).toHaveBeenCalledTimes(3)
    },
  )

  it("tracks single-account pricing load success with model-count insight once", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockResolvedValue({
      data: [
        {
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 1,
          model_price: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
        {
          model_name: "claude-sonnet",
          quota_type: 0,
          model_ratio: 1,
          model_price: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { default: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "analytics-single-success",
      name: "Private Account",
      baseUrl: "https://private.example.com",
      token: "sk-secret",
      userId: "71",
    })

    const { result, rerender } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
      modelCount: 2,
      siteType: SITE_TYPES.UNKNOWN,
      requestedAuthMode: AuthTypeEnum.AccessToken,
      cacheHit: false,
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "modelList:status.dataLoaded",
      { id: "model-list-success", position: "top-center" },
    )
    expect(result.current.hasAuthoritativePricingData).toBe(true)

    rerender()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(1)
  })

  it("marks retained direct pricing as non-authoritative after a failed refetch", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const retainedPricing = {
      data: [
        {
          model_name: "retained-model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 1,
          completion_ratio: 1,
          enable_groups: ["vip"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { vip: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["vip"],
      },
    }
    const fetchPricing = vi
      .fn()
      .mockResolvedValueOnce(retainedPricing)
      .mockRejectedValue(new Error("refresh failed"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([])

    const account = createDisplayAccount({
      id: "retained-direct-pricing",
      baseUrl: "https://retained-direct.example.invalid",
      userId: "retained-user",
    })
    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.hasAuthoritativePricingData).toBe(true)
    })

    await act(async () => {
      await result.current.loadPricingData()
    })

    await waitFor(
      () => {
        expect(result.current.loadErrorMessage).toBe(
          "modelList:status.failureReasons.unknown",
        )
      },
      { timeout: 3000 },
    )
    expect(result.current.pricingData).toEqual(retainedPricing)
    expect(result.current.hasAuthoritativePricingData).toBe(false)
  })

  it("tracks single-account invalid-format load as validation failure", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockResolvedValue({
      data: null,
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "analytics-invalid-format",
      baseUrl: "https://invalid-format.example.com",
      userId: "72",
    })

    renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Parse,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.InvalidResponseShape,
      siteType: SITE_TYPES.UNKNOWN,
      requestedAuthMode: AuthTypeEnum.AccessToken,
    })
  })

  it("tracks all-account aggregate load as failure when any account fails", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      if (accountId === "analytics-all-success") {
        return Promise.resolve({
          data: [
            {
              model_name: "gpt-4o-mini",
              quota_type: 0,
              model_ratio: 1,
              model_price: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
              supported_endpoint_types: [],
            },
          ],
          groupRatios: { default: 1 },
          success: true,
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default"],
          },
        })
      }

      return Promise.reject(new Error("private backend failure"))
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "analytics-all-success",
        baseUrl: "https://all-success.example.com",
        userId: "73",
      }),
      createDisplayAccount({
        id: "analytics-all-failure",
        baseUrl: "https://all-failure.example.com",
        userId: "74",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      modelCount: 1,
      successCount: 1,
      failureCount: 1,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
    })
  })

  it("classifies all-account browser fetch exceptions as network failures", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      if (accountId === "analytics-all-success") {
        return Promise.resolve({
          data: [
            {
              model_name: "gpt-4o-mini",
              quota_type: 0,
              model_ratio: 1,
              model_price: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
              supported_endpoint_types: [],
            },
          ],
          groupRatios: { default: 1 },
          success: true,
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default"],
          },
        })
      }

      return Promise.reject(new TypeError("Failed to fetch"))
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "analytics-all-success",
        baseUrl: "https://all-success.example.com",
        userId: "75",
      }),
      createDisplayAccount({
        id: "analytics-all-network-failure",
        baseUrl: "https://all-network-failure.example.com",
        userId: "76",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      modelCount: 1,
      successCount: 1,
      failureCount: 1,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Network,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.NetworkUnreachable,
    })
  })

  it("tracks all-account invalid-format aggregate load as validation parse failure", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      if (accountId === "analytics-all-valid") {
        return Promise.resolve({
          data: [
            {
              model_name: "gpt-4o-mini",
              quota_type: 0,
              model_ratio: 1,
              model_price: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
              supported_endpoint_types: [],
            },
          ],
          groupRatios: { default: 1 },
          success: true,
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default"],
          },
        })
      }

      return Promise.resolve({
        data: null,
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "analytics-all-valid",
        baseUrl: "https://all-valid.example.com",
        userId: "81",
      }),
      createDisplayAccount({
        id: "analytics-all-invalid-format",
        baseUrl: "https://all-invalid-format.example.com",
        userId: "82",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      modelCount: 1,
      successCount: 1,
      failureCount: 1,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Parse,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.InvalidResponseShape,
    })
  })

  it("tracks all-account aggregate diagnostics from the same parse failure", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      if (accountId === "analytics-all-auth-failure") {
        return Promise.reject(
          new ApiError(
            "private auth failure",
            401,
            "https://private.example.com/api/pricing",
            API_ERROR_CODES.HTTP_401,
          ),
        )
      }

      return Promise.resolve({
        data: null,
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "analytics-all-auth-failure",
        baseUrl: "https://all-auth-failure.example.com",
        userId: "91",
      }),
      createDisplayAccount({
        id: "analytics-all-invalid-format",
        baseUrl: "https://all-invalid-format.example.com",
        userId: "92",
      }),
    ]

    renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          1,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      modelCount: 0,
      successCount: 0,
      failureCount: 2,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Parse,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.InvalidResponseShape,
    })
  })

  it("tracks profile catalog load success and failure without profile details", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    mockFetchApiCredentialModelIds
      .mockResolvedValueOnce(["gpt-4o-mini", "claude-sonnet"])
      .mockRejectedValueOnce(new Error("private profile error"))

    const profileSource = createProfileSource({
      id: "profile-analytics",
      name: "Private Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    const { rerender } = renderHook(
      ({ source }) =>
        useModelData({
          selectedSource: source,
          accounts: [],
        }),
      {
        initialProps: { source: profileSource },
        wrapper: createWrapper(),
      },
    )

    await waitFor(() => {
      expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(1)
    })
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelProfile,
      modelCount: 2,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "modelList:status.dataLoaded",
      { id: "model-list-success", position: "top-center" },
    )

    rerender({
      source: createProfileSource({
        ...profileSource.profile,
        updatedAt: 3,
      }),
    })

    await waitFor(
      () => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledTimes(
          2,
        )
      },
      { timeout: 3000 },
    )
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelProfile,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })
  })

  it("passes React Query abort signals to profile catalog model fetches", async () => {
    let receivedSignal: AbortSignal | undefined
    mockFetchApiCredentialModelIds.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) => {
        receivedSignal = abortSignal
        return new Promise<string[]>((resolve) => {
          abortSignal?.addEventListener("abort", () => resolve([]), {
            once: true,
          })
        })
      },
    )

    const profileSource = createProfileSource({
      id: "profile-cancel",
      name: "Cancelable Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    const initialProps: { source: ModelManagementSource | null } = {
      source: profileSource,
    }
    const { rerender } = renderHook(
      ({ source }: { source: ModelManagementSource | null }) =>
        useModelData({
          selectedSource: source,
          accounts: [],
        }),
      {
        initialProps,
        wrapper: createWrapper(),
      },
    )

    await waitFor(() => expect(receivedSignal).toBeDefined())

    rerender({ source: null })

    expect(receivedSignal?.aborted).toBe(true)
  })

  it("tracks fallback catalog success and failure with sanitized source kind", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const fallbackToken = {
      id: 8,
      user_id: 75,
      key: "sk-only",
      status: 1,
      name: "Private token",
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      used_quota: 0,
    }

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([fallbackToken])
    mockLoadAccountRuntimeKeyFallbackPricingResponse
      .mockResolvedValueOnce({
        data: [
          {
            model_name: "fallback-model",
            quota_type: 0,
            model_ratio: 0,
            model_price: 0,
            completion_ratio: 1,
            enable_groups: [],
            supported_endpoint_types: [],
          },
        ],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
      .mockRejectedValueOnce(new Error("private fallback error"))

    const account = createDisplayAccount({
      id: "analytics-fallback-account",
      baseUrl: "https://fallback-analytics.example.com",
      token: "access-token",
      userId: "75",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
          "account_key_resource:analytics-fallback-account:unknown:account:8",
        )
      },
      { timeout: 3000 },
    )

    mockTrackProductAnalyticsActionCompleted.mockClear()
    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })

    expect(result.current.hasAuthoritativePricingData).toBe(true)

    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelFallbackCatalog,
      modelCount: 1,
      fallbackAvailable: true,
      fallbackUsed: true,
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "modelList:status.dataLoaded",
      { id: "model-list-success", position: "top-center" },
    )

    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })

    expect(result.current.pricingData?.data[0]?.model_name).toBe(
      "fallback-model",
    )
    expect(result.current.hasAuthoritativePricingData).toBe(false)

    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelFallbackCatalog,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
      failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
      fallbackAvailable: true,
      fallbackUsed: true,
    })
  })

  it("refetches single-account pricing when site or auth type changes", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          {
            model_name: "access-token-model",
            quota_type: 0,
            model_ratio: 1,
            model_price: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
            supported_endpoint_types: [],
          },
        ],
        groupRatios: { default: 1 },
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["default"],
        },
      })
      .mockResolvedValueOnce({
        data: [
          {
            model_name: "cookie-model",
            quota_type: 0,
            model_ratio: 1,
            model_price: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
            supported_endpoint_types: [],
          },
        ],
        groupRatios: { default: 1 },
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["default"],
        },
      })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const firstAccount = createDisplayAccount({
      id: "credential-change-account",
      baseUrl: "https://credential-change.example.com",
      userId: "61",
      siteType: SITE_TYPES.UNKNOWN,
      authType: AuthTypeEnum.AccessToken,
    })
    const secondAccount = createDisplayAccount({
      id: "credential-change-account",
      baseUrl: "https://credential-change.example.com",
      userId: "61",
      siteType: "new-api",
      authType: AuthTypeEnum.Cookie,
      cookieAuthSessionCookie: "session=updated",
    })

    type HookProps = {
      selectedSource: ReturnType<typeof createAccountSource>
      accounts: DisplaySiteData[]
    }

    const { result, rerender } = renderHook(
      ({ selectedSource, accounts }: HookProps) =>
        useModelData({
          selectedSource,
          accounts,
        }),
      {
        initialProps: {
          selectedSource: createAccountSource(firstAccount),
          accounts: [firstAccount],
        },
        wrapper: createWrapper(),
      },
    )

    await waitFor(() => {
      expect(fetchPricing).toHaveBeenCalledTimes(1)
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "access-token-model",
      )
    })

    rerender({
      selectedSource: createAccountSource(secondAccount),
      accounts: [secondAccount],
    })

    await waitFor(() => {
      expect(fetchPricing).toHaveBeenCalledTimes(2)
      expect(fetchPricing).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accountId: "credential-change-account",
          auth: expect.objectContaining({
            authType: AuthTypeEnum.Cookie,
            cookie: "session=updated",
          }),
        }),
      )
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "cookie-model",
      )
    })
  })

  it.each([false, true])(
    "updates live account facts without reloading catalog (all accounts: %s)",
    async (allAccounts) => {
      const fetchPricing = vi.fn().mockResolvedValue({
        data: [],
        success: true,
        groupRatios: {},
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(fetchPricing),
      )
      const account = createDisplayAccount({
        id: "live-account-facts",
        name: "Before",
        exchangeRate: 7,
      })
      const { result, rerender } = renderHook(
        ({ account }: { account: DisplaySiteData }) =>
          useModelData({
            selectedSource: allAccounts
              ? createAllAccountsSource()
              : createAccountSource(account),
            accounts: [account],
          }),
        { initialProps: { account }, wrapper: createWrapper() },
      )
      await waitFor(() =>
        expect(result.current.pricingContexts[0]?.account.name).toBe("Before"),
      )
      const updated = {
        ...account,
        name: "After",
        exchangeRate: 8,
        token: "updated-account-token",
      }
      rerender({ account: updated })
      await waitFor(() =>
        expect(result.current.pricingContexts[0]?.account).toEqual(updated),
      )
      expect(fetchPricing).toHaveBeenCalledTimes(1)
    },
  )

  it("uses cached single-account pricing scoped by site and auth type", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn()
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "cached-pricing-account",
      baseUrl: "https://cached-pricing.example.com",
      userId: "64",
      siteType: "new-api",
      authType: AuthTypeEnum.Cookie,
      cookieAuthSessionCookie: "session=cached",
    })
    const cacheKey = [
      account.id,
      account.baseUrl,
      account.userId,
      account.siteType,
      account.authType,
    ].join("|")
    const cachedPricing = {
      data: [
        {
          model_name: "cached-model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { default: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    }

    await modelPricingCache.invalidate(cacheKey)
    await modelPricingCache.set(cacheKey, cachedPricing)

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.pricingData?.data[0]?.model_name).toBe(
        "cached-model",
      )
    })
    expect(fetchPricing).not.toHaveBeenCalled()
    expectLastModelDataAnalyticsCompletion({
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
      modelCount: 1,
      siteType: "new-api",
      requestedAuthMode: AuthTypeEnum.Cookie,
      cacheHit: true,
    })

    await modelPricingCache.invalidate(cacheKey)
  })

  it("does not return cached pricing before account-source readiness allows direct pricing", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi
      .fn()
      .mockRejectedValue(new Error("fetch should not be called"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.SUB2API,
    } as any)

    const account = createDisplayAccount({
      id: "cached-unsupported-sub2api",
      baseUrl: "https://cached-sub2api.example.com",
      siteType: SITE_TYPES.SUB2API,
      userId: "cached-sub2api-user",
    })
    const cacheKey = [
      account.id,
      account.baseUrl,
      account.userId,
      account.siteType,
      account.authType,
    ].join("|")

    await modelPricingCache.invalidate(cacheKey)
    await modelPricingCache.set(cacheKey, {
      data: [
        {
          model_name: "stale-sub2api-model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { default: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: ["default"],
      },
    })

    try {
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )

      await waitFor(() => {
        expect(result.current.unsupportedSource).toBe(true)
      })
      expect(result.current.loadErrorMessage).toBeNull()
      expect(fetchPricing).not.toHaveBeenCalled()
      expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
      expect(result.current.pricingData).toBeNull()
    } finally {
      await modelPricingCache.invalidate(cacheKey)
    }
  })

  it("reports every failed FreeModel key for a favorite but still rejects a failed full catalog", async () => {
    const account = createDisplayAccount({
      id: "one",
      siteType: SITE_TYPES.FREEMODEL,
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.FREEMODEL,
      account: { modelCatalog: { fetchModels: vi.fn() } },
    })
    const keys = ["Alpha", "Bravo"].map((label, i) =>
      buildAccountKeyResourceRuntimeKey(account, {
        label,
        secret: "fixture-" + label,
        ref: {
          accountId: account.id,
          siteType: SITE_TYPES.FREEMODEL,
          scopeKey: "default",
          resourceId: String(i + 1),
        },
      }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(keys)
    const failure = new Error("Unavailable")
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockRejectedValue(failure)
    await expect(
      loadAccountCatalogSource({
        account,
        loadScope: {},
        includeRuntimeKeyCatalogs: true,
      }),
    ).rejects.toBe(failure)
    await expect(
      loadAccountCatalogModelSource({ account, modelId: "terra" }),
    ).resolves.toMatchObject({
      contexts: [],
      failedSourceIds: [
        "one:runtime-key:account_key_resource:one:freemodel:default:1",
        "one:runtime-key:account_key_resource:one:freemodel:default:2",
      ],
    })
  })

  it("loads all-accounts service-credential runtime keys without legacy token fallback", async () => {
    const runtimePricing = {
      data: [
        {
          model_name: "codex-runtime-model",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    }
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.SHAREDCHAT,
      account: {
        modelCatalog: {
          fetchModels: vi.fn().mockResolvedValue(["codex-runtime-model"]),
        },
        serviceCredential: {
          fetch: vi.fn(),
        },
      },
    } as any)

    const account = createDisplayAccount({
      id: "sharedchat-all-accounts-runtime",
      name: "SharedChat",
      siteType: SITE_TYPES.SHAREDCHAT,
      baseUrl: "https://sharedchat.example.invalid",
      authType: AuthTypeEnum.Cookie,
      token: "",
      cookieAuthSessionCookie: "connect.sid=redacted",
      userId: "12672",
    })
    const runtimeKey = {
      id: "service_credential:sharedchat-all-accounts-runtime:codex",
      source: "service_credential",
      account,
      accountId: account.id,
      accountName: account.name,
      siteType: account.siteType,
      label: "Codex",
      secret: "sk-sharedchat-codex",
      baseUrl: "https://sharedchat.example.invalid",
      status: "active",
      capabilities: {
        copy: true,
        export: true,
        verify: true,
        fetchRuntimeModels: true,
        rotate: false,
        updateToken: false,
        deleteToken: false,
      },
      service: "codex",
      credential: {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "sk-sharedchat-codex",
        isAuthenticated: true,
        baseUrl: "https://sharedchat.example.invalid",
      },
    }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([runtimeKey])
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockResolvedValueOnce(
      runtimePricing,
    )

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.pricingContexts).toHaveLength(1)
    })

    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledWith(
      account,
      modelListKeyRead,
    )
    expect(
      mockLoadAccountRuntimeKeyFallbackPricingResponse,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        account,
        runtimeKey,
        abortSignal: expect.anything(),
      }),
    )
    expect(result.current.pricingContexts[0]).toEqual({
      account,
      pricing: runtimePricing,
      sourceIdentity: {
        kind: "account-runtime-key",
        id: "sharedchat-all-accounts-runtime:runtime-key:service_credential:sharedchat-all-accounts-runtime:codex",
        runtimeKeyId:
          "service_credential:sharedchat-all-accounts-runtime:codex",
        runtimeKeyName: "Codex",
      },
    })

    const otherKey = { ...runtimeKey, id: "other", label: "Other" }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      runtimeKey,
      otherKey,
    ])
    mockLoadAccountRuntimeKeyFallbackPricingResponse
      .mockResolvedValueOnce(runtimePricing)
      .mockResolvedValueOnce({
        ...runtimePricing,
        data: [{ ...runtimePricing.data[0], model_name: "unrelated" }],
      })
    await act(async () => {
      const outcome = await result.current.refreshModelPricingData!(
        "codex-runtime-model",
        (id) => id,
      )
      expect(outcome.successfulSourceIds).toEqual([
        result.current.pricingContexts[0]!.sourceIdentity!.id,
      ])
      expect(outcome.failedSourceIds).toEqual([])
      expect(outcome.notFoundSourceIds).toEqual([
        "sharedchat-all-accounts-runtime:runtime-key:other",
      ])
    })
    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenLastCalledWith(
      account,
      modelListKeyRead,
    )
    expect(result.current.refreshPricingContexts).toHaveLength(1)

    // This time the previously loaded key disappears from the inventory.
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([otherKey])
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockResolvedValueOnce(
      runtimePricing,
    )
    await act(async () => {
      const outcome = await result.current.refreshModelPricingData!(
        "codex-runtime-model",
        (id) => id,
      )
      expect(outcome.successfulSourceIds).toEqual([
        "sharedchat-all-accounts-runtime:runtime-key:other",
      ])
      expect(outcome.failedSourceIds).toEqual([
        result.current.pricingContexts[0]!.sourceIdentity!.id,
      ])
    })
  })

  it("loads SharedChat Codex service credentials as token-scoped fallback keys", async () => {
    const fetchPricing = vi
      .fn()
      .mockRejectedValue(new Error("account pricing should not be called"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: SITE_TYPES.SHAREDCHAT,
      account: {
        modelCatalog: {
          fetchModels: vi.fn(),
        },
        serviceCredential: {
          fetch: vi.fn(),
        },
      },
    } as any)
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      {
        id: -1,
        name: "Codex",
        key: "sk-sharedchat-codex",
        status: 1,
        user_id: 12672,
        created_time: 0,
        accessed_time: 0,
        expired_time: -1,
        remain_quota: 0,
        unlimited_quota: false,
        used_quota: 0,
      },
    ])

    const account = createDisplayAccount({
      id: "sharedchat-runtime-fallback-account",
      siteType: SITE_TYPES.SHAREDCHAT,
      baseUrl: "https://new.sharedchat.cc",
      authType: AuthTypeEnum.Cookie,
      token: "",
      cookieAuthSessionCookie: "connect.sid=redacted",
      userId: "12672",
    })
    const selectedSource = createAccountSource(account)
    expect(selectedSource.capabilities.supportsPricing).toBe(true)

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource,
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountFallback?.runtimeKeys).toEqual([
        expect.objectContaining({
          id: "service_credential:sharedchat-runtime-fallback-account:codex",
          label: "Codex",
          secret: "sk-sharedchat-codex",
          status: "active",
        }),
      ])
    })

    expect(result.current.accountFallback?.isAvailable).toBe(true)
    expect(result.current.accountFallback?.statusScope).toBe("runtime-key")
    expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
      "service_credential:sharedchat-runtime-fallback-account:codex",
    )
    expect(fetchPricing).not.toHaveBeenCalled()
    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledWith(
      account,
      modelListKeyRead,
    )
  })

  it("keeps New API direct-pricing failures account-scoped instead of token fallback-scoped", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi
      .fn()
      .mockRejectedValue(new Error("direct pricing failed"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const account = createDisplayAccount({
      id: "new-api-direct-failure",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://new-api-direct-failure.example.invalid",
      userId: "new-api-user",
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([])

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.loadErrorMessage).toBe(
          "modelList:status.failureReasons.unknown",
        )
      },
      { timeout: 3000 },
    )
    await waitFor(() => {
      expect(result.current.accountFallback?.statusScope).toBe("account")
    })
    expect(fetchPricing).toHaveBeenCalled()
    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledWith(
      account,
      modelListKeyRead,
    )
  })

  it("does not load fallback keys after a 401 and exposes the expired-login state", async () => {
    const fetchPricing = vi
      .fn()
      .mockRejectedValue(
        new ApiError(
          "private auth failure",
          401,
          "/api/pricing",
          API_ERROR_CODES.HTTP_401,
        ),
      )
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    const account = createDisplayAccount({
      id: "new-api-expired-login",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://new-api-expired.example.invalid",
      userId: "expired-user",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.authenticationExpired).toBe(true)
    })
    expect(result.current.loadErrorMessage).toBe(
      "modelList:status.authenticationExpired",
    )
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
  })

  it("identifies only direct account login failures in a mixed catalog", async () => {
    const fetchPricing = vi
      .fn()
      .mockRejectedValue(
        new ApiError(
          "Unauthorized",
          401,
          "/api/pricing",
          API_ERROR_CODES.HTTP_401,
        ),
      )
    vi.mocked(getSiteTypeCapabilities).mockImplementation((siteType) =>
      createMockSiteTypeCapabilities(fetchPricing, {
        siteType:
          siteType === SITE_TYPES.SUB2API
            ? SITE_TYPES.SUB2API
            : SITE_TYPES.NEW_API,
      }),
    )
    const accounts = [
      createDisplayAccount({ id: "expired", siteType: SITE_TYPES.NEW_API }),
      createDisplayAccount({ id: "plaza", siteType: SITE_TYPES.SUB2API }),
    ]
    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountQueryStates).toMatchObject([
        { hasError: true },
        { hasError: true },
      ])
    })
    const [expired, plaza] = result.current.accountQueryStates
    expect(expired?.authenticationExpired).toBe(true)
    expect(plaza?.authenticationExpired).toBeFalsy()
  })

  it("marks all-account queries as loading before each account returns data", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const firstDeferred = createDeferred<{
      data: never[]
      groupRatios: Record<string, never>
      success: true
      groupAccess: {
        kind: typeof MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE
        usableGroups: string[]
      }
    }>()
    const secondDeferred = createDeferred<{
      data: never[]
      groupRatios: Record<string, never>
      success: true
      groupAccess: {
        kind: typeof MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE
        usableGroups: string[]
      }
    }>()
    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      return accountId === "a" ? firstDeferred.promise : secondDeferred.promise
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "a",
        baseUrl: "https://a.example.com",
        userId: "1",
      }),
      createDisplayAccount({
        id: "b",
        baseUrl: "https://b.example.com",
        userId: "2",
      }),
    ]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountQueryStates).toEqual([
        expect.objectContaining({
          account: expect.objectContaining({ id: "a" }),
          isLoading: true,
          hasData: false,
          hasError: false,
          errorType: undefined,
        }),
        expect.objectContaining({
          account: expect.objectContaining({ id: "b" }),
          isLoading: true,
          hasData: false,
          hasError: false,
          errorType: undefined,
        }),
      ])
    })

    await act(async () => {
      firstDeferred.resolve({
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
      secondDeferred.resolve({
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
      await Promise.all([firstDeferred.promise, secondDeferred.promise])
    })

    await waitFor(() => {
      expect(result.current.accountQueryStates).toEqual([
        expect.objectContaining({
          account: expect.objectContaining({ id: "a" }),
          isLoading: false,
          hasData: true,
          hasError: false,
          errorType: undefined,
        }),
        expect.objectContaining({
          account: expect.objectContaining({ id: "b" }),
          isLoading: false,
          hasData: true,
          hasError: false,
          errorType: undefined,
        }),
      ])
    })
  })

  it("loads a profile-backed model catalog without a SiteAccount", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    const fetchPricing = vi.fn()
    const mockedgetSiteTypeCapabilities = vi.mocked(getSiteTypeCapabilities)
    mockedgetSiteTypeCapabilities.mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    mockFetchApiCredentialModelIds.mockResolvedValueOnce([
      "gpt-4o-mini",
      "claude-3-5-sonnet",
    ])

    const profileSource = createProfileSource({
      id: "profile-1",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: profileSource,
          accounts: [],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(mockFetchApiCredentialModelIds).toHaveBeenCalledWith(
        expect.objectContaining({
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          baseUrl: "https://profile.example.com",
          apiKey: "sk-secret",
          abortSignal: expect.anything(),
        }),
      ),
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data).toHaveLength(2),
    )

    expect(result.current.hasAuthoritativePricingData).toBe(true)

    expect(
      result.current.pricingData?.data.map((item) => item.model_name),
    ).toEqual(["gpt-4o-mini", "claude-3-5-sonnet"])
    expect(fetchPricing).not.toHaveBeenCalled()
  })

  it("retains profile models and sanitized diagnostics after a failed refresh", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    mockFetchApiCredentialModelIds
      .mockResolvedValueOnce(["gpt-4o-mini"])
      .mockRejectedValue(new Error("refresh failed with sk-private"))

    const profileSource = createProfileSource({
      id: "profile-retained-refresh",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-private",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })
    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: profileSource,
          accounts: [],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() =>
      expect(result.current.pricingData?.data).toHaveLength(1),
    )
    const successfulLoadAt = result.current.dataUpdatedAt
    expect(successfulLoadAt).toBeGreaterThan(0)
    await act(async () => {
      await result.current.loadPricingData()
    })

    await waitFor(() => {
      expect(result.current.loadErrorMessage).toBe(
        "refresh failed with [REDACTED]",
      )
    })
    expect(result.current.pricingData?.data[0]?.model_name).toBe("gpt-4o-mini")
    expect(result.current.dataUpdatedAt).toBe(successfulLoadAt)
    expect(toastErrorMock).not.toHaveBeenCalled()
  })

  it("clears single-account errors when the query becomes idle", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "error-account",
      baseUrl: "https://error.example.com",
      userId: "9",
    })
    type HookProps = {
      selectedSource: ReturnType<typeof createAccountSource> | null
    }
    const initialProps: HookProps = {
      selectedSource: createAccountSource(account),
    }

    const { result, rerender } = renderHook(
      ({ selectedSource }: HookProps) =>
        useModelData({
          selectedSource,
          accounts: [account],
        }),
      {
        initialProps,
        wrapper: createWrapper(),
      },
    )

    await waitFor(
      () => {
        expect(result.current.loadErrorMessage).not.toBeNull()
      },
      { timeout: 3000 },
    )

    rerender({ selectedSource: null })

    await waitFor(() => {
      expect(result.current.loadErrorMessage).toBeNull()
      expect(result.current.dataFormatError).toBe(false)
    })
  })

  it("loads an account-key fallback catalog after a single-account failure", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const firstAttempt = createDeferred<never>()
    const fetchPricing = vi
      .fn()
      .mockReturnValueOnce(firstAttempt.promise)
      .mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "fallback-account",
      baseUrl: "https://fallback.example.com",
      userId: "11",
    })

    const fallbackTokens = [
      {
        id: 1,
        user_id: 11,
        key: "sk-first",
        status: 1,
        name: "First key",
        created_time: 0,
        accessed_time: 0,
        expired_time: -1,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
      {
        id: 2,
        user_id: 11,
        key: "sk-second",
        status: 1,
        name: "Second key",
        created_time: 0,
        accessed_time: 0,
        expired_time: -1,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ]

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce(fallbackTokens)
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockResolvedValueOnce({
      data: [
        {
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })

    const { result, rerender } = renderHook(
      ({ account }: { account: DisplaySiteData }) =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { initialProps: { account }, wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(fetchPricing).toHaveBeenCalledTimes(1)
    })
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
    firstAttempt.reject(new Error("boom"))

    await waitFor(() => {
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
    })
    expect(fetchPricing).toHaveBeenCalledTimes(2)
    expect(toastErrorMock).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(result.current.accountFallback?.runtimeKeys).toHaveLength(2)
    })

    expect(result.current.accountFallback?.selectedRuntimeKeyId).toBeNull()

    act(() => {
      result.current.accountFallback?.setSelectedRuntimeKeyId(
        "account_key_resource:fallback-account:unknown:account:2",
      )
    })
    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })

    await waitFor(() => {
      expect(
        mockLoadAccountRuntimeKeyFallbackPricingResponse,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          account,
          runtimeKey: expect.objectContaining({
            id: "account_key_resource:fallback-account:unknown:account:2",
            legacyTokenId: atIndex(fallbackTokens, 1).id,
          }),
          abortSignal: expect.anything(),
        }),
      )
    })

    await waitFor(() => {
      expect(result.current.accountFallback?.isActive).toBe(true)
    })

    expect(result.current.loadErrorMessage).toBeNull()
    expect(
      result.current.pricingData?.data.map((item) => item.model_name),
    ).toEqual(["gpt-4o-mini"])
    const identity = result.current.pricingContexts[0]?.sourceIdentity
    const updatedAccount = {
      ...account,
      name: "Updated fallback account",
      exchangeRate: 8,
    }
    rerender({ account: updatedAccount })
    await waitFor(() =>
      expect(result.current.pricingContexts[0]?.account).toEqual(
        updatedAccount,
      ),
    )
    expect(result.current.pricingContexts[0]?.sourceIdentity).toEqual(identity)
    expect(
      mockLoadAccountRuntimeKeyFallbackPricingResponse,
    ).toHaveBeenCalledTimes(1)

    const firstId = atIndex(result.current.accountFallback!.runtimeKeys, 0).id
    const before = fetchPricing.mock.calls.length
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockRejectedValueOnce(
      new Error("Key unavailable"),
    )
    await act(async () => {
      await result.current.accountFallback?.loadCatalog(firstId)
    })
    expect(
      mockLoadAccountRuntimeKeyFallbackPricingResponse,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        runtimeKey: expect.objectContaining({ id: firstId }),
      }),
    )
    expect(result.current.accountFallback?.activeRuntimeKeyName).toBe(
      "Second key",
    )
    expect(result.current.accountFallback?.failedRuntimeKeyId).toBe(firstId)
    expect(result.current.pricingContexts[0]?.sourceIdentity).toEqual(identity)
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockResolvedValueOnce(
      result.current.pricingData!,
    )
    await act(async () => {
      await result.current.accountFallback?.loadCatalog(firstId)
    })
    expect(result.current.accountFallback?.activeRuntimeKeyName).toBe(
      "First key",
    )
    expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(firstId)
    expect(result.current.accountFallback?.catalogLoadErrorMessage).toBeNull()
    expect(fetchPricing).toHaveBeenCalledTimes(before)
  })

  it("refreshes an active account-key fallback catalog instead of retrying direct pricing", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const firstAttempt = createDeferred<never>()
    const fetchPricing = vi
      .fn()
      .mockReturnValueOnce(firstAttempt.promise)
      .mockRejectedValueOnce(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "fallback-reset-account",
      baseUrl: "https://fallback-reset.example.com",
      userId: "15",
    })

    const fallbackToken = {
      id: 7,
      user_id: 15,
      key: "sk-only",
      status: 1,
      name: "Only key",
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      used_quota: 0,
    }

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([fallbackToken])
    const createFallbackPricing = (modelName: string) => ({
      data: [
        {
          model_name: modelName,
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    mockLoadAccountRuntimeKeyFallbackPricingResponse
      .mockResolvedValueOnce(createFallbackPricing("stale-fallback-model"))
      .mockResolvedValueOnce(createFallbackPricing("fresh-fallback-model"))

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(fetchPricing).toHaveBeenCalledTimes(1)
    })
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
    firstAttempt.reject(new Error("boom"))
    await waitFor(
      () => {
        expect(result.current.loadErrorMessage).toBe(
          "modelList:status.failureReasons.unknown",
        )
      },
      { timeout: 3000 },
    )
    await waitFor(
      () => {
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      },
      { timeout: 3000 },
    )
    await waitFor(() => {
      expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
        "account_key_resource:fallback-reset-account:unknown:account:7",
      )
    })
    expect(fetchPricing).toHaveBeenCalledTimes(2)

    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })
    await waitFor(() => {
      expect(result.current.accountFallback?.isActive).toBe(true)
    })
    expect(result.current.pricingData?.data[0]?.model_name).toBe(
      "stale-fallback-model",
    )
    const pricingCallCountBeforeRefresh = fetchPricing.mock.calls.length

    await act(async () => {
      await result.current.loadPricingData()
    })

    await waitFor(() => {
      expect(
        mockLoadAccountRuntimeKeyFallbackPricingResponse,
      ).toHaveBeenCalledTimes(2)
    })

    expect(result.current.loadErrorMessage).toBeNull()
    expect(result.current.accountFallback?.isActive).toBe(true)
    expect(
      result.current.pricingData?.data.map((item) => item.model_name),
    ).toEqual(["fresh-fallback-model"])
    expect(fetchPricing).toHaveBeenCalledTimes(pricingCallCountBeforeRefresh)
  })

  it("discards stale fallback runtime-key results after switching accounts", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const deferredTokens = createDeferred<any[]>()
    const fetchPricing = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    mockFetchDisplayAccountRuntimeKeys.mockReturnValueOnce(
      deferredTokens.promise,
    )

    const firstAccount = createDisplayAccount({
      id: "first-account",
      baseUrl: "https://first.example.com",
      userId: "21",
    })
    const secondAccount = createDisplayAccount({
      id: "second-account",
      baseUrl: "https://second.example.com",
      userId: "22",
    })

    type HookProps = {
      selectedSource: ReturnType<typeof createAccountSource> | null
      accounts: DisplaySiteData[]
    }

    const { result, rerender } = renderHook(
      ({ selectedSource, accounts }: HookProps) =>
        useModelData({
          selectedSource,
          accounts,
        }),
      {
        initialProps: {
          selectedSource: createAccountSource(firstAccount),
          accounts: [firstAccount, secondAccount],
        },
        wrapper: createWrapper(),
      },
    )

    await waitFor(
      () => {
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      },
      { timeout: 3000 },
    )

    rerender({
      selectedSource: createAccountSource(secondAccount),
      accounts: [firstAccount, secondAccount],
    })

    await act(async () => {
      deferredTokens.resolve([
        {
          id: 9,
          user_id: 21,
          key: "sk-stale",
          status: 1,
          name: "Stale key",
          created_time: 0,
          accessed_time: 0,
          expired_time: -1,
          remain_quota: 0,
          unlimited_quota: true,
          used_quota: 0,
        },
      ])
      await deferredTokens.promise
    })

    await waitFor(() => {
      expect(result.current.accountFallback?.runtimeKeys).toEqual([])
      expect(result.current.accountFallback?.selectedRuntimeKeyId).toBeNull()
      expect(result.current.pricingData).toEqual({
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
    })
  })

  it.each(["success", "failure"])(
    "ignores a superseded key catalog's late %s while the current key is loading",
    async (outcome) => {
      vi.mocked(getSiteTypeCapabilities).mockReturnValue(
        createMockSiteTypeCapabilities(
          vi.fn().mockRejectedValue(new Error("unavailable")),
        ),
      )
      const account = createDisplayAccount({
        id: "switching-keys",
        baseUrl: "https://switching-keys.example.com",
        userId: "31",
      })
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
        buildNewApiToken({ id: 1, name: "First", key: "sk-first" }),
        buildNewApiToken({ id: 2, name: "Second", key: "sk-second" }),
      ])
      const first = createDeferred<unknown>()
      const second = createDeferred<unknown>()
      mockLoadAccountRuntimeKeyFallbackPricingResponse
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
      const catalog = (name: string) => ({
        success: true,
        data: [{ model_name: name }],
        groupRatios: {},
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      })
      const { result } = renderHook(
        () =>
          useModelData({
            selectedSource: createAccountSource(account),
            accounts: [account],
          }),
        { wrapper: createWrapper() },
      )
      await waitFor(() =>
        expect(result.current.accountFallback?.runtimeKeys).toHaveLength(2),
      )
      const fallback = result.current.accountFallback!
      const earlier = atIndex(fallback.runtimeKeys, 0)
      const latest = atIndex(fallback.runtimeKeys, 1)
      await act(async () => {
        await fallback.loadCatalog("removed-key")
      })
      expect(
        mockLoadAccountRuntimeKeyFallbackPricingResponse,
      ).not.toHaveBeenCalled()
      let pending!: Promise<void>
      let current!: Promise<void>
      act(() => {
        pending = fallback.loadCatalog(earlier.id)
        current = fallback.loadCatalog(latest.id)
      })
      await act(async () => {
        if (outcome === "success") first.resolve(catalog("stale-model"))
        else first.reject(new Error("stale error"))
        await pending
      })
      expect(result.current.accountFallback).toMatchObject({
        isLoadingCatalog: true,
        catalogLoadErrorMessage: null,
        isActive: false,
      })
      await act(async () => {
        second.resolve(catalog("current-model"))
        await current
      })
      expect(result.current.accountFallback).toMatchObject({
        selectedRuntimeKeyId: latest.id,
        isLoadingCatalog: false,
        isActive: true,
      })
      expect(result.current.pricingData?.data).toMatchObject([
        { model_name: "current-model" },
      ])
    },
  )

  it("aborts manual fallback catalog loading when the hook unmounts", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const fallbackToken = {
      id: 42,
      user_id: 31,
      key: "sk-fallback",
      status: 1,
      name: "Fallback key",
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      used_quota: 0,
    }
    let receivedSignal: AbortSignal | undefined
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([fallbackToken])
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) => {
        receivedSignal = abortSignal
        return new Promise(() => {})
      },
    )

    const account = createDisplayAccount({
      id: "unmount-fallback-account",
      baseUrl: "https://unmount-fallback.example.com",
      userId: "31",
    })

    const { result, unmount } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(() => {
      expect(result.current.accountFallback?.isAvailable).toBe(true)
    })

    await act(async () => {
      await result.current.accountFallback?.loadRuntimeKeys()
    })

    await waitFor(() => {
      expect(result.current.accountFallback?.runtimeKeys).toHaveLength(1)
    })

    act(() => {
      void result.current.accountFallback?.loadCatalog()
    })

    await waitFor(() => expect(receivedSignal).toBeDefined())
    unmount()

    expect(receivedSignal?.aborted).toBe(true)
  })

  it("retranslates fallback key-load errors without reloading or repeating notifications", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )
    mockFetchDisplayAccountRuntimeKeys.mockRejectedValueOnce(
      new AccountKeyResourceError({ code: "unexpected" }),
    )

    const account = createDisplayAccount({
      id: "invalid-token-account",
      baseUrl: "https://invalid-token.example.com",
      userId: "31",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      },
      { timeout: 3000 },
    )
    await waitFor(
      () => {
        expect(result.current.accountFallback?.runtimeKeyLoadErrorMessage).toBe(
          "modelList:status.fallback.loadKeysFailedFallback",
        )
      },
      { timeout: 3000 },
    )
    expect(result.current.accountFallback?.runtimeKeys).toEqual([])
    const notifications = toastErrorMock.mock.calls.length
    testI18n.addResourceBundle(
      "zh-CN",
      "modelList",
      (await import("~/locales/zh-CN/modelList.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(result.current.accountFallback?.runtimeKeyLoadErrorMessage).toBe(
        testI18n.t("modelList:status.fallback.loadKeysFailedFallback"),
      )
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      expect(toastErrorMock).toHaveBeenCalledTimes(notifications)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })

  it("retranslates fallback-model errors without retrying the catalog or dropping the selected key", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const fallbackToken = {
      id: 5,
      user_id: 41,
      key: "sk-only",
      status: 1,
      name: "Only key",
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      used_quota: 0,
    }

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([fallbackToken])
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockRejectedValueOnce(
      new Error(""),
    )

    const account = createDisplayAccount({
      id: "catalog-error-account",
      baseUrl: "https://catalog-error.example.com",
      userId: "41",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      },
      { timeout: 3000 },
    )
    await waitFor(
      () => {
        expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
          "account_key_resource:catalog-error-account:unknown:account:5",
        )
      },
      { timeout: 3000 },
    )

    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })

    await waitFor(
      () => {
        expect(result.current.accountFallback?.catalogLoadErrorMessage).toBe(
          "modelList:status.fallback.loadModelsFailedFallbackDetail",
        )
      },
      { timeout: 3000 },
    )
    expect(toastErrorMock).toHaveBeenCalledWith(
      "modelList:status.fallback.loadModelsFailedFallback",
    )
    const notifications = toastErrorMock.mock.calls.length
    const catalogRequests =
      mockLoadAccountRuntimeKeyFallbackPricingResponse.mock.calls.length
    testI18n.addResourceBundle(
      "zh-CN",
      "modelList",
      (await import("~/locales/zh-CN/modelList.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(result.current.accountFallback?.catalogLoadErrorMessage).toBe(
        testI18n.t("modelList:status.fallback.loadModelsFailedFallbackDetail"),
      )
      expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
        "account_key_resource:catalog-error-account:unknown:account:5",
      )
      expect(
        mockLoadAccountRuntimeKeyFallbackPricingResponse,
      ).toHaveBeenCalledTimes(catalogRequests)
      expect(toastErrorMock).toHaveBeenCalledTimes(notifications)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })

  it("classifies fallback catalog structured failures without leaking details", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockRejectedValue(new Error("boom"))
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const fallbackToken = {
      id: 6,
      user_id: 42,
      key: "sk-only",
      status: 1,
      name: "Only key",
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      used_quota: 0,
    }

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([fallbackToken])
    mockLoadAccountRuntimeKeyFallbackPricingResponse.mockRejectedValueOnce(
      new Error("sanitized fallback failure", {
        cause: new ApiError(
          "private auth failure for sk-only",
          401,
          "/v1/models",
          API_ERROR_CODES.HTTP_401,
        ),
      }),
    )

    const account = createDisplayAccount({
      id: "catalog-auth-error-account",
      baseUrl: "https://catalog-auth-error.example.com",
      userId: "42",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
      },
      { timeout: 3000 },
    )
    await waitFor(
      () => {
        expect(result.current.accountFallback?.selectedRuntimeKeyId).toBe(
          "account_key_resource:catalog-auth-error-account:unknown:account:6",
        )
      },
      { timeout: 3000 },
    )
    mockTrackProductAnalyticsActionCompleted.mockClear()

    await act(async () => {
      await result.current.accountFallback?.loadCatalog()
    })

    await waitFor(() => {
      expectLastModelDataAnalyticsCompletion({
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
        sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelFallbackCatalog,
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
        failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
        failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.AuthInvalid,
        fallbackAvailable: true,
        fallbackUsed: true,
      })
    })
    expect(
      JSON.stringify(mockTrackProductAnalyticsActionCompleted.mock.calls),
    ).not.toContain("sk-only")
  })

  it("reports mixed invalid-format and load-failed states in all-accounts mode", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockImplementation(({ accountId }) => {
      if (accountId === "bad-format") {
        return Promise.resolve({
          data: null,
          groupRatios: {},
          success: true,
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
        })
      }

      return Promise.reject(
        new Error("Rejected fixture-access and fixture-session"),
      )
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const accounts = [
      createDisplayAccount({
        id: "bad-format",
        baseUrl: "https://bad-format.example.com",
        userId: "51",
      }),
      createDisplayAccount({
        id: "load-failed",
        baseUrl: "https://load-failed.example.com",
        userId: "52",
        token: "fixture-access",
        cookieAuthSessionCookie: "session=fixture-session",
      }),
    ]

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAllAccountsSource(),
          accounts,
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.dataFormatError).toBe(true)
        expect(result.current.loadErrorMessage).toBe(
          "modelList:status.loadFailedWithReason",
        )
        expect(result.current.accountQueryStates).toEqual([
          expect.objectContaining({
            account: expect.objectContaining({ id: "bad-format" }),
            isLoading: false,
            hasData: false,
            hasError: true,
            errorType: "invalid-format",
          }),
          expect.objectContaining({
            account: expect.objectContaining({ id: "load-failed" }),
            isLoading: false,
            hasData: false,
            hasError: true,
            errorType: "load-failed",
            errorMessage: "Rejected fixture-access and fixture-session",
          }),
        ])
      },
      { timeout: 3000 },
    )
  })

  it("does not load fallback runtime keys for single-account invalid-format responses", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()

    const fetchPricing = vi.fn().mockResolvedValue({
      data: null,
      groupRatios: {},
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue(
      createMockSiteTypeCapabilities(fetchPricing),
    )

    const account = createDisplayAccount({
      id: "single-invalid-format",
      baseUrl: "https://single-invalid-format.example.com",
      userId: "62",
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: createAccountSource(account),
          accounts: [account],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.dataFormatError).toBe(true)
        expect(result.current.loadErrorMessage).toBeNull()
      },
      { timeout: 3000 },
    )
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(mockFetchDisplayAccountRuntimeKeys).not.toHaveBeenCalled()
  })

  it("retranslates profile load failures without repeating notifications or requests", async () => {
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    mockFetchApiCredentialModelIds.mockRejectedValue(new Error(""))

    const profileSource = createProfileSource({
      id: "profile-error",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    const { result } = renderHook(
      () =>
        useModelData({
          selectedSource: profileSource,
          accounts: [],
        }),
      { wrapper: createWrapper() },
    )

    await waitFor(
      () => {
        expect(result.current.loadErrorMessage).toBe(
          "modelList:status.loadFailed",
        )
      },
      { timeout: 3000 },
    )
    expect(toastErrorMock).not.toHaveBeenCalled()
    const fetchCount = mockFetchApiCredentialModelIds.mock.calls.length
    const toastCount = toastErrorMock.mock.calls.length
    testI18n.addResourceBundle(
      "zh-CN",
      "modelList",
      (await import("~/locales/zh-CN/modelList.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(result.current.loadErrorMessage).toBe(
        testI18n.t("modelList:status.loadFailed"),
      )
      expect(mockFetchApiCredentialModelIds).toHaveBeenCalledTimes(fetchCount)
      expect(toastErrorMock).toHaveBeenCalledTimes(toastCount)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })
})
