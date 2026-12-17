import { SITE_TYPES } from "~/constants/siteType"
import type { CompatibleAccountVariant } from "~/services/apiAdapters/compatibleAccountVariantContract"
import { normalizeQulinkModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/qulinkModelPricing"
import { fetchUserInfo } from "~/services/apiService/newApiFamily/default/accountBootstrap"
import { defaultModelPricingImplementation } from "~/services/apiService/newApiFamily/default/modelPricing"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

const siteInfo = (request: ApiServiceRequest) =>
  newApiFamilyRequests.data<{ name?: string; announcement?: string }>(request, {
    endpoint: "/api/dist/site/info",
  })

export const qulinkVariant: CompatibleAccountVariant = {
  credentials: {
    // Qulink has no verified issuance contract. Leave missing tokens for manual entry.
    getOrCreateAccessToken: (request, options) =>
      fetchUserInfo(request, options?.expectedUserId),
  },
  bootstrap: {
    fetchSiteStatus: async (request) => ({
      system_name: (await siteInfo(request)).name,
    }),
  },
  notice: {
    fetch: async (request) =>
      (await siteInfo(request)).announcement?.trim() || null,
  },
  pricing: async (request) =>
    normalizeQulinkModelPricingResponse(
      await defaultModelPricingImplementation.fetchModelPricing({
        ...request,
        siteType: SITE_TYPES.QULINK,
      }),
      Boolean(request.accountId?.trim()),
    ),
}
