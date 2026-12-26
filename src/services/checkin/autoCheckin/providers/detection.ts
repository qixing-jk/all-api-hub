import {
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
} from "~/constants/checkIn"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import type {
  CheckInMethodDetection,
  CheckInMethodStatus,
  CheckInMethodUnknownReason,
} from "~/types/checkIn"

import type {
  AutoCheckinProviderDetectResult,
  AutoCheckinProviderReadContext,
} from "./contracts"

type StatusReader = (
  context: AutoCheckinProviderReadContext,
) => Promise<CheckInMethodStatus | undefined>

const getHttpStatusCode = (error: unknown): number | undefined =>
  error && typeof error === "object" && "statusCode" in error
    ? typeof error.statusCode === "number"
      ? error.statusCode
      : undefined
    : undefined

const MISSING_ROUTE_STATUS = {
  NotFound: 404,
  MethodNotAllowed: 405,
} as const

/** A missing endpoint or an unsupported read method rules out this probe. */
export const isMissingCheckInRoute = (status: number | undefined) =>
  status === MISSING_ROUTE_STATUS.NotFound ||
  status === MISSING_ROUTE_STATUS.MethodNotAllowed

/** Separates a provider detect result from an optional status observation. */
export const readProviderDetectResult = (
  value: AutoCheckinProviderDetectResult,
): { detection: CheckInMethodDetection; status?: CheckInMethodStatus } =>
  "detection" in value
    ? {
        detection: value.detection,
        ...(value.status ? { status: value.status } : {}),
      }
    : { detection: value }

/** Converts one provider-owned read-only status query into strict discovery evidence. */
export async function detectWithStatusReadback(
  context: AutoCheckinProviderReadContext,
  readStatus: StatusReader,
  classifyError: (
    error: unknown,
  ) => CheckInMethodUnknownReason = getCheckInMethodUnknownReason,
  /**
   * Marks an error as "this method's contract is not served here" so a
   * sibling deployment's DTO on a shared path counts as unsupported rather
   * than an unknown probe. One unknown candidate keeps the whole decision
   * unresolved even when exactly one method matched.
   */
  isAbsent: (error: unknown) => boolean = () => false,
): Promise<AutoCheckinProviderDetectResult> {
  try {
    const status = await readStatus(context)
    if (!status) {
      return {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
        reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
        attemptedAt: context.observedAt,
      }
    }
    if (status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown) {
      return {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
        reason: status.reason,
        attemptedAt: status.attemptedAt,
      }
    }
    return {
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: context.observedAt,
        },
      },
      status,
    }
  } catch (error) {
    const statusCode = getHttpStatusCode(error)
    if (isMissingCheckInRoute(statusCode) || isAbsent(error)) {
      return {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: context.observedAt,
        },
      }
    }
    return {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
      reason: classifyError(error),
      attemptedAt: context.observedAt,
    }
  }
}
