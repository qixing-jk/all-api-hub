import { isAccountSiteType, SITE_TYPES } from "~/constants/siteType"
import {
  compatibleStoredUserHint,
  resolveNewApiStoredUserHint,
} from "~/services/accountBrowserSession/newApiStoredUserHint"
import { resolveStoredAccountUserIdentity } from "~/services/accounts/identity/accountIdentity"

import type { ContentSessionExtractor } from "../contracts"

export const compatibleUserContentSessionExtractor: ContentSessionExtractor = {
  id: "compatible-user",
  isUnverifiedFallback: true,
  canExtract: ({ siteTypeHint }) =>
    siteTypeHint !== SITE_TYPES.MIDCODE &&
    (resolveNewApiStoredUserHint(siteTypeHint).isPresent() ||
      compatibleStoredUserHint.isPresent()),
  async extract(context) {
    const primaryHint = resolveNewApiStoredUserHint(context.siteTypeHint)
    const user =
      primaryHint.read() ??
      (primaryHint === compatibleStoredUserHint
        ? null
        : compatibleStoredUserHint.read())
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
