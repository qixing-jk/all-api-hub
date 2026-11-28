import type { SiteType } from "~/constants/siteType"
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
