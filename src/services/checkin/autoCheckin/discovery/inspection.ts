import {
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import type { AccountSiteType } from "~/constants/siteType"
import {
  getCheckInSiteAttribution,
  inspectCheckInMethods,
  shouldAutomaticallyDiscoverCheckIn,
} from "~/services/checkin/autoCheckin/domain"
import { getAutoCheckinCandidateMethodIds } from "~/services/checkin/autoCheckin/providers/registry"
import type { AuthTypeEnum, SiteAccount } from "~/types"
import type {
  CheckInAccountState,
  CheckInConfig,
  CheckInMethodId,
} from "~/types/checkIn"

/** Derives the canonical check-in projection without loading providers. */
export function inspectAccountCheckIn(input: {
  config: CheckInConfig
  siteType: AccountSiteType
  siteUrl?: string
  authType?: AuthTypeEnum
  accountDisabled?: boolean
  globalAutomaticExecutionEnabled?: boolean
  loginProviderClaimedByAnother?: boolean
}): CheckInAccountState {
  return inspectCheckInMethods({
    config: input.config,
    candidateMethodIds: getAutoCheckinCandidateMethodIds(
      input.siteType,
      input.siteUrl,
      input.authType,
    ),
    accountDisabled: input.accountDisabled,
    globalAutomaticExecutionEnabled: input.globalAutomaticExecutionEnabled,
    loginProviderClaimedByAnother: input.loginProviderClaimedByAnother,
  })
}

/**
 * Returns whether an enabled account has automatic execution intent and a
 * usable selected registration. Provider readiness and daily Status remain
 * separate projections.
 */
export function isAutomaticCheckInConfiguredForAccount(input: {
  config: CheckInConfig
  siteType: AccountSiteType
  siteUrl?: string
  accountDisabled?: boolean
}): boolean {
  const selectionState = inspectAccountCheckIn(input).selectionState
  return (
    input.accountDisabled !== true &&
    input.config.automaticExecutionEnabled &&
    selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
  )
}

/** Returns the selected registered method without applying execution intent. */
export function resolveSelectedCheckInMethod(input: {
  config: CheckInConfig
  siteType: AccountSiteType
  siteUrl?: string
}): CheckInMethodId | null {
  const selection = inspectAccountCheckIn(input).selectionState
  return selection.status === CHECK_IN_SELECTION_STATUSES.Selected
    ? selection.methodId
    : null
}

/** Projects the selected method's persisted Status for ordinary consumers. */
export function getSelectedCheckInStatus(input: {
  config: CheckInConfig
  siteType: AccountSiteType
  siteUrl?: string
}) {
  const methodId = resolveSelectedCheckInMethod(input)
  return methodId
    ? input.config.methodKnowledge.methods[methodId]?.status
    : null
}

/** Attribute a local result using the selected method's saved reset calendar. */
export function getAccountCheckInAttribution(
  account: SiteAccount,
  timestamp: number,
  selectedMethodId?: CheckInMethodId,
): { siteDay?: string; resetTimeZone?: string; methodId?: CheckInMethodId } {
  const config = account.checkIn
  if (!config) return {}
  const methodId =
    selectedMethodId ??
    resolveSelectedCheckInMethod({
      config,
      siteType: account.site_type,
      siteUrl: account.site_url,
    })
  if (!methodId) return {}
  const status = config.methodKnowledge.methods[methodId]?.status
  const lastKnown =
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown
      ? status.lastKnown
      : status
  const resetTimeZone = lastKnown?.resetTimeZone
  return {
    methodId,
    ...getCheckInSiteAttribution(methodId, timestamp, resetTimeZone),
  }
}

/** Applies automatic discovery policy to the account's current registry candidates. */
export function shouldAutomaticallyDiscoverAccountCheckIn(
  account: SiteAccount,
  now?: number,
): boolean {
  return shouldAutomaticallyDiscoverCheckIn({
    config: account.checkIn,
    candidateMethodIds: getAutoCheckinCandidateMethodIds(
      account.site_type,
      account.site_url,
    ),
    accountDisabled: account.disabled,
    now,
  })
}
