import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { trustedRouterAccountBootstrap } from "~/services/apiAdapters/trustedrouter/account/accountBootstrap"
import { trustedRouterAccountCompletion } from "~/services/apiAdapters/trustedrouter/account/accountCompletion"
import { trustedRouterAccountData } from "~/services/apiAdapters/trustedrouter/account/accountData"
import { trustedRouterAccountPersistence } from "~/services/apiAdapters/trustedrouter/account/accountPersistence"
import { trustedRouterAccountRefresh } from "~/services/apiAdapters/trustedrouter/account/accountRefresh"
import { trustedRouterAccountKeyResources } from "~/services/apiAdapters/trustedrouter/keys/accountKeyResource"
import { trustedRouterProviderModelCatalog } from "~/services/apiAdapters/trustedrouter/models/providerModelCatalog"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { t } from "~/utils/i18n/core"

import type { SiteTypeCapabilities } from "../contracts/siteTypeCapabilities"

export const trustedRouterCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.TRUSTED_ROUTER,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.TrustedRouter,
  account: {
    data: trustedRouterAccountData,
    bootstrap: trustedRouterAccountBootstrap,
    completion: trustedRouterAccountCompletion,
    persistence: trustedRouterAccountPersistence,
    keyResourceManagement: trustedRouterAccountKeyResources,
    refresh: trustedRouterAccountRefresh,
    providerModelCatalog: trustedRouterProviderModelCatalog,
    usageHistory: {
      // Request logs are not adapted; never use New API's fallback.
      fetchPage: async () => {
        throw new ApiError(
          t("usageAnalytics:status.states.unsupported"),
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
    },
  },
}
