import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { ACCOUNT_KEY_RECONCILIATION_OUTCOMES } from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"
import type { DisplaySiteData, SiteAccount } from "~/types"
import {
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  ACCOUNT_KEY_REPAIR_SKIP_REASONS,
  type AccountKeyRepairAccountResult,
  type AccountKeyRepairProgress,
  type AccountKeyRepairTarget,
} from "~/types/accountKeyAutoProvisioning"
import { normalizeUrlPathname, tryParseHttpUrl } from "~/utils/core/urlParsing"

import { getOriginKey } from "./repairOrigin"

/** Bind recovery to the saved account and provider principal without retaining credentials. */
export function repairTarget(
  account: SiteAccount | DisplaySiteData,
): AccountKeyRepairTarget {
  const stored = "site_url" in account
  const siteUrl = stored ? account.site_url : account.baseUrl
  const url = tryParseHttpUrl(siteUrl)
  return {
    accountId: account.id,
    siteType: stored ? account.site_type : account.siteType,
    siteUrlOrigin: getOriginKey(siteUrl),
    siteUrlPath: url ? normalizeUrlPathname(url.pathname) : undefined,
    userId:
      normalizeAccountIdentity(
        stored ? account.account_info.id : account.userId,
      ) ?? undefined,
  }
}

/** A missing provider identity cannot establish that a saved result still belongs to this account. */
export function matchesRepairTarget(
  target: AccountKeyRepairTarget,
  current?: AccountKeyRepairTarget,
) {
  return Boolean(
    target.userId &&
    current &&
    target.accountId === current.accountId &&
    target.siteType === current.siteType &&
    target.siteUrlOrigin === current.siteUrlOrigin &&
    target.siteUrlPath &&
    target.siteUrlPath === current.siteUrlPath &&
    target.userId === current.userId,
  )
}

/** A later provider error may mask an earlier unconfirmed create or rename. */
export function hasUncertainRepairWrite(result: AccountKeyRepairAccountResult) {
  const uncertain = ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain
  return (
    result.failure?.code === uncertain ||
    result.partialFailure?.code === uncertain ||
    result.errorMessage?.trim() === uncertain ||
    result.requirementResults.some(
      ({ outcome }) =>
        outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Uncertain ||
        outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.CoveredAfterUncertain,
    ) ||
    result.renameResults.some(
      ({ outcome }) =>
        outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
    )
  )
}

/** Keep failures first when a run settles, without moving rows during a check. */
export function needsRepairAttention({
  outcome,
}: AccountKeyRepairAccountResult) {
  return (
    outcome === ACCOUNT_KEY_REPAIR_OUTCOMES.Failed ||
    outcome === ACCOUNT_KEY_REPAIR_OUTCOMES.Partial ||
    outcome === ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked
  )
}

/** Only known input blocks may continue; unresolved writes must not be replayed. */
export function canContinueRepairWithUserInput(
  result: AccountKeyRepairAccountResult,
): boolean {
  if (
    result.failure?.code ===
      ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain ||
    result.requirementResults.some(
      (requirement) =>
        requirement.outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Uncertain,
    )
  )
    return false
  return (
    result.skipReason === ACCOUNT_KEY_REPAIR_SKIP_REASONS.OneTimeKey ||
    result.skipReason ===
      ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable ||
    result.requirementResults.some(
      (requirement) =>
        requirement.outcome ===
        ACCOUNT_KEY_RECONCILIATION_OUTCOMES.BlockedInputRequired,
    )
  )
}

/** Older snapshots have no evidence of permission. Mixed scopes grant it per account. */
export function repairRenamePermission(progress: AccountKeyRepairProgress) {
  const allowed = new Set(progress.renameAllowedAccountIds)
  return (id: string) =>
    progress.renameAutoTemplateTokens === true || allowed.has(id)
}

/** Keep dormant reads outside this run's queue and preserve their own name-sync choices. */
export function planRepairRecovery(
  source: AccountKeyRepairProgress,
  ids: string[],
  accounts: SiteAccount[],
  renameRequested: boolean,
) {
  const { retryIds, resumeIds } = getRepairRetryTargets(ids, accounts, source)
  const allowed = new Set([...retryIds, ...resumeIds])
  if (ids.some((id) => !allowed.has(id)))
    throw new Error("stale_repair_selection")
  const selected = new Set(ids)
  const deferred = (source.resumableAccounts ?? []).filter(
    ({ accountId }) => !selected.has(accountId),
  )
  const mayRename = repairRenamePermission(source)
  const permitted = [
    ...ids.filter((id) => renameRequested && mayRename(id)),
    ...deferred.map(({ accountId }) => accountId).filter(mayRename),
  ]
  const all = permitted.length === ids.length + deferred.length
  return {
    deferred,
    retained: source.results.filter(hasUncertainRepairWrite),
    renameAutoTemplateTokens: all,
    renameAllowedAccountIds: !all && permitted.length ? permitted : undefined,
  }
}

/** Apply the same recovery policy in the dialog and at background admission. */
export function getRepairRetryTargets(
  accountIds: string[],
  accounts: (SiteAccount | DisplaySiteData)[],
  progress: AccountKeyRepairProgress,
) {
  const selected = new Set(accountIds)
  const current = new Map(
    accounts
      .filter((account) => !account.disabled && selected.has(account.id))
      .map((account) => [account.id, repairTarget(account)]),
  )
  const matches = (target: AccountKeyRepairTarget) =>
    matchesRepairTarget(target, current.get(target.accountId))
  const retryIds = progress.results
    .filter(
      (result) =>
        matches(result) &&
        needsRepairAttention(result) &&
        !hasUncertainRepairWrite(result) &&
        !canContinueRepairWithUserInput(result),
    )
    .map((result) => result.accountId)
  const unfinishedIds =
    progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Completed ||
    progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled ||
    progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Failed
      ? (progress.resumableAccounts ?? [])
          .filter(matches)
          .map((target) => target.accountId)
      : []
  return {
    retryIds,
    resumeIds: unfinishedIds.length ? [...retryIds, ...unfinishedIds] : [],
  }
}
