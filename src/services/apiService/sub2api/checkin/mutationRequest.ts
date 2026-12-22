import { readSub2ApiJwtAuthRejection } from "~/services/apiService/sub2api/responseError"
import { SUB2API_SESSION_BINDING_MISMATCH_CODE } from "~/services/apiService/sub2api/type"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

/** Recognize middleware and provider-specific login rejections while excluding ambiguous grant data. */
function readAuthRejection(
  body: unknown,
  isNativeLoginRejection?: (envelope: Record<string, unknown>) => boolean,
) {
  if (!isRecord(body)) return
  const { code } = body
  const jwtRejection = readSub2ApiJwtAuthRejection(body)
  if (jwtRejection && Object.keys(body).length === 2) return jwtRejection
  const message =
    typeof body.message === "string" ? body.message.trim() : undefined
  if (
    code === SUB2API_SESSION_BINDING_MISMATCH_CODE &&
    Object.keys(body).every(
      (key) => key === "code" || key === "message" || key === "reason",
    )
  )
    return { code, message }
  if (isNativeLoginRejection?.(body)) {
    if (typeof code === "string" && message) return { code, message }
    if (typeof body.error === "string" && Object.keys(body).length === 1)
      return { code: undefined, message: undefined }
  }
}

/** A check-in POST can be recovered only when its response identifies a pre-handler rejection. */
export async function postSub2ApiCheckIn<T = unknown>(
  request: ApiServiceRequest,
  endpoint: string,
  {
    beforeDispatch,
    responseType,
    isNativeLoginRejection,
    ...init
  }: {
    beforeDispatch?: () => Promise<void>
    responseType?: "text"
    body?: string
    headers?: HeadersInit
    dispatchDeadlineAt?: number
    isNativeLoginRejection?: (envelope: Record<string, unknown>) => boolean
  } = {},
): Promise<ApiTransportResponse<T>> {
  const unconfirmed = () =>
    new ApiError(
      "Unrecognized Sub2API check-in mutation response (HTTP 401)",
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  let response: ApiTransportResponse<T>
  try {
    response = await fetchApiResponse<T>(request, {
      endpoint,
      ...(beforeDispatch ? { beforeDispatch } : {}),
      // A redirect can forward the POST or return a 401 from a different handler.
      options: {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        ...init,
      },
      ...(responseType ? { responseType } : {}),
    })
  } catch (error) {
    // A transport error has no provider envelope to establish who rejected the POST.
    if (error instanceof ApiError && error.statusCode === 401)
      throw unconfirmed()
    throw error
  }
  if (response.status !== 401) return response
  let body: unknown = response.body
  if (responseType === "text" && typeof body === "string") {
    try {
      body = JSON.parse(body)
    } catch {
      throw unconfirmed()
    }
  }
  const rejection = readAuthRejection(body, isNativeLoginRejection)
  if (!rejection) throw unconfirmed()
  throw new ApiError(
    rejection.message || "Sub2API check-in authentication required",
    401,
    endpoint,
    API_ERROR_CODES.HTTP_401,
    rejection.code,
  )
}
