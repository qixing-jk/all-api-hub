import {
  ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  ACCOUNT_LOGIN_CREDENTIAL_KINDS,
  ACCOUNT_LOGIN_METHODS,
} from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import { SITE_TYPES } from "~/constants/siteType"
import { passwordLoginMethod } from "~/services/accountLogin/methods"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import type {
  AccountLoginCapability,
  AccountLoginTarget,
} from "~/services/apiAdapters/contracts/accountLogin"
import { createSub2ApiOAuthFlow } from "~/services/apiAdapters/sub2api/auth/browserOAuth"
import { fetchSub2ApiPublicSettings } from "~/services/apiService/sub2api/account/publicSettings"
import {
  discoverSub2ApiOAuthMethods,
  getSub2ApiOAuthMethod,
  isSub2ApiOAuthProvider,
} from "~/services/apiService/sub2api/oauth/protocol"
import { normalizeSub2ApiLoginIdentity } from "~/services/apiService/sub2api/parsing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { authorizationReminder } from "~/services/browserOAuth/authorizationReminder"
import { createBrowserOAuthContext } from "~/services/browserOAuth/browserOAuth"
import { AuthTypeEnum } from "~/types/auth"

import { discardSub2ApiLoginCredential } from "./credentialCleanup"
import {
  captureSub2ApiLoginCredential,
  sub2ApiLoginCredentialRecovery,
} from "./loginCredential"
import { loginSub2ApiWithPassword } from "./passwordLogin"

/** Reads static method adoption and login navigation from the site definition. */
function loginPolicy() {
  const definition = getAccountSiteDefinition(SITE_TYPES.SUB2API)
  return {
    providers:
      definition?.accountLogin?.methods.filter(isSub2ApiOAuthProvider) ?? [],
    loginPath: definition?.onboarding?.routes.loginPath,
    password:
      definition?.accountLogin?.methods.includes(
        ACCOUNT_LOGIN_METHODS.Password,
      ) === true,
  }
}

/** Checks whether the account and registered policy can use Sub2API login. */
function supportsSub2ApiAccountLogin(account: AccountLoginTarget): boolean {
  if (account.site_type !== SITE_TYPES.SUB2API) return false
  const policy = loginPolicy()
  if (!policy.loginPath || policy.providers.length === 0) return false
  try {
    const url = new URL(account.site_url)
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      resolveDeploymentApiOrigin(url.origin) === url.origin
    )
  } catch {
    return false
  }
}

export const sub2ApiAccountLogin: AccountLoginCapability = {
  discardCredential: (account, credential) =>
    discardSub2ApiLoginCredential(account.site_url, credential),
  credentialRecovery: sub2ApiLoginCredentialRecovery,
  get methods() {
    const policy = loginPolicy()
    return [
      ...policy.providers.map((id) => ({
        ...getSub2ApiOAuthMethod(id),
        browserIdentity: true as const,
        configuration: { kind: ACCOUNT_LOGIN_CONFIGURATION_KINDS.None },
        credentialRecovery: ACCOUNT_LOGIN_CREDENTIAL_KINDS.Sub2ApiToken,
      })),
      ...(policy.password
        ? [
            {
              ...passwordLoginMethod(
                getAccountSiteDefinition(SITE_TYPES.SUB2API)?.accountLogin
                  ?.passwordIdentity,
              ),
              credentialRecovery: ACCOUNT_LOGIN_CREDENTIAL_KINDS.Sub2ApiToken,
            },
          ]
        : []),
    ]
  },
  supports: supportsSub2ApiAccountLogin,
  async discover(account) {
    if (!supportsSub2ApiAccountLogin(account)) return []
    const settings = await fetchSub2ApiPublicSettings({
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      baseUrl: new URL(account.site_url).origin,
      auth: { authType: AuthTypeEnum.None },
    })
    if (!settings)
      throw new Error("Sub2API login methods could not be discovered")
    const policy = loginPolicy()
    return [
      ...discoverSub2ApiOAuthMethods(settings, policy.providers),
      ...(policy.password
        ? [{ id: ACCOUNT_LOGIN_METHODS.Password, label: "Password" }]
        : []),
    ]
  },
  async login(request) {
    const { account, methodId, requestId, attended } = request
    if (!supportsSub2ApiAccountLogin(account))
      return { status: BROWSER_LOGIN_STATUS.Unsupported }
    const policy = loginPolicy()
    if (
      methodId === ACCOUNT_LOGIN_METHODS.Password &&
      policy.password &&
      policy.loginPath
    )
      return loginSub2ApiWithPassword(request, policy.loginPath)
    const provider = policy.providers.find((method) => method === methodId)
    if (!provider || !policy.loginPath)
      return { status: BROWSER_LOGIN_STATUS.Unsupported }
    const expectedIdentity = normalizeSub2ApiLoginIdentity(
      account.account_info.id,
    )
    if (!expectedIdentity || !requestId.trim())
      return { status: BROWSER_LOGIN_STATUS.Failed }
    const origin = new URL(account.site_url).origin
    const result = await createBrowserOAuthContext(
      createSub2ApiOAuthFlow({
        provider,
        reminder: authorizationReminder(request, expectedIdentity),
        origin,
        requestId,
        loginPath: policy.loginPath,
        captureCredential: captureSub2ApiLoginCredential,
      }),
    ).authenticate({
      origin,
      expectedIdentity,
      requestId,
      abortSignal: request.abortSignal,
      captureCredential: request.captureCredential,
      onAuthenticated: request.onAuthenticated,
      ...(attended === undefined ? {} : { attended }),
    })
    return result.status === BROWSER_LOGIN_STATUS.Authenticated
      ? {
          status: BROWSER_LOGIN_STATUS.Authenticated,
          identity: result.identity,
          ...(result.credential ? { credential: result.credential } : {}),
        }
      : result
  },
}
