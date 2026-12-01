import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { refableContentSessionExtractor } from "~/services/accountSiteOnboarding/contentSession/refable"
import { REFABLE_AUTH_STORAGE_KEY } from "~/services/apiService/refable/constants"

const context = {
  url: "https://refable.ai/user",
  siteTypeHint: "refable" as const,
}
const identity = {
  code: 1,
  data: {
    id: 424242,
    username: "refable fixture",
    balance: "0",
    used_amount: "0",
  },
}
const getItem = vi.fn<(key: string) => string | null>()
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem })
  vi.stubGlobal("fetch", fetchMock)
  getItem.mockReset().mockReturnValue('{"accessToken":"page-bearer"}')
  fetchMock.mockReset().mockImplementation(async () => Response.json(identity))
})
afterEach(() => vi.unstubAllGlobals())

describe("Refable content-session detection", () => {
  it("only claims the canonical console origin for its own site type", () => {
    expect(refableContentSessionExtractor.canExtract(context)).toBe(true)
    for (const url of [
      "invalid",
      "https://api.refable.ai/v1",
      "https://example.invalid/",
      undefined,
    ]) {
      expect(
        refableContentSessionExtractor.canExtract({ ...context, url }),
      ).toBe(false)
    }
    expect(
      refableContentSessionExtractor.canExtract({
        ...context,
        siteTypeHint: "new-api",
      }),
    ).toBe(false)
  })

  it("verifies the page's existing bearer without rotating its cookie", async () => {
    expect(await refableContentSessionExtractor.extract(context)).toEqual({
      userId: "424242",
      user: { id: "424242", username: "refable fixture" },
      siteTypeHint: "refable",
    })
    expect(getItem).toHaveBeenCalledExactlyOnceWith(REFABLE_AUTH_STORAGE_KEY)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/auth/me", {
      credentials: "include",
      cache: "no-store",
      headers: { Authorization: "Bearer page-bearer" },
    })
  })

  it.each([null, "invalid JSON", '{"accessToken":" "}'])(
    "leaves a session without a usable page bearer to the API fallback",
    async (stored) => {
      getItem.mockReturnValue(stored)
      expect(await refableContentSessionExtractor.extract(context)).toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("leaves an expired page bearer to the API fallback", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/auth/me")
  })

  it("leaves identity unconfirmed after a network or JSON failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
    fetchMock.mockResolvedValueOnce(new Response("invalid JSON"))
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
  })
})
