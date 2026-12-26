import { afterEach, describe, expect, it, vi } from "vitest"

import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { createAccountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const account = buildDisplaySiteData()
const key = buildAccountKeyResourceRuntimeKey(account, {
  ref: {
    accountId: account.id,
    siteType: account.siteType,
    scopeKey: "default",
    resourceId: "1",
  },
  label: "Example",
  secret: "",
})

describe("account runtime key secret cache", () => {
  afterEach(() => vi.useRealTimers())

  it("shares in-flight and successful plaintext reads", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const { promise, resolve: release } = createDeferred<string>()
    const load = vi.fn(() => promise)

    const onCacheHit = vi.fn()
    const first = cache.resolve(account, key, load, { onCacheHit })
    expect(onCacheHit).not.toHaveBeenCalled()
    const second = cache.resolve(
      account,
      { ...key, resourceRef: { ...key.resourceRef } },
      load,
      { onCacheHit },
    )
    expect(onCacheHit).toHaveBeenCalledExactlyOnceWith()
    expect(load).toHaveBeenCalledOnce()

    release("plaintext")
    await expect(Promise.all([first, second])).resolves.toEqual([
      "plaintext",
      "plaintext",
    ])
    await expect(cache.resolve(account, key, load)).resolves.toBe("plaintext")
    expect(load).toHaveBeenCalledOnce()
  })

  it("does not let one canceled consumer abort another consumer's read", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const firstController = new AbortController()
    const secondController = new AbortController()
    const { promise, resolve: release } = createDeferred<string>()
    let sharedSignal!: AbortSignal
    const load = vi.fn(({ signal }: { signal: AbortSignal }) => {
      sharedSignal = signal
      return promise
    })
    const first = cache
      .resolve(account, key, load, { signal: firstController.signal })
      .catch((error: unknown) => error)
    const second = cache.resolve(account, key, load, {
      signal: secondController.signal,
    })

    firstController.abort()
    await expect(first).resolves.toMatchObject({ name: "AbortError" })
    expect(sharedSignal.aborted).toBe(false)

    release("plaintext")
    await expect(second).resolves.toBe("plaintext")
    expect(load).toHaveBeenCalledOnce()
  })

  it("isolates changed logins, scopes and masks and retries masked responses", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const load = vi
      .fn()
      .mockResolvedValueOnce("masked****")
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("second")
      .mockResolvedValueOnce("third")
    await cache.resolve(account, key, load)
    expect(cache.peek(account, key)).toBeUndefined()
    await cache.resolve(account, key, load)
    expect(cache.peek(account, { ...key })).toBe("first")
    expect(
      cache.peek(account, { ...key, providerSecretAvailable: false }),
    ).toBeUndefined()
    expect(
      cache.peek(account, { ...key, keyMask: { prefix: "new", suffix: "2" } }),
    ).toBeUndefined()
    await expect(
      cache.resolve({ ...account, token: "new-token" }, key, load),
    ).resolves.toBe("second")
    await expect(
      cache.resolve(
        { ...account, token: "new-token" },
        { ...key, resourceRef: { ...key.resourceRef, scopeKey: "other" } },
        load,
      ),
    ).resolves.toBe("third")
  })

  it("ignores another account's refresh and rejects a cancelled cache hit", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const load = vi.fn().mockResolvedValue("cached")
    await cache.resolve(account, key, load)
    cache.syncInventory(
      { ...account, id: "other" },
      key.resourceRef.scopeKey,
      [],
    )
    const controller = new AbortController()
    controller.abort()
    await expect(
      cache.resolve(account, key, load, { signal: controller.signal }),
    ).rejects.toBe(controller.signal.reason)
    expect(cache.peek(account, key)).toBe("cached")
    expect(load).toHaveBeenCalledOnce()
  })

  it("binds a read to the login at the time it started", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const current = { ...account }
    await cache.resolve(current, key, async () => "first")
    current.token = "replaced-token"
    expect(cache.peek(current, key)).toBeUndefined()
  })

  it.each(["invalidate", "syncInventory"])(
    "rejects stale results for every waiting consumer after %s",
    async (action) => {
      const cache = createAccountRuntimeKeySecretCache()
      const pending = createDeferred<string>()
      const load = vi.fn(() => pending.promise)
      const first = cache.resolve(account, key, load)
      const second = cache.resolve(account, key, load)
      if (action === "invalidate") cache.invalidate(key.resourceRef)
      else cache.syncInventory(account, key.resourceRef.scopeKey, [])

      await cache.resolve(account, key, async () => "new-value")
      pending.resolve("stale-value")
      await Promise.all([
        expect(first).rejects.toMatchObject({ name: "AbortError" }),
        expect(second).rejects.toMatchObject({ name: "AbortError" }),
      ])
      expect(cache.peek(account, key)).toBe("new-value")
      expect(load).toHaveBeenCalledOnce()
    },
  )

  it("discards late results from an abandoned read even if it finishes last", async () => {
    const cache = createAccountRuntimeKeySecretCache()
    const controller = new AbortController()
    const { promise, resolve: release } = createDeferred<string>()
    const canceled = cache.resolve(account, key, () => promise, {
      signal: controller.signal,
    })
    controller.abort()
    await expect(canceled).rejects.toMatchObject({ name: "AbortError" })
    await cache.resolve(account, key, async () => "fresh")
    release("old")
    await Promise.resolve()
    expect(cache.peek(account, key)).toBe("fresh")
  })

  it("reuses successful reads after a long search and an unchanged list refresh", async () => {
    vi.useFakeTimers()
    const cache = createAccountRuntimeKeySecretCache()
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce("plaintext-1")
      .mockResolvedValueOnce("plaintext-2")

    await expect(cache.resolve(account, key, load)).rejects.toThrow(
      "unavailable",
    )
    await expect(cache.resolve(account, key, load)).resolves.toBe("plaintext-1")
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(cache.peek(account, key)).toBe("plaintext-1")
    const refreshed = {
      ...key,
      resourceRef: { ...key.resourceRef },
      label: "Renamed",
    }
    await expect(cache.resolve({ ...account }, refreshed, load)).resolves.toBe(
      "plaintext-1",
    )
    expect(load).toHaveBeenCalledTimes(2)
  })
})
