import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { NOFXONE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { FINANCIAL_COVERAGE } from "~/services/amounts/financialConstants"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchNofxoneAccountData,
  fetchNofxoneUserInfo,
} from "~/services/apiService/nofxone"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { nofxoneKeyResources } from "./keyResources"

export const nofxoneCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.NOFXONE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone,
  account: {
    bootstrap: {
      fetchUserInfo: fetchNofxoneUserInfo,
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "NofxOne requires console Cookie authentication",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: NOFXONE_DISPLAY_NAME,
        checkInSupported: false,
      }),
      fetchCheckInSupport: async () => false,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.NOFXONE },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const user = await fetchNofxoneUserInfo(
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
          siteName: NOFXONE_DISPLAY_NAME,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.Cookie,
          checkIn: helpers.createInitialCheckInConfig({ supported: false }),
        }
      },
    },
    keyResourceManagement: nofxoneKeyResources,
    data: {
      fetchData: fetchNofxoneAccountData,
    },
    refresh: {
      async refreshAccount(request) {
        try {
          const data = await fetchNofxoneAccountData(request)
          return {
            success: true,
            data,
            // A valid login alone does not confirm that the dashboard recovered.
            canReEnable:
              data.balance?.coverage === FINANCIAL_COVERAGE.Complete ||
              data.usage !== undefined,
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
