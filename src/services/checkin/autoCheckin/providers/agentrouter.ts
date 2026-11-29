import {
  ACCOUNT_LOGIN_METHODS,
  isAccountLoginProvider,
} from "~/constants/accountLogin"
import type { AccountLoginProvider } from "~/constants/accountLogin"
import {
  BROWSER_LOGIN_FAILURE_REASONS,
  BROWSER_LOGIN_SESSION_MODES,
} from "~/constants/browserLogin"
import { BROWSER_OAUTH_STATUS } from "~/constants/browserOAuth"
import {
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { loginAccount } from "~/services/accountLogin"
import { resolveAccountLogin } from "~/services/accountLogin/configCodec"
import { normalizePasswordCredentials } from "~/services/accountLogin/passwordCredentials"
import { loginProviderEvidence } from "~/services/accountLogin/providerEvidence"
import {
  isAgentRouterLoginUrl,
  isAgentRouterSystemName,
} from "~/services/accountLogin/providers/agentrouter/config"
import {
  fetchAgentRouterPublicStatus,
  type AgentRouterPublicStatusEnvelope,
} from "~/services/apiService/agentrouter/status"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  createTerminalFailureResult,
} from "~/services/checkin/autoCheckin/providers/shared"
import { AuthTypeEnum } from "~/types/auth"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import {
  LOGIN_PROVIDER_EVIDENCE_OUTCOMES,
  type LoginProviderEvidenceOutcome,
} from "~/types/loginProviderEvidence"
import { safeRandomUUID } from "~/utils/core/identifier"

import type {
  AutoCheckinProvider,
  AutoCheckinProviderReadContext,
} from "./contracts"

interface Dependencies {
  loginAccount: typeof loginAccount
  fetchStatus(
    context: AutoCheckinProviderReadContext,
  ): Promise<AgentRouterPublicStatusEnvelope>
  createRequestId(): string
  /**
   * Persists what this attempt proved, so the next run can prefer the account
   * the browser's provider identity actually matches.
   */
  recordLoginProviderEvidence(input: {
    accountId: string
    provider: AccountLoginProvider
    outcome: LoginProviderEvidenceOutcome
  }): Promise<void>
}

/** Persists one outcome through the shared evidence store. */
async function recordLoginProviderEvidence(input: {
  accountId: string
  provider: AccountLoginProvider
  outcome: LoginProviderEvidenceOutcome
}): Promise<void> {
  await loginProviderEvidence.record(input)
}

/**
 * Maps one login outcome onto stored evidence.
 *
 * Only an authenticated login or a proven identity mismatch says anything about
 * ownership. A cancelled, timed-out, or otherwise inconclusive attempt must not
 * be remembered as a rejection, or the account would lose its claim for a
 * reason unrelated to the browser identity.
 */
function resolveProviderEvidenceOutcome(
  loginStatus: string,
): LoginProviderEvidenceOutcome | null {
  if (loginStatus === BROWSER_OAUTH_STATUS.Authenticated) {
    return LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success
  }
  if (loginStatus === BROWSER_OAUTH_STATUS.IdentityMismatch) {
    return LOGIN_PROVIDER_EVIDENCE_OUTCOMES.IdentityMismatch
  }
  return null
}

/** Performs login for its check-in result, without accessing account storage. */
export function createAgentRouterProvider(
  deps: Dependencies,
): AutoCheckinProvider {
  return {
    getReadiness(account) {
      return account.account_info?.id && isAgentRouterLoginUrl(account.site_url)
        ? { ready: true }
        : {
            ready: false,
            reason: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
          }
    },
    async detect(context) {
      const url = context.account?.site_url ?? context.request?.baseUrl
      let matched = false
      // A discovery candidate must not contact unrelated New API deployments.
      if (isAgentRouterLoginUrl(url)) {
        const status = await deps.fetchStatus(context)
        matched =
          status.success === true &&
          isAgentRouterSystemName(status.data?.system_name)
      }
      return {
        outcome: matched
          ? CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched
          : CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: context.observedAt,
        },
      }
    },
    async checkIn(account) {
      if (
        !("site_type" in account) ||
        !account.account_info?.id ||
        !isAgentRouterLoginUrl(account.site_url)
      ) {
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
          messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
        }
      }
      // Never fall back to a default provider: signing in with GitHub for an
      // account that actually uses another provider would run the wrong OAuth
      // identity. Fail visibly and let the user select the login method. The
      // reason code is what keeps the account out of the retry queue: no run can
      // succeed until the user picks one.
      const login = resolveAccountLogin(account)
      const provider = login?.methodId
      if (!provider) {
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_REQUIRED,
          messageKey:
            AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.loginProviderRequired,
        }
      }

      if (
        provider === ACCOUNT_LOGIN_METHODS.Password &&
        !normalizePasswordCredentials(login?.credentials)
      ) {
        return createTerminalFailureResult({
          reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        })
      }

      // agentrouter.org (verified 2026-09-13) grants the check-in benefit during
      // a fresh OAuth login. The content handler checks callback/self identity;
      // the browser context also compares it with this saved account.
      const result = await deps.loginAccount({
        account,
        methodId: provider,
        requestId: deps.createRequestId(),
        sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
        // Check-in uses the browser's existing identity, even when started
        // from a visible UI. Interactive sign-in belongs to the login flow.
        attended: false,
      })
      // Record what this attempt proved about the browser identity, but only
      // when it proved anything: a cancelled or inconclusive login must not be
      // remembered as a rejection, or the account would lose its claim for a
      // reason unrelated to which identity the browser holds.
      const outcome = resolveProviderEvidenceOutcome(result.status)
      if (outcome && isAccountLoginProvider(provider)) {
        await deps.recordLoginProviderEvidence({
          accountId: account.id,
          provider,
          outcome,
        })
      }
      const failureReason =
        result.status === BROWSER_OAUTH_STATUS.Authenticated
          ? undefined
          : result.reason === BROWSER_LOGIN_FAILURE_REASONS.VerificationRequired
            ? AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
            : result.reason === BROWSER_LOGIN_FAILURE_REASONS.NetworkError
              ? AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR
              : result.reason ===
                    BROWSER_LOGIN_FAILURE_REASONS.InvalidResponse ||
                  result.reason ===
                    BROWSER_LOGIN_FAILURE_REASONS.PageUnavailable
                ? AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE
                : undefined
      if (result.status === BROWSER_OAUTH_STATUS.Uncertain) {
        // Uncertainty describes the mutation outcome; the cause still decides
        // whether unattended retries can help. A WAF challenge requires action.
        const reasonCode =
          failureReason ?? AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
        return {
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reasonCode,
          messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
        }
      }
      if (result.status === BROWSER_OAUTH_STATUS.Authenticated) {
        return result.evidence?.checkedIn
          ? {
              status: CHECKIN_RESULT_STATUS.SUCCESS,
              messageKey:
                AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
            }
          : {
              status: CHECKIN_RESULT_STATUS.UNCERTAIN,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
              messageKey: getAutoCheckinSkipReasonTranslationKey(
                AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
              ),
            }
      }

      // Another login still holds the shared agentrouter.org browser session,
      // so this attempt never reached the site. Ask for a later retry instead
      // of reporting an expired login.
      if (result.status === BROWSER_OAUTH_STATUS.SessionBusy) {
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.SESSION_BUSY,
          messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.sessionBusy,
        }
      }

      if (failureReason)
        return createTerminalFailureResult({ reasonCode: failureReason })
      if (result.status === BROWSER_OAUTH_STATUS.InteractionRequired) {
        return createTerminalFailureResult({
          reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        })
      }
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
        messageKey:
          result.reason === BROWSER_LOGIN_FAILURE_REASONS.OAuthPreparationFailed
            ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.oauthPreparationFailed
            : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      }
    },
  }
}

export const agentRouterProvider = createAgentRouterProvider({
  loginAccount,
  recordLoginProviderEvidence,
  fetchStatus: async (context) =>
    await fetchAgentRouterPublicStatus(
      {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: context.account?.site_url ?? context.request!.baseUrl,
        auth: { authType: AuthTypeEnum.None },
      },
      context.signal,
    ),
  createRequestId: () => safeRandomUUID("agentrouter-login-checkin"),
})
