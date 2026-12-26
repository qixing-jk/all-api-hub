import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import {
  confirmedOmniAiCredit,
  fetchOmniAiCheckInStatus,
  performOmniAiCheckIn,
} from "~/services/apiService/sub2api/checkin/omniAiCheckIn"
import {
  STANDALONE_CLAIM_KINDS as claims,
  OMNIAI_RESET_TIME_ZONE as resetTimeZone,
  STANDALONE_CALENDARS,
} from "~/services/apiService/sub2api/checkin/standaloneCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  createUnconfirmedCheckInResult,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import { standaloneWalletCredit } from "./standaloneWalletCredit"
import {
  createSub2ApiStatusDetector,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  admitSub2ApiCheckInDay,
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

/** Keep the verified midnight boundary with the server day during execution. */
function methodStatus(
  status: Awaited<ReturnType<typeof fetchOmniAiCheckInStatus>>,
) {
  return { ...toSub2ApiCheckInStatus(status, status.observedAt), resetTimeZone }
}

/** Share the passive status GET during discovery only. */
async function readStatus(
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const status = await fetchOmniAiCheckInStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
    context.discoveryReads,
  )
  return methodStatus(status)
}

export const omniAiProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    // A cached pause lasts until another read confirms the operator resumed.
    revalidateDisabledStatusOnRun: true,
    requiresPositiveReadback: true,
    getReadiness: getSub2ApiCheckInReadiness,
    detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
    getStatus: readStatus,
    async checkIn(account, context, attempt) {
      const admission = admitSub2ApiCheckInDay(context)
      const deadline =
        admission &&
        getCheckInDayDispatchDeadline(admission.day, resetTimeZone, Date.now())
      if (!admission || !deadline)
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      const site = account as SiteAccount
      const request =
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
      const lifecycle = context.mutationLifecycle
      try {
        const result = await performOmniAiCheckIn(
          request,
          deadline,
          async () => {
            const mutation = { startedAt: Date.now(), resetTimeZone }
            await lifecycle?.reserveClaim?.({
              ...mutation,
              siteDay: admission.day,
            })
            if (
              context.beforeRecoveredMutation &&
              !(await context.beforeRecoveredMutation())
            )
              throw new Sub2ApiCheckInRecoveryBlockedError(
                SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
              )
            if (lifecycle) lifecycle.admittedMutation = mutation
          },
        )
        if (result.kind === claims.Paused)
          return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED)
        if (result.kind === claims.Denied)
          return failedSub2ApiCheckIn(
            AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
          )
        const observed = await fetchOmniAiCheckInStatus({
          ...request,
          observer: undefined,
        }).catch(() => undefined)
        if (!observed?.checkedInToday || observed.periodKey !== admission.day)
          return createUnconfirmedCheckInResult(site)
        const confirmation = {
          kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
          status: methodStatus(observed),
        } as const
        const at =
          result.kind === claims.Applied
            ? confirmedOmniAiCredit(observed, result.amount)
            : undefined
        if (result.kind === claims.Duplicate || at === undefined)
          return withCheckInConfirmation(
            site,
            {
              status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
              messageKey: messages.alreadyCheckedToday,
            },
            confirmation,
          )
        return withCheckInConfirmation(
          site,
          {
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            messageKey: messages.checkinSuccessful,
            awards: [
              standaloneWalletCredit(
                site,
                STANDALONE_CALENDARS.OmniAi,
                result.amount,
              ),
            ],
          },
          { ...confirmation, serverTime: at },
        )
      } catch (error) {
        return mapSub2ApiCheckInMutationError(error, context, site)
      }
    },
  },
  { bindInitialRead: true },
)
