import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  NO_MODEL_MANAGEMENT_SOURCE_VALUE,
  toAccountSourceValue,
  toProfileSourceValue,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useModelListData } from "~/features/ModelList/catalog/useModelListData"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
} from "~/services/modelList/pricingModel"
import { AuthTypeEnum, SiteHealthStatus, type DisplaySiteData } from "~/types"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildAIHubMixModelListSource } from "~~/tests/test-utils/modelListSource"

const preferences = vi.hoisted(() => ({
  currencyDisplay: "original" as string | undefined,
  currencyType: "USD",
}))
vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => preferences,
}))

const mockUseAccountData = vi.fn()
const mockUseApiCredentialProfiles = vi.fn()
const mockUseModelData = vi.fn()
const mockUseFilteredModels = vi.fn()
const { mockModelMetadataService } = vi.hoisted(() => ({
  mockModelMetadataService: {
    initialize: vi.fn(),
    getAllMetadata: vi.fn(),
  },
}))

vi.mock("~/features/AccountManagement/data/useAccountData", () => ({
  useAccountData: (...args: unknown[]) => mockUseAccountData(...args),
}))

vi.mock(
  "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfiles",
  () => ({
    useApiCredentialProfiles: (...args: unknown[]) =>
      mockUseApiCredentialProfiles(...args),
  }),
)

vi.mock("~/features/ModelList/catalog/useModelData", () => ({
  useModelData: (...args: unknown[]) => ({
    refreshPricingContexts: [],
    ...mockUseModelData(...args),
  }),
}))

vi.mock("~/features/ModelList/filtering/useFilteredModels", () => ({
  useFilteredModels: (...args: unknown[]) => mockUseFilteredModels(...args),
}))

vi.mock("~/services/models/modelMetadata", () => ({
  modelMetadataService: mockModelMetadataService,
}))

const ACCOUNT: DisplaySiteData = {
  id: "acc-1",
  name: "Example Account",
  username: "tester",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  todayStatsAvailability: buildCompleteTodayStatsAvailability(),
  health: { status: SiteHealthStatus.Healthy },
  siteType: "new-api",
  baseUrl: "https://example.com",
  token: "token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
}

const SECOND_ACCOUNT: DisplaySiteData = {
  ...ACCOUNT,
  id: "acc-2",
  name: "Second Example Account",
  baseUrl: "https://second.example.invalid",
}

const SETTLED_PRICING_DATA = {
  data: [],
  groupRatios: {},
  success: true,
  groupAccess: {
    kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
    usableGroups: [],
  },
}

const PROFILE = {
  id: "profile-1",
  name: "Reusable Key",
  apiType: "openai-compatible" as const,
  baseUrl: "https://profile.example.com",
  apiKey: "sk-secret",
  tagIds: [],
  notes: "",
  createdAt: 1,
  updatedAt: 1,
}

describe("useModelListData", () => {
  it("uses the legacy balance currency until a display preference is available", () => {
    preferences.currencyDisplay = undefined
    try {
      const { result } = renderHook(() => useModelListData())
      expect(result.current.currencyDisplay).toBe(preferences.currencyType)
      expect(result.current.target).toBe("USD")
    } finally {
      preferences.currencyDisplay = "original"
    }
  })
  it("inherits the balance currency until overridden locally and keeps references independent of comparison", () => {
    const { result, rerender } = renderHook(() => useModelListData())
    expect(result.current.currencyDisplay).toBe("original")
    expect(result.current.showConvertedPrice).toBe(true)
    expect(mockUseFilteredModels.mock.lastCall?.[0].comparisonCurrency).toBe(
      "USD",
    )
    preferences.currencyDisplay = "CNY"
    rerender()
    expect(mockUseFilteredModels.mock.lastCall?.[0].comparisonCurrency).toBe(
      "CNY",
    )
    act(() => result.current.setCurrencyDisplay("USD"))
    act(() => result.current.setShowConvertedPrice(false))
    expect(preferences.currencyDisplay).toBe("CNY")
    expect(result.current.currencyDisplay).toBe("USD")
    expect(mockUseFilteredModels.mock.lastCall?.[0].comparisonCurrency).toBe(
      "USD",
    )
    preferences.currencyDisplay = "original"
    rerender()
    expect(result.current.currencyDisplay).toBe("USD")
  })
  it("passes reference conditions to quotes even under default sorting", async () => {
    const { result } = renderHook(() => useModelListData())
    await waitFor(() =>
      expect(result.current.sortMode).toBe(MODEL_LIST_SORT_MODES.DEFAULT),
    )
    expect(mockUseFilteredModels.mock.lastCall?.[0]).toMatchObject({
      pricingScenario: {
        purpose: "token-index",
        inputTokens: 32000,
        outputTokens: 2000,
      },
      isPriceComparisonActive: false,
    })
  })
  beforeEach(() => {
    mockUseAccountData.mockReset()
    mockUseApiCredentialProfiles.mockReset()
    mockUseModelData.mockReset()
    mockUseFilteredModels.mockReset()

    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT],
    })
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [PROFILE],
      isLoading: false,
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [],
      isLoading: false,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {},
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: {},
      availableAccountGroupOptionsByAccountId: {},
    })
    mockModelMetadataService.initialize.mockResolvedValue(undefined)
    mockModelMetadataService.getAllMetadata.mockReturnValue([])
  })

  it("does not transfer a login retry to a different source while reading saved accounts", async () => {
    const read = createDeferred<boolean>()
    const loadAccountData = vi.fn(() => read.promise)
    const loadPricingData = vi.fn()
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
      loadAccountData,
    })
    mockUseModelData.mockReturnValue({
      pricingContexts: [],
      accountQueryStates: [],
      isLoading: false,
      authenticationExpired: true,
      loadPricingData,
    })
    const { result } = renderHook(() => useModelListData())
    act(() =>
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id)),
    )
    const retry = result.current.retryAfterLogin()
    expect(loadAccountData).toHaveBeenCalledOnce()
    act(() =>
      result.current.setSelectedSourceValue(
        toAccountSourceValue(SECOND_ACCOUNT.id),
      ),
    )
    await act(async () => {
      read.resolve(true)
      await retry
    })
    expect(result.current.currentAccount).toEqual(SECOND_ACCOUNT)
    expect(loadPricingData).not.toHaveBeenCalled()
  })

  it.each(["success", "failure"])(
    "ignores an older %s after a new login retry",
    async (outcome) => {
      const read = createDeferred<boolean>()
      const loadPricingData = vi.fn()
      const loadAccountData = vi
        .fn()
        .mockReturnValueOnce(read.promise)
        .mockResolvedValueOnce(true)
      mockUseAccountData.mockReturnValue({
        enabledDisplayData: [ACCOUNT],
        loadAccountData,
      })
      mockUseModelData.mockReturnValue({
        pricingContexts: [],
        accountQueryStates: [],
        isLoading: false,
        authenticationExpired: true,
        loadPricingData,
      })
      const { result } = renderHook(() => useModelListData())
      act(() =>
        result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id)),
      )
      const prior = result.current.retryAfterLogin()
      await act(async () => result.current.retryAfterLogin())
      expect(loadPricingData).toHaveBeenCalledOnce()
      await act(async () => {
        read.resolve(outcome === "success")
        await prior
      })
      expect(result.current.accountReadFailed).toBe(false)
      expect(loadPricingData).toHaveBeenCalledOnce()
    },
  )

  it.each([true, false])(
    "discards a read when leaving and returning to the same source (success %s)",
    async (success) => {
      const read = createDeferred<boolean>()
      const loadPricingData = vi.fn()
      mockUseAccountData.mockReturnValue({
        enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
        loadAccountData: () => read.promise,
      })
      mockUseModelData.mockReturnValue({
        pricingContexts: [],
        accountQueryStates: [],
        isLoading: false,
        authenticationExpired: true,
        loadPricingData,
      })
      const { result } = renderHook(() => useModelListData())
      const select = (id: string) =>
        act(() =>
          result.current.setSelectedSourceValue(toAccountSourceValue(id)),
        )
      select(ACCOUNT.id)
      const retry = result.current.retryAfterLogin()
      select(SECOND_ACCOUNT.id)
      select(ACCOUNT.id)
      await act(async () => {
        read.resolve(success)
        await retry
      })
      expect(result.current.currentAccount).toEqual(ACCOUNT)
      expect(result.current.accountReadFailed).toBe(false)
      expect(loadPricingData).not.toHaveBeenCalled()
    },
  )

  it("retries failed accounts after saved authentication is reloaded", async () => {
    const retryFailedAccounts = vi.fn()
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT],
      loadAccountData: vi.fn().mockResolvedValue(true),
    })
    mockUseModelData.mockReturnValue({
      pricingContexts: [],
      accountQueryStates: [],
      isLoading: false,
      retryFailedAccounts,
      loadPricingData: vi.fn(),
    })
    const { result } = renderHook(() => useModelListData())
    act(() => result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE))
    await act(async () => result.current.retryAfterLogin())
    expect(retryFailedAccounts).toHaveBeenCalledExactlyOnceWith({
      includeProviderFallbacks: false,
    })
  })

  it("exposes independent read recovery and retains a failed login reload", async () => {
    const loadAccountData = vi.fn().mockResolvedValue(false)
    const reloadProfiles = vi.fn()
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT],
      loadAccountData,
      initialLoadFailed: true,
    })
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [PROFILE],
      isLoading: false,
      loadFailed: true,
      reload: reloadProfiles,
    })
    const { result } = renderHook(() => useModelListData())
    act(() =>
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id)),
    )
    await act(async () => result.current.retryInitialAccountRead?.())
    expect(loadAccountData).toHaveBeenCalledOnce()
    result.current.retryProfileRead?.()
    expect(reloadProfiles).toHaveBeenCalledOnce()
    await act(async () => result.current.retryAfterLogin())
    expect(result.current.accountReadFailed).toBe(true)
  })

  it("keeps each favorite's new group evidence separate from untouched models on the same source", () => {
    const context = (names: string[], group: string, ratio: number) => ({
      account: ACCOUNT,
      pricing: {
        data: names.map((model_name) => ({ model_name })),
        groupRatios: { [group]: ratio },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [group],
        },
      },
    })
    const original = context(["first", "second", "other"], "old", 1)
    const refreshed = [
      context(["first"], "vip", 0.5),
      context(["second"], "new", 1.5),
    ]
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [original],
      refreshPricingContexts: refreshed,
      accountQueryStates: [],
      isLoading: false,
    })
    renderHook(() => useModelListData())
    const rows = mockUseFilteredModels.mock.calls[0]?.[0].pricingContexts
    expect(rows).toHaveLength(3)
    expect(rows).toEqual(
      expect.arrayContaining([...refreshed, context(["other"], "old", 1)]),
    )
    expect(original.pricing.data).toHaveLength(3)
  })

  it("does not bring back a superseded manual target after switching to another catalog", () => {
    const context = (account: DisplaySiteData, name: string) => ({
      account,
      pricing: { ...SETTLED_PRICING_DATA, data: [{ model_name: name }] },
    })
    const manualA = { ...context(ACCOUNT, "old-a"), refreshedAt: 200 }
    const manualB = {
      ...context(SECOND_ACCOUNT, "current-b"),
      refreshedAt: 200,
    }
    const load = (account: DisplaySiteData, time: number, refreshedAt = 200) =>
      mockUseModelData.mockReturnValue({
        pricingData: null,
        pricingContexts: [context(account, "catalog")],
        catalogTimes: new Map([[account.id, time]]),
        refreshPricingContexts: [{ ...manualA, refreshedAt }, manualB],
        accountQueryStates: [],
        isLoading: false,
      })
    const filters = mockUseFilteredModels.getMockImplementation()?.()
    mockUseFilteredModels.mockImplementation(({ pricingContexts }) => ({
      ...filters,
      filteredModels: pricingContexts.flatMap((context: typeof manualA) =>
        context.pricing.data.map((row) => row.model_name),
      ),
    }))
    load(ACCOUNT, 300)
    const { result, rerender } = renderHook(() => useModelListData())
    expect(result.current.favoriteModels).toEqual(["catalog", "current-b"])
    load(SECOND_ACCOUNT, 0)
    rerender()
    expect(result.current.favoriteModels).toEqual(["catalog", "current-b"])
    load(SECOND_ACCOUNT, 0, 400)
    rerender()
    expect(result.current.favoriteModels).toEqual([
      "catalog",
      "old-a",
      "current-b",
    ])
  })

  it("passes loaded model metadata into the filter pipeline", async () => {
    mockModelMetadataService.getAllMetadata.mockReturnValue([
      {
        id: "openai/gpt-4o",
        name: "GPT-4o",
        provider_id: "openai",
      },
    ])

    renderHook(() => useModelListData())

    await waitFor(() => {
      expect(mockUseFilteredModels).toHaveBeenLastCalledWith(
        expect.objectContaining({
          modelMetadata: [
            {
              id: "openai/gpt-4o",
              name: "GPT-4o",
              provider_id: "openai",
            },
          ],
        }),
      )
    })
  })

  it("falls back to empty model metadata when metadata loading fails", async () => {
    mockModelMetadataService.initialize.mockRejectedValue(new Error("offline"))

    renderHook(() => useModelListData())

    await waitFor(() => {
      expect(mockUseFilteredModels).toHaveBeenLastCalledWith(
        expect.objectContaining({
          modelMetadata: [],
        }),
      )
    })
  })

  it("keeps the same profile selection when profile data updates", async () => {
    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toProfileSourceValue(PROFILE.id))
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
    )
    if (
      result.current.selectedSource?.kind !==
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
    ) {
      throw new Error("Expected profile source to be selected")
    }
    expect(result.current.selectedSource.profile.name).toBe("Reusable Key")

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [{ ...PROFILE, name: "Updated Profile", updatedAt: 2 }],
      isLoading: false,
    })

    rerender()

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
      )
    })

    if (
      result.current.selectedSource?.kind !==
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
    ) {
      throw new Error("Expected updated profile source to remain selected")
    }
    expect(result.current.selectedSource.profile.name).toBe("Updated Profile")
    expect(result.current.selectedSourceValue).toBe(
      toProfileSourceValue(PROFILE.id),
    )
  })

  it("clears a stale profile selection when the backing profile is deleted", async () => {
    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toProfileSourceValue(PROFILE.id))
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
    )

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: false,
    })

    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        NO_MODEL_MANAGEMENT_SOURCE_VALUE,
      )
    })

    expect(result.current.selectedSource).toBeNull()
  })

  it("keeps a persisted profile selection while profiles are still loading", async () => {
    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toProfileSourceValue(PROFILE.id))
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
    )

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: true,
    })

    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        toProfileSourceValue(PROFILE.id),
      )
    })

    expect(result.current.selectedSource).toBeNull()
  })

  it("clears a stale account selection even while profiles are still loading", async () => {
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: true,
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue("account-1"))
    })

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        NO_MODEL_MANAGEMENT_SOURCE_VALUE,
      )
    })

    expect(result.current.selectedSource).toBeNull()
  })

  it("selects a stored profile when routeParams.profileId resolves", async () => {
    const { result } = renderHook(() =>
      useModelListData({ profileId: "profile-1" }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        toProfileSourceValue(PROFILE.id),
      )
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
    )
  })

  it("keeps an account deep link pending while account data is unavailable", () => {
    mockUseAccountData.mockReturnValue({ isInitialLoad: true })
    const { result } = renderHook(() =>
      useModelListData({ accountId: ACCOUNT.id }),
    )
    expect(result.current.accounts).toEqual([])
    expect(result.current.selectedSource).toBeNull()
  })

  it("excludes balance-only accounts from sources and direct selection", () => {
    const reader = { ...SECOND_ACCOUNT, siteType: SITE_TYPES.WORKBUDDY }
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [reader, ACCOUNT],
    })
    const { result } = renderHook(() =>
      useModelListData({ accountId: reader.id }),
    )
    expect(result.current.accounts).toEqual([ACCOUNT])
    expect(result.current.selectedSource).toBeNull()
  })

  it("restores all-accounts selection from routeParams.accountId", async () => {
    const { result } = renderHook(() =>
      useModelListData({ accountId: ALL_ACCOUNTS_SOURCE_VALUE }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
    )
  })

  it("clears an all-accounts route when enabled accounts disappear", async () => {
    const { result, rerender } = renderHook(() =>
      useModelListData({ accountId: ALL_ACCOUNTS_SOURCE_VALUE }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    mockUseAccountData.mockReturnValue({ enabledDisplayData: [] })
    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        NO_MODEL_MANAGEMENT_SOURCE_VALUE,
      )
    })
    expect(result.current.selectedSource).toBeNull()
  })

  it.each([
    ["an empty route", {}],
    ["an invalid account route", { accountId: "missing-account" }],
  ] satisfies Array<[string, Record<string, string>]>)(
    "clears the selected source when a controlled route changes to %s",
    async (_label, nextRouteParams) => {
      const { result, rerender } = renderHook(
        ({ routeParams }: { routeParams: Record<string, string> }) =>
          useModelListData(routeParams),
        {
          initialProps: {
            routeParams: {
              accountId: ACCOUNT.id,
            } as Record<string, string>,
          },
        },
      )

      await waitFor(() =>
        expect(result.current.selectedSourceValue).toBe(
          toAccountSourceValue(ACCOUNT.id),
        ),
      )

      rerender({ routeParams: nextRouteParams })

      await waitFor(() =>
        expect(result.current.selectedSourceValue).toBe(
          NO_MODEL_MANAGEMENT_SOURCE_VALUE,
        ),
      )
      expect(result.current.selectedSource).toBeNull()
    },
  )

  it("prefers a valid route profile over a simultaneous account target", async () => {
    const { result } = renderHook(() =>
      useModelListData({ profileId: "profile-1", accountId: "acc-1" }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        toProfileSourceValue(PROFILE.id),
      )
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
    )
  })

  it("clears a profile route without an account fallback when the profile is deleted", async () => {
    const { result, rerender } = renderHook(() =>
      useModelListData({ profileId: PROFILE.id }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        toProfileSourceValue(PROFILE.id),
      )
    })

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: false,
    })
    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        NO_MODEL_MANAGEMENT_SOURCE_VALUE,
      )
    })
    expect(result.current.selectedSource).toBeNull()
  })

  it("waits for profile storage before falling back from a stale profile deep link to accountId", async () => {
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: true,
    })

    const { result, rerender } = renderHook(() =>
      useModelListData({ profileId: "missing-profile", accountId: "acc-1" }),
    )

    expect(result.current.selectedSourceValue).toBe(
      NO_MODEL_MANAGEMENT_SOURCE_VALUE,
    )
    expect(result.current.selectedSource).toBeNull()

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: false,
    })

    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        toAccountSourceValue(ACCOUNT.id),
      )
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
    )
  })

  it("waits for profile storage before falling back from a stale profile deep link to all accounts", async () => {
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: true,
    })

    const { result, rerender } = renderHook(() =>
      useModelListData({
        profileId: "missing-profile",
        accountId: ALL_ACCOUNTS_SOURCE_VALUE,
      }),
    )

    expect(result.current.selectedSourceValue).toBe(
      NO_MODEL_MANAGEMENT_SOURCE_VALUE,
    )
    expect(result.current.selectedSource).toBeNull()

    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: false,
    })

    rerender()

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
    )
  })

  it("clears a stale profile deep link when its fallback account is also missing", async () => {
    mockUseApiCredentialProfiles.mockReturnValue({
      profiles: [],
      isLoading: false,
    })

    const { result } = renderHook(() =>
      useModelListData({
        profileId: "missing-profile",
        accountId: "missing-account",
      }),
    )

    await waitFor(() => {
      expect(result.current.selectedSourceValue).toBe(
        NO_MODEL_MANAGEMENT_SOURCE_VALUE,
      )
    })

    expect(result.current.selectedSource).toBeNull()
  })

  it("downgrades account capabilities while a fallback catalog is active", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: {
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      },
      pricingContexts: [],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: {
        isAvailable: true,
        isActive: true,
        hasLoadedTokens: true,
        isLoadingTokens: false,
        isLoadingCatalog: false,
        tokenLoadErrorMessage: null,
        catalogLoadErrorMessage: null,
        tokens: [],
        selectedTokenId: null,
        activeTokenName: "Fallback key",
        loadTokens: vi.fn(),
        setSelectedTokenId: vi.fn(),
        loadCatalog: vi.fn(),
      },
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    expect(result.current.isFallbackCatalogActive).toBe(true)
    expect(result.current.sourceCapabilities).toMatchObject({
      supportsPricing: false,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: true,
      supportsCliVerification: true,
    })
  })

  it.each([SITE_TYPES.AIHUBMIX, SITE_TYPES.NEW_API])(
    "derives provider catalog fallback restrictions from response metadata for %s",
    async (siteType) => {
      const aihubmixAccount: DisplaySiteData = {
        ...ACCOUNT,
        id: "aihubmix-account",
        siteType,
      }

      mockUseAccountData.mockReturnValue({
        enabledDisplayData: [aihubmixAccount],
      })
      mockUseModelData.mockReturnValue({
        pricingData: {
          data: [],
          groupRatios: {},
          success: true,
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
          model_list_source: buildAIHubMixModelListSource(
            MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          ),
        },
        pricingContexts: [],
        isLoading: false,
        dataFormatError: false,
        accountQueryStates: [],
        loadPricingData: vi.fn(),
        loadErrorMessage: null,
        accountFallback: null,
      })

      const { result } = renderHook(() => useModelListData())

      act(() => {
        result.current.setSelectedSourceValue(
          toAccountSourceValue(aihubmixAccount.id),
        )
      })

      await waitFor(() => {
        expect(result.current.selectedSource?.kind).toBe(
          MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
        )
      })

      expect(result.current.isProviderCatalogFallbackActive).toBe(true)
      expect(result.current.sourceCapabilities).toMatchObject({
        supportsPricing: true,
        supportsGroupFiltering: false,
        supportsAccountSummary: false,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      })
    },
  )

  it("keeps AIHubMix user-scoped pricing while disabling key-backed capabilities", async () => {
    const aihubmixAccount: DisplaySiteData = {
      ...ACCOUNT,
      id: "aihubmix-account",
      siteType: SITE_TYPES.AIHUBMIX,
    }

    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [aihubmixAccount],
    })
    mockUseModelData.mockReturnValue({
      pricingData: {
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
        model_list_source: buildAIHubMixModelListSource(
          MODEL_LIST_SOURCE_KINDS.USER_SCOPED,
        ),
      },
      pricingContexts: [],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(
        toAccountSourceValue(aihubmixAccount.id),
      )
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    expect(result.current.isProviderCatalogFallbackActive).toBe(false)
    expect(result.current.sourceCapabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsTokenCompatibility: false,
      supportsCredentialVerification: false,
      supportsBatchCredentialVerification: false,
      supportsCliVerification: false,
    })
  })

  it("derives runtime model-list display capabilities from response metadata", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: {
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
          provider: SITE_TYPES.SUB2API,
          supportsRuntimeModelList: true,
          supportsPricing: false,
        },
      },
      pricingContexts: [],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    expect(result.current.sourceCapabilities).toMatchObject({
      supportsRuntimeModelList: true,
      supportsPricing: false,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: true,
      supportsCliVerification: true,
    })
  })

  it("keeps Sub2API fallback estimated pricing and group ratio display enabled", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [
        {
          ...ACCOUNT,
          siteType: SITE_TYPES.SUB2API,
        },
      ],
    })
    mockUseModelData.mockReturnValue({
      pricingData: {
        data: [],
        groupRatios: {
          default: 1,
        },
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["default"],
        },
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
          provider: SITE_TYPES.SUB2API,
          supportsRuntimeModelList: true,
          supportsPricing: true,
        },
      },
      pricingContexts: [],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: {
        isAvailable: true,
        isActive: true,
        hasLoadedTokens: true,
        isLoadingTokens: false,
        isLoadingCatalog: false,
        tokenLoadErrorMessage: null,
        catalogLoadErrorMessage: null,
        tokens: [],
        selectedTokenId: null,
        activeTokenName: "Runtime key",
        loadTokens: vi.fn(),
        setSelectedTokenId: vi.fn(),
        loadCatalog: vi.fn(),
      },
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    expect(result.current.isFallbackCatalogActive).toBe(true)
    expect(result.current.sourceCapabilities).toMatchObject({
      supportsRuntimeModelList: true,
      supportsPricing: true,
      supportsGroupFiltering: true,
      supportsAccountSummary: false,
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: true,
      supportsCliVerification: true,
    })
  })

  it("exposes AIHubMix catalog fallback notice state without globally downgrading all-accounts capabilities", async () => {
    const aihubmixAccount: DisplaySiteData = {
      ...ACCOUNT,
      id: "aihubmix-account",
      siteType: SITE_TYPES.AIHUBMIX,
    }
    const normalAccount: DisplaySiteData = {
      ...ACCOUNT,
      id: "normal-account",
      name: "Normal Account",
    }

    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [aihubmixAccount, normalAccount],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [
        {
          account: aihubmixAccount,
          pricing: {
            data: [],
            groupRatios: {},
            success: true,
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: [],
            },
            model_list_source: buildAIHubMixModelListSource(
              MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
            ),
          },
        },
        {
          account: normalAccount,
          pricing: {
            data: [],
            groupRatios: {},
            success: true,
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: [],
            },
          },
        },
      ],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    expect(result.current.isProviderCatalogFallbackActive).toBe(true)
    expect(result.current.sourceCapabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: true,
      supportsAccountSummary: true,
      supportsTokenCompatibility: false,
    })
  })

  it("hides unsupported controls and stabilizes capabilities when provider contexts are rebuilt", async () => {
    const openRouterAccount: DisplaySiteData = {
      ...ACCOUNT,
      id: "openrouter-account",
      siteType: SITE_TYPES.OPENROUTER,
    }

    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [openRouterAccount],
    })
    mockUseModelData.mockImplementation(() => ({
      pricingData: null,
      pricingContexts: [
        {
          account: openRouterAccount,
          pricing: {
            data: [],
            groupRatios: {},
            success: true,
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: [],
            },
            model_list_source: {
              kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
              provider: SITE_TYPES.OPENROUTER,
              supportsPricing: true,
              actionPolicy: {
                supportsGroupFiltering: false,
                supportsAccountSummary: false,
                supportsTokenCompatibility: false,
                supportsCredentialVerification: false,
                supportsBatchCredentialVerification: false,
                supportsCliVerification: false,
              },
            },
          },
        },
      ],
      isLoading: false,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    }))

    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    expect(result.current.sourceCapabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsCredentialVerification: false,
      supportsBatchCredentialVerification: false,
      supportsCliVerification: false,
    })

    const firstCapabilities = result.current.sourceCapabilities
    rerender()
    expect(result.current.sourceCapabilities).toBe(firstCapabilities)
  })

  it("preserves ordinary account controls beside a provider catalog", async () => {
    const openRouterAccount: DisplaySiteData = {
      ...ACCOUNT,
      id: "openrouter-account",
      siteType: SITE_TYPES.OPENROUTER,
    }

    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, openRouterAccount],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [
        {
          account: ACCOUNT,
          pricing: SETTLED_PRICING_DATA,
        },
        {
          account: openRouterAccount,
          pricing: {
            ...SETTLED_PRICING_DATA,
            model_list_source: {
              kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
              provider: SITE_TYPES.OPENROUTER,
              supportsPricing: true,
              actionPolicy: {
                supportsGroupFiltering: false,
                supportsAccountSummary: false,
                supportsTokenCompatibility: false,
                supportsCredentialVerification: false,
                supportsBatchCredentialVerification: false,
                supportsCliVerification: false,
              },
            },
          },
        },
      ],
      isLoading: false,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    expect(result.current.sourceCapabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: true,
      supportsAccountSummary: true,
      supportsBatchCredentialVerification: true,
    })
  })

  it("uses the same inactive price filters for results and filter counts while prices are missing", () => {
    mockUseModelData.mockReturnValue({
      pricingData: {
        ...SETTLED_PRICING_DATA,
        data: [
          {
            price_metadata: {
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            },
          },
        ],
      },
      pricingContexts: [],
      accountQueryStates: [],
      isLoading: false,
    })
    const { result } = renderHook(() => useModelListData())
    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
      result.current.setSelectedBillingMode(MODEL_LIST_BILLING_MODES.PER_CALL)
      result.current.setShowFreeModelsOnly(true)
    })
    const inactive = {
      selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
      showFreeModelsOnly: false,
    }
    expect(mockUseFilteredModels).toHaveBeenLastCalledWith(
      expect.objectContaining(inactive),
    )
    expect(result.current).toMatchObject(inactive)
  })

  it("keeps native per-call charges separate from missing and comparable prices", () => {
    const unpriced = {
      price_metadata: { precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE },
    }
    const points = {
      ...unpriced,
      presentation: {
        summaryLayout: "inline",
        summaryFacts: [
          {
            type: "text",
            label: { translationKey: "displayFacts.nativeRequestPrice" },
            value: "1 点/次",
          },
        ],
      },
    }
    mockUseModelData.mockReturnValue({
      pricingData: { ...SETTLED_PRICING_DATA, data: [points, unpriced] },
      pricingContexts: [
        {
          account: ACCOUNT,
          pricing: { ...SETTLED_PRICING_DATA, data: [points, unpriced] },
        },
      ],
      accountQueryStates: [],
      isLoading: false,
    })
    const { result } = renderHook(() => useModelListData())
    for (const source of [
      toAccountSourceValue(ACCOUNT.id),
      ALL_ACCOUNTS_SOURCE_VALUE,
    ]) {
      act(() => result.current.setSelectedSourceValue(source))
      expect(result.current).toMatchObject({
        totalModels: 2,
        missingPriceCount: 2,
        nativeOnlyPriceCount: 1,
      })
    }
  })

  it("counts all account rows and missing prices before filtering", () => {
    const unpriced = {
      model_name: "shared",
      price_metadata: { precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE },
    }
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [
        {
          account: ACCOUNT,
          pricing: {
            ...SETTLED_PRICING_DATA,
            data: [unpriced, { model_name: "other" }],
          },
        },
        {
          account: SECOND_ACCOUNT,
          pricing: { ...SETTLED_PRICING_DATA, data: [unpriced] },
        },
      ],
      accountQueryStates: [],
      isLoading: false,
    })
    const { result } = renderHook(() => useModelListData())
    act(() => result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE))
    expect(result.current).toMatchObject({
      totalModels: 3,
      missingPriceCount: 2,
    })
  })

  it("resets price sorting only after every account settles without prices", () => {
    const unpriced = {
      pricingData: null,
      pricingContexts: [
        {
          account: ACCOUNT,
          pricing: {
            ...SETTLED_PRICING_DATA,
            data: [
              {
                price_metadata: {
                  precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
                },
              },
            ],
          },
        },
      ],
      accountQueryStates: [],
    }
    mockUseModelData.mockReturnValue({ ...unpriced, isLoading: true })
    const { result, rerender } = renderHook(() => useModelListData())
    act(() => result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE))
    act(() =>
      result.current.setSortMode(MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST),
    )
    expect(result.current.sortMode).toBe(
      MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    )

    mockUseModelData.mockReturnValue({ ...unpriced, isLoading: false })
    rerender()
    expect(result.current.sortMode).toBe(MODEL_LIST_SORT_MODES.DEFAULT)
  })

  it("resets the per-model cheapest sort when leaving the all-accounts view", async () => {
    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    act(() => {
      result.current.setSortMode(MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST)
    })

    expect(result.current.sortMode).toBe(
      MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    )

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    await waitFor(() => {
      expect(result.current.sortMode).toBe(MODEL_LIST_SORT_MODES.DEFAULT)
    })
  })

  it("clears the all-accounts account filter when leaving the all-accounts view", async () => {
    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    act(() => {
      result.current.setAllAccountsFilterAccountIds(["acc-1"])
    })

    expect(result.current.allAccountsFilterAccountIds).toEqual(["acc-1"])

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    await waitFor(() => {
      expect(result.current.allAccountsFilterAccountIds).toEqual([])
    })
  })

  it("clears all-accounts group exclusions when leaving the all-accounts view", async () => {
    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    act(() => {
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["vip"],
      })
    })

    expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
      "acc-1": ["vip"],
    })

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({})
    })
  })

  it("repairs a single-account group selection only after pricing settles", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: SETTLED_PRICING_DATA,
      pricingContexts: [],
      isLoading: true,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: true,
      canRepairGroupSelectionByAccountId: {},
      singleSourceGroupRatios: {},
      availableGroups: ["default"],
      availableAccountGroupsByAccountId: {},
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
      result.current.setSelectedGroups(["vip"])
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })
    expect(result.current.selectedGroups).toEqual(["vip"])

    mockUseModelData.mockReturnValue({
      pricingData: SETTLED_PRICING_DATA,
      pricingContexts: [],
      isLoading: false,
      hasAuthoritativePricingData: true,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    rerender()

    await waitFor(() => {
      expect(result.current.selectedGroups).toEqual([])
    })
  })

  it("preserves a single-account selection when loaded group access is unknown", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: {
        ...SETTLED_PRICING_DATA,
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          supportsPricing: false,
        },
      },
      pricingContexts: [],
      isLoading: false,
      hasAuthoritativePricingData: true,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {},
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: {},
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
      result.current.setSelectedGroups(["vip"])
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })
    expect(result.current.selectedGroups).toEqual(["vip"])
  })

  it("preserves a single-account group selection after a failed refetch retains pricing", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: SETTLED_PRICING_DATA,
      pricingContexts: [],
      isLoading: false,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: "modelList:status.loadFailed",
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {},
      singleSourceGroupRatios: {},
      availableGroups: ["default"],
      availableAccountGroupsByAccountId: {},
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
      result.current.setSelectedGroups(["vip"])
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.value).toBe(
        toAccountSourceValue(ACCOUNT.id),
      )
    })
    expect(result.current.selectedGroups).toEqual(["vip"])
  })

  it("repairs all-account exclusions only after the account query settles", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [],
      isLoading: true,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: { "acc-1": true },
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: { "acc-1": ["default"] },
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })
    act(() => {
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["default", "vip"],
      })
    })
    expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
      "acc-1": ["default", "vip"],
    })

    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [{ account: ACCOUNT, pricing: SETTLED_PRICING_DATA }],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    rerender()

    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
        "acc-1": ["default"],
      })
    })
  })

  it("repairs only settled accounts with authoritative group access", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [
        { account: ACCOUNT, pricing: SETTLED_PRICING_DATA },
        { account: SECOND_ACCOUNT, pricing: SETTLED_PRICING_DATA },
      ],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {
        "acc-1": false,
        "acc-2": true,
      },
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: {
        "acc-1": [],
        "acc-2": ["default"],
      },
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["vip"],
        "acc-2": ["default", "vip"],
      })
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })
    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
        "acc-1": ["vip"],
        "acc-2": ["default"],
      })
    })
  })

  it("repairs settled account exclusions while another account is loading", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [{ account: ACCOUNT, pricing: SETTLED_PRICING_DATA }],
      isLoading: true,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {
        "acc-1": true,
      },
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: {
        "acc-1": ["default"],
      },
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["default", "vip"],
        "acc-2": ["vip"],
      })
    })

    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
        "acc-1": ["default"],
        "acc-2": ["vip"],
      })
    })
  })

  it("preserves failed account exclusions while repairing settled accounts", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [],
      isLoading: true,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: { "acc-1": true },
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: { "acc-1": ["default"] },
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })
    act(() => {
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["default", "vip"],
        "acc-2": ["vip"],
      })
    })

    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [{ account: ACCOUNT, pricing: SETTLED_PRICING_DATA }],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: false,
          hasData: false,
          hasError: true,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    rerender()

    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
        "acc-1": ["default"],
        "acc-2": ["vip"],
      })
    })
  })

  it("preserves partially failed account exclusions even when pricing exists", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [],
      isLoading: true,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: {
        "acc-1": true,
        "acc-2": true,
      },
      singleSourceGroupRatios: {},
      availableGroups: [],
      availableAccountGroupsByAccountId: {
        "acc-1": ["default"],
        "acc-2": ["default"],
      },
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result, rerender } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })
    act(() => {
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["default", "vip"],
        "acc-2": ["vip"],
      })
    })

    mockUseModelData.mockReturnValue({
      pricingData: null,
      pricingContexts: [
        { account: ACCOUNT, pricing: SETTLED_PRICING_DATA },
        { account: SECOND_ACCOUNT, pricing: SETTLED_PRICING_DATA },
      ],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: false,
        },
        {
          account: SECOND_ACCOUNT,
          isLoading: false,
          hasData: true,
          hasError: true,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    rerender()

    await waitFor(() => {
      expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
        "acc-1": ["default"],
        "acc-2": ["vip"],
      })
    })
  })

  it("does not repair group state with prior-source groups while the next source loads", async () => {
    mockUseAccountData.mockReturnValue({
      enabledDisplayData: [ACCOUNT, SECOND_ACCOUNT],
    })
    mockUseModelData.mockReturnValue({
      pricingData: SETTLED_PRICING_DATA,
      pricingContexts: [],
      isLoading: false,
      hasAuthoritativePricingData: true,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: true,
      canRepairGroupSelectionByAccountId: {},
      singleSourceGroupRatios: {},
      availableGroups: ["vip"],
      availableAccountGroupsByAccountId: {},
      availableAccountGroupOptionsByAccountId: {},
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })
    act(() => {
      result.current.setSelectedGroups(["vip"])
    })

    mockUseModelData.mockReturnValue({
      pricingData: SETTLED_PRICING_DATA,
      pricingContexts: [],
      isLoading: true,
      hasAuthoritativePricingData: false,
      dataFormatError: false,
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: true,
          hasData: false,
          hasError: false,
        },
      ],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: null,
    })
    mockUseFilteredModels.mockReturnValue({
      filteredModels: [],
      baseFilteredModels: [],
      getProviderFilteredCount: vi.fn(() => 0),
      canRepairGroupSelection: false,
      canRepairGroupSelectionByAccountId: { "acc-1": true },
      singleSourceGroupRatios: {},
      availableGroups: ["default"],
      availableAccountGroupsByAccountId: { "acc-1": ["default"] },
      availableAccountGroupOptionsByAccountId: {},
    })

    act(() => {
      result.current.setSelectedSourceValue(
        toAccountSourceValue(SECOND_ACCOUNT.id),
      )
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.value).toBe(
        toAccountSourceValue(SECOND_ACCOUNT.id),
      )
    })
    expect(result.current.selectedSource?.kind).toBe(
      MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
    )
    if (
      result.current.selectedSource?.kind !==
      MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
    ) {
      throw new Error("Expected second account source to be selected")
    }
    expect(result.current.selectedSource.account.id).toBe(SECOND_ACCOUNT.id)
    expect(result.current.selectedGroups).toEqual(["vip"])

    act(() => {
      result.current.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
      result.current.setAllAccountsExcludedGroupsByAccountId({
        "acc-1": ["vip"],
      })
    })
    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
      )
    })

    expect(result.current.selectedGroups).toEqual(["vip"])
    expect(result.current.allAccountsExcludedGroupsByAccountId).toEqual({
      "acc-1": ["vip"],
    })
  })

  it("resets price sorting when the selected source cannot provide pricing", async () => {
    mockUseModelData.mockReturnValue({
      pricingData: {
        data: [],
        groupRatios: {},
        success: true,
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      },
      pricingContexts: [],
      isLoading: false,
      dataFormatError: false,
      accountQueryStates: [],
      loadPricingData: vi.fn(),
      loadErrorMessage: null,
      accountFallback: {
        isAvailable: true,
        isActive: true,
        hasLoadedTokens: true,
        isLoadingTokens: false,
        isLoadingCatalog: false,
        tokenLoadErrorMessage: null,
        catalogLoadErrorMessage: null,
        tokens: [],
        selectedTokenId: null,
        activeTokenName: "Fallback key",
        loadTokens: vi.fn(),
        setSelectedTokenId: vi.fn(),
        loadCatalog: vi.fn(),
      },
    })

    const { result } = renderHook(() => useModelListData())

    act(() => {
      result.current.setSelectedSourceValue(toAccountSourceValue(ACCOUNT.id))
    })

    await waitFor(() => {
      expect(result.current.selectedSource?.kind).toBe(
        MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
      )
    })

    act(() => {
      result.current.setSortMode(MODEL_LIST_SORT_MODES.PRICE_DESC)
    })

    await waitFor(() => {
      expect(result.current.sortMode).toBe(MODEL_LIST_SORT_MODES.DEFAULT)
    })
  })
})
