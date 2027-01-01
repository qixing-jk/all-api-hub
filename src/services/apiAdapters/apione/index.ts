import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { APIONE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchAccountData,
  fetchApioneUserInfo,
} from "~/services/apiService/apione"
import {
  fetchAnnouncements,
  fetchInviteLink,
} from "~/services/apiService/apione/surfaces"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { apioneKeyResources } from "./keyResources"
import { apioneModelPricing } from "./modelCatalog"

export const apioneCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.APIONE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Apione,
  site: { announcements: { fetch: fetchAnnouncements } },
  account: {
    inviteLink: { fetchInviteLink },
    modelPricing: apioneModelPricing,
    verifyCatalogModelsIndividually: true,
    keyResourceManagement: apioneKeyResources,
    usageHistory: {
      // No APIONE event history adapter. Never fall through to New API logs.
      fetchPage: async () => {
        throw new ApiError(
          t("usageAnalytics:status.states.unsupported"),
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
    },
    bootstrap: {
      fetchUserInfo: fetchApioneUserInfo,
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "APIONE requires browser sign-in",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: APIONE_DISPLAY_NAME,
        checkInSupported: false,
      }),
      fetchCheckInSupport: async (_request, facts) => facts.checkInSupported,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.APIONE },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const { userId, user } = request.detected
        const identity = {
          userId,
          username: user?.username || userId,
          authType: AuthTypeEnum.Cookie,
        } as const
        helpers.captureRecoveryData(identity)
        return {
          ...identity,
          accessToken: "",
          siteName: APIONE_DISPLAY_NAME,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          checkIn: helpers.createInitialCheckInConfig({ supported: false }),
        }
      },
    },
    data: { fetchData: fetchAccountData },
    refresh: {
      async refreshAccount(request) {
        try {
          return {
            success: true,
            data: await fetchAccountData(request),
            healthStatus: {
              status: SiteHealthStatus.Healthy,
              message: t("account:healthStatus.normal"),
            },
          }
        } catch (error) {
          return { success: false, healthStatus: determineHealthStatus(error) }
        }
      },
    },
  },
}
