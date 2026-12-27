import {
  AUTO_CHECKIN_METHOD_IDS,
  AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_EXECUTION_SKIP_REASONS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STALE_REASONS,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import { XMIAOM_DAILY_REWARD } from "~/services/apiService/newApiFamily/variants/xmiaomCheckInProtocol"
import { readCheckInRouteOverride } from "~/services/checkin/autoCheckin/configuration/routeOverrides"
import { withoutStaleCheckInAttempt } from "~/services/checkin/autoCheckin/detection"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  getCheckInDiscoveryPriority,
  getCheckInMethodStatusPeriodKey,
  getCheckInResetTimeZone,
  getUnknownCheckInDiscoveryPriority,
  isCheckInMethodId,
  isRewardStateCheckInMethod,
  reportsCheckInServerDay,
  type AutoCheckinMethodDefinition,
} from "~/services/checkin/autoCheckin/providers/registry"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type {
  CheckInAccountState,
  CheckInConfig,
  CheckInDiscoveryDecision,
  CheckInExecutionEligibility,
  CheckInInspectionInput,
  CheckInMethodChoice,
  CheckInMethodDetection,
  CheckInMethodId,
  CheckInMethodSelection,
  CheckInMethodStatus,
  CheckInSelectionState,
  PersistedCheckInMethodId,
} from "~/types/checkIn"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

/** Some methods report a calendar day directly. Other period keys can represent non-midnight cycles. */
export function getReportedCheckInDay(
  methodId: CheckInMethodId | null | undefined,
  status: CheckInMethodStatus | undefined,
) {
  if (
    reportsCheckInServerDay(methodId) &&
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    "periodKey" in status.evidence
  )
    return status.evidence.periodKey
  return undefined
}

/** Keep the verified calendar beside its day so upgraded results use the same comparison. */
export function getCheckInSiteAttribution(
  methodId: string | undefined,
  timestamp: number,
  observedTimeZone?: string,
): { siteDay?: string; resetTimeZone?: string } {
  if (!isCheckInMethodId(methodId) || !Number.isFinite(timestamp)) return {}
  const timeZone = getCheckInResetTimeZone(methodId, observedTimeZone)
  return timeZone
    ? {
        siteDay: getDayKeyFromUnixSeconds(timestamp / 1000, timeZone),
        resetTimeZone: timeZone,
      }
    : {}
}

/** Returns the timestamp of a confirmed observation without reusing failed-attempt time. */
export function getCheckInObservationTime(
  status: Extract<
    CheckInMethodStatus,
    { outcome: typeof CHECK_IN_METHOD_STATUS_OUTCOMES.Known }
  >,
): number | undefined {
  return status.evidence.source ===
    CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration
    ? status.evidence.legacyObservedAt
    : status.evidence.observedAt
}

/**
 * A read-only method is detected by reading its status. A failed recheck
 * preserves the match for selection, but supersedes the previous eligibility.
 */
export function getCheckInStatusForDisplay(
  config: CheckInConfig,
  methodId: CheckInMethodId,
): CheckInMethodStatus | undefined {
  const knowledge = config.methodKnowledge.methods[methodId]
  const status = knowledge?.status
  const attempt =
    knowledge?.detection.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched
      ? knowledge.detection.lastUnknownAttempt
      : undefined
  if (
    attempt &&
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    isRewardStateCheckInMethod(methodId) &&
    attempt.attemptedAt >= (getCheckInObservationTime(status) ?? 0)
  ) {
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      ...attempt,
      lastKnown: status,
    }
  }
  return status
}

/** Projects known daily status using the method's reset day, including migrated evidence. */
export function isCheckInMethodStatusCurrent(
  methodId: CheckInMethodId,
  status: CheckInMethodStatus | undefined,
  now = Date.now(),
  fallbackTimeZone?: string,
) {
  if (status?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known) return false
  const timeZone =
    getCheckInResetTimeZone(methodId, status.resetTimeZone) ?? fallbackTimeZone
  const evidence = status.evidence
  const observedAt = getCheckInObservationTime(status)
  if (observedAt !== undefined) {
    const periodKey = getCheckInMethodStatusPeriodKey(methodId, observedAt)
    if (periodKey !== undefined) {
      return periodKey === getCheckInMethodStatusPeriodKey(methodId, now)
    }
  }
  if (
    evidence.source !== CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration
  )
    return isCheckInObservationCurrent(evidence.observedAt, timeZone, now)
  if (evidence.legacyObservedAt !== undefined)
    return isCheckInObservationCurrent(evidence.legacyObservedAt, timeZone, now)
  return (
    evidence.legacyDayKey ===
    getDayKeyFromUnixSeconds(Math.floor(now / 1000), timeZone)
  )
}

/** A top-up limit only applies to the site day on which it was observed. */
export function isDailyBalanceFull(
  methodId: CheckInMethodId | undefined,
  status: CheckInMethodStatus | undefined,
  now?: number,
  fallbackTimeZone?: string,
) {
  return (
    methodId !== undefined &&
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    status.dailyBalanceFull === true &&
    isCheckInMethodStatusCurrent(methodId, status, now, fallbackTimeZone)
  )
}

const uniqueCandidateMethodIds = (
  candidateMethodIds: readonly CheckInMethodId[],
): CheckInMethodId[] => [...new Set(candidateMethodIds)]

/** Selection authority controls discovery scope and acceptance, never execution. */
export function resolveCheckInSelectionPolicy(
  selection: CheckInMethodSelection,
  candidateMethodIds: readonly CheckInMethodId[] = [],
): { canReselect: boolean; discoveryMethodIds: CheckInMethodId[] } {
  const canReselect = selection.mode === CHECK_IN_SELECTION_MODES.Automatic
  const candidates = uniqueCandidateMethodIds(candidateMethodIds)
  return {
    canReselect,
    discoveryMethodIds: canReselect
      ? candidates
      : candidates.filter((id) => id === selection.methodId),
  }
}

const getEffectiveDetectionOutcome = (
  raw: CheckInMethodDetection | undefined,
): CheckInMethodDetection["outcome"] => {
  const detection = raw && withoutStaleCheckInAttempt(raw)
  // A current failure keeps the decision open without erasing earlier evidence.
  if (
    !detection ||
    detection.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown ||
    detection.lastUnknownAttempt
  ) {
    return CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown
  }
  return detection.outcome
}

const deriveMethodChoices = (
  config: CheckInConfig,
  candidateMethodIds: readonly CheckInMethodId[],
): CheckInMethodChoice[] =>
  candidateMethodIds.map((methodId) => ({
    methodId,
    detectionOutcome: getEffectiveDetectionOutcome(
      config.methodKnowledge.methods[methodId]?.detection,
    ),
    selected: config.selection.methodId === methodId,
  }))

const deriveDiscoveryDecision = (
  choices: readonly CheckInMethodChoice[],
  config: CheckInConfig,
): CheckInDiscoveryDecision => {
  const allMatchedMethodIds = choices
    .filter(
      (choice) =>
        choice.detectionOutcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
    )
    .map((choice) => choice.methodId)
  const highestPriority = Math.max(
    ...allMatchedMethodIds.map(getCheckInDiscoveryPriority),
  )
  const matchedMethodIds = allMatchedMethodIds.filter(
    (id) => getCheckInDiscoveryPriority(id) === highestPriority,
  )
  const unknownMethodIds = choices
    .filter(
      (choice) =>
        choice.detectionOutcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
    )
    .map((choice) => choice.methodId)
    .filter((id) => getUnknownCheckInDiscoveryPriority(id) >= highestPriority)

  if (matchedMethodIds.length > 1) {
    const scores = matchedMethodIds.map((id) => {
      const detection = config.methodKnowledge.methods[id]?.detection
      return detection?.outcome ===
        CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched &&
        detection.evidence.source ===
          CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe
        ? (detection.evidence.domainMatchCount ?? 0)
        : 0
    })
    const highestScore = Math.max(...scores)
    const winners = matchedMethodIds.filter(
      (_id, index) => scores[index] === highestScore,
    )
    if (
      highestScore > 0 &&
      winners.length === 1 &&
      unknownMethodIds.length === 0
    )
      return {
        outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
        methodId: winners[0]!,
      }
    return {
      outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
      methodIds: matchedMethodIds,
    }
  }
  const [matchedMethodId] = matchedMethodIds
  if (
    matchedMethodId !== undefined &&
    matchedMethodIds.length === 1 &&
    unknownMethodIds.length === 0
  ) {
    return {
      outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
      methodId: matchedMethodId,
    }
  }
  if (unknownMethodIds.length > 0) {
    return {
      outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown,
      matchedMethodIds,
      unknownMethodIds,
    }
  }
  return { outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported }
}

const isCandidateMethodId = (
  methodId: PersistedCheckInMethodId,
  candidateMethodIds: readonly CheckInMethodId[],
): methodId is CheckInMethodId =>
  candidateMethodIds.some((candidateMethodId) => candidateMethodId === methodId)

/** An alternate New API path belongs to the generic method, even after Auto upgraded. */
function usesAlternateNewApiRoute(config: CheckInConfig) {
  if (config.selection.methodId !== AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn)
    return false
  const route = readCheckInRouteOverride(
    config,
    AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
  )
  return route !== undefined && route.path !== XMIAOM_DAILY_REWARD
}

const deriveSelectionState = (
  config: CheckInConfig,
  candidateMethodIds: readonly CheckInMethodId[],
): CheckInSelectionState => {
  const selectedMethodId = config.selection.methodId
  if (!selectedMethodId) {
    return {
      mode: config.selection.mode,
      status: CHECK_IN_SELECTION_STATUSES.None,
    }
  }
  if (
    !isCandidateMethodId(selectedMethodId, candidateMethodIds) ||
    usesAlternateNewApiRoute(config)
  ) {
    return {
      mode: config.selection.mode,
      status: CHECK_IN_SELECTION_STATUSES.Stale,
      methodId: selectedMethodId,
      reason: CHECK_IN_SELECTION_STALE_REASONS.MethodUnavailable,
    }
  }

  const detection = config.methodKnowledge.methods[selectedMethodId]?.detection
  if (detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched) {
    return {
      mode: config.selection.mode,
      status: CHECK_IN_SELECTION_STATUSES.Selected,
      methodId: selectedMethodId,
    }
  }
  return {
    mode: config.selection.mode,
    status: CHECK_IN_SELECTION_STATUSES.Stale,
    methodId: selectedMethodId,
    reason:
      detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported
        ? CHECK_IN_SELECTION_STALE_REASONS.MethodUnsupported
        : CHECK_IN_SELECTION_STALE_REASONS.MethodNotMatched,
  }
}

/** A working automatic choice only needs explicitly registered, unseen replacements. */
export function getAutomaticDiscoveryMethodIds(
  config: CheckInConfig,
  candidateMethodIds: readonly CheckInMethodId[],
) {
  if (
    config.selection.mode === CHECK_IN_SELECTION_MODES.Automatic &&
    usesAlternateNewApiRoute(config) &&
    candidateMethodIds.includes(AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn)
  )
    return [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]
  const selection = deriveSelectionState(config, candidateMethodIds)
  if (selection.status !== CHECK_IN_SELECTION_STATUSES.Selected)
    return resolveCheckInSelectionPolicy(config.selection, candidateMethodIds)
      .discoveryMethodIds
  if (
    selection.mode !== CHECK_IN_SELECTION_MODES.Automatic ||
    readCheckInRouteOverride(config, selection.methodId)
  )
    return []
  return candidateMethodIds.filter((id) => {
    const definition: AutoCheckinMethodDefinition =
      AUTO_CHECKIN_METHOD_DEFINITIONS[id]
    return (
      definition.discoverFromAutomaticSelection === selection.methodId &&
      !config.methodKnowledge.methods[id]?.detection
    )
  })
}

/** Decides whether a daily run may refresh stale method evidence after cooldown. */
export function shouldAutomaticallyDiscoverCheckIn(
  input: CheckInInspectionInput,
): boolean {
  if (
    input.accountDisabled ||
    input.globalAutomaticExecutionEnabled === false ||
    !input.config.automaticExecutionEnabled ||
    input.candidateMethodIds.length === 0
  ) {
    return false
  }

  const selection = deriveSelectionState(input.config, input.candidateMethodIds)
  const { canReselect } = resolveCheckInSelectionPolicy(
    input.config.selection,
    input.candidateMethodIds,
  )
  const selectedDetection =
    selection.status === CHECK_IN_SELECTION_STATUSES.Stale &&
    isCandidateMethodId(selection.methodId, input.candidateMethodIds)
      ? input.config.methodKnowledge.methods[selection.methodId]?.detection
      : undefined
  const canReconfirmSelectedMethod =
    selection.status === CHECK_IN_SELECTION_STATUSES.Stale &&
    isCandidateMethodId(selection.methodId, input.candidateMethodIds) &&
    (selection.reason === CHECK_IN_SELECTION_STALE_REASONS.MethodUnsupported ||
      (selection.reason === CHECK_IN_SELECTION_STALE_REASONS.MethodNotMatched &&
        (selectedDetection?.outcome ===
          CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown ||
          !selectedDetection)))
  if (!canReselect && !canReconfirmSelectedMethod) return false
  const needsDiscovery =
    (selection.status === CHECK_IN_SELECTION_STATUSES.Selected &&
      getAutomaticDiscoveryMethodIds(input.config, input.candidateMethodIds)
        .length > 0 &&
      deriveExecutionEligibility(input, selection).eligible) ||
    canReconfirmSelectedMethod ||
    (canReselect &&
      (selection.status === CHECK_IN_SELECTION_STATUSES.None ||
        (selection.status === CHECK_IN_SELECTION_STATUSES.Stale &&
          selection.reason ===
            CHECK_IN_SELECTION_STALE_REASONS.MethodUnavailable)))
  if (!needsDiscovery) return false

  const { lastAutomaticDiscoveryAttemptAt, lastFullDiscoveryAt } =
    input.config.methodKnowledge
  const lastAttemptAt = Math.max(
    lastAutomaticDiscoveryAttemptAt ?? Number.NEGATIVE_INFINITY,
    lastFullDiscoveryAt ?? Number.NEGATIVE_INFINITY,
  )
  return (
    (input.now ?? Date.now()) - lastAttemptAt >=
    AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS
  )
}

const deriveExecutionEligibility = (
  input: CheckInInspectionInput,
  selectionState: CheckInSelectionState,
  decision?: CheckInDiscoveryDecision,
): CheckInExecutionEligibility => {
  // A claim held by another account outranks every per-account reason: the
  // browser login context is shared, so this run cannot use the provider no
  // matter how ready the account itself looks.
  if (input.loginProviderClaimedByAnother === true) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.LoginProviderInUse,
    }
  }
  if (input.accountDisabled) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.AccountDisabled,
    }
  }
  if (input.globalAutomaticExecutionEnabled === false) {
    return {
      eligible: false,
      skipReason:
        CHECK_IN_EXECUTION_SKIP_REASONS.GlobalAutomaticExecutionDisabled,
    }
  }
  if (!input.config.automaticExecutionEnabled) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.AutomaticExecutionDisabled,
    }
  }
  if (selectionState.status === CHECK_IN_SELECTION_STATUSES.None) {
    if (input.candidateMethodIds.length === 0) {
      return {
        eligible: false,
        skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.NoProvider,
      }
    }
    if (
      decision?.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
    ) {
      return {
        eligible: false,
        skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.NoAvailableMethod,
      }
    }
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.NoSelectedMethod,
    }
  }
  if (selectionState.status === CHECK_IN_SELECTION_STATUSES.Stale) {
    const detection = isCandidateMethodId(
      selectionState.methodId,
      input.candidateMethodIds,
    )
      ? input.config.methodKnowledge.methods[selectionState.methodId]?.detection
      : undefined
    if (
      detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown &&
      detection.reason === CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout
    ) {
      return {
        eligible: false,
        skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.Timeout,
      }
    }
    return {
      eligible: false,
      skipReason: selectionState.reason,
    }
  }

  const methodId = selectionState.methodId
  const status = input.config.methodKnowledge.methods[methodId]?.status
  // Legacy accounts never used cached siteStatus as an execution gate. Preserve
  // that contract until a strict probe or execution supplies current Status.
  const knownStatus =
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known
      ? status
      : undefined
  const statusObservedAt =
    knownStatus &&
    (knownStatus.evidence.source ===
      CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe ||
      knownStatus.evidence.source ===
        CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Execution)
      ? knownStatus.evidence.observedAt
      : undefined
  const statusControlsExecution = statusObservedAt !== undefined
  const checkedStatusIsCurrent =
    statusControlsExecution &&
    knownStatus?.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked &&
    isCheckInMethodStatusCurrent(
      methodId,
      knownStatus,
      input.now,
      input.timeZone,
    )
  if (
    statusControlsExecution &&
    knownStatus?.availability === CHECK_IN_METHOD_AVAILABILITIES.Disabled
  ) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.MethodDisabled,
    }
  }
  if (
    statusControlsExecution &&
    isDailyBalanceFull(methodId, knownStatus, input.now, input.timeZone)
  ) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.DailyBalanceFull,
    }
  }
  if (checkedStatusIsCurrent) {
    return {
      eligible: false,
      skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.AlreadyChecked,
    }
  }
  return { eligible: true, methodId }
}

/**
 * Derives the current discovery Decision without persisting a second source of truth.
 */
export function inspectCheckInMethods(
  input: CheckInInspectionInput,
): CheckInAccountState {
  const candidateMethodIds = uniqueCandidateMethodIds(input.candidateMethodIds)
  const choices = deriveMethodChoices(input.config, candidateMethodIds)
  const decision = deriveDiscoveryDecision(choices, input.config)
  const selectionState = deriveSelectionState(input.config, candidateMethodIds)
  const executionEligibility = deriveExecutionEligibility(
    input,
    selectionState,
    decision,
  )

  return {
    decision,
    selectionState,
    choices,
    executionEligibility,
    rediscoveryRecommended:
      selectionState.status === CHECK_IN_SELECTION_STATUSES.Stale ||
      (candidateMethodIds.length > 0 &&
        input.config.methodKnowledge.lastFullDiscoveryAt === undefined) ||
      choices.some(
        (choice) =>
          choice.detectionOutcome ===
          CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
      ),
  }
}

type CheckInSelectionTransition =
  | { mode: typeof CHECK_IN_SELECTION_MODES.Automatic }
  | {
      mode: typeof CHECK_IN_SELECTION_MODES.Manual
      methodId: PersistedCheckInMethodId
    }

const automaticSelectionFromDecision = (
  decision: CheckInDiscoveryDecision,
): Extract<
  CheckInMethodSelection,
  { mode: typeof CHECK_IN_SELECTION_MODES.Automatic }
> =>
  decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved
    ? {
        mode: CHECK_IN_SELECTION_MODES.Automatic,
        methodId: decision.methodId,
      }
    : { mode: CHECK_IN_SELECTION_MODES.Automatic }

/**
 * Applies an explicit manual choice or restores automatic selection from current facts.
 */
export function setCheckInSelection(input: {
  config: CheckInConfig
  candidateMethodIds: readonly CheckInMethodId[]
  selection: CheckInSelectionTransition
}): CheckInConfig {
  if (input.selection.mode === CHECK_IN_SELECTION_MODES.Manual) {
    return {
      ...input.config,
      selection: {
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: input.selection.methodId,
      },
    }
  }

  const decision = inspectCheckInMethods({
    config: input.config,
    candidateMethodIds: input.candidateMethodIds,
  }).decision
  return {
    ...input.config,
    selection: automaticSelectionFromDecision(decision),
  }
}

const mergeDiscoveryDetection = (
  previous: CheckInMethodDetection | undefined,
  incoming: CheckInMethodDetection,
): CheckInMethodDetection => {
  if (
    incoming.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown &&
    previous &&
    previous.outcome !== CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown
  ) {
    return {
      ...previous,
      lastUnknownAttempt: {
        reason: incoming.reason,
        attemptedAt: incoming.attemptedAt,
      },
    }
  }
  if (incoming.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched) {
    return {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      evidence: incoming.evidence,
    }
  }
  if (incoming.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported) {
    return {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
      evidence: incoming.evidence,
    }
  }
  return incoming
}

/**
 * Atomically merges one complete discovery round into persisted method facts.
 * Missing candidate results are recorded as bounded invalid-response attempts.
 */
export function mergeCheckInDiscoveryResults(input: {
  config: CheckInConfig
  candidateMethodIds: readonly CheckInMethodId[]
  detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>>
  statuses?: Partial<Record<CheckInMethodId, CheckInMethodStatus>>
  completedAt: number
}): CheckInConfig {
  const candidateMethodIds = uniqueCandidateMethodIds(input.candidateMethodIds)
  const methods = Object.assign(
    Object.create(null),
    input.config.methodKnowledge.methods,
  ) as CheckInConfig["methodKnowledge"]["methods"]

  for (const methodId of candidateMethodIds) {
    const previous = methods[methodId]
    const incoming = input.detections[methodId] ?? {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
      reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
      attemptedAt: input.completedAt,
    }
    const status = input.statuses?.[methodId] ?? previous?.status

    methods[methodId] = {
      detection: mergeDiscoveryDetection(previous?.detection, incoming),
      ...(status ? { status } : {}),
    }
  }

  const merged: CheckInConfig = {
    ...input.config,
    methodKnowledge: {
      ...input.config.methodKnowledge,
      methods,
      lastFullDiscoveryAt: input.completedAt,
    },
  }
  if (!resolveCheckInSelectionPolicy(merged.selection).canReselect)
    return merged

  const decision = inspectCheckInMethods({
    config: merged,
    candidateMethodIds,
  }).decision
  const selectedMethodId = merged.selection.methodId
  if (!selectedMethodId) {
    return {
      ...merged,
      selection: automaticSelectionFromDecision(decision),
    }
  }

  const selectedMethodIsCandidate = isCandidateMethodId(
    selectedMethodId,
    candidateMethodIds,
  )
  const selectedDetection = selectedMethodIsCandidate
    ? methods[selectedMethodId]?.detection
    : undefined
  const unresolvedPriorities =
    decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown
      ? decision.unknownMethodIds.map(getUnknownCheckInDiscoveryPriority)
      : decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
        ? decision.methodIds.map(getCheckInDiscoveryPriority)
        : []
  if (
    (decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved &&
      decision.methodId !== selectedMethodId) ||
    (selectedMethodIsCandidate &&
      unresolvedPriorities.some(
        (priority) => priority > getCheckInDiscoveryPriority(selectedMethodId),
      )) ||
    !selectedMethodIsCandidate ||
    selectedDetection?.outcome ===
      CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported
  ) {
    return {
      ...merged,
      selection: automaticSelectionFromDecision(decision),
    }
  }

  return merged
}
