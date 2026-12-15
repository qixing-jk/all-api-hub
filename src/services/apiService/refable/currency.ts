import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableData } from "./transport"

/** Optional public display conversion; a missing rate must not hide USD prices. */
export async function fetchRefableCnyRate(
  request: ApiServiceRequest,
): Promise<number | undefined> {
  try {
    const data = await fetchRefableData(request, REFABLE_ENDPOINTS.PublicConfig)
    return parseRefableCnyRate(data)
  } catch (error) {
    if (request.abortSignal?.aborted) throw error
    return undefined
  }
}

/** Account onboarding uses the shared default when no provider conversion is available. */
export async function fetchRefableAccountExchangeRate(
  request: ApiServiceRequest,
): Promise<number> {
  return (await fetchRefableCnyRate(request)) ?? DEFAULT_USD_TO_CNY_RATE
}

/** Read the optional display rate from the public configuration. */
export function parseRefableCnyRate(data: unknown) {
  const rate =
    isRecord(data) && isRecord(data.currency)
      ? data.currency.cnyRate
      : undefined
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? rate
    : undefined
}
