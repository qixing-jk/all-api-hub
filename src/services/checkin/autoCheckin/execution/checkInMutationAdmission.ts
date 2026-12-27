import {
  CHECK_IN_EXECUTION_SKIP_REASONS,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { normalizeAccountSiteProfileUrlForOriginKey } from "~/services/accounts/accountSiteProfile/urls"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { readCheckInRoutePath } from "~/services/checkin/autoCheckin/configuration/routeOverrides"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import type { AutoCheckinMethodRegistration } from "~/services/checkin/autoCheckin/providers/registry"
import type { DisplaySiteData, SiteAccount } from "~/types"
import type { CheckInConfig, CheckInExecutionSkipReason } from "~/types/checkIn"

export const toProviderReadinessSkipReason = (
  reason:
    | typeof CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing
    | typeof CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
): CheckInExecutionSkipReason =>
  reason === CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing
    ? CHECK_IN_EXECUTION_SKIP_REASONS.CredentialsMissing
    : CHECK_IN_EXECUTION_SKIP_REASONS.AccountDataMissing

/** A saved account can be edited to point at another deployment or user. */
export function checkInAccountIdentity(
  account: SiteAccount | DisplaySiteData,
): string {
  const stored = "site_type" in account
  const siteType = stored ? account.site_type : account.siteType
  return JSON.stringify([
    siteType,
    normalizeAccountIdentity(
      stored ? account.account_info?.id : account.userId,
    ),
    normalizeAccountSiteProfileUrlForOriginKey({
      siteType,
      url: stored ? account.site_url : account.baseUrl,
    }),
  ])
}

export const hasSameCheckInAccountIdentity = (
  currentAccount: SiteAccount,
  latestAccount: SiteAccount,
): boolean =>
  latestAccount.id === currentAccount.id &&
  checkInAccountIdentity(latestAccount) ===
    checkInAccountIdentity(currentAccount)

/** Compare the routes that will be requested, regardless of override metadata. */
function hasSameCheckInRoute(
  registration: AutoCheckinMethodRegistration,
  expected: CheckInConfig,
  latest: CheckInConfig,
): boolean {
  const canonicalRoute = registration.provider.canonicalRoutePath
  return (
    !canonicalRoute ||
    readCheckInRoutePath(expected, registration.id, canonicalRoute) ===
      readCheckInRoutePath(latest, registration.id, canonicalRoute)
  )
}

/** Shared POST policy; callers own account reload and their failure presentation. */
export async function inspectCheckInMutationAdmission(input: {
  expectedAccount: SiteAccount
  account: SiteAccount | null
  registration: AutoCheckinMethodRegistration
  globalAutomaticExecutionEnabled: boolean
  loginProviderClaimedByAnother?: boolean
  isAutomaticExecutionEnabled?: () => Promise<boolean>
}): Promise<
  | { eligible: true; account: SiteAccount }
  | { eligible: false; reason: CheckInExecutionSkipReason }
> {
  const { account, expectedAccount, registration } = input
  const { id: methodId, provider } = registration
  const accountUnavailable = {
    eligible: false,
    reason: CHECK_IN_EXECUTION_SKIP_REASONS.AccountUnavailable,
  } as const
  if (
    !account ||
    !hasSameCheckInAccountIdentity(expectedAccount, account) ||
    !hasSameCheckInRoute(registration, expectedAccount.checkIn, account.checkIn)
  )
    return accountUnavailable

  const expectedToOwnStatus =
    provider.ownsStatusAdmission?.(expectedAccount) === true
  const ownsStatusAdmission = provider.ownsStatusAdmission?.(account) === true
  if (expectedToOwnStatus !== ownsStatusAdmission) return accountUnavailable

  const knowledge = account.checkIn.methodKnowledge.methods[methodId]
  // Session-owned providers obtain fresh status before POST; stale cache is not admission proof.
  const config =
    ownsStatusAdmission && knowledge?.status
      ? {
          ...account.checkIn,
          methodKnowledge: {
            ...account.checkIn.methodKnowledge,
            methods: {
              ...account.checkIn.methodKnowledge.methods,
              [methodId]: { ...knowledge, status: undefined },
            },
          },
        }
      : account.checkIn
  const state = inspectAccountCheckIn({
    config,
    siteType: account.site_type,
    siteUrl: account.site_url,
    authType: account.authType,
    accountDisabled: account.disabled,
    globalAutomaticExecutionEnabled: input.globalAutomaticExecutionEnabled,
    loginProviderClaimedByAnother: input.loginProviderClaimedByAnother,
  })
  if (!state.executionEligibility.eligible) {
    return { eligible: false, reason: state.executionEligibility.skipReason }
  }
  if (state.executionEligibility.methodId !== methodId) {
    return {
      eligible: false,
      reason: CHECK_IN_EXECUTION_SKIP_REASONS.MethodNotMatched,
    }
  }
  const readiness = provider.getReadiness(account)
  if (!readiness.ready) {
    return {
      eligible: false,
      reason: toProviderReadinessSkipReason(readiness.reason),
    }
  }
  if (
    input.isAutomaticExecutionEnabled &&
    !(await input.isAutomaticExecutionEnabled())
  ) {
    return {
      eligible: false,
      reason: CHECK_IN_EXECUTION_SKIP_REASONS.GlobalAutomaticExecutionDisabled,
    }
  }
  return { eligible: true, account }
}
