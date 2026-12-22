import { readSub2ApiFailureEnvelope } from "~/services/apiService/sub2api/responseError"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiTransportResponse } from "~/services/apiTransport/type"

const toRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

export const getHttpErrorCode = (status: number) => {
  if (status === 401) return API_ERROR_CODES.HTTP_401
  if (status === 403) return API_ERROR_CODES.HTTP_403
  if (status === 429) return API_ERROR_CODES.HTTP_429
  return API_ERROR_CODES.HTTP_OTHER
}

/** Some check-in deployments report string business codes outside the family envelope. */
function readCheckInFailure(body: Record<string, unknown> | null) {
  if (
    !body ||
    typeof body.message !== "string" ||
    (typeof body.code !== "string" && typeof body.code !== "number")
  )
    return null
  return {
    message: body.message.trim(),
    upstreamCode: String(body.code),
    reason:
      typeof body.reason === "string" && body.reason ? body.reason : undefined,
  }
}

/**
 * Parses the code/message/data envelope shared by Sub2API check-in providers.
 * Keep reason precedence, HTTP classification and source-specific copy here;
 * deployment status fields and mutation results remain with each adapter.
 */
export function createCheckInCodeEnvelopeParser(
  sourceName: string,
  { preserveHttpStatusForUnknownEnvelope = false } = {},
) {
  const invalidResponse = (endpoint: string) =>
    new ApiError(
      `Invalid ${sourceName} daily check-in response`,
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )

  const parseEnvelopeData = (
    response: ApiTransportResponse<unknown>,
    endpoint: string,
    {
      allowMissingSuccessMessage = false,
      formatFailureMessage,
    }: {
      allowMissingSuccessMessage?: boolean
      formatFailureMessage?: (
        message: string,
        code: string,
      ) => string | undefined
    } = {},
  ): Record<string, unknown> => {
    const envelope = toRecord(response.body)
    if (!response.ok || envelope?.code !== 0) {
      const failure =
        (!response.ok ? readSub2ApiFailureEnvelope(envelope) : null) ??
        readCheckInFailure(envelope)
      if (
        !failure &&
        (response.ok || (envelope && !preserveHttpStatusForUnknownEnvelope))
      )
        throw invalidResponse(endpoint)
      const code = failure?.reason ?? failure?.upstreamCode
      // An explicit empty string lets the caller localize the known reason.
      const message =
        code && failure?.message !== undefined
          ? formatFailureMessage?.(failure.message, code)
          : undefined
      throw new ApiError(
        message ??
          (failure?.message ||
            `${sourceName} daily check-in request failed with HTTP ${response.status}`),
        response.ok ? undefined : response.status,
        endpoint,
        response.ok
          ? API_ERROR_CODES.BUSINESS_ERROR
          : getHttpErrorCode(response.status),
        code,
      )
    }
    if (
      typeof envelope.message !== "string" &&
      !(allowMissingSuccessMessage && envelope.message === undefined)
    )
      throw invalidResponse(endpoint)
    const data = toRecord(envelope.data)
    if (!data) throw invalidResponse(endpoint)
    return data
  }

  return { parseEnvelopeData, invalidResponse }
}
