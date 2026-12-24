import {
  ACCOUNT_COOKIE_VALIDATION_REASONS,
  ACCOUNT_COOKIE_VALIDATION_STATUS,
} from "~/constants/accountCookieValidation"
import type { AutoDetectErrorCode } from "~/constants/autoDetect"
import {
  AUTO_DETECT_ERROR_CODES,
  AUTO_DETECT_RECOVERY_ACTIONS,
  AUTO_DETECT_STRATEGIES,
} from "~/constants/autoDetect"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { isAccountSiteType, type AccountSiteType } from "~/constants/siteType"
import {
  findSavedAccountAccessTokens,
  getExistingAccountAccessToken,
  type AccountAutoDetectExistingAccount,
} from "~/services/accounts/autoDetect/existingCredentials"
import {
  createDetectedAccountRecoveryData,
  mergeAccountAutoDetectRecoveryData,
  type AccountAutoDetectRecoveryData,
} from "~/services/accounts/autoDetect/recovery"
import {
  completeAutoDetectedAccount,
  getAutoDetectCompletionFailureReason,
} from "~/services/accounts/autoDetectCompletion/completion"
import { AutoDetectCompletionError } from "~/services/accounts/autoDetectCompletion/types"
import {
  classifyAccountCookieValidationError,
  getAccountCookieUnavailableMessage,
} from "~/services/accounts/cookieValidation"
import { getAccountOnboardingCapability } from "~/services/accounts/onboarding/registry"
import { runAccountOnboarding } from "~/services/accounts/onboarding/run"
import {
  analyzeAutoDetectError,
  AUTO_DETECT_FAILURE_REASONS,
  AutoDetectErrorType,
  getAutoDetectErrorByCode,
  type AutoDetectAnalyticsContext,
  type AutoDetectError,
  type AutoDetectFailureReason,
} from "~/services/accounts/utils/autoDetectUtils"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { AccountDetectionPrivacyPolicy } from "~/services/accountSiteOnboarding/contracts"
import {
  createAccountDetectionDiagnostics,
  type AccountDetectionDiagnostics,
} from "~/services/accountSiteOnboarding/diagnostics"
import { getAccountDetectionPrivacyPolicy } from "~/services/accountSiteOnboarding/registry"
import { connectSub2ApiBrowserSession } from "~/services/apiService/sub2api/auth/browserSessionClient"
import {
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import {
  PROTECTION_BYPASS_EXECUTION_KINDS,
  PROTECTION_BYPASS_USER_COMMANDS,
  type ProtectionBypassExecution,
} from "~/services/protectionBypass/contracts"
import type { AutoDetectResult } from "~/services/siteDetection/autoDetectContracts"
import { autoDetectSmart } from "~/services/siteDetection/autoDetectService"
import { createAutoDetectContext } from "~/services/siteDetection/sources/resultAssembly"
import { AuthTypeEnum } from "~/types"
import type { AccountAutoDetectResponse } from "~/types/serviceResponse"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"
import { getDocsAutoDetectUrl } from "~/utils/navigation/docsLinks"

const logger = createLogger("AccountOperations")

type AccountDetectionOptions = {
  /** Local dialog lifetime, never forwarded to browser messages. */
  isCurrent?: () => boolean
  existingAccount?: AccountAutoDetectExistingAccount
  allowCredentialCreation?: boolean
  connectBrowserCookieSession?: boolean
}

/** Cookie-to-bearer onboarding selects an existing document before sending an explicit connect. */
async function detectSub2ApiCookieSession(
  url: string,
  execution: ProtectionBypassExecution | undefined,
  options: AccountDetectionOptions | undefined,
): Promise<AutoDetectResult> {
  const authorized =
    options?.connectBrowserCookieSession === true &&
    execution?.kind === PROTECTION_BYPASS_EXECUTION_KINDS.UserCommand &&
    execution.command === PROTECTION_BYPASS_USER_COMMANDS.DetectAccount
  const session = authorized
    ? await connectSub2ApiBrowserSession({
        baseUrl: url,
        expectedUserId: options?.existingAccount?.userId || undefined,
      }).catch((error: unknown) => {
        if (error instanceof ApiError && error.statusCode === 429) throw error
        return null
      })
    : null
  const sub2ApiSiteType = getAccountSiteDefinition("sub2api")?.siteType as
    AccountSiteType | undefined
  if (!sub2ApiSiteType)
    return { success: false, error: t("messages:sub2api.loginRequired") }
  const autoDetectContext = createAutoDetectContext({
    strategy: AUTO_DETECT_STRATEGIES.ExistingTab,
    siteType: sub2ApiSiteType,
    fetchContext: session?.fetchContext,
  })
  if (!session)
    return {
      success: false,
      autoDetectContext,
      error: t("messages:sub2api.loginRequired"),
    }
  const user = { id: session.userId, username: session.username }
  return {
    success: true,
    autoDetectContext,
    data: {
      userId: session.userId,
      user,
      rawUser: user,
      siteType: sub2ApiSiteType,
      fetchContext: session.fetchContext,
    },
  }
}

/** Pins analytics metadata to the final site type selected for account handling. */
function withFinalAutoDetectSiteType(
  autoDetectContext: AutoDetectAnalyticsContext | undefined,
  siteType: AccountSiteType,
): AutoDetectAnalyticsContext {
  return {
    ...(autoDetectContext ?? {}),
    siteType,
  }
}

/** Maps machine-readable auto-detect service errors into analytics-safe failure reasons. */
function getAutoDetectFailureReasonByErrorCode(
  errorCode?: AutoDetectErrorCode,
): AutoDetectFailureReason | undefined {
  switch (errorCode) {
    case AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE:
      return AUTO_DETECT_FAILURE_REASONS.CurrentTabContentScriptUnavailable
    case AUTO_DETECT_ERROR_CODES.SITE_TYPE_DETECTION_FAILED:
      return AUTO_DETECT_FAILURE_REASONS.SiteTypeDetectionFailed
    default:
      return undefined
  }
}

/** Keep completion policy, local feedback and structured failure facts together. */
function getAutoDetectCompletionDetailedError(
  error: unknown,
  reason: AutoDetectFailureReason,
): AutoDetectError {
  const cause = error instanceof AutoDetectCompletionError ? error.cause : error
  switch (reason) {
    case AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired:
      return {
        type: AutoDetectErrorType.ACCESS_TOKEN_VERIFICATION_REQUIRED,
        message: t("accountDialog:accessTokenVerification.description"),
      }
    case AUTO_DETECT_FAILURE_REASONS.CookieSessionRejected:
      return {
        type: AutoDetectErrorType.COOKIE_SESSION_REJECTED,
        message: t("messages:operations.detection.cookieSessionRejected"),
        helpDocUrl: getDocsAutoDetectUrl(),
      }
    case AUTO_DETECT_FAILURE_REASONS.CookieSessionUnavailable: {
      const result = classifyAccountCookieValidationError(cause)
      return {
        type: AutoDetectErrorType.UNKNOWN,
        helpDocUrl: getDocsAutoDetectUrl(),
        message: getAccountCookieUnavailableMessage(
          result.status === ACCOUNT_COOKIE_VALIDATION_STATUS.Unavailable
            ? result.reason
            : ACCOUNT_COOKIE_VALIDATION_REASONS.InvalidResponse,
        ),
        canUseApiCredentialFallback: false,
      }
    }
    case AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch:
      return {
        type: AutoDetectErrorType.IDENTITY_MISMATCH,
        message: t("accountDialog:messages.autoDetectIdentityMismatch"),
      }
    case AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing:
      return {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: t(
          "messages:operations.detection.getAccessTokenFailedDetailed",
        ),
      }
    case AUTO_DETECT_FAILURE_REASONS.UsernameMissing:
      return {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: t("messages:operations.detection.getUsernameFailedDetailed"),
      }
  }

  const detailedError = analyzeAutoDetectError(cause)
  if (detailedError.type !== AutoDetectErrorType.UNKNOWN) return detailedError
  return {
    ...detailedError,
    message:
      reason === AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed
        ? t("messages:operations.detection.getAccessTokenFailedDetailed")
        : reason === AUTO_DETECT_FAILURE_REASONS.SiteStatusFetchFailed
          ? t("messages:operations.detection.getSiteStatusFailedDetailed")
          : t("accountDialog:messages.autoDetectFailed", {
              error: getErrorMessage(error),
            }),
  }
}

/** Builds a failure from provider-owned local copy, excluding upstream details. */
function getPrivateDetectionFailure(
  policy: AccountDetectionPrivacyPolicy,
  reason: AutoDetectFailureReason,
) {
  const message = policy.getFailureMessage()
  return {
    message,
    detailedError: {
      ...getAutoDetectCompletionDetailedError(message, reason),
      ...(reason === AUTO_DETECT_FAILURE_REASONS.UserDataMissing &&
      getAccountSiteDefinition(policy.siteType)?.onboarding
        ?.accessTokenVerificationGuide
        ? { recoveryAction: AUTO_DETECT_RECOVERY_ACTIONS.AccessToken }
        : {}),
      message,
    },
  }
}

/** Adds the console sign-in action for providers that resolve account identity in the browser. */
function withMissingIdentityLogin(
  error: AutoDetectError,
  siteType: AccountSiteType | undefined,
) {
  if (
    !siteType ||
    !getAccountSiteDefinition(siteType)?.onboarding?.offerLoginOnMissingIdentity
  )
    return error
  return {
    ...error,
    recoveryAction: AUTO_DETECT_RECOVERY_ACTIONS.SiteLogin,
    canUseApiCredentialFallback: false,
    actionText: t("messages:autodetect.loginThisSite"),
  }
}

/** Detects account information using the available browser and API strategies. */
async function runAutoDetectAccount(
  url: string,
  authType: AuthTypeEnum,
  protectionBypassExecution?: ProtectionBypassExecution,
  cookieAuthSessionCookie?: string,
  options?: AccountDetectionOptions,
  diagnostics?: AccountDetectionDiagnostics,
): Promise<AccountAutoDetectResponse> {
  if (!url.trim()) {
    return {
      kind: "detected",
      success: false,
      message: t("messages:errors.validation.urlRequired"),
    }
  }

  const normalizedUrl = url.trim()
  const onboarding = getAccountOnboardingCapability(normalizedUrl)
  if (onboarding) {
    return runAccountOnboarding(onboarding, {
      url: normalizedUrl,
      existingAccount: options?.existingAccount,
      allowCredentialCreation: options?.allowCredentialCreation,
      protectionBypassExecution,
      diagnostics,
    })
  }
  const detectionPrivacy = getAccountDetectionPrivacyPolicy(normalizedUrl)
  let autoDetectContext: AutoDetectAnalyticsContext | undefined
  let recoveryData: AccountAutoDetectRecoveryData | undefined = {
    ...(detectionPrivacy ? { siteType: detectionPrivacy.siteType } : {}),
    authType,
    ...(cookieAuthSessionCookie?.trim()
      ? { cookieAuthSessionCookie: cookieAuthSessionCookie.trim() }
      : {}),
  }

  try {
    try {
      await sendRuntimeMessage({
        action: RuntimeActionIds.CookieInterceptorTrackUrl,
        url: normalizedUrl,
      })
    } catch (error) {
      logger.warn(
        "Failed to track cookie interceptor url",
        detectionPrivacy
          ? {
              siteType: detectionPrivacy.siteType,
              status: "tracking_failed",
            }
          : {
              url: normalizedUrl,
              error: getErrorMessage(error),
            },
      )
    }

    const detectResult = getSub2ApiBrowserSessionPolicy({
      url: normalizedUrl,
      authType,
    })?.browserOwnedCookieSession
      ? await detectSub2ApiCookieSession(
          normalizedUrl,
          protectionBypassExecution,
          options,
        )
      : await autoDetectSmart(
          normalizedUrl,
          protectionBypassExecution,
          diagnostics,
          options?.isCurrent,
        )
    autoDetectContext = detectResult.autoDetectContext
    recoveryData = mergeAccountAutoDetectRecoveryData(
      recoveryData,
      isAccountSiteType(autoDetectContext?.siteType)
        ? { siteType: autoDetectContext.siteType }
        : undefined,
    )

    if (!detectResult.success || !detectResult.data) {
      const autoDetectFailureReason =
        getAutoDetectFailureReasonByErrorCode(detectResult.errorCode) ??
        AUTO_DETECT_FAILURE_REASONS.UserDataMissing

      if (detectionPrivacy) {
        return {
          kind: "detected",
          success: false,
          ...getPrivateDetectionFailure(
            detectionPrivacy,
            autoDetectFailureReason,
          ),
          autoDetectContext,
          autoDetectFailureReason,
          recoveryData,
        }
      }

      const errorMsg =
        detectResult.error || t("messages:operations.detection.failed")
      const detailedError =
        getAutoDetectErrorByCode(detectResult.errorCode) ??
        analyzeAutoDetectError(errorMsg)
      return {
        kind: "detected",
        success: false,
        message: detailedError.message || errorMsg,
        detailedError:
          errorMsg === t("messages:operations.detection.getUserIdFailed")
            ? withMissingIdentityLogin(
                detailedError,
                isAccountSiteType(autoDetectContext?.siteType)
                  ? autoDetectContext.siteType
                  : undefined,
              )
            : detailedError,
        autoDetectContext,
        autoDetectFailureReason,
        recoveryData,
      }
    }

    const { userId, siteType } = detectResult.data
    const existingAccessToken = userId
      ? getExistingAccountAccessToken(
          normalizedUrl,
          detectResult.data,
          options?.existingAccount,
        )
      : undefined
    recoveryData = mergeAccountAutoDetectRecoveryData(
      recoveryData,
      createDetectedAccountRecoveryData({
        detected: detectResult.data,
        requestedAuthType: authType,
        cookieAuthSessionCookie,
      }),
    )
    autoDetectContext = withFinalAutoDetectSiteType(
      detectResult.autoDetectContext,
      siteType,
    )

    if (!userId) {
      const message = t("messages:operations.detection.getUserIdFailedDetailed")
      return {
        kind: "detected",
        success: false,
        message,
        detailedError: withMissingIdentityLogin(
          analyzeAutoDetectError(message),
          siteType,
        ),
        autoDetectContext,
        autoDetectFailureReason: AUTO_DETECT_FAILURE_REASONS.UserIdMissing,
        recoveryData,
      }
    }

    diagnostics?.record("account_completion_started", { siteType })
    const completed = await completeAutoDetectedAccount({
      url: normalizedUrl,
      requestedAuthType: authType,
      existingAccessToken,
      loadSavedAccessTokens: () =>
        findSavedAccountAccessTokens(normalizedUrl, { userId, siteType }),
      cookieAuthSessionCookie,
      detected: detectResult.data,
      autoDetectContext,
      protectionBypassExecution,
      onRecoveryData(nextRecoveryData) {
        recoveryData = mergeAccountAutoDetectRecoveryData(
          recoveryData,
          nextRecoveryData,
        )
      },
    })

    return {
      kind: "detected",
      success: true,
      message: t("accountDialog:messages.autoDetectSuccess"),
      data: completed,
    }
  } catch (error) {
    const autoDetectFailureReason = getAutoDetectCompletionFailureReason(error)

    if (detectionPrivacy) {
      const failure = getPrivateDetectionFailure(
        detectionPrivacy,
        autoDetectFailureReason,
      )
      logger.error("Account detection failed", {
        siteType: detectionPrivacy.siteType,
        status: "failed",
        reason: autoDetectFailureReason,
      })
      return {
        kind: "detected",
        success: false,
        ...failure,
        autoDetectContext,
        autoDetectFailureReason,
        recoveryData,
      }
    }

    const errorMessage = getErrorMessage(error)
    logger.error(
      t("messages:autodetect.failed", { error: errorMessage }),
      error,
    )
    const detailedError = getAutoDetectCompletionDetailedError(
      error,
      autoDetectFailureReason,
    )
    if (
      (autoDetectFailureReason ===
        AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed ||
        autoDetectFailureReason ===
          AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing) &&
      recoveryData?.authType === AuthTypeEnum.AccessToken &&
      recoveryData.userId &&
      !isAuthenticationRequiredError(
        error instanceof AutoDetectCompletionError ? error.cause : error,
      )
    ) {
      detailedError.recoveryAction = AUTO_DETECT_RECOVERY_ACTIONS.AccessToken
      detailedError.canUseApiCredentialFallback = false
    }
    return {
      kind: "detected",
      success: false,
      message: detailedError.message,
      detailedError,
      autoDetectContext,
      autoDetectFailureReason,
      recoveryData,
    }
  }
}

/** Reports the complete account-detection outcome under the session trace ID. */
export async function autoDetectAccount(
  url: string,
  authType: AuthTypeEnum,
  protectionBypassExecution?: ProtectionBypassExecution,
  cookieAuthSessionCookie?: string,
  options?: AccountDetectionOptions,
): Promise<AccountAutoDetectResponse> {
  const diagnostics = createAccountDetectionDiagnostics()
  diagnostics.record("account_detection_started", { authType })
  try {
    const result = await runAutoDetectAccount(
      url,
      authType,
      protectionBypassExecution,
      cookieAuthSessionCookie,
      options,
      diagnostics,
    )
    diagnostics.finish(result.success ? "success" : "failed", {
      reason:
        result.autoDetectFailureReason ??
        (result.success ? undefined : "validation_failed"),
      strategy: result.autoDetectContext?.strategy,
      siteType: result.autoDetectContext?.siteType,
    })
    return result
  } catch (error) {
    diagnostics.finish("failed", { reason: "exception" })
    throw error
  }
}
