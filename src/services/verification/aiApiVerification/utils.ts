import { UPSTREAM_ERROR_CODES } from "~/services/apiTransport/responseError"
import { getErrorMessage } from "~/utils/core/error"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

import {
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  REQUEST_TIMEOUT_SUMMARY_KEY,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
} from "./types"

/**
 * Report a caller-interrupted probe without claiming it passed or failed.
 *
 * Callers stop a run by aborting the in-flight request; the registry may settle
 * that request either way, so both paths build this same synthetic result.
 * `mode` is omitted for probes that never reach a model request.
 */
export function buildStoppedProbeResult(
  probeId: ApiVerificationProbeId,
  mode?: ApiVerificationMode,
): ApiVerificationProbeResult {
  return {
    id: probeId,
    mode: probeId === API_VERIFICATION_PROBE_IDS.Models ? undefined : mode,
    status: API_VERIFICATION_PROBE_STATUSES.Unsupported,
    latencyMs: 0,
    summary: "Stopped",
    summaryKey: "verifyDialog.summaries.stopped",
  }
}

export type ProbeCredentials = {
  apiKey: string
  requestHeaders?: Record<string, string>
  /** Profile requests distinguish private values from public client metadata. */
  sensitiveHeaderValues?: string[]
}

/** Direct callers without profile metadata supply only custom headers. */
export function getProbeSecrets(params: ProbeCredentials) {
  return [
    params.apiKey,
    ...(params.sensitiveHeaderValues ??
      Object.values(params.requestHeaders ?? {})),
  ]
}

/**
 * Convert an unknown error into a safe, user-displayable summary.
 */
export function toSanitizedErrorSummary(
  error: unknown,
  secretsToRedact: string[],
): string {
  const raw = getErrorMessage(error)
  return sanitizeSensitiveErrorText(raw, secretsToRedact)
}

/**
 * Identify caller-initiated cancellation before probe error fallbacks convert it
 * into a failed verification result.
 */
export function isAbortError(
  error: unknown,
  abortSignal?: AbortSignal,
): boolean {
  if (abortSignal?.aborted) return true
  if (!error || typeof error !== "object") return false

  const candidate = error as { code?: unknown; name?: unknown }
  return candidate.name === "AbortError" || candidate.code === "ABORT_ERR"
}

/**
 * Map inferred HTTP status to a stable i18n summary key.
 *
 * These keys are shared between verification UIs (API verification + CLI support verification).
 */
export function summaryKeyFromHttpStatus(
  status: number | undefined,
): string | undefined {
  if (status === 401) return "verifyDialog.summaries.unauthorized"
  if (status === 403) return "verifyDialog.summaries.forbidden"
  if (status === 404) return "verifyDialog.summaries.endpointNotFound"
  if (status === 408 || status === 504) return REQUEST_TIMEOUT_SUMMARY_KEY
  return undefined
}

/** Recognize timeout evidence without inferring it from arbitrary backend text. */
export function isRequestTimeoutError(error: unknown): boolean {
  const record = readObjectRecord(error)
  return (
    record?.name === "TimeoutError" ||
    record?.code === "ETIMEDOUT" ||
    [408, 504].includes(inferStructuredHttpStatus(error) ?? 0) ||
    Boolean(
      record?.cause &&
      record.cause !== error &&
      isRequestTimeoutError(record.cause),
    )
  )
}

/**
 * Build safe, structured failure diagnostics for UI copy and analytics.
 *
 * `summaryKey` may use a status parsed from the sanitized message for better
 * local UI feedback, but `output.inferredHttpStatus` only uses structured error
 * fields so analytics does not depend on provider text.
 */
export function buildSafeProbeFailureDiagnostics(
  error: unknown,
  sanitizedMessage: string,
) {
  const displayStatus = inferHttpStatus(error, sanitizedMessage)
  const analyticsStatus = inferStructuredHttpStatus(error)
  // The compatible SDK keeps the decoded error in data, separate from its message.
  // Retain only this known recovery code, never arbitrary provider data or codes.
  const data = readObjectRecord(readObjectRecord(error)?.data)
  const upstreamCode = readObjectRecord(error)?.upstreamCode
  const chatDisabled =
    analyticsStatus === 400 &&
    readObjectRecord(data?.error)?.code === "chat_completions_disabled"
  const unauthorizedClient =
    analyticsStatus === 401 &&
    (upstreamCode === UPSTREAM_ERROR_CODES.UnauthorizedClient ||
      data?.type === UPSTREAM_ERROR_CODES.UnauthorizedClient)

  return {
    summaryKey: isRequestTimeoutError(error)
      ? REQUEST_TIMEOUT_SUMMARY_KEY
      : summaryKeyFromHttpStatus(displayStatus),
    summaryParams:
      typeof displayStatus === "number" ? { status: displayStatus } : undefined,
    output:
      typeof analyticsStatus === "number" && analyticsStatus !== 200
        ? {
            inferredHttpStatus: analyticsStatus,
            ...(chatDisabled
              ? { upstreamCode: "chat_completions_disabled" }
              : {}),
            ...(unauthorizedClient
              ? { upstreamCode: UPSTREAM_ERROR_CODES.UnauthorizedClient }
              : {}),
          }
        : undefined,
  }
}

/** Derive display text and structured diagnostics from the same sanitized failure. */
export function getProbeFailureDetails(error: unknown, secrets: string[]) {
  const summary = toSanitizedErrorSummary(error, secrets)
  return { summary, ...buildSafeProbeFailureDiagnostics(error, summary) }
}

const SDK_RETRY_ERROR = "AI_RetryError"

/** Reads valid HTTP status integers from structured status fields. */
function readFiniteStatus(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) && value >= 100 && value <= 599
      ? value
      : undefined
  }
  if (typeof value === "string") {
    const parsed = Number(value)
    if (Number.isInteger(parsed) && parsed >= 100 && parsed <= 599) {
      return parsed
    }
  }
  return undefined
}

/** Narrows object-like values before inspecting known metadata fields. */
function readObjectRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined
}

/**
 * Infer an HTTP status code only from structured error metadata.
 *
 * Use this for analytics-facing diagnostics so provider/user text cannot change
 * the coarse failure category.
 */
export function inferStructuredHttpStatus(error: unknown): number | undefined {
  const errorRecord = readObjectRecord(error)
  if (!errorRecord) return undefined

  const directStatus =
    readFiniteStatus(errorRecord.status) ??
    readFiniteStatus(errorRecord.statusCode)
  if (typeof directStatus === "number") return directStatus

  const responseRecord = readObjectRecord(errorRecord.response)
  const responseStatus =
    readFiniteStatus(responseRecord?.status) ??
    readFiniteStatus(responseRecord?.statusCode)
  if (typeof responseStatus === "number") return responseStatus

  // After the AI SDK exhausts its retries, only the final attempt describes the failure.
  if (errorRecord.name === SDK_RETRY_ERROR) {
    const lastError = readObjectRecord(errorRecord.lastError)
    const lastStatus =
      readFiniteStatus(lastError?.statusCode) ??
      readFiniteStatus(lastError?.status)
    if (lastStatus !== undefined) return lastStatus
  }

  if (errorRecord.cause && errorRecord.cause !== error) {
    return inferStructuredHttpStatus(errorRecord.cause)
  }

  return undefined
}

/**
 * Infer an HTTP status code from a thrown error object and/or a sanitized message.
 *
 * The AI SDK may throw different error shapes depending on provider/version, so we
 * check a few common fields before falling back to parsing the message text.
 */
export function inferHttpStatus(
  error: unknown,
  sanitizedMessage: string,
): number | undefined {
  const structuredStatus = inferStructuredHttpStatus(error)
  if (typeof structuredStatus === "number") return structuredStatus

  const match = sanitizedMessage.match(/\b(401|403|404|429|500|502|503)\b/)
  return match ? Number(match[1]) : undefined
}
