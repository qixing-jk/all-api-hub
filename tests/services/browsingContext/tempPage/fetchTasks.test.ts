import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { executeAuthorizedTempContextTask } from "~/services/browsingContext/tempPage/taskDispatch"
import {
  PROTECTION_BYPASS_SURFACES,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import * as cookieHelper from "~/utils/browser/cookieHelper"
import * as dnr from "~/utils/browser/dnrCookieInjector"
import * as protectionBypass from "~/utils/browser/protectionBypass"
import { createDeferred } from "~~/tests/test-utils/deferred"

const authorizeAtAcquire = async () => {
  throw new Error("Authorization is handled by the stubbed acquisition")
}

it.each([
  ["/api/points/keys", "/api/dist/site/info"],
  ["/api/points/key-secret", "/api/dist/site/info"],
  ["/api/points/key-status", "/api/dist/site/info"],
  ["/api/points/check-in", ""],
])(
  "uses a lightweight document only for Qulink points key actions (%s)",
  async (path, page) => {
    const origin = "https://qulink.cyou"
    const acquire = vi
      .spyOn(tempWindowBackgroundRuntime, "acquire")
      .mockRejectedValue(new Error("Stopped before opening a page"))
    try {
      await executeAuthorizedTempContextTask(
        {
          kind: TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
          params: {
            siteType: SITE_TYPES.QULINK,
            originUrl: origin,
            fetchUrl: origin + path,
            fetchOptions: { method: "POST" },
            authType: AuthTypeEnum.Cookie,
          },
        },
        PROTECTION_BYPASS_SURFACES.Options,
        authorizeAtAcquire,
        vi.fn(),
      )
      expect(acquire.mock.calls[0]?.[0]).toBe(origin + page)
    } finally {
      acquire.mockRestore()
    }
  },
)

it("opens a temporary bearer request in its pinned browser cookie store", async () => {
  const acquire = vi
    .spyOn(tempWindowBackgroundRuntime, "acquire")
    .mockRejectedValue(new Error("Fixture stopped before opening a page"))
  const origin = "https://sub2api.example"
  try {
    await executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          siteType: SITE_TYPES.SUB2API,
          originUrl: origin,
          fetchUrl: `${origin}/api/v1/auth/me`,
          requestId: "browser-context-request",
          authType: AuthTypeEnum.AccessToken,
          cookieStoreId: "firefox-container-2",
        },
      },
      PROTECTION_BYPASS_SURFACES.Background,
      authorizeAtAcquire,
      vi.fn(),
    )
    expect(acquire).toHaveBeenCalledExactlyOnceWith(
      origin,
      "browser-context-request",
      false,
      { incognito: false, cookieStoreId: "firefox-container-2" },
      authorizeAtAcquire,
    )
  } finally {
    acquire.mockRestore()
  }
})

it.each([
  TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch,
  TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
])(
  "uses one Cubence store for the page and saved Cookie in %s",
  async (kind) => {
    const origin = "https://cubence.com"
    const cookieStoreId = "firefox-container-2"
    const acquire = vi
      .spyOn(tempWindowBackgroundRuntime, "acquire")
      .mockResolvedValue({
        tabId: 14,
      } as Awaited<ReturnType<typeof tempWindowBackgroundRuntime.acquire>>)
    const prepare = vi
      .spyOn(tempWindowBackgroundRuntime, "prepareFetchOptions")
      .mockRejectedValue(new Error("Fixture stopped before dispatch"))
    vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(
      undefined,
    )
    try {
      await executeAuthorizedTempContextTask(
        {
          kind,
          params: {
            siteType: SITE_TYPES.CUBENCE,
            originUrl: origin,
            fetchUrl: origin + "/api/v1/auth/me",
            requestId: "cubence-profile",
            authType: AuthTypeEnum.Cookie,
            cookieAuthSessionCookie: "token=saved",
            cookieStoreId,
          },
        },
        PROTECTION_BYPASS_SURFACES.Background,
        authorizeAtAcquire,
        vi.fn(),
      )
      expect(acquire).toHaveBeenCalledExactlyOnceWith(
        origin,
        "cubence-profile",
        false,
        { incognito: false, cookieStoreId },
        authorizeAtAcquire,
      )
      expect(prepare).toHaveBeenCalledWith(
        expect.objectContaining({
          tabId: 14,
          cookieStoreId,
          cookieAuthSessionCookie: "token=saved",
        }),
      )
    } finally {
      vi.restoreAllMocks()
    }
  },
)

it("keeps the console login separate from browser cookies on a Turnstile replay", async () => {
  const origin = "https://cubence.com"
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 14,
    navigate: vi.fn(),
  } as unknown as Awaited<
    ReturnType<typeof tempWindowBackgroundRuntime.acquire>
  >)
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  vi.spyOn(protectionBypass, "isProtectionBypassFirefoxEnv").mockReturnValue(
    false,
  )
  vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
    "token=other; waf=fresh",
  )
  const inject = vi
    .spyOn(dnr, "applyTempWindowCookieRule")
    .mockResolvedValue(14)
  vi.spyOn(dnr, "removeTempWindowCookieRule").mockResolvedValue(true)
  vi.spyOn(browser.tabs, "sendMessage")
    .mockResolvedValueOnce({ success: true, token: "fixture" })
    .mockResolvedValueOnce({ success: true })
  const respond = vi.fn()
  try {
    await executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.TurnstileFetch,
        params: {
          siteType: SITE_TYPES.CUBENCE,
          originUrl: origin,
          pageUrl: origin + "/console",
          fetchUrl: origin + "/api/check-in",
          authType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "session=saved",
        },
      },
      PROTECTION_BYPASS_SURFACES.Options,
      authorizeAtAcquire,
      respond,
    )
    expect(inject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        tabId: 14,
        cookieHeader: "waf=fresh; session=saved",
      }),
    )
    expect(respond).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
  } finally {
    vi.restoreAllMocks()
  }
})

it.each([
  [undefined, false],
  [SITE_TYPES.NEW_API, true],
] as const)(
  "forwards an account site type only when dialog ALTCHA capture receives one (%s)",
  async (siteType, expectedForwarded) => {
    const origin = "https://flowbee.top"
    vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
      tabId: 14,
      navigate: vi.fn(),
    } as unknown as Awaited<
      ReturnType<typeof tempWindowBackgroundRuntime.acquire>
    >)
    vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(
      undefined,
    )
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockResolvedValueOnce({
        success: true,
        status: "token_obtained",
        token: "fixture-proof",
      })
      .mockResolvedValueOnce({
        success: true,
        data: { success: true, message: "Check-in successful" },
      })
    const respond = vi.fn()

    try {
      await executeAuthorizedTempContextTask(
        {
          kind: TEMP_CONTEXT_TASK_KINDS.TurnstileFetch,
          params: {
            originUrl: origin,
            pageUrl: origin + "/invite",
            fetchUrl: origin + "/api/user/checkin",
            fetchOptions: { method: "POST", body: "{}" },
            authType: AuthTypeEnum.AccessToken,
            allowSignInCap: true,
            allowDialogAltcha: true,
            ...(siteType ? { siteType } : {}),
            turnstilePreTrigger: {
              kind: "checkinButton",
            },
          },
        },
        PROTECTION_BYPASS_SURFACES.Options,
        authorizeAtAcquire,
        respond,
      )

      const waitMessage = send.mock.calls[0]?.[1] as Record<string, unknown>
      expect(waitMessage).toMatchObject({
        action: "waitForTurnstileToken",
        allowDialogAltcha: true,
      })
      if (expectedForwarded) expect(waitMessage.siteType).toBe(siteType)
      else expect(waitMessage).not.toHaveProperty("siteType")
      expect(respond).toHaveBeenCalledWith(
        expect.objectContaining({ success: true }),
      )
    } finally {
      vi.restoreAllMocks()
    }
  },
)

it("holds Qulink cookie setup, dispatch and rule removal in one same-origin operation", async () => {
  const origin = "https://qulink.cyou"
  const events: string[] = []
  const firstDispatch = createDeferred<void>()
  const finishFirst = createDeferred<void>()
  const context = {
    tabId: 14,
    navigate: vi.fn(),
    inspect: async () => ({ url: origin + "/api/dist/site/info" }),
  }
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue(
    context as unknown as Awaited<
      ReturnType<typeof tempWindowBackgroundRuntime.acquire>
    >,
  )
  vi.spyOn(
    tempWindowBackgroundRuntime,
    "prepareFetchOptions",
  ).mockImplementation(async ({ cookieAuthSessionCookie }) => {
    events.push("setup " + cookieAuthSessionCookie)
    return { ruleIds: [14], effectiveFetchOptions: { method: "POST" } }
  })
  vi.spyOn(dnr, "removeTempWindowCookieRule").mockImplementation(async () => {
    events.push("cleanup")
    return true
  })
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(async () => {
    events.push("dispatch")
    firstDispatch.resolve()
    await finishFirst.promise
    return { success: true }
  })
  const run = (id: string) =>
    executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
        params: {
          accountId: id,
          requestId: id,
          siteType: SITE_TYPES.QULINK,
          originUrl: origin,
          fetchUrl: origin + "/api/points/key-secret",
          fetchOptions: { method: "POST" },
          authType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "session=" + id,
        },
      },
      PROTECTION_BYPASS_SURFACES.Options,
      authorizeAtAcquire,
      vi.fn(),
    )
  try {
    const first = run("first")
    await firstDispatch.promise
    const second = run("second")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual(["setup session=first", "dispatch"])
    finishFirst.resolve()
    await Promise.all([first, second])
    expect(events).toEqual([
      "setup session=first",
      "dispatch",
      "cleanup",
      "setup session=second",
      "dispatch",
      "cleanup",
    ])
  } finally {
    finishFirst.resolve()
    vi.restoreAllMocks()
  }
})

it("cleans up a saved session before a challenged Bearer read reuses the tab", async () => {
  const origin = "https://new-api.example"
  const clearance = "acw_sc__v2=" + "a".repeat(40)
  const events: string[] = []
  const dispatched = createDeferred<void>()
  const finish = createDeferred<void>()
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 14,
  } as Awaited<ReturnType<typeof tempWindowBackgroundRuntime.acquire>>)
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  vi.spyOn(browser.runtime, "getURL").mockReturnValue(
    "chrome-extension://example/",
  )
  vi.spyOn(browser.scripting, "executeScript").mockResolvedValue([
    { frameId: 0, result: clearance },
  ])
  vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue("")
  vi.spyOn(dnr, "applyTempWindowCookieRule").mockImplementation(
    async ({ cookieHeader }) => {
      events.push(cookieHeader)
      return 14
    },
  )
  vi.spyOn(dnr, "removeTempWindowCookieRule").mockImplementation(async () => {
    events.push("cleanup")
    return true
  })
  const send = vi
    .spyOn(browser.tabs, "sendMessage")
    .mockImplementation(async () => {
      events.push("dispatch")
      dispatched.resolve()
      await finish.promise
      return { success: true }
    })
  const run = (bearer: boolean) =>
    executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl: origin,
          fetchUrl: origin + "/api/user/self",
          ...(bearer
            ? {
                requestId: "draft",
                authType: AuthTypeEnum.AccessToken,
                scriptChallengeRead: true,
                fetchOptions: {
                  method: "GET",
                  credentials: "omit",
                  headers: { Authorization: "Bearer draft" },
                },
              }
            : {
                requestId: "saved",
                authType: AuthTypeEnum.Cookie,
                cookieAuthSessionCookie: "session=saved",
                fetchOptions: { method: "GET", credentials: "include" },
              }),
        },
      },
      PROTECTION_BYPASS_SURFACES.Options,
      authorizeAtAcquire,
      vi.fn(),
    )
  try {
    const first = run(false)
    await dispatched.promise
    const second = run(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual(["session=saved", "dispatch"])
    finish.resolve()
    await Promise.all([first, second])
    expect(events).toEqual([
      "session=saved",
      "dispatch",
      "cleanup",
      clearance,
      "dispatch",
      "cleanup",
    ])
    expect(send).toHaveBeenLastCalledWith(
      14,
      expect.objectContaining({
        scriptChallengeRead: true,
        fetchOptions: expect.objectContaining({
          credentials: "omit",
          headers: { Authorization: "Bearer draft" },
        }),
      }),
    )
  } finally {
    finish.resolve()
    vi.restoreAllMocks()
  }
})

it("binds Firefox script clearance to one marked Bearer read, even when MV2 omits the tab ID", async () => {
  const origin = "https://new-api.example:8443"
  const url = origin + "/api/token/1/key"
  const clearance = "acw_sc__v2=" + "b".repeat(40)
  const event = browser.webRequest.onBeforeSendHeaders
  const add = vi.spyOn(event, "addListener").mockImplementation(() => {})
  const remove = vi.spyOn(event, "removeListener").mockImplementation(() => {})
  vi.spyOn(event, "hasListener").mockReturnValue(true)
  vi.spyOn(protectionBypass, "isProtectionBypassFirefoxEnv").mockReturnValue(
    true,
  )
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 14,
  } as Awaited<ReturnType<typeof tempWindowBackgroundRuntime.acquire>>)
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  vi.spyOn(browser.scripting, "executeScript").mockResolvedValue([
    { frameId: 0, result: clearance },
  ])
  const ambient = vi.spyOn(cookieHelper, "getCookieHeaderForUrl")
  const respond = vi.fn()
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
    async (tabId, message) => {
      const intercept = add.mock.calls[0]![0]
      const headers = new Headers(message.fetchOptions.headers)
      expect(message.fetchOptions.credentials).toBe("omit")
      const details = {
        tabId,
        url,
        method: "POST",
        requestHeaders: [...headers].map(([name, value]) => ({ name, value })),
      } as browser.webRequest._OnBeforeSendHeadersDetails
      for (const other of [
        { tabId: 15 },
        { method: "GET" },
        { url: url.replace(":8443", "") },
        { requestHeaders: [{ name: "all-api-hub-request", value: "other" }] },
      ]) {
        expect(await intercept({ ...details, ...other })).toBeUndefined()
      }
      const result = await intercept({ ...details, tabId: -1 })
      return { success: true, data: result?.requestHeaders }
    },
  )
  try {
    await executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl: origin,
          fetchUrl: url,
          authType: AuthTypeEnum.AccessToken,
          scriptChallengeRead: true,
          fetchOptions: {
            method: "POST",
            credentials: "omit",
            headers: { Authorization: "Bearer selected" },
          },
        },
      },
      PROTECTION_BYPASS_SURFACES.Options,
      authorizeAtAcquire,
      respond,
    )
    expect(respond).toHaveBeenCalledWith({
      success: true,
      data: [
        { name: "authorization", value: "Bearer selected" },
        { name: "Cookie", value: clearance },
      ],
    })
    expect(ambient).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledExactlyOnceWith(add.mock.calls[0]![0])
  } finally {
    vi.restoreAllMocks()
  }
})

it("rechecks mutation admission after preparing the temporary browser context", async () => {
  const preparation = createDeferred<{
    ruleIds: number[]
    effectiveFetchOptions: RequestInit
  }>()
  const adapting = createDeferred<void>()
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 14,
  } as Awaited<ReturnType<typeof tempWindowBackgroundRuntime.acquire>>)
  vi.spyOn(
    tempWindowBackgroundRuntime,
    "prepareFetchOptions",
  ).mockImplementation(async () => {
    adapting.resolve()
    return await preparation.promise
  })
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  const send = vi
    .spyOn(browser.tabs, "sendMessage")
    .mockResolvedValue({ success: true, data: "submitted" })
  const sendResponse = vi.fn()
  const origin = "https://sub2api.example"
  let eligible = true
  try {
    const result = executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl: origin,
          fetchUrl: `${origin}/api/v1/user/checkin`,
          fetchOptions: { method: "POST" },
        },
      },
      PROTECTION_BYPASS_SURFACES.Background,
      authorizeAtAcquire,
      sendResponse,
      undefined,
      {
        beforeFetchDispatch: async () => {
          if (!eligible) throw new Error("Account removed")
        },
      },
    )
    await adapting.promise
    eligible = false
    preparation.resolve({
      ruleIds: [],
      effectiveFetchOptions: { method: "POST" },
    })
    await result
    expect(send).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    )
  } finally {
    vi.restoreAllMocks()
  }
})
