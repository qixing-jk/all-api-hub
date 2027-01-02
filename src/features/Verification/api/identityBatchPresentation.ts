import {
  IDENTITY_COMPLETION_CODES as CODE,
  IDENTITY_SAMPLE_COUNT,
} from "~/services/verification/modelQuality/identityConstants"
import type {
  IdentityExchange,
  IdentityReport,
} from "~/services/verification/modelQuality/modelAuthenticity"
import { isRecord } from "~/utils/core/object"

/**
 * Display-only classification of one sampled reply. HTTP 200 alone does not
 * prove that a reply can be scored, so response quality stays separate from the
 * transport outcome and never feeds back into the detector verdict.
 */
export const IDENTITY_ROW_QUALITIES = {
  Valid: "valid",
  Noncompliant: "noncompliant",
  Transport: "transport",
} as const
export type IdentityRowQuality =
  (typeof IDENTITY_ROW_QUALITIES)[keyof typeof IDENTITY_ROW_QUALITIES]

/** Batch state derived from usable replies, not from one sample's error. */
export const IDENTITY_BATCH_STATES = {
  Complete: "complete",
  Partial: "partial",
  Retry: "retry",
} as const
export type IdentityBatchState =
  (typeof IDENTITY_BATCH_STATES)[keyof typeof IDENTITY_BATCH_STATES]

const HTTP_ERROR_MIN = 400
const COMPLETION_CODES: ReadonlySet<string> = new Set([
  CODE.Refused,
  CODE.Incomplete,
])

/**
 * A refused or cut-short reply after HTTP success keeps the completion
 * diagnostic code and its text length. Stream, parse and network failures only
 * carry a plain error message, so they stay transfer failures.
 */
function isCompletionFailure({
  error,
  body,
}: IdentityExchange["output"]): boolean {
  return (
    error !== undefined &&
    COMPLETION_CODES.has(error) &&
    isRecord(body) &&
    typeof body.textLength === "number"
  )
}

/**
 * An HTTP error, a lost response or a broken response stream is a transport
 * failure. An HTTP 2xx whose reply was refused, truncated or unusable is a
 * response-quality problem.
 */
export function classifyIdentityRequest({
  valid,
  failed,
  output,
}: Pick<IdentityExchange, "valid" | "failed" | "output">): IdentityRowQuality {
  if (valid) return IDENTITY_ROW_QUALITIES.Valid
  if (output.status === undefined || output.status >= HTTP_ERROR_MIN)
    return IDENTITY_ROW_QUALITIES.Transport
  if (failed && !isCompletionFailure(output))
    return IDENTITY_ROW_QUALITIES.Transport
  return IDENTITY_ROW_QUALITIES.Noncompliant
}

/**
 * Summarize the sampled batch. One failed sample must not hide the usable
 * replies, and a response-quality problem must not be reported as an outage.
 * A fully usable batch keeps no raw exchange, so its slots come from the count;
 * a partial count without exchanges cannot be slotted and keeps its own copy.
 */
export function getIdentityBatch(report: IdentityReport | undefined) {
  if (!report) return
  const requests = report.requests ?? []
  const qualities: IdentityRowQuality[] = requests.length
    ? requests.map(classifyIdentityRequest)
    : report.valid >= IDENTITY_SAMPLE_COUNT
      ? Array<IdentityRowQuality>(IDENTITY_SAMPLE_COUNT).fill(
          IDENTITY_ROW_QUALITIES.Valid,
        )
      : []
  if (!qualities.length) return
  const total = qualities.length
  const state =
    report.valid >= total
      ? IDENTITY_BATCH_STATES.Complete
      : report.valid > 0
        ? IDENTITY_BATCH_STATES.Partial
        : IDENTITY_BATCH_STATES.Retry
  return {
    state,
    valid: Math.min(report.valid, total),
    total,
    qualities,
    hasNoncompliant: qualities.includes(IDENTITY_ROW_QUALITIES.Noncompliant),
    hasTransport: qualities.includes(IDENTITY_ROW_QUALITIES.Transport),
  } as const
}
export type IdentityBatch = NonNullable<ReturnType<typeof getIdentityBatch>>
