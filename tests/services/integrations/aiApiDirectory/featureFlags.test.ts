import { afterEach, describe, expect, it, vi } from "vitest"

import { createDirectoryFlagClient } from "~/services/integrations/aiApiDirectory/featureFlags"

const now = Date.parse("2026-12-01T00:00:00Z")
const flags = {
  schemaVersion: "1",
  updatedAt: "2026-12-01T00:00:00Z",
  ttlSeconds: 300,
  minExtensionVersion: null,
  notice: null,
  directoryImportEnabled: true,
  directoryWebBridgeEnabled: true,
  observationContributionEnabled: false,
}

afterEach(() => vi.restoreAllMocks())

describe("directory remote feature flags", () => {
  it("gates observation contribution independently from directory import", async () => {
    const client = createDirectoryFlagClient({
      fetch: async () => new Response(JSON.stringify(flags)),
      now: () => now,
    })
    expect(
      await client.check({
        baseUrl: "https://directory.ai",
        extensionVersion: "4.12.0",
        localOptIn: true,
        feature: "observation",
      }),
    ).toMatchObject({ effectiveEnabled: false, reason: "remoteOff" })
  })
  it("aborts a timed-out request and returns a closed gate", async () => {
    vi.useFakeTimers()
    try {
      const fetcher = vi.fn(
        (_url: RequestInfo | URL, options?: RequestInit) =>
          new Promise<Response>((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new Error("aborted")),
            ),
          ),
      )
      const client = createDirectoryFlagClient({
        fetch: fetcher,
        now: () => now,
      })
      const pending = client.check({
        baseUrl: "https://directory.ai",
        extensionVersion: "4.12.0",
        localOptIn: true,
      })
      await vi.advanceTimersByTimeAsync(5000)
      expect((await pending).effectiveEnabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
  it("does not let an older enabled response overwrite a newer remote shutdown", async () => {
    let resolveFirst!: (response: Response) => void
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockResolvedValue(
        new Response(
          JSON.stringify({ ...flags, directoryImportEnabled: false }),
        ),
      )
    const client = createDirectoryFlagClient({ fetch: fetcher, now: () => now })
    const options = {
      baseUrl: "https://directory.ai",
      extensionVersion: "4.12.0",
      localOptIn: true,
    }
    const first = client.check(options)
    expect(
      (await client.check({ ...options, force: true })).effectiveEnabled,
    ).toBe(false)
    resolveFirst(new Response(JSON.stringify(flags)))
    expect((await first).effectiveEnabled).toBe(false)
    expect((await client.check(options)).effectiveEnabled).toBe(false)
  })
  it.each([
    ["network", () => Promise.reject(new Error("offline"))],
    [
      "HTTP error",
      () =>
        Promise.resolve(new Response(JSON.stringify(flags), { status: 503 })),
    ],
    ["invalid JSON", () => Promise.resolve(new Response("{"))],
    [
      "unknown schema",
      () =>
        Promise.resolve(
          new Response(JSON.stringify({ ...flags, schemaVersion: "2" })),
        ),
    ],
    [
      "expired",
      () =>
        Promise.resolve(
          new Response(
            JSON.stringify({ ...flags, updatedAt: "2026-11-30T00:00:00Z" }),
          ),
        ),
    ],
    [
      "future",
      () =>
        Promise.resolve(
          new Response(
            JSON.stringify({ ...flags, updatedAt: "2026-12-02T00:00:00Z" }),
          ),
        ),
    ],
    [
      "minimum version",
      () =>
        Promise.resolve(
          new Response(
            JSON.stringify({ ...flags, minExtensionVersion: "5.0.0" }),
          ),
        ),
    ],
    [
      "server kill switch",
      () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              ...flags,
              directoryImportEnabled: false,
              directoryWebBridgeEnabled: false,
              notice: "Emergency shutdown",
            }),
          ),
        ),
    ],
  ])("fails closed on %s", async (_, fetcher) => {
    const client = createDirectoryFlagClient({ fetch: fetcher, now: () => now })
    expect(
      await client.check({
        baseUrl: "https://directory.ai",
        localOptIn: true,
        extensionVersion: "4.12.0",
      }),
    ).toMatchObject({ effectiveEnabled: false, webBridgeEnabled: false })
  })

  it("does not reuse a previously enabled cache after a failed forced refresh", async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async () => new Response(JSON.stringify(flags)))
      .mockRejectedValue(new Error("offline"))
    const client = createDirectoryFlagClient({ fetch: fetcher, now: () => now })
    const config = {
      baseUrl: "https://directory.ai",
      extensionVersion: "4.12.0",
      localOptIn: true,
    }
    expect((await client.check(config)).effectiveEnabled).toBe(true)
    expect(
      (await client.check({ ...config, force: true })).effectiveEnabled,
    ).toBe(false)
    expect((await client.check(config)).effectiveEnabled).toBe(false)
  })

  it("closes the bridge independently and expires the short cache", async () => {
    let time = now
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        async () =>
          new Response(
            JSON.stringify({ ...flags, directoryWebBridgeEnabled: false }),
          ),
      )
      .mockRejectedValue(new Error("offline"))
    const client = createDirectoryFlagClient({
      fetch: fetcher,
      now: () => time,
    })
    const config = {
      baseUrl: "https://directory.ai",
      extensionVersion: "4.12.0",
      localOptIn: true,
    }
    expect(await client.check(config)).toMatchObject({
      effectiveEnabled: true,
      webBridgeEnabled: false,
    })
    time += 60_000
    expect((await client.check(config)).effectiveEnabled).toBe(false)
  })

  it("rejects unsafe or missing directory URLs and unknown extension versions", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(flags)))
    const client = createDirectoryFlagClient({ fetch: fetcher, now: () => now })
    for (const baseUrl of [
      "",
      "http://directory.ai",
      "https://user:pass@directory.ai",
      "https://directory.ai/?key=secret",
    ]) {
      expect(
        (
          await client.check({
            baseUrl,
            extensionVersion: "4.12.0",
            localOptIn: true,
          })
        ).effectiveEnabled,
      ).toBe(false)
    }
    expect(fetcher).not.toHaveBeenCalled()
    expect(
      (
        await client.check({
          baseUrl: "https://directory.ai",
          extensionVersion: "unknown",
          localOptIn: true,
        })
      ).effectiveEnabled,
    ).toBe(false)
  })
  it("requires remote permission and explicit local opt-in for import and bridge", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(flags)))
    const client = createDirectoryFlagClient({ fetch: fetcher, now: () => now })
    const config = {
      baseUrl: "https://directory.ai",
      extensionVersion: "4.12.0",
    }
    expect(await client.check({ ...config, localOptIn: false })).toMatchObject({
      remoteEnabled: true,
      effectiveEnabled: false,
      webBridgeEnabled: false,
    })
    expect(await client.check({ ...config, localOptIn: true })).toMatchObject({
      remoteEnabled: true,
      effectiveEnabled: true,
      webBridgeEnabled: true,
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(
      "https://directory.ai/api/directory/flags",
      expect.objectContaining({ credentials: "omit", cache: "no-store" }),
    )
  })
})
