import {
  buildAIHubMixPricingResponse,
  getAIHubMixCatalogModelId,
} from "~/services/apiAdapters/aihubmix/models/catalogMapping"
import { createAIHubMixPublicCatalogCache } from "~/services/apiAdapters/aihubmix/models/publicCatalogCache"
import { getAIHubMixPricingSource } from "~/services/apiAdapters/aihubmix/models/websitePricing"
import {
  fetchAIHubMixApiUserModelIds,
  fetchAIHubMixModelCatalog,
  fetchAIHubMixWebsiteModels,
  fetchAIHubMixWebUserModelIds,
} from "~/services/apiService/aihubmix/modelCatalog"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  PRICING_GROUP_MULTIPLIERS,
  PRICING_ISSUE_CODES,
} from "~/services/modelPricing/pricingConstants"
import { isAbortError } from "~/services/verification/aiApiVerification/utils"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("ApiAdapter.AIHubMix.Catalog")

const publicModelCatalog = createAIHubMixPublicCatalogCache(
  fetchAIHubMixModelCatalog,
)
const publicWebsiteModels = createAIHubMixPublicCatalogCache(
  fetchAIHubMixWebsiteModels,
)

/** Clear public snapshots once before a manual single/all-account refresh. */
export function invalidateAIHubMixPublicCatalogs(): void {
  publicModelCatalog.invalidate()
  publicWebsiteModels.invalidate()
}

interface UserCatalogRequests {
  api: () => Promise<string[]>
  web: () => Promise<string[]>
  abortSignal?: AbortSignal
  warn?: (message: string, error: unknown) => void
}

/** Bind both authenticated requests to the same account and cancellation signal. */
function userCatalogRequests(request: ApiServiceRequest): UserCatalogRequests {
  return {
    api: () => fetchAIHubMixApiUserModelIds(request),
    web: () => fetchAIHubMixWebUserModelIds(request),
    abortSignal: request.abortSignal,
    warn: (message, error) => logger.warn(message, error),
  }
}

const fetchAIHubMixUserScopedModelIds = async (
  requests: UserCatalogRequests,
): Promise<string[] | null> => {
  try {
    return await requests.api()
  } catch (error) {
    if (isAbortError(error, requests.abortSignal)) throw error
    requests.warn?.(
      "Failed to fetch AIHubMix API user available models; trying web available models",
      error,
    )
  }

  try {
    return await requests.web()
  } catch (error) {
    if (isAbortError(error, requests.abortSignal)) throw error
    requests.warn?.(
      "Failed to fetch AIHubMix web available models; using catalog fallback",
      error,
    )
    return null
  }
}

/** Resolve account scope and public enrichment independently of transport and caches. */
export async function loadAIHubMixPricing(
  requests: UserCatalogRequests & {
    catalog: typeof publicModelCatalog.get
    website: typeof publicWebsiteModels.get
  },
): Promise<ModelCatalogSnapshot> {
  const [catalog, userScopedModelIds, websiteModels] = await Promise.all([
    requests.catalog(),
    fetchAIHubMixUserScopedModelIds(requests),
    requests.website().catch(() => undefined),
  ])

  const response = buildAIHubMixPricingResponse({
    catalog,
    userScopedModelIds,
    websiteModels: websiteModels ?? new Map(),
  })
  if (!websiteModels) {
    // Transport failure is distinct from an unsupported published rule. Preserve
    // source prices for inspection without certifying an incomplete catalog.
    for (const model of response.data) {
      model.pricingPlan = {
        rates: {},
        rules: [],
        groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
        ...model.pricingPlan,
        source: {
          ...getAIHubMixPricingSource(model.model_name),
          ...model.pricingPlan?.source,
          rulesUnavailable: true,
        },
        issues: [{ code: PRICING_ISSUE_CODES.SOURCE_UNAVAILABLE }],
      }
    }
  }
  return response
}

/**
 * Fetch AIHubMix model pricing from the complete catalog and current user scope.
 */
export async function fetchModelPricing(
  request: ApiServiceRequest,
): Promise<ModelCatalogSnapshot> {
  return runAbortableTask(
    () =>
      loadAIHubMixPricing({
        ...userCatalogRequests(request),
        catalog: publicModelCatalog.get,
        website: publicWebsiteModels.get,
      }),
    { signals: [request.abortSignal] },
  )
}

/**
 * Fetch AIHubMix model ids available to the current account.
 */
export async function fetchAccountAvailableModels(
  request: ApiServiceRequest,
): Promise<string[]> {
  return runAbortableTask(
    async () => {
      const userScopedModelIds = await fetchAIHubMixUserScopedModelIds(
        userCatalogRequests(request),
      )
      if (userScopedModelIds !== null) {
        return userScopedModelIds
      }

      return fetchAllModels(request)
    },
    { signals: [request.abortSignal] },
  )
}

/**
 * Fetch all AIHubMix model ids when a caller needs the global model catalog.
 */
export async function fetchAllModels(
  request: ApiServiceRequest,
): Promise<string[]> {
  return runAbortableTask(
    async () => {
      const catalog = await publicModelCatalog.get()
      return Array.from(
        new Set(catalog.map(getAIHubMixCatalogModelId).filter(Boolean)),
      )
    },
    { signals: [request.abortSignal] },
  )
}
