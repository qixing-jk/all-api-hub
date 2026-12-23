import { beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { handleCheckCloudflareGuard } from "~/entrypoints/content/messageHandlers/handlers/cloudflareGuard"
import { setupContentMessageHandlers } from "~/entrypoints/content/messageHandlers/index"
import {
  detectCloudflareChallengePage,
  logCloudflareGuard,
} from "~/entrypoints/content/messageHandlers/utils/cloudflareGuard"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const {
  oauthHandlers,
  addListenerMock,
  capHandlerMock,
  cloudflareHandlerMock,
  getRenderedTitleHandlerMock,
  getLocalStorageHandlerMock,
  getUserHandlerMock,
  loggerMocks,
  openRouterManagementKeyHandlerMock,
  performTempFetchHandlerMock,
  sendRuntimeMessageMock,
  shieldBypassHandlerMock,
  triggerCheckinHandlerMock,
  turnstileHandlerMock,
  waitUserInfoHandlerMock,
} = vi.hoisted(() => ({
  oauthHandlers: {
    prepare: vi.fn(() => true),
    complete: vi.fn(() => true),
    clear: vi.fn(() => true),
    approve: vi.fn(() => true),
  },
  addListenerMock: vi.fn(),
  capHandlerMock: vi.fn(() => "cap"),
  cloudflareHandlerMock: vi.fn(() => "cloudflare"),
  getRenderedTitleHandlerMock: vi.fn(() => "title"),
  getLocalStorageHandlerMock: vi.fn(() => "storage"),
  getUserHandlerMock: vi.fn(() => "user"),
  loggerMocks: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  openRouterManagementKeyHandlerMock: vi.fn(() => "openrouter-management-key"),
  performTempFetchHandlerMock: vi.fn(() => "temp-fetch"),
  sendRuntimeMessageMock: vi.fn(),
  shieldBypassHandlerMock: vi.fn(() => "shield"),
  triggerCheckinHandlerMock: vi.fn(() => "trigger-checkin"),
  turnstileHandlerMock: vi.fn(() => "turnstile"),
  waitUserInfoHandlerMock: vi.fn(() => "wait-user"),
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => loggerMocks,
}))

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()

  return { ...actual, sendRuntimeMessage: sendRuntimeMessageMock }
})

vi.mock("~/entrypoints/content/messageHandlers/handlers", () => ({
  handlePrepareAgentRouterOAuth: oauthHandlers.prepare,
  handleCompleteAgentRouterOAuth: oauthHandlers.complete,
  handleClearAgentRouterOAuthEvidence: oauthHandlers.clear,
  handleApproveLinuxDoOAuth: oauthHandlers.approve,
  handleCheckCapGuard: capHandlerMock,
  handleCheckCloudflareGuard: cloudflareHandlerMock,
  handleGetLocalStorage: getLocalStorageHandlerMock,
  handleGetRenderedTitle: getRenderedTitleHandlerMock,
  handleGetUserFromLocalStorage: getUserHandlerMock,
  handleOpenRouterManagementKeyAction: openRouterManagementKeyHandlerMock,
  handlePerformTempWindowFetch: performTempFetchHandlerMock,
  handleShowShieldBypassUi: shieldBypassHandlerMock,
  handleTriggerCheckinPageAction: triggerCheckinHandlerMock,
  handleWaitAndGetUserInfo: waitUserInfoHandlerMock,
  handleWaitForTurnstileToken: turnstileHandlerMock,
}))

describe("cloudflare guard utilities and handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.title = ""
    document.body.innerHTML = ""
    window.history.replaceState(null, "", "/")
    delete (window as any)._cf_chl_opt
    ;(globalThis as any).browser = {
      runtime: {
        onMessage: {
          addListener: addListenerMock,
        },
      },
    }
    sendRuntimeMessageMock.mockResolvedValue(undefined)
  })

  it("ignores an invalid script URL while retaining independent challenge evidence", () => {
    document.body.innerHTML =
      '<script src="https://[bad/cdn-cgi/challenge-platform/fixture"></script>'
    expect(detectCloudflareChallengePage().isChallenge).toBe(false)
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form id="challenge-form"></form>',
    )
    expect(detectCloudflareChallengePage().isChallenge).toBe(true)
  })

  it("logs Cloudflare events and tolerates relay failures", async () => {
    sendRuntimeMessageMock.mockRejectedValueOnce(new Error("relay failed"))

    logCloudflareGuard("  checkFailed  ", { source: "content" })
    logCloudflareGuard("", undefined)

    await Promise.resolve()

    expect(loggerMocks.error).toHaveBeenCalledWith("checkFailed", {
      source: "content",
    })
    expect(loggerMocks.debug).toHaveBeenCalledWith("event", undefined)
    expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(1, {
      action: RuntimeActionIds.CloudflareGuardLog,
      event: "  checkFailed  ",
      details: { source: "content" },
    })
    expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(2, {
      action: RuntimeActionIds.CloudflareGuardLog,
      event: "",
      details: null,
    })
  })

  it("tolerates synchronous relay failures while still logging locally", async () => {
    sendRuntimeMessageMock.mockImplementationOnce(() => {
      throw new Error("sync relay failed")
    })

    expect(() => logCloudflareGuard("heartbeat")).not.toThrow()

    await Promise.resolve()

    expect(loggerMocks.debug).toHaveBeenCalledWith("heartbeat", undefined)
    expect(sendRuntimeMessageMock).toHaveBeenCalledWith({
      action: RuntimeActionIds.CloudflareGuardLog,
      event: "heartbeat",
      details: null,
    })
  })

  it("does not block an ordinary app page that loads the Cloudflare precursor script", () => {
    document.title = "Check-in - DaiGua"
    document.body.innerHTML =
      '<main><button>Normal check-in</button></main><script src="/cdn-cgi/challenge-platform/scripts/precursor/main.js"></script>'
    expect(detectCloudflareChallengePage().isChallenge).toBe(false)
  })

  it("still blocks a challenge form when the precursor script is also present", () => {
    document.body.innerHTML =
      '<script src="/cdn-cgi/challenge-platform/scripts/precursor/main.js"></script><form id="challenge-form"></form>'
    expect(detectCloudflareChallengePage().isChallenge).toBe(true)
  })

  it("still blocks a challenge platform script alongside the precursor script", () => {
    document.body.innerHTML =
      '<script src="/cdn-cgi/challenge-platform/scripts/precursor/main.js"></script><script src="/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1"></script>'
    expect(detectCloudflareChallengePage().isChallenge).toBe(true)
  })

  it.each([
    '<script src="/cdn-cgi/challenge-platform/scripts/jsd/api.js?onload=init"></script>',
    '<script type="application/json" src="/cdn-cgi/challenge-platform/fixture"></script>',
  ])(
    "distinguishes a normal page from an interstitial with the same script %s",
    (script) => {
      document.body.innerHTML = `<main>Account</main>${script}`
      expect(detectCloudflareChallengePage().isChallenge).toBe(false)
      document.title = "Just a moment..."
      expect(detectCloudflareChallengePage().isChallenge).toBe(true)
    },
  )

  it("detects strong and support Cloudflare challenge markers", () => {
    document.title = "Just a moment..."
    document.body.innerHTML = `
      <script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>
      <script src="/cdn-cgi/images/trace/jsch/transparent.gif"></script>
      <form id="challenge-form"></form>
      <div id="cf-content"></div>
      <div id="cf-wrapper"></div>
      <div class="cf-error-code">1020</div>
      <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>
    `
    ;(window as any)._cf_chl_opt = { cType: "non-interactive" }
    window.history.replaceState(
      null,
      "",
      "/cdn-cgi/challenge-platform/h/g?__cf_chl_rt_tk=abc",
    )

    const detection = detectCloudflareChallengePage()

    expect(detection.isChallenge).toBe(true)
    expect(detection.score).toBeGreaterThanOrEqual(10)
    expect(detection.reasons).toEqual(
      expect.arrayContaining([
        "_cf_chl_opt",
        "challenge-platform",
        "trace-jsch",
        "challenge-form",
        "cf-content",
        "cf-wrapper",
        "cf-error-1020",
        "cf-url",
        "title",
        "turnstile",
      ]),
    )
    expect(detection.url).toContain("/cdn-cgi/challenge-platform")
  })

  it("treats localized title plus cf query markers as a challenge once support markers reach the threshold", () => {
    document.title = "请稍候"
    window.history.replaceState(null, "", "/dashboard?__cf_chl_rt_tk=abc")

    const detection = detectCloudflareChallengePage()

    expect(detection.isChallenge).toBe(true)
    expect(detection.score).toBe(3)
    expect(detection.reasons).toEqual(["cf-url", "title"])
    expect(detection.url).toContain("__cf_chl_rt_tk=abc")
  })

  it("returns non-challenge when support markers do not reach the threshold", () => {
    document.title = "Regular page"
    document.body.innerHTML = `<div id="cf-content"></div>`

    const detection = detectCloudflareChallengePage()

    expect(detection.isChallenge).toBe(false)
    expect(detection.score).toBe(2)
    expect(detection.reasons).toEqual(["cf-content"])
  })

  it("handles guard checks and logs request-scoped results", () => {
    document.title = "Attention Required"
    document.body.innerHTML = `<div id="cf-wrapper"></div>`

    const sendResponse = vi.fn()
    const keepAlive = handleCheckCloudflareGuard(
      { requestId: "req-cloudflare" },
      sendResponse,
    )

    expect(keepAlive).toBe(true)
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        passed: false,
        detection: expect.objectContaining({
          isChallenge: true,
        }),
      }),
    )
    expect(loggerMocks.debug).toHaveBeenCalledWith("check", {
      requestId: "req-cloudflare",
      origin: "http://localhost:3000",
      title: "Attention Required",
      passed: false,
      detection: expect.objectContaining({
        isChallenge: true,
      }),
    })
  })

  it("handles guard checks without request context and skips request-scoped logging", () => {
    document.title = "Attention Required"
    document.body.innerHTML = `<div id="cf-wrapper"></div>`

    const sendResponse = vi.fn()
    const keepAlive = handleCheckCloudflareGuard({}, sendResponse)

    expect(keepAlive).toBe(true)
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        passed: false,
        detection: expect.objectContaining({
          isChallenge: true,
        }),
      }),
    )
    expect(loggerMocks.debug).not.toHaveBeenCalled()
    expect(loggerMocks.error).not.toHaveBeenCalled()
  })

  it("returns an error response when detection throws", () => {
    const titleGetter = vi
      .spyOn(document, "title", "get")
      .mockImplementation(() => {
        throw new Error("boom")
      })

    const sendResponse = vi.fn()
    handleCheckCloudflareGuard({ requestId: "req-error" }, sendResponse)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "boom",
    })
    expect(loggerMocks.error).toHaveBeenCalledWith("checkError", {
      requestId: "req-error",
      error: "boom",
    })

    titleGetter.mockRestore()
  })

  it("returns an error response without request-scoped logging when detection throws without requestId", () => {
    const titleGetter = vi
      .spyOn(document, "title", "get")
      .mockImplementation(() => {
        throw new Error("boom")
      })

    const sendResponse = vi.fn()
    handleCheckCloudflareGuard({}, sendResponse)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "boom",
    })
    expect(loggerMocks.error).not.toHaveBeenCalled()

    titleGetter.mockRestore()
  })

  it("registers and dispatches content message handlers by action id", () => {
    setupContentMessageHandlers()

    expect(addListenerMock).toHaveBeenCalledTimes(1)
    const listener = atIndex(addListenerMock.mock.calls, 0)[0] as (
      request: { action: string },
      sender: unknown,
      sendResponse: (value?: unknown) => void,
    ) => unknown

    const sendResponse = vi.fn()
    for (const [action, handler, takesRequest] of [
      [
        RuntimeActionIds.ContentPrepareAgentRouterOAuth,
        oauthHandlers.prepare,
        true,
      ],
      [
        RuntimeActionIds.ContentCompleteAgentRouterOAuth,
        oauthHandlers.complete,
        false,
      ],
      [
        RuntimeActionIds.ContentClearAgentRouterOAuthEvidence,
        oauthHandlers.clear,
        false,
      ],
      [
        RuntimeActionIds.ContentApproveLinuxDoOAuth,
        oauthHandlers.approve,
        true,
      ],
    ] as const) {
      const request = { action }
      expect(listener(request, null, sendResponse)).toBe(true)
      expect(handler).toHaveBeenCalledWith(
        ...(takesRequest ? [request, sendResponse] : [sendResponse]),
      )
    }

    expect(
      listener(
        { action: RuntimeActionIds.ContentGetLocalStorage },
        null,
        sendResponse,
      ),
    ).toBe("storage")
    expect(
      listener(
        { action: RuntimeActionIds.ContentGetUserFromLocalStorage },
        null,
        sendResponse,
      ),
    ).toBe("user")
    expect(
      listener(
        { action: RuntimeActionIds.ContentCheckCapGuard },
        null,
        sendResponse,
      ),
    ).toBe("cap")
    expect(
      listener(
        { action: RuntimeActionIds.ContentCheckCloudflareGuard },
        null,
        sendResponse,
      ),
    ).toBe("cloudflare")
    expect(
      listener(
        { action: RuntimeActionIds.ContentWaitForTurnstileToken },
        null,
        sendResponse,
      ),
    ).toBe("turnstile")
    expect(
      listener(
        { action: RuntimeActionIds.ContentTriggerCheckinPageAction },
        null,
        sendResponse,
      ),
    ).toBe("trigger-checkin")
    expect(
      listener(
        { action: RuntimeActionIds.ContentWaitAndGetUserInfo },
        null,
        sendResponse,
      ),
    ).toBe("wait-user")
    expect(
      listener(
        { action: RuntimeActionIds.ContentPerformTempWindowFetch },
        null,
        sendResponse,
      ),
    ).toBe("temp-fetch")
    expect(
      listener(
        { action: RuntimeActionIds.ContentGetRenderedTitle },
        null,
        sendResponse,
      ),
    ).toBe("title")
    expect(
      listener(
        { action: RuntimeActionIds.ContentShowShieldBypassUi },
        null,
        sendResponse,
      ),
    ).toBe("shield")
    expect(
      listener(
        { action: RuntimeActionIds.ContentOpenRouterManagementKeyAction },
        null,
        sendResponse,
      ),
    ).toBe("openrouter-management-key")
    expect(
      listener({ action: "unknown-action" }, null, sendResponse),
    ).toBeUndefined()
  })
})
