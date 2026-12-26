import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { NOFXONE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchNofxoneAccountData,
  fetchNofxoneUserInfo,
  refreshAccount,
} from "~/services/apiService/nofxone"

import { cookieAccountOnboarding } from "../cookieAccountOnboarding"
import { nofxoneKeyResources } from "./keyResources"

export const nofxoneCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.NOFXONE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone,
  account: {
    ...cookieAccountOnboarding(
      SITE_TYPES.NOFXONE,
      NOFXONE_DISPLAY_NAME,
      fetchNofxoneUserInfo,
    ),
    keyResourceManagement: nofxoneKeyResources,
    data: {
      fetchData: fetchNofxoneAccountData,
    },
    refresh: { refreshAccount },
  },
}
