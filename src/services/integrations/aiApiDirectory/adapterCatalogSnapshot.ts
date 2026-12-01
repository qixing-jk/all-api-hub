import type { AccountSiteType } from "~/constants/siteType"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile/registry"
import { ACCOUNT_SITE_DEFINITION_SCOPES } from "~/services/accountSiteDefinitions/contracts"
import {
  getAccountSiteDefinitions,
  getAccountSiteOnboardingDefinitions,
} from "~/services/accountSiteDefinitions/registry"
import { AuthTypeEnum } from "~/types"

/** Public allowlist projection for aligning directory sites with local adapters. */
export function getAdapterCatalogSnapshot() {
  const onboardingNames = new Map<string, string | undefined>(
    getAccountSiteOnboardingDefinitions().map(({ siteType, displayName }) => [
      siteType,
      displayName,
    ]),
  )
  return getAccountSiteDefinitions().map((definition) => ({
    siteType: definition.siteType,
    supportStatus: definition.scopes.includes(
      ACCOUNT_SITE_DEFINITION_SCOPES.Managed,
    )
      ? definition.scopes.includes(ACCOUNT_SITE_DEFINITION_SCOPES.Account)
        ? "full_account"
        : "managed_site"
      : "full_account",
    defaultAuthType: definition.scopes.includes(
      ACCOUNT_SITE_DEFINITION_SCOPES.Account,
    )
      ? getAccountSiteProductProfile(definition.siteType as AccountSiteType)
          .auth.defaultAuthType
      : AuthTypeEnum.None,
    displayName:
      onboardingNames.get(definition.siteType) ??
      definition.onboarding?.displayName ??
      definition.siteType,
  }))
}
