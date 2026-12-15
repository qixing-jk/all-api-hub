import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"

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
        const attemptedIds = new Set()
        let remaining
        // A dispatched create may appear after the first read. Never retry the
        // create; discover only this run's unique names within a bounded window.
        do {
          try {
            remaining = await readTokens()
            for (const token of remaining) {
              if (
                !baselineIds.includes(token.id) &&
                ownedTokenNames.has(token.name)
              ) {
                ownedTokenIds.add(token.id)
                pendingTokenNames.delete(token.name)
              }
            }
          } catch (error) {
            errors.push(error)
            // Confirmed IDs remain owned even when discovery is offline.
            remaining = undefined
          }
          for (const id of ownedTokenIds) {
            if (baselineIds.includes(id) || attemptedIds.has(id)) continue
            attemptedIds.add(id)
            try {
              await deleteToken(id)
            } catch (error) {
              errors.push(error)
            }
          }
          try {
            remaining = await readTokens()
          } catch (error) {
            errors.push(error)
            break
          }
          const ownedRemain = remaining.some(
            (token) =>
              !baselineIds.includes(token.id) &&
              (ownedTokenIds.has(token.id) || ownedTokenNames.has(token.name)),
          )
          if (!ownedRemain && !pendingTokenNames.size) break
          if (Date.now() >= deadline) break
          await delay(pollIntervalMs)
        } while (Date.now() < deadline)
        if (pendingTokenNames.size)
          errors.push(
            new Error(
              "Dispatched token creation remains unconfirmed after bounded cleanup readback",
            ),
          )
        if (remaining) {
          try {
            assert.deepEqual(
              remaining.map(({ id }) => id).sort((a, b) => a - b),
              baselineIds,
              "Live key cleanup left provider inventory changed",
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
