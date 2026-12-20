import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import {
  GPTGOD_ENDPOINTS,
  GPTGOD_KEY_MAX_PAGES,
  GPTGOD_KEY_PAGE_SIZE,
} from "./constants"
import { fetchGptGodUserFacts } from "./index"
import {
  fetchGptGodEnvelope,
  invalidGptGodResponse,
  withGptGodSession,
} from "./transport"
import {
  parseGptGodApiKeyPage,
  parseGptGodGroups,
  parseGptGodModelIds,
  type GptGodApiKey,
  type GptGodApiKeyWrite,
  type GptGodGroup,
} from "./type"

const JSON_HEADERS = { "content-type": "application/json" }

/** Verify the saved identity using the same Cookie snapshot as the key request. */
const withVerifiedKeySession = <T>(
  request: ApiServiceRequest,
  run: (request: ApiServiceRequest) => Promise<T>,
): Promise<T> =>
  withGptGodSession(request, async (scoped) => {
    await fetchGptGodUserFacts(scoped)
    return run(scoped)
  })

/**
 * Reads the whole key inventory.
 *
 * The console pages `POST /api/user/api/list` with `{current,pageSize}` and
 * reports `total`; the extension follows pages until the reported total is
 * covered so a deployment with many keys cannot silently look empty.
 */
export async function fetchGptGodKeys(
  request: ApiServiceRequest,
): Promise<GptGodApiKey[]> {
  return (await fetchGptGodKeyInventory(request)).keys
}

/** Partial inventories remain browsable but cannot prove a key was deleted. */
export async function fetchGptGodKeyInventory(request: ApiServiceRequest) {
  return withVerifiedKeySession(request, async (request) => {
    const keys: GptGodApiKey[] = []
    const seen = new Set<number>()
    let expected: number | undefined
    let stableTotal = true
    for (let page = 0; page < GPTGOD_KEY_MAX_PAGES; page++) {
      const data = (
        await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.KeyList, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({
            current: page,
            pageSize: GPTGOD_KEY_PAGE_SIZE,
          }),
        })
      ).data
      const parsed = parseGptGodApiKeyPage(data)
      if (!parsed) throw invalidGptGodResponse(GPTGOD_ENDPOINTS.KeyList)
      let added = 0
      for (const key of parsed.rows) {
        if (seen.has(key.id)) continue
        seen.add(key.id)
        keys.push(key)
        added++
      }
      if (parsed.total === null) break
      expected ??= parsed.total
      if (expected !== parsed.total) stableTotal = false
      if (keys.length >= parsed.total)
        return {
          keys,
          complete: stableTotal && keys.length === expected,
          paginated: page > 0,
        }
      if (added === 0) break
    }
    return { keys, complete: false } as const
  })
}

/** Key groups available to this account, used for the editor's group picker. */
export async function fetchGptGodGroups(
  request: ApiServiceRequest,
): Promise<GptGodGroup[]> {
  return withVerifiedKeySession(request, async (request) => {
    const data = (await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.Groups))
      .data
    const groups = parseGptGodGroups(data)
    if (!groups) throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Groups)
    return groups
  })
}

/** Creation is the only response that contains the new plaintext credential. */
export async function createGptGodKey(
  request: ApiServiceRequest,
  write: GptGodApiKeyWrite,
): Promise<{ id: number | null; secret: string }> {
  return withVerifiedKeySession(request, async (request) => {
    const data = (
      await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.KeyCreate, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          title: write.title,
          is_admin: write.is_admin,
          group_code: write.group_code,
          // The console omits an unlimited budget entirely.
          ...(write.tokens === null ? {} : { tokens: write.tokens }),
          ...(write.models ? { models: write.models } : {}),
          ...(write.ip_whitelist ? { ip_whitelist: write.ip_whitelist } : {}),
        }),
      })
    ).data
    const id =
      data && typeof data === "object" && "id" in data
        ? (data as { id?: unknown }).id
        : undefined
    const secret =
      data &&
      typeof data === "object" &&
      "secret" in data &&
      typeof data.secret === "string"
        ? data.secret.trim()
        : ""
    if (!hasUsableApiTokenKey(secret))
      throw invalidGptGodResponse(GPTGOD_ENDPOINTS.KeyCreate)
    return {
      id:
        typeof id === "number" && Number.isSafeInteger(id) && id > 0
          ? id
          : null,
      secret,
    }
  })
}

/**
 * The current console submits only changed fields. Omitted fields are preserved;
 * explicit null, zero and empty strings clear the corresponding restrictions.
 */
export async function updateGptGodKey(
  request: ApiServiceRequest,
  id: number,
  write: Partial<GptGodApiKeyWrite>,
): Promise<void> {
  await withVerifiedKeySession(request, async (request) => {
    await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.KeyUpdate, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        id,
        title: write.title,
        tokens: write.tokens,
        is_admin: write.is_admin,
        group_code: write.group_code,
        models: write.models,
        ip_whitelist: write.ip_whitelist,
      }),
    })
  })
}

/** Deletes one key by id; the answer carries no payload. */
export async function deleteGptGodKey(
  request: ApiServiceRequest,
  id: number,
): Promise<void> {
  await withVerifiedKeySession(request, async (request) => {
    await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.KeyDelete, {
      method: "DELETE",
      headers: JSON_HEADERS,
      body: JSON.stringify({ id }),
    })
  })
}

/**
 * Model ids for the key editor's allow-list. The console addresses models by
 * their `model` field; the endpoint's descriptions and prices are out of scope.
 */
export async function fetchGptGodModelIds(
  request: ApiServiceRequest,
): Promise<string[]> {
  return withVerifiedKeySession(request, async (request) => {
    const data = (await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.Models))
      .data
    const ids = parseGptGodModelIds(data)
    if (!ids) throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Models)
    return ids
  })
}
