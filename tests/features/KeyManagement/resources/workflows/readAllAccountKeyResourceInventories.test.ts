import { expect, it, vi } from "vitest"

import { readAllAccountKeyResourceInventories } from "~/features/KeyManagement/resources/workflows/readAllAccountKeyResourceInventories"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

it("does not open queued sessions after cancelling a list or block a replacement list", async () => {
  const first = buildDisplaySiteData({
    id: "a",
    baseUrl: "https://site.example/a",
  })
  const second = buildDisplaySiteData({
    id: "b",
    baseUrl: "https://site.example/b",
  })
  const obsolete = new AbortController()
  const hold = createDeferred<null>()
  const openSession = vi.fn(async () => hold.promise)
  const previous = readAllAccountKeyResourceInventories({
    accounts: [first, second],
    signal: obsolete.signal,
    openSession,
    onSettled: vi.fn(),
  })
  await vi.waitFor(() => expect(openSession).toHaveBeenCalledTimes(1))
  obsolete.abort()
  const onSettled = vi.fn()
  try {
    await readAllAccountKeyResourceInventories({
      accounts: [second],
      signal: new AbortController().signal,
      openSession: async () => null,
      onSettled,
    })
    expect(onSettled).toHaveBeenCalledWith(
      second,
      expect.objectContaining({ status: "fulfilled" }),
    )
  } finally {
    hold.resolve(null)
    await previous
  }
  expect(openSession).toHaveBeenCalledTimes(1)
})
