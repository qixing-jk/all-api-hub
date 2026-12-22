import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  DATED_CHECK_IN_RESULT_KINDS,
  type createDatedCheckIn,
} from "~/services/apiService/sub2api/checkin/datedCheckIn"
import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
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
  readUsdAwards,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

/** Share admission, dated confirmation and wallet credit while retaining each receipt field. */
export function createDatedCheckInProvider(
  {
    endpoint,
    fetchStatus,
    performClaim,
  }: ReturnType<typeof createDatedCheckIn>,
  awardField: string,
) {
  const toStatus = (status: Awaited<ReturnType<typeof fetchStatus>>) => ({
    ...toSub2ApiCheckInStatus(status, status.observedAt),
    resetTimeZone: status.resetTimeZone,
  })
  const readStatus = async (
    context: AutoCheckinProviderReadContext,
    auth?: Sub2ApiCheckInStatusAuth,
  ) =>
    toStatus(
      await fetchStatus(
        createSub2ApiCheckInReadRequest(context),
        auth,
        context.discoveryReads,
      ),
    )

  return withSub2ApiCheckInExecution(
    {
      requiresAuthoritativeStatusBeforeMutation: true,
      getReadiness: getSub2ApiCheckInReadiness,
      detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
      getStatus: readStatus,
      async checkIn(account, context, attempt) {
        const status = context.statusProof
        if (
          status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
          status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
          !("observedAt" in status.evidence) ||
          !status.resetTimeZone
        )
          return failedSub2ApiCheckIn(
            AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
          )
        const site = account as SiteAccount
        try {
          const result = await performClaim(
            attempt?.request ??
              createSub2ApiCheckInMutationRequest(site, context),
            {
              enabled: true,
              checkedInToday: false,
              observedAt: status.evidence.observedAt,
              resetTimeZone: status.resetTimeZone,
            },
            {
              revalidateAccount: context.beforeRecoveredMutation,
              onAdmitted: async (mutation) => {
                await context.mutationLifecycle?.reserveClaim?.(mutation)
                if (context.mutationLifecycle)
                  context.mutationLifecycle.admittedMutation = mutation
              },
            },
          )
          if (result.kind === DATED_CHECK_IN_RESULT_KINDS.Observed)
            return withCheckInConfirmation(
              site,
              result.status.checkedInToday
                ? {
                    status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                    messageKey: messages.alreadyCheckedToday,
                  }
                : failedSub2ApiCheckIn(
                    AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
                  ),
              {
                kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
                status: toStatus(result.status),
              },
            )
          const confirmation = {
            kind: CHECK_IN_CONFIRMATION_KINDS.Response,
            completedAt: result.completedAt,
            resetTimeZone: result.resetTimeZone,
          } as const
          return withCheckInConfirmation(
            site,
            result.kind === DATED_CHECK_IN_RESULT_KINDS.AlreadyChecked
              ? {
                  status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                  messageKey: messages.alreadyCheckedToday,
                }
              : {
                  status: CHECKIN_RESULT_STATUS.SUCCESS,
                  messageKey: messages.checkinSuccessful,
                  awards: readUsdAwards(site, result.amount, {
                    operation: endpoint,
                    field: awardField,
                  }),
                },
            confirmation,
          )
        } catch (error) {
          return mapSub2ApiCheckInMutationError(error, context, site)
        }
      },
    },
    { bindInitialRead: true },
  )
}
