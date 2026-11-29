import type { ApiResponseErrorDecoder } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { REFABLE_RESPONSE_CODES } from "./constants"

/** A concurrent refresh may have consumed the browser's previous cookie. */
export const isRefableReusedRefresh = (
  status: number | undefined,
  message: unknown,
) =>
  status === 401 &&
  typeof message === "string" &&
  /已被使用或失效|already used/i.test(message)

/**
 * Refable reports business failures on non-2xx responses with the same
 * `{code:0, message, error_key?}` envelope it uses for HTTP-200 failures, so
 * the transport keeps the console's own message instead of a generic status.
 * A Cloudflare HTML block page has no such envelope and stays unattributed.
 */
function decodeRefableResponseError(
  response: { ok: boolean; status: number; body: unknown },
  _context: { endpoint: string },
) {
  const envelope = isRecord(response.body) ? response.body : undefined
  if (!envelope || envelope.code !== REFABLE_RESPONSE_CODES.Failure) return null
  const message =
    typeof envelope.message === "string" && envelope.message
      ? envelope.message
      : null
  if (!message) return null
  return {
    kind: "business" as const,
    message,
    ...(typeof envelope.error_key === "string" && envelope.error_key
      ? { upstreamCode: envelope.error_key }
      : {}),
  }
}

export const refableResponseErrorDecoder: ApiResponseErrorDecoder =
  decodeRefableResponseError
