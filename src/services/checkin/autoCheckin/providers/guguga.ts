import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_KINDS,
  AWARD_TARGETS,
  BALANCE_VALIDITY_KINDS,
} from "~/services/amounts/financialConstants"
import {
  fetchGugugaCheckInStatus,
  performGugugaCheckIn,
  type GugugaActivity,
} from "~/services/apiService/sub2api/checkin/gugugaCheckIn"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import type { KnownCheckInMethodStatus } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"
import type { AutoCheckinProviderOutcome } from "./types"

type Receipt = Awaited<ReturnType<typeof performGugugaCheckIn>>

/** Check-in credit has its own wallet and may expire independently of the account balance. */
function readAwards(site: SiteAccount, grant?: Receipt["grant"]) {
  if (grant?.amount === undefined) return undefined
  return [
    accountAward(site, {
      id: "reward_balance",
      field: grant.field,
      operation: grant.endpoint,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      value: grant.amount,
      scope: accountBalanceScope(
        { baseUrl: site.site_url, accountId: site.id },
        { walletId: "guguga:checkin_reward_balance" },
      ),
      target: AWARD_TARGETS.Wallet,
      kind: AWARD_KINDS.GiftCredit,
      fulfillment: AWARD_FULFILLMENT.Credited,
      validity:
        grant.expiresAt === undefined
          ? undefined
          : { kind: BALANCE_VALIDITY_KINDS.Expires, at: grant.expiresAt },
    }),
  ]
}

// Bind the dynamic route and configuration to the exact admission read. Never
// persist them or share the latest activity between concurrent accounts.
const activities = new WeakMap<KnownCheckInMethodStatus, GugugaActivity>()

export const gugugaProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    getReadiness: getSub2ApiCheckInReadiness,
    async getStatus(context, auth) {
      const status = await fetchGugugaCheckInStatus(
        createSub2ApiCheckInReadRequest(context),
        auth,
      )
      const proof = toSub2ApiCheckInStatus(status, status.observedAt)
      if (status.enabled && !status.checkedInToday)
        activities.set(proof, status.activity)
      return proof
    },
    async checkIn(account, context, attempt) {
      const proof = context.statusProof
      const activity = proof && activities.get(proof)
      if (
        !activity ||
        proof?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        proof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
      )
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      activities.delete(proof)
      const site = account as SiteAccount
      const request =
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
      let outcome: AutoCheckinProviderOutcome
      let receipt: Receipt | undefined
      try {
        receipt = await performGugugaCheckIn(request, activity, {
          beforeRecoveredMutation: context.beforeRecoveredMutation,
        })
        outcome = {
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          messageKey: messages.checkinSuccessful,
          awards: readAwards(site, receipt.grant),
        }
      } catch (error) {
        outcome = mapSub2ApiCheckInMutationError(error, context, site)
        if (outcome.status !== CHECKIN_RESULT_STATUS.UNCERTAIN) return outcome
      }

      const observed = await fetchGugugaCheckInStatus({
        ...request,
        observer: undefined,
      }).catch(() => undefined)
      // An activity replacement or a new day cannot confirm a lost claim.
      const sameActivity =
        observed?.activity.id === activity.id &&
        observed.activity.day === activity.day
      if (
        sameActivity &&
        (observed.checkedInToday ||
          outcome.status === CHECKIN_RESULT_STATUS.UNCERTAIN)
      ) {
        const awards = outcome.awards ?? readAwards(site, observed.grant)
        return withCheckInConfirmation(
          site,
          { ...outcome, awards },
          {
            kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
            status: toSub2ApiCheckInStatus(observed, observed.observedAt),
          },
        )
      }
      // Dispatch and participation_date both match the admitted Shanghai day.
      // A late receipt or readback can arrive after that day's reset.
      return receipt
        ? withCheckInConfirmation(site, outcome, {
            kind: CHECK_IN_CONFIRMATION_KINDS.Response,
            completedAt: receipt.submittedAt,
          })
        : withCheckInConfirmation(site, outcome, {
            kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable,
          })
    },
  },
  { bindInitialRead: true },
)
