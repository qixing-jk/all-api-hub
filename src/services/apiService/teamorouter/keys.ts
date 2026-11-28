import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  TEAMO_ROUTER_ENDPOINTS,
  TEAMO_ROUTER_KEY_STATUSES,
  type TeamorouterKeyStatus,
} from "./constants"
import { fetchTeamorouterOrgId } from "./organization"
import {
  invalidTeamorouterResponse,
  parseNonNegativeInteger,
  parseOptionalTimestamp,
} from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

export type TeamorouterApiKey = {
  /** `api_key_record_id`; the only id the revoke route accepts. */
  id: number
  /** Internal `ak-…` identifier the console also exposes. */
  keyId: string
  name: string
  /** Masked `sk-teamo-…` prefix; never the full secret. */
  prefix: string
  status: TeamorouterKeyStatus
  /** Issue time in milliseconds. */
  issuedAt: number
  /** Last successful use in milliseconds; `null` means never used. */
  lastUsedAt: number | null
  ownerEmail: string
  /** Present on deployments that publish a per-key request counter. */
  requestCount: number | null
}

const keyStatuses = new Set<unknown>(Object.values(TEAMO_ROUTER_KEY_STATUSES))

/** One native key record; the list payload is the complete record set. */
function parseTeamorouterApiKey(value: unknown): TeamorouterApiKey {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.ApiKeys("")
  if (!isRecord(value)) return invalidTeamorouterResponse(endpoint)
  const id = parseNonNegativeInteger(value.api_key_record_id)
  const issuedAt = parseOptionalTimestamp(value.issued_at)
  const prefix = typeof value.key_prefix === "string" ? value.key_prefix : ""
  if (
    id === null ||
    id <= 0 ||
    issuedAt === null ||
    !prefix.trim() ||
    !keyStatuses.has(value.status) ||
    (value.name !== undefined &&
      value.name !== null &&
      typeof value.name !== "string")
  )
    return invalidTeamorouterResponse(endpoint)
  return {
    id,
    keyId: typeof value.key_id === "string" ? value.key_id : "",
    name: typeof value.name === "string" ? value.name.trim() : "",
    prefix: prefix.trim(),
    status: value.status as TeamorouterKeyStatus,
    issuedAt,
    lastUsedAt: parseOptionalTimestamp(value.last_used_at),
    ownerEmail:
      typeof value.owner_email === "string" ? value.owner_email.trim() : "",
    requestCount:
      parseNonNegativeInteger(value.request_used) ??
      parseNonNegativeInteger(value.request_count),
  }
}

const KEY_PAGE_SIZE = 100

interface TeamorouterKeyPage {
  items: TeamorouterApiKey[]
  total: number
}

/** One inventory page. The console defaults to 20 rows and caps at 100. */
async function fetchKeyPage(
  request: ApiServiceRequest,
  orgId: string,
  page: number,
): Promise<TeamorouterKeyPage> {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId)
  const data = await fetchTeamorouterPayload(
    request,
    `${endpoint}?page=${page}&page_size=${KEY_PAGE_SIZE}`,
  )
  if (!isRecord(data) || !Array.isArray(data.items))
    return invalidTeamorouterResponse(endpoint)
  const total = parseNonNegativeInteger(data.total_count)
  if (total === null) return invalidTeamorouterResponse(endpoint)
  return { items: data.items.map(parseTeamorouterApiKey), total }
}

/** Reads the whole org-scoped key inventory. */
export async function fetchTeamorouterApiKeys(
  request: ApiServiceRequest,
): Promise<TeamorouterApiKey[]> {
  const orgId = await fetchTeamorouterOrgId(request)
  const first = await fetchKeyPage(request, orgId, 1)
  const pages = Math.ceil(first.total / KEY_PAGE_SIZE) || 1
  if (pages <= 1) return first.items
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) =>
      fetchKeyPage(request, orgId, index + 2),
    ),
  )
  return [...first.items, ...rest.flatMap((page) => page.items)]
}

/** The console has no single-key route, so a record is read from the inventory. */
export async function findTeamorouterApiKey(
  request: ApiServiceRequest,
  id: string,
): Promise<TeamorouterApiKey> {
  const keys = await fetchTeamorouterApiKeys(request)
  const found = keys.find((key) => String(key.id) === id)
  if (!found)
    return invalidTeamorouterResponse(
      `${TEAMO_ROUTER_ENDPOINTS.ApiKeys("")}/${id}`,
    )
  return found
}

/**
 * Creates one key by name. The plaintext is returned exactly once; the saved
 * record is read back from the authoritative inventory afterwards. A failed
 * readback must not discard plaintext the gateway has already issued.
 */
export async function createTeamorouterApiKey(
  request: ApiServiceRequest,
  name: string,
): Promise<{ secret: string; item: TeamorouterApiKey | null }> {
  const trimmed = name.trim()
  const endpoint = TEAMO_ROUTER_ENDPOINTS.ApiKeys("")
  if (!trimmed) return invalidTeamorouterResponse(endpoint)
  const orgId = await fetchTeamorouterOrgId(request)
  const data = await fetchTeamorouterPayload(
    request,
    TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    },
  )
  const secret =
    isRecord(data) && typeof data.api_key === "string"
      ? data.api_key.trim()
      : ""
  const created = isRecord(data) ? data.api_key_record : undefined
  const createdId = isRecord(created)
    ? parseNonNegativeInteger(created.api_key_record_id)
    : null
  if (!secret) return invalidTeamorouterResponse(endpoint)
  if (createdId === null || createdId <= 0) return { secret, item: null }
  const item = await fetchTeamorouterApiKeys(request)
    .then((keys) => keys.find((key) => key.id === createdId) ?? null)
    .catch(() => null)
  return { secret, item }
}

/**
 * Revokes one key. The gateway keeps the record with `status: "revoked"` and the
 * call is idempotent, so the readback tolerates an already revoked key.
 */
export async function revokeTeamorouterApiKey(
  request: ApiServiceRequest,
  id: string,
): Promise<TeamorouterApiKey> {
  const orgId = await fetchTeamorouterOrgId(request)
  await fetchTeamorouterPayload(
    request,
    TEAMO_ROUTER_ENDPOINTS.ApiKeyRevoke(orgId, id),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
  )
  return findTeamorouterApiKey(request, id)
}
