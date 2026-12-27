import { TelemetryEndpointError } from "~/services/apiCredentialProfiles/telemetry/attempts"
import { parseRetryAfterHeader } from "~/services/apiCredentialProfiles/telemetry/retryAfter"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiAuthTokenMode } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { getErrorMessage } from "~/utils/core/error"

type TelemetryJsonFetchResult = {
  endpoint: string
  json: unknown
}

/**
 * Bounds each telemetry request so a stalled provider endpoint cannot hang
 * the whole refresh flow; telemetry is best-effort and retried on the next
 * scheduled refresh.
 */
export const TELEMETRY_REQUEST_TIMEOUT_MS = 10_000

/** Fetches one read-only telemetry endpoint and normalizes transport failures. */
export async function fetchTelemetryJson(params: {
  beforeDispatch?: () => Promise<void>
  baseUrl: string
  requestHeaders?: Record<string, string>
  endpoint: string
  bearerToken?: string
  authTokenMode?: ApiAuthTokenMode
}): Promise<TelemetryJsonFetchResult> {
  try {
    const response = await fetchApiResponse<unknown>(
      {
        beforeDispatch: params.beforeDispatch,
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: params.baseUrl,
        requestHeaders: params.requestHeaders,
        auth: {
          authType: params.bearerToken
            ? AuthTypeEnum.AccessToken
            : AuthTypeEnum.None,
          accessToken: params.bearerToken,
        },
        requestTimeoutMs: TELEMETRY_REQUEST_TIMEOUT_MS,
      },
      {
        endpoint: params.endpoint,
        options: {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
        },
        ...(params.authTokenMode
          ? { authTokenMode: params.authTokenMode }
          : {}),
      },
      true, // Read Retry-After even when an HTTP error has no JSON body.
    )
    if (!response.ok) {
      // Carry the server's cooldown as a structured field so the background
      // scheduler can wait out a 429 instead of retrying on its own cadence.
      const retryAfterHeader =
        response.status === 429 || response.status === 503
          ? response.headers["retry-after"]
          : undefined
      const retryAfterMs = parseRetryAfterHeader(retryAfterHeader, Date.now())

      throw new TelemetryEndpointError(
        `请求失败: ${response.status}`,
        params.endpoint,
        response.status === 404 || response.status === 405,
        retryAfterMs,
        response.status,
      )
    }

    return {
      endpoint: params.endpoint,
      // Provider envelopes stay intact for the protocol-specific parsers.
      json: response.body,
    }
  } catch (error) {
    if (error instanceof TelemetryEndpointError) throw error

    if (error instanceof ApiError) {
      throw new TelemetryEndpointError(
        error.message,
        error.endpoint ?? params.endpoint,
        error.statusCode === 404 || error.statusCode === 405,
        undefined,
        error.statusCode,
      )
    }

    if (error instanceof SyntaxError) {
      throw new TelemetryEndpointError("Non-JSON response", params.endpoint)
    }

    throw new TelemetryEndpointError(
      `Network request failed: ${getErrorMessage(error)}`,
      params.endpoint,
    )
  }
}
