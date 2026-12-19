import { afterEach, describe, expect, it, vi } from "vitest"

import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import {
  createSub2ApiCookieBearerSession,
  getSub2ApiDocumentCookieBearerSession,
} from "~/services/apiService/sub2api/auth/browserSession"

describe("Luna browser session check-in", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("only creates a shared document session at a registered origin", () => {
    vi.stubGlobal("location", new URL("https://luna-ai.shop.invalid"))
    expect(getSub2ApiDocumentCookieBearerSession()).toBeUndefined()
    vi.stubGlobal("location", new URL("https://luna-ai.shop"))
    const session = getSub2ApiDocumentCookieBearerSession()
    expect(session).toBeDefined()
    expect(getSub2ApiDocumentCookieBearerSession()).toBe(session)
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
    "missing lock",
    "other origin",
    "invalid bearer",
    "missing bearer",
    "invalid lifetime",
    "identity changed",
    "unauthorized",
  ])("rejects a renewal with %s", async (scenario) => {
    const { session, binding, fetch, user } = await connectLuna()
    document.cookie = "luna_auth_csrf=rotated"
    fetch.mockClear()
    if (scenario === "missing lock") vi.stubGlobal("navigator", {})
    if (scenario === "other origin")
      vi.stubGlobal("location", new URL("https://other.test"))
    fetch.mockImplementationOnce(async () => {
      if (scenario === "identity changed") user.id = 123
      if (scenario === "unauthorized")
        return new Response(null, { status: 401 })
      return Response.json({
        code: 0,
        message: "ok",
        data: {
          access_token:
            scenario === "missing bearer"
              ? undefined
              : scenario === "invalid bearer"
                ? "a b"
                : "valid",
          expires_in: scenario === "invalid lifetime" ? 0 : 60,
        },
      })
    })
    expect(await session.connect("42", undefined, binding.id)).toBeNull()
    expect(session.describe()).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(
      ["other origin", "missing lock"].includes(scenario) ? 0 : 1,
    )
    if (scenario === "unauthorized") {
      document.cookie = "luna_auth_csrf=again"
      expect(await session.connect("42", undefined, binding.id)).toBeNull()
      expect(fetch).toHaveBeenCalledOnce()
    }
  })
  it.each(["lost response", "server error", "invalid response"])(
    "lets only a new explicit connection retry after the refresh deadline (%s)",
    async (failure) => {
      const { session, binding, fetch } = await connectLuna()
      document.cookie = "luna_auth_csrf=rotated"
      const deadline = new AbortController()
      vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal)
      fetch.mockClear().mockImplementationOnce(async () => {
        if (failure === "lost response") throw new Error("offline")
        return failure === "server error"
          ? new Response(null, { status: 503 })
          : Response.json({})
      })
      expect(await session.connect("42", undefined, binding.id)).toBeNull()
      expect(await session.connect("42")).toBeNull()
      expect(fetch).toHaveBeenCalledOnce()

      deadline.abort()
      expect(session.describe("42")).toBeNull()
      expect(await session.connect("42", undefined, binding.id)).toBeNull()
      expect(await session.connect("999")).toBeNull()
      expect(fetch).toHaveBeenCalledOnce()
      const next = await session.connect("42")
      expect(next?.userId).toBe("42")
      expect(next?.id).not.toBe(binding.id)
      expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
        "/api/v1/auth/refresh",
        "/api/v1/auth/refresh",
        "/api/v1/auth/me",
      ])
    },
  )
  it("retains only admission evidence when a passive read sees CSRF rotation", async () => {
    const { endpoint, session, binding, post, dispatch } = await connectLuna()
    document.cookie = "luna_auth_csrf=rotated"
    expect(session.describe("42")).toBeNull()
    expect(
      (
        await session.read(
          new URL("/api/v1/user/points", endpoint),
          binding,
          {},
          dispatch,
        )
      ).status,
    ).toBe(401)
    expect(
      (await session.write(endpoint, binding, post, dispatch)).status,
    ).toBe(401)
    expect(dispatch).not.toHaveBeenCalled()
    const next = await session.connect("42", undefined, binding.id)
    expect(next?.userId).toBe("42")
    expect(next?.id).not.toBe(binding.id)
  })

  it("keeps the confirmed result of a write that outlives its lease", async () => {
    const { endpoint, session, binding, post, dispatch } = await connectLuna()
    const response = Response.json({ code: 0 })
    dispatch.mockImplementationOnce(async () => {
      vi.useFakeTimers().setSystemTime(Date.now() + 601000)
      return response
    })
    expect(await session.write(endpoint, binding, post, dispatch)).toBe(
      response,
    )
    expect(session.describe()).toBeNull()
    expect(
      (await session.write(endpoint, binding, post, dispatch)).status,
    ).toBe(401)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  it.each(["read", "write"] as const)(
    "revokes admission on upstream %s 401 even during rotation",
    async (method) => {
      const { endpoint, session, binding, post, dispatch } = await connectLuna()
      dispatch.mockImplementationOnce(async () => {
        document.cookie = "luna_auth_csrf=rotated"
        return new Response(null, { status: 401 })
      })
      const res =
        method === "read"
          ? await session.read(
              new URL("/api/v1/user/points", endpoint),
              binding,
              {},
              dispatch,
            )
          : await session.write(endpoint, binding, post, dispatch)
      expect(res.status).toBe(401)
      expect(await session.connect("42", undefined, binding.id)).toBeNull()
    },
  )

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
      [endpoint, binding, {}],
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
