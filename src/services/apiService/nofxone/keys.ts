import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { NOFXONE_ENDPOINTS } from "./constants"
import { fetchNofxoneIdentity } from "./identity"
import { readNofxone, withNofxoneSession } from "./transport"

type WindowAmounts = { fiveHours: number; oneDay: number; sevenDays: number }

export type NofxoneApiKey = {
  id: string
  key: string
  name: string
  status: string
  quota: number
  quotaUsed: number
  expiresAt: string | null
  currentConcurrency: number
  rateLimits: WindowAmounts
  usage: WindowAmounts
  createdAt: string
  group: {
    id: string
    name: string
    platform: string
    rateMultiplier: number
    status: string
  }
}

export type NofxoneApiKeyInventory = {
  items: NofxoneApiKey[]
  total: number
}

type NofxoneApiKeyPage = NofxoneApiKeyInventory & {
  pages: number
}

const MAX_KEY_INVENTORY_PAGES = 100
const MAX_KEY_INVENTORY_ITEMS = 10_000

const invalidResponse = () =>
  new ApiError(
    "Invalid NofxOne API key inventory",
    undefined,
    NOFXONE_ENDPOINTS.ApiKeys,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

const parseKey = (value: unknown): NofxoneApiKey => {
  if (!isRecord(value) || !isRecord(value.group)) throw invalidResponse()
  const group = value.group
  if (
    !Number.isSafeInteger(value.id) ||
    !Number.isSafeInteger(value.group_id) ||
    typeof value.key !== "string" ||
    !value.key.trim() ||
    typeof value.name !== "string" ||
    typeof value.status !== "string" ||
    !isFiniteNumber(value.quota) ||
    !isFiniteNumber(value.quota_used) ||
    (value.expires_at !== null && typeof value.expires_at !== "string") ||
    !isFiniteNumber(value.current_concurrency) ||
    !isFiniteNumber(value.rate_limit_5h) ||
    !isFiniteNumber(value.rate_limit_1d) ||
    !isFiniteNumber(value.rate_limit_7d) ||
    !isFiniteNumber(value.usage_5h) ||
    !isFiniteNumber(value.usage_1d) ||
    !isFiniteNumber(value.usage_7d) ||
    typeof value.created_at !== "string" ||
    !Number.isSafeInteger(group.id) ||
    typeof group.name !== "string" ||
    typeof group.platform !== "string" ||
    !isFiniteNumber(group.rate_multiplier) ||
    typeof group.status !== "string"
  )
    throw invalidResponse()

  return {
    id: String(value.id),
    key: value.key,
    name: value.name,
    status: value.status,
    quota: value.quota,
    quotaUsed: value.quota_used,
    expiresAt: value.expires_at,
    currentConcurrency: value.current_concurrency,
    rateLimits: {
      fiveHours: value.rate_limit_5h,
      oneDay: value.rate_limit_1d,
      sevenDays: value.rate_limit_7d,
    },
    usage: {
      fiveHours: value.usage_5h,
      oneDay: value.usage_1d,
      sevenDays: value.usage_7d,
    },
    createdAt: value.created_at,
    group: {
      id: String(group.id),
      name: group.name,
      platform: group.platform,
      rateMultiplier: group.rate_multiplier,
      status: group.status,
    },
  }
}

const parsePage = (value: unknown, expectedPage: number): NofxoneApiKeyPage => {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    typeof value.total !== "number" ||
    !Number.isSafeInteger(value.total) ||
    value.total < 0 ||
    value.total > MAX_KEY_INVENTORY_ITEMS ||
    value.items.length > MAX_KEY_INVENTORY_ITEMS ||
    value.page !== expectedPage ||
    typeof value.pages !== "number" ||
    !Number.isSafeInteger(value.pages) ||
    value.pages < 0 ||
    value.pages > MAX_KEY_INVENTORY_PAGES ||
    (value.pages === 0 &&
      !(expectedPage === 1 && value.total === 0 && value.items.length === 0)) ||
    (value.pages > 0 &&
      (expectedPage > value.pages ||
        value.total < value.pages ||
        value.items.length === 0))
  )
    throw invalidResponse()

  return {
    items: value.items.map(parseKey),
    total: value.total,
    pages: value.pages,
  }
}

/** Reads the complete Cookie-authenticated key inventory, keeping key secrets in memory only. */
export async function fetchNofxoneApiKeys(
  request: ApiServiceRequest,
): Promise<NofxoneApiKeyInventory> {
  return withNofxoneSession(request, async (scoped) => {
    await fetchNofxoneIdentity(scoped)

    const items: NofxoneApiKey[] = []
    let total = 0
    let pages = 1
    for (let page = 1; page <= pages; page += 1) {
      const response = await readNofxone(
        scoped,
        `${NOFXONE_ENDPOINTS.ApiKeys}?page=${page}`,
      )
      const parsed = parsePage(response, page)
      if (page === 1) {
        total = parsed.total
        pages = parsed.pages
      } else if (parsed.total !== total || parsed.pages !== pages) {
        throw invalidResponse()
      }
      items.push(...parsed.items)
      if (items.length > total) throw invalidResponse()
    }

    // Overlapping pages can match the advertised count while omitting a key.
    if (
      items.length !== total ||
      new Set(items.map((key) => key.id)).size !== total
    )
      throw invalidResponse()

    return { items, total }
  })
}
