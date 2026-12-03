import {
  SUB2API_JWT_AUTH_REJECTION_CODES,
  SUB2API_SESSION_BINDING_MISMATCH_CODE,
} from "~/services/apiService/sub2api/type"
import { readSafeUpstreamCode } from "~/services/apiTransport/responseError"
import type { ApiResponseErrorDecoder } from "~/services/apiTransport/type"
import { getErrorMessage } from "~/utils/core/error"
import { isRecord } from "~/utils/core/object"

type Sub2ApiFailureEnvelope = {
  message?: string
  upstreamCode: string
  /** Deployment-specific machine reason (e.g. API_KEY_ADVANCED_SETTINGS_ADMIN_ONLY). */
  reason?: string
}

/** The session-binding middleware can answer with only its primary code. */
export const readSub2ApiSessionBindingMismatch = (body: unknown) =>
  isRecord(body) && body.code === SUB2API_SESSION_BINDING_MISMATCH_CODE
    ? SUB2API_SESSION_BINDING_MISMATCH_CODE
    : undefined

/** Reads only verified Sub2API failure envelopes and machine codes. */
export const readSub2ApiFailureEnvelope = (
  body: unknown,
): Sub2ApiFailureEnvelope | null => {
  if (!isRecord(body)) return null

  const isNumericFailure = typeof body.code === "number" && body.code !== 0
  const isSessionBindingMismatch = readSub2ApiSessionBindingMismatch(body)
  if (!isNumericFailure && !isSessionBindingMismatch) return null

  const upstreamCode = readSafeUpstreamCode(body.code)
  if (!upstreamCode) return null

  const message =
    typeof body.message === "string" ? body.message.trim() : undefined
  if (!message && !isSessionBindingMismatch) return null
  // Session-binding recovery depends on the primary authentication code.
  const reason =
    !isSessionBindingMismatch && typeof body.reason === "string"
      ? readSafeUpstreamCode(body.reason)
      : undefined
  return {
    ...(message ? { message } : {}),
    upstreamCode,
    ...(reason ? { reason } : {}),
  }
}

/** An access JWT rejection does not classify the outcome of refresh-token rotation. */
export function readSub2ApiJwtAuthRejection(
  body: unknown,
): { code: string; message: string } | null {
  if (
    !isRecord(body) ||
    typeof body.code !== "string" ||
    !SUB2API_JWT_AUTH_REJECTION_CODES.has(body.code) ||
    typeof body.message !== "string"
  )
    return null
  const message = body.message.trim()
  return message ? { code: body.code, message } : null
}

/**
 * Decodes Sub2API HTTP failures without applying disclosure policy.
 * The standard provider contract uses numeric `code`, string `message`, and
 * `code === 0` for success. JWT and session-binding middleware use named
 * codes that auth recovery must preserve. The 2xx parser owns business data.
 * https://github.com/Wei-Shaw/sub2api/blob/b1748c4ea99ce2120401a269142aa071e18a84da/backend/internal/pkg/response/response.go
 * https://github.com/Wei-Shaw/sub2api/blob/b1748c4ea99ce2120401a269142aa071e18a84da/backend/internal/server/middleware/session_binding.go
 */
export const decodeSub2ApiResponseError: ApiResponseErrorDecoder = (
  response,
) => {
  if (response.ok) return null

  const jwtRejection =
    response.status === 401 ? readSub2ApiJwtAuthRejection(response.body) : null
  const failure: Sub2ApiFailureEnvelope | null = jwtRejection
    ? { upstreamCode: jwtRejection.code, message: jwtRejection.message }
    : readSub2ApiFailureEnvelope(response.body)
  return {
    kind: failure ? "business" : "http",
    message: getErrorMessage(
      failure?.message,
      `Sub2API request failed: ${response.status}`,
    ),
    ...(failure
      ? { upstreamCode: failure.reason ?? failure.upstreamCode }
      : { unattributedMessage: true }),
  }
}
