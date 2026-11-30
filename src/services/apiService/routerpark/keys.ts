import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  ROUTERPARK_ENDPOINTS,
  ROUTERPARK_KEY_STATUSES,
  type RouterParkKeyStatus,
} from "./constants"
import { withRouterParkAccountSession } from "./identity"
import {
  invalidRouterParkResponse,
  readRouterPark,
  routerParkCents,
} from "./transport"

const keyStatuses: readonly string[] = Object.values(ROUTERPARK_KEY_STATUSES)

export type RouterParkKey = {
  id: string
  /** The console returns the full `sk-…` secret in its own inventory. */
  secret: string
  name: string
  status: RouterParkKeyStatus
  /** Cents; `null` when the key is unlimited. */
  quota: number | null
  usedQuota: number
  unlimitedQuota: boolean
  requestCount: number
  createdAt: number
}

/** Validate one native key row; every field below is read back by the UI. */
function parseKey(value: unknown, endpoint: string): RouterParkKey {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !value.id.trim() ||
    typeof value.key !== "string" ||
    !value.key.trim() ||
    typeof value.name !== "string" ||
    typeof value.status !== "string" ||
    !keyStatuses.includes(value.status) ||
    typeof value.unlimitedQuota !== "boolean" ||
    typeof value.createdAt !== "string"
  )
    return invalidRouterParkResponse(endpoint)
  const createdAt = Date.parse(value.createdAt)
  if (!Number.isFinite(createdAt)) return invalidRouterParkResponse(endpoint)
  const quota = routerParkCents(value.quota, endpoint)
  return {
    id: value.id.trim(),
    secret: value.key.trim(),
    name: value.name,
    status: value.status as RouterParkKeyStatus,
    quota: value.unlimitedQuota ? null : quota,
    usedQuota: routerParkCents(value.usedQuota, endpoint),
    unlimitedQuota: value.unlimitedQuota,
    requestCount: routerParkCents(value.requestCount, endpoint),
    createdAt,
  }
}

/** The inventory is a bare array and is not paginated. */
export async function fetchKeys(
  request: ApiServiceRequest,
): Promise<RouterParkKey[]> {
  return withRouterParkAccountSession(request, async (scoped) => {
    const endpoint = ROUTERPARK_ENDPOINTS.Keys
    const body = await readRouterPark(scoped, endpoint)
    if (!Array.isArray(body)) return invalidRouterParkResponse(endpoint)
    const seen = new Set<string>()
    return body.map((value) => {
      const key = parseKey(value, endpoint)
      if (seen.has(key.id)) return invalidRouterParkResponse(endpoint)
      seen.add(key.id)
      return key
    })
  })
}

export type RouterParkKeyCreateInput = {
  name: string
  /** Cents; `0` combined with `unlimitedQuota` is the console's own sentinel. */
  quota: number
  unlimitedQuota: boolean
}

export type RouterParkKeyUpdateInput = Partial<RouterParkKeyCreateInput> & {
  status?:
    | typeof ROUTERPARK_KEY_STATUSES.Active
    | typeof ROUTERPARK_KEY_STATUSES.Inactive
}

/** Create once; the response carries the plaintext `sk-…` secret. */
export async function createKey(
  request: ApiServiceRequest,
  input: RouterParkKeyCreateInput,
): Promise<RouterParkKey> {
  return withRouterParkAccountSession(request, async (scoped) => {
    const endpoint = ROUTERPARK_ENDPOINTS.Keys
    return parseKey(
      await readRouterPark(scoped, endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: input.name.trim(),
          quota: input.quota,
          unlimitedQuota: input.unlimitedQuota,
        }),
      }),
      endpoint,
    )
  })
}

/**
 * Update is a merge: only `name`, `quota`, `unlimitedQuota` and `status` are
 * applied. The console accepts `description`/`expiresAt`/`ipWhitelist`/
 * `rateLimit`/`allowedModels` with 200 but leaves them unchanged, so they are
 * not sent.
 */
export async function updateKey(
  request: ApiServiceRequest,
  id: string,
  input: RouterParkKeyUpdateInput,
): Promise<RouterParkKey> {
  return withRouterParkAccountSession(request, async (scoped) => {
    const endpoint = `${ROUTERPARK_ENDPOINTS.Keys}/${id}`
    return parseKey(
      await readRouterPark(scoped, endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
      endpoint,
    )
  })
}

/** Removal is immediate and irreversible on this deployment. */
export async function deleteKey(
  request: ApiServiceRequest,
  id: string,
): Promise<void> {
  return withRouterParkAccountSession(request, async (scoped) => {
    await readRouterPark(scoped, `${ROUTERPARK_ENDPOINTS.Keys}/${id}`, {
      method: "DELETE",
    })
  })
}
