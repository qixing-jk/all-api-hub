import type { TFunction } from "i18next"

import {
  CHECK_IN_CAMPAIGN_END_MESSAGES,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import type { AccountCheckInRedetectionFeedback } from "~/features/AccountManagement/components/AccountDialog/models"
import {
  getAvailabilityMessageTone,
  getDisabledMethodMessage,
} from "~/features/CheckIn/disabledMethodMessage"
import {
  getCheckInStatusForDisplay,
  isDailyBalanceFull,
} from "~/services/checkin/autoCheckin/domain"
import {
  getCheckInMethodPresentationMetadata,
  isManualOnlyCheckInMethod,
  isRewardStateCheckInMethod,
} from "~/services/checkin/autoCheckin/providers/registry"
import type {
  CheckInAccountState,
  CheckInConfig,
  CheckInDiscoveryDecision,
  CheckInMethodDetection,
  CheckInMethodId,
  CheckInMethodSelection,
  CheckInMethodStatus,
  CheckInMethodUnknownReason,
} from "~/types/checkIn"

/** Classifies read-only discovery once for draft notices and saved-account feedback. */
export function createCheckInRedetectionFeedback(input: {
  config: CheckInConfig
  state: CheckInAccountState
  decision: CheckInDiscoveryDecision
  detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>>
  saveRequired: boolean
}): Extract<AccountCheckInRedetectionFeedback, { kind: "completed" }> {
  const { selectionState } = input.state
  const { decision } = input
  const selectedMethodId =
    selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
      ? selectionState.methodId
      : undefined
  const selectedStatus = selectedMethodId
    ? getCheckInStatusForDisplay(input.config, selectedMethodId)
    : undefined
  const retainedManualChoice =
    input.config.selection.mode === CHECK_IN_SELECTION_MODES.Manual &&
    selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
  const decisionOutcome =
    retainedManualChoice &&
    decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
      ? CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved
      : decision.outcome
  const selectedMethodDisabled =
    decisionOutcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved &&
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    selectedStatus.availability === CHECK_IN_METHOD_AVAILABILITIES.Disabled
  return {
    kind: "completed",
    decisionOutcome,
    ...(decisionOutcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved &&
    selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected &&
    isDailyBalanceFull(selectionState.methodId, selectedStatus)
      ? { dailyBalanceFull: true as const }
      : {}),
    selectedMethodDisabled,
    ...(selectedMethodDisabled ? { disabledMethodId: selectedMethodId } : {}),
    ...(selectedMethodDisabled && selectedStatus.availabilityMessage
      ? { selectedMethodUnavailableMessage: selectedStatus.availabilityMessage }
      : {}),
    ...(selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    selectedStatus.campaignEnd
      ? { campaignEnd: selectedStatus.campaignEnd }
      : {}),
    saveRequired: input.saveRequired,
    unknownReasons: [
      ...new Set(
        Object.values(input.detections).flatMap((detection) =>
          detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown
            ? [detection.reason]
            : [],
        ),
      ),
    ],
  }
}

/** Returns the user-facing label and source disclosure for one method. */
export function getCheckInMethodPresentation(
  t: TFunction<"accountDialog">,
  methodId: CheckInMethodId,
) {
  const metadata = getCheckInMethodPresentationMetadata(methodId)
  const source = metadata.sourceNameKey
    ? t(metadata.sourceNameKey, { ns: "autoCheckin" })
    : metadata.sourceName
  return {
    label: t(metadata.labelKey, { ns: "autoCheckin", source }),
    disclosure: metadata.disclosureKey
      ? t(metadata.disclosureKey, { ns: "autoCheckin", source })
      : null,
  }
}

/** Derives method-selection copy from one canonical account inspection. */
export function getCheckInSelectionPresentation(
  t: TFunction<"accountDialog">,
  state: CheckInAccountState,
  selection: CheckInMethodSelection,
  selectedStatus?: CheckInMethodStatus,
) {
  const selectedChoice = state.choices.find((choice) => choice.selected)
  const selectedMethodId = selectedChoice?.methodId
  const selectedMethod = selectedMethodId
    ? getCheckInMethodPresentation(t, selectedMethodId)
    : {
        label: t("form.checkIn.method.notSelected"),
        disclosure: null,
      }
  // A newer status read confirms a read-only method even when discovery
  // retains an older failed attempt for diagnostics.
  const needsConfirmation =
    selectedChoice?.detectionOutcome ===
      CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown &&
    !(
      (isManualOnlyCheckInMethod(selectedMethodId) ||
        isRewardStateCheckInMethod(selectedMethodId)) &&
      selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known
    )
  const isAutomatic = selection.mode === CHECK_IN_SELECTION_MODES.Automatic
  const selectionLabel = needsConfirmation
    ? t("form.checkIn.method.needsConfirmation", {
        method: selectedMethod.label,
      })
    : selectedMethod.label
  const automaticDetail =
    selectedChoice?.detectionOutcome ===
    CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported
      ? t("form.checkIn.method.unavailable")
      : selectedMethodId
        ? selectionLabel
        : state.decision.outcome ===
            CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
          ? t("form.checkIn.method.needsChoice")
          : state.decision.outcome ===
              CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
            ? t("form.checkIn.method.unavailable")
            : t("form.checkIn.method.pendingConfirmation")
  const automaticLabel = t("form.checkIn.selection.automaticLabelWithDetail", {
    detail: automaticDetail,
  })

  const attentionMessage = needsConfirmation
    ? t("form.checkIn.selection.unconfirmed", {
        action: t("form.checkIn.method.detect"),
      })
    : state.selectionState.status === CHECK_IN_SELECTION_STATUSES.Stale
      ? t("form.checkIn.selection.stale", {
          action: t("form.checkIn.method.detect"),
        })
      : !isAutomatic || selectedMethodId
        ? null
        : state.decision.outcome ===
            CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
          ? t("form.checkIn.selection.automaticNeedsChoice")
          : state.decision.outcome ===
              CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
            ? t("form.checkIn.selection.automaticUnavailable")
            : t("form.checkIn.selection.automaticPending")
  const disclosure = selectedMethod.disclosure
  const description =
    disclosure && attentionMessage
      ? t("form.checkIn.selection.scope", { description: disclosure })
      : (disclosure ??
        (!isAutomatic && !attentionMessage
          ? t("form.checkIn.selection.manual")
          : null))

  return {
    selectedMethodId,
    triggerLabel: isAutomatic ? automaticLabel : selectionLabel,
    redetectionHint:
      isAutomatic && selectedMethodId && !attentionMessage
        ? t("form.checkIn.selection.automatic")
        : null,
    attentionMessage,
    description,
  }
}

const getUnknownReasonMessage = (
  t: TFunction<"accountDialog">,
  reason: CheckInMethodUnknownReason,
) => {
  switch (reason) {
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network:
      return t("messages.checkInRedetectUnknownReasons.network")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout:
      return t("messages.checkInRedetectUnknownReasons.timeout")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.AuthenticationRequired:
      return t("messages.checkInRedetectUnknownReasons.authentication_required")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.PermissionDenied:
      return t("messages.checkInRedetectUnknownReasons.permission_denied")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.SourceUnavailable:
      return t("messages.checkInRedetectUnknownReasons.source_unavailable")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.IdentityMismatch:
      return t("messages.checkInRedetectUnknownReasons.identity_mismatch")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse:
      return t("messages.checkInRedetectUnknownReasons.invalid_response")
    case CHECK_IN_METHOD_UNKNOWN_REASON_CODES.CredentialPersistenceFailed:
      return t(
        "messages.checkInRedetectUnknownReasons.credential_persistence_failed",
      )
  }
}

/** Joins optional notice sentences, omitting the field when nothing remains. */
function joinFeedbackDescription(parts: readonly string[]): string | undefined {
  const description = parts.join(" ")
  return description || undefined
}

/** Maps classified re-detection feedback to a reusable Notice presentation. */
export function getCheckInRedetectionFeedbackPresentation(
  t: TFunction<"accountDialog">,
  feedback: AccountCheckInRedetectionFeedback | null,
  // An editor draft can outlive the site day of the original detection.
  balanceStillFull = true,
  expiredMessage?: string,
) {
  if (!feedback) return null
  if (feedback.kind === "failed") {
    return {
      tone: "destructive" as const,
      title:
        feedback.reason === "url-required"
          ? t("messages.urlRequired")
          : t("common:feedback.operationFailed", {
              error:
                feedback.diagnostic.trim() ||
                t("messages.checkInRedetectUnknown"),
            }),
    }
  }

  const descriptionParts = feedback.saveRequired
    ? [t("messages.checkInRedetectSaveRequired")]
    : []
  // A resolved redetection needs no type advice; the other outcomes are where a
  // stored type that no longer matches the site shows up.
  const suggestionParts =
    feedback.siteTypeSuggestion &&
    feedback.decisionOutcome !== CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved
      ? [
          t("messages.checkInRedetectSiteTypeMismatch", {
            storedType: feedback.siteTypeSuggestion.storedSiteType,
            suggestedType: feedback.siteTypeSuggestion.suggestedSiteType,
          }),
        ]
      : []
  const balanceFull = feedback.dailyBalanceFull && balanceStillFull
  if (expiredMessage && feedback.selectedMethodDisabled) {
    return {
      tone: "info" as const,
      title: expiredMessage,
      description: joinFeedbackDescription(descriptionParts),
    }
  }
  if (balanceFull || feedback.selectedMethodDisabled) {
    return {
      tone: getAvailabilityMessageTone(
        feedback.selectedMethodUnavailableMessage,
      ),
      title: balanceFull
        ? t("autoCheckin:providerFallback.openMindsFullHint")
        : feedback.campaignEnd
          ? t(CHECK_IN_CAMPAIGN_END_MESSAGES[feedback.campaignEnd])
          : (getDisabledMethodMessage(
              t,
              feedback.disabledMethodId,
              feedback.selectedMethodUnavailableMessage,
            ) ?? t("messages.checkInRedetectDisabled")),
      description: joinFeedbackDescription(descriptionParts),
    }
  }

  switch (feedback.decisionOutcome) {
    case CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved:
      return {
        tone: "success" as const,
        title: t("messages.checkInRedetectResolved"),
        description: joinFeedbackDescription(descriptionParts),
      }
    case CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous:
      return {
        tone: "warning" as const,
        title: t("messages.checkInRedetectAmbiguous"),
        description: joinFeedbackDescription([
          ...suggestionParts,
          ...descriptionParts,
        ]),
      }
    case CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported:
      return {
        tone: "info" as const,
        title: t("messages.checkInRedetectUnsupported"),
        description: joinFeedbackDescription([
          ...suggestionParts,
          ...descriptionParts,
        ]),
      }
    case CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown:
      return {
        tone: "warning" as const,
        title: t("messages.checkInRedetectUnknown"),
        description: joinFeedbackDescription([
          ...suggestionParts,
          ...descriptionParts,
          ...(feedback.unknownReasons.length > 0
            ? [
                feedback.unknownReasons
                  .map((reason) => getUnknownReasonMessage(t, reason))
                  .join(" "),
              ]
            : []),
        ]),
      }
  }
}
