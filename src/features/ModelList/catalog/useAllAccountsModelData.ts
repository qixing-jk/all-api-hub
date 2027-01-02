import { useQueries, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"

import {
  getAggregateModelDataFailureDiagnostics,
  getFirstModelDataDisplayErrorReason,
  getModelDataDisplayErrorReason,
  getPersonalizedCatalogFallbackMessage,
  getPricingModelCount,
  isAccountCatalogLoginExpired,
  trackModelDataLoadCompletion,
} from "~/features/ModelList/catalog/modelDataDiagnostics"
import {
  createAllAccountsModelLoadTargetQueryKey,
  invalidateProviderModelCatalogCaches,
} from "~/features/ModelList/catalog/modelDataQueryPolicy"
import {
  MODEL_LIST_ACCOUNT_ERROR_TYPES,
  MODEL_LIST_QUERY_SCOPE_VALUES,
  type ModelListAccountErrorType,
} from "~/features/ModelList/catalog/modelDataStates"
import type {
  AccountQueryState,
  PersonalizedCatalogFallbackControls,
  UseModelDataReturn,
} from "~/features/ModelList/catalog/modelDataTypes"
import {
  accountCatalogQueryOptions,
  useObservedPricingTargets,
} from "~/features/ModelList/catalog/useModelQueryLifecycle"
import { useStableSequence } from "~/features/ModelList/catalog/useStableSequence"
import { isAccountVisiblePlazaModelList } from "~/services/accounts/accountSiteProfile/modelList"
import { MODEL_LIST_DATA_ERROR_CODES } from "~/services/modelCatalog/errors"
import type { AccountPricingContext } from "~/services/modelCatalog/loader"
import {
  createAllAccountsModelLoadTargets,
  createModelPricingCacheKey,
  isUnsupportedModelPricingError,
  loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import {
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"

import { isProviderCatalogFallback } from "./catalogFallback"
import { pricingContextSourceId } from "./favoritePricingContexts"
import { useFavoriteRefreshes } from "./useFavoriteRefreshes"

/**
 * Fetches pricing data for all accounts concurrently and aggregates results.
 * @param accounts List of accounts to query.
 * @param enabled Fetch only while the aggregate view is visible.
 * @param selectedAccountId Keep the selected direct request across view switches.
 * @returns Pricing contexts, loading/error flags, and reload helper.
 */
export function useAllAccountsModelData(
  accounts: DisplaySiteData[],
  enabled: boolean,
  selectedAccountId?: string,
): UseModelDataReturn {
  const { t } = useTranslation("modelList")
  const queryClient = useQueryClient()
  const safeDisplayData = useMemo(() => accounts || [], [accounts])
  const loadTargets = useMemo(
    () => createAllAccountsModelLoadTargets(safeDisplayData),
    [safeDisplayData],
  )
  const loadableTargets = useMemo(
    () => loadTargets.filter((target) => target.availability.canLoadCatalog),
    [loadTargets],
  )
  const targetIndexByAccountId = useMemo(() => {
    const indexes = new Map<string, number>()
    loadTargets.forEach((target, index) => {
      target.accounts.forEach((account) => indexes.set(account.id, index))
    })
    return indexes
  }, [loadTargets])

  const selectedIndex =
    selectedAccountId === undefined
      ? undefined
      : targetIndexByAccountId.get(selectedAccountId)
  const selected =
    selectedIndex === undefined ? undefined : loadTargets[selectedIndex]
  const observedTargets = useObservedPricingTargets(
    queryClient,
    loadTargets,
    enabled,
    selected,
  )
  const observedQueries = useQueries({
    queries: observedTargets.map((target) => ({
      ...accountCatalogQueryOptions(
        queryClient,
        createAllAccountsModelLoadTargetQueryKey(target),
        target.readiness,
        (request) =>
          loadAccountCatalogSource({
            ...request,
            account: target.account,
            includeRuntimeKeyCatalogs: !isAccountVisiblePlazaModelList(
              target.account.siteType,
            ),
          }),
      ),
      enabled,
      notifyOnChangeProps: enabled ? undefined : (["fetchStatus"] as const),
    })),
  })
  // Only the full set can be indexed by aggregate target position.
  const queries = useMemo(
    () => (enabled ? observedQueries : []),
    [enabled, observedQueries],
  )
  const trackedAggregateLoadKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    if (safeDisplayData.length === 0) {
      const trackingKey = `${MODEL_LIST_QUERY_SCOPE_VALUES.NONE}:skipped`
      if (trackedAggregateLoadKeyRef.current !== trackingKey) {
        trackedAggregateLoadKeyRef.current = trackingKey
        trackModelDataLoadCompletion({
          result: PRODUCT_ANALYTICS_RESULTS.Skipped,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
          modelCount: 0,
          successCount: 0,
          failureCount: 0,
        })
      }
      return
    }

    if (queries.length !== loadTargets.length) return
    if (queries.some((query) => query.isPending || query.isFetching)) return
    if (!queries.every((query) => query.isSuccess || query.isError)) return

    const successCount = queries.filter((query) => query.isSuccess).length
    const failedQueries = queries.filter(
      (query) => query.isError || (query.data?.partialFailureCount ?? 0) > 0,
    )
    const failureCount = failedQueries.length
    const fallbackCount = queries.filter((query) =>
      query.data?.contexts.some(
        (context) => context.pricing.model_list_source?.catalogFallback,
      ),
    ).length
    const modelCount = queries.reduce(
      (count, query) =>
        count +
        (query.data?.contexts ?? []).reduce(
          (contextCount, context) =>
            contextCount + getPricingModelCount(context.pricing),
          0,
        ),
      0,
    )
    const trackingKey = queries
      .map((query, index) =>
        [
          loadTargets[index]?.id,
          query.isSuccess ? "success" : "failure",
          query.data?.partialFailureCount ?? 0,
          query.dataUpdatedAt,
          query.errorUpdatedAt,
        ].join(":"),
      )
      .join("|")

    if (trackedAggregateLoadKeyRef.current === trackingKey) return
    trackedAggregateLoadKeyRef.current = trackingKey

    const failureDiagnostics =
      failureCount > 0
        ? getAggregateModelDataFailureDiagnostics(
            failedQueries.flatMap((query) => [
              ...(query.error ? [query.error] : []),
              ...(query.data?.partialFailureErrors ?? []),
            ]),
          )
        : null

    // Conservative aggregate semantics: any account failure makes the overall
    // load a failure, because the rendered catalog is incomplete.
    trackModelDataLoadCompletion({
      result:
        failureCount > 0
          ? PRODUCT_ANALYTICS_RESULTS.Failure
          : PRODUCT_ANALYTICS_RESULTS.Success,
      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts,
      ...(failureDiagnostics
        ? { errorCategory: failureDiagnostics.errorCategory }
        : {}),
      ...(failureDiagnostics
        ? { failureStage: failureDiagnostics.failureStage }
        : {}),
      ...(failureDiagnostics?.failureReason
        ? { failureReason: failureDiagnostics.failureReason }
        : {}),
      ...(failureDiagnostics?.error ? { error: failureDiagnostics.error } : {}),
      ...(fallbackCount > 0
        ? { fallbackAvailable: true, fallbackUsed: true }
        : {}),
      modelCount,
      successCount,
      failureCount,
    })
  }, [enabled, loadTargets, queries, safeDisplayData])

  // Observer wrappers change on render. Only ordered snapshots and current
  // targets affect the projection. Status and retry paths still use live queries.
  const snapshots = useStableSequence(
    queries.map((query) => query.data?.contexts),
  )
  const { pricingContexts, sourceIndexes } = useMemo(() => {
    const sourceIndexes = new Map<string, number>()
    const contexts: AccountPricingContext[] = []
    const representedProviderCatalogs = new Set<string>()

    for (const [index, snapshot] of snapshots.entries()) {
      const account = loadTargets[index]?.account
      if (!account) continue
      for (const context of snapshot ?? []) {
        if (
          context.sourceIdentity?.kind ===
          MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG
        ) {
          if (representedProviderCatalogs.has(context.sourceIdentity.id))
            continue
          representedProviderCatalogs.add(context.sourceIdentity.id)
        }
        sourceIndexes.set(pricingContextSourceId(context), index)
        contexts.push({ ...context, account })
      }
    }

    return { pricingContexts: contexts, sourceIndexes }
  }, [loadTargets, snapshots])

  // Identical prices can be observed again. A persisted cache hit has no
  // known observation time and must not clear a favorite refresh failure.
  const observedTimes = useStableSequence(
    queries.map((query) => (query.data?.cacheHit ? 0 : query.dataUpdatedAt)),
  )
  const catalogTimes = useMemo(() => {
    const times = new Map<string, number>()
    for (const [sourceId, index] of sourceIndexes) {
      times.set(sourceId, observedTimes[index] ?? 0)
    }
    return times
  }, [sourceIndexes, observedTimes])
  const { refreshModelPricingData, refreshPricingContexts } =
    useFavoriteRefreshes(loadTargets, queries)

  const isLoading = queries.some((query) => query.isFetching)

  const dataFormatError = queries.some((query) => {
    const error = query.error as { code?: string } | null | undefined
    return error?.code === MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT
  })

  const refreshTargets = useCallback(
    async (
      targets: typeof loadTargets,
      { fullRefresh }: { fullRefresh: boolean },
    ) => {
      // Only full refreshes replace shared snapshots. Invalidate each once
      // before fetching so accounts can still share the replacement request.
      const invalidated = new Set<() => void>()
      for (const target of targets) {
        if (
          fullRefresh &&
          target.readiness.route ===
            MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing
        ) {
          const invalidate = target.readiness.modelPricing.invalidateCache
          if (invalidate && !invalidated.has(invalidate)) {
            invalidated.add(invalidate)
            invalidate.call(target.readiness.modelPricing)
          }
        }
      }
      await Promise.all(
        targets.map(async (target) => {
          if (
            target.readiness.route ===
            MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog
          ) {
            const { providerModelCatalog } = target.readiness
            // Account retries can reuse the shared public fallback if personalization still fails.
            if (fullRefresh || !providerModelCatalog.personalized)
              await invalidateProviderModelCatalogCaches({
                queryClient,
                sourceId: providerModelCatalog.source.id,
              })
          } else {
            await modelPricingCache.invalidate(
              createModelPricingCacheKey(target.account),
            )
          }
          await queryClient.invalidateQueries({
            queryKey: createAllAccountsModelLoadTargetQueryKey(target),
            exact: true,
            refetchType: "active",
          })
        }),
      )
    },
    [queryClient],
  )
  const loadPricingData = useCallback(
    () => refreshTargets(loadableTargets, { fullRefresh: true }),
    [refreshTargets, loadableTargets],
  )
  // Login recovery may also retry public fallbacks. The directory's ordinary
  // retry must only advertise the targets it will actually refresh.
  const getRetryTargets = (includeProviderFallbacks = false) =>
    loadTargets.filter((target, index) => {
      const query = queries[index]
      return (
        target.availability.canLoadCatalog &&
        query &&
        !query.isFetching &&
        (query.isError ||
          (query.data?.partialFailureCount ?? 0) > 0 ||
          query.data?.contexts.some(
            ({ pricing }) =>
              pricing.model_list_source?.catalogFallback ||
              (includeProviderFallbacks && isProviderCatalogFallback(pricing)),
          ))
      )
    })
  const retryTargets = getRetryTargets()

  const accountQueryStates: AccountQueryState[] = useMemo(
    () =>
      safeDisplayData.map((account, index) => {
        const targetIndex = targetIndexByAccountId.get(account.id) ?? index
        const query = queries[targetIndex]
        const error = query?.error as { code?: string } | null | undefined
        const partialFailureCount = query?.data?.partialFailureCount ?? 0
        const partialFailureErrors = query?.data?.partialFailureErrors ?? []
        const catalogFallback = query?.data?.contexts.find(
          (context) => context.account.id === account.id,
        )?.pricing.model_list_source?.catalogFallback
        const hasData = (query?.data?.contexts.length ?? 0) > 0
        const hasPartialFailure =
          hasData && (partialFailureCount > 0 || Boolean(catalogFallback))
        const hasError =
          !!query?.error || partialFailureCount > 0 || Boolean(catalogFallback)
        const isLoading =
          !hasData && Boolean(query?.isPending || query?.isFetching)

        let errorType: ModelListAccountErrorType | undefined
        let errorMessage: string | undefined
        if (error?.code === MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT) {
          errorType = MODEL_LIST_ACCOUNT_ERROR_TYPES.INVALID_FORMAT
          errorMessage = t("accountSummary.failureReasons.invalidFormat")
        } else if (isUnsupportedModelPricingError(query?.error)) {
          errorType = MODEL_LIST_ACCOUNT_ERROR_TYPES.UNSUPPORTED_SOURCE
          errorMessage = t("accountSummary.failureReasons.unsupportedSource")
        } else if (hasPartialFailure) {
          errorType = MODEL_LIST_ACCOUNT_ERROR_TYPES.PARTIAL_LOAD_FAILED
          errorMessage = catalogFallback
            ? getPersonalizedCatalogFallbackMessage(
                catalogFallback.failureCategory,
                t,
              )
            : t("accountSummary.partialLoadFailedReason", {
                reason: getFirstModelDataDisplayErrorReason(
                  partialFailureErrors,
                  t,
                ),
              })
        } else if (hasError) {
          errorType = MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED
          errorMessage = query?.error
            ? getModelDataDisplayErrorReason(query.error, t)
            : undefined
        }

        return {
          account,
          isLoading,
          hasData,
          hasError,
          personalizedFailure: catalogFallback?.failureCategory,
          // A runtime key's 401 does not establish an expired site login.
          authenticationExpired:
            query?.isError &&
            loadTargets[targetIndex]?.readiness.route ===
              MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing &&
            isAccountCatalogLoginExpired(query.error, account),
          errorType,
          errorMessage,
        }
      }),
    [loadTargets, queries, safeDisplayData, t, targetIndexByAccountId],
  )

  const failedAccounts = accountQueryStates.filter((state) => state.hasError)
  const onlyUnsupportedAccountFailures =
    failedAccounts.length > 0 &&
    failedAccounts.every(({ account }) => {
      const index = targetIndexByAccountId.get(account.id)
      return (
        index !== undefined &&
        loadTargets[index]?.availability.canLoadCatalog === false
      )
    })

  const loadErrorMessage = useMemo(() => {
    // Show the reason for a source the page-level retry can actually reload.
    const failedQuery = queries.find(
      (query, index) =>
        query.isError && loadTargets[index]?.availability.canLoadCatalog,
    )
    if (!failedQuery?.error) {
      return null
    }

    return t("status.loadFailedWithReason", {
      reason: getModelDataDisplayErrorReason(failedQuery.error, t),
    })
  }, [loadTargets, queries, t])

  const personalizedFallbackQueryIndexes = useMemo(
    () =>
      queries.flatMap((query, index) =>
        query.data?.contexts.some(
          (context) => context.pricing.model_list_source?.catalogFallback,
        )
          ? [index]
          : [],
      ),
    [queries],
  )
  const retryPersonalizedCatalogFallbacks = useCallback(async () => {
    await Promise.all(
      personalizedFallbackQueryIndexes.map(async (index) => {
        await queries[index]?.refetch()
      }),
    )
  }, [personalizedFallbackQueryIndexes, queries])
  const personalizedCatalogFallback =
    useMemo<PersonalizedCatalogFallbackControls | null>(() => {
      if (personalizedFallbackQueryIndexes.length === 0) return null

      const firstFallback = queries[
        personalizedFallbackQueryIndexes[0]!
      ]?.data?.contexts.find(
        (context) => context.pricing.model_list_source?.catalogFallback,
      )?.pricing.model_list_source?.catalogFallback
      if (!firstFallback) return null

      return {
        affectedAccountCount: personalizedFallbackQueryIndexes.length,
        failureCategory: firstFallback.failureCategory,
        message: t("personalizedCatalogFallback.allAccountsDescription"),
        retry: retryPersonalizedCatalogFallbacks,
      }
    }, [
      personalizedFallbackQueryIndexes,
      queries,
      retryPersonalizedCatalogFallbacks,
      t,
    ])

  const dataUpdatedAt = queries.reduce((oldestLoadTime, query) => {
    if (!query.data || query.dataUpdatedAt <= 0) return oldestLoadTime
    return oldestLoadTime === 0
      ? query.dataUpdatedAt
      : Math.min(oldestLoadTime, query.dataUpdatedAt)
  }, 0)

  return {
    dataUpdatedAt,
    catalogTimes,
    pricingData: null,
    pricingContexts,
    refreshPricingContexts,
    isLoading,
    hasAuthoritativePricingData: false,
    dataFormatError,
    unsupportedSource: loadTargets.length > 0 && loadableTargets.length === 0,
    accountQueryStates,
    loadPricingData,
    canRetryFailedAccounts: retryTargets.length > 0,
    retryFailedAccounts: (options) =>
      refreshTargets(
        options?.includeProviderFallbacks
          ? getRetryTargets(true)
          : retryTargets,
        { fullRefresh: false },
      ),
    refreshModelPricingData,
    onlyUnsupportedAccountFailures,
    refreshAccountCount: loadableTargets.reduce(
      (count, target) => count + target.accounts.length,
      0,
    ),
    canLoadAllAccounts: loadableTargets.length > 0,
    hasAdditionalVerificationCatalog: loadableTargets.some(
      (target) =>
        target !== selected &&
        target.availability.canOfferAggregateVerification,
    ),
    loadErrorMessage,
    accountFallback: null,
    personalizedCatalogFallback,
  }
}
