import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import type { AccountSiteType } from "~/constants/siteType"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum } from "~/types"

import { resolveStaticAccountRoutePath } from "./accountRoutes"
import type { AccountBootstrapCapability } from "./contracts/accountBootstrap"
import type { AccountSiteCapabilities } from "./contracts/siteTypeCapabilities"

/** Fixed console routes, verified Cookie identity and no token issuance. */
export function cookieAccountOnboarding(
  siteType: AccountSiteType,
  displayName: string,
  fetchUserInfo: AccountBootstrapCapability["fetchUserInfo"],
  { checkInSupported = false } = {},
): Required<Pick<AccountSiteCapabilities, "bootstrap" | "completion">> {
  return {
    bootstrap: {
      fetchUserInfo,
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          `${displayName} requires console Cookie authentication`,
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName,
        checkInSupported,
      }),
      fetchCheckInSupport: async () => checkInSupported,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath({ ...target, siteType }, route),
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
          userId: user.id,
          username: user.username,
          authType: AuthTypeEnum.Cookie,
        })
        return {
          userId: user.id,
          username: user.username,
          accessToken: "",
          siteName: displayName,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.Cookie,
          checkIn: helpers.createInitialCheckInConfig({
            supported: checkInSupported,
          }),
        }
      },
    },
  }
}
