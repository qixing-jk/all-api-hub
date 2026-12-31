import {
  hashKey,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query"
import { useEffect, useMemo } from "react"

import { createAllAccountsModelLoadTargetQueryKey } from "~/features/ModelList/catalog/modelDataQueryPolicy"
import { MODEL_LIST_QUERY_KEYS } from "~/features/ModelList/catalog/modelDataStates"
import { getSiteRequestBudget } from "~/services/accountSiteDefinitions/requestLimits"
import { resolveSiteRequestLimitKey } from "~/services/apiTransport/siteRequestLimiter"
import {
  getModelDataErrorCode,
  MODEL_LIST_DATA_ERROR_CODES,
} from "~/services/modelCatalog/errors"
import {
  isUnsupportedModelPricingError,
  type AllAccountsModelLoadTarget,
  type loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { MODEL_PRICING_CACHE_TTL_MS } from "~/services/models/modelPricingCache"

const QUERY_STATE = {
  observerRemoved: "observerRemoved",
  paused: "paused",
  fetching: "fetching",
} as const

const PRICING_SLOT_GRACE_MS = 350
const PRICING_RETRIES = 1

// Track only the current direct pricing attempt, never a cache read, a
// limiter queue entry, or an earlier request superseded by a refresh.
const dispatchedPricing = new WeakMap<
  Query,
  { signal: AbortSignal; inFlight: number }
>()

/** Capture only direct requests already dispatched at the time of selection. */
function getDispatchedPricing(
  client: QueryClient,
  targets: AllAccountsModelLoadTarget[],
  selected: AllAccountsModelLoadTarget,
) {
  return targets.flatMap((target) => {
    if (
      target === selected ||
      target.readiness.route !== MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing
    )
      return []
    const hash = hashKey(createAllAccountsModelLoadTargetQueryKey(target))
    const query = client.getQueryCache().get(hash)
    const attempt = query && dispatchedPricing.get(query)
    return attempt && !attempt.signal.aborted ? [{ target, hash, attempt }] : []
  })
}

/** Don't hold a settled query (and all its prices) beyond its cache lifetime. */
function pendingPricingQuery(
  client: QueryClient,
  { hash, attempt }: ReturnType<typeof getDispatchedPricing>[number],
) {
  const query = client.getQueryCache().get(hash)
  return query &&
    !attempt.signal.aborted &&
    dispatchedPricing.get(query) === attempt
    ? query
    : undefined
}

/** Give a blocked selection one slot if the same site's earlier loads still fill it. */
function yieldPricingSlot(
  client: QueryClient,
  selected: AllAccountsModelLoadTarget,
  retained: ReturnType<typeof getDispatchedPricing>,
) {
  const key = createAllAccountsModelLoadTargetQueryKey(selected)
  const query = client.getQueryCache().get(hashKey(key))
  if (
    query?.state.fetchStatus !== QUERY_STATE.fetching ||
    dispatchedPricing.has(query)
  )
    return

  const origin = resolveSiteRequestLimitKey(selected.account.baseUrl)
  const budget = getSiteRequestBudget(selected.account.siteType, origin)
  let occupied = 0
  let candidate: Query | undefined
  for (const item of retained) {
    if (
      !item.attempt.inFlight ||
      resolveSiteRequestLimitKey(item.target.account.baseUrl) !== origin
    )
      continue
    const pending = pendingPricingQuery(client, item)
    if (!pending) continue
    occupied += item.attempt.inFlight
    if (!pending.isActive()) candidate ??= pending
  }
  if (occupied >= budget.maxConcurrentPerSite)
    void candidate?.cancel({ revert: true })
}

type CatalogRequest = Pick<
  Parameters<typeof loadAccountCatalogSource>[0],
  "loadScope" | "abortSignal" | "bypassPricingCache" | "pricingObserver"
>

/** Share the attempt lifecycle while each view owns its catalog scope. */
export function accountCatalogQueryOptions(
  client: QueryClient,
  queryKey: QueryKey,
  readiness: AllAccountsModelLoadTarget["readiness"] | null,
  load: (
    request: CatalogRequest,
  ) => ReturnType<typeof loadAccountCatalogSource>,
) {
  const getQuery = () => client.getQueryCache().get(hashKey(queryKey))
  return {
    queryKey,
    refetchOnWindowFocus: false,
    staleTime:
      readiness?.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog
        ? (readiness.providerModelCatalog.personalized?.cacheTtlMs ??
          readiness.providerModelCatalog.source.cacheTtlMs)
        : MODEL_PRICING_CACHE_TTL_MS,
    retry: (failureCount: number, error: Error) =>
      failureCount < PRICING_RETRIES &&
      !isUnsupportedModelPricingError(error) &&
      // An empty inventory is a successful read. Let the user retry after setup.
      getModelDataErrorCode(error) !==
        MODEL_LIST_DATA_ERROR_CODES.NO_AVAILABLE_KEYS &&
      getQuery()?.isActive() === true,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const query = getQuery()
      const attempt = { signal, inFlight: 0 }
      try {
        return await load({
          loadScope: client,
          abortSignal: signal,
          bypassPricingCache: query?.state.isInvalidated,
          pricingObserver: {
            onDispatch() {
              // A single pricing load may dispatch parallel reads or retries.
              attempt.inFlight++
              if (query && !signal.aborted)
                dispatchedPricing.set(query, attempt)
            },
            onSettled() {
              // Keep the result through validation and persistence, but it
              // no longer represents a stalled network request.
              attempt.inFlight--
            },
          },
        })
      } finally {
        if (query && dispatchedPricing.get(query) === attempt)
          dispatchedPricing.delete(query)
      }
    },
  }
}

/** Keep active direct requests observed during a switch without starting queued work. */
export function useObservedPricingTargets(
  queryClient: QueryClient,
  loadTargets: AllAccountsModelLoadTarget[],
  enabled: boolean,
  selected: AllAccountsModelLoadTarget | undefined,
) {
  const selectedDirect =
    selected?.readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing
      ? selected
      : undefined
  const retained = useMemo(
    () =>
      enabled || !selectedDirect
        ? []
        : getDispatchedPricing(queryClient, loadTargets, selectedDirect),
    [enabled, loadTargets, queryClient, selectedDirect],
  )
  useEffect(() => {
    if (!selectedDirect || !retained.length) return
    // Allow quick returns and ordinary responses before yielding one slot.
    const timer = setTimeout(
      () => yieldPricingSlot(queryClient, selectedDirect, retained),
      PRICING_SLOT_GRACE_MS,
    )
    return () => clearTimeout(timer)
  }, [retained, queryClient, selectedDirect])

  // Release disabled observers as each attempt settles so the ordinary
  // cache lifetime still applies while the selected account stays open.
  if (enabled) return loadTargets
  return selectedDirect
    ? [
        selectedDirect,
        ...retained
          .filter((item) => pendingPricingQuery(queryClient, item))
          .map((item) => item.target),
      ]
    : []
}

/** Subscribe after the three model observers so cleanup covers unmount as well. */
export function useCancelUnobservedModelQueries() {
  // An initial offline fetch pauses before the query function can consume
  // its signal. React Query then stops retries but still starts the first
  // attempt on reconnect, even after the last observer has gone away.
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe(({ type, query }) => {
        if (
          type === QUERY_STATE.observerRemoved &&
          query.state.fetchStatus === QUERY_STATE.paused &&
          query.getObserversCount() === 0 &&
          (query.queryKey[0] === MODEL_LIST_QUERY_KEYS.PRICING ||
            query.queryKey[0] === MODEL_LIST_QUERY_KEYS.CATALOG)
        ) {
          void query.cancel({ revert: true })
        }
      }),
    [queryClient],
  )
}
