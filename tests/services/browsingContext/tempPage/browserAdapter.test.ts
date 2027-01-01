import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  getTempContextTabSnapshot,
  isTempContextContentReady,
  navigateTempContextToPage,
  prepareTempContextFetchOptions,
  removeInstalledDownloadBlockRules,
  resolveTempContextPreferenceMode,
  showShieldBypassUiInTab,
  waitForTabComplete,
  waitForTabDocumentReady,
} from "~/services/browsingContext/tempPage/browserAdapter"
import { checkTempContextProtectionGuards } from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { resolveTempWindowSize } from "~/services/browsingContext/tempPage/windowSize"
import { userPreferences } from "~/services/preferences/userPreferences"
import { AuthTypeEnum } from "~/types"
import * as cookieHelper from "~/utils/browser/cookieHelper"
import * as dnrCookieInjector from "~/utils/browser/dnrCookieInjector"
import * as firefoxBlocker from "~/utils/browser/firefoxTempWindowDownloadBlocker"
import * as protectionBypass from "~/utils/browser/protectionBypass"
import * as browserApi_runtimeMessages from "~/utils/browser/runtimeMessages"
import * as browserApi_tabs from "~/utils/browser/tabs"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock(
  "~/services/browsingContext/tempPage/tempContextProtectionGuards",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/browsingContext/tempPage/tempContextProtectionGuards")
    >()),
    checkTempContextProtectionGuards: vi.fn().mockResolvedValue({
      passed: true,
      verificationRequired: false,
      capPassed: true,
      cloudflarePassed: true,
      aliyunPassed: true,
    }),
  }),
)

describe("browserAdapter", () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(protectionBypass, "isProtectionBypassFirefoxEnv").mockReturnValue(
      false,
    )
  })

  it.each(["cap", "cloudflare", "aliyun"] as const)(
    "does not reuse a tab whose %s receiver is unavailable",
    async (missing) => {
      vi.mocked(checkTempContextProtectionGuards).mockResolvedValueOnce({
        passed: true,
        verificationRequired: false,
        capPassed: true,
        cloudflarePassed: true,
        aliyunPassed: true,
        cap: { success: true, passed: true },
        cloudflare: { success: true, passed: true },
        aliyun: { success: true, passed: true },
        [missing]: { success: false, passed: false },
      })
      await expect(
        isTempContextContentReady(1, {
          requestId: "ready",
          origin: "https://gateway.example",
        }),
      ).resolves.toBe(false)
    },
  )

  it("reuses a tab when every protection receiver responds and passes", async () => {
    vi.mocked(checkTempContextProtectionGuards).mockResolvedValueOnce({
      passed: true,
      verificationRequired: false,
      capPassed: true,
      cloudflarePassed: true,
      aliyunPassed: true,
      cap: { success: true, passed: true },
      cloudflare: { success: true, passed: true },
      aliyun: { success: true, passed: true },
    })
    await expect(
      isTempContextContentReady(1, {
        requestId: "ready",
        origin: "https://gateway.example",
      }),
    ).resolves.toBe(true)
  })

  it.each([true, false])(
    "requires the selected readiness when retrying a guard on a reused tab (interactive %s)",
    async (allowInteractive) => {
      vi.useFakeTimers()
      const origin = "https://gateway.example"
      const url = `${origin}/checkin`
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        url,
        status: "loading",
      } as Awaited<ReturnType<typeof browserApi_tabs.getTab>>)
      vi.spyOn(
        browserApi_runtimeMessages,
        "sendTabMessageWithRetry",
      ).mockResolvedValue({ url, readyState: "interactive", timeOrigin: 5 })
      vi.mocked(checkTempContextProtectionGuards).mockResolvedValueOnce({
        passed: false,
        verificationRequired: true,
        capPassed: true,
        cloudflarePassed: false,
        aliyunPassed: true,
        cap: { success: true, passed: true },
        cloudflare: { success: true, passed: false },
        aliyun: { success: true, passed: true },
      })

      const ready = isTempContextContentReady(1, {
        requestId: `reused-interactive-${allowInteractive}`,
        origin,
        interactiveUrl: allowInteractive ? url : undefined,
      })

      await vi.advanceTimersByTimeAsync(21_000)
      await expect(ready).resolves.toBe(allowInteractive)
    },
  )

  describe("waitForTabDocumentReady", () => {
    const url = "https://gateway.example/checkin"
    const loading = {
      url,
      status: "loading",
    } as Awaited<ReturnType<typeof browserApi_tabs.getTab>>

    it("reports a challenge immediately and admits an interactive authorization document without waiting for images", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      vi.spyOn(
        browserApi_runtimeMessages,
        "sendTabMessageWithRetry",
      ).mockResolvedValue({ url, readyState: "interactive", timeOrigin: 1 })
      vi.mocked(checkTempContextProtectionGuards).mockResolvedValueOnce({
        passed: false,
        verificationRequired: true,
        capPassed: true,
        cloudflarePassed: false,
        aliyunPassed: true,
      })
      const observed = vi.fn()
      const ready = vi.fn()
      const waiting = waitForTabDocumentReady(1, url, {
        probeInteractiveImmediately: true,
        onVerification: observed,
      }).then(ready)
      await vi.advanceTimersByTimeAsync(1)
      expect(observed).toHaveBeenCalledWith(true)
      expect(ready).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1100)
      expect(observed).toHaveBeenLastCalledWith(false)
      expect(ready).toHaveBeenCalledOnce()
      await waiting
    })

    it("rechecks a redirected interactive site document until its URL and time origin are stable", async () => {
      vi.useFakeTimers()
      const redirected = url + "?dashboard"
      const getTab = vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        ...loading,
        url: "https://other.example/account",
      })
      const document = {
        url: redirected,
        readyState: "interactive",
        timeOrigin: 2,
      }
      const read = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValueOnce({ ...document, timeOrigin: 1 })
        .mockResolvedValue(document)
      const ready = vi.fn()
      const waiting = waitForTabDocumentReady(1, url, {
        probeInteractiveImmediately: true,
        allowLoadedRedirect: true,
      }).then(ready)
      await vi.advanceTimersByTimeAsync(100)
      const pending = { ...loading, url: redirected, pendingUrl: redirected }
      getTab.mockResolvedValue(pending)
      await vi.advanceTimersByTimeAsync(100)
      expect(read).not.toHaveBeenCalled()
      getTab.mockResolvedValue({ ...loading, url: redirected })
      await vi.advanceTimersByTimeAsync(700)
      expect(ready).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).toHaveBeenCalledOnce()
      expect(checkTempContextProtectionGuards).toHaveBeenCalledTimes(2)
      await waiting
    })

    it("keeps verification active through a same-URL replacement until the new document is stable", async () => {
      vi.useFakeTimers()
      const tab = vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        ...loading,
        status: "complete",
        url: url + "?other",
      })
      const read = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValue({ url, readyState: "complete", timeOrigin: 1 })
      const challenge = {
        passed: false,
        verificationRequired: true,
        capPassed: true,
        cloudflarePassed: false,
        aliyunPassed: true,
      }
      const guards = vi.mocked(checkTempContextProtectionGuards)
      guards.mockResolvedValueOnce(challenge)
      const observed = vi.fn()
      const waiting = waitForTabDocumentReady(1, url, {
        probeInteractiveImmediately: true,
        onVerification: observed,
      })
      await vi.advanceTimersByTimeAsync(100)
      expect(observed).not.toHaveBeenCalled()
      tab.mockResolvedValue({ ...loading, url, status: "complete" })
      await vi.advanceTimersByTimeAsync(650)
      expect(observed).toHaveBeenCalledWith(true)
      read.mockResolvedValue({ url, readyState: "complete", timeOrigin: 2 })
      guards.mockResolvedValueOnce(challenge)
      await vi.advanceTimersByTimeAsync(500)
      expect(observed).not.toHaveBeenCalledWith(false)
      await vi.advanceTimersByTimeAsync(1000)
      await waiting
      expect(observed).toHaveBeenLastCalledWith(false)
    })

    it("rejects non-web destinations before probing the tab", async () => {
      const getTab = vi.spyOn(browserApi_tabs, "getTab")
      await expect(waitForTabDocumentReady(1, "about:blank")).rejects.toThrow(
        "Invalid document URL",
      )
      expect(getTab).not.toHaveBeenCalled()
    })

    it("waits for the destination after a complete tab reports a pending navigation", async () => {
      vi.useFakeTimers()
      vi.spyOn(
        browserApi_runtimeMessages,
        "sendTabMessageWithRetry",
      ).mockResolvedValue({ url, readyState: "complete", timeOrigin: 1 })
      const getTab = vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        ...loading,
        url: "https://gateway.example/old",
        status: "complete",
      })
      const ready = vi.fn()
      const waiting = waitForTabDocumentReady(1, url).then(ready)
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).not.toHaveBeenCalled()
      const pending = { ...loading, status: "complete", pendingUrl: url }
      getTab.mockResolvedValue(pending)
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).not.toHaveBeenCalled()
      getTab.mockResolvedValue({ ...loading, status: "complete" })
      await vi.advanceTimersByTimeAsync(600)
      await waiting
      expect(ready).toHaveBeenCalledOnce()
    })

    it.each([
      "reload",
      "pending navigation",
      "loading state",
      "URL change",
    ] as const)(
      "rechecks a loaded document after a %s during stabilization",
      async (change) => {
        vi.useFakeTimers()
        const complete = {
          ...loading,
          status: "complete",
        } as const
        const getTab = vi
          .spyOn(browserApi_tabs, "getTab")
          .mockResolvedValue(complete)
        const state = { url, readyState: "complete", timeOrigin: 1 }
        const send = vi
          .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
          .mockResolvedValue(state)
        const ready = vi.fn()
        const waiting = waitForTabDocumentReady(1, url).then(ready)
        await vi.advanceTimersByTimeAsync(250)
        if (change === "pending navigation") {
          getTab.mockResolvedValue({
            ...complete,
            pendingUrl: url,
          } as typeof complete)
        } else if (change === "loading state") {
          getTab.mockResolvedValue(loading)
        } else if (change === "URL change") {
          getTab.mockResolvedValue({ ...complete, url: `${url}/next` })
        } else {
          send.mockResolvedValue({ ...state, timeOrigin: 2 })
        }
        await vi.advanceTimersByTimeAsync(250)
        expect(ready).not.toHaveBeenCalled()
        getTab.mockResolvedValue(complete)
        await vi.advanceTimersByTimeAsync(600)
        await waiting
        expect(ready).toHaveBeenCalledOnce()
      },
    )

    it("waits through failed or stale probes and confirms the same document twice", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      const documentState = { url, readyState: "interactive", timeOrigin: 1 }
      const send = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockRejectedValueOnce(new Error("Content receiver not yet available"))
        .mockResolvedValueOnce({
          ...documentState,
          url: "https://gateway.example/old",
        })
        .mockResolvedValueOnce({ ...documentState, readyState: "loading" })
        .mockResolvedValueOnce({ ...documentState, timeOrigin: NaN })
        .mockResolvedValue(documentState)
      const ready = vi.fn()
      const waiting = waitForTabDocumentReady(1, url, { timeoutMs: 100 }).then(
        ready,
      )
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).not.toHaveBeenCalled()
      send.mockResolvedValue({ ...documentState, timeOrigin: 2 })
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(500)
      await waiting
      expect(ready).toHaveBeenCalledOnce()
    })

    it("admits a complete top-level document after the tab load fallback begins", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      const probe = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValue({ url, readyState: "complete", timeOrigin: 1 })
      const ready = vi.fn()
      const result = waitForTabDocumentReady(1, url, { timeoutMs: 1_000 }).then(
        ready,
        (error: unknown) => error,
      )
      await vi.advanceTimersByTimeAsync(999)
      expect(probe).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(3_100)
      expect(await result).toBeUndefined()
      expect(ready).toHaveBeenCalledOnce()
    })

    it("waits when a complete tab snapshot still exposes an interactive document", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        ...loading,
        status: "complete",
      })
      const state = { url, readyState: "interactive", timeOrigin: 1 }
      const send = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValue(state)
      const ready = vi.fn()
      const waiting = waitForTabDocumentReady(1, url).then(ready)
      await vi.advanceTimersByTimeAsync(600)
      expect(ready).not.toHaveBeenCalled()
      send.mockResolvedValue({ ...state, readyState: "complete" })
      await vi.advanceTimersByTimeAsync(600)
      await waiting
      expect(ready).toHaveBeenCalledOnce()
    })

    it("does not use an in-flight readiness reply after cancellation", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      const abort = new AbortController()
      const guards = vi.mocked(checkTempContextProtectionGuards)
      guards.mockClear()
      vi.spyOn(
        browserApi_runtimeMessages,
        "sendTabMessageWithRetry",
      ).mockImplementationOnce(async () => {
        abort.abort()
        return { url, readyState: "interactive", timeOrigin: 1 }
      })
      const waiting = expect(
        waitForTabDocumentReady(1, url, {
          timeoutMs: 100,
          signal: abort.signal,
        }),
      ).rejects.toThrow("Temporary page cancelled")
      await vi.advanceTimersByTimeAsync(100)
      await waiting
      expect(guards).not.toHaveBeenCalled()
    })

    it("reuses earlier readiness only for the same document in the same request", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      const state = { url, readyState: "interactive", timeOrigin: 1 }
      const send = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValue(state)
      const meta = { requestId: "cached-document", timeoutMs: 1_000 }

      const first = waitForTabDocumentReady(1, url, meta)
      await vi.advanceTimersByTimeAsync(1_500)
      await first

      const ready = vi.fn()
      const same = waitForTabDocumentReady(1, url, meta).then(ready)
      await vi.advanceTimersByTimeAsync(500)
      await same
      expect(ready).toHaveBeenCalledOnce()

      ready.mockClear()
      send.mockResolvedValue({ ...state, timeOrigin: 2 })
      const reloaded = waitForTabDocumentReady(1, url, meta).then(ready)
      await vi.advanceTimersByTimeAsync(500)
      expect(ready).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_000)
      await reloaded
      expect(ready).toHaveBeenCalledOnce()
    })

    it("does not admit a document cancelled during final stabilization", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue(loading)
      const abort = new AbortController()
      const state = { url, readyState: "interactive", timeOrigin: 1 }
      vi.spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValueOnce(state)
        .mockImplementationOnce(async () => {
          abort.abort()
          return state
        })
      const waiting = expect(
        waitForTabDocumentReady(1, url, {
          timeoutMs: 100,
          signal: abort.signal,
        }),
      ).rejects.toThrow("Temporary page cancelled")
      await vi.advanceTimersByTimeAsync(600)
      await waiting
    })
  })

  it("holds page readiness until the Aliyun challenge clears", async () => {
    vi.useFakeTimers()
    vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
      status: "complete",
    } as any)
    vi.mocked(checkTempContextProtectionGuards).mockResolvedValueOnce({
      passed: false,
      verificationRequired: true,
      capPassed: true,
      cloudflarePassed: true,
      aliyunPassed: false,
    })
    const ready = vi.fn()
    const waiting = waitForTabComplete(1).then(ready)
    await vi.advanceTimersByTimeAsync(500)
    expect(ready).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    await waiting
    expect(ready).toHaveBeenCalledOnce()
  })

  it("reports a bounded protection timeout separately from page loading", async () => {
    vi.useFakeTimers()
    vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
      status: "complete",
    } as any)
    vi.mocked(checkTempContextProtectionGuards).mockResolvedValue({
      passed: false,
      verificationRequired: true,
      capPassed: true,
      cloudflarePassed: true,
      aliyunPassed: false,
    })
    const result = expect(waitForTabComplete(1)).rejects.toMatchObject({
      name: "ProtectionPageTimeoutError",
    })
    await vi.advanceTimersByTimeAsync(20_000)
    await result
    vi.mocked(checkTempContextProtectionGuards).mockResolvedValue({
      passed: true,
      verificationRequired: false,
      capPassed: true,
      cloudflarePassed: true,
      aliyunPassed: true,
    })
  })

  describe("removeInstalledDownloadBlockRules", () => {
    it("calls rule removal functions when IDs are provided", async () => {
      const removeDnrSpy = vi
        .spyOn(dnrCookieInjector, "removeTempWindowDownloadBlockRule")
        .mockResolvedValue(undefined)
      const removeFfSpy = vi
        .spyOn(firefoxBlocker, "removeFirefoxTempWindowDownloadBlockRule")
        .mockResolvedValue(undefined)

      await removeInstalledDownloadBlockRules(123, 456)

      expect(removeDnrSpy).toHaveBeenCalledWith(123)
      expect(removeFfSpy).toHaveBeenCalledWith(456)
    })

    it("skips removal when IDs are null or undefined", async () => {
      const removeDnrSpy = vi
        .spyOn(dnrCookieInjector, "removeTempWindowDownloadBlockRule")
        .mockResolvedValue(undefined)
      const removeFfSpy = vi
        .spyOn(firefoxBlocker, "removeFirefoxTempWindowDownloadBlockRule")
        .mockResolvedValue(undefined)

      await removeInstalledDownloadBlockRules(null, undefined)

      expect(removeDnrSpy).not.toHaveBeenCalled()
      expect(removeFfSpy).not.toHaveBeenCalled()
    })
  })

  describe("resolveTempContextPreferenceMode and resolveTempWindowSize", () => {
    it("resolves preferred mode from userPreferences", async () => {
      vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
        tempWindowFallback: { tempContextMode: "window" },
      } as any)

      expect(await resolveTempContextPreferenceMode()).toBe("window")
    })

    it("falls back to default mode when preferences reject or are empty", async () => {
      vi.spyOn(userPreferences, "getPreferences").mockRejectedValue(
        new Error("Storage error"),
      )

      expect(await resolveTempContextPreferenceMode()).toBe("auto")
    })

    it("resolves temp window size from preferences", async () => {
      vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
        tempWindowFallback: { windowWidth: 1024, windowHeight: 768 },
      } as any)

      const size = await resolveTempWindowSize()
      expect(size.width).toBe(1024)
      expect(size.height).toBe(768)
    })

    it("handles failure when getting preferences for window size", async () => {
      vi.spyOn(userPreferences, "getPreferences").mockRejectedValue(
        new Error("Storage fail"),
      )

      const size = await resolveTempWindowSize()
      expect(typeof size.width).toBe("number")
      expect(typeof size.height).toBe("number")
    })
  })

  describe("getTempContextTabSnapshot", () => {
    it("returns tab url and status when getTab succeeds", async () => {
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        id: 1,
        url: "https://example.com/page",
        status: "complete",
      } as any)

      const snapshot = await getTempContextTabSnapshot(1)
      expect(snapshot).toEqual({
        url: "https://example.com/page",
        status: "complete",
      })
    })

    it("returns null when getTab throws", async () => {
      vi.spyOn(browserApi_tabs, "getTab").mockRejectedValue(
        new Error("Tab closed"),
      )

      const snapshot = await getTempContextTabSnapshot(999)
      expect(snapshot).toBeNull()
    })
  })

  describe("navigateTempContextToPage", () => {
    it.each([true, false])(
      "uses interactive readiness only when requested (%s)",
      async (allowInteractive) => {
        vi.useFakeTimers()
        const url = "https://example.com/checkin"
        const getTab = vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
          url,
          status: "loading",
          active: false,
          highlighted: false,
          incognito: false,
          index: 0,
          pinned: false,
        })
        const receiver = vi
          .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
          .mockResolvedValue({
            url,
            readyState: "interactive",
            timeOrigin: 1,
          })
        const ready = vi.fn()
        const waiting = navigateTempContextToPage(
          { tabId: 2, currentUrl: url } as Parameters<
            typeof navigateTempContextToPage
          >[0],
          url,
          {
            requestId: "check-in",
            origin: "https://example.com",
            allowInteractive,
          },
        ).then(ready)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(ready).not.toHaveBeenCalled()
        expect(receiver).not.toHaveBeenCalled()
        if (allowInteractive) {
          await vi.advanceTimersByTimeAsync(20_000)
        } else {
          const tab = await getTab.mock.results[0]!.value
          getTab.mockResolvedValue({ ...tab, status: "complete" })
          await vi.advanceTimersByTimeAsync(1_000)
        }
        await waiting
        expect(ready).toHaveBeenCalledOnce()
      },
    )

    it("returns immediately if current tab already at destination and complete", async () => {
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        id: 10,
        url: "https://example.com/dest",
        status: "complete",
      } as any)
      const updateTabSpy = vi.spyOn(browserApi_tabs, "updateTab")

      const context: any = { tabId: 10, currentUrl: "https://example.com/dest" }
      await navigateTempContextToPage(context, "https://example.com/dest", {
        requestId: "req-nav-1",
        origin: "https://example.com",
      })

      expect(updateTabSpy).not.toHaveBeenCalled()
    })

    it("throws if signal is already aborted", async () => {
      const controller = new AbortController()
      controller.abort()

      const context: any = { tabId: 10, currentUrl: "https://example.com" }
      await expect(
        navigateTempContextToPage(context, "https://example.com/new", {
          requestId: "req-nav-2",
          origin: "https://example.com",
          signal: controller.signal,
        }),
      ).rejects.toThrow()
    })
  })

  describe("prepareTempContextFetchOptions", () => {
    it.each([
      ["GET", "https://anyrouter.top/api/token/?p=1&size=10"],
      ["POST", "https://anyrouter.top/api/token/1/key"],
      ["GET", "https://bananarouter.com/api/tokens/1/secret"],
      ["GET", "https://relay.example/checkin/api/status"],
      ["POST", "https://new-api.example/api/token/1/key"],
    ])(
      "retains omit with a single exact %s rule for %s, including on rule failure",
      async (method, url) => {
        const rawOptions = {
          method,
          credentials: "omit" as const,
          headers: { Authorization: "Bearer fixture" },
        }
        const clearance = "acw_sc__v2=" + "a".repeat(40)
        vi.spyOn(browser.runtime, "getURL").mockReturnValue(
          "chrome-extension://example/",
        )
        const execute = vi
          .spyOn(browser.scripting, "executeScript")
          .mockResolvedValue([{ frameId: 0, result: clearance }])
        const ambient = vi
          .spyOn(cookieHelper, "getCookieHeaderForUrl")
          .mockResolvedValue("other=private")
        const inject = vi
          .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
          .mockResolvedValueOnce(1001)
          .mockResolvedValue(null)
        const run = () =>
          prepareTempContextFetchOptions({
            tabId: 5,
            url,
            rawOptions,
            resolvedAuthType: AuthTypeEnum.AccessToken,
            scriptChallengeRead: true,
          })
        await expect(run()).resolves.toEqual({
          ruleIds: [1001],
          effectiveFetchOptions: rawOptions,
        })
        expect(inject).toHaveBeenCalledExactlyOnceWith({
          tabId: 5,
          url,
          cookieHeader: clearance,
          exactRequestMethod: method.toLowerCase(),
        })
        await expect(run()).resolves.toEqual({
          ruleIds: [],
          effectiveFetchOptions: rawOptions,
        })
        execute.mockRejectedValueOnce(new Error("Tab closed"))
        await expect(run()).resolves.toEqual({
          ruleIds: [],
          effectiveFetchOptions: rawOptions,
        })
        expect(inject).toHaveBeenCalledTimes(2)
        expect(ambient).not.toHaveBeenCalled()
      },
    )

    it.each([undefined, { Authorization: "Bearer malformed token" }])(
      "never borrows another login for a challenged read with headers %j",
      async (headers) => {
        const ambient = vi
          .spyOn(cookieHelper, "getCookieHeaderForUrl")
          .mockResolvedValue("other=private")
        const rawOptions = {
          method: "GET",
          credentials: "omit" as const,
          headers,
        }
        const result = await prepareTempContextFetchOptions({
          tabId: 5,
          url: "https://bananarouter.com/api/tokens/1/secret",
          rawOptions,
          resolvedAuthType: AuthTypeEnum.AccessToken,
          scriptChallengeRead: true,
        })
        expect(ambient).not.toHaveBeenCalled()
        expect(result).toEqual({
          ruleIds: [],
          effectiveFetchOptions: rawOptions,
        })
      },
    )

    it.each([
      ["https://weiwan.me", "POST", "/api/token/"],
      ["https://mujian.online", "DELETE", "/api/token/22"],
      ["https://manliao.cyou", "POST", "/api/token/"],
    ])(
      "limits the %s key Cookie to the requested %s %s",
      async (origin, method, path) => {
        vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue("")
        const inject = vi
          .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
          .mockResolvedValue(1001)
        const url = origin + path
        await prepareTempContextFetchOptions({
          tabId: 5,
          url,
          rawOptions: { method, credentials: "include" },
          resolvedAuthType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "storefront_customer=saved-login",
        })
        const { condition } = dnrCookieInjector.buildTempWindowCookieRule(
          inject.mock.calls[0]![0],
        )
        const matches = new RegExp(condition.regexFilter)
        expect(matches.test(url)).toBe(true)
        expect(matches.test(origin + "/api/storefront/session")).toBe(false)
        expect(matches.test(url + "1")).toBe(false)
        expect(matches.test(url + "?p=1")).toBe(false)
        expect(condition).toMatchObject({
          tabIds: [5],
          isUrlFilterCaseSensitive: true,
          requestMethods: [method.toLowerCase()],
        })
      },
    )

    it.each([
      ["pmplan", "http://localhost:8000", "pmplan_session=b", "session=aux"],
      [
        "gptgod",
        "https://gptgod.online",
        "EGG_SESS=b; EGG_SESS.sig=b",
        "EGG_SESS=a",
      ],
      [
        "weiwan",
        "https://mujian.online",
        "storefront_mujian_customer=b",
        "session=aux",
      ],
      ["cubence", "https://cubence.com", "token=b", "session=aux"],
    ])(
      "does not borrow the %s browser login or signature",
      async (siteType, originUrl, ambient, saved) => {
        vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
          `${ambient}; waf=fresh`,
        )
        const inject = vi
          .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
          .mockResolvedValue(1001)
        await prepareTempContextFetchOptions({
          tabId: 5,
          url: originUrl + "/api/me",
          siteType,
          originUrl,
          rawOptions: { method: "GET" },
          resolvedAuthType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: saved,
        })
        expect(inject).toHaveBeenCalledWith(
          expect.objectContaining({ cookieHeader: `waf=fresh; ${saved}` }),
        )
      },
    )

    it.each([
      ["http://localhost:8001", "session=aux"],
      ["http://localhost:8000", "pmplan_session=a; pmplan_session=b"],
    ])(
      "refuses an unbound or ambiguous PM-Plan header at %s before reading cookies",
      async (url, saved) => {
        const read = vi
          .spyOn(cookieHelper, "getCookieHeaderForUrl")
          .mockResolvedValue("")
        const inject = vi
          .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
          .mockResolvedValue(1001)
        await expect(
          prepareTempContextFetchOptions({
            tabId: 5,
            url,
            siteType: "pmplan",
            originUrl: "http://localhost:8000",
            rawOptions: {},
            resolvedAuthType: AuthTypeEnum.Cookie,
            cookieAuthSessionCookie: saved,
          }),
        ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
        expect(read).not.toHaveBeenCalled()
        expect(inject).not.toHaveBeenCalled()
      },
    )

    it.each([
      { originUrl: "https://other.example", useIncognito: false },
      { originUrl: "https://cubence.com", useIncognito: true },
    ])(
      "rejects an unbound console page before reading supplements ($originUrl, private=$useIncognito)",
      async (scope) => {
        const read = vi.spyOn(cookieHelper, "getCookieHeaderForUrl")
        await expect(
          prepareTempContextFetchOptions({
            ...scope,
            tabId: 5,
            siteType: "cubence",
            url: "https://cubence.com/api/auth/me",
            rawOptions: {},
            resolvedAuthType: AuthTypeEnum.Cookie,
            cookieAuthSessionCookie: "token=saved",
          }),
        ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
        expect(read).not.toHaveBeenCalled()
      },
    )

    it("keeps a private Firefox GET in its named store without reloading a newer account", async () => {
      vi.spyOn(
        protectionBypass,
        "isProtectionBypassFirefoxEnv",
      ).mockReturnValue(true)
      vi.spyOn(browser.permissions, "contains").mockResolvedValue(true)
      const lookup = vi.spyOn(accountQueries, "getAccountById")
      const read = vi
        .spyOn(cookieHelper, "getCookieHeaderForUrl")
        .mockResolvedValue("token=other; waf=private")
      const originUrl = "https://cubence.com"
      const url = originUrl + "/api/auth/me"
      const prepared = await prepareTempContextFetchOptions({
        tabId: 5,
        url,
        originUrl,
        siteType: "cubence",
        accountId: "saved",
        useIncognito: true,
        cookieStoreId: "firefox-private",
        rawOptions: { redirect: "manual" },
        resolvedAuthType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "token=saved",
      })
      expect(lookup).not.toHaveBeenCalled()
      expect(read).toHaveBeenCalledWith(
        url,
        expect.objectContaining({ storeId: "firefox-private" }),
      )
      expect(prepared.firefoxCookie).toEqual({
        cookie: "waf=private; token=saved",
        method: "GET",
      })
      expect(prepared.effectiveFetchOptions).toMatchObject({
        credentials: "omit",
        redirect: "manual",
      })
    })

    it("does not inject an empty override when a saved header contains no Cookie pairs", async () => {
      vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
        "token=other",
      )
      const inject = vi.spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
      await expect(
        prepareTempContextFetchOptions({
          tabId: 5,
          siteType: "cubence",
          originUrl: "https://cubence.com",
          url: "https://cubence.com/api/auth/me",
          rawOptions: {},
          resolvedAuthType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "malformed",
        }),
      ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
      expect(inject).not.toHaveBeenCalled()
    })

    it("uses the stored deployment for a page request with only an account reference", async () => {
      const origin = "https://gptgod.online"
      vi.spyOn(accountQueries, "getAccountById").mockResolvedValue(
        buildSiteAccount({
          authType: AuthTypeEnum.Cookie,
          site_type: "gptgod",
          site_url: origin,
          cookieAuth: { sessionCookie: "EGG_SESS=a" },
        }),
      )
      vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
        "EGG_SESS.sig=b; lang=en; session_2=other",
      )
      const inject = vi
        .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
        .mockResolvedValue(1001)
      await prepareTempContextFetchOptions({
        tabId: 5,
        url: origin + "/api/me",
        accountId: "legacy",
        originUrl: origin,
        rawOptions: {},
        resolvedAuthType: AuthTypeEnum.Cookie,
      })
      expect(inject).toHaveBeenCalledWith(
        expect.objectContaining({ cookieHeader: "lang=en; EGG_SESS=a" }),
      )
    })

    it("refuses to reinterpret a saved console login as another account type", async () => {
      const origin = "https://gptgod.online"
      vi.spyOn(accountQueries, "getAccountById").mockResolvedValue(
        buildSiteAccount({
          authType: AuthTypeEnum.Cookie,
          site_type: "gptgod",
          site_url: origin,
          cookieAuth: { sessionCookie: "session=aux" },
        }),
      )
      const read = vi
        .spyOn(cookieHelper, "getCookieHeaderForUrl")
        .mockResolvedValue("EGG_SESS=b")
      vi.spyOn(
        dnrCookieInjector,
        "applyTempWindowCookieRule",
      ).mockResolvedValue(1001)
      await expect(
        prepareTempContextFetchOptions({
          tabId: 5,
          url: origin + "/api/me",
          siteType: "new-api",
          accountId: "existing",
          originUrl: origin,
          rawOptions: {},
          resolvedAuthType: AuthTypeEnum.Cookie,
        }),
      ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
      expect(read).not.toHaveBeenCalled()
    })

    it("isolates Firefox page overrides by store and keeps the saved priority for other fields", async () => {
      vi.spyOn(
        protectionBypass,
        "isProtectionBypassFirefoxEnv",
      ).mockReturnValue(true)
      vi.spyOn(browser.permissions, "contains").mockResolvedValue(true)
      const read = vi.spyOn(browser.cookies, "getAll").mockImplementation(
        async ({ storeId }) =>
          [
            { name: "waf", value: storeId, storeId },
            { name: "lang", value: "new", storeId },
            { name: "uid", value: "wrong", storeId: "other" },
            {
              name: "partitioned",
              value: "wrong",
              storeId,
              partitionKey: { topLevelSite: "https://elsewhere.example" },
            },
            { name: "old", value: "expired", storeId, expirationDate: 1 },
            { name: "token", value: "b", storeId },
          ].map((cookie) => ({
            ...cookie,
            path: "/",
            domain: "cubence.com",
          })) as browser.cookies.Cookie[],
      )
      const originUrl = "https://cubence.com"
      for (const cookieStoreId of ["one", "two"]) {
        const prepared = await prepareTempContextFetchOptions({
          tabId: 5,
          url: originUrl + "/api/me",
          siteType: "cubence",
          originUrl,
          rawOptions: { method: "POST" },
          resolvedAuthType: AuthTypeEnum.Cookie,
          cookieStoreId,
          cookieAuthSessionCookie: "session=aux; lang=saved",
        })
        expect(prepared.firefoxCookie).toEqual({
          method: "POST",
          cookie: `waf=${cookieStoreId}; lang=saved; session=aux`,
        })
        expect(prepared.effectiveFetchOptions).toMatchObject({
          credentials: "omit",
          redirect: "error",
        })
        expect(read).toHaveBeenCalledWith(
          expect.objectContaining({ storeId: cookieStoreId }),
        )
      }
    })

    it("installs one combined Cookie rule using the selected store for an explicit session", async () => {
      const read = vi
        .spyOn(cookieHelper, "getCookieHeaderForUrl")
        .mockResolvedValue("acw_sc__v2=clearance")
      const inject = vi
        .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
        .mockResolvedValue(1001)
      const result = await prepareTempContextFetchOptions({
        tabId: 5,
        url: "https://anyrouter.top/api/user/self",
        rawOptions: { credentials: "omit", method: "POST" },
        resolvedAuthType: AuthTypeEnum.Cookie,
        cookieStoreId: "selected",
        cookieAuthSessionCookie: "session=draft",
      })
      expect(read).toHaveBeenCalledExactlyOnceWith(
        "https://anyrouter.top/api/user/self",
        {
          includeSession: false,
          storeId: "selected",
        },
      )
      expect(inject).toHaveBeenCalledExactlyOnceWith({
        tabId: 5,
        url: "https://anyrouter.top/api/user/self",
        cookieHeader: "acw_sc__v2=clearance; session=draft",
      })
      expect(result.ruleIds).toEqual([1001])
    })
    it("refuses to borrow the browser login when the supplied session cannot be injected", async () => {
      vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
        "acw_sc__v2=clearance",
      )
      vi.spyOn(
        dnrCookieInjector,
        "applyTempWindowCookieRule",
      ).mockResolvedValue(null)
      await expect(
        prepareTempContextFetchOptions({
          tabId: 5,
          url: "https://anyrouter.top/api/user/self",
          rawOptions: { credentials: "include" },
          resolvedAuthType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "session=draft",
        }),
      ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
    })
    it("injects WAF cookies in chromium for credentials=omit", async () => {
      vi.spyOn(
        protectionBypass,
        "isProtectionBypassFirefoxEnv",
      ).mockReturnValue(false)
      vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
        "cf_clearance=abc",
      )
      vi.spyOn(
        dnrCookieInjector,
        "applyTempWindowCookieRule",
      ).mockResolvedValue(1001)

      const result = await prepareTempContextFetchOptions({
        tabId: 5,
        url: "https://example.com/api",
        rawOptions: { credentials: "omit" },
      })

      expect(result.ruleIds).toContain(1001)
      expect(result.effectiveFetchOptions.credentials).toBe("include")
    })

    it("keeps token verification isolated while adding WAF cookies to the page fetch", async () => {
      vi.spyOn(
        protectionBypass,
        "isProtectionBypassFirefoxEnv",
      ).mockReturnValue(false)
      const readCookies = vi
        .spyOn(cookieHelper, "getCookieHeaderForUrl")
        .mockResolvedValue("acw_sc__v2=clearance")
      const inject = vi
        .spyOn(dnrCookieInjector, "applyTempWindowCookieRule")
        .mockResolvedValue(1001)

      const result = await prepareTempContextFetchOptions({
        tabId: 5,
        url: "https://anyrouter.top/api/user/self",
        rawOptions: {
          credentials: "omit",
          headers: { Authorization: "Bearer migration-token" },
        },
        resolvedAuthType: AuthTypeEnum.AccessToken,
      })

      expect(readCookies).toHaveBeenCalledExactlyOnceWith(
        "https://anyrouter.top/api/user/self",
        { includeSession: false },
      )
      expect(inject).toHaveBeenCalledExactlyOnceWith({
        tabId: 5,
        url: "https://anyrouter.top/api/user/self",
        cookieHeader: "acw_sc__v2=clearance",
      })
      expect(result.effectiveFetchOptions).toMatchObject({
        credentials: "include",
        headers: { Authorization: "Bearer migration-token" },
      })
    })

    it("handles cookie auth in Firefox env with custom header", async () => {
      vi.spyOn(
        protectionBypass,
        "isProtectionBypassFirefoxEnv",
      ).mockReturnValue(true)
      vi.spyOn(cookieHelper, "getCookieHeaderForUrl").mockResolvedValue(
        "waf=123",
      )

      const result = await prepareTempContextFetchOptions({
        tabId: 6,
        url: "https://example.com/api",
        rawOptions: { headers: {} },
        resolvedAuthType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=xyz",
        addFirefoxAuthModeHeader: true,
      })

      expect(result.effectiveFetchOptions.credentials).toBe("include")
      expect(
        (result.effectiveFetchOptions.headers as any)[
          cookieHelper.COOKIE_SESSION_OVERRIDE_HEADER_NAME.toLowerCase()
        ],
      ).toBe("session=xyz")
    })
  })

  describe("showShieldBypassUiInTab", () => {
    it("sends message to content script successfully", async () => {
      const sendTabMessageSpy = vi
        .spyOn(browserApi_runtimeMessages, "sendTabMessageWithRetry")
        .mockResolvedValue({} as any)

      await showShieldBypassUiInTab({
        tabId: 42,
        origin: "https://example.com",
        requestId: "req-shield-1",
      })

      expect(sendTabMessageSpy).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          origin: "https://example.com",
          requestId: "req-shield-1",
        }),
        expect.any(Object),
      )
    })
  })

  describe("waitForTabComplete", () => {
    it.each([false, true])(
      "keeps unfinished non-protected tabs within the load deadline (loading checks %s)",
      async (checkProtectionWhileLoading) => {
        vi.useFakeTimers()
        const origin = "https://example.com"
        vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
          url: origin,
          status: "loading",
        } as browser.tabs.Tab)
        const result = waitForTabComplete(7, {
          origin,
          checkProtectionWhileLoading,
        }).then(
          () => "ready",
          (error: unknown) => error,
        )
        await vi.advanceTimersByTimeAsync(20_000)
        expect(await result).toBeInstanceOf(Error)
        expect(await result).not.toHaveProperty(
          "name",
          "ProtectionPageTimeoutError",
        )
        if (checkProtectionWhileLoading)
          expect(checkTempContextProtectionGuards).toHaveBeenCalled()
        else expect(checkTempContextProtectionGuards).not.toHaveBeenCalled()
        expect(vi.getTimerCount()).toBe(0)
      },
    )

    it("waits for full load after a clear loading guard before admitting the tab", async () => {
      vi.useFakeTimers()
      const origin = "https://example.com"
      const tab = { status: "loading", url: origin } as browser.tabs.Tab
      vi.spyOn(browserApi_tabs, "getTab").mockImplementation(async () => tab)
      const ready = vi.fn()
      const waiting = waitForTabComplete(7, {
        origin,
        checkProtectionWhileLoading: true,
      }).then(ready)
      await vi.advanceTimersByTimeAsync(1000)
      expect(ready).not.toHaveBeenCalled()
      tab.status = "complete"
      await vi.advanceTimersByTimeAsync(1000)
      await waiting
      expect(ready).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    })

    it("recognizes protection while a refreshed tab is still loading within the original deadline", async () => {
      vi.useFakeTimers()
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        id: 7,
        url: "https://example.com/guard",
        status: "loading",
      } as browser.tabs.Tab)
      vi.mocked(checkTempContextProtectionGuards).mockResolvedValue({
        passed: false,
        verificationRequired: true,
        verificationMatchesOrigin: true,
        capPassed: true,
        cloudflarePassed: false,
        aliyunPassed: true,
      })
      const result = waitForTabComplete(7, {
        origin: "https://example.com",
        checkProtectionWhileLoading: true,
      }).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await result).toMatchObject({
        name: "ProtectionPageTimeoutError",
        verificationMatchesOrigin: true,
      })
      vi.mocked(checkTempContextProtectionGuards).mockResolvedValue({
        passed: true,
        verificationRequired: false,
        capPassed: true,
        cloudflarePassed: true,
        aliyunPassed: true,
      })
    })

    it("resolves when tab completes and guards pass", async () => {
      vi.spyOn(browserApi_tabs, "getTab").mockResolvedValue({
        id: 7,
        status: "complete",
      } as any)

      await expect(
        waitForTabComplete(7, {
          requestId: "req-wait-1",
          origin: "https://example.com",
        }),
      ).resolves.toBeUndefined()
    })

    it("rejects immediately when aborted signal is provided", async () => {
      const controller = new AbortController()
      controller.abort()

      await expect(
        waitForTabComplete(8, {
          requestId: "req-wait-2",
          origin: "https://example.com",
          signal: controller.signal,
        }),
      ).rejects.toThrow("Temporary page cancelled")
    })

    it("rejects when getTab throws", async () => {
      vi.spyOn(browserApi_tabs, "getTab").mockRejectedValue(
        new Error("Tab destroyed"),
      )

      await expect(
        waitForTabComplete(9, {
          requestId: "req-wait-3",
          origin: "https://example.com",
        }),
      ).rejects.toThrow("Tab destroyed")
    })
  })
})
