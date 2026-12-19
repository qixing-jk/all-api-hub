import { SITE_TYPES, type SiteType } from "~/constants/siteType"
import type { LogItem } from "~/services/history/usageHistory/usageLogModel"
import type { UsageHistoryAggregate } from "~/types/usageHistory"

/** The v3 Refable adapter used first-token seconds in the duration field. */
export function hasLegacyFirstTokenDuration(usage: UsageHistoryAggregate) {
  return usage.consumption?.some(
    (fact) => fact.amount.source.adapter === SITE_TYPES.REFABLE,
  )
}

/** Only adapter-normalized fields are trusted, even when the wire response has the same keys. */
export function compatibleLogTiming(item: LogItem, siteType: SiteType) {
  return {
    firstTokenMs: undefined,
    legacyUseTime: undefined,
    firstResponseMs: firstResponseMs(item, siteType),
  }
}

/** New API measures the first frame in whole milliseconds, including same-ms responses. */
function firstResponseMs(item: LogItem, siteType: SiteType) {
  if (siteType !== SITE_TYPES.NEW_API || item.is_stream !== true)
    return undefined
  try {
    const ms: unknown = JSON.parse(item.other)?.frt
    if (typeof ms === "number" && Number.isFinite(ms) && ms >= 0) return ms
  } catch {
    // Optional metadata must never invalidate a charge.
  }
  return null
}
