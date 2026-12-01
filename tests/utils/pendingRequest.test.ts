import type { Route } from "@playwright/test"
import { describe, expect, it, vi } from "vitest"

import { createPendingPostAssertion } from "~~/e2e/utils/pendingRequest"

function createRoute(method = "POST") {
  const fallback = vi.fn().mockResolvedValue(undefined)
  return {
    route: {
      request: () => ({ method: () => method }),
      fallback,
    } as unknown as Route,
    fallback,
  }
}

describe("pending POST assertions", () => {
  it("releases the response after a failed assertion and reports the original failure from verification", async () => {
    const failure = new Error("submit stayed enabled")
    const pending = createPendingPostAssertion(async () => {
      throw failure
    })
    const { route, fallback } = createRoute()

    await expect(pending.handle(route)).resolves.toBeUndefined()

    expect(fallback).toHaveBeenCalledOnce()
    expect(() => pending.verify()).toThrow(failure)
  })

  it("keeps the response pending until the UI assertion completes", async () => {
    let finishAssertion!: () => void
    const assertion = new Promise<void>((resolve) => {
      finishAssertion = resolve
    })
    const pending = createPendingPostAssertion(() => assertion)
    const { route, fallback } = createRoute()

    const handling = pending.handle(route)
    expect(fallback).not.toHaveBeenCalled()
    finishAssertion()
    await handling

    expect(fallback).toHaveBeenCalledOnce()
    expect(() => pending.verify()).not.toThrow()
  })

  it("passes unrelated methods through without accepting them as a POST observation", async () => {
    const assertPending = vi.fn()
    const pending = createPendingPostAssertion(assertPending)
    const { route, fallback } = createRoute("GET")

    await pending.handle(route)

    expect(fallback).toHaveBeenCalledOnce()
    expect(assertPending).not.toHaveBeenCalled()
    expect(() => pending.verify()).toThrow(
      "Expected a POST pending-state assertion",
    )
  })

  it("fails verification when no matching request occurred", () => {
    const pending = createPendingPostAssertion(vi.fn())
    expect(() => pending.verify()).toThrow(
      "Expected a POST pending-state assertion",
    )
  })

  it("preserves an earlier failure when a later POST passes", async () => {
    const failure = new Error("first submission stayed enabled")
    const pending = createPendingPostAssertion(
      vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(undefined),
    )
    await pending.handle(createRoute().route)
    await pending.handle(createRoute().route)

    expect(() => pending.verify()).toThrow(failure)
  })
})
