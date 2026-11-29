import { SITE_TYPES } from "~/constants/siteType"
import { REFABLE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { resolveStaticAccountRoutePath } from "~/services/apiAdapters/accountRoutes"
import type { AccountBootstrapCapability } from "~/services/apiAdapters/contracts/accountBootstrap"
import { fetchRefableUserInfo } from "~/services/apiService/refable"
import { fetchRefableCheckInSupport } from "~/services/apiService/refable/checkin"
import { fetchRefableAccountExchangeRate } from "~/services/apiService/refable/currency"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"

export const refableAccountBootstrap: AccountBootstrapCapability = {
  fetchUserInfo: fetchRefableUserInfo,
  getOrCreateAccessToken: async () => {
    // The console's single-use refresh token lives in an HttpOnly cookie the
    // website also consumes; the extension mints access tokens per operation
    // (see `withRefableSession`) and must never persist or rotate them.
    throw new ApiError(
      "Refable requires console Cookie authentication",
      undefined,
      undefined,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  },
  loadBootstrapFacts: async (request) => ({
    displayName: REFABLE_DISPLAY_NAME,
    defaultExchangeRate: await fetchRefableAccountExchangeRate(request),
  }),
  // Per-deployment support: `features.checkin` is false on the live deployment
  // and `/api/checkin/status` answers `enabled:false`.
  fetchCheckInSupport: async (request) => fetchRefableCheckInSupport(request),
  resolveRoutePath: async (target, route) =>
    resolveStaticAccountRoutePath(
      { ...target, siteType: SITE_TYPES.REFABLE },
      route,
    ),
}
