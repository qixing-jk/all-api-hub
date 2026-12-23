import {
  ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import {
  BROWSER_LOGIN_SESSION_MODES,
  BROWSER_LOGIN_STATUS,
} from "~/constants/browserLogin"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { passwordLoginMethod } from "~/services/accountLogin/methods"
import {
  isAgentRouterLoginUrl,
  isAgentRouterSystemName,
} from "~/services/accountLogin/providers/agentrouter/config"
import { AGENT_ROUTER_ACCOUNT_LOGIN } from "~/services/accountSiteDefinitions/deployments"
import type {
  AccountLoginCapability,
  AccountLoginEvidence,
} from "~/services/apiAdapters/contracts/accountLogin"
import { createNewApiOAuthFlow } from "~/services/apiAdapters/newApi/account/browserOAuth"
import {
  LINUX_DO_OAUTH,
  NEW_API_OAUTH_PROVIDER_LABELS,
} from "~/services/apiService/newApiFamily/oauth/contracts"
import {
  buildGithubAuthorizeUrl,
  buildLinuxDoAuthorizeUrl,
} from "~/services/apiService/newApiFamily/oauth/discovery"
import { fetchNewApiLoginMethods } from "~/services/apiService/newApiFamily/oauth/publicStatus"
import {
  createBrowserOAuthContext,
  type AuthorizationReminder,
  type BrowserOAuthFlow,
} from "~/services/browserOAuth/browserOAuth"
import { isRecord } from "~/utils/core/object"

import { loginNewApiWithPassword } from "./passwordLogin"

const LINUX_DO_LOGIN_ORIGINS = new Set([
  "https://linux.do",
  LINUX_DO_OAUTH.origin,
])

/** Adapts the canonical deployment's actions and responses to the shared browser flow. */
export function createAgentRouterOAuthFlow(
  provider: (typeof AGENT_ROUTER_ACCOUNT_LOGIN.methods)[number],
  reminder?: AuthorizationReminder,
): BrowserOAuthFlow<AccountLoginEvidence> {
  const flow = createNewApiOAuthFlow({
    ...AGENT_ROUTER_ACCOUNT_LOGIN,
    provider,
  })
  return {
    ...flow,
    id: `agentrouter-${provider}`,
    authorizationGuard: {
      ...flow.authorizationGuard,
      reminder,
      // A fresh login can grant today's check-in before the callback is seen.
      approvalMayCheckIn: reminder?.checkIn,
      isLoginPage:
        provider === ACCOUNT_LOGIN_PROVIDERS.LinuxDo
          ? (url) =>
              LINUX_DO_LOGIN_ORIGINS.has(url.origin) &&
              /^\/login\/?$/.test(url.pathname)
          : undefined,
    },
    displayName: AGENT_ROUTER_ACCOUNT_LOGIN.displayName,
    prepareAction: RuntimeActionIds.ContentPrepareAgentRouterOAuth,
    prepareDetails: { loginProvider: provider },
    completeAction: RuntimeActionIds.ContentCompleteAgentRouterOAuth,
    clearEvidenceAction: RuntimeActionIds.ContentClearAgentRouterOAuthEvidence,
    parsePreparation(response) {
      if (!isRecord(response) || response.success !== true) return null
      const clientId =
        typeof response.clientId === "string" ? response.clientId : ""
      const state = typeof response.state === "string" ? response.state : ""
      try {
        return {
          authorizationUrl:
            provider === ACCOUNT_LOGIN_PROVIDERS.Github
              ? buildGithubAuthorizeUrl({ clientId, state })
              : buildLinuxDoAuthorizeUrl({ clientId, state }),
        }
      } catch {
        return null
      }
    },
  }
}

export const agentRouterAccountLogin: AccountLoginCapability = {
  methods: [
    passwordLoginMethod(),
    ...AGENT_ROUTER_ACCOUNT_LOGIN.methods.map((id) => ({
      id,
      label: NEW_API_OAUTH_PROVIDER_LABELS[id],
      browserIdentity: true as const,
      automaticCheckIn: true as const,
      configuration: { kind: ACCOUNT_LOGIN_CONFIGURATION_KINDS.None },
    })),
  ],
  supports: (account) => isAgentRouterLoginUrl(account.site_url),
  async discover(account) {
    if (!isAgentRouterLoginUrl(account.site_url)) return []
    const methods = await fetchNewApiLoginMethods(
      account.site_url,
      [...AGENT_ROUTER_ACCOUNT_LOGIN.methods, ACCOUNT_LOGIN_METHODS.Password],
      isAgentRouterSystemName,
    )
    return methods.map(({ provider, label }) => ({ id: provider, label }))
  },
  async login(request) {
    const { account, methodId, requestId, attended } = request
    if (!isAgentRouterLoginUrl(account.site_url)) {
      return { status: BROWSER_LOGIN_STATUS.Unsupported }
    }
    const expectedIdentity = String(account.account_info.id ?? "").trim()
    if (!expectedIdentity) return { status: BROWSER_LOGIN_STATUS.Failed }
    if (methodId === ACCOUNT_LOGIN_METHODS.Password)
      return loginNewApiWithPassword(
        request,
        AGENT_ROUTER_ACCOUNT_LOGIN.loginPath,
      )
    const provider = AGENT_ROUTER_ACCOUNT_LOGIN.methods.find(
      (implemented) => implemented === methodId,
    )
    if (!provider) return { status: BROWSER_LOGIN_STATUS.Unsupported }
    return createBrowserOAuthContext(
      createAgentRouterOAuthFlow(provider, {
        account: account.account_info.username?.trim() || expectedIdentity,
        checkIn: request.sessionMode === BROWSER_LOGIN_SESSION_MODES.Fresh,
      }),
    ).authenticate({
      origin: new URL(account.site_url).origin,
      expectedIdentity,
      requestId,
      abortSignal: request.abortSignal,
      ...(attended === undefined ? {} : { attended }),
    })
  },
}
