import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { VC_CHECK_IN_PAGE_PATH } from "~/services/accountSiteDefinitions/identifiers"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_KINDS,
  AWARD_RESTRICTIONS,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  fetchVcCheckInStatus,
  performVcCheckIn,
} from "~/services/apiService/sub2api/checkin/vcCheckIn"
import {
  VC_CHECK_IN_ENDPOINT,
  VC_CHECK_IN_GIFT_WALLET_ID,
  VC_CHECK_IN_RESULT_KINDS,
} from "~/services/apiService/sub2api/checkin/vcCheckInProtocol"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import {
  createSub2ApiStatusDetector,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

const toVcMethodStatus = (
  status: Awaited<ReturnType<typeof fetchVcCheckInStatus>>,
  requiresManualVerification?: boolean,
) => ({
  ...toSub2ApiCheckInStatus(status, status.observedAt),
  resetTimeZone: status.resetTimeZone,
  ...(requiresManualVerification ? { requiresManualVerification } : {}),
})

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const status = await fetchVcCheckInStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  return toVcMethodStatus(status)
}

export const vcProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    getReadiness: getSub2ApiCheckInReadiness,
    detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
    getStatus: readStatus,
    async checkIn(account, context, attempt) {
      const status = context.statusProof
      if (
        status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
      )
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      const site = account as SiteAccount
      try {
        const result = await performVcCheckIn(
          attempt?.request ??
            createSub2ApiCheckInMutationRequest(site, context),
          {
            revalidateAccount: context.beforeRecoveredMutation,
            onAdmitted: (mutation) => {
              if (context.mutationLifecycle)
                context.mutationLifecycle.admittedMutation = mutation
            },
          },
        )
        if (result.kind === VC_CHECK_IN_RESULT_KINDS.Observed) {
          const observed = result.status
          const outcome = observed.checkedInToday
            ? {
                status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                messageKey: messages.alreadyCheckedToday,
              }
            : !observed.enabled
              ? failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED)
              : {
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  reasonCode:
                    AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
                  messageKey: getAutoCheckinSkipReasonTranslationKey(
                    AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
                  ),
                  messageParams: {
                    checkInUrl: new URL(VC_CHECK_IN_PAGE_PATH, site.site_url)
                      .href,
                  },
                }
          return withCheckInConfirmation(site, outcome, {
            kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
            status: toVcMethodStatus(
              observed,
              result.requiresManualVerification,
            ),
          })
        }
        return withCheckInConfirmation(
          site,
          {
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            messageKey: messages.checkinSuccessful,
            awards: [
              accountAward(site, {
                id: "vc-gift",
                operation: VC_CHECK_IN_ENDPOINT,
                field: "record.amount",
                asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
                value: result.amount,
                scope: accountBalanceScope(
                  { baseUrl: site.site_url, accountId: site.id },
                  { walletId: VC_CHECK_IN_GIFT_WALLET_ID },
                ),
                target: AWARD_TARGETS.Wallet,
                fulfillment: AWARD_FULFILLMENT.Credited,
                kind: AWARD_KINDS.GiftCredit,
                restrictions: [
                  AWARD_RESTRICTIONS.EligibleGroupsOnly,
                  AWARD_RESTRICTIONS.NonWithdrawable,
                  AWARD_RESTRICTIONS.NonTransferable,
                ],
                ...(result.recordId
                  ? { event: { namespace: "vc-checkin", id: result.recordId } }
                  : {}),
              }),
            ],
          },
          {
            kind: CHECK_IN_CONFIRMATION_KINDS.Response,
            completedAt: result.completedAt,
            resetTimeZone: result.resetTimeZone,
          },
        )
      } catch (error) {
        return mapSub2ApiCheckInMutationError(error, context, site)
      }
    },
  },
  { bindInitialRead: true },
)
