import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import {
  fetchHqbCheckInStatus,
  performHqbCheckIn,
} from "~/services/apiService/sub2api/checkin/hqbCheckIn"
import { STANDALONE_CALENDARS } from "~/services/apiService/sub2api/checkin/standaloneCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  createUnconfirmedCheckInResult,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { createConfirmedCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import type {
  AutoCheckinProviderContext,
  AutoCheckinProviderReadContext,
} from "./contracts"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import { reserveStandaloneClaim } from "./standaloneClaim"
import { standaloneWalletCredit } from "./standaloneWalletCredit"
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

/** Share the discovery GET while keeping execution reads fresh. */
async function readStatus(
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const status = await fetchHqbCheckInStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
    context.discoveryReads,
  )
  return toSub2ApiCheckInStatus(status, status.observedAt)
}

/** A fresh widget observation authorizes the claim. Device time only bounds its lifetime. */
function admitWidgetClaim(proof: AutoCheckinProviderContext["statusProof"]) {
  if (
    proof?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
    proof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
    !("observedAt" in proof.evidence)
  )
    return

  const zone =
    AUTO_CHECKIN_METHOD_DEFINITIONS[AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn]
      .resetTimeZone
  const day = getDayKeyFromUnixSeconds(proof.evidence.observedAt / 1000, zone)
  const deadline = getCheckInDayDispatchDeadline(day, zone, Date.now())
  if (deadline) return { day, zone, deadline }
}

/** A checked flag alone cannot attribute a wallet grant to this submission. */
function confirmedWidgetResult(
  site: SiteAccount,
  amount: string,
  todayAmount: number,
) {
  const credited = parseDecimal(todayAmount)
  if (credited === undefined || compareDecimal(credited, amount) !== 0)
    return createConfirmedCheckInResult({
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    })
  return createConfirmedCheckInResult({
    status: CHECKIN_RESULT_STATUS.SUCCESS,
    awards: [standaloneWalletCredit(site, STANDALONE_CALENDARS.Hqb, amount)],
  })
}

export const hqbProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    revalidateDisabledStatusOnRun: true,
    requiresPositiveReadback: true,
    getReadiness: getSub2ApiCheckInReadiness,
    detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
    getStatus: readStatus,
    async checkIn(account, context, attempt) {
      const admission = admitWidgetClaim(context.statusProof)
      if (!admission)
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      const { day, zone, deadline } = admission
      const site = account as SiteAccount
      const request =
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
      try {
        const amount = await performHqbCheckIn(
          request,
          deadline,
          reserveStandaloneClaim(context, day, zone),
        )
        const observed = await fetchHqbCheckInStatus({
          ...request,
          observer: undefined,
        }).catch(() => undefined)
        if (!observed?.checkedInToday || observed.observedAt >= deadline)
          return createUnconfirmedCheckInResult(site)
        return withCheckInConfirmation(
          site,
          confirmedWidgetResult(site, amount, observed.todayAmount),
          {
            kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
            status: {
              ...toSub2ApiCheckInStatus(observed, observed.observedAt),
              resetTimeZone: zone,
            },
          },
        )
      } catch (error) {
        return mapSub2ApiCheckInMutationError(error, context, site)
      }
    },
  },
  { bindInitialRead: true },
)
