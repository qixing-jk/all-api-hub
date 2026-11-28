import {
  AUTO_DETECT_FAILURE_REASONS,
  AUTO_DETECT_RECOVERY_ACTIONS,
} from "~/constants/autoDetect"
import {
  AutoDetectCompletionError,
  completeAutoDetectedAccount,
  getAutoDetectCompletionFailureReason,
} from "~/services/accounts/autoDetectCompletion/completion"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import {
  isCanonicalTeamorouterUrl,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import type { AccountOnboardingCapability } from "~/services/apiAdapters/contracts/accountOnboarding"
import { parseTeamorouterCredentials } from "~/services/apiService/teamorouter/credentials"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { AutoDetectResult } from "~/services/siteDetection/autoDetectContracts"
import { autoDetectSmart } from "~/services/siteDetection/autoDetectService"
import { AuthTypeEnum } from "~/types"
import { t } from "~/utils/i18n/core"

/** Acquire only the console half; the supplied API key is verified and retained. */
export const teamRouterAccountOnboarding: AccountOnboardingCapability = {
  matchesUrl: isCanonicalTeamorouterUrl,
  createSession(params) {
    const existing = params.existingAccount
    let detected: AutoDetectResult | undefined
    const mismatch = () =>
      new AutoDetectCompletionError(
        AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
        new Error("TeamoRouter account identity mismatch"),
      )
    return {
      async verifyExistingCredentials() {
        if (
          existing &&
          (!isCanonicalTeamorouterUrl(existing.url) ||
            new URL(existing.url).origin !== new URL(params.url).origin ||
            (existing.siteType !== SITE_TYPES.TEAMO_ROUTER &&
              existing.siteType !== SITE_TYPES.UNKNOWN))
        )
          throw mismatch()
        return undefined
      },
      async discoverIdentity() {
        detected = await autoDetectSmart(
          params.url,
          params.protectionBypassExecution,
          params.diagnostics,
        )
      },
      async verifyAccount() {
        if (
          !detected?.success ||
          detected.data.siteType !== SITE_TYPES.TEAMO_ROUTER ||
          !detected.data.userId ||
          !parseTeamorouterCredentials(detected.data.accessToken).consoleToken
        ) {
          throw new AutoDetectCompletionError(
            AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
            new Error("TeamoRouter console session unavailable"),
          )
        }
        if (
          existing?.userId.trim() &&
          existing.userId.trim() !== detected.data.userId
        )
          throw mismatch()
        const data = await completeAutoDetectedAccount({
          url: params.url,
          requestedAuthType: AuthTypeEnum.AccessToken,
          existingAccessToken: existing?.accessToken,
          detected: detected.data,
          autoDetectContext: detected.autoDetectContext,
          protectionBypassExecution: params.protectionBypassExecution,
        })
        return {
          kind: "detected",
          success: true,
          message: t("accountDialog:messages.autoDetectSuccess"),
          data,
        }
      },
      fail(error) {
        const reason =
          error instanceof ApiError &&
          error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH
            ? AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch
            : getAutoDetectCompletionFailureReason(error)
        const identityMismatch =
          reason === AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch
        const message = identityMismatch
          ? t("accountDialog:messages.autoDetectIdentityMismatch")
          : t("messages:operations.detection.getAccessTokenFailedDetailed")
        return {
          kind: "detected",
          success: false,
          message,
          autoDetectFailureReason: reason,
          autoDetectContext: detected?.autoDetectContext,
          detailedError: {
            type: identityMismatch
              ? AutoDetectErrorType.INVALID_RESPONSE
              : AutoDetectErrorType.ACCESS_TOKEN_VERIFICATION_REQUIRED,
            message,
            canUseApiCredentialFallback: false,
            ...(!identityMismatch
              ? { recoveryAction: AUTO_DETECT_RECOVERY_ACTIONS.AccessToken }
              : {}),
          },
          // Never publish a new browser identity into a draft whose key failed admission.
          recoveryData: {
            siteType: SITE_TYPES.TEAMO_ROUTER,
            authType: AuthTypeEnum.AccessToken,
          },
        }
      },
    }
  },
}
