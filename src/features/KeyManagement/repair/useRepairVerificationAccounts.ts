import { useEffect, useMemo, useState } from "react"

import {
  hasUncertainRepairWrite,
  matchesRepairTarget,
  repairTarget,
} from "~/services/accounts/accountKeyAutoProvisioning/repairRecovery"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { DisplaySiteData } from "~/types"
import type {
  AccountKeyRepairAccountResult,
  AccountKeyRepairTarget,
} from "~/types/accountKeyAutoProvisioning"
import { onStorageChanged } from "~/utils/browser/storage"

const LOCAL_STORAGE_AREA = "local"

const needsVerification = (result: AccountKeyRepairAccountResult) =>
  (result.timedOut || result.interruptedWrite) &&
  hasUncertainRepairWrite(result)

/** Watch saved identities once per dialog, only while an unresolved write can be checked. */
export function useRepairVerificationAccounts(
  active: boolean,
  enabledAccounts: DisplaySiteData[],
  results: AccountKeyRepairAccountResult[],
) {
  const watch = active && results.some(needsVerification)
  const [savedSites, setSavedSites] =
    useState<Map<string, AccountKeyRepairTarget>>()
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
      const sites = new Map<string, AccountKeyRepairTarget>()
      for (const account of saved) {
        sites.set(account.id, repairTarget(account))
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
      matchesRepairTarget(result, saved) &&
      account &&
      matchesRepairTarget(result, repairTarget(account))
    ) {
      return account
    }
  }
}
