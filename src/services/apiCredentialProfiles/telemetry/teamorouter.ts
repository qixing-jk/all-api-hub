import { CURRENCIES } from "~/constants/money"
import type { AdapterSuccess } from "~/services/apiCredentialProfiles/telemetry/adapters"
import {
  attemptFromError,
  prepareTelemetrySecrets,
  TelemetryEndpointError,
} from "~/services/apiCredentialProfiles/telemetry/attempts"
import type {
  TelemetryPatch,
  TelemetryQuery,
} from "~/services/apiCredentialProfiles/telemetry/contracts"
import { fetchTelemetryJson } from "~/services/apiCredentialProfiles/telemetry/transport"
import {
  parseNonNegativeInteger,
  requireUsdDecimal,
} from "~/services/apiService/teamorouter/parsing"
import { API_CREDENTIAL_TELEMETRY_SOURCES } from "~/types/apiCredentialProfiles"
import { isRecord } from "~/utils/core/object"

import { getRetryAfterDelayMs } from "./retryAfter"

export const TEAMOROUTER_TELEMETRY_ENDPOINTS = {
  balance: "/v1/billing/balance",
  costs: "/v1/billing/costs",
  usage: "/v1/usage",
} as const

/** Preserve the failed endpoint when native telemetry cannot be parsed. */
function invalidTelemetryResponse(endpoint: string): never {
  throw new TelemetryEndpointError("Invalid TeamoRouter response", endpoint)
}

/** Balance and cost share an exact, explicitly USD money representation. */
function readUsdMoney(value: unknown, endpoint: string): string {
  if (!isRecord(value) || value.currency !== CURRENCIES.USD)
    return invalidTelemetryResponse(endpoint)
  try {
    return requireUsdDecimal(value.value)
  } catch {
    return invalidTelemetryResponse(endpoint)
  }
}

/** Missing or invalid counters stay unavailable instead of becoming zero. */
function readCount(value: unknown, endpoint: string): number {
  return parseNonNegativeInteger(value) ?? invalidTelemetryResponse(endpoint)
}

/** API-key telemetry contract: https://teamorouter.com/docs/open-api. */
export async function queryTeamorouterUsage(
  profile: TelemetryQuery,
): Promise<AdapterSuccess> {
  const now = new Date()
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const startTime = Math.floor(start.getTime() / 1000)
  const endTime = Math.max(startTime + 1, Math.floor(now.getTime() / 1000))
  const query = new URLSearchParams({
    start_time: String(startTime),
    end_time: String(endTime),
  })
  const read = async (endpoint: string) =>
    (
      await fetchTelemetryJson({
        beforeDispatch: profile.beforeDispatch,
        baseUrl: new URL(profile.baseUrl).origin,
        bearerToken: profile.apiKey,
        requestHeaders: profile.requestHeaders,
        endpoint,
      })
    ).json
  const readWindow = async (endpoint: string) => {
    const body = await read(`${endpoint}?${query}`)
    if (
      !isRecord(body) ||
      body.start_time !== startTime ||
      body.end_time !== endTime
    )
      return invalidTelemetryResponse(endpoint)
    return body
  }
  const queries: { endpoint: string; query: () => Promise<TelemetryPatch> }[] =
    [
      {
        endpoint: TEAMOROUTER_TELEMETRY_ENDPOINTS.balance,
        query: async () => {
          const endpoint = TEAMOROUTER_TELEMETRY_ENDPOINTS.balance
          const body = await read(endpoint)
          if (!isRecord(body)) return invalidTelemetryResponse(endpoint)
          return {
            balance: {
              amount: readUsdMoney(body.balance, endpoint),
              currency: CURRENCIES.USD,
            },
          }
        },
      },
      {
        endpoint: TEAMOROUTER_TELEMETRY_ENDPOINTS.costs,
        query: async () => {
          const endpoint = TEAMOROUTER_TELEMETRY_ENDPOINTS.costs
          const body = await readWindow(endpoint)
          return { todayCostUsd: readUsdMoney(body.total_amount, endpoint) }
        },
      },
      {
        endpoint: TEAMOROUTER_TELEMETRY_ENDPOINTS.usage,
        query: async () => {
          const endpoint = TEAMOROUTER_TELEMETRY_ENDPOINTS.usage
          const body = await readWindow(endpoint)
          if (!isRecord(body.usage)) return invalidTelemetryResponse(endpoint)
          const counters = body.usage
          return {
            todayRequests: readCount(body.requests, endpoint),
            todayTokens: {
              upload:
                readCount(counters.input_tokens, endpoint) +
                readCount(counters.cached_write_tokens, endpoint) +
                readCount(counters.cached_read_tokens, endpoint),
              download: readCount(counters.output_tokens, endpoint),
              total: readCount(counters.total_tokens, endpoint),
            },
          }
        },
      },
    ]
  // Independent provider reads retain usable facts and surface each failure.
  const results = await Promise.allSettled(queries.map(({ query }) => query()))
  const data: TelemetryPatch = {}
  const attempts: NonNullable<AdapterSuccess["attempts"]> = []
  const secrets = prepareTelemetrySecrets([
    profile.apiKey,
    ...Object.values(profile.requestHeaders ?? {}),
  ])
  let endpoint: string | undefined
  for (const [index, result] of results.entries()) {
    const queryEndpoint = queries[index]!.endpoint
    if (result.status === "fulfilled") {
      Object.assign(data, result.value)
      endpoint ??= queryEndpoint
    } else {
      attempts.push(
        attemptFromError(
          API_CREDENTIAL_TELEMETRY_SOURCES.TeamorouterUsage,
          queryEndpoint,
          result.reason,
          secrets,
        ),
      )
    }
  }
  if (!endpoint)
    throw new TelemetryEndpointError(
      attempts[0]?.message ?? "TeamoRouter telemetry unavailable",
      TEAMOROUTER_TELEMETRY_ENDPOINTS.balance,
      false,
      getRetryAfterDelayMs(attempts),
    )
  return {
    source: API_CREDENTIAL_TELEMETRY_SOURCES.TeamorouterUsage,
    endpoint,
    data,
    attempts,
  }
}
