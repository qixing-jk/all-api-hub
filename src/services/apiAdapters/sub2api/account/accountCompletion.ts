import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { AccountCompletionCapability } from "~/services/apiAdapters/contracts/accountCompletion"
import { sub2ApiAccountBootstrap } from "~/services/apiAdapters/sub2api/account/accountBootstrap"
import { AuthTypeEnum } from "~/types"

export const sub2ApiAccountCompletion: AccountCompletionCapability = {
  async complete(request, helpers) {
    const { url, requestedAuthType, detected, context } = request
    const detectedAccessToken = helpers.trimString(detected.accessToken)

    if (
      getSub2ApiBrowserSessionPolicy({ url, authType: requestedAuthType })
        ?.browserOwnedCookieSession
    ) {
      let bootstrapFacts
      try {
        bootstrapFacts = await sub2ApiAccountBootstrap.loadBootstrapFacts(
          helpers.createServiceRequest({
            baseUrl: url,
            context,
            auth: {
              authType: AuthTypeEnum.Cookie,
              userId: detected.userId,
            },
          }),
        )
      } catch (error) {
        throw helpers.createCompletionError(
          AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed,
          error,
        )
      }

      const exchangeRate =
        bootstrapFacts?.defaultExchangeRate ?? DEFAULT_USD_TO_CNY_RATE
      helpers.captureRecoveryData({
        exchangeRate,
        authType: AuthTypeEnum.Cookie,
      })
      const siteName = await helpers.fetchSiteName(bootstrapFacts)
      helpers.captureRecoveryData({ siteName })

      return {
        username: helpers.trimString(detected.user?.username),
        siteName,
        accessToken: "",
        userId: detected.userId.toString(),
        exchangeRate,
        authType: AuthTypeEnum.Cookie,
        checkIn: helpers.createInitialCheckInConfig({
          supported: false,
        }),
      }
    }

    const accessToken = detectedAccessToken
    if (!accessToken) {
      throw helpers.createCompletionError(
        AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
        new Error("access token missing"),
      )
    }

    let bootstrapFacts
    try {
      bootstrapFacts = await sub2ApiAccountBootstrap.loadBootstrapFacts(
        helpers.createServiceRequest({
          baseUrl: url,
          context,
          auth: {
            authType: AuthTypeEnum.AccessToken,
          },
        }),
      )
    } catch (error) {
      throw helpers.createCompletionError(
        AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed,
        error,
      )
    }

    const exchangeRate =
      bootstrapFacts?.defaultExchangeRate ?? DEFAULT_USD_TO_CNY_RATE
    helpers.captureRecoveryData({ exchangeRate })
    const siteName = await helpers.fetchSiteName(bootstrapFacts)
    helpers.captureRecoveryData({ siteName })

    return {
      username: helpers.trimString(detected.user?.username),
      siteName,
      accessToken,
      userId: detected.userId.toString(),
      exchangeRate,
      authType: AuthTypeEnum.AccessToken,
      checkIn: helpers.createInitialCheckInConfig({
        supported: false,
      }),
      ...(detected.sub2apiWebsiteSessionBound === true
        ? { sub2apiWebsiteSessionBound: true as const }
        : {}),
      ...(detected.sub2apiAuth ? { sub2apiAuth: detected.sub2apiAuth } : {}),
    }
  },
}
