import type { SiteType } from "~/constants/siteType"
import type { AccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"

/** Selects the API key from a stored account credential using the site's policy. */
export function getAccountKeyAuthenticationSecret(
  credential: string | undefined,
  siteType?: SiteType,
): string | undefined {
  const select = siteType
    ? getSiteTypeCapabilities(siteType).account?.persistence
        ?.getKeyAuthenticationSecret
    : undefined
  const secret = (select ? select(credential) : credential)?.trim()
  return secret && hasUsableApiTokenKey(secret) ? secret : undefined
}

/** Only a provider-confirmed account key may use the API key from its stored credential. */
export function getInHandResourceSecret(
  key: AccountKeyResourceRuntimeKey,
  token: string | undefined,
) {
  if (hasUsableApiTokenKey(key.secret)) return key.secret
  return key.accountCredential
    ? getAccountKeyAuthenticationSecret(token, key.siteType)
    : undefined
}
