import { afterEach, describe, expect, it, vi } from "vitest"

import { routerParkContentSessionExtractor } from "~/services/accountSiteOnboarding/contentSession/routerpark"
import { routerParkBrowserIdentity } from "~/services/apiAdapters/routerpark/browserIdentity"

const context = {
  url: "https://routerpark.com/user/0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30/console",
  siteTypeHint: "routerpark" as const,
}
const session = {
  user: {
    id: "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30",
    name: "hang qi",
    email: "user@example.com",
  },
  expires: "2026-11-27T12:01:13.061Z",
}

afterEach(() => vi.unstubAllGlobals())

describe("Router Park browser identity", () => {
  it("does not claim another console or an unknown hint", () => {
    for (const url of [
      "invalid",
      "http://routerpark.com/login",
      "https://i.routerpark.com/avatar.png",
      "https://routerpark.com.evil.example.invalid/login",
      undefined,
    ]) {
      expect(
        routerParkContentSessionExtractor.canExtract({ ...context, url }),
      ).toBe(false)
    }
    expect(
      routerParkContentSessionExtractor.canExtract({
        ...context,
        url: "https://routerpark.com",
        siteTypeHint: "new-api",
      }),
    ).toBe(false)
  })

  it("does not request session data outside the console origin", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    await expect(
      routerParkContentSessionExtractor.extract({
        ...context,
        url: "https://routerpark.com.evil.example.invalid",
      }),
    ).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("extracts the live session without trusting cached console state", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => session })
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => JSON.stringify({ user: { id: "other" } })),
    })
    expect(await routerParkContentSessionExtractor.extract(context)).toEqual({
      userId: session.user.id,
      user: { id: session.user.id, username: "hang qi" },
      siteTypeHint: "routerpark",
    })
    expect(fetchMock).toHaveBeenCalledWith(
      "https://routerpark.com/api/auth/session",
      { credentials: "include", cache: "no-store" },
    )
    expect(localStorage.getItem).not.toHaveBeenCalled()
  })

  it.each([
    { ok: false },
    { ok: true, json: async () => null },
    { ok: true, json: async () => ({ user: { id: "not-a-uuid" } }) },
    {
      ok: true,
      json: async () => ({
        user: { id: "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30" },
      }),
    },
  ])(
    "leaves identity unconfirmed for an unusable session %j",
    async (response) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response))
      expect(
        await routerParkContentSessionExtractor.extract(context),
      ).toBeNull()
    },
  )

  it("falls back to the account email when the console omits a name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ...session,
          user: { ...session.user, name: "" },
        }),
      }),
    )
    expect(await routerParkContentSessionExtractor.extract(context)).toEqual({
      userId: session.user.id,
      user: { id: session.user.id, username: "user@example.com" },
      siteTypeHint: "routerpark",
    })
  })

  it("returns null on a network failure instead of a cached identity", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    expect(await routerParkContentSessionExtractor.extract(context)).toBeNull()
  })

  it("verifies the account through the live session read", async () => {
    const read = vi.fn().mockResolvedValue(session)
    const observation = routerParkBrowserIdentity.observe!({
      siteType: "routerpark",
      origin: "https://routerpark.com",
    } as never)!
    expect(observation.cacheResult).toBe(false)
    await expect(observation.verify(read)).resolves.toBe(session.user.id)
    expect(read).toHaveBeenCalledWith({
      url: "https://routerpark.com/api/auth/session",
    })
    const mismatch = await observation.verify(vi.fn().mockResolvedValue(null))
    expect(mismatch).toBeNull()
  })

  it("does not observe other origins", () => {
    expect(
      routerParkBrowserIdentity.canObserve({
        siteType: "routerpark",
        origin: "https://routerpark.com.evil.example.invalid",
      } as never),
    ).toBe(false)
    expect(
      routerParkBrowserIdentity.canObserve({
        siteType: "new-api",
        origin: "https://routerpark.com",
      } as never),
    ).toBe(false)
  })
})
