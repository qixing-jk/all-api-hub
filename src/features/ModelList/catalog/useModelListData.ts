import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { useAccountData } from "~/features/AccountManagement/data/useAccountData"
import { useApiCredentialProfiles } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfiles"
import { isProviderCatalogFallback } from "~/features/ModelList/catalog/catalogFallback"
import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  deriveAllAccountsModelListCapabilities,
  deriveModelListSourceCapabilities,
  EMPTY_MODEL_MANAGEMENT_CAPABILITIES,
  isProfileSourceValue,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  NO_MODEL_MANAGEMENT_SOURCE_VALUE,
  resolveModelManagementSource,
  toAccountSourceValue,
  toCatalogOnlyCapabilities,
  toProfileSourceValue,
  type ModelManagementSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useModelData } from "~/features/ModelList/catalog/useModelData"
import {
  isModelListPriceSortMode,
  MODEL_LIST_SORT_MODES,
} from "~/features/ModelList/filtering/sortModes"
import { useFilteredModels } from "~/features/ModelList/filtering/useFilteredModels"
import { useModelListState } from "~/features/ModelList/filtering/useModelListState"
import {
  repairAllAccountGroupExclusions,
  repairSelectedGroups,
} from "~/features/ModelList/groups/groupSelectionState"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { resolvePricingScenario } from "~/features/ModelList/pricing/pricingScenario"
import { isBalanceOnlyAccountSite } from "~/services/accountSiteDefinitions/registry"
import { modelMetadataService } from "~/services/models/modelMetadata"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"

import { countCatalogModels, hasOnlyUnpricedModels } from "./catalogModelCounts"
import { FAVORITE_MODEL_FILTERS } from "./favoritePricingContexts"
import { useFavoritePricingContexts } from "./useFavoritePricingContexts"

const ROUTE_SOURCE_PENDING = Symbol("route-source-pending")

/** Resolves account routing after profile-route precedence has been settled. */
function resolveRouteAccountSourceValue(
  requestedAccountId: string | undefined,
  accounts: readonly { id: string }[],
): string {
  if (requestedAccountId === ALL_ACCOUNTS_SOURCE_VALUE) {
    return accounts.length > 0
      ? ALL_ACCOUNTS_SOURCE_VALUE
      : NO_MODEL_MANAGEMENT_SOURCE_VALUE
  }

  const matchedAccount = requestedAccountId
    ? accounts.find((account) => account.id === requestedAccountId)
    : null
  return matchedAccount
    ? toAccountSourceValue(matchedAccount.id)
    : NO_MODEL_MANAGEMENT_SOURCE_VALUE
}

/**
 * Aggregates model list state, data loading, and filtering in one hook.
 * Route-driven source selection lives here so it can wait for profile storage
 * before deciding whether a profile deep link is valid or stale.
 * @returns Combined account data, UI state, model data, and filtered results.
 */
export function useModelListData(routeParams?: Record<string, string>) {
  const isRouteControlled = routeParams !== undefined
  // Single source of account data
  const {
    enabledDisplayData,
    isInitialLoad: accountsLoading,
    initialLoadFailed,
    loadAccountData,
  } = useAccountData()
  const accounts = useMemo(
    () =>
      (enabledDisplayData ?? []).filter(
        (account) => !isBalanceOnlyAccountSite(account.siteType),
      ),
    [enabledDisplayData],
  )
  const {
    profiles,
    isLoading: profilesLoading,
    loadFailed: profileReadFailed,
    reload: reloadProfiles,
  } = useApiCredentialProfiles()

  // UI state
  const state = useModelListState()
  const {
    showUnavailableModels,
    selectedSourceValue,
    setSelectedSourceValue,
    selectedGroups,
    setSelectedGroups,
    allAccountsExcludedGroupsByAccountId,
    setAllAccountsExcludedGroupsByAccountId,
    searchTerm,
    selectedProvider,
    selectedModelCapabilities,
    sortMode,
    setSortMode,
    priceComparisonWeights,
    comparisonCurrency,
    allAccountsFilterAccountIds,
    setAllAccountsFilterAccountIds,
  } = state

  const routeSelectedSourceValue = useMemo(() => {
    const requestedProfileId = routeParams?.profileId?.trim()
    const requestedAccountId = routeParams?.accountId?.trim()

    if (requestedProfileId) {
      const matchedProfile = profiles.find(
        (profile) => profile.id === requestedProfileId,
      )
      if (matchedProfile) {
        return toProfileSourceValue(matchedProfile.id)
      }

      // Profile deep links take precedence, so wait until profile storage
      // finishes loading before falling back to any account target.
      if (profilesLoading) {
        return ROUTE_SOURCE_PENDING
      }

      return resolveRouteAccountSourceValue(requestedAccountId, accounts)
    }

    if (requestedAccountId) {
      return resolveRouteAccountSourceValue(requestedAccountId, accounts)
    }

    return isRouteControlled ? NO_MODEL_MANAGEMENT_SOURCE_VALUE : null
  }, [
    accounts,
    isRouteControlled,
    profiles,
    profilesLoading,
    routeParams?.accountId,
    routeParams?.profileId,
  ])

  useEffect(() => {
    if (
      routeSelectedSourceValue === null ||
      routeSelectedSourceValue === ROUTE_SOURCE_PENDING
    ) {
      return
    }

    setSelectedSourceValue(routeSelectedSourceValue)
  }, [routeSelectedSourceValue, setSelectedSourceValue])

  const selectedSource = useMemo<ModelManagementSource | null>(
    () =>
      resolveModelManagementSource({
        value: selectedSourceValue,
        accounts,
        profiles,
      }),
    [accounts, profiles, selectedSourceValue],
  )

  useEffect(() => {
    if (!selectedSourceValue) return
    // Keep unresolved profile-backed selections intact while profile storage is
    // still hydrating so a valid deep link is not cleared prematurely.
    if (profilesLoading && isProfileSourceValue(selectedSourceValue)) return
    if (selectedSource) return

    setSelectedSourceValue(NO_MODEL_MANAGEMENT_SOURCE_VALUE)
  }, [
    profilesLoading,
    selectedSource,
    selectedSourceValue,
    setSelectedSourceValue,
  ])

  useEffect(() => {
    if (selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS) {
      return
    }
    if (allAccountsFilterAccountIds.length === 0) return
    setAllAccountsFilterAccountIds([])
  }, [
    allAccountsFilterAccountIds,
    selectedSource?.kind,
    setAllAccountsFilterAccountIds,
  ])

  useEffect(() => {
    if (selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS) {
      return
    }
    if (Object.keys(allAccountsExcludedGroupsByAccountId).length === 0) return
    setAllAccountsExcludedGroupsByAccountId({})
  }, [
    allAccountsExcludedGroupsByAccountId,
    selectedSource?.kind,
    setAllAccountsExcludedGroupsByAccountId,
  ])

  const currentAccount = useMemo(
    () =>
      selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? selectedSource.account
        : undefined,
    [selectedSource],
  )

  const currentProfile = useMemo(
    () =>
      selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
        ? selectedSource.profile
        : undefined,
    [selectedSource],
  )

  const modelData = useModelData({
    selectedSource,
    accounts,
  })

  const isProviderCatalogFallbackActive =
    isProviderCatalogFallback(modelData.pricingData) ||
    (selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS &&
      modelData.pricingContexts.some(({ pricing }) =>
        isProviderCatalogFallback(pricing),
      ))

  // The editor runs in another tab. Wait for the new account snapshot to
  // reach the query observers before retrying with its saved credentials.
  const pendingRead = useRef<AbortController | null>(null)
  const [loginRetry, setLoginRetry] = useState<{
    source: string
    signal: AbortSignal
    failed: boolean
  }>()
  // Leaving A invalidates its snapshot even if the user returns to A.
  useLayoutEffect(() => {
    return () => pendingRead.current?.abort()
  }, [selectedSourceValue])

  const retryAfterLogin = async () => {
    pendingRead.current?.abort()
    const controller = new AbortController()
    pendingRead.current = controller
    const { signal } = controller
    const loaded = await loadAccountData(signal)
    if (!signal.aborted)
      setLoginRetry({ source: selectedSourceValue, signal, failed: !loaded })
  }
  const { retryFailedAccounts, loadPricingData, authenticationExpired } =
    modelData
  useEffect(() => {
    if (!loginRetry || loginRetry.failed) return
    setLoginRetry(undefined)
    if (
      loginRetry.signal.aborted ||
      selectedSource?.value !== loginRetry.source
    )
      return
    // Changing the authentication method can already start a new query.
    if (retryFailedAccounts)
      void retryFailedAccounts({
        includeProviderFallbacks: isProviderCatalogFallbackActive,
      })
    else if (
      (authenticationExpired ||
        modelData.personalizedCatalogFallback ||
        isProviderCatalogFallbackActive) &&
      !modelData.isLoading
    )
      void loadPricingData()
  }, [
    loginRetry,
    selectedSource?.value,
    retryFailedAccounts,
    authenticationExpired,
    isProviderCatalogFallbackActive,
    modelData.personalizedCatalogFallback,
    modelData.isLoading,
    loadPricingData,
  ])

  const [modelMetadata, setModelMetadata] = useState<ModelMetadata[]>([])

  useEffect(() => {
    let isMounted = true

    const loadModelMetadata = async () => {
      try {
        await modelMetadataService.initialize()
        if (isMounted) {
          setModelMetadata(modelMetadataService.getAllMetadata())
        }
      } catch {
        if (isMounted) {
          setModelMetadata([])
        }
      }
    }

    void loadModelMetadata()

    return () => {
      isMounted = false
    }
  }, [])

  const isFallbackCatalogActive = modelData.accountFallback?.isActive === true
  const resolvedSourceCapabilities = (() => {
    const baseCapabilities =
      selectedSource?.capabilities ?? EMPTY_MODEL_MANAGEMENT_CAPABILITIES

    const responseDerivedCapabilities =
      selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
        ? deriveAllAccountsModelListCapabilities({
            capabilities: baseCapabilities,
            modelListSources: modelData.pricingContexts.map(
              ({ pricing }) => pricing.model_list_source ?? {},
            ),
          })
        : deriveModelListSourceCapabilities({
            capabilities: baseCapabilities,
            modelListSource: modelData.pricingData?.model_list_source,
          })

    // Keep pricing controls only when the selected key catalog provides prices.
    const shouldDowngradeFallbackCatalog =
      isFallbackCatalogActive &&
      modelData.pricingData?.model_list_source?.supportsPricing !== true

    return shouldDowngradeFallbackCatalog
      ? toCatalogOnlyCapabilities(responseDerivedCapabilities)
      : responseDerivedCapabilities
  })()

  const {
    supportsRuntimeModelList,
    supportsPricing,
    supportsCurrencyPricing,
    sourceCurrency,
    supportsGroupFiltering,
    supportsAccountSummary,
    supportsTokenCompatibility,
    supportsCredentialVerification,
    supportsBatchCredentialVerification,
    supportsCliVerification,
  } = resolvedSourceCapabilities
  const sourceCapabilities = useMemo(
    () => ({
      ...(supportsRuntimeModelList === undefined
        ? {}
        : { supportsRuntimeModelList }),
      supportsPricing,
      supportsCurrencyPricing,
      ...(sourceCurrency === undefined ? {} : { sourceCurrency }),
      supportsGroupFiltering,
      supportsAccountSummary,
      supportsTokenCompatibility,
      supportsCredentialVerification,
      supportsBatchCredentialVerification,
      supportsCliVerification,
    }),
    [
      supportsRuntimeModelList,
      supportsPricing,
      supportsCurrencyPricing,
      sourceCurrency,
      supportsGroupFiltering,
      supportsAccountSummary,
      supportsTokenCompatibility,
      supportsCredentialVerification,
      supportsBatchCredentialVerification,
      supportsCliVerification,
    ],
  )

  const { pricingData, pricingContexts, isLoading } = modelData
  const isAllAccountsScope =
    selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
  const { totalModels, missingPriceCount, nativeOnlyPriceCount } =
    useMemo(() => {
      if (!isAllAccountsScope) return countCatalogModels(pricingData?.data)
      return pricingContexts.reduce(
        (counts, context) => {
          const current = countCatalogModels(context.pricing?.data)
          counts.totalModels += current.totalModels
          counts.missingPriceCount += current.missingPriceCount
          counts.nativeOnlyPriceCount += current.nativeOnlyPriceCount
          return counts
        },
        { totalModels: 0, missingPriceCount: 0, nativeOnlyPriceCount: 0 },
      )
    }, [pricingContexts, pricingData, isAllAccountsScope])

  const hasNoPriceData = hasOnlyUnpricedModels(totalModels, missingPriceCount)

  useEffect(() => {
    // A partial aggregate cannot determine whether comparison will be available.
    if (isAllAccountsScope && isLoading) return
    if (!sourceCapabilities.supportsPricing || hasNoPriceData) {
      if (isModelListPriceSortMode(sortMode)) {
        setSortMode(MODEL_LIST_SORT_MODES.DEFAULT)
      }
      return
    }

    if (
      sortMode === MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST &&
      !isAllAccountsScope
    ) {
      setSortMode(MODEL_LIST_SORT_MODES.DEFAULT)
    }
  }, [
    hasNoPriceData,
    isAllAccountsScope,
    isLoading,
    setSortMode,
    sortMode,
    sourceCapabilities.supportsPricing,
  ])

  const pricingScenario = useMemo(
    () =>
      resolvePricingScenario(
        state.pricingScenarioSettings,
        priceComparisonWeights,
      ),
    [state.pricingScenarioSettings, priceComparisonWeights],
  )
  // Keep saved choices intact, but exclude hidden filters from both rows and counts.
  const priceFilters = {
    selectedBillingMode: hasNoPriceData
      ? MODEL_LIST_BILLING_MODES.ALL
      : state.selectedBillingMode,
    showFreeModelsOnly: !hasNoPriceData && state.showFreeModelsOnly,
  }
  const allAccountsSource = resolveModelManagementSource({
    value: ALL_ACCOUNTS_SOURCE_VALUE,
    accounts,
    profiles,
  })
  const favoriteRefreshContexts = useFavoritePricingContexts(
    modelData,
    modelMetadata,
  )
  const favoritePricing = {
    pricingScenario,
    modelMetadata,
    priceComparisonWeights,
    comparisonCurrency,
  }
  const favoriteRefreshModels = useFilteredModels({
    ...FAVORITE_MODEL_FILTERS,
    ...favoritePricing,
    pricingContexts: favoriteRefreshContexts,
    pricingData: null,
    selectedSource: allAccountsSource,
  })
  // A model refresh always targets accounts. A selected API profile must
  // still own its unfiltered picker and verification targets.
  const profileFavorites = useFilteredModels({
    ...FAVORITE_MODEL_FILTERS,
    ...favoritePricing,
    pricingContexts: [],
    pricingData: currentProfile ? pricingData : null,
    selectedSource: currentProfile ? selectedSource : null,
    modelMetadata: currentProfile ? modelMetadata : [],
  })

  const filteredData = useFilteredModels({
    modelGroupOverrides: state.modelGroupOverrides,
    expandGroups: state.expandGroups,
    showUnavailableModels,
    showFreeModelsOnly:
      sourceCapabilities.supportsPricing && priceFilters.showFreeModelsOnly,
    pricingScenario,
    isPriceComparisonActive: isModelListPriceSortMode(sortMode),
    pricingData,
    pricingContexts,
    selectedSource,
    selectedBillingMode: priceFilters.selectedBillingMode,
    selectedGroups,
    allAccountsExcludedGroupsByAccountId,
    searchTerm,
    selectedProvider,
    selectedModelCapabilities,
    modelMetadata,
    sortMode,
    priceComparisonWeights,
    comparisonCurrency,
    accountFilterAccountIds: allAccountsFilterAccountIds,
  })

  useEffect(() => {
    if (modelData.isLoading) return
    if (selectedSource?.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT) return
    if (!modelData.pricingData) return
    if (!modelData.hasAuthoritativePricingData) return
    if (!filteredData.canRepairGroupSelection) return

    setSelectedGroups((current) =>
      repairSelectedGroups(current, filteredData.availableGroups),
    )
  }, [
    filteredData.availableGroups,
    filteredData.canRepairGroupSelection,
    modelData.isLoading,
    modelData.hasAuthoritativePricingData,
    modelData.pricingData,
    selectedSource?.kind,
    selectedSource?.value,
    setSelectedGroups,
  ])

  useEffect(() => {
    if (selectedSource?.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS) {
      return
    }

    const safelySettledAccountIds = new Set(
      modelData.accountQueryStates
        .filter(
          (queryState) =>
            !queryState.isLoading &&
            queryState.hasData &&
            !queryState.hasError &&
            filteredData.canRepairGroupSelectionByAccountId[
              queryState.account.id
            ] === true,
        )
        .map((queryState) => queryState.account.id),
    )
    if (safelySettledAccountIds.size === 0) return

    setAllAccountsExcludedGroupsByAccountId((current) =>
      repairAllAccountGroupExclusions({
        current,
        availableByAccountId: filteredData.availableAccountGroupsByAccountId,
        settledAccountIds: safelySettledAccountIds,
      }),
    )
  }, [
    filteredData.availableAccountGroupsByAccountId,
    filteredData.canRepairGroupSelectionByAccountId,
    modelData.accountQueryStates,
    selectedSource?.kind,
    selectedSource?.value,
    setAllAccountsExcludedGroupsByAccountId,
  ])

  return {
    accounts,
    profiles,
    isSourceLoading: accountsLoading || profilesLoading,
    retryProfileRead: profileReadFailed ? reloadProfiles : undefined,
    retryInitialAccountRead: initialLoadFailed
      ? () => loadAccountData()
      : undefined,
    selectedSource,
    currentAccount,
    currentProfile,
    sourceCapabilities,
    isFallbackCatalogActive,
    isProviderCatalogFallbackActive,
    fallbackRuntimeKeyName:
      modelData.accountFallback?.activeRuntimeKeyName ?? null,

    ...state,
    ...priceFilters,
    modelMetadata,
    ...modelData,
    retryAfterLogin,
    accountReadFailed:
      !!loginRetry?.failed &&
      !loginRetry.signal.aborted &&
      loginRetry.source === selectedSourceValue,
    totalModels,
    missingPriceCount,
    nativeOnlyPriceCount,
    ...filteredData,
    favoritePricing,
    favoriteRefreshModels: favoriteRefreshModels.filteredModels,
    favoriteModels: currentProfile
      ? profileFavorites.filteredModels
      : favoriteRefreshModels.filteredModels,
    refreshAllAccountsPricingData:
      modelData.refreshAllAccountsPricingData ?? modelData.loadPricingData,
  }
}
