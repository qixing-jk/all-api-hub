import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { fetchApi } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { isRecord } from "~/utils/core/object"

import { resolveMidcodeBearer } from "./constants"

/**
 * MidCode answers its account routes with bare JSON objects
 * (`{balance_credits}`, `{api_keys}`, `{groups}`, …) and reports failures as
 * `{error}` with an HTTP status; a rejected credential is always HTTP 401.
 */
export function invalidMidcodeResponse(endpoint: string): never {
  throw new ApiError(
    "Invalid MidCode response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

/**
 * The saved credential is a local envelope holding the API key and/or the
 * console JWT, so the bearer sent upstream is the decoded half rather than the
 * stored string.
 */
function withMidcodeBearer(
  request: ApiServiceRequest,
  endpoint: string,
): ApiServiceRequest {
  if (request.auth.authType !== AuthTypeEnum.AccessToken) return request
  const bearer = resolveMidcodeBearer(request.auth.accessToken)
  if (!bearer)
    throw new ApiError(
      "MidCode account credential is missing or invalid",
      undefined,
      endpoint,
      API_ERROR_CODES.HTTP_401,
    )
  return {
    ...request,
    auth: {
      ...request.auth,
      authType: AuthTypeEnum.AccessToken,
      accessToken: bearer,
    },
  }
}

/** Reads one console route without reusing another operation's cached facts. */
export async function fetchMidcodeData(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  const method = (options.method ?? "GET").toUpperCase()
  const isMutation = !isSafeHttpMethod(method)
  const authenticatedRequest = withMidcodeBearer(request, endpoint)
  try {
    const body = await fetchApi<unknown>(
      {
        ...authenticatedRequest,
        // Identity/inventory reads do not establish that a mutation was sent.
        observer: isMutation ? request.observer : undefined,
      },
      {
        endpoint,
        options: { cache: "no-store", ...options },
        currentTabTransport: "disabled",
      },
      false,
    )
    // MidCode reports refusals through HTTP errors. A successful write cannot
    // become retryable merely because its subsequent inventory read fails.
    if (isMutation) request.observer?.onMutationAccepted?.()
    return body
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 401)
      throw new ApiError(
        "MidCode credential rejected",
        401,
        endpoint,
        API_ERROR_CODES.HTTP_401,
      )
    throw error
  }
}

/** Reads one console route and requires a JSON object payload. */
export async function fetchMidcodeObject(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<Record<string, unknown>> {
  const body = await fetchMidcodeData(request, endpoint, options)
  if (!isRecord(body)) return invalidMidcodeResponse(endpoint)
  return body
}
