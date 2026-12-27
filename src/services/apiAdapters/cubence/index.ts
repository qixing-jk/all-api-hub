import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchAccountData,
  fetchInviteLink,
  refreshAccount,
} from "~/services/apiService/cubence"
import { fetchAnnouncements } from "~/services/apiService/cubence/announcements"
import { fetchUserInfo } from "~/services/apiService/cubence/identity"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum } from "~/types"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { cubenceKeyResources } from "./keyResources"
import { cubenceModelCatalog, cubenceModelPricing } from "./modelCatalog"

export const cubenceCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.CUBENCE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Cubence,
  site: { announcements: { fetch: fetchAnnouncements } },
  account: {
    bootstrap: {
      fetchUserInfo,
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "Cubence requires cookie authentication",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: "Cubence",
        checkInSupported: false,
      }),
      fetchCheckInSupport: async () => false,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.CUBENCE },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const user = await fetchUserInfo(
          helpers.createServiceRequest({
            baseUrl: request.url,
            auth: {
              authType: request.requestedAuthType,
              userId: request.detected.userId,
            },
            context: request.context,
          }),
        )
        helpers.captureRecoveryData({
          userId: String(user.id),
          username: user.username,
          authType: AuthTypeEnum.Cookie,
        })
        return {
          userId: user.id,
          username: user.username,
          accessToken: "",
          siteName: "Cubence",
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.Cookie,
          checkIn: helpers.createInitialCheckInConfig({ supported: false }),
        }
      },
    },
    data: { fetchData: fetchAccountData },
    refresh: { refreshAccount },
    keyResourceManagement: cubenceKeyResources,
    modelCatalog: cubenceModelCatalog,
    modelPricing: cubenceModelPricing,
    inviteLink: { fetchInviteLink: ({ request }) => fetchInviteLink(request) },
  },
}
