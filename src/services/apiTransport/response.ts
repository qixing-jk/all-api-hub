import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiResponse } from "~/services/apiTransport/type"
import {
  classifyProtectionResponse,
  PROTECTION_RESPONSES,
  type ProtectionResponse,
} from "~/services/protectionBypass/response"
import { TEMP_WINDOW_RESPONSE_TYPES } from "~/types/tempWindowFetch"
import { getErrorMessage } from "~/utils/core/error"
import { t } from "~/utils/i18n/core"

const replaySafeDirectHtmlErrors = new WeakSet<ApiError>()
const protectionResponses = new WeakMap<ApiError, ProtectionResponse>()
export const DIRECT_HTML_CHALLENGE = {
  statusCode: 200,
  code: API_ERROR_CODES.ROBOT_CHALLENGE,
  mediaType: "text/html",
} as const

/** Identifies a protection error after giving HTTP throttling precedence. */
function getProtectionResponseError(
  body: unknown,
  status: number,
  endpoint?: string,
  headers?: HeadersInit,
): ApiError | undefined {
  if (status === 429) return undefined
  const protection = classifyProtectionResponse(body, headers)
  if (!protection) return undefined

  const error = new ApiError(
    t("messages:errors.api.verificationRequired"),
    status,
    endpoint,
    API_ERROR_CODES.ROBOT_CHALLENGE,
  )
  error.unattributedMessage = true
  protectionResponses.set(error, protection)
  return error
}

/** Keep a known challenge distinct from malformed JSON or account rejection. */
export function assertNotProtectionResponse(
  body: unknown,
  status: number,
  endpoint?: string,
  headers?: HeadersInit,
): void {
  const error = getProtectionResponseError(body, status, endpoint, headers)
  if (error) throw error
}

/** Whether transport recognized the response as a protection page. */
export function isClassifiedProtectionResponseError(error: unknown): boolean {
  return error instanceof ApiError && protectionResponses.has(error)
}

/** A script challenge alone cannot establish whether a write took effect. */
export function assertNotDirectProtectionResponse(
  response: Response,
  endpoint?: string,
  body?: unknown,
  readResponseType?:
    | typeof TEMP_WINDOW_RESPONSE_TYPES.Text
    | typeof TEMP_WINDOW_RESPONSE_TYPES.Json,
): void {
  const error = getProtectionResponseError(
    body,
    response.status,
    endpoint,
    response.headers,
  )
  if (!error) return
  const protection = protectionResponses.get(error)
  const mediaType = response.headers.get("content-type")?.split(";", 1)[0]
  const directHtml =
    response.status === DIRECT_HTML_CHALLENGE.statusCode &&
    !response.redirected &&
    mediaType?.trim().toLowerCase() === DIRECT_HTML_CHALLENGE.mediaType
  const recoverScript =
    directHtml &&
    protection === PROTECTION_RESPONSES.ScriptChallenge &&
    readResponseType !== undefined
  // Text callers own all other HTML, including ordinary frontend fallbacks.
  if (readResponseType === TEMP_WINDOW_RESPONSE_TYPES.Text && !recoverScript)
    return
  if (
    recoverScript ||
    (directHtml && protection === PROTECTION_RESPONSES.EdgeInterception)
  ) {
    replaySafeDirectHtmlErrors.add(error)
  }
  throw error
}

/** Only the isolated Bearer read policy admits a direct script response. */
export function isReadScriptChallengeError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    replaySafeDirectHtmlErrors.has(error) &&
    protectionResponses.get(error) === PROTECTION_RESPONSES.ScriptChallenge
  )
}

/** Whether the direct HTML challenge permits replay of this particular operation. */
export function isReplaySafeDirectHtmlResponseError(error: unknown): boolean {
  return error instanceof ApiError && replaySafeDirectHtmlErrors.has(error)
}

/** Returns whether a value is the shared API response envelope. */
export function isApiResponseBody(
  value: unknown,
): value is ApiResponse<unknown> {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  return (
    typeof record.success === "boolean" &&
    typeof record.message === "string" &&
    "data" in record
  )
}

/**
 * Extract the `data` field from a JSON API response, throwing on invalid shape.
 * @param body Parsed JSON body from upstream.
 * @param endpoint Optional endpoint for richer error context.
 * @returns Extracted `data` payload cast to T.
 */
export function extractDataFromApiResponseBody<T>(
  body: unknown,
  endpoint?: string,
): T {
  const invalidResponseMessage = t("messages:errors.api.invalidResponseFormat")

  if (!body || typeof body !== "object") {
    throw new ApiError(
      invalidResponseMessage,
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  }

  const record = body as Record<string, unknown>

  if (record.success === false) {
    const message =
      typeof record.message === "string"
        ? getErrorMessage(record.message, invalidResponseMessage)
        : invalidResponseMessage
    throw new ApiError(
      message,
      undefined,
      endpoint,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  }

  if (!("data" in record) || record.data === undefined) {
    throw new ApiError(
      invalidResponseMessage,
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  }

  return record.data as T
}
