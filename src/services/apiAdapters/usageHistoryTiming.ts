import { SITE_TYPES, type SiteType } from "~/constants/siteType"
import type { LogItem } from "~/services/history/usageHistory/usageLogModel"
import type { UsageHistoryAggregate } from "~/types/usageHistory"

/** The v3 Refable adapter used first-token seconds in the duration field. */
export function legacyDurationSource(usage?: UsageHistoryAggregate) {
  // A missing amount can still identify the adapter. When charges are
  // incomplete, merged facts cannot establish the source of every request.
  if (
    !usage?.consumption?.length ||
    (usage.consumptionIncomplete && usage.consumption.length !== usage.requests)
  )
    return "unverified"
  const sources = usage.consumption.map((fact) => fact.amount.source.adapter)
  if (!sources.includes(SITE_TYPES.REFABLE)) return "duration"
  return sources.every((source) => source === SITE_TYPES.REFABLE)
    ? "firstToken"
    : "unverified"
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
