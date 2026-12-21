import {
  API_ERROR_CODES,
  ApiError,
  type ApiErrorCode,
} from "~/services/apiTransport/errors"
import {
  HTTP_METHODS,
  isSafeHttpMethod,
} from "~/services/apiTransport/httpMethods"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { notifyApiTransportObserver } from "~/services/apiTransport/requestExecution"
import {
  API_OPERATION_SEMANTICS,
  type ApiServiceRequest,
  type ApiTransportResponse,
} from "~/services/apiTransport/type"
import { TEMP_WINDOW_RESPONSE_TYPES } from "~/types/tempWindowFetch"
import { isRecord } from "~/utils/core/object"

/** Malformed console payloads are protocol errors, never partial data. */
export function invalidBananaRouterResponse(endpoint: string): never {
  throw new ApiError(
    "Invalid BananaRouter response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

const httpErrorCode = (status: number): ApiErrorCode =>
  status === 401
    ? API_ERROR_CODES.HTTP_401
    : status === 403
      ? API_ERROR_CODES.HTTP_403
      : status === 429
        ? API_ERROR_CODES.HTTP_429
        : status >= 400 && status < 500 && status !== 408 && status !== 499
          ? // Other 4xx answers are business rejections (validation, missing
            // resources); the mutation layer uses that to prove the write was
            // not applied instead of guessing.
            API_ERROR_CODES.BUSINESS_ERROR
          : API_ERROR_CODES.HTTP_OTHER

/**
 * Every account route answers failures as `{"error":{"code","message"}}`
 * (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`) and successes as the raw JSON
 * payload with no success envelope, so the transport reads text and decodes
 * both sides itself. Delete answers `{}`; a 401 means the 30-day console JWT
 * expired and re-login is required.
 */
async function fetchBananaRouterResponse(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiTransportResponse<unknown>> {
  const method = (options.method ?? HTTP_METHODS.Get).toUpperCase()
  const isRead = isSafeHttpMethod(method)
  const response = await fetchApiResponse<unknown>(
    {
      ...request,
      // Identity/inventory reads do not establish that a mutation was sent.
      observer: isRead ? undefined : request.observer,
    },
    {
      endpoint,
      responseType: TEMP_WINDOW_RESPONSE_TYPES.Text,
      operationSemantics: isRead ? API_OPERATION_SEMANTICS.Read : undefined,
      options: { cache: "no-store", ...options },
      currentTabTransport: "disabled",
    },
  )
  if (!response.ok) {
    let parsed: unknown
    try {
      parsed = parseJsonBody(response.body, endpoint)
    } catch {
      // Gateways may return HTML; the HTTP status still defines the failure.
    }
    const envelope =
      isRecord(parsed) && isRecord(parsed.error) ? parsed.error : undefined
    const message =
      envelope && typeof envelope.message === "string" && envelope.message
        ? envelope.message
        : undefined
    throw new ApiError(
      message || `BananaRouter request failed: ${response.status}`,
      response.status,
      endpoint,
      httpErrorCode(response.status),
      envelope && typeof envelope.code === "string" && envelope.code
        ? envelope.code
        : undefined,
    )
  }
  // Accepted writes answer 200 with an empty object.
  if (!isRead)
    notifyApiTransportObserver(request.observer, "onMutationAccepted")
  return response
}

/** Read one console route and decode its JSON payload. */
export async function fetchBananaRouterData(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  const response = await fetchBananaRouterResponse(request, endpoint, options)
  if (typeof response.body === "string" && !response.body.trim()) return {}
  return parseJsonBody(response.body, endpoint)
}

/** Empty answers carry no fields; non-JSON answers are rejected. */
function parseJsonBody(body: unknown, endpoint: string): unknown {
  if (typeof body !== "string" || !body.trim()) return {}
  try {
    return JSON.parse(body)
  } catch {
    return invalidBananaRouterResponse(endpoint)
  }
}
