import { parseDecimal } from "~/services/amounts/decimal"
import type { UsageHistoryPageQuery } from "~/services/apiAdapters/contracts/usageHistory"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { normalizeToMs } from "~/utils/core/formatters"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableIdentity } from "./identity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

/** One usage-log row; the console's own column set is the contract. */
export type RefableUsageLogRow = {
  id: number
  createdAt: string
  keyName: string
  model: string
  inputTokens: number | undefined
  outputTokens: number | undefined
  /** Total cache tokens; `cache_read_tokens` is the read-only part. */
  cacheTokens: number
  cacheReadTokens: number
  status: string
  firstTokenMs: number | null
  /** Amount charged to the account for this request, in USD. */
  userCostUsd: string | undefined
}

type UsageWindow = {
  queryKey: string
  total: number
  headId: number | undefined
  pages: Map<number, RefableUsageLogPage>
  start: number
  end: number
}

// The shared sync owns one request object per run. Retain only that operation's
// bounded page reads; no history or credentials survive its request lifetime.
const usageWindows = new WeakMap<ApiServiceRequest, UsageWindow>()

const logTimestamp = (row: RefableUsageLogRow): number => {
  const timestamp = normalizeToMs(row.createdAt)
  if (!timestamp || !Number.isFinite(timestamp))
    return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
  return Math.floor(timestamp / 1000)
}

/**
 * Project native pages into the inclusive timestamp window required by shared
 * cursor ingestion. The console offers named ranges, not arbitrary timestamps.
 * Like the shared history traversal this relies on newest-first logs; reject
 * observed order changes, overlapping pages and changing totals rather than
 * committing a cursor from inconsistent pagination. Locate boundaries by binary
 * search so a large out-of-window history does not consume the sync page cap.
 */
export async function fetchRefableUsageWindowPage(
  request: ApiServiceRequest,
  query: UsageHistoryPageQuery & { timeZone: string },
): Promise<Pick<RefableUsageLogPage, "items" | "total">> {
  if (
    !Number.isSafeInteger(query.page) ||
    query.page < 1 ||
    !Number.isSafeInteger(query.pageSize) ||
    query.pageSize < 1 ||
    !Number.isSafeInteger(query.startTimestamp) ||
    !Number.isSafeInteger(query.endTimestamp) ||
    query.startTimestamp > query.endTimestamp
  )
    return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)

  return withRefableSession(request, async (scoped) => {
    const read = (page: number) =>
      fetchRefableUsageLogPage(scoped, {
        page,
        size: query.pageSize,
        timeZone: query.timeZone,
      })
    const head = await read(1)
    const queryKey = `${query.startTimestamp}:${query.endTimestamp}:${query.pageSize}:${query.timeZone}`
    let window = usageWindows.get(request)
    if (window?.queryKey !== queryKey) window = undefined
    if (
      window &&
      (head.total !== window.total || head.items[0]?.id !== window.headId)
    )
      return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)

    const snapshot: UsageWindow = window ?? {
      queryKey,
      total: head.total,
      headId: head.items[0]?.id,
      pages: new Map(),
      start: 0,
      end: 0,
    }
    /** Validate the available page against every already observed page. */
    const remember = (page: number, data: RefableUsageLogPage) => {
      if (
        !Number.isSafeInteger(data.total) ||
        data.total < 0 ||
        data.total !== snapshot.total ||
        data.items.length !==
          Math.max(
            0,
            Math.min(query.pageSize, data.total - (page - 1) * query.pageSize),
          )
      )
        return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
      const ids = new Set<number>()
      for (const [index, item] of data.items.entries()) {
        if (
          ids.has(item.id) ||
          (index > 0 &&
            logTimestamp(data.items[index - 1]!) < logTimestamp(item))
        )
          return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
        logTimestamp(item)
        ids.add(item.id)
      }
      for (const [otherPage, other] of snapshot.pages) {
        if (otherPage === page || !other.items.length || !data.items.length)
          continue
        if (other.items.some((item) => ids.has(item.id)))
          return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
        const [newer, older] = page < otherPage ? [data, other] : [other, data]
        if (logTimestamp(newer.items.at(-1)!) < logTimestamp(older.items[0]!))
          return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
      }
      snapshot.pages.set(page, data)
      return data
    }
    remember(1, head)
    const readPage = async (page: number) =>
      snapshot.pages.get(page) ?? remember(page, await read(page))
    const at = async (index: number) => {
      const data = await readPage(Math.floor(index / query.pageSize) + 1)
      return data.items[index % query.pageSize]!
    }
    /** First index whose timestamp is below the inclusive/exclusive bound. */
    const lowerBound = async (timestamp: number, inclusive: boolean) => {
      let low = 0
      let high = snapshot.total
      while (low < high) {
        const middle = low + Math.floor((high - low) / 2)
        const value = logTimestamp(await at(middle))
        if (inclusive ? value <= timestamp : value < timestamp) high = middle
        else low = middle + 1
      }
      return low
    }
    if (!window) {
      snapshot.start = await lowerBound(query.endTimestamp, true)
      snapshot.end = await lowerBound(query.startTimestamp, false)
    }
    const total = snapshot.end - snapshot.start
    const start = snapshot.start + (query.page - 1) * query.pageSize
    const end = Math.min(snapshot.end, start + query.pageSize)
    const items: RefableUsageLogRow[] = []
    for (let index = start; index < end; index += 1) items.push(await at(index))
    // Appends during the boundary/page reads would shift every native offset.
    const finalHead = await read(1)
    if (
      finalHead.total !== snapshot.total ||
      finalHead.items[0]?.id !== snapshot.headId
    )
      return invalidRefableResponse(REFABLE_ENDPOINTS.UsageLogs)
    usageWindows.set(request, snapshot)
    return { items, total }
  })
}

export type RefableUsageLogPage = {
  items: readonly RefableUsageLogRow[]
  total: number
  summary: {
    requests: number
    success: number
    failed: number
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    cacheWriteTokens: number
    costUsd: number
    avgMs: number
  }
}

const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

/** Paginated usage logs with the console's own summary block. */
async function fetchRefableUsageLogPage(
  request: ApiServiceRequest,
  query: { page: number; size: number; timeZone: string },
): Promise<RefableUsageLogPage> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const params = new URLSearchParams({
      page: String(query.page),
      size: String(query.size),
      tz: query.timeZone,
    })
    const endpoint = `${REFABLE_ENDPOINTS.UsageLogs}?${params.toString()}`
    const data = await fetchRefableData(scoped, endpoint)
    if (!isRecord(data) || !Array.isArray(data.list) || !isRecord(data.summary))
      return invalidRefableResponse(endpoint)
    const total = number(data.total)
    const summary = data.summary
    const requests = number(summary.requests)
    const costUsd = number(summary.cost)
    if (total === undefined || requests === undefined || costUsd === undefined)
      return invalidRefableResponse(endpoint)
    return {
      items: data.list.map((value): RefableUsageLogRow => {
        if (!isRecord(value)) return invalidRefableResponse(endpoint)
        const id = number(value.id)
        if (
          id === undefined ||
          typeof value.created_at !== "string" ||
          typeof value.model !== "string"
        )
          return invalidRefableResponse(endpoint)
        return {
          id,
          createdAt: value.created_at,
          keyName: typeof value.key_name === "string" ? value.key_name : "",
          model: value.model,
          inputTokens: number(value.input_tokens),
          outputTokens: number(value.output_tokens),
          cacheTokens: number(value.cache_tokens) ?? 0,
          cacheReadTokens: number(value.cache_read_tokens) ?? 0,
          status: typeof value.status === "string" ? value.status : "",
          firstTokenMs: number(value.first_token_ms) ?? null,
          userCostUsd: parseDecimal(value.user_cost),
        }
      }),
      total,
      summary: {
        requests,
        success: number(summary.success) ?? 0,
        failed: number(summary.failed) ?? 0,
        inputTokens: number(summary.input_tokens) ?? 0,
        outputTokens: number(summary.output_tokens) ?? 0,
        cacheReadTokens: number(summary.cache_read_tokens) ?? 0,
        cacheWriteTokens: number(summary.cache_write_tokens) ?? 0,
        costUsd,
        avgMs: number(summary.avg_ms) ?? 0,
      },
    }
  })
}
