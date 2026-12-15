import type { AccountSiteType } from "~/constants/siteType"

import {
  ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS,
  type AccountSiteModelListProfile,
} from "./contracts"
import { getAccountSiteProductProfile } from "./registry"

/**
 * Resolves Model List source-account policy for an account site type.
 */
export function getAccountSiteModelListProfile(
  siteType: AccountSiteType,
): AccountSiteModelListProfile {
  return { ...getAccountSiteProductProfile(siteType).modelList }
}

/** Identifies accounts whose model list is the account-visible plaza. */
export function isAccountVisiblePlazaModelList(
  siteType: AccountSiteType,
): boolean {
  return (
    getAccountSiteModelListProfile(siteType).presentation ===
    ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS.ACCOUNT_VISIBLE_PLAZA
  )
}
