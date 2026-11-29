import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { RequestOutcome } from "~/types/requestHistory"
import { isRecord } from "~/utils/core/object"

import {
  REFABLE_ENDPOINTS,
  REFABLE_KEY_PAGINATION,
  type REFABLE_GROUP_BILLING_MODES,
  type REFABLE_KEY_STATUSES,
} from "./constants"
import { fetchRefableIdentity } from "./identity"
import {
  parseRefableKey,
  parseRefableKeyOptions,
  parseRefableNonNegativeInteger,
} from "./keyParsing"
import type { RefableModelIdentity } from "./modelIdentity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

export type RefableKeyStatus =
  (typeof REFABLE_KEY_STATUSES)[keyof typeof REFABLE_KEY_STATUSES]

export type RefableGroupBillingMode =
  (typeof REFABLE_GROUP_BILLING_MODES)[keyof typeof REFABLE_GROUP_BILLING_MODES]

export type RefableGroup = {
  id: number
  name: string
  description?: string
  rateMultiplier: number
  billingMode: RefableGroupBillingMode
  perCallPrice?: { min: number; max: number }
  requestHistory?: readonly RequestOutcome[]
}

export type RefableModelOption = RefableModelIdentity

export type RefableKeyOptions = {
  models: readonly RefableModelOption[]
  groups: readonly RefableGroup[]
  modelsByGroup: Readonly<Record<string, readonly string[]>>
}

/**
 * One native key record. `maskedKey` is the console's own `key_prefix`: the
 * inventory is masked and no reveal route exists, so `secret` is populated
 * only from a create response (handled by the caller, never by this parser).
 */
export type RefableKey = {
  id: number
  name: string
  maskedKey: string
  secret: null
  status: RefableKeyStatus
  groupId: number | null
  groupName: string
  groupMultiplier: number
  groupBillingMode: RefableGroupBillingMode
  modelIds: readonly string[]
  /** Total spending cap in USD; `null` is the console's unlimited sentinel. */
  quotaLimitUsd: number | null
  usedAmountUsd: number
  rpmLimit: number
  concurrencyLimit: number
  ipWhitelist: readonly string[]
  expiresAt: string | null
  lastUsedAt: string | null
  createdAt: string
}

/**
 * Collect the console's paginated inventory so detail lookup and mutation
 * readback can resolve keys beyond its first page. Refuse incomplete reads.
 */
export async function fetchRefableKeys(
  request: ApiServiceRequest,
): Promise<RefableKey[]> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const items: RefableKey[] = []
    const seen = new Set<number>()
    let expectedTotal: number | undefined
    // A server ignoring pagination must not keep a collection read alive.
    for (let page = 1; page <= REFABLE_KEY_PAGINATION.MaxPages; page += 1) {
      scoped.abortSignal?.throwIfAborted()
      const endpoint = `${REFABLE_ENDPOINTS.Keys}?size=${REFABLE_KEY_PAGINATION.PageSize}&page=${page}`
      const data = await fetchRefableData(scoped, endpoint)
      if (!isRecord(data) || !Array.isArray(data.list))
        return invalidRefableResponse(endpoint)
      const total = parseRefableNonNegativeInteger(data.total)
      if (
        total === undefined ||
        (expectedTotal !== undefined && total !== expectedTotal)
      )
        return invalidRefableResponse(endpoint)
      expectedTotal = total
      for (const item of data.list.map(parseRefableKey)) {
        if (seen.has(item.id)) return invalidRefableResponse(endpoint)
        seen.add(item.id)
        items.push(item)
      }
      if (items.length === total) return items
      if (items.length > total || !data.list.length)
        return invalidRefableResponse(endpoint)
    }
    return invalidRefableResponse(REFABLE_ENDPOINTS.Keys)
  })
}

/** Group/model choices the console offers for both create and edit. */
export async function fetchRefableKeyOptions(
  request: ApiServiceRequest,
): Promise<RefableKeyOptions> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const endpoint = REFABLE_ENDPOINTS.KeyOptions
    const data = await fetchRefableData(scoped, endpoint)
    return parseRefableKeyOptions(data)
  })
}

/** Writable key fields shared by create and update. */
export type RefableKeyInput = {
  name: string
  /** Billing/route group; the console requires one on create. */
  groupId: number | null
  /** Empty selection means every model the group serves. */
  modelIds: readonly string[]
  quotaLimitUsd: number | null
  rpmLimit: number
  concurrencyLimit: number
  ipWhitelist: readonly string[]
  expiresAt: string | null
}

/** Only the fields the caller actually set; omitted keys stay unchanged. */
export type RefableKeyPatch = Partial<RefableKeyInput>

const keyPath = (id: number | string): string => {
  const numeric = Number(id)
  if (!Number.isSafeInteger(numeric) || numeric <= 0)
    return invalidRefableResponse(REFABLE_ENDPOINTS.Keys)
  return `${REFABLE_ENDPOINTS.Keys}/${numeric}`
}

const keyBody = (input: RefableKeyPatch): Record<string, unknown> => {
  const body: Record<string, unknown> = {}
  if (input.name !== undefined) body.name = input.name
  if (input.groupId !== undefined) body.group_id = input.groupId
  if (input.modelIds !== undefined) body.models = [...input.modelIds]
  if (input.quotaLimitUsd !== undefined) body.quota_limit = input.quotaLimitUsd
  if (input.rpmLimit !== undefined) body.rpm_limit = input.rpmLimit
  if (input.concurrencyLimit !== undefined)
    body.concurrency_limit = input.concurrencyLimit
  if (input.ipWhitelist !== undefined)
    // Reads answer an array while the console's own form posts a separated
    // string; the create/edit body carries the string form.
    body.ip_whitelist = input.ipWhitelist.join(",")
  if (input.expiresAt !== undefined) body.expires_at = input.expiresAt
  return body
}

/**
 * Creation returns the only copy of the plaintext secret; the inventory is
 * masked afterwards, so the caller must surface it immediately.
 */
export async function createRefableKey(
  request: ApiServiceRequest,
  input: RefableKeyInput,
): Promise<{ secret: string; item: RefableKey }> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const data = await fetchRefableData(scoped, REFABLE_ENDPOINTS.Keys, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(keyBody(input)),
    })
    if (!isRecord(data)) return invalidRefableResponse(REFABLE_ENDPOINTS.Keys)
    const secret = data.raw_key
    if (typeof secret !== "string" || !secret.trim())
      return invalidRefableResponse(REFABLE_ENDPOINTS.Keys)
    return { secret: secret.trim(), item: parseRefableKey(data) }
  })
}

/**
 * `PUT /api/keys/{id}` is a **partial** update: a live probe sent `{name}` and
 * every other field kept its stored value, so only changed fields are sent and
 * a concurrent unrelated edit survives.
 */
export async function updateRefableKey(
  request: ApiServiceRequest,
  id: number | string,
  patch: RefableKeyPatch,
): Promise<RefableKey> {
  const path = keyPath(id)
  const body = keyBody(patch)
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const data = await fetchRefableData(scoped, path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!isRecord(data)) return invalidRefableResponse(path)
    return parseRefableKey(data)
  })
}

/** Lifecycle toggle using the console's own minimal `{status}` write. */
export async function setRefableKeyStatus(
  request: ApiServiceRequest,
  id: number | string,
  status: RefableKeyStatus,
): Promise<RefableKey> {
  const path = keyPath(id)
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const data = await fetchRefableData(scoped, path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    })
    if (!isRecord(data)) return invalidRefableResponse(path)
    return parseRefableKey(data)
  })
}

/**
 * DELETE removes the record. A repeated delete answers 404, and a first 5xx is
 * an uncertain state the caller must read back rather than retry blindly.
 */
export async function deleteRefableKey(
  request: ApiServiceRequest,
  id: number | string,
): Promise<void> {
  const path = keyPath(id)
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    try {
      await fetchRefableData(scoped, path, { method: "DELETE" })
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.statusCode === 404 &&
        error.code === API_ERROR_CODES.BUSINESS_ERROR
      )
        // The record is already gone, which is the requested end state.
        return
      throw error
    }
  })
}
