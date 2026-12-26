import {
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import type { AutoCheckinProvider } from "~/services/checkin/autoCheckin/providers/contracts"
import {
  createDailyExecution,
  newApiDailyOperations,
} from "~/services/checkin/autoCheckin/providers/newApi"
import { usesDashboardReward } from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

/** The deployment owns a single fixed reward route. Alternate paths belong to New API. */
export const xmiaomProvider: AutoCheckinProvider = {
  ...newApiDailyOperations,
  forExecution: (context) => createDailyExecution(xmiaomProvider, context),
  getReadiness(account) {
    return usesDashboardReward(account)
      ? newApiDailyOperations.getReadiness(account)
      : {
          ready: false,
          reason: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
        }
  },
  async getStatus(input) {
    if (!input.account || !usesDashboardReward(input.account)) return undefined
    return newApiDailyOperations.getStatus(input)
  },
  async checkIn(account, context) {
    if (!("site_type" in account) || !usesDashboardReward(account))
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
      }
    return newApiDailyOperations.checkIn(account, context)
  },
  async detect(input) {
    if (!input.account || !usesDashboardReward(input.account))
      return {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: input.observedAt,
        },
      }
    return newApiDailyOperations.detect(input)
  },
}
