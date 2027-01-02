import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  performXiaobaiCodeDailyCheckIn,
  probeXiaobaiCodeCheckInStatus,
  XIAOBAI_CODE_DAILY_CHECK_IN_ENDPOINT,
  XIAOBAI_CODE_DAILY_CHECK_IN_RESULT_KINDS,
  XIAOBAI_CODE_STATUS_OUTCOMES,
} from "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "~/services/checkin/autoCheckin/providers/shared"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { CheckInMethodUnknownReason } from "~/types/checkIn"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  readUsdAwards,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

const unknownStatus = (
  reason: CheckInMethodUnknownReason,
  attemptedAt: number,
) =>
  ({
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
    reason,
    attemptedAt,
  }) as const

const unsupportedDetection = (observedAt: number) =>
  ({
    outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
    evidence: {
      source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
      observedAt,
    },
  }) as const

const unknownDetection = (
  reason: CheckInMethodUnknownReason,
  attemptedAt: number,
) =>
  ({
    outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
    reason,
    attemptedAt,
  }) as const

const toXiaobaiStatus = (
  status: Parameters<typeof toSub2ApiCheckInStatus>[0] & {
    requiresManualVerification?: true
  },
  observedAt: number,
) => ({
  ...toSub2ApiCheckInStatus(status, observedAt),
  ...(status.requiresManualVerification
    ? { requiresManualVerification: true }
    : {}),
})

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  try {
    const probe = await probeXiaobaiCodeCheckInStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    )
    if (probe.outcome !== XIAOBAI_CODE_STATUS_OUTCOMES.Matched) {
      return unknownStatus(
        probe.outcome === XIAOBAI_CODE_STATUS_OUTCOMES.Unknown
          ? probe.reason
          : "invalid_response",
        context.observedAt,
      )
    }
    return toXiaobaiStatus(probe.status, context.observedAt)
  } catch (error) {
    return unknownStatus(
      getCheckInMethodUnknownReason(error),
      context.observedAt,
    )
  }
}

export const xiaobaiCodeProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,

    getReadiness: getSub2ApiCheckInReadiness,

    async detect(context, auth) {
      try {
        const probe = await probeXiaobaiCodeCheckInStatus(
          createSub2ApiCheckInReadRequest(context),
          auth,
        )
        if (probe.outcome === XIAOBAI_CODE_STATUS_OUTCOMES.Matched) {
          return {
            detection: {
              outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
              evidence: {
                source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                observedAt: context.observedAt,
              },
            },
            status: toXiaobaiStatus(probe.status, context.observedAt),
          }
        }
        return probe.outcome === XIAOBAI_CODE_STATUS_OUTCOMES.Unknown
          ? unknownDetection(probe.reason, context.observedAt)
          : unsupportedDetection(context.observedAt)
      } catch (error) {
        return unknownDetection(
          getCheckInMethodUnknownReason(error),
          context.observedAt,
        )
      }
    },

    getStatus: readStatus,

    async checkIn(account, context, attempt) {
      const status = context.statusProof
      if (
        status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
      ) {
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      }

      if (status.requiresManualVerification) {
        return failedSub2ApiCheckIn(
          AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        )
      }

      try {
        const result = await performXiaobaiCodeDailyCheckIn(
          attempt?.request ??
            createSub2ApiCheckInMutationRequest(
              account as SiteAccount,
              context,
            ),
          {
            ...attempt?.recovery,
            beforeRecoveredMutation: context.beforeRecoveredMutation,
          },
        )
        switch (result.kind) {
          case XIAOBAI_CODE_DAILY_CHECK_IN_RESULT_KINDS.Applied:
            return {
              status: CHECKIN_RESULT_STATUS.SUCCESS,
              messageKey:
                AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
              awards: readUsdAwards(
                account as SiteAccount,
                result.data.rewardAmount,
                {
                  operation: XIAOBAI_CODE_DAILY_CHECK_IN_ENDPOINT,
                  field: "record.reward_amount",
                  ...(result.data.rewardRecordId
                    ? {
                        event: {
                          namespace: "xiaobai-code-checkin-record",
                          id: result.data.rewardRecordId,
                        },
                      }
                    : {}),
                },
              ),
              data: result.data,
            }
          case XIAOBAI_CODE_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked:
            return {
              status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
              messageKey:
                AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday,
            }
          case XIAOBAI_CODE_DAILY_CHECK_IN_RESULT_KINDS.ManualVerificationRequired:
            return failedSub2ApiCheckIn(
              AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            )
        }
      } catch (error) {
        return mapSub2ApiCheckInMutationError(
          error,
          context,
          account as SiteAccount,
        )
      }
    },
  },
  { bindInitialRead: true },
)
