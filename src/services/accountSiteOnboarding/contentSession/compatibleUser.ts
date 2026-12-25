import { isAccountSiteType, SITE_TYPES } from "~/constants/siteType"
import {
  a6apiStoredUserHint,
  compatibleStoredUserHint,
  readStoredUserWithFallback,
  resolveNewApiStoredUserHint,
} from "~/services/accountBrowserSession/newApiStoredUserHint"
import { resolveStoredAccountUserIdentity } from "~/services/accounts/identity/accountIdentity"
import { A6API_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"

import type {
  ContentSessionExtractionContext,
  ContentSessionExtractor,
} from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

/** Bind deployment-specific onboarding hints to both the request and the live page. */
function resolveOnboardingHint({
  siteTypeHint,
  url,
}: ContentSessionExtractionContext) {
  if (
    siteTypeHint === SITE_TYPES.NEW_API &&
    matchesContentSessionOrigin(url, A6API_ORIGIN) &&
    location.origin === A6API_ORIGIN
  ) {
    return a6apiStoredUserHint
  }
  return resolveNewApiStoredUserHint(siteTypeHint)
}

export const compatibleUserContentSessionExtractor: ContentSessionExtractor = {
  id: compatibleStoredUserHint.kind,
  isUnverifiedFallback: true,
  canExtract: (context) =>
    context.siteTypeHint !== SITE_TYPES.MIDCODE &&
    (resolveOnboardingHint(context).isPresent() ||
      compatibleStoredUserHint.isPresent()),
  async extract(context) {
    const user = readStoredUserWithFallback(resolveOnboardingHint(context))
    if (!user) return null

    const siteType = isAccountSiteType(context.siteTypeHint)
      ? context.siteTypeHint
      : SITE_TYPES.UNKNOWN
    const identity = resolveStoredAccountUserIdentity(user, siteType)
    if (!identity) return null

    return {
      ...identity,
      ...(siteType !== SITE_TYPES.UNKNOWN ? { siteTypeHint: siteType } : {}),
    }
  },
}
