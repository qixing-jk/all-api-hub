import { expect, it } from "vitest"

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { ACCOUNT_SITE_TYPE_ORDER } from "~/services/accountSiteDefinitions/definitions"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"

// Offline inventory only. These exceptions describe existing owners, never
// grant a source or trigger a second implementation against a live account.
function existingOwner(site: AccountSiteType) {
  switch (site) {
    case SITE_TYPES.ANYROUTER:
      return "native:authorized-cookie-login"
    case SITE_TYPES.SUB2API:
      return "native:session-renewal/authorized-login"
    case SITE_TYPES.KIMI:
    case SITE_TYPES.KIMI_GLOBAL:
    case SITE_TYPES.REFABLE:
      return "native:rotation"
    case SITE_TYPES.GRSAI:
    case SITE_TYPES.RIGHT_CODE:
      return "native:browser-resync"
    case SITE_TYPES.NOVITA:
    case SITE_TYPES.TEAMO_ROUTER:
      return "native:dual-credentials"
    case SITE_TYPES.NOFXONE:
      return "native:signed-out-cookie/operation"
    case SITE_TYPES.UNKNOWN:
      return "manual:unknown-protocol"
    default:
      return "unchanged:no-verified-shared-source"
  }
}

it("compares saved refresh and selected status with the pre-migration registry offline", () => {
  const rows = ACCOUNT_SITE_TYPE_ORDER.map((site) => {
    const account = getSiteTypeCapabilities(site).account
    const login = getAccountSiteDefinition(site)?.accountLogin
    const { auth } = getAccountSiteProductProfile(site)
    const plan = account?.refresh?.refreshAccount.savedRead
    if (plan) {
      expect(auth.allowedAuthTypes).toContain(plan.authType)
      expect(plan.followUp).toBe("checkInStatus")
    }
    return [
      site,
      auth.allowedAuthTypes.join("/"),
      account?.refresh ? "refresh" : "-",
      account?.bootstrap?.fetchUserInfo ? "identity" : "-",
      login?.supportsCredentialRecovery ? "login-if-enabled" : "-",
      plan
        ? `${plan.authType}:${plan.source}/${plan.lifetime}`
        : existingOwner(site),
    ].join(" | ")
  })
  expect(rows).toMatchSnapshot()
})
