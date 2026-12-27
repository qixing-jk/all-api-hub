import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_SITE_ADAPTER_FAMILIES } from "~/services/accountSiteDefinitions/contracts"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchAccountData,
  refreshAccount,
} from "~/services/apiService/refable/accountData"
import { fetchRefableInvite } from "~/services/apiService/refable/invite"
import { fetchRefableAnnouncements } from "~/services/apiService/refable/notices"

import { refableAccountBootstrap } from "./accountBootstrap"
import { refableAccountCompletion } from "./accountCompletion"
import { refableKeyResources } from "./keyResources"
import { refableModelPricing } from "./modelPricing"
import { refableUsageHistory } from "./usageHistory"

export const refableCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.REFABLE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Refable,
  site: {
    announcements: {
      fetch: async (request) => fetchRefableAnnouncements(request),
    },
  },
  account: {
    bootstrap: refableAccountBootstrap,
    completion: refableAccountCompletion,
    data: { fetchData: fetchAccountData },
    refresh: { refreshAccount },
    keyResourceManagement: refableKeyResources,
    modelPricing: refableModelPricing,
    inviteLink: {
      fetchInviteLink: async ({ request }) =>
        (await fetchRefableInvite(request)).inviteUrl,
    },
    usageHistory: refableUsageHistory,
  },
}
