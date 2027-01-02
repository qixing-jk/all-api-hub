import { TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL } from "~/services/accountSiteDefinitions/identifiers"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { getErrorMessage } from "~/utils/core/error"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

type TrustedRouterRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE"
  body?: unknown
}

const statusToErrorCode = (status: number) => {
  if (status === 401) return API_ERROR_CODES.HTTP_401
  if (status === 403) return API_ERROR_CODES.HTTP_403
  if (status === 429) return API_ERROR_CODES.HTTP_429
  return API_ERROR_CODES.HTTP_OTHER
}

/** Reads `{ error: { code, message, type, source } }`. */
const readErrorMessage = (body: unknown): string | undefined => {
  if (!isRecord(body) || !isRecord(body.error)) return undefined
  const { message } = body.error
  return typeof message === "string" && message.trim()
    ? message.trim()
    : undefined
}

/**
 * Calls the TrustedRouter management API with the account's management key.
 *
 * The base URL is fixed whatever site URL the account saved, cookies are omitted
 * and redirects are refused, so the key reaches only TrustedRouter.
 */
export const fetchTrustedRouterManagement = async (
  request: ApiServiceRequest,
  endpoint: string,
  options: TrustedRouterRequestOptions = {},
): Promise<Record<string, unknown>> => {
  const managementKey =
    typeof request.auth?.accessToken === "string"
      ? request.auth.accessToken.trim()
      : ""
  if (!managementKey) {
    throw new ApiError(
      t("messages:operations.detection.getInfoFailed"),
      401,
      endpoint,
      API_ERROR_CODES.HTTP_401,
    )
  }

  const method = options.method ?? "GET"
  const headers = new Headers({
    Authorization: `Bearer ${managementKey}`,
    Accept: "application/json",
  })
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json")
  }

  const response = await fetchApiResponse<unknown>(
    {
      ...request,
      baseUrl: TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL,
      managementApiBaseUrl: TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL,
    },
    {
      endpoint,
      options: {
        method,
        headers,
        cache: "no-store",
        credentials: "omit",
        redirect: "error" as const,
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
      },
      currentTabTransport: "disabled",
      tempWindowFallback: { statusCodes: [], codes: [] },
    },
  )
  if (!response.ok) {
    throw new ApiError(
      getErrorMessage(
        readErrorMessage(response.body),
        t("messages:errors.api.requestFailed", { status: response.status }),
      ),
      response.status,
      endpoint,
      statusToErrorCode(response.status),
    )
  }
  if (!isRecord(response.body)) {
    throw new ApiError(
      t("messages:errors.api.invalidResponseFormat"),
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  }
  return response.body
}
