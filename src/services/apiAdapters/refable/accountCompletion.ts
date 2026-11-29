import { REFABLE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountCompletionCapability } from "~/services/apiAdapters/contracts/accountCompletion"
import { fetchRefableIdentity } from "~/services/apiService/refable"
import { fetchRefableAccountExchangeRate } from "~/services/apiService/refable/currency"
import { AuthTypeEnum } from "~/types"

/**
 * Detection verified the ambient console session; the saved account keeps
 * Cookie authentication and every later operation mints its own short-lived
 * access token through `withRefableSession`.
 */
export const refableAccountCompletion: AccountCompletionCapability = {
  async complete(request, helpers) {
    const serviceRequest = helpers.createServiceRequest({
      baseUrl: request.url,
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: request.detected.userId,
      },
      context: request.context,
    })
    const user = await fetchRefableIdentity(serviceRequest)
    helpers.captureRecoveryData({
      userId: String(user.id),
      username: user.username,
      authType: AuthTypeEnum.Cookie,
    })
    return {
      userId: String(user.id),
      username: user.username,
      accessToken: "",
      siteName: REFABLE_DISPLAY_NAME,
      exchangeRate: await fetchRefableAccountExchangeRate(serviceRequest),
      authType: AuthTypeEnum.Cookie,
      // The deployment gates its grant behind `features.checkin:false`;
      // bootstrap still probes `/api/checkin/status` per deployment.
      checkIn: helpers.createInitialCheckInConfig({ supported: false }),
    }
  },
}
