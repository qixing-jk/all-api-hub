import {
  VERIFICATION_FINISH_REASONS,
  VERIFICATION_GENERATION_PART_TYPES,
  type VerificationGenerationProgress,
} from "~/services/verification/aiApiVerification/generationProgress"
import {
  API_VERIFICATION_PROBE_STATUSES,
  REQUEST_TIMEOUT_SUMMARY_KEY,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"

export type ProbeDetailsResult = Pick<
  ApiVerificationProbeResult,
  | "input"
  | "output"
  | "media"
  | "summary"
  | "summaryKey"
  | "summaryParams"
  | "metrics"
  | "generation"
> & {
  status?: ApiVerificationProbeResult["status"]
}

/** Keep transport failures and incomplete output independent of the capability verdict. */
export function getProbeResultPresentation(
  result: ProbeDetailsResult | null | undefined,
  generation:
    | { progress?: VerificationGenerationProgress; partial?: boolean }
    | undefined,
  hasCustomDetails: boolean,
) {
  const output = result?.output
  const text =
    typeof output === "string"
      ? output
      : output &&
          typeof output === "object" &&
          "text" in output &&
          typeof output.text === "string"
        ? output.text
        : undefined
  const hasMedia = Boolean(
    result?.media || (output && typeof output === "object" && "url" in output),
  )
  const requestDetails =
    result && (result.input !== undefined || output !== undefined)
      ? { input: result.input, output }
      : undefined
  // Direct JSON probes can report a display status without structured output.
  const httpStatus = getProbeHttpStatus(result)
  // A local verdict (e.g. missing sources) says nothing about whether generation finished.
  const failed = result?.status === API_VERIFICATION_PROBE_STATUSES.Fail
  const localVerdict =
    failed &&
    result.summaryKey &&
    httpStatus === undefined &&
    result.summaryKey !== REQUEST_TIMEOUT_SUMMARY_KEY
  const progress = generation?.progress ?? result?.generation
  const finishReason =
    result?.generation?.finishReason ?? progress?.finishReason
  const truncated =
    finishReason === VERIFICATION_FINISH_REASONS.Length ||
    finishReason === VERIFICATION_FINISH_REASONS.ContentFilter
  // A filter can end generation before the provider has sent any output.
  const retainedPartial =
    failed &&
    truncated &&
    Boolean(
      (text ?? progress?.text)?.trim() ||
      progress?.parts?.some(
        (part) =>
          part.type === VERIFICATION_GENERATION_PART_TYPES.Tool ||
          (part.type !== VERIFICATION_GENERATION_PART_TYPES.Error &&
            part.text.trim()),
      ),
    )
  const failure =
    !hasCustomDetails && requestDetails && failed && !localVerdict
      ? {
          message: result.summary,
          httpStatus:
            httpStatus && result.summary.startsWith(`HTTP ${httpStatus}`)
              ? undefined
              : httpStatus,
        }
      : undefined
  return {
    text,
    hasMedia,
    requestDetails,
    progress,
    failure,
    partial: retainedPartial || (generation?.partial && !localVerdict),
  }
}

/** Prefer structured transport metadata over a status inferred from the message. */
export function getProbeHttpStatus(result?: ProbeDetailsResult | null) {
  const displayStatus = result?.summaryParams?.status
  return (
    readHttpStatus(result?.output) ??
    (typeof displayStatus === "number" ? displayStatus : undefined)
  )
}

/** Use the status already recorded by the probe, including partial streams. */
function readHttpStatus(output: unknown) {
  if (!output || typeof output !== "object") return
  if (
    "inferredHttpStatus" in output &&
    typeof output.inferredHttpStatus === "number"
  )
    return output.inferredHttpStatus
  if ("httpStatus" in output && typeof output.httpStatus === "number")
    return output.httpStatus
}
