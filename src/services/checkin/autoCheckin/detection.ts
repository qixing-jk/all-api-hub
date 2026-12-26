import {
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
} from "~/constants/checkIn"
import type { CheckInMethodDetection } from "~/types/checkIn"

/** Deep-merged accounts can retain a failure superseded by a later probe. */
export function withoutStaleCheckInAttempt(
  detection: CheckInMethodDetection,
): CheckInMethodDetection {
  if (
    (detection.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched ||
      detection.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported) &&
    detection.lastUnknownAttempt &&
    detection.evidence?.source ===
      CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe &&
    detection.evidence.observedAt > detection.lastUnknownAttempt.attemptedAt
  ) {
    const confirmed = { ...detection }
    delete confirmed.lastUnknownAttempt
    return confirmed
  }
  return detection
}
