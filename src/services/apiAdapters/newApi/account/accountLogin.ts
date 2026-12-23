import {
  ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  ACCOUNT_LOGIN_CREDENTIAL_KINDS,
  ACCOUNT_LOGIN_METHODS,
} from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import type { AccountSiteType } from "~/constants/siteType"
import { passwordLoginMethod } from "~/services/accountLogin/methods"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import type {
  AccountLoginCapability,
  AccountLoginTarget,
} from "~/services/apiAdapters/contracts/accountLogin"
import { createNewApiOAuthFlow } from "~/services/apiAdapters/newApi/account/browserOAuth"
import { loginNewApiWithPassword } from "~/services/apiAdapters/newApi/account/passwordLogin"
import {
  NEW_API_OAUTH_PROVIDER_LABELS,
  type NewApiOAuthProvider,
} from "~/services/apiService/newApiFamily/oauth/contracts"
import { isNewApiLoginProvider } from "~/services/apiService/newApiFamily/oauth/discovery"
import { fetchNewApiLoginMethods } from "~/services/apiService/newApiFamily/oauth/publicStatus"
import { authorizationReminder } from "~/services/browserOAuth/authorizationReminder"
import { createBrowserOAuthContext } from "~/services/browserOAuth/browserOAuth"

/** Explicit protocol adoption, independent of the wider API compatibility bucket. */
export function createNewApiAccountLogin(
  siteType: AccountSiteType,
): AccountLoginCapability | undefined {
  const definition = getAccountSiteDefinition(siteType)
  const config = definition?.accountLogin
  const protocol = config?.protocols?.newApi
  const loginPath = definition?.onboarding?.routes.loginPath
  if (!config || !protocol || !loginPath) return undefined
  const providers = config.methods.filter(
    (
      method,
    ): method is typeof ACCOUNT_LOGIN_METHODS.Password | NewApiOAuthProvider =>
      method === ACCOUNT_LOGIN_METHODS.Password ||
      isNewApiLoginProvider(method),
  )
  if (providers.length === 0) return undefined
  const supports = (account: AccountLoginTarget) => {
    try {
      const url = new URL(account.site_url)
      return (
        account.site_type === siteType &&
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password
      )
    } catch {
      return false
    }
  }
  return {
    methods: providers.map((id) => ({
      ...(id === ACCOUNT_LOGIN_METHODS.Password
        ? passwordLoginMethod(config.passwordIdentity)
        : {
            id,
            label: NEW_API_OAUTH_PROVIDER_LABELS[id],
            browserIdentity: true as const,
            configuration: { kind: ACCOUNT_LOGIN_CONFIGURATION_KINDS.None },
          }),
      credentialRecovery: ACCOUNT_LOGIN_CREDENTIAL_KINDS.Cookie,
    })),
    async discover(account) {
      if (!supports(account)) return []
      const methods = await fetchNewApiLoginMethods(account.site_url, providers)
      return methods.map(({ provider, label }) => ({ id: provider, label }))
    },
    supports,
    async login(request) {
      const provider = providers.find(
        (candidate) => candidate === request.methodId,
      )
      if (!supports(request.account) || !provider)
        return { status: BROWSER_LOGIN_STATUS.Unsupported }
      if (provider === ACCOUNT_LOGIN_METHODS.Password)
        return loginNewApiWithPassword(request, loginPath)
      const expectedIdentity = String(
        request.account.account_info.id ?? "",
      ).trim()
      if (!expectedIdentity) return { status: BROWSER_LOGIN_STATUS.Failed }
      return createBrowserOAuthContext(
        createNewApiOAuthFlow({
          ...protocol,
          provider,
          reminder: authorizationReminder(request, expectedIdentity),
          loginPath,
        }),
      ).authenticate({
        origin: new URL(request.account.site_url).origin,
        expectedIdentity,
        requestId: request.requestId,
        captureCredential: request.captureCredential,
        onAuthenticated: request.onAuthenticated,
        abortSignal: request.abortSignal,
        ...(request.attended === undefined
          ? {}
          : { attended: request.attended }),
      })
    },
  }
}
