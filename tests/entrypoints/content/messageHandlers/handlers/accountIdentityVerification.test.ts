import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { handleTriggerCheckinPageAction } from "~/entrypoints/content/messageHandlers/handlers/checkinPage"
import { handleGetUserFromLocalStorage } from "~/entrypoints/content/messageHandlers/handlers/storage"
import { setupAccountBrowserIdentityRateLimitMessaging } from "~/services/accountBrowserSession/identityRateLimit"
import { sub2ApiBrowserIdentity } from "~/services/apiAdapters/sub2api/auth/browserIdentity"
import { ACCOUNT_BROWSER_IDENTITY_STORAGE_KEYS } from "~/services/core/storageKeys"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

/** Verifies identity through the same message-handler boundary as the popup. */
function verifyIdentity(
  siteType: AccountSiteType,
  url = location.origin,
  candidateUserIds?: string[],
) {
  return new Promise<unknown>((resolve) => {
    handleGetUserFromLocalStorage(
      { siteType, url, verifyIdentity: true, candidateUserIds },
      resolve,
    )
  })
}

describe("current browser account identity verification", () => {
  it.each(["expired", "origin-changed"])(
    "refuses a fresh dashboard session when it is %s",
    async (scenario) => {
      const fetchMock = vi.fn(async () => {
        if (scenario === "origin-changed")
          vi.stubGlobal(
            "location",
            new URL("https://other.example.com/dashboard"),
          )
        return Response.json({
          success: true,
          data: {
            access_token: "dashboard-fixture-token",
            token_type: "Bearer",
            access_expires_at:
              Date.now() / 1000 + (scenario === "expired" ? -60 : 600),
            session: { sid: "test-session", current: true },
            user: { id: 1 },
          },
        })
      })
      vi.stubGlobal("fetch", fetchMock)
      const result = await new Promise((resolve) =>
        handleGetUserFromLocalStorage(
          {
            siteType: SITE_TYPES.NEW_API,
            verifyIdentity: true,
            requireFreshIdentity: true,
          },
          resolve,
        ),
      )
      expect(result).toEqual({ success: false })
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        "https://site.example.com/api/user/auth/refresh",
        expect.objectContaining({ method: "POST" }),
      )
    },
  )

  it("aborts a stalled fresh session refresh and completes without a retry", async () => {
    vi.useFakeTimers()
    let requestSignal: AbortSignal | undefined
    let finishFetch!: (response: Response) => void
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined
      return new Promise<Response>((resolve) => {
        finishFetch = resolve
      })
    })
    vi.stubGlobal("fetch", fetchMock)
    const response = vi.fn()
    handleGetUserFromLocalStorage(
      {
        siteType: SITE_TYPES.NEW_API,
        verifyIdentity: true,
        requireFreshIdentity: true,
      },
      response,
    )
    try {
      await vi.advanceTimersByTimeAsync(5001)
      expect(response).toHaveBeenCalledWith({ success: false })
      expect(requestSignal?.aborted).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      finishFetch(new Response(null, { status: 401 }))
      await vi.advanceTimersByTimeAsync(0)
    }
  })
  let stopRateLimitMessaging: () => void

  beforeEach(() => {
    stopRateLimitMessaging = setupAccountBrowserIdentityRateLimitMessaging()
    localStorage.clear()
    vi.stubGlobal("location", new URL("https://site.example.com/dashboard"))
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
  })

  afterEach(() => {
    stopRateLimitMessaging()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    "session",
    "request",
    "expired",
    "replay",
    "midnight",
    "unreadable",
    "token-expired",
  ])(
    "binds a prepared click to one verified session through final authorization (%s)",
    async (scenario) => {
      const siteType = SITE_TYPES.SUB2API
      const requestId = "checkin-authorization"
      localStorage.setItem("auth_token", "original-session")
      const fetchMock = vi.fn(async () =>
        Response.json({ code: 0, data: { id: 7 } }),
      )
      vi.stubGlobal("fetch", fetchMock)
      document.body.innerHTML = '<button id="claim">Check in</button>'
      const click = vi.fn()
      document.querySelector("button")!.addEventListener("click", click)
      const identity = await new Promise((resolve) =>
        handleGetUserFromLocalStorage(
          {
            siteType,
            verifyIdentity: true,
            requireFreshIdentity: true,
            prepareForAction: requestId,
          },
          resolve,
        ),
      )
      expect(identity).toEqual({
        success: true,
        data: {
          userId: "7",
          identityVerified: true,
          preparedActionId: requestId,
        },
      })
      if (scenario === "session")
        localStorage.setItem("auth_token", "changed-session")
      if (scenario === "expired")
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000)
      if (scenario === "token-expired")
        localStorage.setItem("token_expires_at", String(Date.now() - 1))
      if (scenario === "unreadable")
        vi.spyOn(sub2ApiBrowserIdentity, "observe").mockImplementationOnce(
          () => {
            throw new Error("Session storage unavailable")
          },
        )
      const trigger = () =>
        new Promise((resolve) =>
          handleTriggerCheckinPageAction(
            {
              requestId:
                scenario === "request" ? "different-request" : requestId,
              siteType,
              expectedUserId: "7",
              usePreparedIdentity: true,
              dispatchDeadlineAt:
                Date.now() + (scenario === "midnight" ? 0 : 60_000),
              trigger: {
                kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
                selector: "#claim",
              },
            },
            resolve,
          ),
        )
      if (scenario === "replay") {
        expect(await trigger()).toMatchObject({ success: true, clicked: true })
      }
      const result = await trigger()
      expect(click).toHaveBeenCalledTimes(scenario === "replay" ? 1 : 0)
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(result).toMatchObject({
        success: false,
        reason: scenario === "midnight" ? "day_expired" : "identity_missing",
      })
    },
  )

  it("rechecks Cubence after an HttpOnly login switches with unchanged visible cookies", async () => {
    vi.stubGlobal("location", new URL("https://cubence.com/dashboard"))
    vi.spyOn(document, "cookie", "get").mockReturnValue("analytics=unchanged")
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: { id: 7, active: true } })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: { id: 8, active: true } })),
      )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.CUBENCE)).toMatchObject({
      success: true,
      data: { userId: "7", identityVerified: true },
    })
    expect(await verifyIdentity(SITE_TYPES.CUBENCE)).toMatchObject({
      success: true,
      data: { userId: "8", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("rechecks Dahl after an HttpOnly login switches with unchanged visible cookies", async () => {
    vi.stubGlobal("location", new URL("https://inference.dahl.global/account"))
    vi.spyOn(document, "cookie", "get").mockReturnValue("analytics=unchanged")
    const ids = [
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]
    const fetchMock = vi.fn()
    for (const userId of ids)
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ user: { user_id: userId, username: "sample" } }),
        ),
      )
    vi.stubGlobal("fetch", fetchMock)
    for (const userId of ids)
      expect(await verifyIdentity(SITE_TYPES.DAHL)).toMatchObject({
        success: true,
        data: { userId, identityVerified: true },
      })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("refuses Dahl identity verification when the account response has no valid UUID", async () => {
    vi.stubGlobal("location", new URL("https://inference.dahl.global/account"))
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ user: { user_id: "invalid" } })),
        ),
    )
    expect(await verifyIdentity(SITE_TYPES.DAHL)).toMatchObject({
      success: false,
    })
  })

  it("skips token verification when page storage access is denied", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage access denied", "SecurityError")
    })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({ success: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("leaves a Cookie login unconfirmed when visible cookies are inaccessible and the server rejects it", async () => {
    localStorage.setItem("user", JSON.stringify({ id: 2 }))
    vi.spyOn(document, "cookie", "get").mockImplementation(() => {
      throw new DOMException("Cookie access denied", "SecurityError")
    })
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem("user")).toBe(JSON.stringify({ id: 2 }))
  })

  it("does not copy a malformed session Cookie into an Authorization header", async () => {
    vi.stubGlobal("location", new URL("https://console.aihubmix.com/"))
    vi.spyOn(document, "cookie", "get").mockReturnValue("__session=%E0%A4%A")
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.AIHUBMIX)).toEqual({
      success: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(
      new Headers(atIndex(fetchMock.mock.calls, 0)[1].headers).has(
        "Authorization",
      ),
    ).toBe(false)
  })

  it.each([
    { reason: "missing expiry", token: `e30.${btoa("{}")}.signature` },
    { reason: "malformed payload", token: "e30.invalid%.signature" },
  ])(
    "checks a token with $reason remotely without changing it",
    async ({ token }) => {
      localStorage.setItem("auth_token", token)
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response("{}", { status: 401 }))
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(
        new Headers(atIndex(fetchMock.mock.calls, 0)[1].headers).get(
          "Authorization",
        ),
      ).toBe(`Bearer ${token}`)
      expect(localStorage.getItem("auth_token")).toBe(token)
    },
  )

  it("rejects an invalid provider endpoint without sending browser credentials", async () => {
    vi.spyOn(sub2ApiBrowserIdentity, "observe").mockReturnValue({
      sessionKey: "observed-session",
      verify: (read) => read({ url: "invalid endpoint" }),
    })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({ success: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("allows only one identity request when a provider attempts another read", async () => {
    vi.spyOn(sub2ApiBrowserIdentity, "observe").mockReturnValue({
      sessionKey: "observed-session",
      verify: async (read) => {
        const request = { url: `${location.origin}/api/v1/auth/me` }
        const body = await read(request)
        await read(request)
        return body?.id
      },
    })
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 2 })))
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(["observation", "verification"])(
    "isolates an unexpected provider %s failure from the browser session",
    async (phase) => {
      localStorage.setItem("auth_token", "unchanged-session")
      vi.spyOn(sub2ApiBrowserIdentity, "observe").mockImplementation(() => {
        if (phase === "observation")
          throw new Error("Provider observation failed")
        return {
          sessionKey: "observed-session",
          verify: async () => {
            throw new Error("Provider verification failed")
          },
        }
      })
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
        success: false,
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(localStorage.getItem("auth_token")).toBe("unchanged-session")
    },
  )

  it.each([null, "invalid origin", "ftp://site.example.com"])(
    "rejects a cooldown report for an invalid API origin: %s",
    async (origin) => {
      expect(
        await browser.runtime.sendMessage({
          action: RuntimeActionIds.AccountBrowserIdentityRecordRateLimit,
          origin,
          retryAfter: "120",
        }),
      ).toEqual({ success: false })
      expect(await browser.storage.session.get(null)).toEqual({})
      expect(await browser.storage.local.get(null)).toEqual({})
    },
  )

  it.each([null, { action: "another-feature:read" }])(
    "leaves unrelated runtime messages for their own listener: %j",
    async (message) => {
      const otherListener: Parameters<
        typeof browser.runtime.onMessage.addListener
      >[0] = (_request, _sender, sendResponse) => {
        sendResponse({ owner: "another-feature" })
        return true
      }
      browser.runtime.onMessage.addListener(otherListener)
      try {
        expect(await browser.runtime.sendMessage(message)).toEqual({
          owner: "another-feature",
        })
      } finally {
        browser.runtime.onMessage.removeListener(otherListener)
      }
    },
  )

  it("leaves the login unconfirmed without refreshing the website session", async () => {
    localStorage.setItem("user", JSON.stringify({ id: 2 }))
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(atIndex(fetchMock.mock.calls, 0)[1].method).toBe("GET")
  })

  it("reuses a verified browser token without repeating the identity request", async () => {
    localStorage.setItem("auth_token", "current-session-token")
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () => new Response(JSON.stringify({ code: 0, data: { id: 2 } })),
      )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      siteType: SITE_TYPES.SUB2API,
      key: "auth_token",
      initial: "old-token",
      next: "new-token",
    },
    {
      siteType: SITE_TYPES.VO_API_V2,
      key: "userStore",
      initial: JSON.stringify({ auth: { token: "old-token" } }),
      next: JSON.stringify({ auth: { token: "new-token" } }),
    },
  ])(
    "invalidates a verified $siteType identity on login change and logout",
    async (scenario) => {
      localStorage.setItem(scenario.key, scenario.initial)
      const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
        const isNewLogin = new Headers(options.headers)
          .get("Authorization")
          ?.includes("new-token")
        return new Response(
          JSON.stringify({
            code: 0,
            data: { id: isNewLogin ? "new-user" : "old-user" },
          }),
        )
      })
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(scenario.siteType)).toEqual({
        success: true,
        data: { userId: "old-user", identityVerified: true },
      })
      localStorage.setItem(scenario.key, scenario.next)
      expect(await verifyIdentity(scenario.siteType)).toEqual({
        success: true,
        data: { userId: "new-user", identityVerified: true },
      })
      localStorage.removeItem(scenario.key)
      expect(await verifyIdentity(scenario.siteType)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it("rechecks a cached Cookie identity when visible session cookies change", async () => {
    const cookie = vi
      .spyOn(document, "cookie", "get")
      .mockReturnValue("session=old")
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { id: "old-user" } }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { id: "new-user" } }),
        ),
      )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "old-user", identityVerified: true },
    })
    cookie.mockReturnValue("session=new")
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "new-user", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not reuse the previous document's verified identity after a same-URL reload", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { id: "old-user" } }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { id: "new-user" } }),
        ),
      )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "old-user", identityVerified: true },
    })
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "new-user", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("cancels an unfinished verification when a new browser session is observed", async () => {
    localStorage.setItem("auth_token", "old-token")
    const fetchMock = vi.fn((_url: string, options: RequestInit) =>
      new Headers(options.headers).get("Authorization") === "Bearer old-token"
        ? new Promise<Response>(() => {})
        : Promise.resolve(
            new Response(JSON.stringify({ code: 0, data: { id: "new-user" } })),
          ),
    )
    vi.stubGlobal("fetch", fetchMock)
    const oldIdentity = verifyIdentity(SITE_TYPES.SUB2API)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    localStorage.setItem("auth_token", "new-token")

    expect(await verifyIdentity(SITE_TYPES.SUB2API)).toEqual({
      success: true,
      data: { userId: "new-user", identityVerified: true },
    })
    expect(await oldIdentity).toEqual({ success: false })
    expect(atIndex(fetchMock.mock.calls, 0)[1].signal?.aborted).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    SITE_TYPES.SUB2API,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.AIHUBMIX,
    SITE_TYPES.OPENROUTER,
  ])(
    "skips the network when the current %s JWT has expired",
    async (siteType) => {
      const token = `header.${btoa(JSON.stringify({ exp: 1 }))}.signature`
      if (siteType === SITE_TYPES.SUB2API) {
        localStorage.setItem("auth_token", token)
        // A stale timestamp must not extend the JWT's own expiry.
        localStorage.setItem("token_expires_at", String(Date.now() + 60_000))
      } else if (siteType === SITE_TYPES.VO_API_V2) {
        localStorage.setItem("userStore", JSON.stringify({ auth: { token } }))
      } else {
        vi.stubGlobal(
          "location",
          new URL(
            siteType === SITE_TYPES.AIHUBMIX
              ? "https://console.aihubmix.com/statistics"
              : "https://openrouter.ai/settings",
          ),
        )
        vi.spyOn(document, "cookie", "get").mockReturnValue(
          `__session=${token}`,
        )
      }
      const fetchMock = vi.fn().mockResolvedValue(new Response("{}"))
      vi.stubGlobal("fetch", fetchMock)
      expect(await verifyIdentity(siteType)).toEqual({ success: false })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it.each([
    SITE_TYPES.ONE_API,
    SITE_TYPES.NEW_API,
    SITE_TYPES.MODELFLARE,
    SITE_TYPES.ANYROUTER,
    SITE_TYPES.VELOERA,
    SITE_TYPES.DONE_HUB,
    SITE_TYPES.ONE_HUB,
    SITE_TYPES.V_API,
    SITE_TYPES.VO_API,
    SITE_TYPES.SUPER_API,
    SITE_TYPES.RIX_API,
    SITE_TYPES.NEO_API,
    SITE_TYPES.WONG_GONGYI,
    SITE_TYPES.UNKNOWN,
  ])(
    "rechecks the Cookie session for %s without using a saved access token",
    async (siteType) => {
      localStorage.setItem(
        "user",
        JSON.stringify({ id: 1, access_token: "unrelated-account-token" }),
      )
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: { id: "current-user" },
          }),
        ),
      )
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(siteType)).toEqual({
        success: true,
        data: { userId: "current-user", identityVerified: true },
      })
      expect(fetchMock).toHaveBeenCalledWith(
        "https://site.example.com/api/user/self",
        expect.objectContaining({ credentials: "include", redirect: "error" }),
      )
      expect(
        new Headers(atIndex(fetchMock.mock.calls, 0)[1].headers).has(
          "Authorization",
        ),
      ).toBe(false)
    },
  )

  it("also verifies self-hosted sites served over HTTP", async () => {
    vi.stubGlobal("location", new URL("http://192.168.1.4:3000/dashboard"))
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: { id: 2 } })),
      )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      "http://192.168.1.4:3000/api/user/self",
      expect.anything(),
    )
  })

  it.each([SITE_TYPES.AIHUBMIX, SITE_TYPES.OPENROUTER])(
    "does not send platform identity requests from an unrelated %s origin",
    async (siteType) => {
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      expect(await verifyIdentity(siteType)).toEqual({ success: false })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("rejects an identity request for a different page origin", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(
      await verifyIdentity(SITE_TYPES.NEW_API, "https://other.example.com"),
    ).toEqual({ success: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("discards a response after the page navigates to another origin", async () => {
    let resolveResponse!: (response: Response) => void
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveResponse = resolve
          }),
      ),
    )
    const pending = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.waitFor(() => expect(resolveResponse).toBeTypeOf("function"))
    vi.stubGlobal("location", new URL("https://other.example.com/dashboard"))
    resolveResponse(
      new Response(JSON.stringify({ success: true, data: { id: 1 } })),
    )
    expect(await pending).toEqual({ success: false })
  })

  it("verifies AIHubMix's Clerk login with the page session token instead of Cookie-only auth", async () => {
    vi.stubGlobal(
      "location",
      new URL("https://console.aihubmix.com/statistics"),
    )
    vi.spyOn(document, "cookie", "get").mockReturnValue(
      "__session=clerk-session-token; theme=dark",
    )
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      const authenticated =
        new Headers(options.headers).get("Authorization") ===
        "Bearer clerk-session-token"
      return new Response(
        JSON.stringify(
          authenticated
            ? {
                success: true,
                data: {
                  id: 10,
                  username: "stable-user",
                  display_name: "Display Name",
                },
              }
            : { success: false },
        ),
        { status: authenticated ? 200 : 401 },
      )
    })
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.AIHUBMIX)).toEqual({
      success: true,
      data: { userId: "stable-user", identityVerified: true },
    })
    expect(localStorage.length).toBe(0)
  })

  it.each([null, "1"])(
    "does not enumerate saved logins when the local user hint is %s",
    async (storedId) => {
      if (storedId)
        localStorage.setItem("user", JSON.stringify({ id: storedId }))
      const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
        // Legacy middleware compares this required header to the Cookie session.
        const matchesCookie =
          new Headers(options.headers).get("New-Api-User") === "2"
        return new Response(
          JSON.stringify(
            matchesCookie
              ? { success: true, data: { id: 2 } }
              : { success: false, message: "New-Api-User mismatch" },
          ),
          { status: matchesCookie ? 200 : 401 },
        )
      })
      vi.stubGlobal("fetch", fetchMock)

      expect(
        await verifyIdentity(SITE_TYPES.NEW_API, location.origin, ["1", "2"]),
      ).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(
        fetchMock.mock.calls.every(
          ([, options]) =>
            options.method === "GET" &&
            options.credentials === "include" &&
            !new Headers(options.headers).has("Authorization"),
        ),
      ).toBe(true)
    },
  )

  it.each([
    {
      siteType: SITE_TYPES.SUB2API,
      key: "auth_token",
      initial: "old-token",
      next: "new-token",
    },
    {
      siteType: SITE_TYPES.VO_API_V2,
      key: "userStore",
      initial: JSON.stringify({ auth: { token: "old-token" } }),
      next: JSON.stringify({ auth: { token: "new-token" } }),
    },
  ])(
    "discards a $siteType response when the page switched login during verification",
    async (scenario) => {
      localStorage.setItem(scenario.key, scenario.initial)
      let resolveResponse!: (response: Response) => void
      vi.stubGlobal(
        "fetch",
        vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              resolveResponse = resolve
            }),
        ),
      )

      const pending = verifyIdentity(scenario.siteType)
      await vi.waitFor(() => expect(resolveResponse).toBeTypeOf("function"))
      localStorage.setItem(scenario.key, scenario.next)
      resolveResponse(
        new Response(JSON.stringify({ code: 0, data: { id: "old-user" } })),
      )

      expect(await pending).toEqual({ success: false })
      expect(localStorage.getItem(scenario.key)).toBe(scenario.next)
    },
  )

  it("does not accept a response that completes after the verification deadline", async () => {
    vi.useFakeTimers()
    let resolveBody!: (body: unknown) => void
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        new Promise((resolve) => {
          resolveBody = resolve
        }),
    })
    vi.stubGlobal("fetch", fetchMock)
    const pending = verifyIdentity(SITE_TYPES.ONE_API)

    await vi.advanceTimersByTimeAsync(5001)
    expect(atIndex(fetchMock.mock.calls, 0)[1].signal?.aborted).toBe(true)
    resolveBody({ success: true, data: { id: "old-user" } })

    expect(await pending).toEqual({ success: false })
  })

  it.each([
    {
      siteType: SITE_TYPES.V_API,
      storageKey: "user-storage",
      userHeader: "X-Api-User",
      stateFor: (id: number) => ({ state: { user: { id } } }),
    },
    {
      siteType: SITE_TYPES.APIYI,
      storageKey: "USER_STATE",
      userHeader: "New-Api-User",
      stateFor: (id: number) => ({ user: { id } }),
    },
  ])(
    "verifies the current $siteType dashboard hint and rechecks it after an account switch",
    async ({ siteType, storageKey, userHeader, stateFor }) => {
      localStorage.setItem("user", JSON.stringify({ id: 1 }))
      localStorage.setItem(storageKey, JSON.stringify(stateFor(2)))
      let serverUserId = 2
      const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
        const currentHint =
          new Headers(options.headers).get(userHeader) === String(serverUserId)
        return new Response(
          JSON.stringify(
            currentHint
              ? { success: true, data: { id: serverUserId } }
              : { success: false },
          ),
          { status: currentHint ? 200 : 403 },
        )
      })
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(siteType)).toEqual({
        success: true,
        data: { userId: "2", identityVerified: true },
      })

      serverUserId = 3
      localStorage.setItem(storageKey, JSON.stringify(stateFor(3)))
      expect(await verifyIdentity(siteType)).toEqual({
        success: true,
        data: { userId: "3", identityVerified: true },
      })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it("honors Retry-After despite changed Cookie evidence and saved account candidates", async () => {
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => now)
    const cookie = vi
      .spyOn(document, "cookie", "get")
      .mockReturnValue("session=unchanged; analytics=1")
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{}", {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
      )
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ success: true, data: { id: "2" } })),
      )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({ success: false })
    now += 5001
    cookie.mockReturnValue("session=unchanged; analytics=2")
    expect(
      await verifyIdentity(SITE_TYPES.NEW_API, location.origin, ["1", "2"]),
    ).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    now += 115_000
    expect(
      await verifyIdentity(SITE_TYPES.NEW_API, location.origin, ["1", "2"]),
    ).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    { retryAfter: "Tue, 08 Sep 2026 00:02:00 GMT", delay: 120_000 },
    { retryAfter: null, delay: 60_000 },
    { retryAfter: "not-a-date", delay: 60_000 },
    { retryAfter: "-1", delay: 60_000 },
    { retryAfter: "1.5", delay: 60_000 },
  ])(
    "uses HTTP dates or a conservative fallback for Retry-After: $retryAfter",
    async ({ retryAfter, delay }) => {
      let now = Date.UTC(2026, 8, 8)
      vi.spyOn(Date, "now").mockImplementation(() => now)
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response("{}", {
            status: 429,
            headers: retryAfter === null ? {} : { "Retry-After": retryAfter },
          }),
        )
        .mockImplementation(
          async () =>
            new Response(JSON.stringify({ success: true, data: { id: "2" } })),
        )
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: false,
      })
      now += 5001
      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)

      now += delay - 5000
      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: true,
        data: { userId: "2", identityVerified: true },
      })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it("preserves site cooldowns after page and background restarts without blocking other sites", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{}", {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
      )
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ success: true, data: { id: "2" } })),
      )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({ success: false })

    stopRateLimitMessaging()
    vi.resetModules()
    const restartedBackground =
      await import("~/services/accountBrowserSession/identityRateLimit")
    stopRateLimitMessaging =
      restartedBackground.setupAccountBrowserIdentityRateLimitMessaging()
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.stubGlobal("location", new URL("https://other.example.com/dashboard"))
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("shares AIHubMix cooldowns between the main site and console", async () => {
    vi.stubGlobal("location", new URL("https://aihubmix.com/"))
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", { status: 429, headers: { "Retry-After": "120" } }),
    )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.AIHUBMIX)).toEqual({
      success: false,
    })

    vi.stubGlobal("location", new URL("https://console.aihubmix.com/"))
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.AIHUBMIX)).toEqual({
      success: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("retains a cooldown across background restarts when session storage writes fail", async () => {
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => now)
    vi.spyOn(browser.storage.session, "set").mockRejectedValue(
      new Error("Session storage unavailable"),
    )
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", { status: 429, headers: { "Retry-After": "120" } }),
    )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })

    stopRateLimitMessaging()
    vi.resetModules()
    const restartedBackground =
      await import("~/services/accountBrowserSession/identityRateLimit")
    stopRateLimitMessaging =
      restartedBackground.setupAccountBrowserIdentityRateLimitMessaging()
    now += 5001
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("preserves both sites' cooldowns when session storage recovers and the local fallback is removed", async () => {
    const firstOrigin = location.origin
    const secondOrigin = "https://other.example.com"
    const cooldownKey = ACCOUNT_BROWSER_IDENTITY_STORAGE_KEYS.RATE_LIMITS
    vi.spyOn(browser.storage.session, "set").mockRejectedValueOnce(
      new Error("Session storage unavailable"),
    )
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
    )
    vi.stubGlobal("fetch", fetchMock)

    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect((await browser.storage.local.get(cooldownKey))[cooldownKey]).toEqual(
      { [firstOrigin]: expect.any(Number) },
    )
    vi.stubGlobal("location", new URL(`${secondOrigin}/dashboard`))
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(await browser.storage.local.get(cooldownKey)).toEqual({})

    stopRateLimitMessaging()
    stopRateLimitMessaging = setupAccountBrowserIdentityRateLimitMessaging()
    for (const origin of [firstOrigin, secondOrigin]) {
      vi.stubGlobal("location", new URL(`${origin}/dashboard`))
      vi.stubGlobal("document", document.implementation.createHTMLDocument())
      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: false,
      })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not let a second page's shorter Retry-After reduce an active cooldown", async () => {
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => now)
    const responses: ((response: Response) => void)[] = []
    const fetchMock = vi.fn(
      () => new Promise<Response>((resolve) => responses.push(resolve)),
    )
    vi.stubGlobal("fetch", fetchMock)
    const first = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    const second = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    atIndex(
      responses,
      0,
    )(new Response("{}", { status: 429, headers: { "Retry-After": "120" } }))
    atIndex(
      responses,
      1,
    )(new Response("{}", { status: 429, headers: { "Retry-After": "10" } }))
    expect(await Promise.all([first, second])).toEqual([
      { success: false },
      { success: false },
    ])

    now += 15_000
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true, data: { id: "2" } })),
    )
    now += 105_001
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("keeps a known cooldown shared while both storage writes fail", async () => {
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => now)
    vi.spyOn(browser.storage.session, "set").mockRejectedValue(
      new Error("Session write failed"),
    )
    vi.spyOn(browser.storage.local, "set").mockRejectedValue(
      new Error("Local write failed"),
    )
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", { status: 429, headers: { "Retry-After": "120" } }),
    )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    now += 5001
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(["session", "local"] as const)(
    "retains Retry-After when %s storage temporarily cannot be read while recording it",
    async (area) => {
      let now = Date.now()
      vi.spyOn(Date, "now").mockImplementation(() => now)
      vi.spyOn(browser.storage[area], "get")
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new Error("Temporary read failure"))
      const fetchMock = vi.fn(
        async () =>
          new Response("{}", {
            status: 429,
            headers: { "Retry-After": "120" },
          }),
      )
      vi.stubGlobal("fetch", fetchMock)
      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: false,
      })
      now += 5001
      vi.stubGlobal("document", document.implementation.createHTMLDocument())
      expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it("uses the same cooldown on browsers without session storage", async () => {
    vi.spyOn(browser.storage, "session", "get").mockReturnValue(
      undefined as never,
    )
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", { status: 429, headers: { "Retry-After": "120" } }),
    )
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    vi.stubGlobal("document", document.implementation.createHTMLDocument())
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(["login change", "logout", "navigation"])(
    "does not send a stale request after %s while waiting for the cooldown check",
    async (change) => {
      localStorage.setItem("auth_token", "old-token")
      let releaseGate!: (response: unknown) => void
      vi.spyOn(browser.runtime, "sendMessage").mockReturnValue(
        new Promise((resolve) => (releaseGate = resolve)),
      )
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      const pending = verifyIdentity(SITE_TYPES.SUB2API)
      if (change === "login change")
        localStorage.setItem("auth_token", "new-token")
      else if (change === "logout") localStorage.removeItem("auth_token")
      else vi.stubGlobal("location", new URL("https://other.example.com/"))
      releaseGate({ success: true, retryAt: 0 })

      expect(await pending).toEqual({ success: false })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("does not send a request when a cooldown reply arrives after the deadline", async () => {
    vi.useFakeTimers()
    let releaseGate!: (response: unknown) => void
    vi.spyOn(browser.runtime, "sendMessage").mockReturnValue(
      new Promise((resolve) => (releaseGate = resolve)),
    )
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const pending = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.advanceTimersByTimeAsync(5001)
    expect(await pending).toEqual({ success: false })
    releaseGate({ success: true, retryAt: 0 })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("skips a passive request when the shared cooldown cannot be checked", async () => {
    const sendMessage = vi
      .spyOn(browser.runtime, "sendMessage")
      .mockRejectedValue(new Error("Background unavailable"))
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.ONE_API)).toEqual({ success: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it.each([401, 403, 500])(
    "cools down passive checks after an inconclusive response: %s",
    async (status) => {
      let now = Date.now()
      vi.spyOn(Date, "now").mockImplementation(() => now)
      const fetchMock = vi.fn(async () => new Response("{}", { status }))
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({
        success: false,
      })
      expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      now += 5001
      expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({
        success: false,
      })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it("returns an unconfirmed login on network failure without trying auth recovery", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new Error("Network unavailable"))
    vi.stubGlobal("fetch", fetchMock)
    expect(await verifyIdentity(SITE_TYPES.NEW_API)).toEqual({ success: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(localStorage.length).toBe(0)
  })

  it("shares an in-flight check between extension views inspecting the same document", async () => {
    let resolveResponse!: (response: Response) => void
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve
        }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const first = verifyIdentity(SITE_TYPES.ONE_API)
    const second = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    resolveResponse(
      new Response(JSON.stringify({ success: true, data: { id: 2 } })),
    )
    expect(await Promise.all([first, second])).toEqual([
      { success: true, data: { userId: "2", identityVerified: true } },
      { success: true, data: { userId: "2", identityVerified: true } },
    ])
  })

  it("returns after the deadline even when the identity endpoint never responds", async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(
      (_url: string, _options: RequestInit) => new Promise<Response>(() => {}),
    )
    vi.stubGlobal("fetch", fetchMock)
    const pending = verifyIdentity(SITE_TYPES.ONE_API)
    await vi.advanceTimersByTimeAsync(5001)
    expect(await pending).toEqual({ success: false })
    expect(atIndex(fetchMock.mock.calls, 0)[1].signal?.aborted).toBe(true)
  })

  it("uses a unique saved identity as a legacy header hint without enumerating accounts", async () => {
    const fetchMock = vi.fn(
      async (_url: string, options: RequestInit) =>
        new Response(
          JSON.stringify(
            new Headers(options.headers).get("New-Api-User") === "2"
              ? { success: true, data: { id: 2 } }
              : { success: false },
          ),
        ),
    )
    vi.stubGlobal("fetch", fetchMock)
    expect(
      await verifyIdentity(SITE_TYPES.NEW_API, location.origin, ["2", "2"]),
    ).toEqual({
      success: true,
      data: { userId: "2", identityVerified: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    { status: 200, body: { success: false, data: { id: 1 } } },
    { status: 200, body: { success: true, data: { id: {} } } },
    { status: 200, body: [] },
    { status: 403, body: { success: true, data: { id: 1 } } },
    { status: 500, body: { success: true, data: { id: 1 } } },
  ])(
    "does not turn an unsuccessful or malformed response into a New API identity: $status/$body",
    async ({ status, body }) => {
      localStorage.setItem("user", JSON.stringify({ id: 1 }))
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify(body), { status }))
      vi.stubGlobal("fetch", fetchMock)
      expect(
        await verifyIdentity(SITE_TYPES.NEW_API, location.origin, ["1", "2"]),
      ).toEqual({ success: false })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it.each([SITE_TYPES.SUB2API, SITE_TYPES.VO_API_V2])(
    "does not trust a stale user object without a live %s browser token",
    async (siteType) => {
      localStorage.setItem("user", JSON.stringify({ id: 1 }))
      localStorage.setItem("auth_user", JSON.stringify({ id: 1 }))
      localStorage.setItem("userStore", "invalid-json")
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      expect(await verifyIdentity(siteType)).toEqual({ success: false })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it.each([
    {
      siteType: SITE_TYPES.NEW_API,
      pageUrl: "http://192.168.1.50:3000/dashboard",
      endpoint: "http://192.168.1.50:3000/api/user/self",
      stored: { user: JSON.stringify({ id: 1 }) },
      body: { success: true, data: { id: 2 } },
      userId: "2",
      authorization: undefined,
    },
    {
      siteType: SITE_TYPES.SUB2API,
      pageUrl: "http://localhost:3000/dashboard",
      endpoint: "http://localhost:3000/api/v1/auth/me",
      stored: { auth_token: "browser-session-token" },
      body: { code: 0, data: { id: 2 } },
      userId: "2",
      authorization: "Bearer browser-session-token",
    },
    {
      siteType: SITE_TYPES.SUB2API,
      pageUrl: "https://site.example.com/dashboard",
      endpoint: "https://site.example.com/api/v1/auth/me",
      stored: {
        auth_token: "browser-session-token",
        auth_user: JSON.stringify({ id: 1 }),
      },
      body: { code: 0, data: { id: 2, email: "current@example.com" } },
      userId: "2",
      authorization: "Bearer browser-session-token",
    },
    {
      siteType: SITE_TYPES.VO_API_V2,
      pageUrl: "https://site.example.com/dashboard",
      endpoint: "https://site.example.com/api/user/info",
      stored: {
        userStore: JSON.stringify({ auth: { token: "browser-session-token" } }),
      },
      body: { code: 0, data: { id: "new-user", username: "display-name" } },
      userId: "new-user",
      authorization: "browser-session-token",
    },
    {
      siteType: SITE_TYPES.AIHUBMIX,
      pageUrl: "https://console.aihubmix.com/statistics",
      endpoint: "https://aihubmix.com/call/usr/self",
      stored: {},
      body: {
        success: true,
        data: { id: 10, username: "stable-user", display_name: "Display Name" },
      },
      userId: "stable-user",
      authorization: undefined,
    },
    {
      siteType: SITE_TYPES.SHAREDCHAT,
      pageUrl: "https://new.sharedchat.cc/dashboard",
      endpoint: "https://new.sharedchat.cc/frontend-api/getme",
      stored: {},
      body: {
        code: 1,
        data: { id: "shared-user", userToken: "private-test-token" },
      },
      userId: "shared-user",
      authorization: undefined,
    },
    {
      siteType: SITE_TYPES.OPENROUTER,
      pageUrl: "https://openrouter.ai/workspaces/default/keys",
      endpoint: "https://openrouter.ai/api/frontend/v1/private/users/current",
      stored: {},
      body: {
        data: { clerk_user_id: "user_current", email: "current@example.com" },
      },
      userId: "user_current",
      authorization: undefined,
    },
  ])(
    "verifies $siteType using its own browser-session protocol at $pageUrl",
    async (scenario) => {
      vi.stubGlobal("location", new URL(scenario.pageUrl))
      for (const [key, value] of Object.entries(scenario.stored)) {
        localStorage.setItem(key, value)
      }
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(scenario.body), { status: 200 }),
        )
      vi.stubGlobal("fetch", fetchMock)

      expect(await verifyIdentity(scenario.siteType)).toEqual({
        success: true,
        data: { userId: scenario.userId, identityVerified: true },
      })
      expect(fetchMock).toHaveBeenCalledWith(
        scenario.endpoint,
        expect.objectContaining({
          method: "GET",
          credentials: "include",
          cache: "no-store",
          redirect: "error",
        }),
      )
      const headers = new Headers(atIndex(fetchMock.mock.calls, 0)[1].headers)
      expect(headers.get("Authorization")).toBe(scenario.authorization ?? null)

      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000)
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify(scenario.body), { status: 401 }),
      )
      expect(await verifyIdentity(scenario.siteType)).toEqual({
        success: false,
      })
    },
  )
})
