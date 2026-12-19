import {
  addToAggregate,
  addToLatencyAggregate,
  createEmptyUsageHistoryAggregate,
  createEmptyUsageHistoryLatencyAggregate,
  TIMING_BOUNDS_MS,
  USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS,
} from "~/services/history/usageHistory/core"
import type {
  UsageHistogram,
  UsageHistoryAggregate,
  UsageHistoryLatencyAggregate,
} from "~/types/usageHistory"
import { getAssetDisplayValue } from "~/utils/core/money"

import { REFERENCE_COST_KEY, settledCostTotals } from "./echartsOptions"

/** Nearest rank in the persisted histogram. Bound the open tail by the observed max. */
export function approximateLatency(
  latency: UsageHistogram,
  percentile: 0.5 | 0.95,
  bounds: readonly number[] = USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS,
) {
  if (!latency.count) return null
  const rank = Math.ceil(latency.count * percentile)
  let cumulative = 0
  for (const [index, count] of latency.buckets.entries()) {
    cumulative += count
    if (cumulative >= rank)
      return Math.min(latency.max, bounds[index] ?? latency.max)
  }
  return null
}

/** Millisecond metrics cannot use the duration histogram's second-based bounds. */
export function approximateTimingMs(
  timing: UsageHistogram | undefined,
  percentile: 0.5 | 0.95,
) {
  return timing
    ? approximateLatency(timing, percentile, TIMING_BOUNDS_MS)
    : null
}

export const USAGE_WEEK_DAYS = 7

/** Use whole seven-day groups from the selected start, with a shorter final group. */
export function groupUsagePeriods(
  days: string[],
  weekly: boolean,
  daily: Record<string, UsageHistoryAggregate>,
  latencyDaily: Record<string, UsageHistoryLatencyAggregate>,
) {
  const step = weekly ? USAGE_WEEK_DAYS : 1
  const out = []
  for (let i = 0; i < days.length; i += step) {
    const group = days.slice(i, i + step)
    const usage = createEmptyUsageHistoryAggregate()
    const latency = createEmptyUsageHistoryLatencyAggregate()
    for (const day of group) {
      if (daily[day]) addToAggregate(usage, daily[day])
      if (latencyDaily[day]) addToLatencyAggregate(latency, latencyDaily[day])
    }
    const start = group[0]!,
      end = group[group.length - 1]!
    out.push({
      start,
      end,
      label: weekly ? start + " – " + end : start,
      usage,
      latency,
    })
  }
  return out
}

/** Read a single currency or reference amount without combining different assets. */
export function usageCost(usage: UsageHistoryAggregate, key?: string) {
  if (key === REFERENCE_COST_KEY) return usage.referenceCostUsd ?? null
  const amount = settledCostTotals(usage.consumption ?? []).find(
    (row) => row.key === key,
  )?.amount
  return amount ? Number(getAssetDisplayValue(amount)) : null
}
