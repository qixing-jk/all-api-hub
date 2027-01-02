import {
  readSafeUpstreamCode,
  UPSTREAM_ERROR_CODES,
} from "~/services/apiTransport/responseError"
import type { ApiResponseErrorDecoder } from "~/services/apiTransport/type"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Decodes OpenAI's documented non-2xx `{ error: { type, code, message } }`
 * response without applying disclosure policy.
 * https://platform.openai.com/docs/guides/error-codes/api-errors
 */
export const decodeOpenAICompatibleResponseError: ApiResponseErrorDecoder = (
  response,
) => {
  if (response.ok || !isRecord(response.body)) return null

  const error = response.body.error
  if (!isRecord(error)) return null

  const type = typeof error.type === "string" ? error.type.trim() : ""
  const responseType =
    typeof response.body.type === "string" ? response.body.type.trim() : ""
  const unauthorizedClient =
    response.status === 401 &&
    responseType === UPSTREAM_ERROR_CODES.UnauthorizedClient
  const message = typeof error.message === "string" ? error.message.trim() : ""
  if ((!type && !unauthorizedClient) || !message) return null

  const upstreamCode = unauthorizedClient
    ? UPSTREAM_ERROR_CODES.UnauthorizedClient
    : readSafeUpstreamCode(error.code)
  return {
    kind: "http",
    message,
    ...(upstreamCode ? { upstreamCode } : {}),
  }
}
