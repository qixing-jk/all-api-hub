import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { MIDCODE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import { fetchAccountData } from "~/services/apiService/midcode"
import {
  encodeMidcodeCredentials,
  isMidcodeConsoleJwt,
  parseMidcodeCredentials,
  resolveMidcodeApiKey,
} from "~/services/apiService/midcode/constants"
import {
  fetchMidcodeIdentity,
  fetchMidcodeUserInfo,
} from "~/services/apiService/midcode/identity"
import { fetchMidcodeInvite } from "~/services/apiService/midcode/invite"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { getErrorMessage } from "~/utils/core/error"
import { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { midcodeAnnouncements } from "./announcements"
import { midcodeKeyResources } from "./keyResources"
import { midcodeProviderModelCatalog } from "./modelCatalog"
import { midcodeRedemption } from "./redemption"

/**
 * Combines the form credential with the console session the content script
 * extracted. Either half alone works; the API key is the durable half and the
 * console JWT the automatically acquired one.
 */
function resolveCredentialBundle(formValue: string, detectedValue: string) {
  const parseInput = (value: string) =>
    isMidcodeConsoleJwt(value)
      ? { apiKey: "", consoleToken: value.trim() }
      : parseMidcodeCredentials(value)
  const fromForm = parseInput(formValue)
  const fromDetected = parseInput(detectedValue)
  const apiKey = fromForm.apiKey || fromDetected.apiKey
  return {
    apiKey,
    // Re-detection is the recovery path after the saved console JWT expires.
    // Verify the newly observed session below before returning its replacement.
    consoleToken: fromDetected.consoleToken || fromForm.consoleToken,
    canDropRejectedSavedSession:
      Boolean(fromDetected.apiKey) &&
      apiKey === fromDetected.apiKey &&
      !fromDetected.consoleToken,
  }
}

export const midcodeCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.MIDCODE,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.Midcode,
  site: { announcements: midcodeAnnouncements },
  account: {
    persistence: {
      prepareIdentity: async ({ userId }) =>
        normalizeAccountIdentity(userId) ?? "",
      getValidationFailureMessage: getErrorMessage,
      getHealthFailureReason: getErrorMessage,
      getOperationLogDetails: (ordinaryDetails) => ordinaryDetails,
      getKeyAuthenticationSecret: resolveMidcodeApiKey,
    },
    usageHistory: {
      // Native console logs are not adapted yet; never use New API's fallback.
      fetchPage: async () => {
        throw new ApiError(
          t("usageAnalytics:status.states.unsupported"),
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
    },
    bootstrap: {
      fetchUserInfo: fetchMidcodeUserInfo,
      // Credentials come from the console session or the site's own key page;
      // the extension never mints one during bootstrap.
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "MidCode credentials are acquired through the console login or an existing API key",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: MIDCODE_DISPLAY_NAME,
        // No check-in route or console entry exists on this deployment.
        checkInSupported: false,
        defaultExchangeRate: DEFAULT_USD_TO_CNY_RATE,
      }),
      fetchCheckInSupport: async (_request, facts) => facts.checkInSupported,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.MIDCODE },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const bundle = resolveCredentialBundle(
          helpers.trimString(request.existingAccessToken),
          helpers.trimString(request.detected.accessToken),
        )
        // The API key is preferred: it authenticates the whole account surface
        // and stays valid, while the console JWT expires without a refresh.
        const verificationCredential = bundle.apiKey || bundle.consoleToken
        if (!verificationCredential)
          throw helpers.createCompletionError(
            AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
            new Error("MidCode credential missing"),
          )

        const verify = (credential: string) =>
          fetchMidcodeIdentity(
            helpers.createServiceRequest({
              baseUrl: request.url,
              auth: {
                authType: AuthTypeEnum.AccessToken,
                accessToken: credential,
              },
              context: request.context,
            }),
          )
        const verificationError = (error: unknown) =>
          helpers.createCompletionError(
            AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
            error,
          )
        const identity = await verify(verificationCredential).catch((error) => {
          throw verificationError(error)
        })
        const userId = String(identity.id)
        // Both halves must belong to the same account; a mismatched pair would
        // silently bind one account's key to another account's console session.
        if (bundle.apiKey && bundle.consoleToken) {
          const other = await verify(bundle.consoleToken).catch((error) => {
            if (
              bundle.canDropRejectedSavedSession &&
              error instanceof ApiError &&
              error.code === API_ERROR_CODES.HTTP_401
            ) {
              return null
            }
            throw verificationError(error)
          })
          if (!other) bundle.consoleToken = ""
          else if (String(other.id) !== userId)
            throw helpers.createCompletionError(
              AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
              new Error(
                "MidCode credential halves belong to different accounts",
              ),
            )
        }

        const accessToken = encodeMidcodeCredentials(bundle)
        helpers.captureRecoveryData({
          userId,
          username: identity.username,
          accessToken,
          authType: AuthTypeEnum.AccessToken,
        })
        return {
          userId,
          username: identity.username,
          accessToken,
          siteName: MIDCODE_DISPLAY_NAME,
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.AccessToken,
          checkIn: helpers.createInitialCheckInConfig({ supported: false }),
        }
      },
    },
    data: { fetchData: fetchAccountData },
    // Account-scoped rows retain native group prices; recognized published
    // formats become CNY rates and unknown formats remain visible as text.
    providerModelCatalog: midcodeProviderModelCatalog,
    redemption: midcodeRedemption,
    refresh: {
      async refreshAccount(request) {
        try {
          return {
            success: true,
            data: await fetchAccountData(request),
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
    keyResourceManagement: midcodeKeyResources,
    inviteLink: {
      fetchInviteLink: async ({ request }) =>
        (await fetchMidcodeInvite(request)).inviteUrl,
    },
  },
}
