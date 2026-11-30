import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import {
  ROUTERPARK_ANNOUNCEMENTS_PATH,
  ROUTERPARK_DISPLAY_NAME,
  ROUTERPARK_LOGIN_PATH,
} from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import { fetchAccountData } from "~/services/apiService/routerpark/accountData"
import { fetchRouterParkUserInfo } from "~/services/apiService/routerpark/identity"
import {
  fetchCheckInState,
  fetchInviteLink,
} from "~/services/apiService/routerpark/surfaces"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

import { routerParkAnnouncements } from "./announcements"
import { routerParkKeyResources } from "./keyResources"
import { routerParkModelCatalog, routerParkModelPricing } from "./modelCatalog"

/** Console page holding the balance, key management and check-in calendar. */
const CONSOLE_SUFFIX = "/console"

export const routerParkCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.ROUTERPARK,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.RouterPark,
  // The announcement list is public, but it is still read through the account
  // request so one origin policy covers every Router Park route.
  site: { announcements: routerParkAnnouncements },
  account: {
    bootstrap: {
      // Every account page is `/user/<uuid>…`; the saved identity supplies it.
      dynamicRoutes: ["usage", "checkIn", "adminCredentials"],
      fetchUserInfo: fetchRouterParkUserInfo,
      // The console session is NextAuth's own HttpOnly Cookie; no token can
      // be minted for it from the background.
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "Router Park requires console Cookie authentication",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      // Static facts only: the live identity check happens during completion.
      loadBootstrapFacts: async () => ({
        displayName: ROUTERPARK_DISPLAY_NAME,
        // `/api/user/check-in` exposes the deployment's own gate for this account.
        checkInSupported: true,
      }),
      async fetchCheckInSupport(request) {
        // A captcha on the claim does not disable check-in; only the account's
        // own status can report the deployment's state.
        if (request.auth.authType !== AuthTypeEnum.Cookie) return undefined
        try {
          await fetchCheckInState(request)
          return true
        } catch {
          // An auth failure is the caller's error to classify; support stays
          // unknown rather than being reported as a disabled grant.
          return undefined
        }
      },
      resolveRoutePath: async (target, route) => {
        switch (route) {
          case "login":
            return ROUTERPARK_LOGIN_PATH
          case "siteAnnouncements":
            return ROUTERPARK_ANNOUNCEMENTS_PATH
          case "usage":
          case "checkIn":
          case "adminCredentials": {
            const userId =
              typeof target.userId === "string" ? target.userId.trim() : ""
            return userId ? `/user/${userId}${CONSOLE_SUFFIX}` : null
          }
          default:
            return null
        }
      },
    },
    completion: {
      async complete(request, helpers) {
        const user = await fetchRouterParkUserInfo(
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
          userId: user.id,
          username: user.username,
          authType: AuthTypeEnum.Cookie,
        })
        return {
          userId: user.id,
          username: user.username,
          accessToken: "",
          siteName: ROUTERPARK_DISPLAY_NAME,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.Cookie,
          checkIn: helpers.createInitialCheckInConfig({
            supported: true,
            // The console's page token and captcha answer are both readable by
            // the extension, so a new account can start claiming automatically.
            automaticExecutionEnabled: true,
          }),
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
    keyResourceManagement: routerParkKeyResources,
    modelCatalog: routerParkModelCatalog,
    modelPricing: routerParkModelPricing,
    inviteLink: {
      fetchInviteLink: ({ request }) => fetchInviteLink(request),
    },
  },
}
