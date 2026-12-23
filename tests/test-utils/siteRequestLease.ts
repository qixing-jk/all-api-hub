import { onTestFinished, vi } from "vitest"

import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import * as siteRequests from "~/services/apiTransport/siteRequestLimiter"
import { createDeferred } from "~~/tests/test-utils/deferred"

/** Hold one or more requests before granting a slot, without relying on a wall clock. */
export function pauseSiteRequests(first: number, count = 1) {
  const queued = createDeferred<void>()
  const release = createDeferred<void>()
  let calls = 0
  const grant = siteRequests.withSiteApiRequestLease
  const lease = vi
    .spyOn(siteRequests, "withSiteApiRequestLease")
    .mockImplementation(async (...args) => {
      const index = ++calls
      if (index >= first && index < first + count) {
        if (index === first + count - 1) queued.resolve()
        await release.promise
      }
      return grant(...args)
    })
  onTestFinished(() => {
    release.resolve()
    lease.mockRestore()
  })
  return { queued: queued.promise, release: release.resolve }
}

type SiteRequestDispatch<T> = Promise<T> | { result: Promise<T> }

/** Runs the task shape accepted by mocked plain and lease site limiters. */
export async function runMockSiteRequestTask<T>(
  task: () => SiteRequestDispatch<T>,
): Promise<T> {
  const dispatched = task()
  return await ("result" in dispatched ? dispatched.result : dispatched)
}

/** Makes a lease whose transport completes when the fixture task settles. */
export function createTaskLease<T>(task: () => Promise<T>) {
  let result: Promise<T>
  try {
    result = Promise.resolve(task())
  } catch (error) {
    result = Promise.reject(error)
  }
  return {
    result,
    completion: result.then(
      () => undefined,
      () => undefined,
    ),
  }
}

/** Runs task fixtures through the same lease limiter used by production. */
export function createTaskLimiter(
  config: Parameters<typeof siteRequests.createSiteRequestLeaseLimiter>[0],
) {
  const limit = siteRequests.createSiteRequestLeaseLimiter(config)
  return async <T>(
    key: string,
    task: () => Promise<T>,
    signal?: AbortSignal,
    scheduling?: RequestScheduling,
  ) => await limit(key, () => createTaskLease(task), signal, scheduling)
}
