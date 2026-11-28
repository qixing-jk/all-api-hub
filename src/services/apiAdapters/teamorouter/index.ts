import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { ACCOUNT_SITE_ADAPTER_FAMILIES } from "~/services/accountSiteDefinitions/contracts"
import {
  SITE_TYPES,
  TEAMO_ROUTER_DISPLAY_NAME,
} from "~/services/accountSiteDefinitions/identifiers"
import type { SiteAnnouncementsCapability } from "~/services/apiAdapters/contracts/siteAnnouncements"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  fetchAccountData,
  fetchTeamorouterInvite,
  fetchTeamorouterUserInfo,
} from "~/services/apiService/teamorouter"
import { fetchAnnouncementCenterFeed } from "~/services/apiService/teamorouter/announcements"
import {
  encodeTeamorouterCredentials,
  parseTeamorouterCredentials,
} from "~/services/apiService/teamorouter/credentials"
import { verifyTeamorouterCredentials } from "~/services/apiService/teamorouter/identity"
import { withTeamorouterReadCredentialRecovery } from "~/services/apiService/teamorouter/transport"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import i18n, { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { teamRouterAccountPersistence } from "./accountPersistence"
import { teamRouterKeyResources } from "./keyResources"
import {
  teamRouterModelCatalog,
  teamRouterModelPricing,
  teamRouterProviderModelCatalog,
} from "./modelCatalog"

/**
 * Site-wide announcements. The feed is not account-scoped but needs the same
 * credential as the console, and it localizes every notice itself.
 */
const teamRouterAnnouncements: SiteAnnouncementsCapability = {
  fetch: (request) =>
    fetchAnnouncementCenterFeed(request, i18n.language ?? undefined),
}

export const teamRouterCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.TEAMO_ROUTER,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.TeamRouter,
  site: { announcements: teamRouterAnnouncements },
  account: {
    persistence: teamRouterAccountPersistence,
    bootstrap: {
      fetchUserInfo: fetchTeamorouterUserInfo,
      // Both supported credentials are entered or harvested on the site; the
      // extension never mints one on the account's behalf.
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "TeamoRouter credentials are acquired from the console",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: TEAMO_ROUTER_DISPLAY_NAME,
        checkInSupported: false,
        defaultExchangeRate: DEFAULT_USD_TO_CNY_RATE,
      }),
      fetchCheckInSupport: async () => false,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.TEAMO_ROUTER },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const detected = parseTeamorouterCredentials(
          request.detected.accessToken,
        )
        const existing = parseTeamorouterCredentials(
          request.existingAccessToken,
        )
        const accessToken = encodeTeamorouterCredentials({
          apiKey: detected.apiKey || existing.apiKey,
          consoleToken: detected.consoleToken || existing.consoleToken,
        })
        if (!accessToken)
          throw helpers.createCompletionError(
            AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
            new Error("TeamoRouter credential missing"),
          )
        const user = await verifyTeamorouterCredentials(
          helpers.createServiceRequest({
            baseUrl: request.url,
            auth: {
              authType: AuthTypeEnum.AccessToken,
              userId: request.detected.userId || undefined,
              accessToken,
            },
            context: request.context,
          }),
        )
        helpers.captureRecoveryData({
          userId: user.userId,
          username: user.username,
          authType: AuthTypeEnum.AccessToken,
        })
        return {
          userId: user.userId,
          username: user.username,
          accessToken,
          siteName: TEAMO_ROUTER_DISPLAY_NAME,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.AccessToken,
          checkIn: helpers.createInitialCheckInConfig({ supported: false }),
        }
      },
    },
    data: { fetchData: fetchAccountData },
    // The price table is public and provider-wide, so the account works even
    // when its runtime key cannot be revealed (masked inventory only).
    modelCatalog: teamRouterModelCatalog,
    modelPricing: teamRouterModelPricing,
    providerModelCatalog: teamRouterProviderModelCatalog,
    refresh: {
      async refreshAccount(request) {
        try {
          const { value: data, usedFallback } =
            await withTeamorouterReadCredentialRecovery(
              request,
              fetchAccountData,
            )
          return {
            success: true,
            data,
            healthStatus: {
              status: usedFallback
                ? SiteHealthStatus.Warning
                : SiteHealthStatus.Healthy,
              message: usedFallback
                ? t("account:healthStatus.teamoRouterApiKeyFallback")
                : t("account:healthStatus.normal"),
            },
          }
        } catch (error) {
          return { success: false, healthStatus: determineHealthStatus(error) }
        }
      },
    },
    keyResourceManagement: teamRouterKeyResources,
    inviteLink: {
      fetchInviteLink: async ({ request }) =>
        (await fetchTeamorouterInvite(request)).inviteUrl,
    },
  },
}
