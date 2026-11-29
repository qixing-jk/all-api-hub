import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { MIDCODE_BASIS_POINTS_PER_RATIO, MIDCODE_ENDPOINTS } from "./constants"
import { fetchMidcodeObject, invalidMidcodeResponse } from "./transport"

export type MidcodeModelGroup = {
  id: number
  code: string
  name: string
  modelProvider: string
  modelProviderId: number
  modelProviderOrder: number
  modelProviderActive: boolean
  modelCount: number
  description: string
  officialPriceStatus: string
  officialPriceRatio?: number
  isActive: boolean
}

/** One native routing entry; `priority` is the console's call order (1 first). */
export type MidcodeKeyGroup = {
  groupId: number
  priority: number
  group: MidcodeModelGroup | null
}

export type MidcodeKey = {
  id: number
  name: string
  keyPrefix: string
  /** Plaintext only when the console can still decrypt it (`viewable`). */
  secret: string
  viewable: boolean
  isActive: boolean
  totalConsumed: number
  todayConsumed: number
  groups: MidcodeKeyGroup[]
  lastUsedAt: string | null
  createdAt: string | null
}

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : ""

const integer = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : fallback

const optionalText = (value: unknown): string | null => {
  const parsed = text(value)
  return parsed || null
}

/** Native routing group as the console publishes it in `/user/model-groups`. */
function parseModelGroup(value: unknown): MidcodeModelGroup | null {
  if (!isRecord(value)) return null
  const id = integer(value.id, 0)
  if (id <= 0) return null
  return {
    id,
    code: text(value.code),
    name: text(value.name) || text(value.code),
    modelProvider: text(value.model_provider),
    modelProviderId: integer(value.model_provider_id),
    modelProviderOrder: integer(value.model_provider_sort_order),
    modelProviderActive: value.model_provider_active !== false,
    description: text(value.description),
    officialPriceStatus: text(value.official_discount_status),
    ...(typeof value.official_discount_bps === "number" &&
    Number.isFinite(value.official_discount_bps) &&
    value.official_discount_bps >= 0
      ? {
          officialPriceRatio:
            value.official_discount_bps / MIDCODE_BASIS_POINTS_PER_RATIO,
        }
      : {}),
    modelCount: integer(value.model_count, 0),
    isActive: value.is_active !== false,
  }
}

/** Rows carry the joined group under `group`; only the ordering fields matter here. */
function parseKeyGroup(value: unknown): MidcodeKeyGroup | null {
  if (!isRecord(value)) return null
  const groupId = integer(value.group_id, 0)
  if (groupId <= 0) return null
  return {
    groupId,
    priority: integer(value.priority, 0),
    group: parseModelGroup(value.group),
  }
}

/** One native inventory row; `viewable` decides whether the secret is usable. */
function parseMidcodeKey(value: unknown): MidcodeKey {
  const endpoint = MIDCODE_ENDPOINTS.Keys
  if (!isRecord(value)) return invalidMidcodeResponse(endpoint)
  const id = integer(value.id, 0)
  if (id <= 0 || typeof value.name !== "string")
    return invalidMidcodeResponse(endpoint)
  const groups = Array.isArray(value.model_groups)
    ? value.model_groups.flatMap((row) => {
        const parsed = parseKeyGroup(row)
        return parsed ? [parsed] : []
      })
    : []
  const rawKey = text(value.raw_key)
  return {
    id,
    name: value.name.trim(),
    keyPrefix: text(value.key_prefix),
    secret: rawKey,
    // The console sets `viewable` only when it could decrypt `raw_key`.
    viewable: value.viewable === true && rawKey.length > 0,
    isActive: value.is_active !== false,
    totalConsumed: integer(value.total_consumed, 0),
    todayConsumed: integer(value.today_consumed, 0),
    groups: groups.sort((left, right) => left.priority - right.priority),
    lastUsedAt: optionalText(value.last_used_at),
    createdAt: optionalText(value.created_at),
  }
}

/** The inventory is unpaginated and reports plaintext for viewable keys. */
export async function fetchMidcodeKeys(
  request: ApiServiceRequest,
): Promise<MidcodeKey[]> {
  const body = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Keys)
  if (!Array.isArray(body.api_keys))
    return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Keys)
  return body.api_keys.map(parseMidcodeKey)
}

/** Resolves one owned key from the authoritative inventory snapshot. */
export async function findMidcodeKey(
  request: ApiServiceRequest,
  id: string,
): Promise<MidcodeKey> {
  const keys = await fetchMidcodeKeys(request)
  const found = keys.find((key) => String(key.id) === String(id))
  if (!found) return invalidMidcodeResponse(`${MIDCODE_ENDPOINTS.Keys}/${id}`)
  return found
}

/** Groups the console offers when creating a key (at least one is mandatory). */
export async function fetchMidcodeModelGroups(
  request: ApiServiceRequest,
): Promise<MidcodeModelGroup[]> {
  const body = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.ModelGroups)
  if (!Array.isArray(body.groups))
    return invalidMidcodeResponse(MIDCODE_ENDPOINTS.ModelGroups)
  return body.groups.flatMap((row) => {
    const parsed = parseModelGroup(row)
    return parsed ? [parsed] : []
  })
}

export type MidcodeKeyInput = {
  name: string
  /** Ordered routing preference; the console rejects an empty list. */
  groupIds: readonly number[]
}

/**
 * Creation returns only the plaintext (`{key, note}`), so the new
 * record is identified by matching that plaintext to `raw_key` in one inventory
 * read. The matched row's viewability determines whether the editor must
 * deliver the creation secret immediately.
 */
export async function createMidcodeKey(
  request: ApiServiceRequest,
  input: MidcodeKeyInput,
): Promise<{ secret: string; item: MidcodeKey }> {
  const body = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Keys, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name.trim(),
      group_ids: [...input.groupIds],
    }),
  })
  const secret = text(body.key)
  if (!secret) return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Keys)
  const item = (await fetchMidcodeKeys(request)).find(
    (key) => key.secret === secret,
  )
  if (!item) return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Keys)
  return { secret, item }
}

/** Replaces the whole ordered group list, which is the console's only key edit. */
export async function replaceMidcodeKeyGroups(
  request: ApiServiceRequest,
  id: string,
  groupIds: readonly number[],
): Promise<MidcodeKey> {
  await fetchMidcodeObject(
    request,
    `${MIDCODE_ENDPOINTS.Keys}/${id}/model-groups`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group_ids: [...groupIds] }),
    },
  )
  return findMidcodeKey(request, id)
}

/** Deletes one owned key; the console answers with a message only. */
export async function deleteMidcodeKey(
  request: ApiServiceRequest,
  id: string,
): Promise<void> {
  await fetchMidcodeObject(request, `${MIDCODE_ENDPOINTS.Keys}/${id}`, {
    method: "DELETE",
  })
}
