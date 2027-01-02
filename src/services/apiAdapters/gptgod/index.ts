import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { defineCookieAccountRefresh } from "~/services/accountCredentialRecovery/savedRead"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { getGptGodConsoleOrigin } from "~/services/accountSiteDefinitions/identifiers"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import {
  buildGptGodAccountData,
  buildGptGodInviteLink,
  fetchGptGodUserFacts,
  fetchUserInfo,
} from "~/services/apiService/gptgod"
import { GPTGOD_GATEWAY_ACCOUNT_PATH } from "~/services/apiService/gptgod/constants"
import { fetchGptGodGatewayAccount } from "~/services/apiService/gptgod/gatewayAccount"
import {
  gptgodSession,
  GptGodSignedOutError,
} from "~/services/apiService/gptgod/transport"
import { UnchangedRejectedCookieError } from "~/services/apiTransport/cookieOperationSession"
import {
  API_ERROR_CODES,
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  ACCOUNT_AUTH_HEALTH_STATUS_CODES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import { t } from "~/utils/i18n/core"

import { resolveStaticAccountRoutePath } from "../accountRoutes"
import { gptGodAccountKeyResources } from "./accountKeyResource"
import { gptGodProviderModelCatalog } from "./modelCatalog"
import { gptGodRedemption } from "./redemption"

/** Maps gateway errors into localized messages without disclosing the credential. */
function backupKeyErrorMessage(error: unknown) {
  return t(
    error instanceof ApiError &&
      error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH
      ? "accountDialog:form.credentials.gptgod.backupKeyMismatch"
      : "accountDialog:form.credentials.gptgod.backupKeyInvalid",
  )
}

/** Direct console reads keep using Cookie. Only saved-account balance and invite reads can fall back. */
async function readAccountWithBackup(request: ApiServiceRequest) {
  try {
    const facts = await fetchGptGodUserFacts(request)
    return { id: facts.identity.id, facts, usedBackup: false }
  } catch (error) {
    if (
      error instanceof UnchangedRejectedCookieError ||
      !isAuthenticationRequiredError(error) ||
      !request.accountId ||
      !request.auth.userId
    )
      throw error
    const account = await accountQueries.getAccountById(request.accountId)
    if (
      account?.site_type !== SITE_TYPES.GPTGOD ||
      getGptGodConsoleOrigin(account.site_url) !== account.site_url ||
      account.authType !== AuthTypeEnum.Cookie ||
      String(account.account_info.id) !== String(request.auth.userId) ||
      !account.gptGodBackupKey
    )
      throw error
    try {
      const facts = await fetchGptGodGatewayAccount(
        account.gptGodBackupKey,
        String(request.auth.userId),
        request,
      )
      return {
        // The gateway rejects any response whose identity differs from this ID.
        id: String(request.auth.userId),
        facts,
        usedBackup: true,
      }
    } catch (backupError) {
      request.abortSignal?.throwIfAborted()
      request.abortDeadline?.signal.throwIfAborted()
      // Only the console response can establish sign-out, never the backup.
      const SessionError =
        error instanceof GptGodSignedOutError ? GptGodSignedOutError : ApiError
      throw new SessionError(
        backupKeyErrorMessage(backupError),
        401,
        undefined,
        API_ERROR_CODES.HTTP_401,
      )
    }
  }
}

/** Projects the dashboard balance using the successful provider read. */
async function readDashboardData(request: ApiServiceAccountRequest) {
  const { facts, usedBackup } = await readAccountWithBackup(request)
  return {
    usedBackup,
    data: buildGptGodAccountData(
      request,
      facts,
      usedBackup ? GPTGOD_GATEWAY_ACCOUNT_PATH : undefined,
    ),
  }
}

export const gptGodCapabilities: SiteTypeCapabilities = {
  siteType: SITE_TYPES.GPTGOD,
  family: ACCOUNT_SITE_ADAPTER_FAMILIES.GptGod,
  account: {
    providerModelCatalog: gptGodProviderModelCatalog,
    usageHistory: {
      // GPT-GOD's credit records are not adapted; its console has no New API log route.
      fetchPage: async () => {
        throw new ApiError(
          "GPT-GOD usage history is not supported",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
    },
    keyResourceManagement: gptGodAccountKeyResources,
    persistence: {
      prepareIdentity: async ({ userId }) => userId.trim(),
      async validateBackupManagementKey({ baseUrl, userId, key }) {
        if (getGptGodConsoleOrigin(baseUrl) !== new URL(baseUrl).origin)
          throw new ApiError(
            t("accountDialog:form.credentials.gptgod.backupKeyInvalid"),
          )
        await fetchGptGodGatewayAccount(key, userId)
      },
      getValidationFailureMessage: backupKeyErrorMessage,
      getHealthFailureReason: (error) =>
        determineHealthStatus(error).message ?? "",
      getOperationLogDetails: (_ordinaryDetails, safeDetails) => safeDetails,
    },
    inviteLink: {
      async fetchInviteLink({ request }) {
        const { facts } = await readAccountWithBackup(request)
        return buildGptGodInviteLink(facts.inviteCode)
      },
    },
    redemption: gptGodRedemption,
    bootstrap: {
      fetchUserInfo,
      getOrCreateAccessToken: async () => {
        throw new ApiError(
          "GPT-GOD requires console Cookie authentication",
          undefined,
          undefined,
          API_ERROR_CODES.FEATURE_UNSUPPORTED,
        )
      },
      loadBootstrapFacts: async () => ({
        displayName: "GPT-GOD",
        // The credits center gives every ordinary account the daily check-in.
        checkInSupported: true,
      }),
      fetchCheckInSupport: async (_request, facts) => facts.checkInSupported,
      resolveRoutePath: async (target, route) =>
        resolveStaticAccountRoutePath(
          { ...target, siteType: SITE_TYPES.GPTGOD },
          route,
        ),
    },
    completion: {
      async complete(request, helpers) {
        const user = await fetchUserInfo(
          helpers.createServiceRequest({
            baseUrl: request.url,
            auth: {
              authType: request.requestedAuthType,
              userId: request.detected.userId,
            },
            context: request.context,
          }),
        )
        helpers.captureRecoveryData({
          userId: user.id,
          username: user.username,
          authType: AuthTypeEnum.Cookie,
        })
        return {
          userId: user.id,
          username: user.username,
          accessToken: "",
          siteName: "GPT-GOD",
          exchangeRate: DEFAULT_USD_TO_CNY_RATE,
          authType: AuthTypeEnum.Cookie,
          checkIn: helpers.createInitialCheckInConfig({ supported: true }),
        }
      },
    },
    data: {
      fetchData: async (request) => (await readDashboardData(request)).data,
    },
    refresh: {
      refreshAccount: defineCookieAccountRefresh({
        session: gptgodSession,
        identity: readAccountWithBackup,
        readBalance: async (request, { facts, usedBackup }) =>
          buildGptGodAccountData(
            request,
            facts,
            usedBackup ? GPTGOD_GATEWAY_ACCOUNT_PATH : undefined,
          ),
        healthStatus: ({ usedBackup }) =>
          usedBackup
            ? {
                status: SiteHealthStatus.Warning,
                code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
                message: t(
                  "accountDialog:form.credentials.gptgod.backupKeyInUse",
                ),
              }
            : undefined,
        isRejected: (error) => error instanceof GptGodSignedOutError,
      }),
    },
  },
}
