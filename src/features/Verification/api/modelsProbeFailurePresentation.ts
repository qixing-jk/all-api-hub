import type { TFunction } from "i18next"

import { UPSTREAM_ERROR_CODES } from "~/services/apiTransport/responseError"
import {
  MODEL_LIST_FAILURE_KINDS,
  type ModelsProbeOutput,
} from "~/services/verification/aiApiVerification/modelsProbeOutput"
import {
  REQUEST_TIMEOUT_SUMMARY_KEY,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

/** Older results can identify an HTTP failure only by its summary key. */
function legacyHttpStatus(summaryKey: string | undefined) {
  switch (summaryKey) {
    case "verifyDialog.summaries.unauthorized":
      return 401
    case "verifyDialog.summaries.forbidden":
      return 403
    case "verifyDialog.summaries.endpointNotFound":
      return 404
  }
}

/** Preserve the display fallback for results predating structured failure kinds. */
function legacyFailureKind(result: ApiVerificationProbeResult) {
  if (result.summaryKey === REQUEST_TIMEOUT_SUMMARY_KEY)
    return MODEL_LIST_FAILURE_KINDS.Timeout
  const summary = result.summary ?? ""
  if (
    /failed to fetch|network request failed|fetch failed|socket hang up|ERR_NETWORK/iu.test(
      summary,
    )
  )
    return MODEL_LIST_FAILURE_KINDS.Network
  if (
    /invalid response format|invalid model list|failed to parse.*(?:json|response)/iu.test(
      summary,
    )
  )
    return MODEL_LIST_FAILURE_KINDS.Malformed
  return MODEL_LIST_FAILURE_KINDS.Upstream
}

/** Choose the diagnosis and recovery shown for one failed discovery. */
export function getModelsProbeFailurePresentation(
  result: ApiVerificationProbeResult,
  output: ModelsProbeOutput,
  protocol: string,
  openAICompatible: boolean,
  t: TFunction<"aiApiVerification">,
  canSwitchClientSimulation = true,
) {
  const status =
    typeof output.inferredHttpStatus === "number"
      ? output.inferredHttpStatus
      : legacyHttpStatus(result.summaryKey)
  const summary = result.summary?.trim()
  // The compatibility transport emits this fallback when there is no upstream detail.
  const diagnostic =
    summary && !/^请求失败\s*[:：]\s*\d{3}$/u.test(summary)
      ? sanitizeSensitiveErrorText(summary)
      : undefined
  if (
    status === 401 &&
    output.upstreamCode === UPSTREAM_ERROR_CODES.UnauthorizedClient
  ) {
    return {
      title: t("modelsResult.clientSimulationRejected"),
      recovery: t(
        canSwitchClientSimulation
          ? "modelsResult.switchClientSimulation"
          : "modelsResult.checkAuthentication",
      ),
      diagnostic: undefined,
      allowManualInput: false,
    }
  }
  if (status === 401) {
    return {
      title: t("modelsResult.authenticationFailed"),
      recovery: t("modelsResult.checkAuthentication"),
      diagnostic,
      allowManualInput: false,
    }
  }

  if (status === 403 || status === 404 || status === 405) {
    return {
      title: t(
        status === 403
          ? "modelsResult.forbidden"
          : "modelsResult.endpointNotFound",
      ),
      recovery:
        status === 403
          ? t("modelsResult.listingUnavailable")
          : openAICompatible
            ? t("modelsResult.checkOpenAIListEndpoint")
            : t("modelsResult.checkEndpointProtocol"),
      diagnostic,
      allowManualInput: true,
    }
  }

  const kind = output.failureKind ?? legacyFailureKind(result)
  let title: string
  let recovery: string
  switch (kind) {
    case MODEL_LIST_FAILURE_KINDS.Timeout:
      title = t("modelsResult.timeoutFailed")
      recovery = t("modelsResult.retryTimeout")
      break
    case MODEL_LIST_FAILURE_KINDS.Network:
      title = t("modelsResult.networkFailed")
      recovery = t("modelsResult.checkNetwork")
      break
    case MODEL_LIST_FAILURE_KINDS.Malformed:
      title = t("modelsResult.invalidProtocolResponse", { protocol })
      recovery = t("modelsResult.checkEndpointProtocol")
      break
    default:
      title = t("modelsResult.upstreamFailed")
      recovery = t("modelsResult.retryUpstream")
  }

  const showDiagnostic =
    kind !== MODEL_LIST_FAILURE_KINDS.Timeout &&
    kind !== MODEL_LIST_FAILURE_KINDS.Malformed
  return {
    title,
    recovery,
    diagnostic: showDiagnostic ? diagnostic : undefined,
    allowManualInput: kind === MODEL_LIST_FAILURE_KINDS.Timeout,
    showRequestDetails: kind === MODEL_LIST_FAILURE_KINDS.Malformed,
  }
}
