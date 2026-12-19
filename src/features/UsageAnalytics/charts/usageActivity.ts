import { isSettledCharge } from "~/services/amounts/usage"
import type {
  UsageHistoryAccountStore,
  UsageHistoryAggregate,
} from "~/types/usageHistory"
import { getAssetDisplayValue } from "~/utils/core/money"

import type { settledCostTotals } from "./echartsOptions"

type HourlyUsage = UsageHistoryAccountStore["hourly"] | undefined

/** Model-specific hours are unavailable. For ties prefer the earliest local hour. */
function busiestLocalHour(hourly: HourlyUsage) {
  let busiestHour: string | undefined
  let peakRequests = 0
  if (hourly) {
    for (const [day, hours] of Object.entries(hourly)) {
      for (const [hour, { requests }] of Object.entries(hours)) {
        const start = day + " " + hour + ":00"
        if (
          requests > peakRequests ||
          (requests === peakRequests && busiestHour && start < busiestHour)
        ) {
          busiestHour = start
          peakRequests = requests
        }
      }
    }
  }
  return { busiestHour, peakRequests }
}

/** Only a complete, single-asset selection can support a paid rate. */
export function usageActivity(
  daily: UsageHistoryAccountStore["daily"],
  hourly: HourlyUsage,
  total: UsageHistoryAggregate,
  recordedCosts: ReturnType<typeof settledCostTotals>,
) {
  const charge =
    recordedCosts.length === 1 &&
    !total.consumptionIncomplete &&
    total.referenceCostUsd === undefined &&
    total.requests > 0 &&
    total.consumption?.every(isSettledCharge)
      ? recordedCosts[0]?.amount
      : undefined
  const cost = charge && Number(getAssetDisplayValue(charge))
  return {
    activeDays: Object.values(daily).filter((d) => d.requests > 0).length,
    ...busiestLocalHour(hourly),
    perRequest: cost !== undefined ? cost / total.requests : undefined,
    perMillion:
      cost !== undefined && !total.tokensIncomplete && total.totalTokens > 0
        ? (cost * 1_000_000) / total.totalTokens
        : undefined,
  }
}
