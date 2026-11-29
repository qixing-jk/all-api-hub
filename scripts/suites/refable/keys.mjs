import assert from "node:assert/strict"

import {
  REFABLE_ENDPOINTS,
  REFABLE_KEY_PAGINATION,
  REFABLE_RESPONSE_CODES,
} from "../../../src/services/apiService/refable/constants.ts"
import { withRefableCleanup } from "./cleanup.mjs"
import { REFABLE_SESSION_STATUSES } from "./constants.mjs"
import { sessionBlocker, withConsoleSession } from "./session.mjs"

/** Read the native key inventory before assigning cleanup ownership. */
export async function readRefableKeys(request) {
  const keys = []
  const seen = new Set()
  let total
  for (let page = 1; page <= REFABLE_KEY_PAGINATION.MaxPages; page += 1) {
    const data = await request(
      `${REFABLE_ENDPOINTS.Keys}?size=${REFABLE_KEY_PAGINATION.PageSize}&page=${page}`,
    )
    assert.ok(
      Array.isArray(data?.list) &&
        Number.isSafeInteger(data.total) &&
        data.total >= 0,
      "Unreadable Refable key inventory",
    )
    total ??= data.total
    assert.equal(data.total, total, "Refable inventory changed while paging")
    for (const key of data.list) {
      assert.ok(
        Number.isSafeInteger(key?.id) &&
          key.id > 0 &&
          typeof key.name === "string" &&
          !seen.has(key.id),
        "Invalid or repeated Refable key inventory row",
      )
      seen.add(key.id)
      keys.push(key)
    }
    if (keys.length === total) return keys
    assert.ok(
      keys.length < total && data.list.length > 0,
      "Incomplete Refable key inventory",
    )
  }
  throw new Error("Refable key inventory exceeded the paging limit")
}

/**
 * Native readback and emergency exact-id deletion, never a UI action surrogate.
 * Keep each rotated refresh cookie in this browser jar and verify identity
 * before accessing account resources. No bearer is returned to the runner.
 */
export function refableConsoleRequest(page, identity) {
  return async (path, method = "GET") =>
    withConsoleSession(
      page,
      { expectedUserId: String(identity) },
      async (session) => {
        if (session.status !== REFABLE_SESSION_STATUSES.Authenticated)
          throw new Error(sessionBlocker(session))
        const result = await session.request(path, method)
        if (
          result.status < 200 ||
          result.status >= 300 ||
          result.body?.code !== REFABLE_RESPONSE_CODES.Success
        )
          throw new Error(
            `Refable ${path}: HTTP ${result.status}, code ${result.body?.code}`,
          )
        return result.body.data
      },
    )
}

/**
 * Own only a new, uniquely named key, then retain that exact id across edits.
 * Readback and emergency cleanup support the UI test; they do not count as UI
 * acceptance. Unreadable inventory never proves a dispatched create was absent.
 */
export async function withDisposableRefableKey(
  { name, renamedName, readKeys, deleteKey },
  work,
) {
  const before = new Set((await readKeys()).map((key) => key.id))
  let attempted = false
  let ownedId
  const claim = async () => {
    const inventory = await readKeys()
    const candidates = inventory.filter(
      (key) => !before.has(key.id) && [name, renamedName].includes(key.name),
    )
    assert.equal(
      candidates.length,
      1,
      "Cannot identify exactly one run-owned Refable key; creation outcome is uncertain",
    )
    ownedId = candidates[0].id
    return candidates[0]
  }
  return withRefableCleanup(
    () =>
      work({
        markCreateAttempted: () => {
          attempted = true
        },
        readCreated: claim,
      }),
    async () => {
      if (!attempted) return
      if (ownedId === undefined) await claim()
      const current = await readKeys()
      if (current.some((key) => key.id === ownedId)) await deleteKey(ownedId)
      const remaining = new Set((await readKeys()).map((key) => key.id))
      assert.ok(
        !remaining.has(ownedId),
        `Refable key ${ownedId} remains after cleanup`,
      )
      assert.ok(
        [...before].every((id) => remaining.has(id)),
        "A pre-existing Refable key disappeared during the suite",
      )
    },
  )
}
