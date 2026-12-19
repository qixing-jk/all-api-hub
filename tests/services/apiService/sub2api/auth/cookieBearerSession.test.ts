import { afterEach, describe, expect, it, vi } from "vitest"

import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import * as browserSession from "~/services/apiService/sub2api/auth/browserSession"

const fixtureSites = [
  {
    origin: "https://first.test",
    csrfCookie: "first_csrf",
    renewalLock: "first-refresh",
    readPaths: ["/api/v1/keys"],
    writePaths: ["/api/v1/keys"],
  },
  {
    origin: "https://second.test",
    csrfCookie: "second_csrf",
    renewalLock: "second-refresh",
    readPaths: ["/api/v1/keys"],
    writePaths: ["/api/v1/keys"],
  },
] as const

afterEach(() => vi.unstubAllGlobals())

const ok = (data: object) => Response.json({ code: 0, message: "ok", data })

describe("Sub2API browser-owned Cookie-to-bearer session", () => {
  it("reads Luna's model plaza and requires a fresh explicit connection after a 401", async () => {
    const origin = "https://luna-ai.shop"
    const deployment = getSub2ApiBrowserSessionDeployment(origin)!
    vi.stubGlobal("location", new URL("/dashboard", origin))
    vi.stubGlobal("document", { cookie: "luna_auth_csrf=test-csrf" })
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ id: 47 }) })
    vi.stubGlobal("navigator", {
      locks: { request: vi.fn(async (_name, _options, work) => work({})) },
    })
    let connections = 0
    vi.stubGlobal("fetch", async (_url: string, options: RequestInit) =>
      options.method === "POST"
        ? ok({ access_token: "lease-" + ++connections, expires_in: 600 })
        : ok({ id: 47, username: "fixture-user" }),
    )
    const session = browserSession.createSub2ApiCookieBearerSession(deployment)
    const first = await session.connect("47")
    expect(first).toBeTruthy()
    const url = new URL("/api/v1/model-plaza", origin)
    const expired = vi.fn(async () => new Response(null, { status: 401 }))
    expect((await session.read(url, first!, {}, expired)).status).toBe(401)
    expect(expired).toHaveBeenCalledOnce()
    expect(session.describe("47")).toBeNull()
    expect(connections).toBe(1)
    const next = await session.connect("47")
    expect(next?.id).not.toBe(first?.id)
    const recovered = vi.fn(async (options: RequestInit) => {
      expect(new Headers(options.headers).get("Authorization")).toBe(
        "Bearer lease-2",
      )
      return ok({ groups: [] })
    })
    expect((await session.read(url, first!, {}, recovered)).status).toBe(401)
    expect((await session.read(url, next!, {}, recovered)).status).toBe(200)
    expect(recovered).toHaveBeenCalledOnce()
    expect(connections).toBe(2)
  })

  it("requires explicit exact-origin registration", () => {
    expect(
      getSub2ApiBrowserSessionDeployment("https://third.test", fixtureSites),
    ).toBeUndefined()
    expect(
      getSub2ApiBrowserSessionDeployment(
        "https://first.test:444",
        fixtureSites,
      ),
    ).toBeUndefined()
    expect(
      getSub2ApiBrowserSessionDeployment("http://first.test", fixtureSites),
    ).toBeUndefined()
    expect(
      getSub2ApiBrowserSessionDeployment(
        "https://user@first.test",
        fixtureSites,
      ),
    ).toBeUndefined()
    expect(
      getSub2ApiBrowserSessionDeployment("https://ai-router.dev", [
        { ...fixtureSites[0], origin: "https://ai-router.dev" },
      ]),
    ).toBeUndefined()
  })

  it.each(fixtureSites)(
    "connects, reads and writes within $origin using the registered protocol",
    async (fixture) => {
      const deployment = getSub2ApiBrowserSessionDeployment(
        fixture.origin,
        fixtureSites,
      )!
      vi.stubGlobal("location", new URL("/dashboard", fixture.origin))
      vi.stubGlobal("document", { cookie: `${fixture.csrfCookie}=test-csrf` })
      vi.stubGlobal("localStorage", {
        getItem: () => JSON.stringify({ id: 47 }),
      })
      const lock = vi.fn(async (_name, _options, work) => work({}))
      vi.stubGlobal("navigator", { locks: { request: lock } })
      const read = vi.fn(async (url: string, options: RequestInit) => {
        const headers = new Headers(options.headers)
        expect(new URL(url).origin).toBe(fixture.origin)
        expect(options.redirect).toBe("error")
        if (options.method === "POST") {
          expect(headers.get("X-CSRF-Token")).toBe("test-csrf")
          expect(options.credentials).toBe("include")
          expect(options.body).toBe("{}")
          return ok({ access_token: "ephemeral-only", expires_in: 600 })
        }
        expect(headers.get("Authorization")).toBe("Bearer ephemeral-only")
        expect(options.credentials).toBe("omit")
        return ok({ id: 47, username: "fixture-user", balance: 5 })
      })
      vi.stubGlobal("fetch", read)

      const session =
        browserSession.createSub2ApiCookieBearerSession(deployment)
      const connected = await session.connect("47")
      expect(connected?.userId).toBe("47")
      expect(JSON.stringify(connected)).not.toContain("ephemeral-only")
      expect(lock).toHaveBeenCalledWith(
        fixture.renewalLock,
        expect.anything(),
        expect.any(Function),
      )
      await session.read(
        new URL("/api/v1/user/points", fixture.origin),
        {
          id: connected!.id,
          userId: "47",
        },
        {},
        (options) => read(fixture.origin + "/api/v1/user/points", options),
      )
      await session.read(
        new URL("/api/v1/keys", fixture.origin),
        {
          id: connected!.id,
          userId: "47",
        },
        {},
        (options) => read(fixture.origin + "/api/v1/keys", options),
      )
      const write = vi.fn(async (options: RequestInit) => {
        const headers = new Headers(options.headers)
        expect(headers.get("Authorization")).toBe("Bearer ephemeral-only")
        expect(headers.get("X-CSRF-Token")).toBe("test-csrf")
        expect(options.credentials).toBe("omit")
        return ok({})
      })
      const writeResponse = await session.write(
        new URL("/api/v1/keys/9", fixture.origin),
        { id: connected!.id, userId: "47" },
        { method: "DELETE" },
        write,
      )
      expect(writeResponse.status).toBe(200)
      expect(write).toHaveBeenCalledOnce()
      const rejected = vi.fn()
      const binding = { id: connected!.id, userId: "47" }
      for (const [url, writeBinding, method] of [
        ["https://third.test/api/v1/keys/9", binding, "DELETE"],
        ["/api/v1/user/points/check-in", binding, "POST"],
        ["/api/v1/keys-other/9", binding, "DELETE"],
        ["/api/v1/keys/9", { ...binding, userId: "999" }, "DELETE"],
        ["/api/v1/keys/9", { ...binding, id: "stale-lease" }, "DELETE"],
        ["/api/v1/keys/9", binding, "GET"],
      ] as const) {
        expect(
          (
            await session.write(
              new URL(url, fixture.origin),
              writeBinding,
              { method },
              rejected,
            )
          ).status,
        ).toBe(401)
      }
      expect(
        (
          await session.read(
            new URL("https://third.test/api/v1/user/points"),
            binding,
            {},
            rejected,
          )
        ).status,
      ).toBe(401)
      expect(
        (
          await session.read(
            new URL("/api/v1/user/points", fixture.origin),
            binding,
            { method: "POST" },
            rejected,
          )
        ).status,
      ).toBe(401)
      vi.stubGlobal("document", {
        cookie: `${fixture.csrfCookie}=changed-csrf`,
      })
      expect(session.describe("47")).toBeNull()
      expect(
        (
          await session.write(
            new URL("/api/v1/keys/9", fixture.origin),
            binding,
            { method: "DELETE" },
            rejected,
          )
        ).status,
      ).toBe(401)
      expect(
        (
          await session.read(
            new URL("/api/v1/user/points", fixture.origin),
            binding,
            {},
            rejected,
          )
        ).status,
      ).toBe(401)
      expect(rejected).not.toHaveBeenCalled()
      expect(read.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
        "/api/v1/auth/refresh",
        "/api/v1/auth/me",
        "/api/v1/user/points",
        "/api/v1/keys",
      ])
    },
  )

  it.each(["busy", "mismatch", "network"])(
    "fails closed for %s",
    async (failure) => {
      const fixture = fixtureSites[0]!
      vi.stubGlobal("location", new URL(fixture.origin))
      vi.stubGlobal("document", { cookie: `${fixture.csrfCookie}=test-csrf` })
      vi.stubGlobal("localStorage", {
        getItem: () => JSON.stringify({ id: 47 }),
      })
      vi.stubGlobal("navigator", {
        locks: {
          request: vi.fn(async (_name, _options, work) =>
            work(failure === "busy" ? null : {}),
          ),
        },
      })
      const fetch = vi.fn().mockRejectedValue(new Error("response was lost"))
      vi.stubGlobal("fetch", fetch)
      const session = browserSession.createSub2ApiCookieBearerSession(fixture)
      const expectedUserId = failure === "mismatch" ? "999" : "47"
      await expect(session.connect(expectedUserId)).resolves.toBeNull()
      await expect(session.connect(expectedUserId)).resolves.toBeNull()
      expect(session.describe()).toBeNull()
      expect(fetch).toHaveBeenCalledTimes(failure === "network" ? 1 : 0)
    },
  )
})
