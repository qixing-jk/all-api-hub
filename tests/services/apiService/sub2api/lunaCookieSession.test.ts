import { afterEach, describe, expect, it, vi } from "vitest"

import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { createSub2ApiCookieBearerSession } from "~/services/apiService/sub2api/auth/browserSession"

describe("Luna browser session check-in", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function connectLuna() {
    const origin = "https://luna-ai.shop"
    const endpoint = new URL("/api/v1/user/points/check-in", origin)
    vi.stubGlobal("location", new URL("/dashboard", origin))
    vi.stubGlobal("document", { cookie: "luna_auth_csrf=fixture-csrf" })
    const user = { id: 42, remoteId: 42 }
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({ id: user.id }),
    })
    vi.stubGlobal("navigator", {
      locks: { request: vi.fn(async (_name, _options, work) => work({})) },
    })
    const fetch = vi.fn(async (_url: string, options: RequestInit) =>
      Response.json({
        code: 0,
        message: "ok",
        data:
          options.method === "POST"
            ? { access_token: "fixture-bearer", expires_in: 600 }
            : { id: user.remoteId, username: "fixture-user" },
      }),
    )
    vi.stubGlobal("fetch", fetch)
    const session = createSub2ApiCookieBearerSession(
      getSub2ApiBrowserSessionDeployment(origin)!,
    )
    const binding = (await session.connect("42"))!
    const dispatch = vi.fn(async (_options: RequestInit) => Response.json({}))
    const post = {
      method: "POST",
      body: JSON.stringify({ turnstile_token: "fixture" }),
    }
    return { endpoint, session, binding, post, dispatch, user, fetch }
  }

  it.each([
    "stale handle",
    "different user",
    "missing CSRF",
    "server mismatch",
    "expired",
  ] as const)(
    "blocks check-in revalidation after rotation with %s",
    async (scenario) => {
      const { endpoint, session, binding, post, dispatch, user, fetch } =
        await connectLuna()
      fetch.mockClear()
      document.cookie =
        scenario === "missing CSRF" ? "" : "luna_auth_csrf=rotated"
      if (scenario === "different user") user.id = 77
      if (scenario === "server mismatch") user.remoteId = 77
      if (scenario === "expired")
        vi.useFakeTimers().setSystemTime(Date.now() + 601_000)
      const id = scenario === "stale handle" ? "other-document" : binding.id
      expect(await session.connect("42", undefined, id)).toBeNull()
      expect(fetch).toHaveBeenCalledTimes(
        scenario === "server mismatch" ? 2 : 0,
      )
      expect(
        (await session.write(endpoint, binding, post, dispatch)).status,
      ).toBe(401)
      expect(dispatch).not.toHaveBeenCalled()
    },
  )

  it("authorizes only the exact points POST in the admitted document and rejects identity changes", async () => {
    const { endpoint, session, binding, post, dispatch, user, fetch } =
      await connectLuna()
    expect(await session.connect("42", undefined, binding.id)).toEqual(binding)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(
      (await session.write(endpoint, binding, post, dispatch)).status,
    ).toBe(200)
    const sent = dispatch.mock.calls[0]![0]
    expect(sent.credentials).toBe("omit")
    expect(new Headers(sent.headers).get("Authorization")).toBe(
      "Bearer fixture-bearer",
    )
    expect(new Headers(sent.headers).get("X-CSRF-Token")).toBe("fixture-csrf")
    for (const [url, handle, options] of [
      [new URL(endpoint.href + "/other"), binding, post],
      [endpoint, binding, { method: "DELETE" }],
      [endpoint, { ...binding, id: "stale" }, post],
      [endpoint, { ...binding, userId: "77" }, post],
    ] as const) {
      expect((await session.write(url, handle, options, dispatch)).status).toBe(
        401,
      )
    }
    user.id = 77
    expect(
      (await session.write(endpoint, binding, post, dispatch)).status,
    ).toBe(401)
    expect(dispatch).toHaveBeenCalledOnce()
  })
})
