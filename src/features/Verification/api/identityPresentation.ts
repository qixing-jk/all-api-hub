import type { TFunction } from "i18next"

import { PRODUCT_ANALYTICS_ERROR_CATEGORIES as ERRORS } from "~/services/productAnalytics/contracts"
import { API_VERIFICATION_PROBE_STATUSES as PROBE } from "~/services/verification/aiApiVerification/types"
import {
  IDENTITY_COMPLETION_ERRORS,
  IDENTITY_SERVER_ERROR,
  IDENTITY_MODES as MODE,
  IDENTITY_REASONS as REASON,
  IDENTITY_VERDICTS as VERDICT,
} from "~/services/verification/modelQuality/identityConstants"
import { getFingerprintAvailability } from "~/services/verification/modelQuality/modelAuthenticity"

import {
  VERIFICATION_RAIL_STATUS_VARIANTS as RAIL,
  VERIFICATION_TOOL_STATUSES as STATUS,
} from "./types"
import { IDENTITY_PENDING, type IdentityController } from "./useIdentityCheck"

/** Keep an unavailable reference or a failed request distinct from an inconclusive score. */
export function getIdentityPresentation(
  { overall, report, failed, stopped, running, mode }: IdentityController,
  t: TFunction<"aiApiVerification">,
) {
  const idle = overall === IDENTITY_PENDING
  const unsupported = report?.reason === REASON.Unsupported
  const failure =
    failed || !!report?.errorCategory || report?.reason === REASON.Unavailable
  const hasEvidence =
    report &&
    (report.valid > 0 ||
      report.ids.length > 0 ||
      report.dubias.ranking?.length ||
      report.modelTrace.ranking?.length)
  const referenceIssue = unsupported || report?.reason === REASON.Unavailable
  const blocked = referenceIssue && !hasEvidence && !report?.requests?.length
  const exploring = mode === MODE.Explore && !blocked
  const coverageOnly = mode === MODE.Coverage
  const showExploration = unsupported || exploring
  const banks = report && getFingerprintAvailability(report)
  const covered = report?.reason === REASON.Covered
  const lead = exploring && report?.candidate
  const pass = !exploring && overall === VERDICT.Pass
  const suspect = !exploring && overall === VERDICT.Suspect
  const labels = {
    [STATUS.Running]: t("verifyDialog.actions.running"),
    [VERDICT.Pass]: t("verifyDialog.tools.identity.completed"),
    [VERDICT.Suspect]: t("verifyDialog.tools.identity.suspect"),
    [VERDICT.Unknown]: t("verifyDialog.tools.identity.unknown"),
    [STATUS.Stopped]: t("verifyDialog.status.stopped"),
    [IDENTITY_PENDING]: t("verifyDialog.status.pending"),
  }
  const label = failure
    ? t("verifyDialog.tools.identity.requestFailed")
    : unsupported
      ? t("verifyDialog.tools.identity.absent")
      : covered
        ? t("verifyDialog.tools.identity.covered")
        : lead
          ? t("verifyDialog.tools.identity.clue")
          : labels[overall]
  const summary = () => {
    const reasons = {
      [REASON.Covered]: t("verifyDialog.tools.identity.coveredHint"),
      [REASON.Close]: t("verifyDialog.tools.identity.close"),
      [REASON.Conflict]: t("verifyDialog.tools.identity.conflict"),
      [REASON.Rejected]: t("verifyDialog.tools.identity.rejected"),
      [REASON.Invalid]: t("verifyDialog.tools.identity.invalid"),
      [REASON.Partial]: t("verifyDialog.tools.identity.partial"),
      [REASON.Unavailable]: hasEvidence
        ? t("verifyDialog.tools.identity.unavailable")
        : t("verifyDialog.tools.identity.libraryUnavailable"),
      [REASON.Unsupported]: t("verifyDialog.tools.identity.unsupported"),
      [REASON.Group]: t("verifyDialog.tools.identity.group"),
    }
    if (stopped)
      return coverageOnly
        ? t("verifyDialog.status.stopped")
        : t("verifyDialog.tools.identity.stopped")
    if (failed || report?.errorCategory) {
      switch (report?.errorCategory) {
        case ERRORS.Auth:
        case ERRORS.Permission:
          return t("verifyDialog.tools.identity.authHint")
        case ERRORS.RateLimit:
          return t("verifyDialog.tools.identity.rateLimitHint")
        case IDENTITY_COMPLETION_ERRORS.Truncated:
          return t("verifyDialog.tools.identity.truncatedHint")
        case IDENTITY_COMPLETION_ERRORS.Empty:
          return t("verifyDialog.tools.identity.emptyHint")
        case IDENTITY_COMPLETION_ERRORS.Refused:
          return t("verifyDialog.tools.identity.refusedHint")
        case IDENTITY_SERVER_ERROR:
          return t("verifyDialog.tools.identity.serverHint")
        case ERRORS.Network:
          return t("verifyDialog.tools.identity.networkHint")
        default:
          return t("verifyDialog.tools.identity.retryHint")
      }
    }
    if (report?.reason) return reasons[report.reason]
    if (exploring) {
      if (!lead) return t("verifyDialog.tools.identity.unknown")
      return report.dubias.candidate && report.modelTrace.candidate
        ? t("verifyDialog.tools.identity.agree", { model: lead })
        : t("verifyDialog.tools.identity.closest", { model: lead })
    }
    if (report?.verdict === VERDICT.Suspect)
      return t("verifyDialog.tools.identity.deviation", {
        model: report.candidate,
      })
    if (report) return t("verifyDialog.tools.identity.pass")
  }
  const status = failure
    ? PROBE.Fail
    : pass
      ? PROBE.Pass
      : unsupported
        ? PROBE.Unsupported
        : undefined
  return {
    exploring,
    coverageOnly,
    showExploration,
    // A stopped probe has no report. A new explicit attempt rechecks the libraries.
    canExplore: showExploration && (!banks || banks.available),
    single: !!banks?.single,
    covered,
    idle,
    failure,
    suspect,
    status,
    label,
    summary: !idle && !running ? summary() : undefined,
    blocked,
    // A lost library must not turn a coverage retry into a paid check.
    recheck: unsupported || (mode !== undefined && !covered),
    showCost: blocked || !referenceIssue,
    hasEvidence: !!hasEvidence,
    statusVariant: failure
      ? RAIL.Danger
      : pass
        ? RAIL.Success
        : suspect
          ? RAIL.Warning
          : idle || running
            ? undefined
            : RAIL.Neutral,
    tone: failure
      ? "destructive"
      : lead
        ? "info"
        : suspect
          ? "warning"
          : pass
            ? "success"
            : "neutral",
  } as const
}
