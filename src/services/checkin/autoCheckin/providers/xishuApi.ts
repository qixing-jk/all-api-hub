import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import {
  fetchXishuApiCheckInStatus,
  performXishuApiCheckIn,
} from "~/services/apiService/sub2api/checkin/xishuApiCheckIn"
import {
  isXishuActivityRejection,
  XISHU_ACTIVITY_CODES,
  XISHU_CHECK_IN_ENDPOINT,
  XISHU_MESSAGE_LIMIT,
} from "~/services/apiService/sub2api/checkin/xishuApiCheckInProtocol"
import { getSafeErrorMessage } from "~/services/apiService/sub2api/redaction"
import { ApiError } from "~/services/apiTransport/errors"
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

const ACTIVITY_AWARDS = {
  Credits: {
    field: "record.amount",
    label: "credits",
    target: AWARD_TARGETS.Wallet,
  },
  Spins: {
    field: "record.bonus_spins_delta",
    label: "spins",
    target: AWARD_TARGETS.Entitlement,
  },
} as const

/** The site can display either ￥ or $. A display symbol does not establish conversion to account USD. */
function activityAwards(
  site: SiteAccount,
  receipt: Awaited<ReturnType<typeof performXishuApiCheckIn>>,
) {
  const awards = []
  const grant = (
    {
      field,
      label,
      target,
    }: (typeof ACTIVITY_AWARDS)[keyof typeof ACTIVITY_AWARDS],
    value: string | number,
  ) =>
    accountAward(site, {
      id: field,
      operation: XISHU_CHECK_IN_ENDPOINT,
      field,
      value,
      asset: {
        kind: ASSET_KINDS.Quota,
        id: `xishuapi:${new URL(site.site_url).origin}:${label}`,
        label,
        displayScale: 1,
        displayLabel: label,
      },
      target,
      fulfillment: AWARD_FULFILLMENT.Credited,
    })
  if (
    receipt.amount !== undefined &&
    (receipt.amount !== "0" || !receipt.spins)
  )
    awards.push(grant(ACTIVITY_AWARDS.Credits, receipt.amount))
  if (receipt.spins) awards.push(grant(ACTIVITY_AWARDS.Spins, receipt.spins))
  return awards.length ? awards : undefined
}

export const xishuApiProvider = withSub2ApiCheckInExecution({
  redactAdmissionCredentials: true,
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const status = await fetchXishuApiCheckInStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    )
    return {
      ...toSub2ApiCheckInStatus(status, context.observedAt),
      ...(status.availabilityMessage
        ? { availabilityMessage: status.availabilityMessage }
        : {}),
    }
  },
  async checkIn(account, context, attempt) {
    const status = context.statusProof
    if (
      status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      !("periodKey" in status.evidence) ||
      !status.evidence.periodKey
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const site = account as SiteAccount
    const day = status.evidence.periodKey
    if (context.mutationLifecycle)
      context.mutationLifecycle.admittedSiteDay = day
    try {
      const receipt = await performXishuApiCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
        day,
        {
          beforeRecoveredMutation: context.beforeRecoveredMutation,
          additionalSecrets: [
            ...(attempt?.admissionSecrets ?? []),
            site.sub2apiAuth?.refreshToken ?? "",
          ],
        },
      )
      return withCheckInConfirmation(
        site,
        {
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          messageKey: messages.checkinSuccessful,
          awards: activityAwards(site, receipt),
        },
        {
          kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
          status: toSub2ApiCheckInStatus(receipt.status, Date.now()),
        },
      )
    } catch (error) {
      if (error instanceof ApiError && !error.unattributedMessage) {
        if (error.upstreamCode === XISHU_ACTIVITY_CODES.AlreadyCheckedIn)
          return {
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            messageKey: messages.alreadyCheckedToday,
          }
        if (isXishuActivityRejection(error.upstreamCode))
          return {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode:
              error.upstreamCode === XISHU_ACTIVITY_CODES.Disabled
                ? AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED
                : AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
            rawMessage:
              getSafeErrorMessage(error.message).slice(
                0,
                XISHU_MESSAGE_LIMIT,
              ) || undefined,
          }
      }
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})
