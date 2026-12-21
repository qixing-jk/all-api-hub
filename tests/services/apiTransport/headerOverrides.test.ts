import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  fetchWithHeaderOverrides,
  normalizeHeaderOverrides,
  sanitizeHeaderOverrideError,
} from "~/services/apiTransport/headerOverrides"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

describe("credential request header overrides", () => {
  const nativeFetch = vi.fn()

  beforeEach(() => {
    isolateWebLocks()
    vi.spyOn(browser.runtime, "getURL").mockReturnValue(
      "chrome-extension://extension-id/",
    )
    nativeFetch.mockReset().mockResolvedValue(new Response("ok"))
    vi.stubGlobal("fetch", nativeFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("redacts reflected header values from diagnostics", () => {
    expect(
      sanitizeHeaderOverrideError(new Error("invalid tenant-secret-value"), {
        "x-tenant": "tenant-secret-value",
        "x-client": "another-secret",
      }),
    ).toBe("invalid [REDACTED]")
  })

  it("normalizes header names and rejects browser-controlled or internal headers", () => {
    for (const malformed of ["x-client", 1, [], true]) {
      expect(() => normalizeHeaderOverrides(malformed)).toThrow()
    }
    expect(
      normalizeHeaderOverrides({
        " User-Agent ": " client/1 ",
        "X-Test": "yes",
      }),
    ).toEqual({
      "user-agent": "client/1",
      "x-test": "yes",
    })
    for (const headers of [
      { Host: "other.example" },
      { Cookie: "secret" },
      { "Sec-Fetch-Site": "none" },
      { "bad name": "value" },
      { "X-Test": "first\r\nsecond" },
      { "X-Test": "a", "x-test": "b" },
    ]) {
      expect(() => normalizeHeaderOverrides(headers)).toThrow()
    }
  })

  it("overrides headers case-insensitively and prevents redirect disclosure", async () => {
    await fetchWithHeaderOverrides(
      "https://api.example/v1/models",
      {
        headers: {
          Authorization: "Bearer original",
          Accept: "application/json",
        },
      },
      { authorization: "Bearer replacement", "x-client": "custom" },
    )
    const headers = new Headers(nativeFetch.mock.calls[0]![1].headers)
    expect(headers.get("authorization")).toBe("Bearer replacement")
    expect(headers.get("accept")).toBe("application/json")
    expect(headers.get("x-client")).toBe("custom")
    expect(nativeFetch.mock.calls[0]![1].redirect).toBe("error")
  })

  it("preserves normal fetch behavior without overrides", async () => {
    const options = { method: "GET" }
    await fetchWithHeaderOverrides("https://api.example/models", options)
    expect(nativeFetch).toHaveBeenCalledWith(
      "https://api.example/models",
      options,
    )
  })

  it("fails before dispatch when UA cannot be applied", async () => {
    vi.stubGlobal("chrome", {})
    await expect(
      fetchWithHeaderOverrides(
        "https://api.example/models",
        {},
        {
          "User-Agent": "client/1",
        },
      ),
    ).rejects.toThrow()
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  function installDnr() {
    const updateSessionRules = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("chrome", {
      runtime: { id: "extension-id" },
      permissions: { contains: vi.fn().mockResolvedValue(true) },
      declarativeNetRequest: {
        updateSessionRules,
        getSessionRules: vi.fn().mockResolvedValue([]),
      },
    })
    return updateSessionRules
  }

  it.each([
    "moz-extension://extension-id/",
    "safari-web-extension://extension-id/",
    "unknown-extension://extension-id/",
  ])(
    "preserves native Origin behavior for runtime %s even when DNR is exposed",
    async (runtimeUrl) => {
      const rules = installDnr()
      vi.mocked(browser.runtime.getURL).mockReturnValue(runtimeUrl)
      const options = {
        method: "POST",
        credentials: "include" as const,
        body: "{}",
      }
      await fetchWithHeaderOverrides(
        "http://console.test/api",
        options,
        undefined,
        { matchRequestOrigin: true },
      )
      expect(rules.mock.calls.some(([input]) => input.addRules)).toBe(false)
      expect(nativeFetch).toHaveBeenCalledWith(
        "http://console.test/api",
        options,
      )
    },
  )

  it("does not dispatch an Origin request when extension runtime detection fails", async () => {
    const rules = installDnr()
    vi.mocked(browser.runtime.getURL).mockImplementation(() => {
      throw new Error("Extension context invalidated")
    })
    const onDispatch = vi.fn()
    await expect(
      fetchWithHeaderOverrides(
        "http://console.test/api",
        { method: "POST" },
        undefined,
        { matchRequestOrigin: true, onDispatch },
      ),
    ).rejects.toThrow("Extension context invalidated")
    expect(onDispatch).not.toHaveBeenCalled()
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(rules).not.toHaveBeenCalled()
  })

  it("matches the request origin without replacing the browser Cookie session", async () => {
    const updateSessionRules = installDnr()
    const onDispatch = vi.fn()
    await fetchWithHeaderOverrides(
      "http://192.168.1.20:3430/api/provider/save?mode=new",
      { method: "POST", credentials: "include", body: "{}" },
      undefined,
      { matchRequestOrigin: true, onDispatch },
    )
    const rule = updateSessionRules.mock.calls.find(
      ([input]) => input.addRules,
    )?.[0].addRules[0]
    expect(rule?.action.requestHeaders).toEqual([
      { header: "origin", operation: "set", value: "http://192.168.1.20:3430" },
    ])
    expect(rule?.condition).toMatchObject({
      initiatorDomains: ["extension-id"],
      requestMethods: ["post"],
    })
    expect(
      new RegExp(rule.condition.regexFilter).test(
        "http://192.168.1.20:3430/api/provider/save?mode=new",
      ),
    ).toBe(true)
    expect(
      new RegExp(rule.condition.regexFilter).test(
        "http://192.168.1.20:3430/api/provider/save?mode=newer",
      ),
    ).toBe(false)
    expect(nativeFetch.mock.calls[0]![1]).toMatchObject({
      credentials: "include",
      redirect: "error",
      body: "{}",
    })
    expect(onDispatch).toHaveBeenCalledOnce()
    expect(updateSessionRules).toHaveBeenLastCalledWith({
      removeRuleIds: [rule.id],
    })
  })

  it("preserves a Request input's method, body and Cookie mode while matching Origin", async () => {
    const updateSessionRules = installDnr()
    const request = new Request("http://console.test/api/provider/save", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "relay" }),
    })
    await fetchWithHeaderOverrides(request, undefined, undefined, {
      matchRequestOrigin: true,
    })
    const rule = updateSessionRules.mock.calls.find(
      ([input]) => input.addRules,
    )?.[0].addRules[0]
    expect(rule.action.requestHeaders).toEqual([
      { header: "origin", operation: "set", value: "http://console.test" },
    ])
    expect(rule.condition.requestMethods).toEqual(["post"])
    const [input, init] = nativeFetch.mock.calls[0]!
    const dispatched = new Request(input, init)
    expect(dispatched.method).toBe("POST")
    expect(dispatched.credentials).toBe("include")
    expect(dispatched.redirect).toBe("error")
    expect(dispatched.headers.get("Content-Type")).toBe("application/json")
    await expect(dispatched.json()).resolves.toEqual({ id: "relay" })
    expect(updateSessionRules).toHaveBeenLastCalledWith({
      removeRuleIds: [rule.id],
    })
  })

  it.each([
    "data:text/plain,test",
    "file:///tmp/test",
    "chrome-extension://extension-id/page",
  ])(
    "rejects a non-HTTP request Origin policy before dispatch: %s",
    async (url) => {
      const updateSessionRules = installDnr()
      await expect(
        fetchWithHeaderOverrides(url, undefined, undefined, {
          matchRequestOrigin: true,
        }),
      ).rejects.toThrow()
      expect(updateSessionRules).not.toHaveBeenCalled()
      expect(nativeFetch).not.toHaveBeenCalled()
    },
  )

  it("does not let an ordinary request inherit a concurrent Origin rule", async () => {
    const updateSessionRules = installDnr()
    let activeOrigin: string | undefined
    updateSessionRules.mockImplementation(async ({ addRules }) => {
      activeOrigin = addRules?.[0].action.requestHeaders.find(
        (header: { header: string }) => header.header === "origin",
      )?.value
    })
    const sentOrigins: (string | undefined)[] = []
    let release!: (response: Response) => void
    nativeFetch.mockImplementation(() => {
      sentOrigins.push(activeOrigin)
      return sentOrigins.length === 1
        ? new Promise<Response>((resolve) => {
            release = resolve
          })
        : Promise.resolve(new Response("ok"))
    })
    const first = fetchWithHeaderOverrides(
      "http://first.test/api",
      { method: "POST" },
      undefined,
      { matchRequestOrigin: true },
    )
    await vi.waitFor(() => expect(nativeFetch).toHaveBeenCalledOnce())
    const ordinary = fetchWithHeaderOverrides("http://first.test/api", {
      method: "POST",
    })
    const second = fetchWithHeaderOverrides(
      "http://second.test/api",
      { method: "POST" },
      undefined,
      { matchRequestOrigin: true },
    )
    expect(sentOrigins).toEqual(["http://first.test"])
    release(new Response("ok"))
    await Promise.all([first, ordinary, second])
    expect(sentOrigins).toEqual([
      "http://first.test",
      undefined,
      "http://second.test",
    ])
  })

  it("finishes Origin rule cleanup after cancellation during installation without sending the request", async () => {
    const updateSessionRules = installDnr()
    let finishInstall!: () => void
    updateSessionRules.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishInstall = resolve
        }),
    )
    const controller = new AbortController()
    const onDispatch = vi.fn()
    const pending = fetchWithHeaderOverrides(
      "http://console.test/api",
      { method: "POST", signal: controller.signal },
      undefined,
      { matchRequestOrigin: true, onDispatch },
    )
    const rejected = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    })
    await vi.waitFor(() => expect(updateSessionRules).toHaveBeenCalledOnce())
    const ruleId = updateSessionRules.mock.calls[0]![0].addRules[0].id
    controller.abort()
    finishInstall()
    await rejected
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(onDispatch).not.toHaveBeenCalled()
    expect(updateSessionRules).toHaveBeenLastCalledWith({
      removeRuleIds: [ruleId],
    })
  })

  it("does not send an Origin-controlled request when its required browser capability is unavailable", async () => {
    vi.stubGlobal("chrome", {})
    const onDispatch = vi.fn()
    await expect(
      fetchWithHeaderOverrides(
        "http://console.test/api",
        { method: "POST" },
        undefined,
        { matchRequestOrigin: true, onDispatch },
      ),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it("refuses private requests if Firefox does not expose webRequest", async () => {
    vi.stubEnv("BROWSER", "firefox")
    vi.stubGlobal("browser", { runtime: browser.runtime })
    await expect(
      fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        undefined,
        undefined,
        {
          cookieSession: {
            origin: "https://console.example",
            cookieHeader: "session=private",
          },
        },
      ),
    ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it("removes the private Firefox listener when a Request fails during dispatch", async () => {
    vi.stubEnv("BROWSER", "firefox")
    const event = browser.webRequest.onBeforeSendHeaders
    const add = vi.spyOn(event, "addListener").mockImplementation(() => {})
    vi.spyOn(event, "hasListener").mockReturnValue(true)
    const remove = vi
      .spyOn(event, "removeListener")
      .mockImplementation(() => {})
    nativeFetch.mockRejectedValueOnce(new Error("offline"))
    await expect(
      fetchWithHeaderOverrides(
        new Request("https://console.example/api/keys"),
        undefined,
        undefined,
        {
          cookieSession: {
            origin: "https://console.example",
            cookieHeader: "session=private",
          },
        },
      ),
    ).rejects.toThrow("offline")
    expect(remove).toHaveBeenCalledWith(add.mock.calls[0]![0])
  })

  it("rejects Safari private Cookie requests without native permissions before changing rules or sending credentials", async () => {
    vi.stubEnv("BROWSER", "safari")
    const updateSessionRules = installDnr()
    await expect(
      fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        {},
        undefined,
        {
          cookieSession: {
            origin: "https://console.example",
            cookieHeader: "session=private",
          },
        },
      ),
    ).rejects.toMatchObject({
      code: "COOKIE_PERMISSION_REQUIRED",
      message: "messages:cookieTransport.permissionRequired",
    })
    expect(updateSessionRules).not.toHaveBeenCalled()
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it.each([
    { origin: "https://other.example", cookieHeader: "session=private" },
    { origin: "https://console.example", cookieHeader: " " },
    {
      origin: "https://console.example",
      cookieHeader: "session=private\r\nx-test: injected",
    },
  ])(
    "rejects invalid private Cookie scope before installing rules or dispatching: %j",
    async (cookieSession) => {
      const updateSessionRules = installDnr()
      const onDispatch = vi.fn()
      await expect(
        fetchWithHeaderOverrides(
          "https://console.example/api/keys",
          {},
          undefined,
          { cookieSession, onDispatch },
        ),
      ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
      expect(updateSessionRules).not.toHaveBeenCalled()
      expect(onDispatch).not.toHaveBeenCalled()
      expect(nativeFetch).not.toHaveBeenCalled()
    },
  )

  it("fails a private Cookie request without leaking native rule errors or dispatching when installation fails", async () => {
    const updateSessionRules = installDnr()
    updateSessionRules.mockRejectedValueOnce(
      new Error("invalid rule session=private"),
    )
    const onDispatch = vi.fn()
    await expect(
      fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        {},
        undefined,
        {
          cookieSession: {
            origin: "https://console.example",
            cookieHeader: "session=private",
          },
          onDispatch,
        },
      ),
    ).rejects.toMatchObject({
      code: "COOKIE_REQUEST_UNAVAILABLE",
      message: "messages:cookieTransport.requestUnavailable",
    })
    expect(onDispatch).not.toHaveBeenCalled()
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it.each([undefined, true])(
    "sends private Cookie credentials without using the browser session (Origin compatibility=%s)",
    async (matchRequestOrigin) => {
      const updateSessionRules = installDnr()
      const onDispatch = vi.fn()
      await fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        { method: "POST", credentials: "include" },
        undefined,
        {
          matchRequestOrigin,
          cookieSession: {
            cookieHeader: "session=account-A",
            origin: "https://console.example",
          },
          onDispatch,
        },
      )
      expect(nativeFetch.mock.calls[0]![1]).toMatchObject({
        credentials: "omit",
        redirect: "error",
      })
      const rule = updateSessionRules.mock.calls[0]![0].addRules[0]
      expect(rule.action.requestHeaders).toEqual(
        expect.arrayContaining([
          { header: "cookie", operation: "set", value: "session=account-A" },
          {
            header: "origin",
            operation: "set",
            value: "https://console.example",
          },
        ]),
      )
      expect(rule.condition.initiatorDomains).toEqual(["extension-id"])
      expect(rule.condition.requestMethods).toEqual(["post"])
      expect(onDispatch).toHaveBeenCalledOnce()
      expect(updateSessionRules.mock.invocationCallOrder[0]).toBeLessThan(
        onDispatch.mock.invocationCallOrder[0]!,
      )
    },
  )

  it("retires pending header rules even when an ordinary request sees no installed rule", async () => {
    const updateSessionRules = installDnr()
    await fetchWithHeaderOverrides("https://api.example/models")
    expect(nativeFetch).toHaveBeenCalledOnce()
    expect(updateSessionRules).toHaveBeenCalledExactlyOnceWith({
      removeRuleIds: [3_000_000],
    })
  })

  it("waits behind an interrupted owner's pending native rule update before an ordinary request", async () => {
    const updateSessionRules = installDnr()
    const api = (globalThis as any).chrome.declarativeNetRequest
    let finishInstall!: () => void
    let activeCookie: string | undefined
    const pendingInstall = new Promise<void>((resolve) => {
      finishInstall = () => {
        activeCookie = "account-A"
        resolve()
      }
    })
    // A rule query can observe no rule while the browser is still processing
    // a terminated owner's install. Updates share the browser's native queue.
    api.getSessionRules.mockResolvedValue([])
    updateSessionRules.mockImplementation(async () => {
      await pendingInstall
      activeCookie = undefined
    })
    nativeFetch.mockImplementation(() =>
      Promise.resolve(new Response(activeCookie ?? "browser-B")),
    )
    const request = fetchWithHeaderOverrides("https://console.example/api/keys")
    try {
      await vi.waitFor(() =>
        expect(
          api.getSessionRules.mock.calls.length +
            updateSessionRules.mock.calls.length,
        ).toBeGreaterThan(0),
      )
      expect(nativeFetch).not.toHaveBeenCalled()
    } finally {
      finishInstall()
    }
    expect(await (await request).text()).toBe("browser-B")
  })

  it("cleans only the orphaned UA rule before dispatching an ordinary request", async () => {
    const updateSessionRules = installDnr()
    const api = (globalThis as any).chrome.declarativeNetRequest
    api.getSessionRules.mockResolvedValue([
      { id: 1_000_001 },
      { id: 3_000_000 },
    ])
    await fetchWithHeaderOverrides("https://api.example/models")
    expect(updateSessionRules).toHaveBeenCalledExactlyOnceWith({
      removeRuleIds: [3_000_000],
    })
    expect(updateSessionRules.mock.invocationCallOrder[0]).toBeLessThan(
      nativeFetch.mock.invocationCallOrder[0]!,
    )
  })
  it("does not expose ordinary requests to an orphaned UA when rule removal fails", async () => {
    const updateSessionRules = installDnr()
    const api = (globalThis as any).chrome.declarativeNetRequest
    const error = new Error("Rule API unavailable")
    api.getSessionRules.mockResolvedValue([{ id: 3_000_000 }])
    updateSessionRules.mockRejectedValue(error)
    await expect(
      fetchWithHeaderOverrides("https://api.example/models"),
    ).rejects.toBe(error)
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it("does not inherit an orphaned private Cookie when permission inspection fails", async () => {
    const updateSessionRules = installDnr()
    const api = (globalThis as any).chrome
    api.permissions.contains
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error("Permission inspection unavailable"))
    let activeCookie: string | undefined
    let failFirstCleanup = true
    updateSessionRules.mockImplementation(async (update) => {
      if (update.addRules) {
        activeCookie = update.addRules[0].action.requestHeaders.find(
          (header: { header: string }) => header.header === "cookie",
        ).value
      } else if (failFirstCleanup) {
        failFirstCleanup = false
        throw new Error("Cleanup unavailable")
      } else {
        activeCookie = undefined
      }
    })
    nativeFetch.mockImplementation(() =>
      Promise.resolve(new Response(activeCookie ?? "browser-B")),
    )
    const url = "https://console.example/api/keys"
    await fetchWithHeaderOverrides(url, undefined, undefined, {
      cookieSession: {
        origin: "https://console.example",
        cookieHeader: "session=account-A",
      },
    })

    const response = await fetchWithHeaderOverrides(url)
    expect(await response.text()).toBe("browser-B")
  })

  it("does not dispatch when permission inspection and residual rule cleanup both fail", async () => {
    const updateSessionRules = installDnr()
    const api = (globalThis as any).chrome
    api.permissions.contains.mockRejectedValue(
      new Error("Permission inspection unavailable"),
    )
    const cleanupError = new Error("Cleanup unavailable")
    updateSessionRules.mockRejectedValue(cleanupError)
    const onDispatch = vi.fn()
    await expect(
      fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        undefined,
        undefined,
        { onDispatch },
      ),
    ).rejects.toBe(cleanupError)
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it("preserves ordinary requests when the header permission is explicitly absent", async () => {
    const updateSessionRules = installDnr()
    ;(globalThis as any).chrome.permissions.contains.mockResolvedValue(false)
    await fetchWithHeaderOverrides("https://api.example/models")
    expect(nativeFetch).toHaveBeenCalledOnce()
    expect(updateSessionRules).not.toHaveBeenCalled()
  })

  it("preserves the private Cookie permission error when inspection fails", async () => {
    const updateSessionRules = installDnr()
    ;(globalThis as any).chrome.permissions.contains.mockRejectedValue(
      new Error("Permission inspection unavailable"),
    )
    await expect(
      fetchWithHeaderOverrides(
        "https://console.example/api/keys",
        undefined,
        undefined,
        {
          cookieSession: {
            origin: "https://console.example",
            cookieHeader: "session=account-A",
          },
        },
      ),
    ).rejects.toMatchObject({ code: "COOKIE_PERMISSION_REQUIRED" })
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(updateSessionRules).not.toHaveBeenCalled()
  })

  it("scopes UA to this extension and URL and removes the rule after failure", async () => {
    const updateSessionRules = installDnr()
    nativeFetch.mockRejectedValueOnce(new Error("offline"))
    await expect(
      fetchWithHeaderOverrides(
        "https://api.example/models?limit=1",
        {},
        { "user-agent": "client/1" },
      ),
    ).rejects.toThrow("offline")
    const rule = updateSessionRules.mock.calls[0]![0].addRules[0]
    expect(rule.condition.initiatorDomains).toEqual(["extension-id"])
    expect(
      new RegExp(rule.condition.regexFilter).test(
        "https://api.example/models?limit=1",
      ),
    ).toBe(true)
    expect(
      new RegExp(rule.condition.regexFilter).test(
        "https://api.example/models?limit=10",
      ),
    ).toBe(false)
    expect(rule.action.requestHeaders).toEqual([
      { header: "user-agent", operation: "set", value: "client/1" },
    ])
    expect(updateSessionRules).toHaveBeenLastCalledWith({
      removeRuleIds: [rule.id],
    })
  })

  it("prevents ordinary and differently configured requests from inheriting an active UA", async () => {
    const updateSessionRules = installDnr()
    let release!: (response: Response) => void
    nativeFetch.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    )
    const first = fetchWithHeaderOverrides(
      "https://api.example/models",
      {},
      { "user-agent": "first" },
    )
    await vi.waitFor(() => expect(nativeFetch).toHaveBeenCalledOnce())
    const ordinary = fetchWithHeaderOverrides("https://api.example/models")
    const second = fetchWithHeaderOverrides(
      "https://api.example/models",
      {},
      { "user-agent": "second" },
    )
    expect(nativeFetch).toHaveBeenCalledOnce()
    release(new Response("first"))
    await Promise.all([first, ordinary, second])
    expect(nativeFetch).toHaveBeenCalledTimes(3)
    const rules = updateSessionRules.mock.calls
      .filter(([input]) => input.addRules)
      .map(([input]) => input.addRules[0])
    expect(rules.map((rule) => rule.action.requestHeaders[0].value)).toEqual([
      "first",
      "second",
    ])
  })

  it("does not install a rule or dispatch a pre-aborted UA request", async () => {
    const updateSessionRules = installDnr()
    const controller = new AbortController()
    controller.abort()
    await expect(
      fetchWithHeaderOverrides(
        "https://api.example/models",
        { signal: controller.signal },
        { "user-agent": "client" },
      ),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(updateSessionRules).not.toHaveBeenCalled()
  })

  it("does not dispatch when rule installation fails", async () => {
    const updateSessionRules = installDnr()
    updateSessionRules.mockRejectedValueOnce(
      new Error("missing host permission"),
    )
    await expect(
      fetchWithHeaderOverrides(
        "https://api.example/models",
        {},
        { "user-agent": "client" },
      ),
    ).rejects.toThrow("userAgentPermission")
    expect(nativeFetch).not.toHaveBeenCalled()
  })
  it.each([false, true])(
    "preserves the fetch outcome if UA rule cleanup fails (fetch failure=%s)",
    async (failure) => {
      const updateSessionRules = installDnr()
      updateSessionRules
        .mockReset()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("cleanup unavailable"))
      const response = new Response("ok")
      const fetchError = new Error("upstream unavailable")
      if (failure) nativeFetch.mockRejectedValueOnce(fetchError)
      else nativeFetch.mockResolvedValueOnce(response)
      const request = fetchWithHeaderOverrides(
        "https://api.example/models",
        {},
        { "user-agent": "client/1" },
      )
      if (failure) await expect(request).rejects.toBe(fetchError)
      else await expect(request).resolves.toBe(response)
    },
  )
})
