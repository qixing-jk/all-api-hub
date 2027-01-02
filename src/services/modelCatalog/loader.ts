import {
  ACCOUNT_RUNTIME_KEY_STATUSES,
  isSelectableAccountRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  buildApiCredentialProfilePricingResponse,
  fetchApiCredentialModelIds,
} from "~/services/apiCredentialProfiles/modelCatalog"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import type { ApiTransportRequest } from "~/services/apiTransport/type"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import {
  getModelListAccountSourceAvailability,
  hasPersonalizedModelCatalogCredential,
  loadAccountRuntimeKeyFallbackPricingResponse,
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources"
import {
  MODEL_CATALOG_FAILURE_CATEGORIES,
  MODEL_CATALOG_SCOPES,
  type ModelCatalogFailureCategory,
} from "~/services/modelList/pricingModel"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { notePricingCacheHit } from "~/services/modelPricing/audit/session"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import { isAbortError } from "~/services/verification/aiApiVerification/utils"
import type { DisplaySiteData } from "~/types"

import {
  createAccountModelPricingRequest,
  modelListReadExecution,
} from "./accountRequest"
import { hasValidCatalogFacts } from "./admission"
import {
  createInvalidFormatError,
  getModelDataErrorCode,
  MODEL_LIST_DATA_ERROR_CODES,
} from "./errors"
import type { ModelCatalogSnapshot } from "./snapshot"
import {
  createAccountModelListSourceIdentity,
  createAccountRuntimeKeyModelListSourceIdentity,
  createPersonalizedCatalogModelListSourceIdentity,
  createProviderCatalogModelListSourceIdentity,
  type ModelListSourceIdentity,
} from "./sourceIdentity"

/** Load an account catalog using the same cache and admission path in every view. */
export async function loadAccountModelCatalog(params: {
  account: DisplaySiteData
  capability: ModelPricingCapability
  abortSignal?: AbortSignal
  pricingObserver?: ApiTransportRequest["fetchObserver"]
  bypassPricingCache?: boolean
}): Promise<{ pricing: ModelCatalogSnapshot; cacheHit: boolean }> {
  throwIfCatalogLoadAborted(params.abortSignal)
  const cacheKey = createModelPricingCacheKey(params.account)
  // A manual refresh must reach the site even if persisted eviction failed.
  const cached = params.bypassPricingCache
    ? null
    : await modelPricingCache.get(cacheKey)
  throwIfCatalogLoadAborted(params.abortSignal)
  if (cached && hasValidCatalogFacts(cached)) {
    if (
      import.meta.env.MODE === "development" ||
      import.meta.env.MODE === "test"
    )
      notePricingCacheHit(params.account.siteType)
    return { pricing: cached, cacheHit: true }
  }
  const request = createAccountModelPricingRequest(
    params.account,
    params.abortSignal,
  )
  if (params.pricingObserver) request.fetchObserver = params.pricingObserver
  const pricing = await params.capability.fetchPricing(request)
  throwIfCatalogLoadAborted(params.abortSignal)
  if (!hasValidCatalogFacts(pricing)) throw createInvalidFormatError()
  await modelPricingCache.set(cacheKey, pricing, params.abortSignal)
  throwIfCatalogLoadAborted(params.abortSignal)
  return { pricing, cacheHit: false }
}

type CatalogModelSelection = {
  modelId: string
  identity?: (modelId: string) => string
}

/** Aliases of one model can carry distinct prices or billing units. */
function selectCatalogModel(
  pricing: ModelCatalogSnapshot,
  params: CatalogModelSelection,
): ModelCatalogSnapshot | undefined {
  const identify = params.identity ?? ((modelId: string) => modelId)
  const identity = identify(params.modelId)
  const data = pricing.data.filter(
    (candidate) => identify(candidate.model_name) === identity,
  )
  if (!data.length) return undefined
  return { ...pricing, data }
}

/** Loads one model identity without reading or writing a whole-catalog snapshot. */
export async function loadAccountModelCatalogForModel(
  params: CatalogModelSelection & {
    account: DisplaySiteData
    capability: ModelPricingCapability
    abortSignal?: AbortSignal
  },
): Promise<ModelCatalogSnapshot | undefined> {
  throwIfCatalogLoadAborted(params.abortSignal)
  const request = createAccountModelPricingRequest(
    params.account,
    params.abortSignal,
  )
  const pricing = params.capability.fetchPricingForModel
    ? await params.capability.fetchPricingForModel(request, params.modelId)
    : await params.capability.fetchPricing(request)
  throwIfCatalogLoadAborted(params.abortSignal)
  if (!hasValidCatalogFacts(pricing)) throw createInvalidFormatError()
  return selectCatalogModel(pricing, params)
}

/** Loads one model from an account's native pricing or provider catalog route. */
export async function loadAccountCatalogModelSource(
  params: CatalogModelSelection & {
    account: DisplaySiteData
    abortSignal?: AbortSignal
  },
): Promise<AccountPricingQueryResult> {
  throwIfCatalogLoadAborted(params.abortSignal)
  const readiness = resolveModelListAccountSourceReadiness(params.account)

  if (readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing) {
    const pricing = await loadAccountModelCatalogForModel({
      account: params.account,
      capability: readiness.modelPricing,
      modelId: params.modelId,
      identity: params.identity,
      abortSignal: params.abortSignal,
    })
    if (!pricing) {
      return {
        contexts: [],
        notFoundSourceIds: [params.account.id],
      }
    }
    return {
      contexts: [
        {
          account: params.account,
          pricing,
          sourceIdentity: createAccountModelListSourceIdentity(
            params.account.id,
          ),
        },
      ],
    }
  }

  if (
    readiness.route ===
    MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog
  ) {
    const { contexts, failures, notFoundSourceIds } =
      await collectRuntimeKeyCatalogs(
        params.account,
        params.abortSignal,
        params,
      )
    return modelSourceResult(contexts, failures, notFoundSourceIds)
  }

  if (readiness.route !== MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog) {
    throw createUnsupportedModelPricingError()
  }

  return loadProviderCatalogModel(params, readiness.providerModelCatalog)
}

type ModelSourceFailure = { sourceId: string; error: unknown }

/** Preserve the attempted identities even when no quote survived selection. */
function modelSourceResult(
  contexts: AccountPricingContext[],
  failures: ModelSourceFailure[],
  notFoundSourceIds: string[] = [],
): AccountPricingQueryResult {
  if (!failures.length && !notFoundSourceIds.length) return { contexts }
  return {
    contexts,
    ...(failures.length
      ? {
          partialFailureCount: failures.length,
          partialFailureErrors: failures.map(({ error }) => error),
          failedSourceIds: failures.map(({ sourceId }) => sourceId),
        }
      : {}),
    ...(notFoundSourceIds.length ? { notFoundSourceIds } : {}),
  }
}

/** Only a rejected personalized request triggers a public fallback. */
async function loadProviderCatalogModel(
  params: CatalogModelSelection & {
    account: DisplaySiteData
    abortSignal?: AbortSignal
  },
  capability: ProviderModelCatalogCapability,
): Promise<AccountPricingQueryResult> {
  const { personalized, source } = capability
  const failures: ModelSourceFailure[] = []
  const publicIdentity = createProviderCatalogModelListSourceIdentity({
    sourceId: source.id,
    provider: source.provider,
    providerName: source.displayName,
  })
  const loadProvider = async () => {
    if (personalized && params.account.token.trim()) {
      const sourceIdentity = createPersonalizedCatalogModelListSourceIdentity(
        params.account.id,
      )
      sourceId = sourceIdentity.id
      const request = {
        accountId: params.account.id,
        userId: params.account.userId,
        credential: params.account.token,
        abortSignal: params.abortSignal,
      }
      try {
        const pricing = personalized.fetchPricingForModel
          ? await personalized.fetchPricingForModel(request, params.modelId)
          : await personalized.fetchPricing(request)
        return { pricing, sourceIdentity }
      } catch (error) {
        if (isAbortError(error, params.abortSignal)) throw error
        failures.push({ sourceId: sourceIdentity.id, error })
      }
    }

    sourceId = publicIdentity.id
    const request = { abortSignal: params.abortSignal }
    const pricing = capability.fetchPricingForModel
      ? await capability.fetchPricingForModel(request, params.modelId)
      : await capability.fetchPricing(request)
    return { pricing, sourceIdentity: publicIdentity }
  }

  // A public request can reject before returning a response. Once a request
  // resolves, validation and model selection belong to that response alone.
  let sourceId = publicIdentity.id
  try {
    const { pricing, sourceIdentity } = await loadProvider()
    sourceId = sourceIdentity.id
    throwIfCatalogLoadAborted(params.abortSignal)
    if (!isValidProviderModelCatalogPricing(pricing, source.provider)) {
      throw createInvalidFormatError()
    }
    const selected = selectCatalogModel(pricing, params)
    if (!selected) return modelSourceResult([], failures, [sourceIdentity.id])
    return modelSourceResult(
      [{ account: params.account, pricing: selected, sourceIdentity }],
      failures,
    )
  } catch (error) {
    if (isAbortError(error, params.abortSignal)) throw error
    failures.push({ sourceId, error })
    return modelSourceResult([], failures)
  }
}

export interface AccountPricingContext {
  account: DisplaySiteData
  pricing: ModelCatalogSnapshot
  sourceIdentity?: ModelListSourceIdentity
}

interface AccountPricingQueryResult {
  contexts: AccountPricingContext[]
  partialFailureCount?: number
  partialFailureErrors?: unknown[]
  failedSourceIds?: string[]
  notFoundSourceIds?: string[]
}

const MODEL_PRICING_UNSUPPORTED_ERROR = "model_pricing_unsupported"

const createUnsupportedModelPricingError = () => {
  const error = new Error(MODEL_PRICING_UNSUPPORTED_ERROR)
  ;(error as { code?: string }).code =
    MODEL_LIST_DATA_ERROR_CODES.UNSUPPORTED_SOURCE
  return error
}

export const isUnsupportedModelPricingError = (error: unknown) =>
  error instanceof Error &&
  (error.message === MODEL_PRICING_UNSUPPORTED_ERROR ||
    (error as { code?: string }).code ===
      MODEL_LIST_DATA_ERROR_CODES.UNSUPPORTED_SOURCE)

/** Builds the persisted pricing-cache key from non-secret account fields. */
export function createModelPricingCacheKey(
  account: Pick<
    DisplaySiteData,
    "id" | "baseUrl" | "userId" | "siteType" | "authType"
  >,
) {
  const revision = getSiteTypeCapabilities(account.siteType).account
    ?.modelPricing?.cacheVersion
  return [
    account.id,
    account.baseUrl,
    account.userId,
    account.siteType,
    account.authType,
    ...(revision ? [revision] : []),
  ].join("|")
}

/** Builds the provider-wide cache key independently of any saved account. */
export function createProviderModelCatalogCacheKey(sourceId: string) {
  return `provider-catalog|${sourceId}`
}

/** Maps provider schema failures into Model List's stable format classification. */
function normalizeProviderModelCatalogError(error: unknown) {
  const code = (error as { code?: string } | null | undefined)?.code
  return code === API_ERROR_CODES.JSON_PARSE_ERROR
    ? createInvalidFormatError()
    : error
}

/** Classifies personalized catalog failures for stable user-facing recovery. */
function getPersonalizedCatalogFailureCategory(
  error: unknown,
): ModelCatalogFailureCategory {
  if (error instanceof TypeError) {
    return MODEL_CATALOG_FAILURE_CATEGORIES.NETWORK
  }

  const code = (error as { code?: string } | null | undefined)?.code
  switch (code) {
    case API_ERROR_CODES.HTTP_401:
    case API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH:
      return MODEL_CATALOG_FAILURE_CATEGORIES.AUTH
    case API_ERROR_CODES.HTTP_403:
      return MODEL_CATALOG_FAILURE_CATEGORIES.PERMISSION
    case API_ERROR_CODES.JSON_PARSE_ERROR:
    case API_ERROR_CODES.CONTENT_TYPE_MISMATCH:
    case MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT:
      return MODEL_CATALOG_FAILURE_CATEGORIES.INVALID_RESPONSE
    case API_ERROR_CODES.HTTP_429:
      return MODEL_CATALOG_FAILURE_CATEGORIES.RATE_LIMIT
    case API_ERROR_CODES.NETWORK_ERROR:
      return MODEL_CATALOG_FAILURE_CATEGORIES.NETWORK
    default:
      return MODEL_CATALOG_FAILURE_CATEGORIES.UPSTREAM
  }
}

/** Loads one provider-wide catalog without persisting incomplete failures. */
async function loadProviderModelCatalogPricing(params: {
  capability: ProviderModelCatalogCapability
  abortSignal?: AbortSignal
}): Promise<{ pricing: ModelCatalogSnapshot; cacheHit: boolean }> {
  const { capability, abortSignal } = params
  const cacheKey = createProviderModelCatalogCacheKey(capability.source.id)
  const cached = await modelPricingCache.get(
    cacheKey,
    capability.source.cacheTtlMs,
  )
  throwIfCatalogLoadAborted(abortSignal)
  if (
    cached &&
    isValidProviderModelCatalogPricing(cached, capability.source.provider)
  ) {
    if (
      import.meta.env.MODE === "development" ||
      import.meta.env.MODE === "test"
    )
      notePricingCacheHit(capability.source.provider)
    return { pricing: cached, cacheHit: true }
  }
  if (cached) await modelPricingCache.invalidate(cacheKey)
  throwIfCatalogLoadAborted(abortSignal)

  let pricing: ModelCatalogSnapshot
  try {
    pricing = await capability.fetchPricing({
      abortSignal,
    })
  } catch (error) {
    throw normalizeProviderModelCatalogError(error)
  }

  throwIfCatalogLoadAborted(abortSignal)
  if (
    !isValidProviderModelCatalogPricing(pricing, capability.source.provider)
  ) {
    throw createInvalidFormatError()
  }

  await modelPricingCache.set(cacheKey, pricing, abortSignal)
  throwIfCatalogLoadAborted(abortSignal)
  return { pricing, cacheHit: false }
}

interface PersonalizedProviderModelCatalogLoadResult {
  pricing: ModelCatalogSnapshot
  cacheHit: boolean
  personalizedFailure?: {
    category: ModelCatalogFailureCategory
    error: unknown
  }
}

const providerCatalogFallbackLoads = new WeakMap<
  object,
  Map<string, Promise<{ pricing: ModelCatalogSnapshot; cacheHit: boolean }>>
>()

/** Preserves each account query's cancellation boundary around shared loads. */
function throwIfCatalogLoadAborted(abortSignal?: AbortSignal) {
  if (abortSignal?.aborted) {
    throw abortSignal.reason ?? new DOMException("Aborted", "AbortError")
  }
}

/** Shares one credential-free provider fallback request across account queries. */
async function loadSharedProviderModelCatalogFallback(params: {
  loadScope: object
  capability: ProviderModelCatalogCapability
  abortSignal?: AbortSignal
}) {
  throwIfCatalogLoadAborted(params.abortSignal)
  const sourceId = params.capability.source.id
  let loadScopeLoads = providerCatalogFallbackLoads.get(params.loadScope)
  if (!loadScopeLoads) {
    loadScopeLoads = new Map()
    providerCatalogFallbackLoads.set(params.loadScope, loadScopeLoads)
  }
  let load = loadScopeLoads.get(sourceId)

  if (!load) {
    // A caller cancellation must not abort the shared public request for
    // other accounts; each waiter still observes its own abort signal.
    const pendingLoad = loadProviderModelCatalogPricing({
      capability: params.capability,
    }).finally(() => {
      if (loadScopeLoads.get(sourceId) === pendingLoad) {
        loadScopeLoads.delete(sourceId)
        if (loadScopeLoads.size === 0) {
          providerCatalogFallbackLoads.delete(params.loadScope)
        }
      }
    })
    load = pendingLoad
    loadScopeLoads.set(sourceId, load)
  }

  const result = await load
  throwIfCatalogLoadAborted(params.abortSignal)
  return result
}

/** Owns personalized validation, failure classification, and public fallback. */
async function loadPersonalizedProviderModelCatalogPricing(params: {
  loadScope: object
  capability: ProviderModelCatalogCapability
  personalized: NonNullable<ProviderModelCatalogCapability["personalized"]>
  account: DisplaySiteData
  abortSignal?: AbortSignal
}): Promise<PersonalizedProviderModelCatalogLoadResult> {
  if (!hasPersonalizedModelCatalogCredential(params.account)) {
    return loadSharedProviderModelCatalogFallback({
      loadScope: params.loadScope,
      capability: params.capability,
      abortSignal: params.abortSignal,
    })
  }

  return loadCatalogWithPublicFallback({
    provider: params.capability.source.provider,
    abortSignal: params.abortSignal,
    personalized: () =>
      params.personalized.fetchPricing({
        accountId: params.account.id,
        userId: params.account.userId,
        credential: params.account.token,
        abortSignal: params.abortSignal,
      }),
    publicCatalog: () =>
      loadSharedProviderModelCatalogFallback({
        loadScope: params.loadScope,
        capability: params.capability,
        abortSignal: params.abortSignal,
      }),
  })
}

/** Keep failure classification and scope evidence independent of transport and cache. */
export async function loadCatalogWithPublicFallback(params: {
  provider: ProviderModelCatalogCapability["source"]["provider"]
  abortSignal?: AbortSignal
  personalized: () => Promise<ModelCatalogSnapshot>
  publicCatalog: () => Promise<{
    pricing: ModelCatalogSnapshot
    cacheHit: boolean
  }>
}): Promise<PersonalizedProviderModelCatalogLoadResult> {
  try {
    const pricing = await params.personalized()
    if (!isValidProviderModelCatalogPricing(pricing, params.provider)) {
      throw createInvalidFormatError()
    }
    return { pricing, cacheHit: false }
  } catch (error) {
    if (isAbortError(error, params.abortSignal)) throw error

    const category = getPersonalizedCatalogFailureCategory(error)
    const { pricing, cacheHit } = await params.publicCatalog()
    if (!pricing.model_list_source) {
      throw createInvalidFormatError()
    }

    return {
      cacheHit,
      personalizedFailure: { category, error },
      pricing: {
        ...pricing,
        model_list_source: {
          ...pricing.model_list_source,
          catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
          catalogFallback: {
            from: MODEL_CATALOG_SCOPES.PERSONALIZED,
            failureCategory: category,
          },
        },
      },
    }
  }
}

/** Native inventories may omit secrets; resolve a selectable active key on load. */
const isUsableCatalogRuntimeKey = (runtimeKey: AccountRuntimeKey) =>
  runtimeKey.status === ACCOUNT_RUNTIME_KEY_STATUSES.Active &&
  runtimeKey.capabilities.fetchRuntimeModels !== false &&
  isSelectableAccountRuntimeKey(runtimeKey)

/** Both selected-account and comparison fallback use the originating Model List policy. */
export async function loadAccountCatalogRuntimeKeys(
  account: DisplaySiteData,
  signal?: AbortSignal,
) {
  const keys = await fetchDisplayAccountRuntimeKeys(account, {
    signal,
    protectionBypassExecution: modelListReadExecution,
  })
  return keys.filter(isUsableCatalogRuntimeKey)
}

const RUNTIME_KEY_SCOPED_CATALOG_CONCURRENCY = 4

/** Maps items through async workers while preserving input order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
  abortSignal?: AbortSignal,
) {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workerCount = Math.min(Math.max(concurrency, 1), items.length)

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        throwIfCatalogLoadAborted(abortSignal)
        const currentIndex = nextIndex
        nextIndex += 1
        const item = items[currentIndex]
        if (item === undefined) return
        results[currentIndex] = await mapper(item)
      }
    }),
  )

  return results
}

/** Use the same source ID for a key's quotes and its failed requests. */
function runtimeKeySourceIdentity(
  account: DisplaySiteData,
  runtimeKey: AccountRuntimeKey,
) {
  return createAccountRuntimeKeyModelListSourceIdentity({
    accountId: account.id,
    runtimeKeyId: runtimeKey.id,
    runtimeKeyName: runtimeKey.label,
  })
}

/** Load a selected runtime key and bind its identity before returning any rows. */
export async function loadRuntimeKeyCatalogSource(params: {
  account: DisplaySiteData
  runtimeKey: AccountRuntimeKey
  abortSignal?: AbortSignal
}): Promise<AccountPricingContext> {
  const pricing = await loadAccountRuntimeKeyFallbackPricingResponse(params)
  if (!hasValidCatalogFacts(pricing)) throw createInvalidFormatError()
  return {
    account: params.account,
    pricing,
    sourceIdentity: runtimeKeySourceIdentity(params.account, params.runtimeKey),
  }
}

/** Preserve key order and cancellation. Each caller owns its all-failed policy. */
async function collectRuntimeKeyCatalogs(
  account: DisplaySiteData,
  abortSignal?: AbortSignal,
  selection?: CatalogModelSelection,
) {
  const runtimeKeys = await loadAccountCatalogRuntimeKeys(account, abortSignal)
  throwIfCatalogLoadAborted(abortSignal)
  const results = await mapWithConcurrency(
    runtimeKeys,
    RUNTIME_KEY_SCOPED_CATALOG_CONCURRENCY,
    async (runtimeKey) => {
      try {
        const context = await loadRuntimeKeyCatalogSource({
          account,
          runtimeKey,
          abortSignal,
        })
        const pricing = selection
          ? selectCatalogModel(context.pricing, selection)
          : context.pricing
        if (selection && !pricing) {
          return {
            notFoundSourceId:
              context.sourceIdentity?.id ??
              runtimeKeySourceIdentity(account, runtimeKey).id,
          }
        }
        return {
          context: selection ? { ...context, pricing: pricing! } : context,
        }
      } catch (error) {
        if (isAbortError(error, abortSignal)) throw error
        return {
          failure: {
            error,
            sourceId: runtimeKeySourceIdentity(account, runtimeKey).id,
          },
        }
      }
    },
    abortSignal,
  )
  return {
    contexts: results.flatMap((result) =>
      result.context ? [result.context] : [],
    ),
    failures: results.flatMap(({ failure }) =>
      failure?.error ? [failure] : [],
    ),
    notFoundSourceIds: results.flatMap(({ notFoundSourceId }) =>
      notFoundSourceId ? [notFoundSourceId] : [],
    ),
  }
}

/** Loads runtime-key-scoped catalog fallbacks for every account runtime key in comparison mode. */
async function fetchRuntimeKeyScopedCatalogPricingContexts(
  account: DisplaySiteData,
  abortSignal?: AbortSignal,
): Promise<AccountPricingQueryResult> {
  throwIfCatalogLoadAborted(abortSignal)
  const { contexts, failures } = await collectRuntimeKeyCatalogs(
    account,
    abortSignal,
  )
  const errors = failures.map((failure) => failure.error)

  if (contexts.length === 0) {
    if (errors.length === 0) {
      const code = MODEL_LIST_DATA_ERROR_CODES.NO_AVAILABLE_KEYS
      throw Object.assign(new Error(code), { code })
    }
    // Prefer a request failure, preserving the first parse error otherwise.
    throw (
      errors.find(
        (error) =>
          getModelDataErrorCode(error) !==
          MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT,
      ) ?? errors[0]
    )
  }

  return {
    contexts,
    ...(errors.length > 0 ? { partialFailureCount: errors.length } : {}),
    ...(errors.length > 0 ? { partialFailureErrors: errors } : {}),
  }
}

/** Resolve the account route into source-isolated catalog contexts. */
export async function loadAccountCatalogSource(params: {
  account: DisplaySiteData
  loadScope: object
  abortSignal?: AbortSignal
  pricingObserver?: ApiTransportRequest["fetchObserver"]
  bypassPricingCache?: boolean
  includeRuntimeKeyCatalogs?: boolean
  forSelectedAccount?: boolean
}): Promise<AccountPricingQueryResult & { cacheHit?: boolean }> {
  const { account, abortSignal } = params
  const readiness = resolveModelListAccountSourceReadiness(account)
  if (readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog) {
    const capability = readiness.providerModelCatalog
    const result: PersonalizedProviderModelCatalogLoadResult =
      capability.personalized
        ? await loadPersonalizedProviderModelCatalogPricing({
            ...params,
            capability,
            personalized: capability.personalized,
          })
        : await loadProviderModelCatalogPricing({ capability, abortSignal })
    const failure = result.personalizedFailure
    const source = result.pricing.model_list_source
    const selectedAccountActions = params.forSelectedAccount
      ? capability.selectedAccountActionPolicy
      : undefined
    const sourceIdentity =
      source?.catalogScope === MODEL_CATALOG_SCOPES.PERSONALIZED
        ? createPersonalizedCatalogModelListSourceIdentity(account.id)
        : createProviderCatalogModelListSourceIdentity({
            sourceId: capability.source.id,
            provider: capability.source.provider,
            providerName: capability.source.displayName,
            catalogUrl: capability.source.catalogUrl,
            ...(capability.selectedAccountActionPolicy && {
              hasSelectedAccount: Boolean(selectedAccountActions),
            }),
          })
    const pricing =
      source && selectedAccountActions
        ? {
            ...result.pricing,
            model_list_source: {
              ...source,
              actionPolicy: {
                ...source.actionPolicy,
                ...selectedAccountActions,
              },
            },
          }
        : result.pricing
    return {
      contexts: [{ account, pricing, sourceIdentity }],
      cacheHit: result.cacheHit,
      ...(failure
        ? { partialFailureCount: 1, partialFailureErrors: [failure.error] }
        : {}),
    }
  }
  if (
    params.includeRuntimeKeyCatalogs &&
    readiness.route ===
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog
  ) {
    return fetchRuntimeKeyScopedCatalogPricingContexts(account, abortSignal)
  }
  if (readiness.route !== MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing)
    throw createUnsupportedModelPricingError()
  const result = await loadAccountModelCatalog({
    account,
    capability: readiness.modelPricing,
    abortSignal,
    pricingObserver: params.pricingObserver,
    bypassPricingCache: params.bypassPricingCache,
  })
  return {
    contexts: [
      {
        account,
        pricing: result.pricing,
        sourceIdentity: createAccountModelListSourceIdentity(account.id),
      },
    ],
    cacheHit: result.cacheHit,
  }
}

/** Load profile visibility without inferring account group permissions. */
export async function loadProfileModelCatalog(
  params: Parameters<typeof fetchApiCredentialModelIds>[0],
): Promise<ModelCatalogSnapshot> {
  const catalog = buildApiCredentialProfilePricingResponse(
    await fetchApiCredentialModelIds(params),
  )
  return {
    ...catalog,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
  }
}

type ModelListAccountSourceReadiness = ReturnType<
  typeof resolveModelListAccountSourceReadiness
>

export interface AllAccountsModelLoadTarget {
  id: string
  accounts: DisplaySiteData[]
  account: DisplaySiteData
  readiness: ModelListAccountSourceReadiness
  availability: ReturnType<typeof getModelListAccountSourceAvailability>
}

/** Collapses provider-wide catalogs while retaining each affected account. */
export function createAllAccountsModelLoadTargets(
  accounts: DisplaySiteData[],
): AllAccountsModelLoadTarget[] {
  const targets = new Map<string, AllAccountsModelLoadTarget>()

  for (const account of accounts) {
    const readiness = resolveModelListAccountSourceReadiness(account)
    const id =
      readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog &&
      !readiness.providerModelCatalog.personalized
        ? `provider-catalog:${readiness.providerModelCatalog.source.id}`
        : `account:${account.id}`
    const existing = targets.get(id)

    if (existing) {
      existing.accounts.push(account)
      continue
    }

    targets.set(id, {
      id,
      accounts: [account],
      account,
      readiness,
      availability: getModelListAccountSourceAvailability(account, readiness),
    })
  }

  return Array.from(targets.values())
}
