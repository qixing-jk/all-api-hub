import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { ACCOUNT_SITE_ADAPTER_FAMILIES } from "~/services/accountSiteDefinitions/contracts"
import { BANANAROUTER_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import { fetchAccountData } from "~/services/apiService/bananarouter"
import { fetchBananaRouterUserInfo } from "~/services/apiService/bananarouter/identity"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { bananaRouterAnnouncements } from "./announcements"
import { bananaRouterKeyResources } from "./keyResources"
import { bananaRouterModelPricing } from "./modelPricing"

export const bananaRouterCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.BANANAROUTER,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Bananarouter,
  account: {
    announcements: bananaRouterAnnouncements,
    bootstrap: {
      fetchUserInfo: fetchBananaRouterUserInfo,
      // The console bearer is the only credential; it is acquired by the
      // content-session extractor after the user signs in on the site, and
      // there is no programmatic token-issuing endpoint.
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "BananaRouter credentials are acquired through the console sign-in",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: BANANAROUTER_DISPLAY_NAME,
        checkInSupported: false,
      }),
      fetchCheckInSupport: async () => false,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.BANANAROUTER },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        // The console JWT is the only credential and every account route needs
        // it as a Bearer header, so verification must carry the detected or
        // already-saved token rather than relying on the browser session.
        const accessToken =
          helpers.trimString(request.detected.accessToken) ||
          helpers.trimString(request.existingAccessToken)
        if (!accessToken)
          throw helpers.createCompletionError(
            AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
            new Error("BananaRouter console token missing"),
          )
        const user = await fetchBananaRouterUserInfo(
          helpers.createServiceRequest({
            baseUrl: request.url,
            auth: {
              authType: AuthTypeEnum.AccessToken,
              userId: request.detected.userId,
              accessToken,
            },
            context: request.context,
          }),
        )
        helpers.captureRecoveryData({
          userId: user.id,
          username: user.username,
          accessToken,
          authType: AuthTypeEnum.AccessToken,
        })
        return {
          userId: user.id,
          username: user.username,
          accessToken,
          siteName: BANANAROUTER_DISPLAY_NAME,
          // The console states every amount in CNY, so the account anchors its
          // display rate at the shared default; the user can still correct it.
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.AccessToken,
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
    keyResourceManagement: bananaRouterKeyResources,
    modelPricing: bananaRouterModelPricing,
  },
}
