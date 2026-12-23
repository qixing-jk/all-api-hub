import type { AccountSiteType } from "~/constants/siteType"
import type { LoadedSub2ApiAuth } from "~/services/accounts/accountPersistence/request"
import {
  isCanonicalRequestyUrl,
  requestyOnboardingDefaults,
} from "~/services/apiAdapters/requesty/account/accountOnboarding"

type CredentialScope = Readonly<{ url: string; siteType: AccountSiteType }>

/** Keep the creation warning aligned with the credential sent to Requesty. */
export function resolveRequestyAccessToken(
  accessToken: string,
  scope: CredentialScope | null,
) {
  return !scope ||
    (isCanonicalRequestyUrl(scope.url) &&
      scope.siteType === requestyOnboardingDefaults.siteType)
    ? accessToken
    : undefined
}

type LoadedKimiAuth = Readonly<{
  accessToken: string
  refreshToken?: string
  organizationId?: string
}>

/** Owns credential provenance and the original authentication evidence used at save. */
export function createAccountCredentialEvidence() {
  let evidence: Readonly<{
    scope: CredentialScope | null
    hasAccessToken: boolean
    loadedKimiAuth: LoadedKimiAuth | undefined
    loadedSub2ApiAuth?: LoadedSub2ApiAuth
  }> = { scope: null, hasAccessToken: false, loadedKimiAuth: undefined }

  return {
    read: () => evidence,
    observeAccessToken(value: string) {
      evidence = { ...evidence, hasAccessToken: Boolean(value.trim()) }
    },
    rememberCredential(value: string, scope: CredentialScope) {
      const hasAccessToken = Boolean(value.trim())
      evidence = {
        ...evidence,
        hasAccessToken,
        scope: hasAccessToken ? { ...scope } : null,
      }
    },
    rememberScope(scope: CredentialScope) {
      evidence = { ...evidence, scope: { ...scope } }
    },
    acceptLoadedCredential({
      accessToken,
      scope,
      loadedKimiAuth,
      loadedSub2ApiAuth,
    }: {
      accessToken: string
      scope: CredentialScope
      loadedKimiAuth: LoadedKimiAuth | undefined
      loadedSub2ApiAuth?: LoadedSub2ApiAuth
    }) {
      evidence = {
        scope: { ...scope },
        hasAccessToken: Boolean(accessToken.trim()),
        loadedKimiAuth: loadedKimiAuth ? { ...loadedKimiAuth } : undefined,
        loadedSub2ApiAuth: loadedSub2ApiAuth
          ? { ...loadedSub2ApiAuth }
          : undefined,
      }
    },
    reset() {
      evidence = {
        scope: null,
        hasAccessToken: false,
        loadedKimiAuth: undefined,
      }
    },
  }
}
