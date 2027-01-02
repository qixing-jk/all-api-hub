import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_LOGIN_PROVIDERS } from "~/constants/accountLogin"
import {
  BROWSER_LOGIN_FAILURE_REASONS,
  BROWSER_LOGIN_PAGE_TIMEOUT_MS,
  BROWSER_LOGIN_SESSION_MODES,
  LOGIN_REDIRECT_STAGES,
  LOGIN_VERIFICATION_REASONS,
} from "~/constants/browserLogin"
import {
  BROWSER_OAUTH_COMPLETION_STATUS,
  BROWSER_OAUTH_CONTENT_FAILURE_REASONS,
  BROWSER_OAUTH_REQUEST_FAILURE_REASONS,
  BROWSER_OAUTH_STATUS,
} from "~/constants/browserOAuth"
import { createBrowserPasswordContext } from "~/services/accountLogin/browserPassword"
import {
  PASSWORD_UI_KINDS,
  PASSWORD_UI_PHASES,
  PASSWORD_UI_REASONS,
} from "~/services/accountLogin/passwordUiProtocol"
import type { AccountLoginResult } from "~/services/apiAdapters/contracts/accountLogin"
import { createAgentRouterOAuthFlow } from "~/services/apiAdapters/newApi/account/agentRouterAccountLogin"
import { createNewApiOAuthFlow } from "~/services/apiAdapters/newApi/account/browserOAuth"
import { captureNewApiLoginCookieCredential } from "~/services/apiAdapters/newApi/account/cookieCredential"
import { createSub2ApiOAuthFlow } from "~/services/apiAdapters/sub2api/auth/browserOAuth"
import { NEW_API_OAUTH_PROVIDERS } from "~/services/apiService/newApiFamily/oauth/contracts"
import { buildSub2ApiOAuthStartUrl } from "~/services/apiService/sub2api/oauth/protocol"
import { createBrowserLoginContext } from "~/services/browserLogin/browserLogin"
import { getBrowserLoginPageFailureReason } from "~/services/browserLogin/pageProtection"
import {
  getLoginVerificationContext,
  setLoginVerificationPresenter,
} from "~/services/browserLogin/verificationContexts"
import {
  createBrowserOAuthContext,
  type BrowserOAuthFlow,
} from "~/services/browserOAuth/browserOAuth"
import {
  waitForTabComplete,
  waitForTabDocumentReady,
} from "~/services/browsingContext/tempPage/browserAdapter"
import { ProtectionPageTimeoutError } from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { focusVerificationWindow } from "~/services/browsingContext/verificationFocus"
import { createDeferred } from "~~/tests/test-utils/deferred"

const tabUpdatedListeners = vi.hoisted(
  () => [] as Array<(tabId: number, changeInfo: unknown, tab: any) => void>,
)
const removalListeners = vi.hoisted(() => ({
  tab: undefined as ((id: number) => void) | undefined,
  window: undefined as ((id: number) => void) | undefined,
}))
const browserApi = vi.hoisted(() => ({
  createWindow: vi.fn(),
  isAllowedIncognitoAccess: vi.fn().mockResolvedValue(false),
  getBrowserCookie: vi.fn(),
  getTab: vi.fn(),
  onTabRemoved: vi.fn((listener: (id: number) => void) => {
    removalListeners.tab = listener
    return vi.fn()
  }),
  onTabUpdated: vi.fn((listener) => {
    tabUpdatedListeners.push(listener)
    return vi.fn()
  }),
  onWindowRemoved: vi.fn((listener: (id: number) => void) => {
    removalListeners.window = listener
    return vi.fn()
  }),
  queryTabs: vi.fn(),
  removeBrowserCookie: vi.fn(),
  removeTab: vi.fn(),
  removeWindow: vi.fn(),
  sendTabMessageWithRetry: vi.fn(),
  setBrowserCookie: vi.fn(),
  updateTab: vi.fn(),
  updateWindow: vi.fn(),
}))
const hasCookieReadPermissionForUrl = vi.hoisted(() => vi.fn())
const getPreferences = vi.hoisted(() => vi.fn())
vi.mock("~/services/browsingContext/tempPage/browserAdapter", () => ({
  waitForTabComplete: vi.fn().mockResolvedValue(undefined),
  waitForTabDocumentReady: vi.fn().mockResolvedValue(undefined),
}))
const cookieCapture = vi.hoisted(() => ({ stores: vi.fn(), header: vi.fn() }))
vi.mock("~/utils/browser/cookies", () => ({
  getAllCookieStores: cookieCapture.stores,
}))

vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: { getPreferences },
}))

vi.mock("~/utils/browser/tabs", () => browserApi)
vi.mock("~/utils/browser/windows", () => browserApi)
vi.mock("~/utils/browser/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/runtime")>()),
  ...browserApi,
}))
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return {
    ...browserApi,
    isMessageReceiverUnavailableError: actual.isMessageReceiverUnavailableError,
  }
})
vi.mock("~/utils/browser/cookieHelper", () => ({
  hasCookieReadPermissionForUrl,
  getCookieHeaderForUrlResult: cookieCapture.header,
}))

const origin = "https://account.example.invalid"
const authorizationUrl = "https://oauth.example.invalid/authorize?state=signed"
const actions = {
  prepare: "test:prepare-oauth",
  complete: "test:complete-oauth",
  clear: "test:clear-oauth",
  authorize: "test:authorize-oauth",
} as const
const testFlow = {
  captureCredential: captureNewApiLoginCookieCredential,
  id: "example-oauth",
  authorizationGuard: { provider: "Example" },
  concurrencyKey: "example-session",
  displayName: "Example Account",
  loginPath: "/login",
  prepareAction: actions.prepare,
  completeAction: actions.complete,
  clearEvidenceAction: actions.clear,
  parsePreparation(response) {
    const value = response as { success?: boolean; authorizationUrl?: unknown }
    return value.success === true && typeof value.authorizationUrl === "string"
      ? { authorizationUrl: value.authorizationUrl }
      : null
  },
  parseCompletion(response) {
    const value = response as {
      success?: boolean
      identity?: unknown
      completed?: unknown
      reason?: unknown
    }
    if (value.reason === "identity_mismatch") {
      return { status: "identity_mismatch" as const }
    }
    if (
      value.success !== true ||
      typeof value.identity !== "string" ||
      typeof value.completed !== "boolean"
    ) {
      return { status: BROWSER_OAUTH_COMPLETION_STATUS.Invalid }
    }
    return {
      status: BROWSER_OAUTH_COMPLETION_STATUS.Verified,
      identity: value.identity,
      evidence: { completed: value.completed },
    }
  },
  isAuthorizationUrl(url) {
    return url.origin === "https://oauth.example.invalid"
  },
  isCompletionUrl(url, accountOrigin) {
    return url.origin === accountOrigin && url.pathname === "/oauth/complete"
  },
} satisfies BrowserOAuthFlow<{ completed: boolean }>
const browserOAuthContext = createBrowserOAuthContext(testFlow)
const loginTab = {
  id: 11,
  windowId: 7,
  status: "complete",
  url: `${origin}/login`,
}
const completedTab = {
  ...loginTab,
  url: `${origin}/oauth/complete`,
}

/** Hold the provider document until navigation, cancellation or timeout. */
function simulatePersistentAuthorizationChallenge() {
  const aborted = vi.fn()
  vi.mocked(waitForTabDocumentReady).mockImplementationOnce(
    async (_tab, _url, meta) => {
      meta?.onVerification?.(true)
      await new Promise<void>((resolve) =>
        meta?.signal?.addEventListener("abort", () => {
          aborted()
          resolve()
        }),
      )
    },
  )
  return aborted
}

describe("browser OAuth context", () => {
  it("reserves the manual wait when Open arrives before expiry even if focus finishes later", async () => {
    vi.useFakeTimers()
    const requestId = "protected-redirect"
    const url = "https://provider.example/verify"
    const presenter = vi.fn().mockResolvedValue({ presented: true })
    setLoginVerificationPresenter(presenter)
    const aborted = simulatePersistentAuthorizationChallenge()
    const ready = vi.fn()
    const context = createBrowserLoginContext({
      ...testFlow,
      async execute(session) {
        browserApi.getTab.mockResolvedValue({ ...loginTab, url })
        const timeout = await session.waitForProtectedRedirect({
          timeoutMs: 45_000,
          notice: {
            site: "Site",
            provider: "Provider",
            account: "member",
            checkIn: false,
          },
          isComplete: (current) => current.origin === origin,
          stageFor: (current) =>
            current.href === url ? LOGIN_REDIRECT_STAGES.Provider : undefined,
          onReady: ready,
        })
        if (timeout) throw timeout.error
        return {
          status: "authenticated" as const,
          identity: "17",
          evidence: {},
        }
      },
    })
    const run = context.authenticate({
      origin,
      requestId,
      expectedIdentity: "17",
    })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(presenter).toHaveBeenCalledOnce()
    expect(
      getLoginVerificationContext(requestId)?.authorization?.provider,
    ).toBe("Provider")
    await vi.advanceTimersByTimeAsync(23_999)
    const login = getLoginVerificationContext(presenter.mock.calls[0]![0])!
    const focus = createDeferred<void>()
    browserApi.updateWindow.mockReturnValueOnce(focus.promise)
    const opened = focusVerificationWindow(login, () =>
      Boolean(getLoginVerificationContext(requestId)?.authorization),
    )
    await vi.advanceTimersByTimeAsync(1_001)
    focus.resolve()
    await expect(opened).resolves.toEqual({ windowId: 7 })
    expect(browserApi.removeWindow).not.toHaveBeenCalled()
    tabUpdatedListeners.at(-1)?.(11, {}, completedTab)
    await expect(run).resolves.toMatchObject({ status: "authenticated" })
    expect(aborted).toHaveBeenCalledOnce()
    expect(ready).not.toHaveBeenCalled()
    expect(getLoginVerificationContext(requestId)).toBeUndefined()
  })

  it("still accepts the callback after missing tab data, a failed probe and an unavailable reminder", async () => {
    vi.useFakeTimers()
    const url = "https://provider.example/verify"
    const presenter = vi.fn().mockRejectedValue(new Error("port closed"))
    setLoginVerificationPresenter(presenter)
    const probe = vi.mocked(waitForTabDocumentReady)
    probe.mockRejectedValueOnce(new Error("document replaced"))
    probe.mockImplementationOnce(async (_tab, _url, meta) => {
      meta?.onVerification?.(true)
      await new Promise<void>((resolve) =>
        meta?.signal?.addEventListener("abort", () => resolve()),
      )
      meta?.onVerification?.(true)
      throw new Error("cancelled")
    })
    const ready = vi.fn()
    const context = createBrowserLoginContext({
      ...testFlow,
      async execute(session) {
        browserApi.getTab.mockResolvedValue({ ...loginTab, url })
        const waiting = session.waitForProtectedRedirect({
          timeoutMs: 45_000,
          notice: {
            site: "Site",
            provider: "Provider",
            account: "member",
            checkIn: false,
          },
          isComplete: (current) => current.origin === origin,
          stageFor: () => LOGIN_REDIRECT_STAGES.Provider,
          onReady: ready,
        })
        tabUpdatedListeners.at(-1)?.(11, {}, { id: 11 })
        await waiting
        return {
          status: "authenticated" as const,
          identity: "17",
          evidence: {},
        }
      },
    })
    const run = context.authenticate({
      origin,
      requestId: "failed-probe",
      expectedIdentity: "17",
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(probe).toHaveBeenCalledOnce()
    tabUpdatedListeners.at(-1)?.(11, {}, { ...loginTab, url })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(presenter).toHaveBeenCalledOnce()
    tabUpdatedListeners.at(-1)?.(11, {}, completedTab)
    await expect(run).resolves.toMatchObject({ status: "authenticated" })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(presenter).toHaveBeenCalledOnce()
    expect(ready).not.toHaveBeenCalled()
  })

  it("ignores a pending provider tab read delivered after the callback", async () => {
    const delayedTab = createDeferred<typeof loginTab>()
    const ready = vi.fn()
    const context = createBrowserLoginContext({
      ...testFlow,
      async execute(session) {
        browserApi.getTab.mockReturnValueOnce(delayedTab.promise)
        const waiting = session.waitForProtectedRedirect({
          timeoutMs: 45_000,
          notice: {
            site: "Site",
            provider: "Provider",
            account: "member",
            checkIn: false,
          },
          isComplete: (url) => url.origin === origin,
          stageFor: () => LOGIN_REDIRECT_STAGES.Provider,
          onReady: ready,
        })
        tabUpdatedListeners.at(-1)?.(11, {}, completedTab)
        await waiting
        delayedTab.resolve({
          ...loginTab,
          url: "https://provider.example/consent",
        })
        return {
          status: "authenticated" as const,
          identity: "17",
          evidence: {},
        }
      },
    })
    await expect(
      context.authenticate({
        origin,
        requestId: "late-read",
        expectedIdentity: "17",
      }),
    ).resolves.toMatchObject({ status: "authenticated" })
    expect(ready).not.toHaveBeenCalled()
  })

  it("rejects a protocol's mismatched authenticated identity before exposing account operations", async () => {
    const onAuthenticated = vi.fn()
    const context = createBrowserLoginContext({
      id: "mismatch-protocol",
      concurrencyKey: "mismatch-protocol",
      displayName: "Test",
      loginPath: "/login",
      clearEvidenceAction: actions.clear,
      execute: async () => ({
        status: "authenticated" as const,
        identity: "someone-else",
        evidence: {},
      }),
    })
    await expect(
      context.authenticate({
        origin,
        requestId: "protocol-mismatch",
        expectedIdentity: "user-1",
        onAuthenticated,
      }),
    ).resolves.toMatchObject({ status: "identity_mismatch" })
    expect(onAuthenticated).not.toHaveBeenCalled()
  })
  it("keeps credential capture uncertain when the verified session exposes no credential", async () => {
    const flow = { ...testFlow, captureCredential: async () => null }
    await expect(
      createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId: "empty-capture",
        expectedIdentity: "user-1",
        captureCredential: true,
      }),
    ).resolves.toMatchObject({ status: "uncertain" })
  })
  it("rejects an authenticated operation without a target identity before opening a window", async () => {
    const operation = vi.fn()
    await expect(
      browserOAuthContext.authenticate({
        origin,
        requestId: "missing-target",
        onAuthenticated: operation,
      }),
    ).resolves.toMatchObject({ status: "failed" })
    expect(operation).not.toHaveBeenCalled()
    expect(browserApi.createWindow).not.toHaveBeenCalled()
  })

  it("waits for the same-origin account page and rejects foreign destinations", async () => {
    const operation = vi.fn(async (session) => {
      await expect(
        session.waitForReadyPage("https://other.example/checkin"),
      ).rejects.toThrow("Invalid account page origin")
      browserApi.getTab
        .mockResolvedValueOnce({ ...completedTab, status: "loading" })
        .mockResolvedValue({ ...completedTab, url: `${origin}/checkin` })
      await session.navigate(`${origin}/checkin`)
      const ready = session.waitForReadyPage(`${origin}/checkin`)
      await vi.waitFor(() =>
        expect(
          browserApi.getTab.mock.results.at(-1)?.value,
        ).resolves.toMatchObject({ status: "loading" }),
      )
      tabUpdatedListeners.at(-1)!(
        11,
        {},
        { ...completedTab, url: `${origin}/checkin` },
      )
      await ready
      session.setVerificationReason("checkin")
    })
    await expect(
      browserOAuthContext.authenticate({
        origin,
        requestId: "ready-page",
        expectedIdentity: "user-1",
        onAuthenticated: operation,
      }),
    ).resolves.toMatchObject({ status: "authenticated" })
    expect(operation).toHaveBeenCalledOnce()
    expect(browserApi.updateTab).toHaveBeenCalledWith(11, {
      url: `${origin}/checkin`,
      active: true,
    })
  })

  it("does not expose an authenticated operation for a mismatched account", async () => {
    const onAuthenticated = vi.fn()
    await expect(
      browserOAuthContext.authenticate({
        origin,
        requestId: "mismatched-operation",
        expectedIdentity: "other-user",
        onAuthenticated,
      }),
    ).resolves.toMatchObject({ status: "identity_mismatch" })
    expect(onAuthenticated).not.toHaveBeenCalled()
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
  })

  it("reuses a committed native page and waits for its document before sending an action", async () => {
    const url = `${origin}/checkin`
    const loading = { ...completedTab, url, status: "loading" }
    const pending = { ...loading, pendingUrl: `${origin}/elsewhere` }
    const onAuthenticated = vi.fn(async (session) => {
      browserApi.getTab.mockResolvedValue(loading)
      browserApi.updateTab.mockClear()
      await session.navigate(url, { reuseCurrentPage: true })
      expect(browserApi.updateTab).not.toHaveBeenCalled()

      browserApi.getTab.mockResolvedValue(pending)
      await session.navigate(url, { reuseCurrentPage: true })
      expect(browserApi.updateTab).toHaveBeenCalledExactlyOnceWith(11, {
        url,
        active: true,
      })
      const ready = session.waitForReadyPage(url)
      const updated = tabUpdatedListeners.at(-1)!
      updated(11, {}, { ...loading, url: undefined })
      updated(11, {}, pending)
      expect(waitForTabDocumentReady).not.toHaveBeenCalled()
      browserApi.getTab.mockResolvedValue(loading)
      updated(11, {}, loading)
      await ready
      expect(waitForTabDocumentReady).toHaveBeenCalledWith(
        11,
        url,
        expect.objectContaining({ timeoutMs: BROWSER_LOGIN_PAGE_TIMEOUT_MS }),
      )

      browserApi.sendTabMessageWithRetry.mockResolvedValueOnce({
        success: true,
      })
      await session.sendSiteAction("checkin:inspect")
      expect(waitForTabDocumentReady).toHaveBeenLastCalledWith(
        11,
        url,
        expect.objectContaining({ allowLoadedRedirect: true }),
      )
    })
    await expect(
      browserOAuthContext.authenticate({
        origin,
        requestId: "ready-native-document",
        expectedIdentity: "user-1",
        onAuthenticated,
      }),
    ).resolves.toMatchObject({ status: "authenticated" })
    expect(onAuthenticated).toHaveBeenCalledOnce()
  })

  it.each([
    [false, true],
    [true, false],
    [true, null],
    [true, true],
  ])(
    "extends check-in page protection only when allowed=%s and presented=%s",
    async (allowed, presented) => {
      const present = vi.fn()
      if (presented === null)
        present.mockRejectedValue(new Error("Notification unavailable"))
      else present.mockResolvedValue({ presented })
      setLoginVerificationPresenter(present)
      const url = `${origin}/checkin`
      const prepare = vi.fn().mockResolvedValue({})
      const blocked = vi.fn()
      const onAuthenticated = vi.fn(async (session) => {
        session.setVerificationReason(
          LOGIN_VERIFICATION_REASONS.CheckIn,
          allowed,
        )
        browserApi.getTab.mockResolvedValue({ ...completedTab, url })
        await session.waitForReadyPage(url)
        vi.mocked(waitForTabDocumentReady).mockRejectedValueOnce(
          new ProtectionPageTimeoutError(),
        )
        await session.sendSiteAction("checkin:inspect", prepare).catch(blocked)
      })
      await browserOAuthContext.authenticate({
        origin,
        requestId: "checkin-protection",
        expectedIdentity: "user-1",
        onAuthenticated,
      })
      expect(onAuthenticated).toHaveBeenCalledOnce()
      expect(present).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(prepare).toHaveBeenCalledTimes(allowed && presented ? 1 : 0)
      if (allowed && presented) expect(blocked).not.toHaveBeenCalled()
      else
        expect(blocked).toHaveBeenCalledWith(
          expect.any(ProtectionPageTimeoutError),
        )
    },
  )

  it.each(["cleared", "blocked", "unavailable"] as const)(
    "checks for check-in page clearance while an undelivered reminder is pending (%s)",
    async (page) => {
      vi.useFakeTimers()
      const present = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5_000))
        return { presented: false }
      })
      setLoginVerificationPresenter(present)
      const url = `${origin}/checkin`
      const prepare = vi.fn().mockResolvedValue({})
      const blocked = vi.fn()
      const result = browserOAuthContext.authenticate({
        origin,
        requestId: "checkin-cleared-during-delivery",
        expectedIdentity: "user-1",
        async onAuthenticated(session) {
          session.setVerificationReason(
            LOGIN_VERIFICATION_REASONS.CheckIn,
            true,
          )
          browserApi.getTab.mockResolvedValue({ ...completedTab, url })
          await session.waitForReadyPage(url)
          const guard = vi.mocked(waitForTabDocumentReady)
          guard.mockRejectedValueOnce(new ProtectionPageTimeoutError())
          if (page === "blocked")
            guard.mockImplementationOnce(async () => {
              await new Promise((resolve) => setTimeout(resolve, 10_000))
            })
          else if (page === "unavailable")
            guard.mockRejectedValueOnce(new Error("Document closed"))
          else guard.mockRejectedValueOnce(new ProtectionPageTimeoutError())
          await session
            .sendSiteAction("checkin:inspect", prepare)
            .catch(blocked)
        },
      })
      await vi.advanceTimersByTimeAsync(1_500)
      expect(present).toHaveBeenCalledOnce()
      expect(prepare).toHaveBeenCalledTimes(page === "cleared" ? 1 : 0)
      await vi.advanceTimersByTimeAsync(5_000)
      await expect(result).resolves.toMatchObject({ status: "authenticated" })
      expect(prepare).toHaveBeenCalledTimes(page === "cleared" ? 1 : 0)
      if (page === "cleared") expect(blocked).not.toHaveBeenCalled()
      else if (page === "blocked")
        expect(blocked).toHaveBeenCalledWith(
          expect.any(ProtectionPageTimeoutError),
        )
      else
        expect(
          getBrowserLoginPageFailureReason(blocked.mock.calls[0]?.[0]),
        ).toBe(BROWSER_LOGIN_FAILURE_REASONS.PageUnavailable)
    },
  )

  it("cancels an active authenticated operation and rejects later actions", async () => {
    const controller = new AbortController()
    let captured:
      | import("~/services/apiAdapters/contracts/accountLogin").AccountAuthenticatedSession
      | undefined
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    const onAuthenticated = vi.fn(async (session) => {
      captured = session
      await pending
    })
    const result = browserOAuthContext.authenticate({
      origin,
      requestId: "cancel-operation",
      expectedIdentity: "user-1",
      abortSignal: controller.signal,
      onAuthenticated,
    })
    try {
      await vi.waitFor(() => expect(onAuthenticated).toHaveBeenCalledOnce())
      controller.abort()
      await expect(result).resolves.toMatchObject({ status: "cancelled" })
      await expect(captured!.sendSiteAction("late-mutation")).rejects.toThrow()
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.some(
          ([, message]) => message.action === "late-mutation",
        ),
      ).toBe(false)
      expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    } finally {
      release()
    }
  })
  it("queues another account until the verified session operation finishes", async () => {
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) =>
        message.action === actions.prepare
          ? { success: true, authorizationUrl }
          : { success: true, identity: "user-1", completed: true },
      )
    let release!: () => void
    const operation = new Promise<void>((resolve) => {
      release = resolve
    })
    const onAuthenticated = vi.fn(async () => {
      await operation
    })
    const first = browserOAuthContext.authenticate({
      origin,
      requestId: "first-operation",
      expectedIdentity: "user-1",
      onAuthenticated,
    })
    await vi.waitFor(() => expect(onAuthenticated).toHaveBeenCalledOnce())
    const secondOperation = vi.fn(async () => {})
    const second = browserOAuthContext.authenticate({
      origin,
      requestId: "second-operation",
      expectedIdentity: "user-1",
      onAuthenticated: secondOperation,
    })
    try {
      expect(browserApi.createWindow).toHaveBeenCalledOnce()
      expect(secondOperation).not.toHaveBeenCalled()
    } finally {
      release()
      await Promise.all([first, second])
    }
    expect(secondOperation).toHaveBeenCalledOnce()
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
  })
  it("keeps the verified browser session open until the account operation finishes", async () => {
    let release!: () => void
    const operation = new Promise<void>((resolve) => {
      release = resolve
    })
    const onAuthenticated = vi.fn(async (session) => {
      expect(session.tabId).toBe(11)
      await operation
    })
    const login = browserOAuthContext.authenticate({
      origin,
      requestId: "account-operation",
      expectedIdentity: "user-1",
      onAuthenticated,
    })
    try {
      await vi.waitFor(() => expect(onAuthenticated).toHaveBeenCalledOnce())
      expect(browserApi.removeWindow).not.toHaveBeenCalled()
    } finally {
      release()
      await login
    }
    expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
  })
  it.each(["reply", "message"] as const)(
    "preserves uncertainty when OAuth completion loses its %s",
    async (loss) => {
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message) => {
          if (message.action === actions.prepare)
            return { success: true, authorizationUrl }
          if (message.action === actions.complete) {
            if (loss === "message")
              throw new Error(
                "The message port closed before a response was received.",
              )
            return {
              success: false,
              reason: BROWSER_OAUTH_REQUEST_FAILURE_REASONS.RequestFailed,
            }
          }
          return { success: true }
        })
      await expect(
        browserOAuthContext.authenticate({
          origin,
          requestId: `completion-${loss}`,
        }),
      ).resolves.toEqual({ status: "uncertain" })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual([actions.prepare, actions.complete, actions.clear])
      expect(browserApi.updateTab).toHaveBeenCalledOnce()
    },
  )
  it.each([
    [
      new ProtectionPageTimeoutError(),
      "interaction_required",
      "verification_required",
    ],
    [new Error("guard receiver unavailable"), "failed", "page_unavailable"],
  ])(
    "preserves page failures while waiting for manual session sign-out: %s",
    async (failure, status, reason) => {
      vi.useFakeTimers()
      vi.mocked(waitForTabComplete)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(failure)
      browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValue({
        kind: PASSWORD_UI_KINDS.Manual,
        reason: PASSWORD_UI_REASONS.Session,
      })
      const login = createBrowserPasswordContext({
        id: "manual-session-failure",
        concurrencyKey: "manual-session-failure",
        displayName: "Password",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "manual-session-failure",
        expectedIdentity: "user-1",
      })
      await vi.advanceTimersByTimeAsync(80_000)
      await expect(login).resolves.toEqual({ status, reason })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) =>
            message.action === "password-api" ||
            message.phase === PASSWORD_UI_PHASES.Submit,
        ),
      ).toHaveLength(0)
    },
  )
  it.each([false, true])(
    "classifies an unavailable OAuth page before dispatch (callback=%s)",
    async (callback) => {
      if (callback)
        vi.mocked(waitForTabComplete).mockResolvedValueOnce(undefined)
      vi.mocked(waitForTabComplete).mockRejectedValue(
        new Error("guard receiver unavailable"),
      )
      await expect(
        browserOAuthContext.authenticate({
          origin,
          requestId: "unavailable-oauth",
        }),
      ).resolves.toEqual({
        status: callback ? "uncertain" : "failed",
        reason: "page_unavailable",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) =>
            message.action === (callback ? actions.complete : actions.prepare),
        ),
      ).toHaveLength(0)
    },
  )
  it.each(["prepare", "submit"] as const)(
    "reports an unavailable password page before %s without claiming a dispatched login",
    async (phase) => {
      if (phase === "submit")
        vi.mocked(waitForTabComplete).mockResolvedValueOnce(undefined)
      vi.mocked(waitForTabComplete).mockRejectedValue(
        new Error("guard receiver unavailable"),
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockResolvedValue({ kind: PASSWORD_UI_KINDS.Ready })
      await expect(
        createBrowserPasswordContext({
          id: "unavailable-password",
          concurrencyKey: "unavailable-password",
          displayName: "Password",
          loginPath: "/login",
          uiAction: "password-ui",
          loginAction: "password-api",
          clearEvidenceAction: "password-clear",
          credentials: { username: "alice", password: "secret" },
        }).authenticate({
          origin,
          requestId: "unavailable-password",
          expectedIdentity: "user-1",
        }),
      ).resolves.toEqual({
        status: "failed",
        reason: "page_unavailable",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) =>
            message.action === "password-api" ||
            message.phase === PASSWORD_UI_PHASES.Submit,
        ),
      ).toHaveLength(0)
    },
  )
  it.each(["github", "linuxdo"] as const)(
    "preserves a lost AgentRouter %s preparation mutation response without replay",
    async (provider) => {
      const flow = createAgentRouterOAuthFlow(provider)
      browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValue({
        success: false,
        reason: BROWSER_OAUTH_REQUEST_FAILURE_REASONS.Uncertain,
      })
      await expect(
        createBrowserOAuthContext(flow).authenticate({
          origin,
          requestId: `uncertain-preparation-${provider}`,
          expectedIdentity: "user-1",
        }),
      ).resolves.toEqual({ status: "uncertain" })
      expect(browserApi.updateTab).not.toHaveBeenCalled()
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === flow.prepareAction,
        ),
      ).toHaveLength(1)
      expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    },
  )
  it("keeps queued logins admitted while the holder uses both protection and authorization budgets", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const guard = vi.mocked(waitForTabComplete)
    guard
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) =>
            setTimeout(() => reject(new ProtectionPageTimeoutError()), 20_000),
          ),
      )
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(resolve, 40_000)),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) =>
            setTimeout(() => reject(new ProtectionPageTimeoutError()), 20_000),
          ),
      )
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(resolve, 40_000)),
      )
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length
        ? Date.now() >= 165_000
          ? completedTab
          : { ...loginTab, url: authorizationUrl }
        : loginTab,
    )
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) =>
        message.action === actions.prepare
          ? { success: true, authorizationUrl }
          : { success: true, identity: "user-1", completed: true },
      )
    const first = browserOAuthContext.authenticate({
      origin,
      requestId: "protection-holder",
    })
    const second = browserOAuthContext.authenticate({
      origin,
      requestId: "protection-queued",
    })
    setTimeout(
      () =>
        tabUpdatedListeners.forEach((listener) =>
          listener(11, {}, completedTab),
        ),
      165_000,
    )
    await vi.advanceTimersByTimeAsync(260_000)
    await expect(first).resolves.toMatchObject({ status: "authenticated" })
    await expect(second).resolves.toMatchObject({ status: "authenticated" })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
  })
  it("does not block clearance or cancellation on delayed reminder delivery", async () => {
    vi.useFakeTimers()
    let release!: () => void
    setLoginVerificationPresenter(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ presented: false })
        }),
    )
    vi.mocked(waitForTabComplete).mockRejectedValueOnce(
      new ProtectionPageTimeoutError(),
    )
    const result = browserOAuthContext.authenticate({
      origin,
      requestId: "delayed-reminder",
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    release()
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
  })
  it("continues page clearance when reminder delivery rejects", async () => {
    vi.useFakeTimers()
    const present = vi.fn().mockRejectedValue(new Error("Reminder unavailable"))
    setLoginVerificationPresenter(present)
    vi.mocked(waitForTabComplete).mockRejectedValueOnce(
      new ProtectionPageTimeoutError(),
    )

    const result = browserOAuthContext.authenticate({
      origin,
      requestId: "failed-reminder",
    })
    await vi.runAllTimersAsync()

    await expect(result).resolves.toMatchObject({ status: "authenticated" })
    expect(present).toHaveBeenCalledExactlyOnceWith("failed-reminder")
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
  })
  it("ends a stalled page check when the manual verification budget expires", async () => {
    vi.useFakeTimers()
    let guardSignal: AbortSignal | undefined
    vi.mocked(waitForTabComplete)
      .mockRejectedValueOnce(new ProtectionPageTimeoutError())
      .mockImplementation((_tabId, options) => {
        guardSignal = options?.signal
        return new Promise(() => {})
      })
    const result = browserOAuthContext.authenticate({
      origin,
      requestId: "stalled-protection",
    })
    await vi.advanceTimersByTimeAsync(46_000)

    await expect(result).resolves.toEqual({
      status: "interaction_required",
      reason: "verification_required",
    })
    expect(guardSignal?.aborted).toBe(true)
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.map(
        ([, message]) => message.action,
      ),
    ).toEqual([actions.clear])
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    expect(getLoginVerificationContext("stalled-protection")).toBeUndefined()
  })
  it("honors the existing reminder's manual deadline when it opens during a pending protection check", async () => {
    vi.useFakeTimers()
    let release!: () => void
    const clearing = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.mocked(waitForTabComplete)
      .mockRejectedValueOnce(new ProtectionPageTimeoutError())
      .mockImplementation(() => clearing)
    const result = browserOAuthContext.authenticate({
      origin,
      requestId: "late-manual-open",
    })
    await vi.advanceTimersByTimeAsync(40_000)
    getLoginVerificationContext("late-manual-open")?.reserveManualWait?.()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browserApi.removeWindow).not.toHaveBeenCalled()
    release()
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
  })
  it.each([false, true])(
    "checks the current verification deadline after a slow origin assertion (extended=%s)",
    async (extended) => {
      vi.useFakeTimers()
      vi.mocked(waitForTabComplete)
        .mockRejectedValueOnce(new ProtectionPageTimeoutError())
        .mockImplementationOnce(async () => {
          browserApi.getTab.mockImplementationOnce(
            () =>
              new Promise((resolve) =>
                setTimeout(() => resolve(loginTab), 45_000),
              ),
          )
        })
      const requestId = "slow-final-origin"
      const result = browserOAuthContext.authenticate({ origin, requestId })
      await vi.advanceTimersByTimeAsync(40_000)
      if (extended)
        getLoginVerificationContext(requestId)?.reserveManualWait?.()
      await vi.advanceTimersByTimeAsync(6_000)

      if (extended) {
        await expect(result).resolves.toMatchObject({ status: "authenticated" })
      } else {
        await expect(result).resolves.toEqual({
          status: "interaction_required",
          reason: "verification_required",
        })
        expect(
          browserApi.sendTabMessageWithRetry.mock.calls.map(
            ([, message]) => message.action,
          ),
        ).toEqual([actions.clear])
      }
      expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    },
  )
  it.each(["initial", "api-fallback"])(
    "does not report an uncertain password submission when %s protection never clears",
    async (phase) => {
      vi.useFakeTimers()
      if (phase === "api-fallback") {
        vi.mocked(waitForTabComplete).mockResolvedValueOnce(undefined)
        browserApi.sendTabMessageWithRetry
          .mockReset()
          .mockResolvedValue({ kind: PASSWORD_UI_KINDS.Fallback })
      }
      vi.mocked(waitForTabComplete).mockRejectedValue(
        new ProtectionPageTimeoutError(),
      )
      const result = createBrowserPasswordContext({
        id: "blocked-password",
        concurrencyKey: "blocked-password",
        displayName: "Password",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "blocked-password",
        expectedIdentity: "user-1",
      })
      await vi.advanceTimersByTimeAsync(60_000)
      await expect(result).resolves.toEqual({
        status: "interaction_required",
        reason: "verification_required",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.every(
          ([, message]) =>
            message.action === "password-clear" ||
            (phase === "api-fallback" &&
              message.phase === PASSWORD_UI_PHASES.Prepare),
        ),
      ).toBe(true)
    },
  )
  it("waits for protection again before password submission and still submits only once", async () => {
    vi.useFakeTimers()
    let blocked = true
    vi.mocked(waitForTabComplete)
      .mockResolvedValueOnce(undefined)
      .mockImplementation(async () => {
        if (blocked) throw new ProtectionPageTimeoutError()
      })
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) => {
        if (message.phase === PASSWORD_UI_PHASES.Prepare)
          return { kind: PASSWORD_UI_KINDS.Ready }
        return { status: "authenticated", identity: "user-1" }
      })
    const result = createBrowserPasswordContext({
      id: "protected-password",
      concurrencyKey: "protected-password",
      displayName: "Password",
      loginPath: "/login",
      uiAction: "password-ui",
      loginAction: "password-api",
      clearEvidenceAction: "password-clear",
      credentials: { username: "alice", password: "secret" },
    }).authenticate({
      origin,
      requestId: "protected-password",
      expectedIdentity: "user-1",
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.phase === PASSWORD_UI_PHASES.Submit,
      ),
    ).toHaveLength(0)
    expect(getLoginVerificationContext("protected-password")).toBeDefined()
    blocked = false
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.phase === PASSWORD_UI_PHASES.Submit,
      ),
    ).toHaveLength(1)
  })
  it("captures native login evidence in the document loaded by protection clearance", async () => {
    vi.useFakeTimers()
    let documentGeneration = 0
    let observedDocument: number | undefined
    let completeObservation:
      ((value: AccountLoginResult | null) => void) | undefined
    const dispose = vi.fn(async () => completeObservation?.(null))
    vi.mocked(waitForTabComplete)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async () => {
        // Page-world observers settle on pagehide when clearance reloads.
        completeObservation?.(null)
        documentGeneration++
      })
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) => {
        if (message.phase === PASSWORD_UI_PHASES.Prepare)
          return { kind: PASSWORD_UI_KINDS.Ready }
        if (message.phase === PASSWORD_UI_PHASES.Submit) {
          if (observedDocument === documentGeneration)
            completeObservation?.({
              status: "authenticated",
              identity: "user-1",
              evidence: { checkedIn: true },
            })
          return { kind: PASSWORD_UI_KINDS.Submitted }
        }
        return { status: "uncertain", reason: "verification_required" }
      })
    const login = createBrowserPasswordContext({
      id: "reloaded-password",
      concurrencyKey: "reloaded-password",
      displayName: "Password",
      loginPath: "/login",
      uiAction: "password-ui",
      loginAction: "password-api",
      clearEvidenceAction: "password-clear",
      credentials: { username: "alice", password: "secret" },
      observeNativeLogin: async () => {
        observedDocument = documentGeneration
        const result = new Promise<AccountLoginResult | null>((resolve) => {
          completeObservation = resolve
        })
        return { result, dispose }
      },
    }).authenticate({
      origin,
      requestId: "reloaded-password",
      expectedIdentity: "user-1",
    })
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(login).resolves.toEqual({
      status: "authenticated",
      identity: "user-1",
      evidence: { checkedIn: true },
    })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.map(
        ([, message]) => message.phase,
      ),
    ).toEqual([PASSWORD_UI_PHASES.Prepare, PASSWORD_UI_PHASES.Submit])
    expect(dispose).toHaveBeenCalledOnce()
  })
  it.each(["abort", "window", "tab"])(
    "cancels a protection continuation when its owner closes (%s)",
    async (cause) => {
      vi.useFakeTimers()
      vi.mocked(waitForTabComplete).mockRejectedValue(
        new ProtectionPageTimeoutError(),
      )
      const controller = new AbortController()
      const requestId = `cancel-protection-${cause}`
      const result = browserOAuthContext.authenticate({
        origin,
        requestId,
        abortSignal: controller.signal,
      })
      await vi.advanceTimersByTimeAsync(1_000)
      removalListeners.window?.(99)
      removalListeners.tab?.(99)
      await vi.advanceTimersByTimeAsync(1)
      expect(browserApi.removeWindow).not.toHaveBeenCalled()
      expect(getLoginVerificationContext(requestId)).toBeDefined()
      if (cause === "abort") controller.abort()
      else if (cause === "window") removalListeners.window?.(7)
      else removalListeners.tab?.(11)
      await vi.advanceTimersByTimeAsync(1)
      await expect(result).resolves.toMatchObject({ status: "cancelled" })
      expect(getLoginVerificationContext(requestId)).toBeUndefined()
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.some(
          ([, message]) => message.action === actions.prepare,
        ),
      ).toBe(false)
    },
  )
  it.each([false, true])(
    "continues the same OAuth session after manual protection clearance (callback=%s)",
    async (afterCallback) => {
      vi.useFakeTimers()
      let blocked = true
      const guard = vi.mocked(waitForTabComplete)
      if (afterCallback) guard.mockResolvedValueOnce(undefined)
      guard.mockImplementation(async () => {
        if (blocked) throw new ProtectionPageTimeoutError()
      })
      const requestId = `manual-protection-${afterCallback}`
      const presenter = vi.fn(async () => ({ presented: true }))
      setLoginVerificationPresenter(presenter)
      const result = browserOAuthContext.authenticate({
        origin,
        requestId,
        expectedIdentity: "user-1",
        attended: false,
      })
      await vi.advanceTimersByTimeAsync(1_000)
      expect(presenter).toHaveBeenCalledWith(requestId)
      expect(getLoginVerificationContext(requestId)?.tabId).toBe(11)
      expect(browserApi.removeWindow).not.toHaveBeenCalled()
      blocked = false
      await vi.advanceTimersByTimeAsync(1_000)
      await expect(result).resolves.toMatchObject({ status: "authenticated" })
      expect(browserApi.createWindow).toHaveBeenCalledOnce()
      expect(browserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({ focused: false }),
      )
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === actions.prepare,
        ),
      ).toHaveLength(1)
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === actions.complete,
        ),
      ).toHaveLength(1)
      expect(getLoginVerificationContext(requestId)).toBeUndefined()
    },
  )
  it("waits for the shared page protection guard before starting OAuth", async () => {
    let release!: () => void
    vi.mocked(waitForTabComplete).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const result = browserOAuthContext.authenticate({
      origin,
      expectedIdentity: "user-1",
      requestId: "wait-protection",
    })
    await vi.waitFor(() => expect(waitForTabComplete).toHaveBeenCalled())
    expect(browserApi.sendTabMessageWithRetry).not.toHaveBeenCalled()
    release()
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
  })
  it.each([false, true])(
    "preserves protection timeout before/after callback (after=%s)",
    async (afterCallback) => {
      vi.useFakeTimers()
      const guard = vi.mocked(waitForTabComplete)
      if (afterCallback) guard.mockResolvedValueOnce(undefined)
      guard.mockRejectedValue(new ProtectionPageTimeoutError())
      const result = browserOAuthContext.authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: `guard-${afterCallback}`,
      })
      await vi.advanceTimersByTimeAsync(60_000)
      await expect(result).resolves.toMatchObject({
        status: afterCallback ? "uncertain" : "interaction_required",
        reason: "verification_required",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === actions.complete,
        ),
      ).toHaveLength(0)
    },
  )
  it.each([
    ["prepare", false, "interaction_required"],
    ["prepare", true, "uncertain"],
    ["complete", false, "uncertain"],
  ] as const)(
    "handles protection centrally at %s with mutationRisk=%s",
    async (phase, mutationRisk, expectedStatus) => {
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message) => {
          if (message.action === actions[phase])
            return {
              success: false,
              reason: "verification_required",
              mutationRisk,
            }
          if (message.action === actions.prepare)
            return { success: true, authorizationUrl }
          return { success: true }
        })
      await expect(
        browserOAuthContext.authenticate({
          origin,
          expectedIdentity: "user-1",
          requestId: `protected-${phase}-${mutationRisk}`,
        }),
      ).resolves.toMatchObject({
        status: expectedStatus,
        reason: "verification_required",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === actions[phase],
        ),
      ).toHaveLength(1)
      expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    },
  )
  it.each(["page", "content", "capture"] as const)(
    "closes an active login cancelled during %s wait without accepting late work",
    async (phase) => {
      if (phase === "content") vi.useFakeTimers()
      const controller = new AbortController()
      let release!: () => void
      let waiting = false
      const pending = new Promise<void>((resolve) => {
        release = resolve
      })
      let flow = testFlow
      if (phase === "page")
        browserApi.getTab.mockImplementation(async () => {
          waiting = true
          return { ...loginTab, status: "loading" }
        })
      if (phase === "content")
        browserApi.sendTabMessageWithRetry
          .mockReset()
          .mockImplementation(async () => {
            waiting = true
            await pending
            return { success: true, authorizationUrl }
          })
      if (phase === "capture")
        flow = {
          ...testFlow,
          captureCredential: async () => {
            waiting = true
            await pending
            return { cookie: "session=late" }
          },
        }
      const started = createBrowserOAuthContext(flow).authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: `cancel-${phase}`,
        abortSignal: controller.signal,
        captureCredential: phase === "capture",
      })
      await vi.waitFor(() => expect(waiting).toBe(true))
      controller.abort()
      if (phase === "content") {
        // The stalled content reply also holds cleanup until its existing deadline.
        await vi.advanceTimersByTimeAsync(2_999)
        expect(browserApi.removeWindow).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
      }
      await expect(started).resolves.toMatchObject({ status: "cancelled" })
      expect(browserApi.removeWindow).toHaveBeenCalledOnce()
      const navigations = browserApi.updateTab.mock.calls.length
      release()
      await Promise.resolve()
      await Promise.resolve()
      expect(browserApi.updateTab).toHaveBeenCalledTimes(navigations)
      if (phase === "content") expect(vi.getTimerCount()).toBe(0)
    },
  )

  it("cancels a queued caller promptly without cancelling the session holder", async () => {
    let release!: () => void
    const opening = new Promise<void>((resolve) => {
      release = resolve
    })
    browserApi.createWindow.mockImplementationOnce(async () => {
      await opening
      return { id: 7, tabs: [loginTab] }
    })
    const first = browserOAuthContext.authenticate({
      origin,
      expectedIdentity: "user-1",
      requestId: "holder",
    })
    const controller = new AbortController()
    let outcome: unknown
    const second = browserOAuthContext
      .authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: "queued",
        abortSignal: controller.signal,
      })
      .then((value) => {
        outcome = value
        return value
      })
    controller.abort()
    try {
      await vi.waitFor(
        () => expect(outcome).toMatchObject({ status: "cancelled" }),
        { timeout: 150 },
      )
      expect(browserApi.createWindow).toHaveBeenCalledOnce()
    } finally {
      release()
      await first
      await second
    }
    await expect(first).resolves.toMatchObject({ status: "authenticated" })
    expect(browserApi.createWindow).toHaveBeenCalledOnce()
  })

  it("cleans up the request's observed session before closing a cancelled fallback login", async () => {
    const controller = new AbortController()
    const flow: BrowserOAuthFlow<{ completed: boolean }> = {
      ...testFlow,
      captureCredential: async () => {
        controller.abort()
        return { cookie: "session=observed" }
      },
    }
    await expect(
      createBrowserOAuthContext(flow).authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: "cancel-observed",
        abortSignal: controller.signal,
        captureCredential: true,
      }),
    ).resolves.toMatchObject({ status: "cancelled" })
    const clearIndex = browserApi.sendTabMessageWithRetry.mock.calls.findIndex(
      ([, message]) =>
        message.action === actions.clear &&
        message.requestId === "cancel-observed",
    )
    expect(clearIndex).toBeGreaterThanOrEqual(0)
    expect(
      browserApi.sendTabMessageWithRetry.mock.invocationCallOrder[clearIndex],
    ).toBeLessThan(browserApi.removeWindow.mock.invocationCallOrder[0]!)
  })

  it("closes a window created after its session holder cancels", async () => {
    let release!: () => void
    const opening = new Promise<void>((resolve) => {
      release = resolve
    })
    browserApi.createWindow.mockImplementationOnce(async () => {
      await opening
      return { id: 7, tabs: [loginTab] }
    })
    const controller = new AbortController()
    const pending = browserOAuthContext.authenticate({
      origin,
      expectedIdentity: "user-1",
      requestId: "cancel-opening",
      abortSignal: controller.signal,
    })
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledOnce(),
    )
    controller.abort()
    release()
    await expect(pending).resolves.toMatchObject({ status: "cancelled" })
    await vi.waitFor(() =>
      expect(browserApi.removeWindow).toHaveBeenCalledWith(7),
    )
  })

  it("stops a cancelled login before a late preparation can navigate", async () => {
    const controller = new AbortController()
    browserApi.updateTab.mockClear()
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) => {
        if (message.action === actions.prepare) {
          controller.abort()
          return { success: true, authorizationUrl }
        }
        return { success: true, identity: "user-1", completed: true }
      })
    await expect(
      browserOAuthContext.authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: "cancel-preparation",
        abortSignal: controller.signal,
      }),
    ).resolves.toMatchObject({ status: "cancelled" })
    expect(browserApi.updateTab).not.toHaveBeenCalled()
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.some(
        ([, message]) => message.action === actions.complete,
      ),
    ).toBe(false)
  })

  it("does not open a login window for an already cancelled caller", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      browserOAuthContext.authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: "cancelled-before-login",
        abortSignal: controller.signal,
      }),
    ).resolves.toMatchObject({ status: "cancelled" })
    expect(browserApi.createWindow).not.toHaveBeenCalled()
  })

  it("captures the verified login tab's own session Cookie before closing it", async () => {
    cookieCapture.stores.mockResolvedValue([
      { id: "other", tabIds: [99] },
      { id: "login-partition", tabIds: [11] },
    ])
    cookieCapture.header.mockImplementation(async (_url, options) => {
      expect(options.storeId).toBe("login-partition")
      expect(browserApi.removeWindow).not.toHaveBeenCalled()
      return { header: "waf=protection; session=verified-login" }
    })
    const result = await browserOAuthContext.authenticate({
      origin,
      expectedIdentity: "user-1",
      requestId: "capture",
      captureCredential: true,
    })
    expect(result).toMatchObject({
      status: "authenticated",
      identity: "user-1",
      credential: { cookie: "session=verified-login" },
    })
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
  })

  it.each([
    {
      name: "the login partition is missing",
      stores: [{ id: "other", tabIds: [99] }],
      header: "session=other",
    },
    {
      name: "Cookie permission is missing",
      stores: [{ id: "login", tabIds: [11] }],
      header: "",
      failureReason: "permissionDenied",
    },
    {
      name: "the session is empty",
      stores: [{ id: "login", tabIds: [11] }],
      header: "waf=protection; session=",
    },
    {
      name: "the session is ambiguous",
      stores: [{ id: "login", tabIds: [11] }],
      header: "session=first; session=second",
    },
  ])("does not export credentials when $name", async (scenario) => {
    cookieCapture.stores.mockResolvedValue(scenario.stores)
    cookieCapture.header.mockResolvedValue({
      header: scenario.header,
      failureReason:
        "failureReason" in scenario ? scenario.failureReason : undefined,
    })
    await expect(
      browserOAuthContext.authenticate({
        origin,
        expectedIdentity: "user-1",
        requestId: "unavailable-cookie",
        captureCredential: true,
      }),
    ).resolves.toEqual({ status: "uncertain" })
    expect(browserApi.removeWindow).toHaveBeenCalledOnce()
    if (scenario.stores[0]?.id === "other")
      expect(cookieCapture.header).not.toHaveBeenCalled()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(waitForTabComplete).mockReset().mockResolvedValue(undefined)
    vi.mocked(waitForTabDocumentReady).mockReset().mockResolvedValue(undefined)
    setLoginVerificationPresenter(async () => ({ presented: false }))
    cookieCapture.stores.mockReset()
    cookieCapture.header.mockReset()
    getPreferences.mockReset()
    getPreferences.mockResolvedValue({})
    browserApi.isAllowedIncognitoAccess.mockResolvedValue(false)
    browserApi.removeWindow.mockReset()
    browserApi.queryTabs.mockReset()
    tabUpdatedListeners.length = 0
    hasCookieReadPermissionForUrl.mockResolvedValue(false)
    browserApi.createWindow.mockReset()
    browserApi.createWindow.mockResolvedValue({
      id: 7,
      tabs: [loginTab],
    })
    browserApi.getTab.mockReset()
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length > 0 ? completedTab : loginTab,
    )
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry
      .mockResolvedValueOnce({
        success: true,
        authorizationUrl,
      })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })
  })

  it.each([
    [null, "uncertain"],
    [{ status: "unexpected" }, "uncertain"],
    [
      { status: "authenticated", identity: "another-user" },
      "identity_mismatch",
    ],
    [{ status: "unsupported" }, "unsupported"],
    [{ status: "failed" }, "failed"],
    [{ status: "interaction_required" }, "interaction_required"],
    [{ status: "identity_mismatch" }, "identity_mismatch"],
    [{ status: "uncertain" }, "uncertain"],
  ] as const)(
    "preserves safe password outcome %j without replaying credentials",
    async (reply, outcome) => {
      browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValue(reply)
      const result = await createBrowserPasswordContext({
        id: "password-result",
        concurrencyKey: "password-result",
        displayName: "Password",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "outcome",
        expectedIdentity: "user-1",
      })
      expect(result).toEqual({ status: outcome })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === "password-ui",
        ),
      ).toHaveLength(1)
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.some(
          ([, message]) => message.action === "password-api",
        ),
      ).toBe(false)
    },
  )

  it("keeps the password operation registered until the native interaction completes", async () => {
    let complete!: (value: unknown) => void
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation((_id, message) =>
        message.action === "password-ui"
          ? new Promise((resolve) => {
              complete = resolve
            })
          : Promise.resolve({ status: "cancelled" }),
      )
    const result = createBrowserPasswordContext({
      id: "reminder",
      concurrencyKey: "reminder",
      displayName: "Reminder",
      loginPath: "/login",
      uiAction: "password-ui",
      loginAction: "password-api",
      clearEvidenceAction: "password-clear",
      credentials: { username: "alice", password: "secret" },
    }).authenticate({
      origin,
      requestId: "reminder",
      expectedIdentity: "user-1",
    })
    await vi.waitFor(() =>
      expect(getLoginVerificationContext("reminder")).toBeDefined(),
    )
    const context = getLoginVerificationContext("reminder")!
    expect(context.tabId).toBe(11)
    context.reserveManualWait?.()
    context.reserveManualWait?.()
    complete({ status: "authenticated", identity: "user-1" })
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
    expect(getLoginVerificationContext("reminder")).toBeUndefined()
  })
  it.each([null, undefined, "not a record"])(
    "rejects malformed Sub2API OAuth completion %j",
    (response) => {
      const flow = createSub2ApiOAuthFlow({
        origin,
        requestId: "invalid",
        provider: "google",
        loginPath: "/login",
      })
      expect(flow.parseCompletion(response)).toEqual({
        status: BROWSER_OAUTH_COMPLETION_STATUS.Invalid,
      })
    },
  )
  it("bounds the wait for a user to sign out of a shared session", async () => {
    vi.useFakeTimers()
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry.mockResolvedValue({
      kind: PASSWORD_UI_KINDS.Manual,
      reason: PASSWORD_UI_REASONS.Session,
    })
    let finished = false
    const result = createBrowserPasswordContext({
      id: "shared-timeout",
      concurrencyKey: "shared-timeout",
      displayName: "Shared",
      loginPath: "/login",
      uiAction: "password-ui",
      loginAction: "password-api",
      clearEvidenceAction: "password-clear",
      credentials: { username: "alice", password: "secret" },
    })
      .authenticate({
        origin,
        requestId: "shared-timeout",
        expectedIdentity: "user-1",
      })
      .then((value) => {
        finished = true
        return value
      })
    await vi.advanceTimersByTimeAsync(46_000)
    expect(finished).toBe(true)
    await expect(result).resolves.toMatchObject({
      status: "interaction_required",
      reason: "session_conflict",
    })
  })

  it.each([true, false, null])(
    "executes password login with incognito access %s without an OAuth redirect",
    async (allowed) => {
      browserApi.isAllowedIncognitoAccess.mockResolvedValueOnce(allowed)
      browserApi.sendTabMessageWithRetry.mockReset()
      browserApi.sendTabMessageWithRetry.mockResolvedValue({
        status: "authenticated",
        identity: "user-1",
      })
      const result = await createBrowserPasswordContext({
        id: "example-password",
        concurrencyKey: "example-session",
        displayName: "Example",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-login",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "password-run",
        expectedIdentity: "user-1",
      })
      expect(result).toEqual({
        status: "authenticated",
        identity: "user-1",
        evidence: {},
      })
      expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          action: "password-ui",
          phase: PASSWORD_UI_PHASES.Prepare,
          origin,
          requestId: "password-run",
          expectedIdentity: "user-1",
        }),
        expect.anything(),
      )
      expect(browserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({ incognito: allowed === true }),
      )
      expect(browserApi.updateTab).not.toHaveBeenCalled()
      expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
    },
  )

  it.each(["before", "after"] as const)(
    "classifies native failure %s credential dispatch without exposing exception text",
    async (stage) => {
      const native = createBrowserPasswordContext({
        id: "native-failure",
        concurrencyKey: "example-session",
        displayName: "Example",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-login",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      })
      if (stage === "before")
        browserApi.createWindow.mockRejectedValue(new Error("secret"))
      else
        browserApi.sendTabMessageWithRetry
          .mockReset()
          .mockRejectedValueOnce(new Error("secret"))
          .mockResolvedValue({ status: "cancelled" })
      await expect(
        native.authenticate({
          origin,
          requestId: "failure-run",
          expectedIdentity: "user-1",
        }),
      ).resolves.toEqual({
        status: stage === "before" ? "failed" : "uncertain",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.filter(
          ([, message]) => message.action === "password-ui",
        ),
      ).toHaveLength(stage === "before" ? 0 : 1)
    },
  )

  it.each([false, true])(
    "only permits resetting an unshared private session (other same-origin tab=%s)",
    async (shared) => {
      browserApi.getTab.mockResolvedValue({ ...loginTab, incognito: true })
      browserApi.queryTabs.mockResolvedValue(
        shared ? [{ id: 99, incognito: true, url: origin + "/console" }] : [],
      )
      browserApi.sendTabMessageWithRetry.mockReset()
      browserApi.sendTabMessageWithRetry.mockResolvedValue({
        status: "authenticated",
        identity: "user-1",
      })
      await createBrowserPasswordContext({
        id: "isolation",
        concurrencyKey: "isolation",
        displayName: "Isolation",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "isolation",
        expectedIdentity: "user-1",
        sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
      })
      expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          phase: PASSWORD_UI_PHASES.Prepare,
          sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
          canResetSession: !shared,
        }),
        expect.anything(),
      )
    },
  )

  it("preserves a private session that becomes shared during protection clearance", async () => {
    browserApi.getTab.mockResolvedValue({ ...loginTab, incognito: true })
    browserApi.queryTabs.mockResolvedValue([])
    vi.mocked(waitForTabComplete).mockImplementationOnce(async () => {
      browserApi.queryTabs.mockResolvedValue([
        { id: 99, incognito: true, url: origin + "/console" },
      ])
    })
    let loggedOut = false
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) => {
        if (message.phase === PASSWORD_UI_PHASES.Prepare) {
          loggedOut = message.canResetSession
          return { status: "cancelled" }
        }
        return { success: true }
      })
    await createBrowserPasswordContext({
      id: "shared-during-clearance",
      concurrencyKey: "shared-during-clearance",
      displayName: "Password",
      loginPath: "/login",
      uiAction: "password-ui",
      loginAction: "password-api",
      clearEvidenceAction: "password-clear",
      credentials: { username: "alice", password: "secret" },
    }).authenticate({
      origin,
      requestId: "shared-during-clearance",
      expectedIdentity: "user-1",
      sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
    })
    expect(loggedOut).toBe(false)
    expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledWith(
      11,
      expect.objectContaining({
        phase: PASSWORD_UI_PHASES.Prepare,
        canResetSession: false,
      }),
      expect.anything(),
    )
  })

  it("observes a native login after navigation loses its submit reply without API fallback", async () => {
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry.mockImplementation(
      async (_id, message) => {
        if (message.phase === PASSWORD_UI_PHASES.Prepare)
          return { kind: PASSWORD_UI_KINDS.Ready }
        if (message.phase === PASSWORD_UI_PHASES.Submit)
          throw new Error("Port closed during navigation")
        if (message.phase === PASSWORD_UI_PHASES.Observe)
          return { status: "authenticated", identity: "user-1" }
        return { status: "cancelled" }
      },
    )
    await expect(
      createBrowserPasswordContext({
        id: "ui",
        concurrencyKey: "ui",
        displayName: "UI",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({ origin, requestId: "ui", expectedIdentity: "user-1" }),
    ).resolves.toMatchObject({ status: "authenticated" })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.action === "password-api",
      ),
    ).toHaveLength(0)
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.phase === PASSWORD_UI_PHASES.Submit,
      ),
    ).toHaveLength(1)
  })

  it("keeps a verification-required API fallback in the same UI session without another login", async () => {
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry.mockImplementation(
      async (_id, message) => {
        if (message.phase === PASSWORD_UI_PHASES.Prepare)
          return { kind: PASSWORD_UI_KINDS.Fallback }
        if (message.action === "password-api")
          return { status: "interaction_required" }
        if (message.phase === PASSWORD_UI_PHASES.Observe)
          return { status: "authenticated", identity: "user-1" }
        return { status: "cancelled" }
      },
    )
    await expect(
      createBrowserPasswordContext({
        id: "fallback",
        concurrencyKey: "fallback",
        displayName: "Fallback",
        loginPath: "/login",
        uiAction: "password-ui",
        loginAction: "password-api",
        clearEvidenceAction: "password-clear",
        credentials: { username: "alice", password: "secret" },
      }).authenticate({
        origin,
        requestId: "fallback",
        expectedIdentity: "user-1",
      }),
    ).resolves.toMatchObject({ status: "authenticated" })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.action === "password-api",
      ),
    ).toHaveLength(1)
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.some(
        ([, message]) => message.phase === PASSWORD_UI_PHASES.Submit,
      ),
    ).toBe(false)
  })

  it("verifies login without cookie permissions or exporting credentials", async () => {
    browserApi.isAllowedIncognitoAccess.mockResolvedValue(true)
    await expect(
      browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "request-1",
      }),
    ).resolves.toEqual({
      status: BROWSER_OAUTH_STATUS.Authenticated,
      identity: "user-1",
      evidence: { completed: true },
    })
    expect(hasCookieReadPermissionForUrl).not.toHaveBeenCalled()
    expect(browserApi.getBrowserCookie).not.toHaveBeenCalled()
    expect(browserApi.setBrowserCookie).not.toHaveBeenCalled()
    expect(browserApi.removeBrowserCookie).not.toHaveBeenCalled()
    expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
  })

  it.each([
    { attended: false, focused: false },
    { attended: true, focused: true },
    { attended: undefined, focused: true },
  ])(
    "opens the OAuth window with focused=$focused when attended=$attended",
    async ({ attended, focused }) => {
      await expect(
        browserOAuthContext.authenticate({
          origin,
          requestId: "window-focus",
          attended,
        }),
      ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Authenticated })
      expect(browserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({ focused }),
      )
      expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
    },
  )

  it.each([
    { stored: {}, width: 600, height: 720 },
    {
      stored: { tempWindowFallback: { windowWidth: 900, windowHeight: 800 } },
      width: 900,
      height: 800,
    },
  ])(
    "uses temporary-window dimensions $width x $height",
    async ({ stored, width, height }) => {
      getPreferences.mockResolvedValue(stored)
      await expect(
        browserOAuthContext.authenticate({ origin, requestId: "window-size" }),
      ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Authenticated })
      expect(browserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({ width, height }),
      )
    },
  )

  it("supports first-time OAuth when no existing identity is expected", async () => {
    await expect(
      browserOAuthContext.authenticate({
        origin,
        requestId: "request-1",
      }),
    ).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
      identity: "user-1",
    })
  })

  it.each(["unsupported", "interaction_required", "uncertain"] as const)(
    "preserves a preparation outcome of %s without navigating or completing",
    async (status) => {
      const context = createBrowserOAuthContext({
        ...testFlow,
        parsePreparation: () => ({ status }),
      })
      await expect(
        context.authenticate({
          origin,
          requestId: "blocked",
          expectedIdentity: "user-1",
        }),
      ).resolves.toEqual({ status })
      expect(browserApi.updateTab).not.toHaveBeenCalled()
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual([actions.prepare, actions.clear])
      expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
    },
  )

  it.each([true, false])(
    "runs Sub2API backend-owned redirects and checks the saved identity (matches: %s)",
    async (matching) => {
      const requestId = "sub2api-login"
      const startUrl = buildSub2ApiOAuthStartUrl(origin, "google", requestId)
      const flow = createSub2ApiOAuthFlow({
        origin,
        requestId,
        provider: "google",
        loginPath: "/login",
      })
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? {
              ...loginTab,
              url: origin + "/dashboard?all_api_hub_login=" + requestId,
            }
          : loginTab,
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockResolvedValueOnce({ success: true, authorizationUrl: startUrl })
        .mockResolvedValueOnce({ success: true, identity: "17" })
        .mockResolvedValue({ success: true })

      await expect(
        createBrowserOAuthContext(flow).authenticate({
          origin,
          requestId,
          expectedIdentity: matching ? "17" : "18",
        }),
      ).resolves.toMatchObject({
        status: matching ? "authenticated" : "identity_mismatch",
      })
      expect(browserApi.updateTab).toHaveBeenCalledExactlyOnceWith(11, {
        url: startUrl,
        active: true,
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual([
        flow.prepareAction,
        flow.completeAction,
        ...(matching ? [] : [flow.clearEvidenceAction]),
      ])
    },
  )

  it("preserves an interactive completion without marking the browser login verified", async () => {
    const context = createBrowserOAuthContext({
      ...testFlow,
      parseCompletion: () => ({ status: "interaction_required" }),
    })
    await expect(
      context.authenticate({
        origin,
        requestId: "pending-completion",
        expectedIdentity: "user-1",
      }),
    ).resolves.toEqual({ status: "interaction_required" })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.map(
        ([, message]) => message.action,
      ),
    ).toEqual([actions.prepare, actions.complete, actions.clear])
  })

  it("waits for an unavailable content receiver before preparing OAuth", async () => {
    vi.useFakeTimers()
    const actual = await vi.importActual<
      typeof import("~/utils/browser/runtimeMessages")
    >("~/utils/browser/runtimeMessages")
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          "Could not establish connection. Receiving end does not exist.",
        ),
      )
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })
    vi.stubGlobal("browser", { tabs: { sendMessage } })
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(actual.sendTabMessageWithRetry)

    const result = authenticate()
    await vi.advanceTimersByTimeAsync(400)
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
    expect(sendMessage).toHaveBeenCalledTimes(3)
  })

  it("preserves uncertainty without replaying preparation after a dispatched message loses its response", async () => {
    const actual = await vi.importActual<
      typeof import("~/utils/browser/runtimeMessages")
    >("~/utils/browser/runtimeMessages")
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("The message port closed before a response was received."),
      )
      .mockResolvedValue({ success: true })
    vi.stubGlobal("browser", { tabs: { sendMessage } })
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(actual.sendTabMessageWithRetry)

    await expect(authenticate()).resolves.toMatchObject({ status: "uncertain" })
    expect(
      sendMessage.mock.calls.filter(
        ([, message]) => message.action === actions.prepare,
      ),
    ).toHaveLength(1)
    expect(browserApi.updateTab).not.toHaveBeenCalled()
  })

  it.each([
    ["agentrouter", ACCOUNT_LOGIN_PROVIDERS.Github, "GitHub"],
    ["new-api", NEW_API_OAUTH_PROVIDERS.Github, "GitHub"],
    ["new-api", NEW_API_OAUTH_PROVIDERS.Discord, "Discord"],
    ["new-api", NEW_API_OAUTH_PROVIDERS.Oidc, "OIDC"],
    ["sub2api", "github", "GitHub"],
    ["sub2api", "google", "Google"],
    ["sub2api", "linuxdo", "Linux DO"],
    ["sub2api", "oidc", "OIDC"],
    ["sub2api", "dingtalk", "DingTalk"],
    ["sub2api", "wechat", "WeChat"],
  ] as const)(
    "reports a challenge without granting consent for %s %s",
    async (adapter, provider, label) => {
      vi.useFakeTimers()
      const requestId = "passive-challenge"
      const loginPath = "/login"
      const flow =
        adapter === "agentrouter"
          ? createAgentRouterOAuthFlow(provider)
          : adapter === "new-api"
            ? createNewApiOAuthFlow({
                provider,
                loginPath,
                userIdHeader: "New-Api-User",
                completionPaths: ["/console"],
              })
            : createSub2ApiOAuthFlow({ provider, loginPath, origin, requestId })
      const endpoint =
        provider === NEW_API_OAUTH_PROVIDERS.Github
          ? "https://github.com/login/oauth/authorize"
          : provider === NEW_API_OAUTH_PROVIDERS.Discord
            ? "https://discord.com/oauth2/authorize"
            : "https://idp.example.invalid/authorize"
      const providerUrl =
        endpoint +
        (provider === "wechat"
          ? "?appid=client&state=signed"
          : "?client_id=client&state=signed") +
        (provider === NEW_API_OAUTH_PROVIDERS.Github
          ? "&scope=user%3Aemail"
          : "")
      const start =
        adapter === "sub2api"
          ? buildSub2ApiOAuthStartUrl(origin, provider, requestId)
          : providerUrl
      browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValue({
        success: true,
        authorizationUrl: start,
        clientId: "client",
        state: "signed",
      })
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? { ...loginTab, url: providerUrl }
          : loginTab,
      )
      simulatePersistentAuthorizationChallenge()
      const result = createBrowserOAuthContext<unknown>(flow).authenticate({
        origin,
        requestId,
        expectedIdentity: "17",
        attended: false,
      })
      await vi.advanceTimersByTimeAsync(20_000)
      // CAP only permits auto-start for a named request. Provider observations
      // must never carry the login's request ID into the guard handler.
      expect(
        vi.mocked(waitForTabDocumentReady).mock.calls.at(-1)?.[2]?.requestId,
      ).toBeUndefined()
      expect
        .soft(getLoginVerificationContext(requestId)?.authorization)
        .toMatchObject({ provider: label, account: "17", checkIn: false })
      await vi.advanceTimersByTimeAsync(25_000)
      await expect(result).resolves.toMatchObject({
        status: "interaction_required",
        reason: "authorization_verification_required",
      })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(([, m]) => m.action),
      ).toEqual([flow.prepareAction])
      expect(getLoginVerificationContext(requestId)).toBeUndefined()
    },
  )

  it.each(["stay", "redirect", "opened"])(
    "attributes Sub2API start and provider challenges separately: %s",
    async (mode) => {
      vi.useFakeTimers()
      const requestId = "start-challenge"
      const flow = createSub2ApiOAuthFlow({
        provider: "google",
        loginPath: "/login",
        origin,
        requestId,
      })
      const start = buildSub2ApiOAuthStartUrl(origin, "google", requestId)
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockResolvedValue({ success: true, authorizationUrl: start })
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? { ...loginTab, url: start }
          : loginTab,
      )
      simulatePersistentAuthorizationChallenge()
      simulatePersistentAuthorizationChallenge()
      const presenter = vi.fn(async () => ({ presented: true }))
      setLoginVerificationPresenter(presenter)
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId,
        expectedIdentity: "17",
      })
      await vi.advanceTimersByTimeAsync(22_000)
      const context = getLoginVerificationContext(requestId)!
      expect.soft(context.authorization?.provider).toBe("Sub2API")
      if (mode !== "stay") {
        if (mode === "opened") context.reserveManualWait?.()
        const tab = {
          ...loginTab,
          url: "https://idp.example/authorize?state=signed&client_id=client",
        }
        browserApi.getTab.mockResolvedValue(tab)
        tabUpdatedListeners.at(-1)?.(11, {}, tab)
        expect(context.authorization).toBeUndefined()
        await vi.advanceTimersByTimeAsync(19_999)
        expect(presenter).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(1)
        expect
          .soft(context.authorization?.provider)
          .toBe(mode === "opened" ? undefined : "Google")
      }
      await vi.advanceTimersByTimeAsync(100_000)
      await expect(result).resolves.toMatchObject({
        reason:
          mode === "stay"
            ? "verification_required"
            : "authorization_verification_required",
      })
      expect(presenter).toHaveBeenCalledTimes(mode === "redirect" ? 2 : 1)
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual(
        mode === "stay"
          ? [flow.prepareAction, flow.clearEvidenceAction]
          : [flow.prepareAction],
      )
    },
  )

  it.each(["login", "callback", "cancel"])(
    "stops a pending GitHub challenge check on %s without sending consent",
    async (destination) => {
      vi.useFakeTimers()
      const flow = createAgentRouterOAuthFlow(ACCOUNT_LOGIN_PROVIDERS.Github)
      const requestId = "github-redirect"
      const url =
        "https://github.com/login/oauth/authorize?client_id=client&state=signed&scope=user%3Aemail"
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockResolvedValueOnce({
          success: true,
          clientId: "client",
          state: "signed",
        })
        .mockResolvedValue({ success: true, userId: "17" })
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? { ...loginTab, url }
          : loginTab,
      )
      const aborted = simulatePersistentAuthorizationChallenge()
      const presenter = vi.fn()
      setLoginVerificationPresenter(presenter)
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId,
        attended: false,
        expectedIdentity: "17",
      })
      await vi.advanceTimersByTimeAsync(1000)
      if (destination === "cancel") removalListeners.tab?.(11)
      else {
        const tab = {
          ...loginTab,
          url:
            destination === "callback"
              ? origin + "/console/token"
              : "https://github.com/login?return_to=%2Flogin%2Foauth%2Fauthorize",
        }
        browserApi.getTab.mockResolvedValue(tab)
        tabUpdatedListeners.at(-1)?.(11, {}, tab)
      }
      await vi.advanceTimersByTimeAsync(44_000)
      expect(aborted).toHaveBeenCalledOnce()
      expect(presenter).not.toHaveBeenCalled()
      expect(waitForTabDocumentReady).toHaveBeenCalledOnce()
      if (destination === "login")
        await expect(result).resolves.toEqual({
          status: "interaction_required",
          message: "Authentication timed out.",
        })
      else
        await expect(result).resolves.toMatchObject({
          status: destination === "callback" ? "authenticated" : "cancelled",
        })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(([, m]) => m.action),
      ).toEqual(
        destination === "callback"
          ? [flow.prepareAction, flow.completeAction]
          : [flow.prepareAction],
      )
    },
  )

  it("does not dispatch consent when the origin check finishes during timeout cleanup", async () => {
    vi.useFakeTimers()
    const flow = createAgentRouterOAuthFlow(ACCOUNT_LOGIN_PROVIDERS.LinuxDo, {
      account: "17",
      checkIn: true,
    })
    const provider = {
      ...loginTab,
      url: "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=client&state=signed",
    }
    const originCheck = createDeferred<typeof provider>()
    const cleanup = createDeferred<typeof provider>()
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length ? provider : loginTab,
    )
    vi.mocked(waitForTabDocumentReady).mockImplementationOnce(async () => {
      browserApi.getTab.mockReturnValueOnce(originCheck.promise)
    })
    browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValue({
      success: true,
      clientId: "client",
      state: "signed",
    })
    const result = createBrowserOAuthContext(flow).authenticate({
      origin,
      requestId: "late-origin",
      expectedIdentity: "17",
      attended: false,
    })
    await vi.advanceTimersByTimeAsync(44_999)
    expect(waitForTabDocumentReady).toHaveBeenCalledOnce()
    browserApi.getTab.mockReturnValueOnce(cleanup.promise)
    await vi.advanceTimersByTimeAsync(1)
    originCheck.resolve(provider)
    await vi.advanceTimersByTimeAsync(1)
    cleanup.resolve(provider)
    await expect(result).resolves.toMatchObject({
      status: "interaction_required",
      reason: "authorization_timeout",
    })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.map(
        ([, message]) => message.action,
      ),
    ).toEqual([flow.prepareAction])
  })

  it.each([
    [BROWSER_OAUTH_CONTENT_FAILURE_REASONS.AuthorizationControlUnavailable, ""],
    [
      BROWSER_OAUTH_CONTENT_FAILURE_REASONS.AuthorizationControlUnavailable,
      "&from=redirect",
    ],
    [BROWSER_OAUTH_CONTENT_FAILURE_REASONS.UnexpectedPage, "&from=redirect"],
  ])(
    "resumes Linux DO approval after a confirmed no-click response (%s, suffix %s)",
    async (reason, suffix) => {
      vi.useFakeTimers()
      const flow = createAgentRouterOAuthFlow(ACCOUNT_LOGIN_PROVIDERS.LinuxDo)
      const url =
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=client&state=signed"
      let attempts = 0
      browserApi.getTab.mockImplementation(async () => {
        if (!browserApi.updateTab.mock.calls.length) return loginTab
        return {
          ...loginTab,
          url:
            attempts === 2
              ? origin + "/console/token"
              : attempts
                ? url + suffix
                : url,
        }
      })
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message) => {
          if (message.action === flow.prepareAction)
            return { success: true, clientId: "client", state: "signed" }
          if (message.action === flow.authorizationInteraction!.action) {
            attempts++
            if (attempts === 1) return { success: false, reason }
          }
          return { success: true, userId: "17", checkedIn: true }
        })
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId: "missing-control",
        expectedIdentity: "17",
        attended: false,
      })
      await vi.advanceTimersByTimeAsync(46_000)
      await expect(result).resolves.toMatchObject({ status: "authenticated" })
      expect(attempts).toBe(2)
    },
  )

  it.each(["none", "scheduled", "delivered"])(
    "waits for New API Linux DO clearance without dropping the reminder (redirect=%s)",
    async (redirect) => {
      vi.useFakeTimers()
      const flow = createNewApiOAuthFlow({
        provider: NEW_API_OAUTH_PROVIDERS.LinuxDo,
        loginPath: "/login",
        userIdHeader: "New-Api-User",
        completionPaths: ["/console"],
      })
      const url =
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=client&state=signed"
      const consent = vi.fn()
      const presenter = vi.fn().mockResolvedValue({ presented: true })
      setLoginVerificationPresenter(presenter)
      let current = url
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? {
              ...loginTab,
              url: consent.mock.calls.length ? origin + "/console" : current,
            }
          : loginTab,
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message) => {
          if (message.action === flow.prepareAction)
            return { success: true, authorizationUrl: url }
          if (message.action === flow.authorizationInteraction!.action)
            consent()
          return { success: true, userId: "17" }
        })
      const clearance = createDeferred<void>()
      const previousProbe =
        redirect !== "none"
          ? simulatePersistentAuthorizationChallenge()
          : undefined
      vi.mocked(waitForTabDocumentReady).mockImplementationOnce(
        async (_tab, _url, meta) => {
          meta?.onVerification?.(true)
          await clearance.promise
          meta?.onVerification?.(false)
        },
      )
      const requestId = "new-api-challenge"
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId,
        expectedIdentity: "17",
      })
      await vi.advanceTimersByTimeAsync(15_000)
      expect(presenter).not.toHaveBeenCalled()
      if (redirect === "scheduled") {
        current += "&from=redirect"
        tabUpdatedListeners.at(-1)?.(11, {}, { ...loginTab, url: current })
      }
      await vi.advanceTimersByTimeAsync(5_000)
      expect.soft(consent).not.toHaveBeenCalled()
      const notice = getLoginVerificationContext(requestId)?.authorization
      expect.soft(notice?.provider).toBe("Linux DO")
      if (redirect === "delivered") {
        current += "&from=redirect"
        tabUpdatedListeners.at(-1)?.(11, {}, { ...loginTab, url: current })
        await vi.advanceTimersByTimeAsync(1_000)
        expect(getLoginVerificationContext(requestId)?.authorization).toBe(
          notice,
        )
        expect(consent).not.toHaveBeenCalled()
      }
      if (previousProbe) expect(previousProbe).toHaveBeenCalledOnce()
      expect.soft(presenter).toHaveBeenCalledOnce()
      clearance.resolve()
      await vi.advanceTimersByTimeAsync(20_000)
      await expect(result).resolves.toMatchObject({ status: "authenticated" })
      expect(consent).toHaveBeenCalledOnce()
    },
  )

  it.each([
    "cleared",
    "persistent",
    "cancelled",
    "lost reply",
    "lost check-in reply",
    "missing check-in callback",
    "pending check-in dispatch",
    "tab closed after approval",
    "window closed after approval",
    "late",
    "login",
    "unknown",
    "opened",
    "opened both reminders",
    "reopened authorization after site reminder",
  ])(
    "keeps AgentRouter Linux DO approval pending behind verification (%s)",
    async (scenario) => {
      vi.useFakeTimers()
      const missingCallback =
        scenario === "lost check-in reply" ||
        scenario === "pending check-in dispatch" ||
        scenario === "missing check-in callback" ||
        scenario.endsWith("closed after approval")
      const flow = createAgentRouterOAuthFlow(ACCOUNT_LOGIN_PROVIDERS.LinuxDo, {
        account: "17",
        checkIn: scenario !== "lost reply",
      })
      const reminder = vi.fn().mockResolvedValue({ presented: true })
      setLoginVerificationPresenter(reminder)
      const authorize =
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=client&state=signed"
      const consent = vi.fn()
      const stopDelivery = vi.fn()
      let clicked = false
      browserApi.getTab.mockImplementation(async () =>
        !browserApi.updateTab.mock.calls.length
          ? loginTab
          : {
              ...loginTab,
              url: !clicked
                ? authorize
                : scenario === "lost reply" || missingCallback
                  ? `${authorize}&from=redirect`
                  : `${origin}/console/token`,
            },
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message, options) => {
          if (message.action === flow.prepareAction)
            return { success: true, clientId: "client", state: "signed" }
          if (message.action === flow.authorizationInteraction!.action) {
            consent()
            if (scenario === "pending check-in dispatch")
              return new Promise<void>((resolve) => {
                options.abortSignal.addEventListener("abort", () => {
                  stopDelivery()
                  resolve()
                })
              })
            clicked = true
            if (scenario === "lost reply" || scenario === "lost check-in reply")
              throw new Error(
                "The message port closed before a response was received.",
              )
          }
          return { success: true, userId: "17", checkedIn: true }
        })
      const authorizationClearance = createDeferred<void>()
      vi.mocked(waitForTabDocumentReady).mockImplementationOnce(
        async (_tab, url, meta) => {
          expect(url).toBe(authorize)
          if (scenario === "late")
            await new Promise((resolve) => setTimeout(resolve, 27000))
          meta?.onVerification?.(true)
          await authorizationClearance.promise
          meta?.onVerification?.(false)
        },
      )
      const requestId = "agentrouter-challenge"
      const openReminder = () =>
        getLoginVerificationContext(requestId)?.reserveManualWait?.()
      const repeated = scenario === "reopened authorization after site reminder"
      const siteChallenge = scenario === "opened both reminders" || repeated
      const siteClearance = createDeferred<void>()
      if (siteChallenge) {
        vi.mocked(waitForTabComplete)
          .mockImplementationOnce(
            () =>
              new Promise((_, reject) =>
                setTimeout(
                  () => reject(new ProtectionPageTimeoutError()),
                  20_000,
                ),
              ),
          )
          .mockReturnValueOnce(siteClearance.promise)
      }
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId,
        attended: false,
        expectedIdentity: "17",
      })
      if (siteChallenge) {
        await vi.advanceTimersByTimeAsync(22_000)
        expect(reminder).toHaveBeenCalledOnce()
        expect(
          getLoginVerificationContext(requestId)?.authorization,
        ).toBeUndefined()
        openReminder()
        reminder.mockClear()
        await vi.advanceTimersByTimeAsync(3_000)
        siteClearance.resolve()
        await vi.advanceTimersByTimeAsync(0)
        expect(browserApi.updateTab).toHaveBeenCalledOnce()
      }
      await vi.advanceTimersByTimeAsync(19_999)
      expect(reminder).not.toHaveBeenCalled()
      expect(consent).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      if (scenario !== "late") {
        expect(reminder).toHaveBeenCalledOnce()
        expect(getLoginVerificationContext(requestId)).toMatchObject({
          reason: LOGIN_VERIFICATION_REASONS.Login,
          authorization: { provider: "Linux DO" },
        })
      }
      if (scenario === "cancelled") removalListeners.tab?.(11)
      const opened = scenario === "opened" || siteChallenge
      if (opened) {
        await vi.advanceTimersByTimeAsync(20_000)
        openReminder()
        if (repeated) {
          // Click at 40s and again at 44s. Only the first click buys 45s.
          await vi.advanceTimersByTimeAsync(4_000)
          openReminder()
          await vi.advanceTimersByTimeAsync(40_999)
          expect.soft(browserApi.removeWindow).not.toHaveBeenCalled()
          await vi.advanceTimersByTimeAsync(1)
          expect.soft(browserApi.removeWindow).toHaveBeenCalledOnce()
          await vi.advanceTimersByTimeAsync(4_000)
          await expect(result).resolves.toMatchObject({
            status: "interaction_required",
            reason: "authorization_verification_required",
          })
          expect(consent).not.toHaveBeenCalled()
          return
        }
        await vi.advanceTimersByTimeAsync(6_000)
        expect.soft(browserApi.removeWindow).not.toHaveBeenCalled()
      }
      if (scenario === "login" || scenario === "unknown") {
        const tab = {
          ...loginTab,
          url:
            scenario === "login"
              ? "https://linux.do/login"
              : "https://linux.do/",
        }
        browserApi.getTab.mockResolvedValue(tab)
        tabUpdatedListeners.at(-1)?.(11, {}, tab)
      }
      const shouldClick =
        opened ||
        scenario === "cleared" ||
        scenario === "lost reply" ||
        missingCallback
      if (shouldClick) authorizationClearance.resolve()
      if (scenario.endsWith("closed after approval")) {
        await vi.advanceTimersByTimeAsync(1)
        const tab = scenario.startsWith("tab")
        // Both the outer login owner and the redirect wait observe removal.
        const closed = tab
          ? browserApi.onTabRemoved
          : browserApi.onWindowRemoved
        for (const [listener] of closed.mock.calls.slice(-2))
          listener(tab ? 11 : 7)
      }
      await vi.advanceTimersByTimeAsync(40_000)
      expect.soft(consent).toHaveBeenCalledTimes(shouldClick ? 1 : 0)
      if (scenario === "pending check-in dispatch")
        expect(stopDelivery).toHaveBeenCalledOnce()
      if (scenario === "cancelled")
        await expect(result).resolves.toMatchObject({ status: "cancelled" })
      else if (missingCallback)
        await expect(result).resolves.toMatchObject({
          status: "uncertain",
          reason: "authorization_unconfirmed",
        })
      else if (scenario === "cleared" || opened)
        await expect(result).resolves.toMatchObject({
          status: "authenticated",
          evidence: { checkedIn: true },
        })
      else
        await expect(result).resolves.toMatchObject({
          status: "interaction_required",
          reason:
            scenario === "login"
              ? "provider_login_page"
              : scenario === "unknown" || scenario === "lost reply"
                ? "authorization_timeout"
                : "authorization_verification_required",
        })
    },
  )

  it.each([true, false])(
    "keeps manual callbacks independent of unavailable Linux DO guards (callback=%s)",
    async (callback) => {
      vi.useFakeTimers()
      const flow = createAgentRouterOAuthFlow(ACCOUNT_LOGIN_PROVIDERS.LinuxDo)
      const url =
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=client&state=signed"
      const presenter = vi.fn()
      setLoginVerificationPresenter(presenter)
      browserApi.getTab.mockImplementation(async () =>
        browserApi.updateTab.mock.calls.length
          ? { ...loginTab, url }
          : loginTab,
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockResolvedValueOnce({
          success: true,
          clientId: "client",
          state: "signed",
        })
        .mockResolvedValue({ success: true, userId: "17", checkedIn: true })
      vi.mocked(waitForTabDocumentReady).mockImplementationOnce(
        async (_tab, _url, meta) =>
          new Promise<void>((resolve) =>
            meta?.signal?.addEventListener("abort", () => resolve()),
          ),
      )
      const result = createBrowserOAuthContext(flow).authenticate({
        origin,
        requestId: "unavailable-guards",
        attended: false,
        expectedIdentity: "17",
      })
      await vi.advanceTimersByTimeAsync(30_000)
      expect(waitForTabDocumentReady).toHaveBeenCalledOnce()
      if (callback) {
        const tab = { ...loginTab, url: origin + "/console/token" }
        browserApi.getTab.mockResolvedValue(tab)
        tabUpdatedListeners.at(-1)?.(11, {}, tab)
      }
      await vi.advanceTimersByTimeAsync(15_000)
      await expect(result).resolves.toMatchObject(
        callback
          ? { status: "authenticated" }
          : { status: "interaction_required", reason: "authorization_timeout" },
      )
      expect(presenter).not.toHaveBeenCalled()
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual(
        callback
          ? [flow.prepareAction, flow.completeAction]
          : [flow.prepareAction],
      )
    },
  )

  it("runs a configured interaction only on the matching authorization page", async () => {
    const interactiveFlow = {
      ...testFlow,
      authorizationInteraction: {
        action: actions.authorize,
        isInteractionUrl(currentUrl, requestedUrl) {
          return (
            currentUrl.origin === requestedUrl.origin &&
            currentUrl.pathname === requestedUrl.pathname &&
            currentUrl.searchParams.get("state") ===
              requestedUrl.searchParams.get("state")
          )
        },
      },
    } satisfies BrowserOAuthFlow<{ completed: boolean }>
    const interactiveContext = createBrowserOAuthContext(interactiveFlow)
    const authorizationTab = {
      ...loginTab,
      url: authorizationUrl,
    }
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length > 0 ? authorizationTab : loginTab,
    )
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })

    const authentication = interactiveContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() =>
      expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          action: actions.authorize,
          authorizationUrl,
        }),
        expect.any(Object),
      ),
    )
    const completionListener = tabUpdatedListeners.at(-1)
    browserApi.getTab.mockResolvedValue(completedTab)
    completionListener?.(11, {}, completedTab)

    await expect(authentication).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
      identity: "user-1",
    })
  })

  it("rejects a different account without saving any credentials", async () => {
    browserApi.sendTabMessageWithRetry.mockReset()
    browserApi.sendTabMessageWithRetry
      .mockResolvedValueOnce({
        success: true,
        authorizationUrl,
      })
      .mockResolvedValueOnce({
        success: true,
        identity: "other-user",
        completed: true,
      })

    await expect(
      browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "request-1",
      }),
    ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.IdentityMismatch })
    expect(browserApi.setBrowserCookie).not.toHaveBeenCalled()
    expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledWith(
      11,
      expect.objectContaining({ action: actions.clear }),
      expect.anything(),
    )
  })

  it("serializes browser login flows that share a concurrency key", async () => {
    // GitHub and Linux DO AgentRouter logins use separate contexts that share
    // one concurrency key because they authenticate the same site session.
    const siblingContext = createBrowserOAuthContext({
      ...testFlow,
      id: "example-oauth-sibling",
      displayName: "Example Account (Linux DO)",
    })
    let resolveFirstWindow: ((value: null) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<null>((resolve) => {
          resolveFirstWindow = resolve
        }),
    )

    const first = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() => expect(browserApi.createWindow).toHaveBeenCalled())

    const second = siblingContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-2",
    })
    await Promise.resolve()
    expect(browserApi.createWindow).toHaveBeenCalledTimes(1)

    resolveFirstWindow?.(null)
    await expect(first).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })
    await expect(second).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
  })

  it("keeps flows with different concurrency keys independent", async () => {
    const otherContext = createBrowserOAuthContext({
      ...testFlow,
      id: "example-oauth-other",
      concurrencyKey: "example-session-other",
    })
    let resolveFirstWindow: ((value: null) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<null>((resolve) => {
          resolveFirstWindow = resolve
        }),
    )

    const first = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
    )

    const second = otherContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-2",
    })

    await expect(second).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)

    resolveFirstWindow?.(null)
    await expect(first).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })
  })
  it("joins concurrent logins for the same expected account onto one browser flow", async () => {
    // Requests with the same interaction budget share the same browser flow.
    let resolveWindow: ((value: unknown) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          resolveWindow = resolve
        }),
    )
    browserApi.sendTabMessageWithRetry
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })

    const first = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
    )
    const second = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-2",
    })

    resolveWindow?.({ id: 7, tabs: [loginTab] })

    await expect(first).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    await expect(second).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(1)
    expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledTimes(2)

    // Joining only covers the in-flight flow: the next request logs in again.
    await expect(
      browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "request-3",
      }),
    ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Authenticated })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
  })

  it.each([false, true])(
    "keeps a differently attended login out of the first flow when attended=%s",
    async (firstAttended) => {
      let resolveWindow: ((value: unknown) => void) | undefined
      browserApi.createWindow.mockImplementationOnce(
        () =>
          new Promise<unknown>((resolve) => {
            resolveWindow = resolve
          }),
      )

      const first = browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "first-budget",
        attended: firstAttended,
      })
      await vi.waitFor(() =>
        expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
      )
      const second = browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "second-budget",
        attended: !firstAttended,
      })

      resolveWindow?.(null)
      await expect(first).resolves.toMatchObject({
        status: BROWSER_OAUTH_STATUS.Failed,
      })
      await expect(second).resolves.toMatchObject({
        status: BROWSER_OAUTH_STATUS.Authenticated,
      })
      expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
    },
  )

  it("keeps concurrent first-time logins apart when no identity is expected", async () => {
    let resolveWindow: ((value: unknown) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          resolveWindow = resolve
        }),
    )
    browserApi.sendTabMessageWithRetry
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })

    const first = browserOAuthContext.authenticate({
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
    )
    const second = browserOAuthContext.authenticate({
      origin,
      requestId: "request-2",
    })

    resolveWindow?.({ id: 7, tabs: [loginTab] })

    await expect(first).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    await expect(second).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
    expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledTimes(4)
  })

  it("reports a busy session when a queued login outlives its wait bound", async () => {
    let resolveWindow: ((value: unknown) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          resolveWindow = resolve
        }),
    )
    const boundedContext = createBrowserOAuthContext(
      { ...testFlow, id: "example-oauth-bounded" },
      { sessionWaitTimeoutMs: 25 },
    )

    const holding = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-1",
    })
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
    )

    const queued = await boundedContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "request-2",
    })

    expect(queued).toMatchObject({
      status: BROWSER_OAUTH_STATUS.SessionBusy,
      message: expect.stringContaining("in progress"),
    })

    resolveWindow?.(null)
    await expect(holding).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })

    // The expired waiter never opened its own popup, and the shared session is
    // free again once the holder released it.
    await expect(
      browserOAuthContext.authenticate({
        expectedIdentity: "user-1",
        origin,
        requestId: "request-3",
      }),
    ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Authenticated })
    expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
  })

  /**
   * Leaves one login waiting on the authorization page and reports how much fake
   * time had passed when it gave up.
   *
   * The advanced window outlives every candidate bound, so the shared queue is
   * always released and a wrong bound shows up as a wrong elapsed value instead
   * of a wedged suite.
   */
  const timeOutLogin = async (input: { attended?: boolean }) => {
    vi.useFakeTimers()
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length
        ? { ...loginTab, url: authorizationUrl }
        : loginTab,
    )
    const result = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "timeout",
      ...input,
    })
    let settledAfterMs: number | null = null
    let elapsed = 0
    void result.then(() => {
      settledAfterMs = elapsed
    })

    for (let step = 0; step < 10; step += 1) {
      elapsed += 30_000
      await vi.advanceTimersByTimeAsync(30_000)
    }

    const settledMs = settledAfterMs
    if (settledMs === null) {
      throw new Error(
        "The login flow never settled inside the advanced window.",
      )
    }
    return { settledAfterMs: settledMs, result }
  }

  it("bounds an unattended login with the short interactive budget", async () => {
    // A run no one can complete must not hold the shared session for a whole
    // interactive budget, or the login behind it never gets its turn.
    const { settledAfterMs, result } = await timeOutLogin({ attended: false })

    expect(settledAfterMs).toBeGreaterThan(30_000)
    expect(settledAfterMs).toBeLessThanOrEqual(60_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.InteractionRequired,
    })
  })

  it("gives an attended login the longer interactive budget", async () => {
    const { settledAfterMs, result } = await timeOutLogin({})

    expect(settledAfterMs).toBeGreaterThan(60_000)
    expect(settledAfterMs).toBeLessThanOrEqual(120_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.InteractionRequired,
    })
  })

  it("keeps a queued login waiting while the holder spends its interactive budget", async () => {
    vi.useFakeTimers()
    const queuedContext = createBrowserOAuthContext({
      ...testFlow,
      id: "example-oauth-queued",
    })
    let resolveWindow: ((value: unknown) => void) | undefined
    browserApi.createWindow.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          resolveWindow = resolve
        }),
    )
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })

    const holderPromise = browserOAuthContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "holder",
    })
    let holderSettled = false
    const holder = holderPromise.then((value) => {
      holderSettled = true
      return value
    })
    // Startup needs real ticks, so wait for the popup before freezing the clock.
    await vi.waitFor(() =>
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1),
    )
    vi.useFakeTimers()

    const queuedPromise = queuedContext.authenticate({
      expectedIdentity: "user-1",
      origin,
      requestId: "queued",
    })
    let queuedSettled = false
    const queued = queuedPromise.then((value) => {
      queuedSettled = true
      return value
    })

    try {
      // The holder spends its own page load and interactive budget before it can
      // release the shared session.
      await vi.advanceTimersByTimeAsync(30_000 + 120_000)
      expect(browserApi.createWindow).toHaveBeenCalledTimes(1)

      resolveWindow?.({ id: 7, tabs: [loginTab] })
      for (
        let step = 0;
        step < 100 && !(holderSettled && queuedSettled);
        step += 1
      ) {
        await vi.advanceTimersByTimeAsync(50)
      }

      await expect(queued).resolves.toMatchObject({
        status: BROWSER_OAUTH_STATUS.Authenticated,
      })
      await expect(holder).resolves.toMatchObject({
        status: BROWSER_OAUTH_STATUS.Authenticated,
      })
      expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
    } finally {
      resolveWindow?.({ id: 7, tabs: [loginTab] })
    }
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const authenticate = () =>
    browserOAuthContext.authenticate({
      origin,
      expectedIdentity: "user-1",
      requestId: "edge-case",
    })

  it("does not block a different account origin while a popup is opening", async () => {
    let resolveWindow: ((value: null) => void) | undefined
    browserApi.createWindow
      .mockImplementationOnce(
        () =>
          new Promise<null>((resolve) => {
            resolveWindow = resolve
          }),
      )
      .mockResolvedValueOnce(null)
    const first = authenticate()

    try {
      await expect(
        browserOAuthContext.authenticate({
          origin: "https://another-account.example.invalid",
          requestId: "another-origin",
        }),
      ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Failed })
      expect(browserApi.createWindow).toHaveBeenCalledTimes(2)
    } finally {
      resolveWindow?.(null)
      await first
    }
  })

  it("rejects a login path outside the account origin before opening a popup", async () => {
    const context = createBrowserOAuthContext({
      ...testFlow,
      loginPath: "https://other.invalid/login",
    })
    await expect(
      context.authenticate({ origin, requestId: "invalid-path" }),
    ).resolves.toMatchObject({ status: BROWSER_OAUTH_STATUS.Failed })
    expect(browserApi.createWindow).not.toHaveBeenCalled()
  })

  it("finds the popup tab when createWindow omits tabs", async () => {
    browserApi.createWindow.mockResolvedValue({ id: 7 })
    browserApi.queryTabs.mockResolvedValue([loginTab])
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.queryTabs).toHaveBeenCalledWith({ windowId: 7 })
  })

  it("cleans up a popup that has no usable tab", async () => {
    browserApi.createWindow.mockResolvedValue({ id: 7 })
    browserApi.queryTabs.mockResolvedValue([])
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })
    expect(browserApi.removeWindow).toHaveBeenCalledWith(7)
  })

  it("fails without querying unrelated tabs when the popup has no identifiers", async () => {
    browserApi.createWindow.mockResolvedValue({})
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })
    expect(browserApi.queryTabs).not.toHaveBeenCalled()
    expect(browserApi.removeWindow).not.toHaveBeenCalled()
    expect(browserApi.removeTab).not.toHaveBeenCalled()
  })

  it("closes by tab ID when the window ID is unavailable", async () => {
    browserApi.createWindow.mockResolvedValue({ tabs: [loginTab] })
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
    expect(browserApi.removeTab).toHaveBeenCalledWith(11)
  })

  it("keeps verified success when the popup was already closed during cleanup", async () => {
    browserApi.removeWindow.mockRejectedValue(new Error("Already closed"))
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
  })

  it.each([
    [null, "failed"],
    [{ success: false }, "failed"],
    [
      { success: true, authorizationUrl: "https://untrusted.invalid" },
      "failed",
    ],
  ])("rejects invalid preparation %#", async (preparation, status) => {
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockResolvedValueOnce(preparation)
    await expect(authenticate()).resolves.toMatchObject({ status })
    expect(browserApi.updateTab).not.toHaveBeenCalled()
  })

  it("identifies a definite OAuth preparation failure before authorization", async () => {
    browserApi.sendTabMessageWithRetry.mockReset().mockResolvedValueOnce({
      success: false,
      reason: BROWSER_OAUTH_REQUEST_FAILURE_REASONS.RequestFailed,
    })
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
      reason: "oauth_preparation_failed",
    })
    expect(browserApi.updateTab).not.toHaveBeenCalled()
  })

  it.each([
    [
      { reason: BROWSER_OAUTH_CONTENT_FAILURE_REASONS.IdentityMismatch },
      "identity_mismatch",
    ],
    [{ success: false }, "failed"],
  ])("rejects unverified callback %#", async (completion, status) => {
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockResolvedValueOnce(completion)
    await expect(authenticate()).resolves.toMatchObject({ status })
  })

  it("rejects navigation away before asking the content script for credentials", async () => {
    browserApi.getTab
      .mockResolvedValueOnce(loginTab)
      .mockResolvedValue({ ...loginTab, url: "https://other.invalid" })
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Failed,
    })
    expect(browserApi.sendTabMessageWithRetry).not.toHaveBeenCalled()
  })

  it.each(["tab", "window"] as const)(
    "handles user cancellation by closing the %s",
    async (kind) => {
      browserApi.getTab.mockResolvedValue({ ...loginTab, status: "loading" })
      const result = authenticate()
      await vi.waitFor(() => expect(browserApi.onTabRemoved).toHaveBeenCalled())
      removalListeners[kind]?.(kind === "tab" ? 11 : 7)
      await expect(result).resolves.toMatchObject({
        status: BROWSER_OAUTH_STATUS.Cancelled,
      })
    },
  )

  it("handles a vanished initial tab", async () => {
    browserApi.getTab.mockRejectedValue(new Error("No tab"))
    await expect(authenticate()).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Cancelled,
    })
  })

  it("times out without treating an incomplete initial page as a login", async () => {
    vi.useFakeTimers()
    browserApi.getTab.mockResolvedValue({ ...loginTab, status: "loading" })
    const result = authenticate()
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.InteractionRequired,
    })
    expect(browserApi.updateTab).not.toHaveBeenCalled()
  })

  it("observes callback completion through the keepalive poll", async () => {
    vi.useFakeTimers()
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length
        ? { ...loginTab, url: authorizationUrl }
        : loginTab,
    )
    const result = authenticate()
    await vi.advanceTimersByTimeAsync(1)
    browserApi.getTab.mockResolvedValue(completedTab)
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
  })

  it("cancels if the tab disappears during callback polling", async () => {
    vi.useFakeTimers()
    browserApi.getTab.mockResolvedValue({ ...loginTab, status: "loading" })
    const result = authenticate()
    await vi.advanceTimersByTimeAsync(1)
    browserApi.getTab.mockRejectedValue(new Error("No tab"))
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Cancelled,
    })
  })

  it("retries failed authorization delivery while ignoring intermediate URLs", async () => {
    vi.useFakeTimers()
    const flow = {
      ...testFlow,
      authorizationInteraction: {
        action: actions.authorize,
        isInteractionUrl: (current: URL, requested: URL) =>
          current.href === requested.href,
      },
    }
    const context = createBrowserOAuthContext(flow)
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length
        ? { ...loginTab, url: "invalid URL" }
        : loginTab,
    )
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockRejectedValueOnce(
        new Error(
          "Could not establish connection. Receiving end does not exist.",
        ),
      )
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })
    const result = context.authenticate({
      origin,
      requestId: "retry-interaction",
    })
    await vi.advanceTimersByTimeAsync(1)
    browserApi.getTab.mockResolvedValue({ ...loginTab, url: authorizationUrl })
    await vi.advanceTimersByTimeAsync(20_000)
    await vi.advanceTimersByTimeAsync(20_000)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(browserApi.sendTabMessageWithRetry).toHaveBeenCalledTimes(3)
    browserApi.getTab.mockResolvedValue(completedTab)
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(result).resolves.toMatchObject({
      status: BROWSER_OAUTH_STATUS.Authenticated,
    })
  })

  it.each([undefined, "https://other.example/redirect"])(
    "resumes authorization after a pre-dispatch origin change to %s",
    async (intermediateUrl) => {
      vi.useFakeTimers()
      let redirected = false
      let authorized = false
      const context = createBrowserOAuthContext({
        ...testFlow,
        authorizationInteraction: {
          action: actions.authorize,
          isInteractionUrl(current, requested) {
            if (current.href !== requested.href) return false
            if (!redirected) {
              redirected = true
              // Navigation wins the race between the tab observation and
              // the origin check immediately before sending authorization.
              browserApi.getTab.mockResolvedValueOnce({
                ...loginTab,
                url: intermediateUrl,
              })
            }
            return true
          },
        },
      })
      browserApi.getTab.mockImplementation(async () =>
        authorized
          ? completedTab
          : browserApi.updateTab.mock.calls.length
            ? { ...loginTab, url: authorizationUrl }
            : loginTab,
      )
      browserApi.sendTabMessageWithRetry
        .mockReset()
        .mockImplementation(async (_tab, message) => {
          if (message.action === actions.prepare)
            return { success: true, authorizationUrl }
          if (message.action === actions.authorize) {
            authorized = true
            return { success: true }
          }
          return { success: true, identity: "user-1", completed: true }
        })

      const result = context.authenticate({
        origin,
        requestId: "origin-change",
      })
      await vi.advanceTimersByTimeAsync(125_000)

      await expect(result).resolves.toMatchObject({ status: "authenticated" })
      expect(
        browserApi.sendTabMessageWithRetry.mock.calls.map(
          ([, message]) => message.action,
        ),
      ).toEqual([actions.prepare, actions.authorize, actions.complete])
    },
  )

  it("does not click authorization again after losing its response", async () => {
    vi.useFakeTimers()
    const context = createBrowserOAuthContext({
      ...testFlow,
      authorizationInteraction: {
        action: actions.authorize,
        isInteractionUrl: (current: URL, requested: URL) =>
          current.href === requested.href,
      },
    })
    browserApi.getTab.mockImplementation(async () =>
      browserApi.updateTab.mock.calls.length
        ? { ...loginTab, url: authorizationUrl }
        : loginTab,
    )
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockResolvedValueOnce({ success: true, authorizationUrl })
      .mockRejectedValueOnce(
        new Error("The message port closed before a response was received."),
      )
      .mockResolvedValueOnce({
        success: true,
        identity: "user-1",
        completed: true,
      })

    const result = context.authenticate({ origin, requestId: "lost-response" })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.filter(
        ([, message]) => message.action === actions.authorize,
      ),
    ).toHaveLength(1)
    browserApi.getTab.mockResolvedValue(completedTab)
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
  })

  it("dispatches authorization interaction to the redirected provider URL when OAuth starts on the site", async () => {
    vi.useFakeTimers()
    const startUrl = `${origin}/api/v1/auth/oauth/linuxdo/start?redirect=%2Fdashboard%3Fall_api_hub_login%3Dsite-start&intent=login`
    const redirectedProviderUrl =
      "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=server-client&redirect_uri=https%3A%2F%2Fprovider.example%2Fapi%2Fv1%2Fauth%2Foauth%2Flinuxdo%2Fcallback&state=server-state"
    let authorized = false
    const context = createBrowserOAuthContext({
      ...testFlow,
      isAuthorizationUrl: (url) => url.href === startUrl,
      authorizationGuard: {
        ...testFlow.authorizationGuard,
        isAuthorizationRedirect: (url) =>
          url.origin === "https://connect.linux.do",
      },
      authorizationInteraction: {
        action: actions.authorize,
        isInteractionUrl: (current: URL, requested: URL) =>
          requested.href === startUrl && current.href === redirectedProviderUrl,
      },
    })
    browserApi.getTab.mockImplementation(async () =>
      authorized
        ? completedTab
        : browserApi.updateTab.mock.calls.length
          ? { ...loginTab, url: redirectedProviderUrl }
          : loginTab,
    )
    browserApi.sendTabMessageWithRetry
      .mockReset()
      .mockImplementation(async (_tab, message) => {
        if (message.action === actions.prepare)
          return { success: true, authorizationUrl: startUrl }
        if (message.action === actions.authorize) {
          authorized = true
          return { success: true }
        }
        return { success: true, identity: "user-1", completed: true }
      })

    const result = context.authenticate({ origin, requestId: "site-start" })
    await vi.advanceTimersByTimeAsync(45_000)
    await expect(result).resolves.toMatchObject({ status: "authenticated" })
    expect(
      browserApi.sendTabMessageWithRetry.mock.calls.find(
        ([, message]) => message.action === actions.authorize,
      )?.[1],
    ).toEqual({
      action: actions.authorize,
      authorizationUrl: redirectedProviderUrl,
      requestId: "site-start",
    })
  })
})
