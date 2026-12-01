import { expect, type Route } from "@playwright/test"

/** Holds POST responses for UI assertions, then reports failures in the test body. */
export function createPendingPostAssertion(assertPending: () => Promise<void>) {
  let observed = false
  const failures: unknown[] = []

  return {
    async handle(route: Route) {
      if (route.request().method() === "POST") {
        try {
          await assertPending()
          observed = true
        } catch (error) {
          // A failed matcher must not strand the request or reject the route task.
          failures.push(error)
        }
      }
      await route.fallback()
    },
    verify() {
      if (failures.length) throw failures[0]
      expect(observed, "Expected a POST pending-state assertion").toBe(true)
    },
  }
}
