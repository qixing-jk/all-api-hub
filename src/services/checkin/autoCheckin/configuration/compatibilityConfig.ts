import {
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import type { AccountSiteType } from "~/constants/siteType"
import { inspectCheckInMethods } from "~/services/checkin/autoCheckin/domain"
import {
  getAutoCheckinCandidateMethodIds,
  getNewAccountCompatibilityMethodIds,
} from "~/services/checkin/autoCheckin/providers/registry"
import type {
  CheckInConfig,
  CheckInDiscoveryDecision,
  CheckInMethodDetection,
  CustomCheckInConfig,
} from "~/types/checkIn"

/** Records registration evidence for a method without claiming a status read. */
export function createCompatibilityCheckInDetection(): CheckInMethodDetection {
  return {
    outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
    evidence: {
      source:
        CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.CompatibilityRegistration,
    },
  }
}

/**
 * New accounts opt into the account-level automatic intent when the site type
 * has at least one registered provider candidate. Discovery and provider
 * readiness still gate the actual execution path.
 */
export function getNewAccountAutomaticExecutionDefault(
  siteType: AccountSiteType,
  siteUrl?: string,
): boolean {
  return getAutoCheckinCandidateMethodIds(siteType, siteUrl).length > 0
}

/**
 * Applies the candidate-backed default while preserving an explicit user
 * choice for a site type that still has a registered provider candidate.
 */
export function resolveNewAccountAutomaticExecutionEnabled(input: {
  siteType: AccountSiteType
  siteUrl?: string
  currentAutomaticExecutionEnabled: boolean
  userPreferenceChanged: boolean
  /** Deployment evidence may override the candidate-backed default. */
  automaticExecutionDefault?: boolean
  decisionOutcome?: CheckInDiscoveryDecision["outcome"]
  checkIn?: CheckInConfig
}): boolean {
  const candidateMethodIds = getAutoCheckinCandidateMethodIds(
    input.siteType,
    input.siteUrl,
  )
  const hasCandidates = candidateMethodIds.length > 0
  const decisionOutcome =
    input.decisionOutcome ??
    (input.checkIn
      ? inspectCheckInMethods({
          config: input.checkIn,
          candidateMethodIds,
        }).decision.outcome
      : undefined)
  const isUnsupported =
    decisionOutcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
  const defaultEnabled =
    hasCandidates && !isUnsupported && (input.automaticExecutionDefault ?? true)

  return input.userPreferenceChanged && hasCandidates
    ? input.currentAutomaticExecutionEnabled
    : defaultEnabled
}

/** Creates a canonical new-account config from pre-registry support evidence. */
export function createCompatibilityCheckInConfig(input: {
  siteType: AccountSiteType
  supported: boolean
  automaticExecutionEnabled: boolean
  customCheckIn?: CustomCheckInConfig
}): CheckInConfig {
  const candidateIds = input.supported
    ? getNewAccountCompatibilityMethodIds(input.siteType)
    : []
  // Compatibility activation is definitive only for one registered method;
  // multiple candidates require discovery before automatic selection is safe.
  const methodId = candidateIds.length === 1 ? candidateIds[0] : undefined

  return {
    automaticExecutionEnabled: input.automaticExecutionEnabled,
    methodKnowledge: {
      methods: methodId
        ? {
            [methodId]: {
              detection: createCompatibilityCheckInDetection(),
            },
          }
        : {},
    },
    selection: {
      mode: CHECK_IN_SELECTION_MODES.Automatic,
      ...(methodId ? { methodId } : {}),
    },
    ...(input.customCheckIn ? { customCheckIn: input.customCheckIn } : {}),
  }
}
