import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  BANANAROUTER_ENDPOINTS,
  BANANAROUTER_KEY_PAGE_SIZE,
  BANANAROUTER_QUOTA_MODES,
} from "./constants"
import { fetchBananaRouterIdentity } from "./identity"
import { fetchBananaRouterData, invalidBananaRouterResponse } from "./transport"

export type BananaRouterQuotaMode =
  (typeof BANANAROUTER_QUOTA_MODES)[keyof typeof BANANAROUTER_QUOTA_MODES]

/**
 * One native token. The console list route is the read model: there is no
 * per-token detail route, and the plaintext secret is stored under a mask
 * unless the dedicated reveal route is called.
 */
export type BananaRouterKey = {
  id: number
  name: string
  /** Prefix shown in the inventory row; never the full secret. */
  keyPrefix: string
  keyMasked: string
  /** Console lifecycle value: `1` active, `0` disabled. */
  status: number
  /** Retry budget the gateway applies before failing a request. */
  maxRetries: number
  quotaMode: BananaRouterQuotaMode
  /** Successful-request cap; `0` means unlimited. */
  quotaLimit: number
  quotaUsed: number
  /** Stored-amount cap in CNY; used when `quotaMode` is `amount`. */
  quotaAmountLimit: number
  quotaAmountUsed: number
  remark: string
  /** RFC3339 instant; absent means the token never expires. */
  expiredAt: string | null
  createdAt: string
  /** Bound routing groups, read from the token's own groups route. */
  groups: BananaRouterKeyGroup[]
}

export type BananaRouterKeyGroup = {
  groupId: number
  groupName: string
  groupCode: string
  modelName: string
  modelCode: string
  priority: number
}

/** Writable body shared by the console's create and edit forms. */
export type BananaRouterKeyInput = {
  name: string
  /** Group ids in routing-priority order; at least one is required. */
  groups: string[]
  /** RFC3339 instant, or null to never expire. */
  expiredAt: string | null
  maxRetries: number
  quotaMode: BananaRouterQuotaMode
  quotaLimit: number
  quotaAmountLimit: number
  remark: string
  /** Only the edit form carries a lifecycle value. */
  status?: number
}

const FINITE_NON_NEGATIVE = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

const keyPath = (id: string) => {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
    return invalidBananaRouterResponse(BANANAROUTER_ENDPOINTS.Tokens)
  return `${BANANAROUTER_ENDPOINTS.Tokens}/${id}`
}

/** One wire row; the console's own field set is the contract. */
function parseKey(value: unknown): Omit<BananaRouterKey, "groups"> {
  const endpoint = BANANAROUTER_ENDPOINTS.Tokens
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.id) ||
    Number(value.id) <= 0 ||
    typeof value.name !== "string" ||
    typeof value.keyPrefix !== "string" ||
    typeof value.keyMasked !== "string" ||
    typeof value.status !== "number" ||
    !Number.isFinite(value.status) ||
    !FINITE_NON_NEGATIVE(value.maxRetries) ||
    (value.quotaMode !== BANANAROUTER_QUOTA_MODES.Count &&
      value.quotaMode !== BANANAROUTER_QUOTA_MODES.Amount) ||
    !FINITE_NON_NEGATIVE(value.quotaLimit) ||
    !FINITE_NON_NEGATIVE(value.quotaUsed) ||
    !FINITE_NON_NEGATIVE(value.quotaAmountLimit) ||
    !FINITE_NON_NEGATIVE(value.quotaAmountUsed) ||
    typeof value.remark !== "string" ||
    (value.expiredAt !== undefined && typeof value.expiredAt !== "string") ||
    typeof value.createdAt !== "string"
  )
    return invalidBananaRouterResponse(endpoint)
  return {
    id: value.id as number,
    name: value.name,
    keyPrefix: value.keyPrefix,
    keyMasked: value.keyMasked,
    status: value.status as number,
    maxRetries: value.maxRetries,
    quotaMode: value.quotaMode,
    quotaLimit: value.quotaLimit,
    quotaUsed: value.quotaUsed,
    quotaAmountLimit: value.quotaAmountLimit,
    quotaAmountUsed: value.quotaAmountUsed,
    remark: value.remark,
    expiredAt: typeof value.expiredAt === "string" ? value.expiredAt : null,
    createdAt: value.createdAt,
  }
}

/** The token's own group rows; the row's display labels come from here. */
function parseKeyGroups(value: unknown): BananaRouterKeyGroup[] {
  const endpoint = BANANAROUTER_ENDPOINTS.Tokens
  if (!Array.isArray(value)) return invalidBananaRouterResponse(endpoint)
  return value.map((row) => {
    if (
      !isRecord(row) ||
      !Number.isSafeInteger(row.groupId) ||
      Number(row.groupId) <= 0 ||
      typeof row.groupName !== "string" ||
      typeof row.groupCode !== "string" ||
      typeof row.modelCode !== "string" ||
      !FINITE_NON_NEGATIVE(row.priority)
    )
      return invalidBananaRouterResponse(endpoint)
    return {
      groupId: row.groupId as number,
      groupName: row.groupName,
      groupCode: row.groupCode,
      modelName: typeof row.modelName === "string" ? row.modelName : "",
      modelCode: row.modelCode,
      priority: row.priority,
    }
  })
}

/** One inventory page; the console defaults to 20 rows and honours `pageSize`. */
async function fetchKeyPage(
  request: ApiServiceRequest,
  page: number,
): Promise<{ items: Omit<BananaRouterKey, "groups">[]; total: number }> {
  const endpoint = BANANAROUTER_ENDPOINTS.Tokens
  const body = await fetchBananaRouterData(
    request,
    `${endpoint}?page=${page}&pageSize=${BANANAROUTER_KEY_PAGE_SIZE}`,
  )
  if (!isRecord(body) || !Array.isArray(body.items))
    return invalidBananaRouterResponse(endpoint)
  if (!FINITE_NON_NEGATIVE(body.total))
    return invalidBananaRouterResponse(endpoint)
  return { items: body.items.map(parseKey), total: body.total }
}

/** One inventory read across every page, with each token's group bindings. */
export async function fetchBananaRouterKeys(
  request: ApiServiceRequest,
): Promise<BananaRouterKey[]> {
  await fetchBananaRouterIdentity(request)
  const first = await fetchKeyPage(request, 1)
  const pages = Math.ceil(first.total / BANANAROUTER_KEY_PAGE_SIZE) || 1
  const rest =
    pages > 1
      ? await Promise.all(
          Array.from({ length: pages - 1 }, (_, index) =>
            fetchKeyPage(request, index + 2),
          ),
        )
      : []
  const rows = [first.items, ...rest.map((page) => page.items)].flat()
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      groups: parseKeyGroups(
        await fetchBananaRouterData(
          request,
          `${keyPath(String(row.id))}/groups`,
        ),
      ).sort((left, right) => left.priority - right.priority),
    })),
  )
}

/** The inventory is the only read model; there is no detail route. */
export async function findBananaRouterKey(
  request: ApiServiceRequest,
  id: string,
): Promise<BananaRouterKey> {
  await fetchBananaRouterIdentity(request)
  const target = Number(id)
  if (!Number.isSafeInteger(target) || target <= 0)
    return invalidBananaRouterResponse(keyPath(id))
  const first = await fetchKeyPage(request, 1)
  const pages = Math.ceil(first.total / BANANAROUTER_KEY_PAGE_SIZE) || 1
  const rest =
    pages > 1
      ? await Promise.all(
          Array.from({ length: pages - 1 }, (_, index) =>
            fetchKeyPage(request, index + 2),
          ),
        )
      : []
  const row = [first.items, ...rest.map((page) => page.items)]
    .flat()
    .find((item) => item.id === target)
  if (!row)
    throw new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.NotFound,
    })
  const groups = parseKeyGroups(
    await fetchBananaRouterData(request, `${keyPath(id)}/groups`),
  )
  return {
    ...row,
    groups: groups.sort((left, right) => left.priority - right.priority),
  }
}

/** Native body shared by create and edit; `expiredAt` is RFC3339 or empty. */
function keyInputBody(input: BananaRouterKeyInput): Record<string, unknown> {
  const groups = input.groups
    .map((groupId) => Number(groupId))
    .filter((groupId) => Number.isSafeInteger(groupId) && groupId > 0)
  return {
    name: input.name,
    expiredAt: input.expiredAt ?? "",
    maxRetries: Number.isSafeInteger(input.maxRetries)
      ? Math.max(0, input.maxRetries)
      : 0,
    quotaMode: input.quotaMode,
    quotaLimit:
      input.quotaMode === BANANAROUTER_QUOTA_MODES.Count
        ? Math.max(0, input.quotaLimit)
        : 0,
    quotaAmountLimit:
      input.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
        ? Math.max(0, input.quotaAmountLimit)
        : 0,
    remark: input.remark,
    ...(input.status === undefined ? {} : { status: input.status }),
    // Routing priority follows the editor's selection order, exactly like the
    // console's own drag-ordered group list.
    groupBindings: groups.map((groupId, priority) => ({ groupId, priority })),
  }
}

/**
 * Creates a token and returns its plaintext separately from the inventory
 * record. The console's secret route can also reveal it later.
 */
export async function createBananaRouterKey(
  request: ApiServiceRequest,
  input: BananaRouterKeyInput,
): Promise<{ secret: string; item: BananaRouterKey }> {
  await fetchBananaRouterIdentity(request)
  const endpoint = BANANAROUTER_ENDPOINTS.Tokens
  const body = await fetchBananaRouterData(request, endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(keyInputBody(input)),
  })
  if (
    !isRecord(body) ||
    !Number.isSafeInteger(body.id) ||
    typeof body.key !== "string" ||
    !body.key.trim()
  )
    return invalidBananaRouterResponse(endpoint)
  return {
    secret: body.key.trim(),
    item: await findBananaRouterKey(request, String(body.id)),
  }
}

/**
 * Replaces the editable fields. The console's own edit form sends the whole
 * record (including `status`), and omitted fields keep their server values, so
 * a partial `{status}` write is a valid lifecycle toggle.
 */
export async function updateBananaRouterKey(
  request: ApiServiceRequest,
  id: string,
  input: BananaRouterKeyInput,
): Promise<BananaRouterKey> {
  const path = keyPath(id)
  await fetchBananaRouterIdentity(request)
  await fetchBananaRouterData(request, path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(keyInputBody(input)),
  })
  return findBananaRouterKey(request, id)
}

/** Lifecycle-only write used by enable/disable row actions. */
export async function setBananaRouterKeyStatus(
  request: ApiServiceRequest,
  id: string,
  status: number,
): Promise<BananaRouterKey> {
  const path = keyPath(id)
  await fetchBananaRouterIdentity(request)
  await fetchBananaRouterData(request, path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  })
  return findBananaRouterKey(request, id)
}

/** Reveals the stored plaintext through the dedicated secret route. */
export async function fetchBananaRouterKeySecret(
  request: ApiServiceRequest,
  id: string,
): Promise<string> {
  const path = `${keyPath(id)}/secret`
  const body = await fetchBananaRouterData(request, path)
  if (!isRecord(body) || typeof body.key !== "string" || !body.key.trim())
    return invalidBananaRouterResponse(path)
  return body.key.trim()
}

/** Permanently removes the token record. */
export async function deleteBananaRouterKey(
  request: ApiServiceRequest,
  id: string,
): Promise<void> {
  await fetchBananaRouterIdentity(request)
  await fetchBananaRouterData(request, keyPath(id), { method: "DELETE" })
}
