import assert from "node:assert/strict"

import {
  runScenarioWithCleanup,
  throwScenarioError,
} from "../../../e2e/utils/scenarioErrors.ts"
import {
  getGptGodConsoleOrigin,
  GPTGOD_WEB_ORIGIN,
  SITE_TYPES,
} from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import { withTemporaryAccount } from "../../cdp/sandbox.mjs"

/** Close a disposable page even on failure, retaining both errors. */
export function withGptGodPage(page, run) {
  return runScenarioWithCleanup({
    run,
    finalizers: [() => page.close()],
    cleanupMessage: "GPT-GOD page cleanup failed",
    failureMessage: "GPT-GOD scenario and page cleanup failed",
  })
}

/** An explicit target identity applies to every independently selected suite. */
export function assertGptGodIdentity(userId, expectedUserId) {
  if (expectedUserId)
    assert.equal(
      String(userId),
      expectedUserId,
      "Unexpected console identity; refusing to use another account's session",
    )
}

/** Resolve the explicitly selected, supported console alias for this run. */
export function getGptGodTestConsoleOrigin() {
  const configured = process.env.GPTGOD_CONSOLE_ORIGIN || GPTGOD_WEB_ORIGIN
  const origin = getGptGodConsoleOrigin(configured)
  if (!origin || origin !== configured)
    throw new Error(
      "GPTGOD_CONSOLE_ORIGIN must be a supported HTTPS console origin",
    )
  return origin
}

/** A disposable saved account never changes the operator's existing settings. */
export async function withGptGodTestAccount(
  options,
  identity,
  run,
  { onCleanup } = {},
) {
  const origin = getGptGodTestConsoleOrigin()
  let primaryError
  let hasPrimaryError = false
  let result
  let cleanupError
  let hasCleanupError = false
  try {
    await withTemporaryAccount(
      options.serviceWorker,
      {
        site_name: "GPT-GOD acceptance",
        site_url: origin,
        site_type: SITE_TYPES.GPTGOD,
        authType: "cookie",
        checkIn: {
          automaticExecutionEnabled: false,
          selection: { mode: "automatic" },
          methodKnowledge: { methods: {} },
        },
        account_info: {
          id: identity.userId,
          username: identity.email,
          access_token: "",
        },
      },
      async (fixture) => {
        // The sandbox's finally block can itself fail. Preserve work failures
        // before allowing that cleanup to run, then report both at this boundary.
        try {
          result = await run(fixture.id, "run-created-account")
        } catch (error) {
          primaryError = error
          hasPrimaryError = true
        }
      },
    )
  } catch (error) {
    cleanupError = error
    hasCleanupError = true
  }
  onCleanup?.(!hasCleanupError)
  throwScenarioError({
    primaryError,
    hasPrimaryError,
    cleanupError,
    hasCleanupError,
    message: "GPT-GOD account execution and cleanup failed",
  })
  return result
}

/** Track only this run's resources and preserve primary and cleanup failures. */
export async function withGptGodOwnedKeys({
  name,
  list,
  remove,
  run,
  onCleanup,
}) {
  const initial = await list()
  const initialIds = new Set(initial.map((key) => key.id))
  const owned = new Set()
  const attemptedNames = new Set()
  return runScenarioWithCleanup({
    run: () =>
      run({
        owned,
        markCreateAttempt: (attemptedName = name) => {
          attemptedNames.add(attemptedName)
        },
      }),
    finalizers: [
      async () => {
        const errors = []
        // A dispatched create may succeed even when its response or the first
        // assertion is lost. Correlate its unique name against the initial IDs.
        try {
          for (const key of await list()) {
            if (
              !initialIds.has(key.id) &&
              [...attemptedNames].some(
                (attemptedName) =>
                  key.title === attemptedName ||
                  key.title === `${attemptedName} edited`,
              )
            )
              owned.add(key.id)
          }
        } catch (error) {
          errors.push(error)
        }
        for (const id of owned) {
          if (initialIds.has(id)) continue
          try {
            await remove(id)
          } catch (error) {
            errors.push(error)
          }
        }
        try {
          const after = await list()
          if (
            after.some((key) => owned.has(key.id) && !initialIds.has(key.id)) ||
            [...initialIds].some(
              (id) => !after.some((actual) => actual.id === id),
            )
          ) {
            throw new Error("GPT-GOD key inventory was not restored")
          }
        } catch (error) {
          errors.push(error)
        }
        onCleanup?.(errors.length === 0)
        if (errors.length === 1) throw errors[0]
        if (errors.length > 1) {
          throw new AggregateError(
            errors,
            `GPT-GOD key cleanup failed: ${errors.map((error) => (error instanceof Error ? error.message : String(error))).join("; ")}`,
          )
        }
      },
    ],
    cleanupMessage: "GPT-GOD key cleanup failed",
    failureMessage: "GPT-GOD key execution and cleanup failed",
  })
}
