import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { WORKBUDDY_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchWorkBuddyAccountData,
  fetchWorkBuddyUserInfo,
} from "~/services/apiService/workbuddy"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

import { cookieAccountOnboarding } from "../cookieAccountOnboarding"

export const workBuddyCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.WORKBUDDY,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.WorkBuddy,
  account: {
    usageHistory: {
      // Explicit opt-out prevents the legacy New API log probe after save.
      async fetchPage() {
        throw new ApiError(
          t("usageAnalytics:status.states.unsupported"),
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
    },
    ...cookieAccountOnboarding(
      SITE_TYPES.WORKBUDDY,
      WORKBUDDY_DISPLAY_NAME,
      fetchWorkBuddyUserInfo,
      { checkInSupported: true },
    ),
    data: {
      fetchData: fetchWorkBuddyAccountData,
    },
    refresh: {
      async refreshAccount(request) {
        try {
          const data = await fetchWorkBuddyAccountData(request)
          return {
            success: true,
            data,
            canReEnable: true,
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
