import { AUTO_CHECKIN_METHOD_IDS } from "../../src/constants/checkIn.ts"
import {
  AUTO_CHECKIN_SKIP_REASONS,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_REQUEST_FAILURE_STAGE,
  CHECKIN_RESULT_STATUSES,
  type CheckinAccountResult,
} from "../../src/types/autoCheckin.ts"

const reasons = new Set(AUTO_CHECKIN_SKIP_REASONS)
const reconciliations = Object.values(CHECKIN_RECONCILIATION_OUTCOME)
const requestStages = Object.values(CHECKIN_REQUEST_FAILURE_STAGE)

/** Never forward untrusted messages, identity, awards or arbitrary storage fields. */
export function summarizeCheckIn(row: CheckinAccountResult) {
  if (!CHECKIN_RESULT_STATUSES.includes(row.status))
    throw new Error("Unknown check-in result")
  const failure = row.requestFailure
  const methodId = Object.values(AUTO_CHECKIN_METHOD_IDS).find(
    (id) => id === row.methodId,
  )
  return {
    status: row.status,
    ...(methodId ? { methodId } : {}),
    ...(row.reasonCode && reasons.has(row.reasonCode)
      ? { reasonCode: row.reasonCode }
      : {}),
    ...(row.reconciliation && reconciliations.includes(row.reconciliation)
      ? { reconciliation: row.reconciliation }
      : {}),
    ...(typeof row.retryable === "boolean" ? { retryable: row.retryable } : {}),
    ...(failure &&
    [404, 405].includes(failure.httpStatus) &&
    requestStages.includes(failure.stage)
      ? {
          requestFailure: {
            httpStatus: failure.httpStatus,
            stage: failure.stage,
          },
        }
      : {}),
  }
}
