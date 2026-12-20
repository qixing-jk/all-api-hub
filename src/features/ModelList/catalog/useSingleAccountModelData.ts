import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  getModelDataErrorCategory,
  getModelDataFailureReason,
  getPersonalizedCatalogFallbackMessage,
  getPricingModelCount,
  isAccountVisiblePlazaProofError,
  trackModelDataLoadCompletion,
} from "~/features/ModelList/catalog/modelDataDiagnostics"
import {
  createModelPricingQueryKey,
  invalidateProviderModelCatalogCaches,
  shouldRetryModelPricingQuery,
} from "~/features/ModelList/catalog/modelDataQueryPolicy"
import type {
  PersonalizedCatalogFallbackControls,
  UseModelDataReturn,
} from "~/features/ModelList/catalog/modelDataTypes"
import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useAccountCatalogFallback } from "~/features/ModelList/catalog/useAccountCatalogFallback"
import toast from "~/lib/notify"
import { isAccountVisiblePlazaModelList } from "~/services/accounts/accountSiteProfile/modelList"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { MODEL_LIST_DATA_ERROR_CODES } from "~/services/modelCatalog/errors"
import type { AccountPricingContext } from "~/services/modelCatalog/loader"
import {
  createModelPricingCacheKey,
  isUnsupportedModelPricingError,
  loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import {
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources"
import {
  MODEL_PRICING_CACHE_TTL_MS,
  modelPricingCache,
} from "~/services/models/modelPricingCache"
import {
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"

/**
 * Fetches pricing data for a single selected account with caching and error handling.
 * @param params Input parameters for the hook.
 * @param params.selectedSource Account-backed source to load pricing for.
 * @param params.accounts All available accounts.
 * @returns Pricing data, loading flags, query states, and reload helper.
 */
export function useSingleAccountModelData(params: {
  selectedSource: ModelManagementSource | null
  accounts: DisplaySiteData[]
}): UseModelDataReturn {
  const { selectedSource, accounts } = params
  const queryClient = useQueryClient()
  const { t, i18n } = useTranslation("modelList")
  const [dataFormatError, setDataFormatError] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const safeDisplayData = useMemo(() => accounts || [], [accounts])

  const currentAccount = useMemo(
    () =>
      selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? safeDisplayData.find((acc) => acc.id === selectedSource.account.id)
        : undefined,
    [safeDisplayData, selectedSource],
  )
  const isAccountVisiblePlaza =
    currentAccount !== undefined &&
    isAccountVisiblePlazaModelList(currentAccount.siteType)
  const onFallbackCatalogLoaded = useCallback(() => {
    setLoadFailed(false)
    setDataFormatError(false)
  }, [])
  const currentReadiness = useMemo(
    () =>
      currentAccount
        ? resolveModelListAccountSourceReadiness(currentAccount)
        : null,
    [currentAccount],
  )
  const queryKey = useMemo(
    () =>
      createModelPricingQueryKey(
        currentAccount,
        currentReadiness?.route ===
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog
          ? currentReadiness.providerModelCatalog
          : undefined,
      ),
    [currentAccount, currentReadiness],
  )
  const trackedDirectLoadKeyRef = useRef<string | null>(null)
  const directLoadCacheHitRef = useRef(false)

  const query = useQuery<
    Awaited<ReturnType<typeof loadAccountCatalogSource>>,
    Error
  >({
    queryKey,
    enabled: !!currentAccount,
    staleTime:
      currentReadiness?.route ===
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog
        ? (currentReadiness.providerModelCatalog.personalized?.cacheTtlMs ??
          currentReadiness.providerModelCatalog.source.cacheTtlMs)
        : MODEL_PRICING_CACHE_TTL_MS,
    refetchOnWindowFocus: false,
    retry: shouldRetryModelPricingQuery,
    queryFn: async ({ signal }) => {
      if (!currentAccount) {
        throw new Error("No account selected")
      }

      const result = await loadAccountCatalogSource({
        account: currentAccount,
        loadScope: queryClient,
        abortSignal: signal,
        bypassPricingCache: queryClient.getQueryState(queryKey)?.isInvalidated,
        forSelectedAccount: true,
      })
      directLoadCacheHitRef.current = result.cacheHit ?? false
      return result
    },
  })

  const errorCode = (query.error as { code?: string } | null)?.code
  const authenticationExpired =
    !isAccountVisiblePlaza &&
    query.isError &&
    errorCode === API_ERROR_CODES.HTTP_401
  const isBrowserProofError = Boolean(
    isAccountVisiblePlaza &&
    query.error &&
    isAccountVisiblePlazaProofError(query.error),
  )
  const loadErrorMessage = authenticationExpired
    ? t("status.authenticationExpired")
    : loadFailed || isBrowserProofError
      ? query.error
        ? getModelDataFailureReason(query.error, t, isAccountVisiblePlaza)
        : t("status.loadFailed")
      : null

  const directPricingData = query.data?.contexts[0]?.pricing

  const {
    catalogContext: scopedFallbackCatalogContext,
    dataUpdatedAt: scopedFallbackCatalogDataUpdatedAt,
    pricingData: scopedFallbackPricingData,
    selectedRuntimeKey: selectedFallbackRuntimeKey,
    isLoadingCatalog: scopedIsLoadingFallbackCatalog,
    catalogLoadErrorMessage: scopedFallbackCatalogLoadErrorMessage,
    isActive: isFallbackCatalogActive,
    isAvailable: fallbackAvailable,
    scopeKey: currentAccountScopeKey,
    reset: resetFallbackState,
    loadCatalog: loadFallbackCatalog,
    accountFallback,
  } = useAccountCatalogFallback({
    currentAccount,
    selectedSource,
    query,
    // Only initial plaza failures with an actionable key picker need an inventory read.
    shouldLoadFallbackKeys: isAccountVisiblePlaza
      ? !query.data && !isBrowserProofError
      : !authenticationExpired &&
        errorCode !== MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT,
    currentReadiness,
    onCatalogLoaded: onFallbackCatalogLoaded,
  })

  useEffect(() => {
    if (
      selectedSource?.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT ||
      !currentAccount
    ) {
      setDataFormatError(false)
      setLoadFailed(false)
      return
    }

    if (query.isFetching) {
      setLoadFailed(false)
      return
    }

    if (query.isSuccess) {
      setDataFormatError(false)
      setLoadFailed(false)
      resetFallbackState()
      const trackingKey = `${currentAccountScopeKey}:success:${query.dataUpdatedAt}`
      if (trackedDirectLoadKeyRef.current !== trackingKey) {
        trackedDirectLoadKeyRef.current = trackingKey
        if (!isAccountVisiblePlaza)
          toast.success(i18n.t("modelList:status.dataLoaded"))
        trackModelDataLoadCompletion({
          result: PRODUCT_ANALYTICS_RESULTS.Success,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
          siteType: currentAccount.siteType,
          requestedAuthMode: currentAccount.authType,
          cacheHit: directLoadCacheHitRef.current,
          ...(directPricingData?.model_list_source?.catalogFallback
            ? { fallbackAvailable: true, fallbackUsed: true }
            : {}),
          modelCount: getPricingModelCount(directPricingData),
        })
      }
      return
    }

    if (query.isError) {
      if (errorCode === MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT) {
        setDataFormatError(true)
        setLoadFailed(false)
        const trackingKey = `${currentAccountScopeKey}:invalid-format:${query.errorUpdatedAt}`
        if (trackedDirectLoadKeyRef.current !== trackingKey) {
          trackedDirectLoadKeyRef.current = trackingKey
          trackModelDataLoadCompletion({
            result: PRODUCT_ANALYTICS_RESULTS.Failure,
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
            failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Parse,
            error: query.error,
            siteType: currentAccount.siteType,
            requestedAuthMode: currentAccount.authType,
          })
        }
        return
      }

      setDataFormatError(false)
      if (
        currentReadiness?.route ===
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported &&
        isUnsupportedModelPricingError(query.error)
      ) {
        setLoadFailed(false)
        return
      }

      if (
        currentReadiness?.route ===
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog &&
        isUnsupportedModelPricingError(query.error) &&
        fallbackAvailable
      ) {
        setLoadFailed(false)
        return
      }

      setLoadFailed(true)
      const trackingKey = `${currentAccountScopeKey}:failure:${query.errorUpdatedAt}`
      if (trackedDirectLoadKeyRef.current !== trackingKey) {
        trackedDirectLoadKeyRef.current = trackingKey
        trackModelDataLoadCompletion({
          result: PRODUCT_ANALYTICS_RESULTS.Failure,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount,
          errorCategory: getModelDataErrorCategory(query.error),
          failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
          error: query.error,
          siteType: currentAccount.siteType,
          requestedAuthMode: currentAccount.authType,
        })
      }
    }
  }, [
    query.data,
    directPricingData,
    query.isError,
    query.isFetching,
    query.isSuccess,
    query.error,
    errorCode,
    query.dataUpdatedAt,
    query.errorUpdatedAt,
    currentAccount,
    isAccountVisiblePlaza,
    currentReadiness,
    currentAccountScopeKey,
    fallbackAvailable,
    selectedSource?.kind,
    i18n,
    resetFallbackState,
  ])

  const refreshPrimary = useCallback(async () => {
    if (!currentAccount) return

    const readiness = resolveModelListAccountSourceReadiness(currentAccount)
    if (
      readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog &&
      !readiness.providerModelCatalog.personalized
    ) {
      await invalidateProviderModelCatalogCaches({
        queryClient,
        sourceId: readiness.providerModelCatalog.source.id,
      })
    } else {
      if (readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing) {
        readiness.modelPricing.invalidateCache?.()
      }
      await modelPricingCache.invalidate(
        createModelPricingCacheKey(currentAccount),
      )
    }
    // The observer may now point at a different account. Mark the original
    // query stale, deferring the fetch until it is active again.
    await queryClient.invalidateQueries({
      queryKey,
      exact: true,
      refetchType: "active",
    })
  }, [currentAccount, queryKey, queryClient])

  // Cache eviction precedes query.isFetching. Keep the key picker busy for
  // that interval without blocking another account when the source changes.
  const [plazaRetries, setPlazaRetries] = useState<{ scopeKey: string }[]>([])
  const retryPrimary = useCallback(async () => {
    if (!isAccountVisiblePlaza) return refreshPrimary()
    const retry = { scopeKey: currentAccountScopeKey }
    setPlazaRetries((pending) => [...pending, retry])
    try {
      await refreshPrimary()
    } finally {
      setPlazaRetries((pending) => pending.filter((item) => item !== retry))
    }
  }, [currentAccountScopeKey, isAccountVisiblePlaza, refreshPrimary])

  const loadPricingData = useCallback(async () => {
    if (scopedFallbackPricingData && selectedFallbackRuntimeKey) {
      await loadFallbackCatalog()
      return
    }
    await retryPrimary()
  }, [
    scopedFallbackPricingData,
    selectedFallbackRuntimeKey,
    loadFallbackCatalog,
    retryPrimary,
  ])

  const pricingData = isFallbackCatalogActive
    ? scopedFallbackPricingData
    : (directPricingData ?? null)
  const hasAuthoritativePricingData =
    (query.isSuccess && !query.isFetching && Boolean(query.data)) ||
    (isFallbackCatalogActive &&
      !scopedIsLoadingFallbackCatalog &&
      !scopedFallbackCatalogLoadErrorMessage)
  const unsupportedSource = Boolean(
    query.isError &&
    isUnsupportedModelPricingError(query.error) &&
    currentAccount &&
    currentReadiness?.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
  )

  const pricingContexts: AccountPricingContext[] = useMemo(() => {
    if (!currentAccount || !pricingData) return []

    const contexts = isFallbackCatalogActive
      ? scopedFallbackCatalogContext
        ? [scopedFallbackCatalogContext]
        : []
      : (query.data?.contexts ?? [])
    // Catalog facts are cached; account display/action inputs remain live.
    return contexts.map((context) => ({ ...context, account: currentAccount }))
  }, [
    currentAccount,
    isFallbackCatalogActive,
    pricingData,
    query.data,
    scopedFallbackCatalogContext,
  ])

  const personalizedCatalogFallback =
    useMemo<PersonalizedCatalogFallbackControls | null>(() => {
      const fallback = pricingData?.model_list_source?.catalogFallback
      if (!fallback) return null

      return {
        affectedAccountCount: 1,
        failureCategory: fallback.failureCategory,
        message: getPersonalizedCatalogFallbackMessage(
          fallback.failureCategory,
          t,
        ),
        retry: loadPricingData,
      }
    }, [loadPricingData, pricingData, t])

  return {
    dataUpdatedAt: isFallbackCatalogActive
      ? scopedFallbackCatalogDataUpdatedAt
      : query.dataUpdatedAt,
    pricingData,
    pricingContexts,
    isLoading:
      query.isFetching ||
      scopedIsLoadingFallbackCatalog ||
      plazaRetries.some((retry) => retry.scopeKey === currentAccountScopeKey),
    hasAuthoritativePricingData,
    dataFormatError,
    unsupportedSource,
    accountQueryStates: [],
    loadPricingData,
    loadErrorMessage,
    authenticationExpired,
    isBrowserProofError,
    accountFallback: accountFallback
      ? { ...accountFallback, retryPrimary }
      : null,
    personalizedCatalogFallback,
  }
}
