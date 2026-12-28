import { afterEach, expect, it, vi } from "vitest"

import { readPublicProbe } from "~/services/apiTransport/publicProbe"

vi.mock("~/utils/core/environment", async (original) => ({
  ...(await original<typeof import("~/utils/core/environment")>()),
  isTestMode: () => false,
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([undefined, 5000])(
  "keeps a 429 cooldown when the caller cancels the body read (timeout %s)",
  async (timeoutMs) => {
    vi.useFakeTimers()
    const url = new URL(`https://probe-${timeoutMs}.example/health`)
    const controller = new AbortController()
    const cancelled = new DOMException("Probe cancelled", "AbortError")
    const fetchProbe = vi.fn(async (_url: URL, init: RequestInit) => {
      const response = new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      })
      response.text = async () => {
        controller.abort(cancelled)
        init.signal?.throwIfAborted()
        return ""
      }
      return response
    })
    vi.stubGlobal("fetch", fetchProbe)

    const read = (response: Response) => response.text()
    await expect(
      readPublicProbe(
        url,
        { signal: controller.signal },
        read,
        undefined,
        timeoutMs,
      ),
    ).rejects.toBe(cancelled)
    await expect(
      readPublicProbe(new URL("/info", url), {}, read),
    ).rejects.toMatchObject({
      dispatched: false,
      retryAt: Date.now() + 60000,
    })
    expect(fetchProbe).toHaveBeenCalledTimes(1)
  },
)
