import { afterEach, describe, expect, it, vi } from "vitest"

import { refableContentSessionExtractor } from "~/services/accountSiteOnboarding/contentSession/refable"

const context = {
  url: "https://refable.ai/user",
  siteTypeHint: "refable" as const,
}
const identity = {
  code: 1,
  message: "ok",
  data: {
    id: 424242,
    uuid: "00000000-0000-4000-8000-000000424242",
    email: "refable-fixture@example.com",
    username: "refable fixture",
    balance: "0.000000",
    used_amount: "0.000000",
    status: 1,
  },
  result_key: null,
}

afterEach(() => vi.unstubAllGlobals())

describe("Refable content-session detection", () => {
  it("only claims the canonical console origin for its own site type", () => {
    expect(refableContentSessionExtractor.canExtract(context)).toBe(true)
    for (const url of [
      "invalid",
      "https://api.refable.ai/v1",
      "https://example.invalid/",
      undefined,
    ])
      expect(
        refableContentSessionExtractor.canExtract({ ...context, url }),
      ).toBe(false)
    expect(
      refableContentSessionExtractor.canExtract({
        ...context,
        siteTypeHint: "new-api",
      }),
    ).toBe(false)
  })

  it("mints a short-lived access token before reading the identity", async () => {
    const calls: string[] = []
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const pathname = new URL(String(input), "https://refable.ai").pathname
        calls.push(pathname)
        if (pathname === "/api/auth/refresh") {
          // The HttpOnly cookie owns the session, so the body stays empty and
          // the extension never carries a bearer of its own here.
          expect(init?.method).toBe("POST")
          expect(init?.body).toBe("{}")
          expect(init?.credentials).toBe("include")
          return {
            ok: true,
            json: async () => ({
              code: 1,
              message: "ok",
              data: { access_token: "minted", refresh_token: "rotated" },
            }),
          }
        }
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer minted",
        )
        return { ok: true, json: async () => identity }
      },
    )
    vi.stubGlobal("fetch", fetchMock)

    expect(await refableContentSessionExtractor.extract(context)).toEqual({
      userId: "424242",
      user: { id: "424242", username: "refable fixture" },
      siteTypeHint: "refable",
    })
    expect(calls).toEqual(["/api/auth/refresh", "/api/auth/me"])
  })

  it("leaves identity unconfirmed when the console session is gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }),
    )
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
  })

  it("does not extract an identity from a refresh response without a token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ code: 1, message: "ok", data: {} }),
      }),
    )
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
  })

  it("leaves identity unconfirmed after a network or JSON failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error("invalid JSON")
        },
      }),
    )
    expect(await refableContentSessionExtractor.extract(context)).toBeNull()
  })
})
