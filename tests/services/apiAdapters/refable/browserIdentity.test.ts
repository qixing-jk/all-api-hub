import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { refableBrowserIdentity as capability } from "~/services/apiAdapters/refable/browserIdentity"
import { REFABLE_AUTH_STORAGE_KEY } from "~/services/apiService/refable/constants"

const context = {
  siteType: SITE_TYPES.REFABLE,
  origin: "https://refable.ai",
  candidateUserIds: ["42"],
}
const getItem = vi.fn<(key: string) => string | null>()

beforeEach(() => {
  getItem.mockReset().mockReturnValue('{"accessToken":" fixture-bearer "}')
  vi.stubGlobal("localStorage", { getItem })
})

afterEach(() => vi.unstubAllGlobals())

it("verifies the page's current access token with one same-origin identity read", async () => {
  expect(capability.canObserve(context)).toBe(true)
  expect(
    capability.canObserve({ ...context, origin: "https://example.invalid" }),
  ).toBe(false)
  expect(
    capability.canObserve({ ...context, siteType: SITE_TYPES.NEW_API }),
  ).toBe(false)

  const read = vi.fn(async () => ({
    code: 1,
    data: { id: 42, username: "fixture", balance: "1", used_amount: "0" },
  }))
  expect(await capability.observe(context)?.verify(read)).toBe("42")
  expect(getItem).toHaveBeenCalledWith(REFABLE_AUTH_STORAGE_KEY)
  expect(read).toHaveBeenCalledExactlyOnceWith({
    url: "https://refable.ai/api/auth/me",
    headers: { Authorization: "Bearer fixture-bearer" },
  })
})

it.each([null, "not JSON", "null", '{"accessToken":9}', '{"accessToken":" "}'])(
  "does not attempt verification with invalid page state %s",
  (stored) => {
    getItem.mockReturnValue(stored)
    expect(capability.observe(context)).toBeNull()
  },
)

it("leaves the browser identity unverified when the read fails", async () => {
  const read = vi.fn().mockRejectedValue(new Error("offline"))
  await expect(capability.observe(context)?.verify(read)).resolves.toBeNull()
})
