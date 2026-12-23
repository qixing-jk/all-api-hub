import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { NOFXONE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { FINANCIAL_COVERAGE } from "~/services/amounts/financialConstants"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchNofxoneAccountData,
  fetchNofxoneRefreshData,
  fetchNofxoneUserInfo,
} from "~/services/apiService/nofxone"
import { SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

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
    refresh: {
      async refreshAccount(request) {
        try {
          const data = await fetchNofxoneRefreshData(request)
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
