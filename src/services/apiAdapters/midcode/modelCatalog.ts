import { SITE_TYPES } from "~/constants/siteType"
import { resolveAccountSitePricingUrl } from "~/services/accounts/accountSiteProfile/urls"
import {
  MIDCODE_DISPLAY_NAME,
  MIDCODE_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import {
  MIDCODE_ENDPOINTS,
  resolveMidcodeBearer,
} from "~/services/apiService/midcode/constants"
import { fetchMidcodeIdentity } from "~/services/apiService/midcode/identity"
import { fetchMidcodeObject } from "~/services/apiService/midcode/transport"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { createAccountBoundCatalogActionPolicy } from "~/services/modelList/catalogActionPolicy"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  type ModelCatalogScope,
} from "~/services/modelList/pricingModel"
import type { ProviderModelCatalogModel } from "~/services/modelList/providerCatalogAdmission"
import { AuthTypeEnum } from "~/types"

import { parseMidcodeChannelCatalog } from "./modelCatalogProjection"

const MIDCODE_MODEL_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000
/** The account-scoped catalog follows the account's groups and discounts. */
const MIDCODE_PERSONALIZED_CACHE_TTL_MS = 5 * 60 * 1000

/** Decorates normalized rows with the catalog's scope and action policy. */
export function createMidcodeCatalogResponse(
  rows: ProviderModelCatalogModel[],
  catalogScope: ModelCatalogScope,
) {
  const sourceUrl = resolveAccountSitePricingUrl({
    siteType: SITE_TYPES.MIDCODE,
    baseUrl: MIDCODE_WEB_ORIGIN,
  })
  return {
    data: rows.map((row) => ({
      ...row,
      ...(row.pricingPlan
        ? {
            pricingPlan: {
              ...row.pricingPlan,
              source: { ...row.pricingPlan.source, url: sourceUrl },
            },
          }
        : {}),
      price_metadata: { ...row.price_metadata, source_url: sourceUrl },
    })),
    groupRatios: {},
    success: true as const,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.MIDCODE,
      catalogScope,
      supportsRuntimeModelList: false as const,
      // Recognized native formats participate in the shared pricing workflow.
      supportsPricing: true as const,
      actionPolicy: createAccountBoundCatalogActionPolicy({
        hasAccountContext: catalogScope === MODEL_CATALOG_SCOPES.PERSONALIZED,
      }),
    },
  }
}

/**
 * MidCode exposes its channel catalog in two scopes: the anonymous public
 * projection used as the provider-wide fallback, and the account's own
 * `/api/user/channels`, whose rows and rendered group prices depend on the
 * signed-in account. Both use the same strict native price formatter parser.
 */
export const midcodeProviderModelCatalog: ProviderModelCatalogCapability = {
  source: {
    id: "midcode-channels-v2",
    provider: SITE_TYPES.MIDCODE,
    displayName: MIDCODE_DISPLAY_NAME,
    cacheTtlMs: MIDCODE_MODEL_CATALOG_CACHE_TTL_MS,
  },
  async fetchPricing(request) {
    const endpoint = MIDCODE_ENDPOINTS.PublicChannels
    const response = await fetchApiResponse<unknown>(
      {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: MIDCODE_WEB_ORIGIN,
        auth: { authType: AuthTypeEnum.None },
        abortSignal: request.abortSignal,
      },
      {
        endpoint,
        options: { method: "GET", cache: "no-store" },
        currentTabTransport: "disabled",
      },
    )
    if (!response.ok)
      throw new ApiError(
        `MidCode public catalog request failed: ${response.status}`,
        response.status,
        endpoint,
        response.status === 429
          ? API_ERROR_CODES.HTTP_429
          : API_ERROR_CODES.HTTP_OTHER,
      )
    return createMidcodeCatalogResponse(
      parseMidcodeChannelCatalog(response.body, endpoint),
      MODEL_CATALOG_SCOPES.PROVIDER,
    )
  },
  personalized: {
    cacheTtlMs: MIDCODE_PERSONALIZED_CACHE_TTL_MS,
    async fetchPricing(request) {
      const endpoint = MIDCODE_ENDPOINTS.Channels
      const credential = resolveMidcodeBearer(request.credential)
      if (!credential)
        throw new ApiError(
          "MidCode account credential is required for the catalog",
          undefined,
          endpoint,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      const accountRequest: ApiServiceRequest = {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: MIDCODE_WEB_ORIGIN,
        accountId: request.accountId,
        abortSignal: request.abortSignal,
        auth: {
          authType: AuthTypeEnum.AccessToken,
          accessToken: request.credential,
          userId: request.userId,
        },
      }
      await fetchMidcodeIdentity(accountRequest)
      const body = await fetchMidcodeObject(accountRequest, endpoint)
      return createMidcodeCatalogResponse(
        parseMidcodeChannelCatalog(body, endpoint),
        MODEL_CATALOG_SCOPES.PERSONALIZED,
      )
    },
  },
}
