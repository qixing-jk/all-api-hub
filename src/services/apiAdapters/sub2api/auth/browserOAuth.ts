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
import {
  buildSub2ApiOAuthStartUrl,
  getSub2ApiOAuthMethod,
  isSub2ApiOAuthCompletionUrl,
  type Sub2ApiOAuthProvider,
} from "~/services/apiService/sub2api/oauth/protocol"
import { normalizeSub2ApiLoginIdentity } from "~/services/apiService/sub2api/parsing"
import type {
  AuthorizationReminder,
  BrowserOAuthFlow,
} from "~/services/browserOAuth/browserOAuth"
import { isRecord } from "~/utils/core/object"

/** Sub2API owns its routes, response envelope and website Bearer session. */
export function createSub2ApiOAuthFlow(input: {
  provider: Sub2ApiOAuthProvider
  origin: string
  requestId: string
  reminder?: AuthorizationReminder
  loginPath: string
  captureCredential?: BrowserOAuthFlow<undefined>["captureCredential"]
}): BrowserOAuthFlow<undefined> {
  return {
    id: "sub2api-" + input.provider,
    concurrencyKey: BROWSER_LOGIN_SESSION_KEYS.Sub2Api,
    displayName: "Sub2API",
    authorizationGuard: {
      reminder: input.reminder,
      provider: getSub2ApiOAuthMethod(input.provider).label,
      // The backend selects the IdP. Recognize a redirected OAuth request
      // for read-only protection checks, never for an approval or callback.
      isAuthorizationRedirect: (url) =>
        url.protocol === "https:" &&
        url.origin !== input.origin &&
        !!url.searchParams.get("state") &&
        !!(url.searchParams.get("client_id") || url.searchParams.get("appid")),
    },
    loginPath: input.loginPath,
    captureCredential: input.captureCredential,
    prepareAction: RuntimeActionIds.ContentPrepareSub2ApiOAuth,
    prepareDetails: { loginProvider: input.provider },
    completeAction: RuntimeActionIds.ContentCompleteSub2ApiOAuth,
    clearEvidenceAction: RuntimeActionIds.ContentClearSub2ApiOAuthEvidence,
    parsePreparation(response) {
      if (!isRecord(response)) return null
      if (response.success === true) {
        return typeof response.authorizationUrl === "string"
          ? { authorizationUrl: response.authorizationUrl }
          : null
      }
      if (
        response.reason ===
        BROWSER_OAUTH_CONTENT_FAILURE_REASONS.InteractionRequired
      ) {
        return { status: BROWSER_LOGIN_STATUS.InteractionRequired }
      }
      if (response.reason === BROWSER_OAUTH_CONTENT_FAILURE_REASONS.Unsupported)
        return { status: BROWSER_LOGIN_STATUS.Unsupported }
      if (response.reason === BROWSER_OAUTH_REQUEST_FAILURE_REASONS.Uncertain) {
        return { status: BROWSER_LOGIN_STATUS.Uncertain }
      }
      return null
    },
    parseCompletion(response) {
      if (!isRecord(response))
        return { status: BROWSER_OAUTH_COMPLETION_STATUS.Invalid }
      if (
        response.reason ===
        BROWSER_OAUTH_CONTENT_FAILURE_REASONS.IdentityMismatch
      ) {
        return { status: BROWSER_LOGIN_STATUS.IdentityMismatch }
      }
      if (
        response.reason ===
        BROWSER_OAUTH_CONTENT_FAILURE_REASONS.InteractionRequired
      ) {
        return { status: BROWSER_LOGIN_STATUS.InteractionRequired }
      }
      const identity = normalizeSub2ApiLoginIdentity(response.identity)
      return response.success === true && identity
        ? {
            status: BROWSER_OAUTH_COMPLETION_STATUS.Verified,
            identity,
            evidence: undefined,
          }
        : { status: BROWSER_OAUTH_COMPLETION_STATUS.Invalid }
    },
    ...(input.provider === "linuxdo"
      ? {
          authorizationInteraction: {
            action: RuntimeActionIds.ContentApproveLinuxDoOAuth,
            isInteractionUrl(current: URL, requested: URL) {
              // The prepare response is the deployment's own exact start
              // route. The browser then follows the server's redirect to
              // LinuxDO. Bind that final page to the verified callback and
              // required OAuth parameters; the backend owns client_id/state.
              return (
                requested.href ===
                  buildSub2ApiOAuthStartUrl(
                    input.origin,
                    input.provider,
                    input.requestId,
                  ) &&
                current.protocol === "https:" &&
                current.origin === "https://connect.linux.do" &&
                current.pathname === "/oauth2/authorize" &&
                current.searchParams.get("response_type") === "code" &&
                current.searchParams.get("redirect_uri") ===
                  `${input.origin}/api/v1/auth/oauth/${input.provider}/callback` &&
                Boolean(current.searchParams.get("client_id")) &&
                Boolean(current.searchParams.get("state"))
              )
            },
          },
        }
      : {}),
    isAuthorizationUrl(url) {
      // Only navigate to the site's selected backend start route. The backend
      // owns the subsequent IdP redirect, so no client ID/state is fabricated here.
      return (
        url.href ===
        buildSub2ApiOAuthStartUrl(input.origin, input.provider, input.requestId)
      )
    },
    isCompletionUrl(url, origin) {
      return (
        origin === input.origin &&
        isSub2ApiOAuthCompletionUrl(url, origin, input.requestId)
      )
    },
  }
}
