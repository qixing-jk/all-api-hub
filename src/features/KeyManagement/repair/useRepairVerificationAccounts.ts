import { useEffect, useMemo, useState } from "react"

import { hasUncertainRepairWrite } from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import { getOriginKey } from "~/services/accounts/accountKeyAutoProvisioning/repairOrigin"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { DisplaySiteData } from "~/types"
import type { AccountKeyRepairAccountResult } from "~/types/accountKeyAutoProvisioning"
import { onStorageChanged } from "~/utils/browser/storage"

const LOCAL_STORAGE_AREA = "local"

type SavedSite = Pick<
  AccountKeyRepairAccountResult,
  "siteType" | "siteUrlOrigin"
>

const needsVerification = (result: AccountKeyRepairAccountResult) =>
  result.timedOut && hasUncertainRepairWrite(result)

/** Watch saved identities once per dialog, only while a timed-out write can be checked. */
export function useRepairVerificationAccounts(
  active: boolean,
  enabledAccounts: DisplaySiteData[],
  results: AccountKeyRepairAccountResult[],
) {
  const watch = active && results.some(needsVerification)
  const [savedSites, setSavedSites] = useState<Map<string, SavedSite>>()
  useEffect(() => {
    if (!watch) {
      setSavedSites(undefined)
      return
    }

    let revision = 0
    const update = async () => {
      const current = ++revision
      const saved = await accountQueries.getEnabledAccounts()
      if (current !== revision) return
      const sites = new Map<string, SavedSite>()
      for (const account of saved) {
        sites.set(account.id, {
          siteType: account.site_type,
          siteUrlOrigin: getOriginKey(account.site_url),
        })
      }
      setSavedSites(sites)
    }
    const unsubscribe = onStorageChanged((changes, area) => {
      if (
        area === LOCAL_STORAGE_AREA &&
        changes[ACCOUNT_STORAGE_KEYS.ACCOUNTS]
      ) {
        void update()
      }
    })
    void update()
    return () => {
      revision++
      unsubscribe()
    }
  }, [watch])

  // The page snapshot can differ from both the saved account and the job.
  const byId = useMemo(
    () => new Map(enabledAccounts.map((account) => [account.id, account])),
    [enabledAccounts],
  )
  return (result: AccountKeyRepairAccountResult) => {
    if (!watch || !needsVerification(result)) return
    const saved = savedSites?.get(result.accountId)
    const account = byId.get(result.accountId)
    if (
      saved &&
      saved.siteType === result.siteType &&
      saved.siteUrlOrigin === result.siteUrlOrigin &&
      account &&
      account.siteType === result.siteType &&
      getOriginKey(account.baseUrl) === result.siteUrlOrigin
    ) {
      return account
    }
  }
}
