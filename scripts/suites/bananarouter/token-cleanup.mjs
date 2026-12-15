import assert from "node:assert/strict"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"

/** Use the console inventory's total, even when totalPages is missing. */
export async function readBananarouterTokens(get, remainingMs) {
  const items = []
  const ids = new Set()
  let total
  for (let page = 1; ; page++) {
    const result = await get(
      `/api/tokens?page=${page}&pageSize=100`,
      remainingMs?.(),
    )
    assert.ok(
      Array.isArray(result?.items) &&
        Number.isSafeInteger(result.total) &&
        result.total >= 0,
      "Invalid BananaRouter token inventory",
    )
    total ??= result.total
    assert.equal(
      result.total,
      total,
      "BananaRouter token inventory changed during pagination",
    )
    for (const token of result.items) {
      assert.ok(
        Number.isSafeInteger(token?.id) && token.id > 0 && !ids.has(token.id),
        "Invalid or duplicate BananaRouter token inventory ID",
      )
      ids.add(token.id)
      items.push(token)
    }
    assert.equal(
      ids.size,
      Math.min(page * 100, total),
      "Incomplete BananaRouter token inventory",
    )
    if (ids.size === total) return items
  }
}

/** Own only disposable resources from this run, including uncertain creates. */
export async function withBananarouterTokenCleanup({
  readTokens,
  deleteToken,
  run,
  cleanupTimeoutMs = 15_000,
  pollIntervalMs = 500,
}) {
  const baselineIds = (await readTokens())
    .map(({ id }) => id)
    .sort((a, b) => a - b)
  const ownedTokenIds = new Set()
  const ownedTokenNames = new Set()
  const pendingTokenNames = new Set()
  return runScenarioWithCleanup({
    run: () =>
      run({ baselineIds, ownedTokenIds, ownedTokenNames, pendingTokenNames }),
    finalizers: [
      async () => {
        const deadline = Date.now() + cleanupTimeoutMs
        const errors = []
        const remainingMs = () => {
          const ms = deadline - Date.now()
          if (ms <= 0) throw new Error("Token cleanup deadline reached")
          return ms
        }
        // Playwright enforces each request's budget. Bound the entire operation
        // too, including response decoding and injected inventory readers.
        async function bounded(operation, message) {
          const ms = remainingMs()
          let timer
          try {
            return await Promise.race([
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(message)), ms)
              }),
              operation(ms),
            ])
          } finally {
            clearTimeout(timer)
          }
        }
        const attempts = new Map()
        const settled = new Set()
        let remaining
        async function discover() {
          remaining = undefined
          try {
            remaining = await bounded(
              () => readTokens(remainingMs),
              "Token inventory read timed out",
            )
            for (const token of remaining) {
              if (
                baselineIds.includes(token.id) ||
                !ownedTokenNames.has(token.name)
              )
                continue
              ownedTokenIds.add(token.id)
              pendingTokenNames.delete(token.name)
            }
          } catch (error) {
            errors.push(error)
          }
        }
        await discover()
        while (Date.now() < deadline) {
          const visible = new Set(remaining?.map((token) => token.id))
          let attempted = false
          for (const id of ownedTokenIds) {
            if (Date.now() >= deadline) break
            const count = attempts.get(id) ?? 0
            // Confirmed IDs survive a stale read. Retry only once, after a
            // fresh read confirms the failed deletion left the same ID.
            if (
              baselineIds.includes(id) ||
              settled.has(id) ||
              count >= 2 ||
              (count && !visible.has(id))
            )
              continue
            attempted = true
            attempts.set(id, count + 1)
            remaining = undefined
            try {
              await bounded(
                (ms) => deleteToken(id, ms),
                `Token ${id} deletion unverified`,
              )
              settled.add(id)
            } catch (error) {
              errors.push(
                new Error(`Token ${id} deletion unverified`, { cause: error }),
              )
            }
          }
          if (Date.now() >= deadline) break
          await discover()
          const leftovers = remaining?.filter(
            (token) =>
              ownedTokenIds.has(token.id) && !baselineIds.includes(token.id),
          )
          if (remaining && !leftovers.length && !pendingTokenNames.size) break
          if (leftovers?.some((token) => !attempts.has(token.id))) continue
          if (
            attempted &&
            leftovers?.some(
              (token) => !settled.has(token.id) && attempts.get(token.id) < 2,
            )
          )
            continue
          const wait = Math.min(pollIntervalMs, deadline - Date.now())
          if (wait < 0) break
          await new Promise((resolve) => setTimeout(resolve, wait))
        }
        if (pendingTokenNames.size)
          errors.push(
            new Error(
              "Dispatched token creation remains unconfirmed after bounded cleanup readback",
            ),
          )
        if (!remaining) {
          for (const id of ownedTokenIds) {
            // A failed DELETE was already reported with its ID and cause.
            if (
              baselineIds.includes(id) ||
              (attempts.has(id) && !settled.has(id))
            )
              continue
            errors.push(
              new Error(
                attempts.has(id)
                  ? `Token ${id} deletion unverified after cleanup deadline`
                  : `Token ${id} deletion not attempted before cleanup deadline`,
              ),
            )
          }
        }
        if (remaining) {
          try {
            assert.deepEqual(
              remaining.map(({ id }) => id).sort((a, b) => a - b),
              baselineIds,
              `Live key cleanup left provider inventory changed. Remaining owned IDs: ${remaining
                .filter((token) => ownedTokenIds.has(token.id))
                .map((token) => token.id)
                .join(", ")}`,
            )
          } catch (error) {
            errors.push(error)
          }
        }
        if (errors.length)
          throw new AggregateError(errors, "BananaRouter token cleanup failed")
      },
    ],
    cleanupMessage: "BananaRouter token cleanup failed",
    failureMessage: "BananaRouter scenario and token cleanup failed",
  })
}
