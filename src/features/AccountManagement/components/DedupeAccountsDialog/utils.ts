import type { TFunction } from "i18next"

import { ACCOUNT_DEDUPE_REASONS } from "~/services/accounts/identity/accountDedupe"
import { buildAccountDisplayNameMap } from "~/services/accounts/utils/accountDisplayName"
import type { SiteAccount } from "~/types"

import type { DedupeAccountsDialogGroup } from "./types"

/**
 * Build stable dedupe-dialog labels using the same global display-name rules as
 * the rest of the app.
 */
export function buildDedupeAccountLabelMap(
  accounts: readonly SiteAccount[],
): Map<string, string> {
  return buildAccountDisplayNameMap(accounts)
}

/** Formats the identity shared by accounts in one duplicate group. */
export function formatDedupeGroupIdentityLabel(
  key: DedupeAccountsDialogGroup["key"],
  t: TFunction,
): string {
  if (key.reason === ACCOUNT_DEDUPE_REASONS.SameCredential) {
    return `${key.siteType} · ${t("ui:dialog.dedupeAccounts.sameCredential")}`
  }
  return t("ui:dialog.dedupeAccounts.userId", { userId: key.userId })
}
