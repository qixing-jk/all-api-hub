import {
  BROWSER_LOGIN_SESSION_KEYS,
  BROWSER_LOGIN_STATUS,
} from "~/constants/browserLogin"
import {
  BROWSER_OAUTH_COMPLETION_STATUS,
  BROWSER_OAUTH_CONTENT_FAILURE_REASONS,
  BROWSER_OAUTH_REQUEST_FAILURE_REASONS,
} from "~/constants/browserOAuth"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import type { AccountLoginEvidence } from "~/services/apiAdapters/contracts/accountLogin"
import { captureNewApiLoginCookieCredential } from "~/services/apiAdapters/newApi/account/cookieCredential"
import {
  LINUX_DO_OAUTH,
  NEW_API_OAUTH_PROVIDER_LABELS,
  NEW_API_OAUTH_PROVIDERS,
  type NewApiOAuthProvider,
} from "~/services/apiService/newApiFamily/oauth/contracts"
import {
  type AuthorizationReminder,
  type BrowserOAuthCompletion,
  type BrowserOAuthFlow,
} from "~/services/browserOAuth/browserOAuth"
import { isRecord } from "~/utils/core/object"

/** Maps account login identity and optional evidence into the browser contract. */
function parseCompletion(
  response: unknown,
): BrowserOAuthCompletion<AccountLoginEvidence> {
  const record = isRecord(response) ? response : null
  if (
    record?.reason === BROWSER_OAUTH_CONTENT_FAILURE_REASONS.IdentityMismatch
  ) {
    return { status: BROWSER_LOGIN_STATUS.IdentityMismatch }
  }
  const identity =
    typeof record?.userId === "string" ? record.userId.trim() : ""
  if (record?.success !== true || !identity) {
    return {
      status: BROWSER_OAUTH_COMPLETION_STATUS.Invalid,
      ...(typeof record?.message === "string"
        ? { message: record.message }
        : {}),
    }
  }
  return {
    status: BROWSER_OAUTH_COMPLETION_STATUS.Verified,
    identity,
    evidence:
      typeof record.checkedIn === "boolean"
        ? { checkedIn: record.checkedIn }
        : {},
  }
}

/** Adapts the New API protocol to the generic browser executor using site policy. */
export function createNewApiOAuthFlow(input: {
  provider: NewApiOAuthProvider
  reminder?: AuthorizationReminder
  loginPath: string
  userIdHeader: string
  completionPaths: readonly string[]
}): BrowserOAuthFlow<AccountLoginEvidence> {
  const { provider } = input
  return {
    id: `new-api-${provider}`,
    concurrencyKey: BROWSER_LOGIN_SESSION_KEYS.NewApi,
    displayName: "New API",
    authorizationGuard: {
      reminder: input.reminder,
      provider: NEW_API_OAUTH_PROVIDER_LABELS[provider],
    },
    loginPath: input.loginPath,
    captureCredential: captureNewApiLoginCookieCredential,
    prepareAction: RuntimeActionIds.ContentPrepareNewApiOAuth,
    prepareDetails: {
      loginProvider: provider,
      userIdHeader: input.userIdHeader,
      completionPaths: input.completionPaths,
    },
    completeAction: RuntimeActionIds.ContentCompleteNewApiOAuth,
    clearEvidenceAction: RuntimeActionIds.ContentClearNewApiOAuthEvidence,
    ...(provider === NEW_API_OAUTH_PROVIDERS.LinuxDo
      ? {
          authorizationInteraction: {
            action: RuntimeActionIds.ContentApproveLinuxDoOAuth,
            isInteractionUrl(current: URL, requested: URL) {
              return (
                current.origin === LINUX_DO_OAUTH.origin &&
                current.origin === requested.origin &&
                current.pathname === LINUX_DO_OAUTH.path &&
                current.pathname === requested.pathname &&
                current.searchParams.get("client_id") ===
                  requested.searchParams.get("client_id") &&
                current.searchParams.get("state") ===
                  requested.searchParams.get("state")
              )
            },
          },
        }
      : {}),
    parsePreparation(response) {
      const record = isRecord(response) ? response : null
      if (
        record?.reason === BROWSER_OAUTH_CONTENT_FAILURE_REASONS.Unsupported ||
        record?.reason === BROWSER_OAUTH_REQUEST_FAILURE_REASONS.Uncertain
      ) {
        return { status: record.reason }
      }
      return record?.success === true &&
        typeof record.authorizationUrl === "string"
        ? { authorizationUrl: record.authorizationUrl }
        : null
    },
    parseCompletion,
    isAuthorizationUrl(url) {
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !url.searchParams.get("state") ||
        !url.searchParams.get("client_id")
      )
        return false
      if (provider === NEW_API_OAUTH_PROVIDERS.Github)
        return (
          url.origin === "https://github.com" &&
          url.pathname === "/login/oauth/authorize"
        )
      if (provider === NEW_API_OAUTH_PROVIDERS.LinuxDo)
        return (
          url.origin === LINUX_DO_OAUTH.origin &&
          url.pathname === LINUX_DO_OAUTH.path
        )
      if (provider === NEW_API_OAUTH_PROVIDERS.Discord)
        return (
          url.origin === "https://discord.com" &&
          url.pathname === "/oauth2/authorize"
        )
      return provider === NEW_API_OAUTH_PROVIDERS.Oidc
    },
    isCompletionUrl(url, origin) {
      return (
        url.origin === origin && input.completionPaths.includes(url.pathname)
      )
    },
  }
}
