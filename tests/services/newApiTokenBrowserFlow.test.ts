import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { createNewApiTokenInteraction } from "~/services/apiService/newApiFamily/accessTokens/browser"
import * as client from "~/services/apiService/newApiFamily/accessTokens/client"
import {
  NEW_API_TOKEN_ACCESS_SCOPES as ACCESS_SCOPES,
  NEW_API_TOKEN_VERIFICATION_METHODS as METHODS,
  NEW_API_TOKEN_OPERATION_SCOPES as OPERATION_SCOPES,
  NEW_API_TOKEN_OAUTH_STAGES as STAGES,
  NEW_API_TOKEN_VERIFICATION_ERRORS as VERIFICATION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/protocol"
import { ApiError } from "~/services/apiTransport/errors"
import {
  ProtectionPageTimeoutError,
  TabLoadTimeoutError,
} from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { createDeferred } from "~~/tests/test-utils/deferred"

const tokenSite = "https://session-token.example"

beforeEach(() => {
  vi.spyOn(browser.runtime, "sendMessage").mockResolvedValue({
    success: true,
    tabIds: [],
  })
})

function mockOwningSiteTab() {
  const tokenTab = {
    id: 9,
    url: `${tokenSite}/profile`,
    incognito: false,
    windowId: 2,
    status: "complete",
  } as browser.tabs.Tab
  vi.spyOn(browser.tabs, "getCurrent").mockResolvedValue(tokenTab)
  vi.spyOn(browser.tabs, "query").mockResolvedValue([tokenTab])
  vi.spyOn(browser.tabs, "get").mockResolvedValue(tokenTab)
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    content_scripts: [{ matches: ["<all_urls>"], js: ["content.js"] }],
  } as browser._manifest.WebExtensionManifest)
  return tokenTab
}

it.each(["ready", "exhausted", "injection-failed"] as const)(
  "handles a missing website receiver when reinjection is %s",
  async (outcome) => {
    mockOwningSiteTab()
    const missing = new Error(
      "Could not establish connection. Receiving end does not exist.",
    )
    const inject = vi
      .spyOn(browser.scripting, "executeScript")
      .mockResolvedValue(
        outcome === "injection-failed" ? [] : [{ result: true, frameId: 0 }],
      )
    let preparations = 0
    vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
      async (_tabId, message) => {
        if (
          message.action !== RuntimeActionIds.ContentPrepareNewApiTokenSession
        )
          throw missing
        preparations++
        if (preparations < 3 || outcome !== "ready") throw missing
        return {
          success: true,
          data: {
            token: "session",
            sessionId: "sid",
            expiresAt: Date.now() / 1000 + 900,
            user: { id: 42 },
          },
        }
      },
    )
    const open = client.openNewApiAccessTokenCreation(tokenSite, "42")
    if (outcome === "ready") {
      const session = await open
      session.cancel()
    } else {
      await expect(open).rejects.toMatchObject({
        code: "TAB_RELOAD_REQUIRED",
        tabId: 9,
      })
    }
    expect(inject).toHaveBeenCalledOnce()
    expect(preparations).toBe(outcome === "injection-failed" ? 0 : 3)
  },
)

it("reinjects when a stale content listener closes the session probe without a reply", async () => {
  mockOwningSiteTab()
  const inject = vi
    .spyOn(browser.scripting, "executeScript")
    .mockResolvedValue([])
  vi.spyOn(browser.tabs, "sendMessage").mockRejectedValueOnce(
    new Error("The message port closed before a response was received."),
  )
  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, "42"),
  ).rejects.toMatchObject({
    code: "TAB_RELOAD_REQUIRED",
    tabId: 9,
  })
  expect(inject).toHaveBeenCalledOnce()
})

it.each(["probe", "prepare"] as const)(
  "preserves a non-receiver failure during the session %s",
  async (stage) => {
    mockOwningSiteTab()
    const denied = new Error("Missing host permission")
    const send = vi.spyOn(browser.tabs, "sendMessage")
    if (stage === "prepare") send.mockResolvedValueOnce({ success: true })
    send.mockRejectedValueOnce(denied)
    const inject = vi.spyOn(browser.scripting, "executeScript")
    await expect(
      client.openNewApiAccessTokenCreation(tokenSite, "42"),
    ).rejects.toBe(denied)
    expect(inject).not.toHaveBeenCalled()
  },
)

it("reports the resolved replacement before a raw setup failure", async () => {
  const tab = mockOwningSiteTab()
  const selected = vi.fn()
  const denied = new Error("Missing host permission")
  vi.spyOn(browser.tabs, "sendMessage").mockRejectedValueOnce(denied)
  await expect(
    client.openNewApiAccessTokenCreation(
      tokenSite,
      "42",
      { preferredTabId: 10 },
      selected,
    ),
  ).rejects.toBe(denied)
  expect(selected).toHaveBeenCalledExactlyOnceWith(tab.id, tab.cookieStoreId)
})

it.each(["empty cache", "no reply", "disconnected", "replacement"] as const)(
  "uses an interactive dashboard while its subresources are still loading (%s)",
  async (receiver) => {
    const tab = mockOwningSiteTab()
    tab.status = "loading"
    const inject = vi
      .spyOn(browser.scripting, "executeScript")
      .mockResolvedValue([{ result: true, frameId: 0 }])
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockImplementation(async (_tabId, message) => {
        if (receiver === "no reply" && !inject.mock.calls.length)
          return undefined
        if (receiver === "disconnected" && !inject.mock.calls.length)
          throw new Error(
            "Could not establish connection. Receiving end does not exist.",
          )
        if (
          message.action === RuntimeActionIds.ContentNewApiDashboardSessionAuth
        )
          return null
        if (message.action === RuntimeActionIds.ContentGetDocumentState)
          return { url: tab.url, readyState: "interactive", timeOrigin: 1 }
        return {
          success: true,
          passed: true,
          data: {
            token: "session",
            sessionId: "sid",
            expiresAt: Date.now() / 1000 + 900,
            user: { id: 42 },
          },
        }
      })
    const session = await client.openNewApiAccessTokenCreation(
      tokenSite,
      "42",
      { preferredTabId: receiver === "replacement" ? 10 : tab.id },
    )
    expect(send).toHaveBeenCalledWith(
      tab.id,
      expect.objectContaining({
        action: RuntimeActionIds.ContentCheckCapGuard,
      }),
    )
    expect(session.tabId).toBe(tab.id)
    expect(inject).toHaveBeenCalledTimes(
      receiver === "no reply" || receiver === "disconnected" ? 1 : 0,
    )
    const actions = send.mock.calls.map(([, message]) => message.action)
    expect(
      actions.indexOf(RuntimeActionIds.ContentPrepareNewApiTokenSession),
    ).toBeGreaterThan(actions.indexOf(RuntimeActionIds.ContentCheckCapGuard))
    expect(send).toHaveBeenCalledWith(
      tab.id,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
        reconnect: true,
        checkPage: true,
      }),
      { frameId: 0 },
    )
    session.cancel()
  },
)

it.each(["probe", "injection", "document"] as const)(
  "keeps one loading deadline when the receiver stalls during %s",
  async (stage) => {
    const tab = mockOwningSiteTab()
    tab.status = "loading"
    const started = createDeferred<void>()
    const release = createDeferred<void>()
    const documentRelease = createDeferred<void>()
    const inject = vi
      .spyOn(browser.scripting, "executeScript")
      .mockImplementation(async () => {
        started.resolve()
        await release.promise
        return [{ result: true, frameId: 0 }]
      })
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockImplementation(async (_id, message) => {
        if (
          message.action ===
            RuntimeActionIds.ContentNewApiDashboardSessionAuth &&
          stage === "probe"
        ) {
          started.resolve()
          await release.promise
        }
        if (
          stage === "document" &&
          message.action === RuntimeActionIds.ContentGetDocumentState
        )
          await documentRelease.promise
        return undefined
      })
    vi.useFakeTimers()
    try {
      const settled = vi.fn()
      const open = client
        .openNewApiAccessTokenCreation(tokenSite, "42")
        .then(settled, settled)
      await started.promise
      await vi.advanceTimersByTimeAsync(15_000)
      if (stage === "document") release.resolve()
      await vi.advanceTimersByTimeAsync(7_999)
      expect(settled).not.toHaveBeenCalled()
      if (stage === "document") {
        const reads = send.mock.calls.flatMap(([, message], index) =>
          message.action === RuntimeActionIds.ContentGetDocumentState
            ? [send.mock.settledResults[index]?.type]
            : [],
        )
        expect(reads).toEqual(["incomplete"])
      }
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "AUTH_SESSION_UNAVAILABLE",
          tabId: tab.id,
        }),
      )
      const messages = send.mock.calls.length
      release.resolve()
      documentRelease.resolve()
      await open
      await vi.advanceTimersByTimeAsync(1_000)
      expect(inject).toHaveBeenCalledTimes(stage === "probe" ? 0 : 1)
      expect(send).toHaveBeenCalledTimes(messages)
      expect(
        send.mock.calls.map(([, message]) => message.action),
      ).not.toContain(RuntimeActionIds.ContentPrepareNewApiTokenSession)
    } finally {
      release.resolve()
      documentRelease.resolve()
      vi.useRealTimers()
    }
  },
)

it.each([tokenSite, "https://different.example"])(
  "rechecks origin after a loading dashboard redirects to %s",
  async (origin) => {
    const tab = mockOwningSiteTab()
    const redirected = { ...tab, url: origin + "/account" }
    vi.mocked(browser.tabs.get)
      .mockResolvedValueOnce({ ...tab, status: "loading" })
      .mockResolvedValue(redirected)
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockImplementation(async (_id, message) => {
        if (message.action === RuntimeActionIds.ContentGetDocumentState)
          return { url: redirected.url, readyState: "complete", timeOrigin: 2 }
        return {
          success: true,
          passed: true,
          data: {
            token: "session",
            sessionId: "sid",
            expiresAt: Date.now() / 1000 + 900,
            user: { id: 42 },
          },
        }
      })
    const open = client.openNewApiAccessTokenCreation(tokenSite, "42")
    if (origin === tokenSite) {
      ;(await open).cancel()
      expect(send).toHaveBeenLastCalledWith(
        tab.id,
        expect.objectContaining({
          action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
          checkPage: true,
        }),
        { frameId: 0 },
      )
    } else {
      await expect(open).rejects.toThrow("SITE_TAB_ORIGIN_CHANGED")
      expect(
        send.mock.calls.map(([, message]) => message.action),
      ).not.toContain(RuntimeActionIds.ContentPrepareNewApiTokenSession)
    }
  },
)

it.each([
  ["https://other.example", 0, "AUTH_SESSION_UNAVAILABLE"],
  [tokenSite, 22_200, "SITE_CHALLENGE"],
] as const)(
  "uses the guard retry reply from %s after the first send at %i ms",
  async (replyOrigin, firstSend, code) => {
    const tab = mockOwningSiteTab()
    const loading = { ...tab, status: "loading" as const }
    const initial =
      replyOrigin === tokenSite ? "https://other.example" : tokenSite
    const snapshot = { ...tab, url: initial + "/guard" }
    const start = createDeferred<void>()
    const sends: number[] = []
    vi.useFakeTimers()
    try {
      const since = Date.now()
      const elapsed = () => Date.now() - since
      // The retry lands on a different document. Only the foreign challenge
      // redirects again, back to the still-parsing site before the next poll.
      const currentTab = () => {
        const delta = elapsed() - firstSend
        if (delta < 0) return loading
        if (delta < 400) return snapshot
        if (replyOrigin !== tokenSite && delta >= 650) return loading
        return { ...tab, url: replyOrigin + "/guard" }
      }
      vi.mocked(browser.tabs.get)
        .mockResolvedValueOnce(loading)
        .mockImplementation(async () => currentTab())
      const send = vi
        .spyOn(browser.tabs, "sendMessage")
        .mockImplementation(async (_id, message) => {
          if (message.action === RuntimeActionIds.ContentGetDocumentState) {
            start.resolve()
            const { url, status } = currentTab()
            return {
              url,
              readyState: status,
              timeOrigin: status === "loading" ? 1 : 2,
            }
          }
          if (message.action === RuntimeActionIds.ContentCheckCloudflareGuard) {
            sends.push(elapsed())
            if (sends.length === 1)
              throw new Error("Receiving end does not exist")
            return {
              success: true,
              passed: false,
              origin: message.includeOrigin ? replyOrigin : undefined,
            }
          }
          return { success: true, passed: true }
        })
      const settled = vi.fn()
      const open = client
        .openNewApiAccessTokenCreation(tokenSite, "42", {
          preferredTabId: tab.id,
        })
        .then(settled, settled)
      await start.promise
      await vi.advanceTimersByTimeAsync(22_999)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await open
      expect(sends).toEqual([firstSend, firstSend + 400])
      expect(settled).toHaveBeenCalledWith(
        expect.objectContaining({ code, tabId: tab.id }),
      )
      expect(send).toHaveBeenCalledWith(
        tab.id,
        expect.objectContaining({
          action: RuntimeActionIds.ContentCheckCloudflareGuard,
          includeOrigin: true,
        }),
      )
      expect(
        send.mock.calls.map(([, request]) => request.action),
      ).not.toContain(RuntimeActionIds.ContentPrepareNewApiTokenSession)
    } finally {
      vi.useRealTimers()
    }
  },
)

it("does not carry a foreign challenge back to a still-loading site at the deadline", async () => {
  const tab = mockOwningSiteTab()
  const foreign = "https://other.example/guard"
  const loading = { ...tab, status: "loading" as const }
  const observed = createDeferred<void>()
  vi.mocked(browser.tabs.get)
    .mockResolvedValueOnce(loading)
    .mockResolvedValue({ ...tab, url: foreign })
  const send = vi
    .spyOn(browser.tabs, "sendMessage")
    .mockImplementation(async (_id, message) => {
      if (message.action === RuntimeActionIds.ContentGetDocumentState)
        return { url: foreign, readyState: "complete", timeOrigin: 2 }
      if (message.action === RuntimeActionIds.ContentCheckCloudflareGuard) {
        observed.resolve()
        return { success: true, passed: false, origin: new URL(foreign).origin }
      }
      return { success: true, passed: true }
    })
  vi.useFakeTimers()
  try {
    const settled = vi.fn()
    const open = client
      .openNewApiAccessTokenCreation(tokenSite, "42", {
        preferredTabId: tab.id,
      })
      .then(settled, settled)
    await observed.promise
    await vi.advanceTimersByTimeAsync(1)
    vi.mocked(browser.tabs.get).mockResolvedValue(loading)
    send.mockResolvedValue({
      url: tab.url,
      readyState: "loading",
      timeOrigin: 3,
    })
    await vi.advanceTimersByTimeAsync(22_999)
    await open
    expect(settled).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "AUTH_SESSION_UNAVAILABLE",
        tabId: tab.id,
      }),
    )
  } finally {
    vi.useRealTimers()
  }
})

it("keeps the original tab and security guidance when the protection page times out", async () => {
  const tab = mockOwningSiteTab()
  tab.status = "loading"
  const adapter =
    await import("~/services/browsingContext/tempPage/browserAdapter")
  vi.spyOn(adapter, "waitForTabDocumentReady").mockRejectedValueOnce(
    new ProtectionPageTimeoutError(),
  )
  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, "42"),
  ).rejects.toMatchObject({
    code: "SITE_CHALLENGE",
    tabId: tab.id,
  })
})

it("needs an account identity before opening the site session", async () => {
  const open = vi.spyOn(browser.tabs, "create")
  const send = vi.spyOn(browser.tabs, "sendMessage")
  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, ""),
  ).rejects.toThrow("INVALID_TOKEN_CONTEXT")
  expect(open).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it("preserves unrelated tab loading failures without treating them as security checks", async () => {
  const tab = mockOwningSiteTab()
  tab.status = "loading"
  const adapter =
    await import("~/services/browsingContext/tempPage/browserAdapter")
  const closed = new Error("Tab closed")
  vi.spyOn(adapter, "waitForTabDocumentReady").mockRejectedValueOnce(closed)
  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, "42"),
  ).rejects.toBe(closed)
})

/** Start automatic recovery from an expired session, or a user-initiated connection. */
async function setupChallengeAttempt(
  mode: "recover" | "reconnect" | "new" | "reload",
) {
  const tab = mockOwningSiteTab()
  const send = vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
    success: true,
    data: {
      token: "session",
      sessionId: "sid",
      expiresAt: Date.now() / 1000 + 900,
      user: { id: 42 },
    },
  })
  const session =
    mode === "recover"
      ? await client.openNewApiAccessTokenCreation(tokenSite, "42")
      : undefined
  if (session)
    vi.spyOn(session.flow, "load").mockRejectedValueOnce(
      new ApiError("expired", 401, "/api/user/self"),
    )
  send.mockClear()
  const attempt = () =>
    session
      ? session.flow.create(
          { name: "All API Hub", scopes: ["profile:read"], expires_at: 0 },
          { method: "oauth", provider: "github" },
        )
      : mode === "reload"
        ? client.reloadNewApiTokenTab(tokenSite, 10)
        : client.openNewApiAccessTokenCreation(tokenSite, "42", {
            preferredTabId: tab.id,
          })
  return { tab, send, attempt, session }
}

it.each([
  ["recover", true, tokenSite],
  ["recover", false, tokenSite],
  ["reconnect", false, tokenSite],
  ["recover", true, "https://other.example"],
  ["reconnect", false, "https://other.example"],
  ["recover", true, "https://other.example", tokenSite],
  ["reconnect", true, tokenSite, "https://other.example"],
] as const)(
  "stops %s before preparation and checks the replying and current site (receiver present: %s, reply: %s, current: %s)",
  async (mode, receiverPresent, replyOrigin, current = replyOrigin) => {
    const { tab, send, attempt, session } = await setupChallengeAttempt(mode)
    const inject = vi
      .spyOn(browser.scripting, "executeScript")
      .mockResolvedValue([{ result: true, frameId: 0 }])
    send.mockImplementation(async (_id, message) => {
      if (!receiverPresent && !inject.mock.calls.length) {
        if (
          message.action === RuntimeActionIds.ContentNewApiDashboardSessionAuth
        )
          throw new Error(
            "Could not establish connection. Receiving end does not exist.",
          )
        return undefined
      }
      const blocked =
        message.action === RuntimeActionIds.ContentCheckCloudflareGuard
      if (blocked) tab.url = current + "/guard"
      return {
        success: true,
        passed: !blocked,
        origin: message.includeOrigin ? replyOrigin : undefined,
      }
    })
    await expect(attempt()).rejects.toMatchObject({
      code:
        replyOrigin === tokenSite && current === tokenSite
          ? "SITE_CHALLENGE"
          : "AUTH_SESSION_UNAVAILABLE",
      tabId: tab.id,
    })
    expect(inject).toHaveBeenCalledTimes(receiverPresent ? 0 : 1)
    const actions = send.mock.calls.map(([, message]) => message.action)
    expect(actions).not.toContain(
      RuntimeActionIds.ContentPrepareNewApiTokenSession,
    )
    expect(
      actions.indexOf(RuntimeActionIds.ContentCheckCloudflareGuard),
    ).toBeGreaterThan(
      actions.lastIndexOf(RuntimeActionIds.ContentNewApiDashboardSessionAuth),
    )
    session?.cancel()
  },
)

it.each(["recover", "reconnect", "new", "reload"] as const)(
  "does not attribute a protection timeout on another site to the original %s target",
  async (mode) => {
    const { tab, send, attempt, session } = await setupChallengeAttempt(mode)
    tab.status = "loading"
    const adapter =
      await import("~/services/browsingContext/tempPage/browserAdapter")
    const leaveSite = async () => {
      tab.url = "https://other.example/guard"
      throw new ProtectionPageTimeoutError()
    }
    if (mode === "new" || mode === "reload") {
      vi.mocked(browser.tabs.query).mockResolvedValue([])
      vi.spyOn(browser.tabs, "create").mockResolvedValue(tab)
      vi.spyOn(adapter, "waitForTabComplete").mockImplementationOnce(leaveSite)
    } else {
      vi.spyOn(adapter, "waitForTabDocumentReady").mockImplementationOnce(
        leaveSite,
      )
    }
    await expect(attempt()).rejects.toMatchObject({
      code:
        mode === "reload" ? "TAB_RELOAD_REQUIRED" : "AUTH_SESSION_UNAVAILABLE",
      tabId: tab.id,
    })
    expect(send).not.toHaveBeenCalled()
    session?.cancel()
  },
)

it.each([
  [
    "The message port closed before a response was received.",
    "TAB_RELOAD_REQUIRED",
  ],
  ["Missing host permission", "Missing host permission"],
])(
  "stops reconnect if the restored receiver fails its probe (%s)",
  async (message, expected) => {
    const tab = mockOwningSiteTab()
    vi.spyOn(browser.scripting, "executeScript").mockResolvedValue([
      { result: true, frameId: 0 },
    ])
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockRejectedValueOnce(
        new Error(
          "Could not establish connection. Receiving end does not exist.",
        ),
      )
      .mockRejectedValueOnce(new Error(message))
    await expect(
      client.openNewApiAccessTokenCreation(tokenSite, "42", {
        preferredTabId: tab.id,
      }),
    ).rejects.toThrow(expected)
    expect(send.mock.calls.map(([, request]) => request.action)).toEqual([
      RuntimeActionIds.ContentNewApiDashboardSessionAuth,
      RuntimeActionIds.ContentNewApiDashboardSessionAuth,
    ])
  },
)

function deferSiteTabLookup() {
  const tab = mockOwningSiteTab()
  const started = createDeferred<void>()
  const lookup = createDeferred<browser.tabs.Tab[]>()
  vi.mocked(browser.tabs.query).mockImplementationOnce(() => {
    started.resolve()
    return lookup.promise
  })
  const create = vi.spyOn(browser.tabs, "create").mockResolvedValue(tab)
  return { tab, create, started: started.promise, finish: lookup.resolve }
}

it.each(["setup", "reconnect", "refresh"] as const)(
  "does not open an active tab when a cancelled %s lookup returns no matches",
  async (action) => {
    const lookup = deferSiteTabLookup()
    const controller = new AbortController()
    const pending =
      action === "refresh"
        ? client.reloadNewApiTokenTab(
            tokenSite,
            10,
            undefined,
            controller.signal,
          )
        : client.openNewApiAccessTokenCreation(
            tokenSite,
            "42",
            action === "reconnect" ? { preferredTabId: 10 } : undefined,
            undefined,
            controller.signal,
          )

    await lookup.started
    controller.abort()
    lookup.finish([])
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(lookup.create).not.toHaveBeenCalled()
  },
)

it.each(["refresh", "Open Site"] as const)(
  "opens one active replacement when a pending %s lookup returns no matches",
  async (action) => {
    const lookup = deferSiteTabLookup()
    vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
      success: true,
      passed: true,
    })
    const { signal } = new AbortController()
    const pending =
      action === "refresh"
        ? client.reloadNewApiTokenTab(tokenSite, 10, undefined, signal)
        : client.focusNewApiTokenTab(tokenSite, 10, undefined, signal)

    await lookup.started
    lookup.finish([])
    await expect(pending).resolves.toBe(
      action === "refresh" ? lookup.tab.id : undefined,
    )
    expect(lookup.create).toHaveBeenCalledExactlyOnceWith({
      url: tokenSite,
      active: true,
      windowId: lookup.tab.windowId,
    })
  },
)

it.each([false, true])(
  "cancels pending session setup in the selected tab on return (reconnect=%s)",
  async (retry) => {
    const tab = mockOwningSiteTab()
    const controller = new AbortController()
    const preparing = createDeferred<string>()
    const pending = createDeferred<void>()
    const send = vi
      .spyOn(browser.tabs, "sendMessage")
      .mockImplementation(async (_, message) => {
        if (
          message.action === RuntimeActionIds.ContentPrepareNewApiTokenSession
        ) {
          preparing.resolve(message.requestId)
          await pending.promise
        }
        return { success: true, passed: true, origin: tokenSite }
      })
    const opening = client.openNewApiAccessTokenCreation(
      tokenSite,
      "42",
      retry ? { preferredTabId: tab.id } : undefined,
      undefined,
      controller.signal,
    )
    try {
      const id = await preparing.promise
      controller.abort()
      expect(id).toEqual(expect.any(String))
      await expect(opening).rejects.toMatchObject({ name: "AbortError" })
      expect(send).toHaveBeenCalledWith(
        tab.id,
        {
          action: RuntimeActionIds.ContentCancelNewApiTokenSession,
          expectedOrigin: tokenSite,
          requestId: id,
        },
        { frameId: 0 },
      )
    } finally {
      pending.resolve()
      await opening.catch(() => undefined)
    }
  },
)

it("cancels only the in-flight OAuth recovery in the original tab even when the receiver disappears", async () => {
  const tab = mockOwningSiteTab()
  const preparing = createDeferred<string>()
  const release = createDeferred<void>()
  const send = vi
    .spyOn(browser.tabs, "sendMessage")
    .mockImplementation(async (_id, message) => {
      if (message.action === RuntimeActionIds.ContentCancelNewApiTokenSession)
        throw new Error("Tab closed")
      if (
        message.action === RuntimeActionIds.ContentPrepareNewApiTokenSession &&
        message.requestId
      ) {
        preparing.resolve(message.requestId)
        await release.promise
      }
      return {
        success: true,
        data: {
          token: "session",
          sessionId: "sid",
          expiresAt: Date.now() / 1000 + 900,
          user: { id: 42 },
        },
      }
    })
  const session = await client.openNewApiAccessTokenCreation(tokenSite, "42")
  vi.spyOn(session.flow, "load").mockRejectedValueOnce(
    new ApiError("expired", 401, "/api/user/self"),
  )
  const creation = session.flow.create(
    { name: "All API Hub", scopes: ["profile:read"], expires_at: 0 },
    { method: "oauth", provider: "github" },
  )
  try {
    const requestId = await preparing.promise
    session.flow.cancelVerification()
    await expect(creation).rejects.toMatchObject({ name: "AbortError" })
    expect(send).toHaveBeenCalledWith(
      tab.id,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
        checkPage: true,
        requestId,
      }),
      { frameId: 0 },
    )
    expect(send).toHaveBeenCalledWith(
      tab.id,
      {
        action: RuntimeActionIds.ContentCancelNewApiTokenSession,
        expectedOrigin: tokenSite,
        requestId,
      },
      { frameId: 0 },
    )
  } finally {
    release.resolve()
    session.cancel()
  }
})

it("checks an already loaded protection page before the initial session refresh", async () => {
  const tab = mockOwningSiteTab()
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
    async (_, message) => {
      if (message.action !== RuntimeActionIds.ContentPrepareNewApiTokenSession)
        return null
      return {
        success: false,
        code: message.checkPage ? "SITE_CHALLENGE" : "SITE_LOGIN_REQUIRED",
      }
    },
  )

  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, "42"),
  ).rejects.toMatchObject({
    code: "SITE_CHALLENGE",
    tabId: tab.id,
  })
})

it("opens a session only after a newly created tab commits the requested origin", async () => {
  const tab = mockOwningSiteTab()
  vi.mocked(browser.tabs.query).mockResolvedValue([])
  const open = vi.spyOn(browser.tabs, "create").mockResolvedValue(tab)
  const send = vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
    success: true,
    passed: true,
    data: {
      token: "session",
      sessionId: "sid",
      expiresAt: Date.now() / 1000 + 900,
      user: { id: 42 },
    },
  })
  const session = await client.openNewApiAccessTokenCreation(tokenSite, "42")
  expect(open).toHaveBeenCalledExactlyOnceWith({
    url: tokenSite,
    active: true,
    windowId: tab.windowId,
  })
  expect(send).toHaveBeenLastCalledWith(
    tab.id,
    {
      action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
      expectedOrigin: tokenSite,
      expectedIdentity: "42",
      checkPage: true,
    },
    { frameId: 0 },
  )
  expect(send).toHaveBeenCalledWith(
    tab.id,
    expect.objectContaining({ action: RuntimeActionIds.ContentCheckCapGuard }),
  )
  session.cancel()
})

it("reads token creation capabilities with the session header inside the owning tab", async () => {
  const tab = mockOwningSiteTab()
  const reads: string[] = []
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
    async (tabId, message) => {
      if (message.action !== RuntimeActionIds.ContentPerformTempWindowFetch)
        return {
          success: true,
          data: {
            token: "transient",
            sessionId: "sid",
            expiresAt: Date.now() / 1000 + 900,
            user: { id: 42 },
          },
        }
      expect(tabId).toBe(tab.id)
      expect(
        new Headers(message.fetchOptions.headers).get("X-Auth-Session"),
      ).toBe("sid")
      const path = new URL(message.fetchUrl).pathname
      reads.push(path)
      const data =
        path === "/api/user/self"
          ? { id: 42 }
          : path.includes("catalog")
            ? {
                creation_uncertain: false,
                default_expiry_days: 7,
                max_tokens: 1,
                groups: [],
              }
            : {
                scope: OPERATION_SCOPES.GENERATE,
                methods: [],
                oauth_providers: [],
                password_encryption_enabled: false,
              }
      return { success: true, status: 200, data: { success: true, data } }
    },
  )
  const session = await client.openNewApiAccessTokenCreation(tokenSite, "42")
  try {
    expect((await session.flow.load()).catalog.max_tokens).toBe(1)
    expect(reads).toHaveLength(3)
  } finally {
    session.cancel()
  }
})

it.each(["restored", "still missing", "503", "state"] as const)(
  "recovers an unanswered read once before OAuth but never replays state (%s)",
  async (outcome) => {
    const tab = mockOwningSiteTab()
    let sessions = 0
    let reads = 0
    let states = 0
    vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
      async (id, message) => {
        expect(id).toBe(tab.id)
        if (
          message.action === RuntimeActionIds.ContentPrepareNewApiTokenSession
        ) {
          sessions++
          return {
            success: true,
            data: {
              token: "session",
              sessionId: "sid",
              user: { id: 42 },
              expiresAt: Date.now() / 1000 + 900,
            },
          }
        }
        if (message.action !== RuntimeActionIds.ContentPerformTempWindowFetch)
          return { success: true, passed: true, origin: tokenSite }

        const respond = (data: unknown) => ({
          success: true,
          status: 200,
          data: { success: true, data },
        })
        switch (new URL(message.fetchUrl).pathname) {
          case "/api/user/self":
            reads++
            if (outcome === "503") return { success: false, status: 503 }
            if (
              outcome === "still missing" ||
              (outcome === "restored" && reads === 1)
            )
              return undefined
            return respond({ id: 42 })
          case "/api/user/access_tokens/catalog":
            return respond({
              default_expiry_days: 10,
              max_tokens: 5,
              groups: [
                {
                  group: "user",
                  resources: [
                    {
                      resource: "profile",
                      label_key: "Profile",
                      actions: [{ action: "read", label_key: "Read" }],
                    },
                  ],
                },
              ],
            })
          case "/api/verify/methods":
            return respond({
              scope: OPERATION_SCOPES.GENERATE,
              methods: [{ method: METHODS.OAUTH, available: true }],
              oauth_providers: [{ slug: "github", name: "GitHub" }],
              password_encryption_enabled: false,
            })
          case "/api/status":
            return respond({})
          case "/api/oauth/state":
            states++
            return undefined
          default:
            throw new Error("Unexpected tab request")
        }
      },
    )
    const session = await client.openNewApiAccessTokenCreation(tokenSite, "42")
    try {
      const creation = session.flow.create(
        {
          name: "My draft",
          scopes: [ACCESS_SCOPES.PROFILE_READ],
          expires_at: 0,
        },
        { method: METHODS.OAUTH, provider: "github" },
      )
      if (outcome === "still missing")
        await expect(creation).rejects.toMatchObject({
          code: "TAB_RELOAD_REQUIRED",
        })
      else if (outcome === "503")
        await expect(creation).rejects.toMatchObject({ statusCode: 503 })
      else
        await expect(creation).rejects.toMatchObject({
          endpoint: "/api/oauth/state",
        })
      const retried = outcome === "restored" || outcome === "still missing"
      expect(sessions).toBe(retried ? 2 : 1)
      expect(reads).toBe(retried ? 2 : 1)
      expect(states).toBe(outcome === "restored" || outcome === "state" ? 1 : 0)
    } finally {
      session.cancel()
    }
  },
)

it("focuses the verified existing site tab when asked to restore the session", async () => {
  const tab = mockOwningSiteTab()
  const focus = vi.spyOn(browser.tabs, "update").mockResolvedValue(tab)
  await client.focusNewApiTokenTab(tokenSite, tab.id)
  expect(focus).toHaveBeenCalledExactlyOnceWith(tab.id, { active: true })
})

it.each([false, true])(
  "does not take focus after Open Site is cancelled during lookup (match=%s)",
  async (match) => {
    const lookup = deferSiteTabLookup()
    const focus = vi.spyOn(browser.windows, "update")
    const activate = vi
      .spyOn(browser.tabs, "update")
      .mockResolvedValue(lookup.tab)
    const controller = new AbortController()
    const pending = client.focusNewApiTokenTab(
      tokenSite,
      lookup.tab.id,
      undefined,
      controller.signal,
    )
    await lookup.started
    controller.abort()
    lookup.finish(match ? [lookup.tab] : [])
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(lookup.create).not.toHaveBeenCalled()
    expect(focus).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  },
)

it("does not activate a site tab if Open Site is cancelled while focusing its window", async () => {
  const tab = mockOwningSiteTab()
  const controller = new AbortController()
  vi.spyOn(browser.windows, "update").mockImplementationOnce(async () => {
    controller.abort()
    return { id: tab.windowId } as browser.windows.Window
  })
  const activate = vi.spyOn(browser.tabs, "update").mockResolvedValue(tab)
  const pending = client.focusNewApiTokenTab(
    tokenSite,
    tab.id,
    undefined,
    controller.signal,
  )
  await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  expect(activate).not.toHaveBeenCalled()
})

it.each([
  "ACCOUNT_IDENTITY_MISMATCH",
  "SCOPED_TOKEN_UNSUPPORTED",
  "AUTH_SESSION_UNAVAILABLE",
])("preserves the site tab's %s response", async (code) => {
  mockOwningSiteTab()
  vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
    success: false,
    code,
  })
  await expect(
    client.openNewApiAccessTokenCreation(tokenSite, "42"),
  ).rejects.toMatchObject({ code, tabId: 9 })
})

it.each([
  ["no reply", undefined, "AUTH_SESSION_UNAVAILABLE"],
  [
    "expired bundle",
    { token: "session", expiresAt: 1 },
    "AUTH_SESSION_UNAVAILABLE",
  ],
  ["non-finite deadline", { expiresAt: NaN }, "AUTH_SESSION_UNAVAILABLE"],
  ["missing session ID", { sessionId: "" }, "AUTH_SESSION_UNAVAILABLE"],
  ["missing account ID", { user: {} }, "AUTH_SESSION_UNAVAILABLE"],
  ["another account", { user: { id: 11 } }, "ACCOUNT_IDENTITY_MISMATCH"],
] as const)(
  "rejects a content session with %s",
  async (_case, change, code) => {
    mockOwningSiteTab()
    vi.spyOn(browser.tabs, "sendMessage")
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        change
          ? {
              success: true,
              data: {
                token: "session",
                expiresAt: Date.now() / 1000 + 1000,
                sessionId: "sid",
                user: { id: 42 },
                ...change,
              },
            }
          : undefined,
      )
    await expect(
      client.openNewApiAccessTokenCreation(tokenSite, "42"),
    ).rejects.toMatchObject({ code, tabId: 9 })
  },
)

it.each([
  [true, false],
  [true, true],
  [false, false],
  [false, true],
] as const)(
  "keeps the actual reload target (preferred matches=%s, challenge=%s)",
  async (preferredMatches, challenge) => {
    const siteTab = mockOwningSiteTab()
    const preferred = {
      ...siteTab,
      id: 10,
      url: preferredMatches ? tokenSite : "https://other.example",
    }
    vi.mocked(browser.tabs.query).mockResolvedValue(
      preferredMatches ? [siteTab, preferred] : [siteTab],
    )
    vi.mocked(browser.tabs.get).mockImplementation(async (id) =>
      id === 10 ? preferred : siteTab,
    )
    const reload = vi.spyOn(browser.tabs, "reload").mockResolvedValue()
    const watch = vi.spyOn(browser.tabs.onUpdated, "addListener")
    const { promise, resolve, reject } = createDeferred<void>()
    const adapter =
      await import("~/services/browsingContext/tempPage/browserAdapter")
    const wait = vi
      .spyOn(adapter, "waitForTabComplete")
      .mockReturnValueOnce(promise)
    let settled = false
    const target = preferredMatches ? 10 : 9
    const reloading = client
      .reloadNewApiTokenTab(tokenSite, 10)
      .then((tabId) => {
        settled = true
        return tabId
      })
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(reload).toHaveBeenCalledExactlyOnceWith(target)
    expect(settled).toBe(false)
    expect(wait).not.toHaveBeenCalled()
    watch.mock.lastCall![0](
      target,
      { status: "loading" },
      preferredMatches ? preferred : siteTab,
    )
    await vi.waitFor(() =>
      expect(wait).toHaveBeenCalledWith(target, { origin: tokenSite }),
    )
    if (challenge) {
      reject(new ProtectionPageTimeoutError())
      await expect(reloading).rejects.toMatchObject({
        code: "SITE_CHALLENGE",
        tabId: target,
      })
      return
    }
    resolve()
    await expect(reloading).resolves.toBe(target)
  },
)

it.each([
  [new ProtectionPageTimeoutError(), "SITE_CHALLENGE"],
  [new TabLoadTimeoutError(), "TAB_RELOAD_REQUIRED"],
  [new Error("Tab unavailable"), "TAB_RELOAD_REQUIRED"],
] as const)(
  "keeps the new tab when the preferred tab closed and its replacement reports %s",
  async (error, code) => {
    const tab = mockOwningSiteTab()
    vi.mocked(browser.tabs.query).mockResolvedValue([])
    vi.spyOn(browser.tabs, "create").mockResolvedValue(tab)
    const adapter =
      await import("~/services/browsingContext/tempPage/browserAdapter")
    vi.spyOn(adapter, "waitForTabComplete").mockRejectedValueOnce(error)
    await expect(
      client.reloadNewApiTokenTab(tokenSite, 10),
    ).rejects.toMatchObject({
      code,
      tabId: 9,
    })
  },
)

it.each([false, true])(
  "adopts only the owning partition session (sidepanel=%s)",
  async (sidepanel) => {
    const { openNewApiAccessTokenCreation } =
      await import("~/services/apiService/newApiFamily/accessTokens/client")
    const origin = "https://session-token.example"
    vi.spyOn(browser.tabs, "getCurrent").mockResolvedValue(
      sidepanel
        ? undefined
        : ({
            windowId: 2,
            incognito: false,
          } as browser.tabs.Tab),
    )
    vi.spyOn(browser.tabs, "query").mockImplementation(async (query) =>
      query.currentWindow
        ? [
            {
              id: 8,
              windowId: 2,
              incognito: true,
              cookieStoreId: "firefox-private",
            } as browser.tabs.Tab,
          ]
        : [
            {
              id: 10,
              windowId: 1,
              url: origin,
              incognito: false,
            } as browser.tabs.Tab,
            {
              id: 9,
              windowId: 2,
              url: origin,
              incognito: sidepanel,
              ...(sidepanel ? { cookieStoreId: "firefox-private" } : {}),
            } as browser.tabs.Tab,
          ],
    )
    vi.spyOn(browser.tabs, "get").mockResolvedValue({
      id: 9,
      windowId: 2,
      url: origin,
    } as browser.tabs.Tab)
    vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
      content_scripts: [{ matches: ["<all_urls>"], js: ["content.js"] }],
    } as browser._manifest.WebExtensionManifest)
    vi.spyOn(browser.scripting, "executeScript").mockResolvedValue([
      { result: true, frameId: 0 },
    ])
    vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
      success: true,
      data: {
        token: "transient",
        sessionId: "session",
        expiresAt: Date.now() / 1000 + 900,
        user: { id: 42 },
      },
    })
    const session = await openNewApiAccessTokenCreation(origin, "42")
    expect(session.flow).toBeDefined()
    expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        expectedOrigin: origin,
        expectedIdentity: "42",
      }),
      { frameId: 0 },
    )
    session.cancel()
  },
)

it.each([
  "success",
  "marker-retry",
  "marker-timeout",
  "focus-failed",
  "cancelled",
  "expired",
  "invalid",
  "state-expired",
  "state-without-token",
  "no-tab",
  "closed-tab",
  "navigation-failed",
  "aborted",
  "response-timeout",
] as const)("owned OAuth callback (%s)", async (outcome) => {
  const { verifyNewApiTokenOAuth } =
    await import("~/services/apiService/newApiFamily/accessTokens/oauthBrowser")
  const origin = "https://oauth-token.example"
  let statusReads = 0
  let exchanged = 0
  const acknowledge = vi.fn()
  let marker: { requestId: string } | undefined
  let installs = 0
  let listener:
    | ((
        message: unknown,
        sender: browser.runtime.MessageSender,
        sendResponse: (response?: unknown) => void,
      ) => unknown)
    | undefined
  const sourceTab = {
    id: 9,
    url: `${origin}/`,
    windowId: 2,
  } as browser.tabs.Tab
  const getTab = vi.spyOn(browser.tabs, "get").mockResolvedValue(sourceTab)
  const now = Date.now()
  if (outcome === "response-timeout")
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  if (outcome === "expired") {
    getTab.mockResolvedValueOnce(sourceTab).mockImplementationOnce(async () => {
      vi.spyOn(Date, "now").mockReturnValue(now + 301_000)
      return sourceTab
    })
  }
  const owned = {
    id: 10,
    url: `${origin}/`,
    status: "loading",
  } as browser.tabs.Tab
  vi.spyOn(browser.tabs, "create").mockResolvedValue(
    outcome === "no-tab" ? ({} as browser.tabs.Tab) : owned,
  )
  vi.spyOn(browser.tabs, "remove").mockResolvedValue()
  const abort = new AbortController()
  const navigated = createDeferred<void>()
  const approve = createDeferred<void>()
  const lateActivation = createDeferred<void>()
  let activations = 0
  let tabRemoved:
    ((id: number, info: browser.tabs._OnRemovedRemoveInfo) => void) | undefined
  vi.spyOn(browser.tabs.onRemoved, "addListener").mockImplementation(
    (callback) => {
      tabRemoved = callback
    },
  )
  vi.spyOn(browser.scripting, "executeScript").mockImplementation(
    async (details) => {
      if (outcome === "marker-timeout") {
        vi.spyOn(Date, "now").mockReturnValue(now + 60_000)
        return [{ result: false, frameId: 0 }]
      }
      if (outcome === "marker-retry" && ++installs === 1)
        throw new Error("Document starting")
      marker = (details as unknown as { args: [string, { requestId: string }] })
        .args[1]
      return [{ result: true, frameId: 0 }]
    },
  )
  vi.spyOn(browser.runtime.onMessage, "addListener").mockImplementation(
    (callback) => {
      listener = callback
    },
  )
  vi.spyOn(browser.tabs, "update").mockImplementation(async (id, change) => {
    if (id === owned.id && change.active) {
      activations++
      if (outcome === "success") await lateActivation.promise
      if (activations === 1)
        throw new Error("Tab activation temporarily unavailable")
    }
    if (id === 10 && change.url?.startsWith("https://github.com")) {
      if (outcome === "navigation-failed")
        throw new Error("The verification tab became unavailable")
      navigated.resolve()
      queueMicrotask(async () => {
        if (outcome === "response-timeout") return
        if (outcome === "focus-failed" || outcome === "success")
          await approve.promise
        if (outcome === "closed-tab") {
          tabRemoved?.(10, { windowId: 2, isWindowClosing: false })
          return
        }
        if (outcome === "aborted") {
          abort.abort()
          return
        }
        const message = {
          action: "newApiTokenOAuthCallback",
          requestId: marker!.requestId,
          ...(outcome === "cancelled"
            ? { error: VERIFICATION_ERRORS.OAUTH_CANCELLED }
            : {
                callback: {
                  state: "flow-state",
                  code: outcome === "invalid" ? "" : "one-use-code",
                },
              }),
        }
        const sender = {
          tab: { id: 10 },
          frameId: 0,
          url: `${origin}/oauth/github`,
        } as browser.runtime.MessageSender
        listener?.(
          { ...message, requestId: "unrelated-operation" },
          sender,
          acknowledge,
        )
        listener?.(message, { ...sender, frameId: 1 }, acknowledge)
        listener?.(
          message,
          { ...sender, url: `${origin}/oauth/other` },
          acknowledge,
        )
        listener?.(message, sender, acknowledge)
      })
    }
    return { id, url: change.url } as browser.tabs.Tab
  })
  server.use(
    http.get(`${origin}/api/status`, () => {
      statusReads++
      return HttpResponse.json({
        success: true,
        data: { github_oauth: true, github_client_id: "client" },
      })
    }),
    http.post(`${origin}/api/oauth/state`, async ({ request }) => {
      expect(await request.json()).toMatchObject({
        provider: "github",
        intent: "verify",
        scope: "access_token.generate",
      })
      return HttpResponse.json({
        success: true,
        data: {
          flow_token: outcome === "state-without-token" ? "" : "flow-state",
          expires_at: outcome === "state-expired" ? 1 : now / 1000 + 300,
        },
      })
    }),
    http.get(`${origin}/api/oauth/github`, ({ request }) => {
      exchanged++
      expect(request.headers.get("Authorization")).toBe(
        "Bearer original-session",
      )
      expect(new URL(request.url).searchParams.get("code")).toBe("one-use-code")
      return HttpResponse.json({
        success: true,
        data: {
          proof_token: "proof",
          scope: "access_token.generate",
          method: "oauth",
          expires_at: Date.now() / 1000 + 300,
        },
      })
    }),
  )
  const request = {
    baseUrl: origin,
    abortSignal: abort.signal,
    directRequestReason: "provider_protocol",
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: "original-session",
    },
  } as const
  const status =
    outcome === "success"
      ? await createNewApiTokenInteraction(9, origin).prepareOAuth!(request)
      : undefined
  let focus: (() => Promise<void>) | undefined
  const focusFailures: boolean[] = []
  const result = verifyNewApiTokenOAuth(
    9,
    origin,
    "github",
    {
      scope: "access_token.generate",
      context: { scopes: ["profile:read"], expires_at: 0 },
    },
    request,
    {
      status,
      report(progress) {
        if (progress.stage === STAGES.AUTHORIZING) {
          focus = progress.focus
          focusFailures.push(Boolean(progress.focusFailed))
        }
      },
    },
  )
  const succeeds =
    outcome === "success" ||
    outcome === "marker-retry" ||
    outcome === "focus-failed"
  try {
    if (succeeds) {
      await navigated.promise
      const pendingFocus = outcome === "success" ? focus!() : undefined
      if (outcome === "focus-failed") {
        await focus!()
        expect(browser.tabs.remove).not.toHaveBeenCalled()
        expect(focusFailures).toEqual([false, true])
        await focus!()
        expect(activations).toBe(2)
        expect(focusFailures).toEqual([false, true, false])
      }
      approve.resolve()
      await expect(result).resolves.toMatchObject({ method: "oauth" })
      if (pendingFocus) {
        lateActivation.resolve()
        await pendingFocus
        expect(activations).toBe(1)
        expect(focusFailures).toEqual([false])
      }
    } else {
      const rejection = expect(result).rejects.toThrow(
        {
          expired: VERIFICATION_ERRORS.OAUTH_TIMEOUT,
          cancelled: VERIFICATION_ERRORS.OAUTH_CANCELLED,
          invalid: VERIFICATION_ERRORS.OAUTH_CALLBACK_INVALID,
          "state-expired": VERIFICATION_ERRORS.OAUTH_STATE_INVALID,
          "state-without-token": VERIFICATION_ERRORS.OAUTH_STATE_INVALID,
          "no-tab": VERIFICATION_ERRORS.OAUTH_TAB_UNAVAILABLE,
          "closed-tab": VERIFICATION_ERRORS.OAUTH_CANCELLED,
          "navigation-failed": VERIFICATION_ERRORS.OAUTH_NAVIGATION_FAILED,
          "marker-timeout": VERIFICATION_ERRORS.OAUTH_CALLBACK_UNAVAILABLE,
          aborted: VERIFICATION_ERRORS.OAUTH_CANCELLED,
          "response-timeout": VERIFICATION_ERRORS.OAUTH_TIMEOUT,
        }[outcome],
      )
      if (outcome === "response-timeout") {
        await navigated.promise
        await vi.advanceTimersByTimeAsync(300_000)
      }
      await rejection
    }
  } finally {
    if (outcome === "expired" || outcome === "marker-timeout")
      vi.mocked(Date.now).mockRestore()
    if (outcome === "response-timeout") vi.useRealTimers()
  }
  if (succeeds || ["cancelled", "expired", "invalid"].includes(outcome))
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith(true)
  else expect(acknowledge).not.toHaveBeenCalled()
  expect(exchanged).toBe(succeeds ? 1 : 0)
  expect(statusReads).toBe(1)
  if (outcome === "success") {
    vi.mocked(browser.tabs.update).mockClear()
    await focus!()
    expect(browser.tabs.update).not.toHaveBeenCalled()
  }
  if (["no-tab", "state-expired", "state-without-token"].includes(outcome))
    expect(browser.tabs.remove).not.toHaveBeenCalled()
  else expect(browser.tabs.remove).toHaveBeenCalledWith(10)
})

it.each([
  "verified",
  "dismissed",
  "invalid-challenge",
  "missing-response",
  "navigated",
] as const)("owning tab Passkey prompt (%s)", async (outcome) => {
  const origin = "https://passkey.example"
  let finished = false
  const tab = {
    id: 9,
    url: `${origin}/`,
    windowId: 2,
  } as browser.tabs.Tab
  const getTab = vi.spyOn(browser.tabs, "get").mockResolvedValue(tab)
  if (outcome === "navigated")
    getTab
      .mockResolvedValueOnce(tab)
      .mockResolvedValueOnce(tab)
      .mockResolvedValueOnce({ ...tab, url: "https://unrelated.example" })
  const send = vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
    success: true,
    data:
      outcome === "dismissed"
        ? null
        : { id: "credential", response: { signature: "signed" } },
  })
  if (outcome === "missing-response") send.mockResolvedValueOnce(undefined)
  vi.spyOn(browser.tabs, "update").mockResolvedValue({} as browser.tabs.Tab)
  vi.spyOn(browser.windows, "update").mockResolvedValue(
    {} as browser.windows.Window,
  )
  const operation = {
    scope: OPERATION_SCOPES.GENERATE,
    context: { scopes: [ACCESS_SCOPES.PROFILE_READ], expires_at: 0 },
  }
  server.use(
    http.post(
      `${origin}/api/user/passkey/verify/begin`,
      async ({ request }) => {
        expect(await request.json()).toEqual({
          scope: "access_token.generate",
          context: { scopes: ["profile:read"], expires_at: 0 },
          ...(outcome === "verified" ? { rp_id: "passkey.example" } : {}),
        })
        return HttpResponse.json({
          success: true,
          data: {
            flow_token: outcome === "invalid-challenge" ? "" : "challenge-flow",
            options: {
              publicKey: { challenge: "challenge", rpId: "passkey.example" },
            },
          },
        })
      },
    ),
    http.post(
      `${origin}/api/user/passkey/verify/finish`,
      async ({ request }) => {
        finished = true
        expect(await request.json()).toEqual({
          flow_token: "challenge-flow",
          credential: { id: "credential", response: { signature: "signed" } },
        })
        return HttpResponse.json({
          success: true,
          data: {
            proof_token: "proof",
            scope: operation.scope,
            method: "passkey",
            expires_at: Date.now() / 1000 + 300,
          },
        })
      },
    ),
  )
  const interaction = createNewApiTokenInteraction(9, origin)
  const result = interaction.verify(
    {
      method: METHODS.PASSKEY,
      ...(outcome === "verified" ? { rpId: "passkey.example" } : {}),
    },
    operation,
    {
      baseUrl: origin,
      directRequestReason: "provider_protocol",
      auth: { authType: AuthTypeEnum.AccessToken, accessToken: "session" },
    },
  )
  if (outcome === "verified")
    await expect(result).resolves.toMatchObject({ method: "passkey" })
  else
    await expect(result).rejects.toThrow(
      {
        dismissed: VERIFICATION_ERRORS.PASSKEY_CANCELLED,
        "invalid-challenge": "PASSKEY_CHALLENGE_INVALID",
        "missing-response": "PASSKEY_VERIFICATION_FAILED",
        navigated: "SITE_TAB_ORIGIN_CHANGED",
      }[outcome],
    )
  expect(finished).toBe(outcome === "verified")
  if (outcome === "invalid-challenge") {
    expect(send).not.toHaveBeenCalled()
    return
  }
  expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
    9,
    expect.objectContaining({
      expectedOrigin: origin,
      options: {
        publicKey: { challenge: "challenge", rpId: "passkey.example" },
      },
    }),
    { frameId: 0 },
  )
  expect(send).toHaveBeenLastCalledWith(
    9,
    expect.objectContaining({
      action: RuntimeActionIds.ContentCancelNewApiTokenPasskey,
      expectedOrigin: origin,
    }),
    { frameId: 0 },
  )
})
