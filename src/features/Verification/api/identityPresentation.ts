import type { TFunction } from "i18next"

import { PRODUCT_ANALYTICS_ERROR_CATEGORIES as ERRORS } from "~/services/productAnalytics/contracts"
import { API_VERIFICATION_PROBE_STATUSES as PROBE } from "~/services/verification/aiApiVerification/types"
import { sameFingerprintModel } from "~/services/verification/modelQuality/fingerprintModelNames"
import {
  IDENTITY_COMPLETION_ERRORS,
  IDENTITY_SERVER_ERROR,
  IDENTITY_MODES as MODE,
  IDENTITY_REASONS as REASON,
  IDENTITY_VERDICTS as VERDICT,
} from "~/services/verification/modelQuality/identityConstants"
import { getFingerprintAvailability } from "~/services/verification/modelQuality/modelAuthenticity"

import {
  getIdentityBatch,
  IDENTITY_BATCH_STATES,
  type IdentityBatchState,
} from "./identityBatchPresentation"
import {
  VERIFICATION_RAIL_STATUS_VARIANTS as RAIL,
  VERIFICATION_TOOL_STATUSES as STATUS,
} from "./types"
import { IDENTITY_PENDING, type IdentityController } from "./useIdentityCheck"

/**
 * Keep an unavailable reference or a failed request distinct from an
 * inconclusive score, and report a partially answered batch as such instead of
 * failing the whole check for one sample.
 */
export function getIdentityPresentation(
  { overall, report, failed, stopped, running, mode }: IdentityController,
  t: TFunction<"aiApiVerification">,
) {
  const idle = overall === IDENTITY_PENDING
  const unsupported = report?.reason === REASON.Unsupported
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
  // A partial batch still yields usable rankings from the libraries. Prefer
  // that model result over the batch count and retry controls when present.
  const ranking = (() => {
    if (!report || report.valid === 0) return
    const dubiasTop = report.dubias.ranking?.[0]
    const modelTraceTop = report.modelTrace.ranking?.[0]
    const model = dubiasTop ?? modelTraceTop
    if (!model) return
    return {
      model,
      agreed: Boolean(
        dubiasTop &&
        modelTraceTop &&
        sameFingerprintModel(dubiasTop, modelTraceTop),
      ),
    }
  })()
  const pass = !exploring && overall === VERDICT.Pass
  const suspect = !exploring && overall === VERDICT.Suspect
  const sampling = getIdentityBatch(report)
  // Sampled replies belong to a standard check. A free coverage recheck, an
  // uncovered library, a similarity exploration and a batch whose references
  // could not be compared keep their own conclusion.
  const batch =
    sampling &&
    !exploring &&
    !coverageOnly &&
    !unsupported &&
    report?.reason !== REASON.Unavailable
      ? sampling
      : undefined
  const partial = batch?.state === IDENTITY_BATCH_STATES.Partial
  // A partial batch (or a partial similarity probe) with usable replies still
  // has a model result from the libraries' rankings.
  const partialRanking =
    (partial || (exploring && report?.reason === REASON.Partial)) &&
    report &&
    report.valid > 0
      ? ranking
      : undefined
  const lead = exploring
    ? (report?.candidate ?? partialRanking?.model)
    : undefined
  const needsRetry = batch?.state === IDENTITY_BATCH_STATES.Retry
  // A usable reply proves the service answered, so one failed sample stays part
  // of a partial batch instead of becoming a whole-check outage. A batch with
  // no usable reply, a missing reference or a dispatch failure fails the check.
  const failure =
    failed ||
    needsRetry ||
    report?.reason === REASON.Unavailable ||
    (!!report?.errorCategory && !partialRanking && !(batch && batch.valid > 0))
  const labels = {
    [STATUS.Running]: t("verifyDialog.actions.running"),
    [VERDICT.Pass]: t("verifyDialog.tools.identity.completed"),
    [VERDICT.Suspect]: t("verifyDialog.tools.identity.suspect"),
    [VERDICT.Unknown]: t("verifyDialog.tools.identity.unknown"),
    [STATUS.Stopped]: t("verifyDialog.status.stopped"),
    [IDENTITY_PENDING]: t("verifyDialog.status.pending"),
  }
  // A complete batch keeps the verdict wording, so its title never claims a
  // pass when the patterns are suspicious or inconclusive.
  const batchTitles: Record<IdentityBatchState, string> = {
    [IDENTITY_BATCH_STATES.Complete]:
      overall === VERDICT.Pass
        ? t("verifyDialog.tools.identity.batchPassed")
        : labels[overall],
    [IDENTITY_BATCH_STATES.Partial]: t(
      "verifyDialog.tools.identity.batchPartial",
    ),
    [IDENTITY_BATCH_STATES.Retry]: t("verifyDialog.tools.identity.batchRetry"),
  }
  const label = running
    ? labels[STATUS.Running]
    : stopped
      ? labels[STATUS.Stopped]
      : partial
        ? batchTitles[IDENTITY_BATCH_STATES.Partial]
        : needsRetry
          ? batchTitles[IDENTITY_BATCH_STATES.Retry]
          : failure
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
    // A partial exploration still has a useful ranking when one sample failed.
    if (exploring && partialRanking)
      return partialRanking.agreed
        ? t("verifyDialog.tools.identity.agree", {
            model: partialRanking.model,
          })
        : t("verifyDialog.tools.identity.closest", {
            model: partialRanking.model,
          })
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
      if (!report || !lead) return t("verifyDialog.tools.identity.unknown")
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
  const batchResult = partialRanking
    ? partialRanking.agreed
      ? t("verifyDialog.tools.identity.batchPartialResultAgree", {
          model: partialRanking.model,
        })
      : t("verifyDialog.tools.identity.batchPartialResultClosest", {
          model: partialRanking.model,
        })
    : undefined
  const batchSummary = !batch
    ? undefined
    : stopped
      ? t("verifyDialog.tools.identity.stopped")
      : partial
        ? batchResult
          ? t("verifyDialog.tools.identity.batchPartialResultHint", {
              valid: batch.valid,
              total: batch.total,
            })
          : t("verifyDialog.tools.identity.batchPartialHint")
        : needsRetry
          ? (summary() ?? t("verifyDialog.tools.identity.batchRetryHint"))
          : (summary() ?? t("verifyDialog.tools.identity.batchPassedHint"))
  const status =
    running || stopped
      ? undefined
      : failure
        ? PROBE.Fail
        : pass
          ? PROBE.Pass
          : unsupported
            ? PROBE.Unsupported
            : undefined
  // A retry keeps the previous report in view while it fills in the rest.
  const settled = !idle && (!running || !!report)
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
    partial,
    retry: needsRetry,
    /** The centered batch conclusion, or undefined when it does not apply. */
    batch,
    batchTitle: batch ? batchTitles[batch.state] : undefined,
    batchCount: batch
      ? t("verifyDialog.tools.identity.batchCount", {
          valid: batch.valid,
          total: batch.total,
        })
      : undefined,
    batchSummary: settled ? batchSummary : undefined,
    // A partial batch shows its usable model result ahead of the count/retry.
    batchResult: settled ? batchResult : undefined,
    /** The same limitation shown with an inconclusive verdict. */
    batchHint:
      settled && batch && suspect && !batchResult
        ? t("verifyDialog.tools.identity.limit")
        : undefined,
    status,
    label,
    summary: settled && !batch ? summary() : undefined,
    showUnknownExploration:
      exploring && !!report?.errorCategory && !partialRanking,
    blocked,
    // A lost library must not turn a coverage retry into a paid check.
    recheck: unsupported || (mode !== undefined && !covered),
    showCost: blocked || !referenceIssue,
    hasEvidence: !!hasEvidence,
    statusVariant: running
      ? undefined
      : stopped
        ? RAIL.Neutral
        : failure
          ? RAIL.Danger
          : partial
            ? RAIL.Warning
            : pass
              ? RAIL.Success
              : suspect
                ? RAIL.Warning
                : idle
                  ? undefined
                  : RAIL.Neutral,
    tone: failure
      ? "destructive"
      : partial
        ? "warning"
        : lead
          ? "info"
          : suspect
            ? "warning"
            : pass
              ? "success"
              : "neutral",
  } as const
}
