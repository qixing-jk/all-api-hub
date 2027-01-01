import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest"

import {
  OPENROUTER_BOOTSTRAP_ATTEMPT_OUTCOMES,
  OPENROUTER_BOOTSTRAP_MUTATION_STATES,
} from "~/constants/openRouterBootstrap"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { TEMP_CONTEXT_MODES } from "~/constants/tempContextMode"
import { NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND } from "~/services/accountSiteOnboarding/contracts"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { executeTempCheckinFeedbackScan } from "~/services/browsingContext/tempPage/checkinFeedbackScan"
import {
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { PROTECTION_BYPASS_EXECUTION_VERSION } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import {
  AUTH_MODE,
  COOKIE_SESSION_OVERRIDE_HEADER_NAME,
} from "~/utils/browser/cookieHelper"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { advanceTempWindowTimersUntil } from "./advanceTempWindowTimers"
import { createTempPageTabFixture } from "./tempPageTabFixture"

vi.mock("~/services/browsingContext/tempPage/checkinFeedbackScan", () => ({
  executeTempCheckinFeedbackScan: vi.fn(),
}))

const {
  trackProductAnalyticsActionCompletedMock,
  recordTempWindowFetchResultMock,
  recordTempWindowTurnstileFetchResultMock,
  recordShieldBypassFocusObservationMock,
  createBrowserFocusObservationMock,
  loggerErrorMock,
  loggerWarnMock,
  handleTempWindowOpenRouterManagementKeyActionMock,
} = vi.hoisted(() => ({
  trackProductAnalyticsActionCompletedMock: vi.fn(),
  recordTempWindowFetchResultMock: vi.fn(),
  recordTempWindowTurnstileFetchResultMock: vi.fn(),
  recordShieldBypassFocusObservationMock: vi.fn(),
  createBrowserFocusObservationMock: vi.fn(),
  loggerErrorMock: vi.fn(),
  loggerWarnMock: vi.fn(),
  handleTempWindowOpenRouterManagementKeyActionMock: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionCompleted:
    trackProductAnalyticsActionCompletedMock,
}))

vi.mock("~/services/productAnalytics/facts/shieldBypassSummary", () => ({
  recordShieldBypassTempWindowFetchResult: recordTempWindowFetchResultMock,
  recordShieldBypassTempWindowTurnstileFetchResult:
    recordTempWindowTurnstileFetchResultMock,
  recordShieldBypassFocusObservation: recordShieldBypassFocusObservationMock,
}))

/**
 * Temp-window attempts are counted into the daily shield-bypass summary instead
 * of emitting one completion event per request, so no temp-window path may
 * reach the per-action analytics helper.
 */
function expectNoPerRequestTempWindowCompletion() {
  expect(trackProductAnalyticsActionCompletedMock).not.toHaveBeenCalled()
}

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    error: loggerErrorMock,
    warn: loggerWarnMock,
  }),
}))

const originalBrowser = (globalThis as any).browser

const createDeferred = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

describe("tempWindowPool window fallback", () => {
  let createTabMock: ReturnType<typeof vi.fn>
  let createWindowMock: ReturnType<typeof vi.fn>
  let removeTabMock: ReturnType<typeof vi.fn>
  let removeWindowMock: ReturnType<typeof vi.fn>
  let hasWindowsApiMock: ReturnType<typeof vi.fn>
  let isAllowedIncognitoAccessMock: ReturnType<typeof vi.fn>
  let onTabRemovedMock: ReturnType<typeof vi.fn>
  let onWindowRemovedMock: ReturnType<typeof vi.fn>
  let getAccountByIdMock: ReturnType<typeof vi.fn>
  let getCookieHeaderForUrlMock: ReturnType<typeof vi.fn>
  let addAuthMethodHeaderMock: ReturnType<typeof vi.fn>
  let applyFirefoxTempWindowDownloadBlockRuleMock: ReturnType<typeof vi.fn>
  let removeFirefoxTempWindowDownloadBlockRuleMock: ReturnType<typeof vi.fn>
  let applyTempWindowDownloadBlockRuleMock: ReturnType<typeof vi.fn>
  let removeTempWindowDownloadBlockRuleMock: ReturnType<typeof vi.fn>
  let applyTempWindowCookieRuleMock: ReturnType<typeof vi.fn>
  let removeTempWindowCookieRuleMock: ReturnType<typeof vi.fn>
  let isProtectionBypassFirefoxEnvMock: ReturnType<typeof vi.fn>
  let getSiteTypeMock: ReturnType<typeof vi.fn>
  let getPreferencesMock: ReturnType<typeof vi.fn>
  let sendMessageMock: Mock
  let tabsGetMock: Mock
  let tabsQueryMock: ReturnType<typeof vi.fn>
  let tabsUpdateMock: Mock
  let isMobileRuntime: boolean
  let isTabletRuntime: boolean
  let tempContextMode: "auto" | "window" | "composite" | "tab"

  beforeEach(() => {
    createTabMock = vi.fn()
    createWindowMock = vi.fn()
    removeTabMock = vi.fn().mockResolvedValue(undefined)
    removeWindowMock = vi.fn().mockResolvedValue(undefined)
    hasWindowsApiMock = vi.fn(() => true)
    isAllowedIncognitoAccessMock = vi.fn().mockResolvedValue(true)
    onTabRemovedMock = vi.fn(() => () => {})
    onWindowRemovedMock = vi.fn(() => () => {})
    getAccountByIdMock = vi.fn()
    getCookieHeaderForUrlMock = vi.fn().mockResolvedValue("")
    addAuthMethodHeaderMock = vi.fn(
      async (headers: HeadersInit, mode: string) => ({
        ...(headers as Record<string, string>),
        "X-Auth-Mode": mode,
      }),
    )
    applyFirefoxTempWindowDownloadBlockRuleMock = vi
      .fn()
      .mockResolvedValue(null)
    removeFirefoxTempWindowDownloadBlockRuleMock = vi
      .fn()
      .mockResolvedValue(undefined)
    applyTempWindowDownloadBlockRuleMock = vi.fn().mockResolvedValue(null)
    removeTempWindowDownloadBlockRuleMock = vi.fn().mockResolvedValue(undefined)
    applyTempWindowCookieRuleMock = vi.fn().mockResolvedValue(null)
    removeTempWindowCookieRuleMock = vi.fn().mockResolvedValue(true)
    isProtectionBypassFirefoxEnvMock = vi.fn(() => false)
    getSiteTypeMock = vi.fn().mockResolvedValue("new-api")
    getPreferencesMock = vi.fn().mockImplementation(() =>
      Promise.resolve({
        tempWindowFallback: {
          tempContextMode,
        },
      }),
    )
    sendMessageMock = vi.fn(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetRenderedTitle:
            return { success: true, title: "Example title" }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: true,
              data: {
                userId: "user-1",
                user: "alice",
                accessToken: "access-token",
                siteTypeHint: "new-api",
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "ok",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )
    tabsGetMock = vi.fn().mockResolvedValue({ status: "complete" })
    tabsQueryMock = vi.fn().mockResolvedValue([])
    tabsUpdateMock = vi.fn().mockResolvedValue(undefined)
    isMobileRuntime = false
    isTabletRuntime = false
    tempContextMode = "window"
    trackProductAnalyticsActionCompletedMock.mockReset()
    recordTempWindowFetchResultMock.mockReset()
    recordTempWindowTurnstileFetchResultMock.mockReset()
    recordShieldBypassFocusObservationMock
      .mockReset()
      .mockResolvedValue(undefined)
    createBrowserFocusObservationMock
      .mockReset()
      .mockImplementation((start: "focused" | "unfocused" | "unknown") => ({
        finish: vi.fn().mockResolvedValue({
          start,
          transition:
            start === "focused"
              ? "remained_focused"
              : start === "unfocused"
                ? "remained_unfocused"
                : "unknown",
          end: start,
        }),
        cancel: vi.fn(),
      }))
    loggerErrorMock.mockReset()
    loggerWarnMock.mockReset()
    handleTempWindowOpenRouterManagementKeyActionMock.mockReset()

    vi.useFakeTimers()
    vi.resetModules()
    ;(globalThis as any).browser = {
      storage: originalBrowser.storage,
      runtime: {
        getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
        // `setupTempWindowListeners` also subscribes to runtime messages for the
        // Turnstile assist requests sent by temp-tab content scripts.
        onMessage: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
      tabs: {
        ...createTempPageTabFixture(
          tabsGetMock,
          tabsUpdateMock,
          sendMessageMock,
        ),
        query: tabsQueryMock,
      },
      windows: {
        get: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      },
      alarms: {
        create: vi.fn(),
        get: vi.fn().mockResolvedValue(undefined),
      },
    }

    vi.doMock("~/utils/browser/tabs", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/tabs")>()

      return {
        ...actual,
        createTab: createTabMock,
        onTabRemoved: onTabRemovedMock,
        removeTab: removeTabMock,
      }
    })
    vi.doMock("~/utils/browser/windows", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/windows")>()

      return {
        ...actual,
        createWindow: createWindowMock,
        hasWindowsAPI: hasWindowsApiMock,
        onWindowRemoved: onWindowRemovedMock,
        removeWindow: removeWindowMock,
      }
    })
    vi.doMock("~/utils/browser/runtime", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/runtime")>()

      return {
        ...actual,
        isAllowedIncognitoAccess: isAllowedIncognitoAccessMock,
      }
    })
    vi.doMock("~/utils/browser/device", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/device")>()

      return {
        ...actual,
        getDeviceTypeInfo: vi.fn(() => ({
          type: isMobileRuntime
            ? "mobile"
            : isTabletRuntime
              ? "tablet"
              : "desktop",
          isMobile: isMobileRuntime,
          isTablet: isTabletRuntime,
          isDesktop: !isMobileRuntime && !isTabletRuntime,
          isTouchDevice: isMobileRuntime || isTabletRuntime,
        })),
      }
    })
    vi.doMock("~/utils/browser/browserFocus", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/browserFocus")>()

      return {
        ...actual,
        createBrowserFocusObservation: createBrowserFocusObservationMock,
      }
    })
    vi.doMock("~/services/accounts/accountStorage/accountQueries", () => ({
      accountQueries: {
        getAccountById: getAccountByIdMock,
      },
    }))
    vi.doMock("~/utils/browser/cookieHelper", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/cookieHelper")>()

      return {
        ...actual,
        addAuthMethodHeader: addAuthMethodHeaderMock,
        getCookieHeaderForUrl: getCookieHeaderForUrlMock,
      }
    })
    vi.doMock("~/utils/browser/dnrCookieInjector", () => ({
      applyTempWindowDownloadBlockRule: applyTempWindowDownloadBlockRuleMock,
      applyTempWindowCookieRule: applyTempWindowCookieRuleMock,
      removeTempWindowDownloadBlockRule: removeTempWindowDownloadBlockRuleMock,
      removeTempWindowCookieRule: removeTempWindowCookieRuleMock,
    }))
    vi.doMock("~/utils/browser/firefoxTempWindowDownloadBlocker", () => ({
      applyFirefoxTempWindowDownloadBlockRule:
        applyFirefoxTempWindowDownloadBlockRuleMock,
      removeFirefoxTempWindowDownloadBlockRule:
        removeFirefoxTempWindowDownloadBlockRuleMock,
    }))
    vi.doMock("~/utils/browser/protectionBypass", () => ({
      isProtectionBypassFirefoxEnv: isProtectionBypassFirefoxEnvMock,
    }))
    vi.doMock("~/services/siteDetection/detectSiteType", () => ({
      getAccountSiteType: getSiteTypeMock,
    }))
    vi.doMock(
      "~/services/preferences/userPreferences",
      async (importOriginal) => {
        const actual =
          await importOriginal<
            typeof import("~/services/preferences/userPreferences")
          >()

        return {
          ...actual,
          userPreferences: {
            getPreferences: getPreferencesMock,
          },
        }
      },
    )
    vi.doMock(
      "~/services/browsingContext/tempPage/openrouterManagementKeyAction",
      () => ({
        handleTempWindowOpenRouterManagementKeyAction:
          handleTempWindowOpenRouterManagementKeyActionMock,
      }),
    )
    vi.doMock("~/utils/i18n/core", () => ({
      t: vi.fn((key: string) => key),
    }))
  })

  afterEach(() => {
    ;(globalThis as any).browser = originalBrowser

    vi.useRealTimers()
    vi.doUnmock("~/services/accounts/accountStorage/accountQueries")
    vi.doUnmock("~/utils/browser/cookieHelper")
    vi.doUnmock("~/utils/browser/dnrCookieInjector")
    vi.doUnmock("~/utils/browser/firefoxTempWindowDownloadBlocker")
    vi.doUnmock("~/utils/browser/protectionBypass")
    vi.doUnmock("~/utils/browser/extensionStorage")
    vi.doUnmock("~/utils/browser/tabs")
    vi.doUnmock("~/utils/browser/windows")
    vi.doUnmock("~/utils/browser/runtimeMessages")
    vi.doUnmock("~/utils/browser/runtime")
    vi.doUnmock("~/utils/browser/device")
    vi.doUnmock("~/utils/browser/bookmarks")
    vi.doUnmock("~/utils/browser/storage")
    vi.doUnmock("~/utils/browser/sidePanel")
    vi.doUnmock("~/utils/browser/alarms")
    vi.doUnmock("~/utils/browser/notifications")
    vi.doUnmock("~/utils/browser/contextMenus")
    vi.doUnmock("~/utils/browser/cookies")
    vi.doUnmock("~/utils/browser/action")
    vi.doUnmock("~/utils/browser/permissions")
    vi.doUnmock("~/utils/browser/browserFocus")
    vi.doUnmock("~/services/siteDetection/detectSiteType")
    vi.doUnmock("~/services/preferences/userPreferences")
    vi.doUnmock(
      "~/services/browsingContext/tempPage/openrouterManagementKeyAction",
    )
    vi.doUnmock("~/utils/i18n/core")
    vi.resetModules()
    vi.restoreAllMocks()
  })

  it("executes a constrained New API channel-key session read with fixed request behavior", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 650 })

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "new_api_session_read",
        params: {
          origin: "https://example.invalid",
          action: "channel_key",
          channelId: 12,
          userId: "user-1",
          requestId: "req-new-api-key",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "key_management",
        operation: "session_read",
        cause: "session_required",
        surface: "background",
      }),
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendMessageMock).toHaveBeenCalledWith(650, {
      action: RuntimeActionIds.ContentPerformTempWindowFetch,
      requestId: "req-new-api-key",
      expectedOrigin: "https://example.invalid",
      fetchUrl: "https://example.invalid/api/channel/12/key",
      fetchOptions: expect.objectContaining({
        method: "POST",
        body: "{}",
        credentials: "include",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "New-API-User": "user-1",
        }),
      }),
      responseType: "json",
    })
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
  })

  it("uses the fixed Octopus session-status page without navigating to the API mutation", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 651 })
    let currentUrl = "https://octopus.example.invalid/api/v1/user/status"
    tabsGetMock.mockImplementation(async () => ({
      status: "complete",
      url: currentUrl,
    }))
    tabsUpdateMock.mockImplementation(async (_tabId, update) => {
      currentUrl = update.url
    })

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "octopus_api_fetch",
        params: {
          originUrl: "https://octopus.example.invalid",
          resourceUsername: "example-user",
          fetchUrl: "https://octopus.example.invalid/api/v1/channel/update",
          fetchOptions: { method: "POST", body: "{}" },
          requestId: "req-octopus-update",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "managed_site_channels",
        operation: "fetch",
        cause: "session_required",
        surface: "background",
      }),
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(tabsUpdateMock).toHaveBeenLastCalledWith(651, {
      url: "https://octopus.example.invalid/api/v1/user/status",
    })
    expect(tabsUpdateMock).not.toHaveBeenCalledWith(651, {
      url: "https://octopus.example.invalid",
    })
    expect(tabsUpdateMock).not.toHaveBeenCalledWith(651, {
      url: "https://octopus.example.invalid/api/v1/channel/update",
    })
    expect(sendMessageMock).toHaveBeenCalledWith(
      651,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
        fetchUrl: "https://octopus.example.invalid/api/v1/channel/update",
        fetchOptions: expect.objectContaining({ method: "POST", body: "{}" }),
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )

    currentUrl = "https://octopus.example.invalid/previous-page"
    tabsUpdateMock.mockClear()
    const reusedRequest = executeAuthorizedTempContextTask(
      {
        kind: "octopus_api_fetch",
        params: {
          originUrl: "https://octopus.example.invalid",
          resourceUsername: "example-user",
          fetchUrl: "https://octopus.example.invalid/api/v1/channel/list",
          fetchOptions: { method: "GET" },
          requestId: "req-octopus-reused-list",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "managed_site_channels",
        operation: "fetch",
        cause: "session_required",
        surface: "background",
      }),
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await reusedRequest

    expect(createTabMock).toHaveBeenCalledTimes(1)
    expect(tabsUpdateMock).toHaveBeenCalledWith(651, {
      url: "https://octopus.example.invalid/api/v1/user/status",
    })
  })

  it("fails closed when the Octopus session-status page redirects cross-origin", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 652 })
    tabsGetMock.mockResolvedValue({
      status: "complete",
      url: "https://redirected.example.invalid/login",
    })

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "octopus_api_fetch",
        params: {
          originUrl: "https://octopus.example.invalid",
          resourceUsername: "example-user",
          fetchUrl: "https://octopus.example.invalid/api/v1/channel/list",
          fetchOptions: { method: "GET" },
          requestId: "req-octopus-cross-origin",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "managed_site_channels",
        operation: "fetch",
        cause: "session_required",
        surface: "background",
      }),
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(1500)
    await request

    expect(sendMessageMock).not.toHaveBeenCalledWith(
      652,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: "Temporary context redirected outside the requested origin",
      }),
    )
  })

  it("blocks Firefox popup-source requests at every direct handler boundary without opening a context", async () => {
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)

    const {
      handleAutoDetectSite,
      handleTempWindowCheckinPageAction,
      handleTempWindowFetch,
      handleTempWindowGetRenderedTitle,
      handleTempWindowTurnstileFetch,
    } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const renderedTitleResponse = vi.fn()
    await handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.invalid/rendered-title",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      renderedTitleResponse,
    )

    const autoDetectResponse = vi.fn()
    await handleAutoDetectSite(
      {
        url: "https://example.invalid/account",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      autoDetectResponse,
    )

    const fetchResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/user/self",
        fetchOptions: { method: "GET" },
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      fetchResponse,
    )

    const pageActionResponse = vi.fn()
    await handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "example-user",
        siteType: "new-api",
        trigger: { kind: "checkinButton" },
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      pageActionResponse,
    )

    const turnstileResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/checkin",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      turnstileResponse,
    )

    expect(renderedTitleResponse).toHaveBeenCalledWith({
      success: false,
      error: "settings:refresh.shieldPopupFirefoxNote",
    })
    expect(autoDetectResponse).toHaveBeenCalledWith({
      success: false,
      error: "settings:refresh.shieldPopupFirefoxNote",
    })
    expect(fetchResponse).toHaveBeenCalledWith({
      success: false,
      error: "settings:refresh.shieldPopupFirefoxNote",
    })
    expect(pageActionResponse).toHaveBeenCalledWith({
      success: false,
      reason: "trigger_failed",
      error: "settings:refresh.shieldPopupFirefoxNote",
    })
    expect(turnstileResponse).toHaveBeenCalledWith({
      success: false,
      error: "settings:refresh.shieldPopupFirefoxNote",
      turnstile: { status: "error", hasTurnstile: false },
    })
    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(tabsQueryMock).not.toHaveBeenCalled()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("uses authorized popup presentation for an OpenRouter task despite conflicting legacy source metadata", async () => {
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const authorizeAtAcquire = vi.fn()
    const sendResponse = vi.fn()
    const reportOutcome = vi.fn()

    await executeAuthorizedTempContextTask(
      {
        kind: "openrouter_management_key_action",
        params: {
          requestId: "request-openrouter-firefox-popup",
          operation: {
            kind: "create",
            label: "extension-request-firefox-popup",
          },
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
          protectionBypassExecution: {
            version: PROTECTION_BYPASS_EXECUTION_VERSION,
            kind: "user_command",
            command: "add_account",
            surface: TEMP_WINDOW_REQUEST_SOURCES.Popup,
          },
        },
      },
      authorizeAtAcquire,
      sendResponse,
      reportOutcome,
    )

    expect(reportOutcome).toHaveBeenCalledWith({
      kind: "unavailable",
      reason: "firefox_popup_unsupported",
    })
    expect(sendResponse).toHaveBeenCalledWith({
      requestId: "request-openrouter-firefox-popup",
      operation: "create",
      mutationState: OPENROUTER_BOOTSTRAP_MUTATION_STATES.NotDispatched,
      attemptOutcome: OPENROUTER_BOOTSTRAP_ATTEMPT_OUTCOMES.Failed,
      label: "extension-request-firefox-popup",
    })
    expect(authorizeAtAcquire).not.toHaveBeenCalled()
    expect(
      handleTempWindowOpenRouterManagementKeyActionMock,
    ).not.toHaveBeenCalled()
    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(tabsQueryMock).not.toHaveBeenCalled()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it.each([
    ["defaults popup presentation to visible", undefined, true],
    ["respects an explicit minimize override", false, false],
  ])(
    "%s for an authorized OpenRouter task",
    async (_case, suppressMinimize, expectedSuppressMinimize) => {
      handleTempWindowOpenRouterManagementKeyActionMock.mockImplementationOnce(
        async (request, _suppressMinimize, sendResponse) => {
          sendResponse({
            requestId: request.requestId,
            operation: "create",
            mutationState: OPENROUTER_BOOTSTRAP_MUTATION_STATES.NotDispatched,
            attemptOutcome: OPENROUTER_BOOTSTRAP_ATTEMPT_OUTCOMES.Failed,
            label: request.operation.label,
          })
        },
      )
      const { executeAuthorizedTempContextTask } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const authorizeAtAcquire = vi.fn()
      const sendResponse = vi.fn()

      await executeAuthorizedTempContextTask(
        {
          kind: "openrouter_management_key_action",
          params: {
            requestId: `request-openrouter-popup-${String(suppressMinimize)}`,
            operation: {
              kind: "create",
              label: "extension-request-popup-presentation",
            },
            ...(suppressMinimize === undefined ? {} : { suppressMinimize }),
            protectionBypassExecution: {
              version: PROTECTION_BYPASS_EXECUTION_VERSION,
              kind: "user_command",
              command: "add_account",
              surface: TEMP_WINDOW_REQUEST_SOURCES.Popup,
            },
          },
        },
        authorizeAtAcquire,
        sendResponse,
      )

      expect(
        handleTempWindowOpenRouterManagementKeyActionMock,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: `request-openrouter-popup-${String(suppressMinimize)}`,
        }),
        expectedSuppressMinimize,
        sendResponse,
        authorizeAtAcquire,
      )
      expect(
        handleTempWindowOpenRouterManagementKeyActionMock,
      ).toHaveBeenCalledTimes(1)
      const taskParams =
        handleTempWindowOpenRouterManagementKeyActionMock.mock.calls[0]?.[0]
      expect(taskParams).toBeDefined()
      expect(taskParams).not.toHaveProperty("protectionBypassExecution")
      expect(taskParams).not.toHaveProperty("tempWindowRequestSource")
    },
  )

  it("rolls back popup temp-context creation to a plain tab", async () => {
    tempContextMode = "window"
    createWindowMock.mockRejectedValueOnce(
      new Error("Popup windows are not allowed on this runtime"),
    )
    createTabMock.mockResolvedValueOnce({ id: 101 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-popup",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expectNoPerRequestTempWindowCompletion()
    expect(recordTempWindowFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      undefined,
    )
    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(101, {
      url: "https://example.com",
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(101)
  })

  it("opens a composite context for automatic mode while the browser is focused", async () => {
    tempContextMode = "auto"
    ;(globalThis as any).browser.windows.getLastFocused = vi
      .fn()
      .mockResolvedValue({ id: 1, focused: true })
    createWindowMock.mockResolvedValueOnce({ id: 105 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 106 }])
    createTabMock.mockResolvedValueOnce({ id: 107 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/automatic-focused",
        fetchOptions: { method: "GET" },
        requestId: "req-automatic-focused",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "normal",
        url: "about:blank",
        width: 600,
        height: 720,
      }),
    )
    expect(createTabMock).not.toHaveBeenCalled()
  })

  it("opens an inactive plain tab for automatic mode while the browser is unfocused", async () => {
    tempContextMode = "auto"
    const getLastFocused = vi.fn().mockResolvedValue({ id: 1, focused: false })
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    createTabMock.mockResolvedValueOnce({ id: 108 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/automatic-unfocused",
        fetchOptions: { method: "GET" },
        requestId: "req-automatic-unfocused",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(createWindowMock).not.toHaveBeenCalled()
  })

  it("uses automatic mode when preference reading fails", async () => {
    getPreferencesMock.mockRejectedValue(new Error("preferences unavailable"))
    const getLastFocused = vi.fn().mockResolvedValue({ id: 1, focused: true })
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    createWindowMock.mockResolvedValueOnce({ id: 109 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 110 }])
    createTabMock.mockResolvedValueOnce({ id: 111 })

    const { executeRawTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = executeRawTempContextTask(
      {
        kind: "open_context",
        params: {
          url: "https://example.invalid/preferences-unavailable",
          requestId: "req-preferences-unavailable",
        },
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: "normal" }),
    )
    expect(createTabMock).not.toHaveBeenCalled()
  })

  it.each(["composite", "window"] as const)(
    "opens %s verification windows with persisted custom dimensions",
    async (mode) => {
      tempContextMode = mode
      getPreferencesMock.mockResolvedValue({
        tempWindowFallback: {
          tempContextMode: mode,
          windowWidth: 800,
          windowHeight: 1000,
        },
      })
      createWindowMock.mockResolvedValueOnce({ id: 105, tabs: [{ id: 106 }] })
      tabsQueryMock.mockResolvedValueOnce([{ id: 106 }])
      const { handleTempWindowFetch } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const sendResponse = vi.fn()
      const request = handleTempWindowFetch(
        {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/test",
          fetchOptions: { method: "GET" },
          requestId: "custom-size",
        },
        sendResponse,
      )
      await vi.advanceTimersByTimeAsync(500)
      await request
      expect(createWindowMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: mode === "composite" ? "normal" : "popup",
          width: 800,
          height: 1000,
        }),
      )
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({ success: true }),
      )
    },
  )

  it("reuses a live composite window for automatic mode while unfocused", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 112 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 113 }])

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/first",
        fetchUrl: "https://example.invalid/api/first-composite",
        fetchOptions: { method: "GET" },
        requestId: "req-first-composite",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    tempContextMode = "auto"
    const getLastFocused = vi.fn().mockResolvedValue({ id: 1, focused: false })
    const getCompositeWindow = vi.fn().mockResolvedValue({ id: 112 })
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    ;(globalThis as any).browser.windows.get = getCompositeWindow
    createTabMock.mockResolvedValueOnce({ id: 114 })

    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://other.example.invalid/second",
        fetchUrl: "https://other.example.invalid/api/second-composite",
        fetchOptions: { method: "GET" },
        requestId: "req-second-composite",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(getCompositeWindow).toHaveBeenCalledTimes(2)
    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false, {
      windowId: 112,
    })
  })

  it("clears a stale composite handle before automatic mode resolves to a tab", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 115 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 116 }])

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/first-stale",
        fetchUrl: "https://example.invalid/api/first-stale",
        fetchOptions: { method: "GET" },
        requestId: "req-first-stale",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    tempContextMode = "auto"
    const getLastFocused = vi
      .fn()
      .mockRejectedValue(new Error("focus unavailable"))
    const getCompositeWindow = vi
      .fn()
      .mockRejectedValue(new Error("window closed"))
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    ;(globalThis as any).browser.windows.get = getCompositeWindow
    createTabMock.mockResolvedValueOnce({ id: 117 })

    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://other.example.invalid/second-stale",
        fetchUrl: "https://other.example.invalid/api/second-stale",
        fetchOptions: { method: "GET" },
        requestId: "req-second-stale",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(getCompositeWindow).toHaveBeenCalledTimes(1)
    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
  })

  it("keeps automatic incognito contexts window-backed when focus is unknown", async () => {
    tempContextMode = "auto"
    const getLastFocused = vi
      .fn()
      .mockRejectedValue(new Error("focus unavailable"))
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    createWindowMock.mockRejectedValueOnce(
      new Error("Popup windows are not allowed on this runtime"),
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/checkin",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        useIncognito: true,
        requestId: "req-automatic-incognito",
      },
      sendResponse,
    )

    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({ incognito: true, type: "popup" }),
    )
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: API_ERROR_CODES.TEMP_WINDOW_WINDOW_CREATION_UNAVAILABLE,
      }),
    )
  })

  it("keeps a fixed tab preference even when a live composite window is focused", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 118 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 119 }])

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/fixed-composite",
        fetchUrl: "https://example.invalid/api/fixed-composite",
        fetchOptions: { method: "GET" },
        requestId: "req-fixed-composite",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    tempContextMode = "tab"
    const getLastFocused = vi.fn().mockResolvedValue({ id: 1, focused: true })
    const getCompositeWindow = vi.fn().mockResolvedValue({ id: 118 })
    ;(globalThis as any).browser.windows.getLastFocused = getLastFocused
    ;(globalThis as any).browser.windows.get = getCompositeWindow
    createTabMock.mockResolvedValueOnce({ id: 120 })

    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://other.example.invalid/fixed-tab",
        fetchUrl: "https://other.example.invalid/api/fixed-tab",
        fetchOptions: { method: "GET" },
        requestId: "req-fixed-tab",
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(getCompositeWindow).toHaveBeenCalledTimes(1)
    expect(getLastFocused).toHaveBeenCalledWith({})
    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
  })

  it("samples focus before final authorization and opens or reuses afterward", async () => {
    tempContextMode = "auto"
    const markers: string[] = []
    ;(globalThis as any).browser.windows.getLastFocused = vi.fn(async () => {
      markers.push("focus-snapshot")
      return { id: 1, focused: false }
    })
    createBrowserFocusObservationMock.mockImplementation(() => {
      markers.push("observe-start")
      return {
        finish: vi.fn(async () => {
          markers.push("observe-finish")
          return {
            start: "unfocused",
            transition: "foregrounded",
            end: "focused",
          }
        }),
        cancel: vi.fn(),
      }
    })
    createWindowMock.mockImplementationOnce(async () => {
      markers.push("open-or-reuse")
      return { id: 121 }
    })
    tabsQueryMock.mockResolvedValueOnce([{ id: 122 }])
    const sendMessage = sendMessageMock.getMockImplementation() as (
      tabId: number,
      message: { action: string },
    ) => Promise<unknown>
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentPerformTempWindowFetch) {
        markers.push("protected-task")
      }
      return await sendMessage(tabId, message)
    })
    const authorizeAtAcquire = vi.fn(async () => {
      markers.push("authorize")
      return {
        kind: "allowed" as const,
        adapter: "composite" as const,
        feature: "account_refresh" as const,
        operation: "fetch" as const,
        cause: "api_error_fallback" as const,
        surface: "background" as const,
      }
    })

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const task = (requestId: string, path: string) => ({
      kind: "api_fallback_fetch" as const,
      params: {
        originUrl: `https://example.invalid/${path}`,
        fetchUrl: `https://example.invalid/api/${path}`,
        fetchOptions: { method: "GET" },
        requestId,
      },
    })

    const firstRequest = executeAuthorizedTempContextTask(
      task("req-ordered-open", "ordered-open"),
      authorizeAtAcquire,
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    expect(markers).toEqual([
      "focus-snapshot",
      "authorize",
      "observe-start",
      "open-or-reuse",
      "observe-finish",
      "protected-task",
    ])
    expect(recordShieldBypassFocusObservationMock).toHaveBeenCalledWith({
      observation: {
        start: "unfocused",
        transition: "foregrounded",
        end: "focused",
      },
      adapter: TEMP_CONTEXT_MODES.Composite,
    })

    markers.length = 0
    tabsGetMock.mockImplementation(async () => {
      markers.push("open-or-reuse")
      return { status: "complete" }
    })
    const secondRequest = executeAuthorizedTempContextTask(
      task("req-ordered-reuse", "ordered-reuse"),
      authorizeAtAcquire,
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(markers).toEqual([
      "focus-snapshot",
      "authorize",
      "observe-start",
      "open-or-reuse",
      "observe-finish",
      "protected-task",
    ])
    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect(recordShieldBypassFocusObservationMock).toHaveBeenLastCalledWith({
      observation: {
        start: "unfocused",
        transition: "foregrounded",
        end: "focused",
      },
      adapter: TEMP_CONTEXT_MODES.Composite,
    })
  })

  it("reports the tab adapter actually acquired after window rollback", async () => {
    createWindowMock.mockRejectedValueOnce(
      new Error("Popup windows are not allowed on this runtime"),
    )
    createTabMock.mockResolvedValueOnce({ id: 102 })
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const reportOutcome = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "api_fallback_fetch",
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/fallback",
          fetchOptions: { method: "GET" },
          requestId: "req-reported-window-rollback",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "window",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      vi.fn(),
      reportOutcome,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(reportOutcome).toHaveBeenCalledTimes(1)
    expect(reportOutcome).toHaveBeenCalledWith({
      kind: "allowed",
      adapter: "tab",
      reused: false,
    })
    expect(recordShieldBypassFocusObservationMock).toHaveBeenCalledWith(
      expect.objectContaining({ adapter: TEMP_CONTEXT_MODES.Tab }),
    )
  })

  it("reports the tab adapter actually acquired after composite rollback", async () => {
    createWindowMock.mockRejectedValueOnce(
      new Error("Window creation is not supported for popup or normal windows"),
    )
    createTabMock.mockResolvedValueOnce({ id: 105 })
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const reportOutcome = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "api_fallback_fetch",
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/composite-fallback",
          fetchOptions: { method: "GET" },
          requestId: "req-reported-composite-rollback",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "composite",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      vi.fn(),
      reportOutcome,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(reportOutcome).toHaveBeenCalledTimes(1)
    expect(reportOutcome).toHaveBeenCalledWith({
      kind: "allowed",
      adapter: "tab",
      reused: false,
    })
  })

  it.each(["missing", "unresponsive"])(
    "replaces a reusable tab with a %s content receiver before dispatching a write",
    async (failure) => {
      tempContextMode = "tab"
      createTabMock
        .mockResolvedValueOnce({ id: 701 })
        .mockResolvedValueOnce({ id: 702 })
      const { executeAuthorizedTempContextTask } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const authorize = vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "key_management",
        operation: "fetch",
        cause: "explicit_page_fetch",
        surface: "options",
      })
      const task = (requestId: string, method: string) => ({
        kind: "explicit_page_fetch" as const,
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/keys",
          fetchOptions: { method },
          requestId,
        },
      })
      const initial = executeAuthorizedTempContextTask(
        task("warm", "GET"),
        authorize,
        vi.fn(),
      )
      await vi.advanceTimersByTimeAsync(500)
      await initial
      const healthyReceiver = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation((tabId, message) => {
        if (tabId === 701) {
          if (failure === "missing")
            return Promise.reject(
              new Error(
                "Could not establish connection. Receiving end does not exist.",
              ),
            )
          return new Promise(() => {})
        }
        return Reflect.apply(healthyReceiver, undefined, [tabId, message])
      })
      const reply = vi.fn()
      const write = executeAuthorizedTempContextTask(
        task("create", "POST"),
        authorize,
        reply,
      )
      await vi.advanceTimersByTimeAsync(2500)
      expect(reply).toHaveBeenCalledWith(
        expect.objectContaining({ success: true }),
      )
      await write
      expect(createTabMock).toHaveBeenCalledTimes(2)
      expect(removeTabMock).toHaveBeenCalledWith(701)
      const writes = sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentPerformTempWindowFetch &&
          message.fetchOptions.method === "POST",
      )
      expect(writes).toHaveLength(1)
      expect(writes[0]?.[0]).toBe(702)
      const subsequentReply = vi.fn()
      const subsequent = executeAuthorizedTempContextTask(
        task("after-create", "GET"),
        authorize,
        subsequentReply,
      )
      await vi.advanceTimersByTimeAsync(500)
      await subsequent
      expect(subsequentReply).toHaveBeenCalledWith(
        expect.objectContaining({ success: true }),
      )
    },
  )

  it("reports the existing adapter when policy preference differs on reuse", async () => {
    createTabMock.mockResolvedValueOnce({ id: 103 })
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const task = (requestId: string) => ({
      kind: "api_fallback_fetch" as const,
      params: {
        originUrl: "https://example.invalid",
        fetchUrl: `https://example.invalid/api/${requestId}`,
        fetchOptions: { method: "GET" },
        requestId,
      },
    })
    const firstOutcome = vi.fn()
    const firstRequest = executeAuthorizedTempContextTask(
      task("req-reuse-adapter-first"),
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      vi.fn(),
      firstOutcome,
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    const secondOutcome = vi.fn()
    const secondRequest = executeAuthorizedTempContextTask(
      task("req-reuse-adapter-second"),
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "window",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      vi.fn(),
      secondOutcome,
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(1)
    expect(createWindowMock).not.toHaveBeenCalled()
    expect(firstOutcome).toHaveBeenCalledWith({
      kind: "allowed",
      adapter: "tab",
      reused: false,
    })
    expect(secondOutcome).toHaveBeenCalledWith({
      kind: "allowed",
      adapter: "tab",
      reused: true,
    })
    expect(recordShieldBypassFocusObservationMock).toHaveBeenCalledTimes(2)
    expect(recordShieldBypassFocusObservationMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ adapter: TEMP_CONTEXT_MODES.Tab }),
    )
  })

  it("does not let an unresolved outcome observer block the next same-origin task", async () => {
    createTabMock.mockResolvedValueOnce({ id: 104 })
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const neverFinishes = new Promise<void>(() => undefined)
    const reportOutcome = vi.fn(() => {
      void neverFinishes
    })
    const authorizeAtAcquire = vi.fn().mockResolvedValue({
      kind: "allowed",
      adapter: "tab",
      feature: "account_refresh",
      operation: "fetch",
      cause: "api_error_fallback",
      surface: "background",
    })
    const run = (requestId: string) =>
      executeAuthorizedTempContextTask(
        {
          kind: "api_fallback_fetch",
          params: {
            originUrl: "https://example.invalid",
            fetchUrl: `https://example.invalid/api/${requestId}`,
            fetchOptions: { method: "GET" },
            requestId,
          },
        },
        authorizeAtAcquire,
        vi.fn(),
        reportOutcome,
      )

    const first = run("req-unresolved-outcome-first")
    await vi.advanceTimersByTimeAsync(500)
    await first
    const second = run("req-unresolved-outcome-second")
    await vi.advanceTimersByTimeAsync(500)
    await second

    expect(createTabMock).toHaveBeenCalledTimes(1)
    expect(authorizeAtAcquire).toHaveBeenCalledTimes(2)
    expect(reportOutcome).toHaveBeenCalledTimes(2)
  })

  it("reports an allowed acquisition failure as unavailable without an adapter", async () => {
    createWindowMock.mockRejectedValueOnce(new Error("unexpected window error"))
    const finishFocusObservation = vi.fn().mockResolvedValue({
      start: "unknown",
      transition: "unknown",
      end: "unknown",
    })
    createBrowserFocusObservationMock.mockReturnValueOnce({
      finish: finishFocusObservation,
      cancel: vi.fn(),
    })
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const reportOutcome = vi.fn()
    const response = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "api_fallback_fetch",
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/unavailable",
          fetchOptions: { method: "GET" },
          requestId: "req-acquisition-unavailable",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "window",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      response,
      reportOutcome,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    )
    expect(reportOutcome).toHaveBeenCalledTimes(1)
    expect(reportOutcome).toHaveBeenCalledWith({ kind: "unavailable" })
    expect(finishFocusObservation).toHaveBeenCalledOnce()
    expect(recordShieldBypassFocusObservationMock).not.toHaveBeenCalled()
  })

  it("does not let rejected focus telemetry change the protected task result", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 123 })
    recordShieldBypassFocusObservationMock.mockRejectedValueOnce(
      new Error("analytics unavailable"),
    )
    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const response = vi.fn()
    const request = executeAuthorizedTempContextTask(
      {
        kind: "api_fallback_fetch",
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/analytics-unavailable",
          fetchOptions: { method: "GET" },
          requestId: "req-focus-analytics-unavailable",
        },
      },
      vi.fn().mockResolvedValue({
        kind: "allowed",
        adapter: "tab",
        feature: "account_refresh",
        operation: "fetch",
        cause: "api_error_fallback",
        surface: "background",
      }),
      response,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(recordShieldBypassFocusObservationMock).toHaveBeenCalledWith(
      expect.objectContaining({ adapter: TEMP_CONTEXT_MODES.Tab }),
    )
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
  })

  it("removes the popup's tab when its window cannot be closed, so the next request creates a fresh context", async () => {
    tempContextMode = "window"
    createWindowMock
      .mockResolvedValueOnce({ id: 111 })
      .mockResolvedValueOnce({ id: 113 })
    tabsQueryMock
      .mockResolvedValueOnce([{ id: 112 }])
      .mockResolvedValueOnce([{ id: 112 }])
      .mockResolvedValueOnce([{ id: 114 }])
    applyTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(2_000_112)
    removeWindowMock.mockRejectedValueOnce(new Error("transient close failure"))

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/window-success",
        fetchOptions: { method: "GET" },
        requestId: "req-window-success",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeWindowMock).toHaveBeenCalledWith(111)
    expect(removeWindowMock).toHaveBeenCalledTimes(1)
    // The window survived its close attempt, so its only tab is removed instead
    // of leaving a popup behind for the next reclamation sweep.
    expect(removeTabMock).toHaveBeenCalledWith(112)
    expect(loggerWarnMock).toHaveBeenCalledWith(
      "Failed to close temp window; removing its tab instead",
      {
        windowId: 111,
        tabId: 112,
        error: "transient close failure",
      },
    )
    expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledTimes(1)
    expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
      2_000_112,
    )

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/window-after-failed-close",
        fetchOptions: { method: "GET" },
        requestId: "req-window-after-failed-close",
      },
      secondResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(secondResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
    expect(createWindowMock).toHaveBeenCalledTimes(2)
    expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledTimes(1)
  })

  it("arms a reclaim retry when it hands out a temp context", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 131 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 132 }])
    applyTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(2_000_132)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/window-armed",
        fetchOptions: { method: "GET" },
        requestId: "req-window-armed",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    // The close is timer-based, so the alarm is armed before the risk: a worker
    // that dies before that close is replaced by one the alarm wakes.
    expect((globalThis as any).browser.alarms.create).toHaveBeenCalledWith(
      "tempPageReclaimRetry",
      { delayInMinutes: 1 },
    )
  })

  it("arms recovery before navigating a newly marked temp tab", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 133 })
    tabsUpdateMock.mockImplementationOnce(async () => {
      expect(browser.alarms.create).toHaveBeenCalledWith(
        "tempPageReclaimRetry",
        { delayInMinutes: 1 },
      )
      return undefined
    })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/tab-armed-before-navigation",
        fetchOptions: { method: "GET" },
        requestId: "req-tab-armed-before-navigation",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
  })

  it("arms a reclamation retry when the browser refuses to close the temp page", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 121 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 122 }])
    applyTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(2_000_122)
    removeWindowMock.mockRejectedValueOnce(new Error("window close failed"))
    removeTabMock.mockRejectedValueOnce(new Error("tab close failed"))

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/window-close-failed",
        fetchOptions: { method: "GET" },
        requestId: "req-window-close-failed",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request
    // The release is delayed, so the close attempt lands on the next tick.
    await vi.advanceTimersByTimeAsync(2500)

    expect(removeWindowMock).toHaveBeenCalledWith(121)
    expect(removeTabMock).toHaveBeenCalledWith(122)
    // Nothing else will retry a close the browser refused, so the sweep is
    // scheduled to come back for it.
    expect((globalThis as any).browser.alarms.create).toHaveBeenCalledWith(
      "tempPageReclaimRetry",
      { delayInMinutes: 1 },
    )
  })

  it.each(["rejected", "unavailable"])(
    "closes without navigating when ownership persistence is %s",
    async (failure) => {
      tempContextMode = "tab"
      createTabMock.mockResolvedValueOnce({ id: 615 })
      applyTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(2_000_615)
      if (failure === "rejected") {
        vi.spyOn(browser.storage.local, "set").mockRejectedValue(
          new Error("write failed"),
        )
      } else {
        ;(globalThis as any).browser.storage = {}
      }
      const { handleTempWindowFetch } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const sendResponse = vi.fn()
      const request = handleTempWindowFetch(
        {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/test",
          fetchOptions: { method: "GET" },
          requestId: "req-ownership-write-failed",
        },
        sendResponse,
      )
      await vi.advanceTimersByTimeAsync(500)
      await request
      expect(tabsUpdateMock).not.toHaveBeenCalled()
      expect(removeTabMock).toHaveBeenCalledWith(615)
      expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
        2_000_615,
      )
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({ success: false }),
      )
      expect(sendMessageMock).not.toHaveBeenCalled()
    },
  )

  it("arms reclamation when page creation and its cleanup both fail", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 616 })
    tabsUpdateMock.mockRejectedValueOnce(new Error("navigation failed"))
    removeTabMock.mockRejectedValueOnce(new Error("close refused"))

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-creation-cleanup-failed",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    )
    expect(removeTabMock).toHaveBeenCalledWith(616)
    expect(browser.alarms.create).toHaveBeenCalledWith(
      "tempPageReclaimRetry",
      expect.any(Object),
    )
  })

  it("installs and removes a temp-context download block rule for the owned tab", async () => {
    tempContextMode = "tab"
    const setupOrder: string[] = []
    const { getInternalTabIds } =
      await import("~/services/browsingContext/internalTabsBackground")
    createTabMock.mockImplementationOnce(async () => {
      setupOrder.push("open")
      return { id: 601 }
    })
    applyTempWindowDownloadBlockRuleMock.mockImplementationOnce(async () => {
      setupOrder.push("dnr")
      return 2_000_601
    })
    applyFirefoxTempWindowDownloadBlockRuleMock.mockImplementationOnce(
      async () => {
        setupOrder.push("firefox")
        return null
      },
    )
    tabsUpdateMock.mockImplementationOnce(async () => {
      expect(await getInternalTabIds([601])).toContain(601)
      setupOrder.push("navigate")
      return undefined
    })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-download-block-rule",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(setupOrder).toEqual(["open", "dnr", "firefox", "navigate"])
    expect(applyTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(601)
    expect(tabsUpdateMock).toHaveBeenCalledWith(601, {
      url: "https://example.invalid",
    })
    expect(sendMessageMock).toHaveBeenCalledWith(
      601,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )

    await vi.advanceTimersByTimeAsync(2500)

    expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
      2_000_601,
    )
    expect(removeTabMock).toHaveBeenCalledWith(601)
  })

  it("does not remove the browser handle when download-rule cleanup fails", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 604 })
    applyTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(2_000_604)
    removeTempWindowDownloadBlockRuleMock.mockRejectedValueOnce(
      new Error("download-rule cleanup failed"),
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-download-block-cleanup-failure",
      },
      vi.fn(),
    )

    await vi.advanceTimersByTimeAsync(500)
    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(removeTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
      2_000_604,
    )
    expect(removeTabMock).not.toHaveBeenCalledWith(604)
    expect(loggerErrorMock).toHaveBeenCalledWith(
      "Failed to destroy context from pool",
      expect.objectContaining({ contextId: 604, tabId: 604 }),
    )
  })

  it("drops force-close ownership before waiting for the origin lock", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 605 })

    const { handleCloseTempWindow, tempWindowBackgroundRuntime } =
      await import("~/services/browsingContext/tempPage/runtime")
    const contextPending = tempWindowBackgroundRuntime.acquire(
      "https://example.invalid/settings/management-keys",
      "req-force-close-owner",
    )
    await vi.advanceTimersByTimeAsync(500)
    const context = await contextPending

    const lockHeld = createDeferred<browser.tabs.Tab>()
    tabsGetMock.mockReturnValueOnce(lockHeld.promise)
    const tabsGetCallCountBeforeLock = tabsGetMock.mock.calls.length
    const competingAcquire = tempWindowBackgroundRuntime.acquire(
      "https://example.invalid/settings/other",
      "req-origin-lock-holder",
    )
    await vi.waitFor(() =>
      expect(tabsGetMock).toHaveBeenCalledTimes(tabsGetCallCountBeforeLock + 1),
    )

    const release = context.release({ forceClose: true })
    const closeResponse = vi.fn()
    const duplicateClose = handleCloseTempWindow(
      { requestId: "req-force-close-owner" },
      closeResponse,
    )

    await vi.waitFor(() =>
      expect(closeResponse).toHaveBeenCalledWith({
        success: false,
        error: "messages:background.windowNotFound",
      }),
    )

    lockHeld.resolve({ id: 605, status: "complete" } as browser.tabs.Tab)
    await Promise.all([competingAcquire, release, duplicateClose])
  })

  it("installs and removes a Firefox temp-context download block rule for the owned tab", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 602 })
    applyFirefoxTempWindowDownloadBlockRuleMock.mockResolvedValueOnce(602)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-firefox-download-block-rule",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(applyFirefoxTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
      602,
    )

    await vi.advanceTimersByTimeAsync(2500)

    expect(removeFirefoxTempWindowDownloadBlockRuleMock).toHaveBeenCalledWith(
      602,
    )
    expect(removeTabMock).toHaveBeenCalledWith(602)
  })

  it("warns when no temp-context download blocker can be installed before navigation", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 603 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
        fetchOptions: { method: "GET" },
        requestId: "req-download-block-unavailable",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(loggerWarnMock).toHaveBeenCalledWith(
      "No temp-window download block rule could be installed before navigation",
      {
        requestId: "req-download-block-unavailable",
        origin: "https://example.invalid",
        tabId: 603,
      },
    )
    expect(tabsUpdateMock).toHaveBeenCalledWith(603, {
      url: "https://example.invalid",
    })
  })

  it("rolls back composite temp-context creation to a plain tab", async () => {
    tempContextMode = "composite"
    createWindowMock.mockRejectedValueOnce(
      new Error("Window creation is not supported for popup or normal windows"),
    )
    createTabMock.mockResolvedValueOnce({ id: 202 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite",
        fetchOptions: { method: "GET" },
        requestId: "req-composite",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "normal",
        url: "about:blank",
      }),
    )
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(202, {
      url: "https://example.com",
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(202)
  })

  it("cleans up a half-created composite window before rolling back to a plain tab", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 303 })
    tabsQueryMock.mockResolvedValueOnce([])
    createTabMock.mockResolvedValueOnce({ id: 304 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite-missing-tab",
        fetchOptions: { method: "GET" },
        requestId: "req-composite-missing-tab",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expect(removeWindowMock).toHaveBeenCalledWith(303)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(304, {
      url: "https://example.com",
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(304)
  })

  it("rolls back composite temp-context creation when the window handle is missing", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({})
    createTabMock.mockResolvedValueOnce({ id: 307 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite-missing-window",
        fetchOptions: { method: "GET" },
        requestId: "req-composite-missing-window",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expect(removeWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(307, {
      url: "https://example.com",
    })
  })

  it("still rolls back composite creation when half-created window cleanup fails", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 308 })
    tabsQueryMock.mockResolvedValueOnce([])
    removeWindowMock.mockRejectedValueOnce(new Error("cleanup failed"))
    createTabMock.mockResolvedValueOnce({ id: 309 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite-cleanup-failed",
        fetchOptions: { method: "GET" },
        requestId: "req-composite-cleanup-failed",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expect(removeWindowMock).toHaveBeenCalledWith(308)
    expect(loggerWarnMock).toHaveBeenCalledWith(
      "Failed to cleanup composite temp context after creation error",
      expect.any(Error),
    )
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(309, {
      url: "https://example.com",
    })
  })

  it("continues composite temp-window fetches when minimizing the shared window fails", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 305 })
    tabsQueryMock
      .mockResolvedValueOnce([{ id: 306 }])
      .mockResolvedValueOnce([{ id: 306 }])
    ;(globalThis as any).browser.windows.update.mockRejectedValueOnce(
      new Error("minimize failed"),
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite-minimize-failure",
        fetchOptions: { method: "GET" },
        requestId: "req-composite-minimize-failure",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect((globalThis as any).browser.windows.update).toHaveBeenCalledWith(
      305,
      {
        state: "minimized",
      },
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeWindowMock).toHaveBeenCalledWith(305)
    expect(removeTabMock).not.toHaveBeenCalledWith(306)
  })

  it("preserves a structured unsupported result for incognito temp contexts", async () => {
    tempContextMode = "window"
    createWindowMock.mockRejectedValueOnce(
      new Error("Popup windows are not allowed on this runtime"),
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/checkin",
        fetchOptions: { method: "POST" },
        useIncognito: true,
        requestId: "req-incognito",
      },
      sendResponse,
    )

    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.windowCreationUnavailable",
      code: API_ERROR_CODES.TEMP_WINDOW_WINDOW_CREATION_UNAVAILABLE,
      turnstile: {
        status: "error",
        hasTurnstile: false,
      },
    })
  })

  it("preserves a windows-api-unavailable error for incognito temp contexts", async () => {
    tempContextMode = "window"
    hasWindowsApiMock.mockReturnValue(false)
    createWindowMock.mockResolvedValueOnce(undefined)

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/checkin",
        fetchOptions: { method: "POST" },
        useIncognito: true,
        requestId: "req-incognito-no-windows-api",
      },
      sendResponse,
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.windowCreationUnavailable",
      code: API_ERROR_CODES.TEMP_WINDOW_WINDOWS_API_UNAVAILABLE,
      turnstile: {
        status: "error",
        hasTurnstile: false,
      },
    })
  })

  it("preserves a missing-handle error for incognito popup temp contexts", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 404 })
    tabsQueryMock.mockResolvedValueOnce([])

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/checkin",
        fetchOptions: { method: "POST" },
        useIncognito: true,
        requestId: "req-incognito-missing-tab",
      },
      sendResponse,
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(removeWindowMock).toHaveBeenCalledWith(404)
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.windowCreationUnavailable",
      code: API_ERROR_CODES.TEMP_WINDOW_WINDOW_HANDLE_UNAVAILABLE,
      turnstile: {
        status: "error",
        hasTurnstile: false,
      },
    })
  })

  it("requires incognito access before opening a turnstile temp context", async () => {
    isAllowedIncognitoAccessMock.mockResolvedValueOnce(false)

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/auth",
        fetchUrl: "https://example.com/api/turnstile",
        fetchOptions: { method: "GET" },
        useIncognito: true,
        requestId: "req-incognito-access-denied",
      },
      sendResponse,
    )

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.incognitoAccessRequired",
      turnstile: {
        status: "error",
        hasTurnstile: false,
      },
    })
  })

  it("requires incognito access before opening a temp fetch context", async () => {
    isAllowedIncognitoAccessMock.mockResolvedValueOnce(false)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/models",
        fetchOptions: { method: "GET" },
        useIncognito: true,
        requestId: "req-fetch-incognito-access-denied",
      },
      sendResponse,
    )

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.incognitoAccessRequired",
    })
    expectNoPerRequestTempWindowCompletion()
    expect(recordTempWindowFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      PRODUCT_ANALYTICS_ERROR_CATEGORIES.Permission,
    )
  })

  it("uses automatic mode when successful preferences have a partial fallback shape", async () => {
    getPreferencesMock.mockResolvedValue({
      tempWindowFallback: {},
    })
    ;(globalThis as any).browser.windows.getLastFocused = vi
      .fn()
      .mockResolvedValue({ id: 1, focused: true })
    createWindowMock.mockResolvedValueOnce({ id: 490 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 491 }])
    createTabMock.mockResolvedValueOnce({ id: 492 })

    const { executeRawTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = executeRawTempContextTask(
      {
        kind: "open_context",
        params: {
          url: "https://example.invalid/partial-preferences",
          requestId: "req-partial-preferences",
        },
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: "normal" }),
    )
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      tabId: 491,
      windowId: 490,
    })
  })

  it("surfaces unexpected popup-window creation failures in temp fetch flows", async () => {
    tempContextMode = "window"
    createWindowMock.mockRejectedValueOnce(
      new Error("unexpected popup creation failure"),
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/popup-error",
        fetchOptions: { method: "GET" },
        requestId: "req-popup-error",
      },
      sendResponse,
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "unexpected popup creation failure",
      code: undefined,
    })
  })

  it("surfaces unexpected composite-window creation failures in temp fetch flows", async () => {
    tempContextMode = "composite"
    createWindowMock.mockRejectedValueOnce(
      new Error("unexpected composite creation failure"),
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/composite-error",
        fetchOptions: { method: "GET" },
        requestId: "req-composite-error",
      },
      sendResponse,
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "unexpected composite creation failure",
      code: undefined,
    })
  })

  it("allows a tracked temp fetch to be manually closed while the content request is still in flight", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 493 })

    const deferredFetch = createDeferred<{
      success: boolean
      data: {
        success: boolean
        message: string
        data: string
      }
    }>()

    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return deferredFetch.promise
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleCloseTempWindow, handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const fetchResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/manual-close",
        fetchOptions: { method: "GET" },
        requestId: "req-manual-close",
      },
      fetchResponse,
    )

    await vi.advanceTimersByTimeAsync(500)

    const closeResponse = vi.fn()
    await handleCloseTempWindow(
      { requestId: "req-manual-close" },
      closeResponse,
    )

    expect(closeResponse).toHaveBeenCalledWith({ success: true })

    await vi.advanceTimersByTimeAsync(2000)
    expect(removeTabMock).toHaveBeenCalledWith(493)

    deferredFetch.reject(new Error("manual close canceled the fetch"))
    await request

    expect(fetchResponse).toHaveBeenCalledWith({
      success: false,
      error: "manual close canceled the fetch",
      code: undefined,
    })

    await vi.advanceTimersByTimeAsync(2000)
    expect(removeTabMock).toHaveBeenCalledTimes(1)
  })

  it("rejects invalid temp-window fetch requests before opening any context", async () => {
    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "",
        fetchUrl: "",
        fetchOptions: { method: "GET" },
        requestId: "req-invalid",
      },
      sendResponse,
    )

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.invalidFetchRequest",
    })
  })

  it("rejects invalid turnstile requests before opening any context", async () => {
    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "",
        fetchUrl: "",
        fetchOptions: { method: "POST" },
        requestId: "req-invalid-turnstile",
      },
      sendResponse,
    )

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.invalidFetchRequest",
      turnstile: {
        status: "error",
        hasTurnstile: false,
      },
    })
  })

  it("merges the caller-normalized site type with user data from the temp context", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 508 })

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://example.com/account",
        requestId: "req-auto-detect-success",
        diagnosticId: "detect-parent",
        siteType: "new-api",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(getSiteTypeMock).not.toHaveBeenCalled()
    expect(sendMessageMock).toHaveBeenCalledWith(
      508,
      expect.objectContaining({
        action: RuntimeActionIds.ContentGetUserFromLocalStorage,
        url: "https://example.com/account",
        siteType: "new-api",
        diagnosticId: "detect-parent",
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "new-api",
        userId: "user-1",
        user: "alice",
        accessToken: "access-token",
        siteTypeHint: "new-api",
      },
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(508)
  })

  it.each([
    { device: "mobile", isMobile: true, isTablet: false },
    { device: "tablet", isMobile: false, isTablet: true },
  ])(
    "uses an inactive tab for $device session reads with explicit window and composite preferences",
    async ({ device, isMobile, isTablet }) => {
      isMobileRuntime = isMobile
      isTabletRuntime = isTablet

      const { handleAutoDetectSite } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

      for (const mode of ["window", "composite"] as const) {
        tempContextMode = mode
        const tabId =
          700 + (device === "tablet" ? 10 : 0) + (mode === "composite" ? 1 : 0)
        createTabMock.mockResolvedValueOnce({ id: tabId })
        const sendResponse = vi.fn()
        const request = handleAutoDetectSite(
          {
            url: `https://${device}-${mode}.example.invalid/account`,
            requestId: `req-${device}-${mode}-mode`,
            siteType: "new-api",
          },
          sendResponse,
        )

        await vi.advanceTimersByTimeAsync(500)
        await request

        expect(createWindowMock).not.toHaveBeenCalled()
        expect(createTabMock).toHaveBeenLastCalledWith("about:blank", false)
        expect(sendMessageMock).toHaveBeenCalledWith(
          tabId,
          expect.objectContaining({
            action: RuntimeActionIds.ContentGetUserFromLocalStorage,
          }),
        )
        expect(sendResponse).toHaveBeenCalledWith(
          expect.objectContaining({
            success: true,
            data: expect.objectContaining({
              siteType: "new-api",
              userId: "user-1",
            }),
          }),
        )

        await vi.advanceTimersByTimeAsync(2500)
        expect(removeTabMock).toHaveBeenCalledWith(tabId)
      }
    },
  )

  it("does not reuse a same-origin session tab across Firefox cookie stores", async () => {
    tempContextMode = "window"
    createTabMock
      .mockResolvedValueOnce({ id: 720, cookieStoreId: "firefox-container-1" })
      .mockResolvedValueOnce({ id: 721, cookieStoreId: "firefox-container-2" })

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    for (const [cookieStoreId, requestId] of [
      ["firefox-container-1", "req-container-one"],
      ["firefox-container-2", "req-container-two"],
    ] as const) {
      const sendResponse = vi.fn()
      const request = handleAutoDetectSite(
        {
          url: "https://shared.example.invalid/account",
          requestId,
          siteType: "new-api",
          cookieStoreId,
        },
        sendResponse,
      )

      await vi.advanceTimersByTimeAsync(500)
      await request
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({ success: true }),
      )
    }

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(createTabMock).toHaveBeenNthCalledWith(1, "about:blank", false, {
      cookieStoreId: "firefox-container-1",
    })
    expect(createTabMock).toHaveBeenNthCalledWith(2, "about:blank", false, {
      cookieStoreId: "firefox-container-2",
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(720)
    expect(removeTabMock).toHaveBeenCalledWith(721)
  })

  it("projects transient dashboard auth from the temp context", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 509 })
    const defaultSendMessage = sendMessageMock.getMockImplementation() as
      ((tabId: number, message: { action: string }) => unknown) | undefined
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentGetUserFromLocalStorage) {
        return {
          success: true,
          data: {
            userId: "user-2",
            user: "example-user",
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: "placeholder-background-token",
              expiresAt: 2_000_000_000,
              sessionId: "placeholder-background-session",
              origin: "https://dashboard.example.invalid",
            },
          },
        }
      }

      return defaultSendMessage?.(tabId, message)
    })

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://dashboard.example.invalid/account",
        requestId: "req-auto-detect-transient-auth",
        siteType: "new-api",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "new-api",
        userId: "user-2",
        user: "example-user",
        accessToken: undefined,
        sub2apiAuth: undefined,
        siteTypeHint: undefined,
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "placeholder-background-token",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-background-session",
          origin: "https://dashboard.example.invalid",
        },
      },
    })
  })

  it("preserves Kimi console refresh credentials from the temp context", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 509 })
    const defaultSendMessage = sendMessageMock.getMockImplementation() as
      ((tabId: number, message: { action: string }) => unknown) | undefined
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentGetUserFromLocalStorage) {
        return {
          success: true,
          data: {
            userId: "user-2",
            user: "example-user",
            kimiOpenPlatformAuth: {
              refreshToken: "refresh",
              organizationId: "org",
              tokenExpiresAt: 123,
            },
            transientAuth: {
              kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
              token: "placeholder-background-token",
              expiresAt: 2_000_000_000,
              sessionId: "placeholder-background-session",
              origin: "https://platform.kimi.ai",
            },
          },
        }
      }

      return defaultSendMessage?.(tabId, message)
    })

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://platform.kimi.ai/account",
        requestId: "req-auto-detect-kimi-auth",
        siteType: "kimi-global",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "kimi-global",
        userId: "user-2",
        user: "example-user",
        kimiOpenPlatformAuth: {
          refreshToken: "refresh",
          organizationId: "org",
          tokenExpiresAt: 123,
        },
        accessToken: undefined,
        sub2apiAuth: undefined,
        siteTypeHint: undefined,
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "placeholder-background-token",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-background-session",
          origin: "https://platform.kimi.ai",
        },
      },
    })
  })

  it("uses an incognito temp context for incognito auto-detect requests", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 608, tabs: [{ id: 609 }] })
    tabsQueryMock.mockResolvedValueOnce([{ id: 609 }])

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://example.com/account",
        requestId: "req-auto-detect-incognito",
        siteType: "new-api",
        useIncognito: true,
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(isAllowedIncognitoAccessMock).toHaveBeenCalled()
    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "about:blank",
        incognito: true,
      }),
    )
    expect(tabsUpdateMock).toHaveBeenCalledWith(609, {
      url: "https://example.com/account",
    })
    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "new-api",
        userId: "user-1",
        user: "alice",
        accessToken: "access-token",
        siteTypeHint: "new-api",
      },
    })
  })

  it("does not minimize auto-detect temp windows when minimization is suppressed", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 610, tabs: [{ id: 611 }] })
    tabsQueryMock.mockResolvedValueOnce([{ id: 611 }])

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://aihubmix.com",
        requestId: "req-auto-detect-suppress-minimize",
        siteType: "new-api",
        suppressMinimize: true,
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "about:blank",
        focused: false,
      }),
    )
    expect(tabsUpdateMock).toHaveBeenCalledWith(611, {
      url: "https://aihubmix.com",
    })
    expect((globalThis as any).browser.windows.update).not.toHaveBeenCalledWith(
      610,
      {
        state: "minimized",
      },
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "new-api",
        userId: "user-1",
        user: "alice",
        accessToken: "access-token",
        siteTypeHint: "new-api",
      },
    })
  })

  it("does not minimize composite auto-detect temp windows when minimization is suppressed", async () => {
    tempContextMode = "composite"
    createWindowMock.mockResolvedValueOnce({ id: 612, tabs: [{ id: 613 }] })
    tabsQueryMock.mockResolvedValueOnce([{ id: 613 }])

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://aihubmix.com",
        requestId: "req-auto-detect-composite-suppress-minimize",
        siteType: "new-api",
        suppressMinimize: true,
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(createWindowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "about:blank",
        focused: false,
        type: "normal",
      }),
    )
    expect(tabsUpdateMock).toHaveBeenCalledWith(613, {
      url: "https://aihubmix.com",
    })
    expect((globalThis as any).browser.windows.update).not.toHaveBeenCalledWith(
      612,
      {
        state: "minimized",
      },
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        siteType: "new-api",
        userId: "user-1",
        user: "alice",
        accessToken: "access-token",
        siteTypeHint: "new-api",
      },
    })
  })

  it("rejects incognito auto-detect requests when incognito access is unavailable", async () => {
    isAllowedIncognitoAccessMock.mockResolvedValueOnce(false)

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const authorizeAtAcquire = vi.fn()
    const reportOutcome = vi.fn()
    const sendResponse = vi.fn()
    await executeAuthorizedTempContextTask(
      {
        kind: "session_read",
        params: {
          url: "https://example.com/account",
          requestId: "req-auto-detect-incognito-denied",
          siteType: "new-api",
          useIncognito: true,
        },
      },
      authorizeAtAcquire,
      sendResponse,
      reportOutcome,
    )

    expect(createWindowMock).not.toHaveBeenCalled()
    expect(createTabMock).not.toHaveBeenCalled()
    expect(authorizeAtAcquire).not.toHaveBeenCalled()
    expect(reportOutcome).toHaveBeenCalledWith({
      kind: "unavailable",
      reason: "incognito_access_required",
    })
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.incognitoAccessRequired",
    })
    expect(reportOutcome.mock.invocationCallOrder[0]).toBeLessThan(
      atIndex(sendResponse.mock.invocationCallOrder, 0),
    )
  })

  it("returns a safe null result when site detection succeeds but no user data can be read", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 509 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: false,
              error: "no-session",
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://example.com/account",
        requestId: "req-auto-detect-no-user",
        siteType: "new-api",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: null,
    })

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(509)
  })

  it("returns a safe null auto-detect result when temp-context user data lookup throws", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 514 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            throw new Error("local-storage unavailable")
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleAutoDetectSite } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleAutoDetectSite(
      {
        url: "https://example.com/account",
        requestId: "req-auto-detect-user-read-error",
        siteType: "new-api",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: null,
    })

    await vi.advanceTimersByTimeAsync(2100)
    expect(removeTabMock).toHaveBeenCalledWith(514)
  })

  it("returns a failure response when rendered-title content never answers and still cleans up the temp context", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 511 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetRenderedTitle:
            return undefined
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title",
        requestId: "req-rendered-title-missing-response",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "No response from rendered title fetch",
    })

    await vi.advanceTimersByTimeAsync(2100)
    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).toHaveBeenCalledWith(511)
  })

  it("keeps popup-source temp windows visible for direct pool callers", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 620 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 621 }])

    const { handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.invalid/rendered-title",
        requestId: "req-popup-source-title",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      vi.fn(),
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect((globalThis as any).browser.windows.update).not.toHaveBeenCalledWith(
      620,
      { state: "minimized" },
    )
  })

  it("minimizes background-source windows only when creating the pooled context", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 622 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 623 }])

    const { handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.invalid/rendered-title/first",
        requestId: "req-background-source-title",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    const secondRequest = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.invalid/rendered-title/second",
        requestId: "req-reused-popup-source-title",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      },
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createWindowMock).toHaveBeenCalledTimes(1)
    expect((globalThis as any).browser.windows.update).toHaveBeenCalledTimes(1)
    expect((globalThis as any).browser.windows.update).toHaveBeenCalledWith(
      622,
      { state: "minimized" },
    )
  })

  it("keeps rendered-title fetches working when popup window minimization fails", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 612 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 613 }])
    ;(globalThis as any).browser.windows.update.mockRejectedValueOnce(
      new Error("minimize failed"),
    )

    const { handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title-minimize-failure",
        requestId: "req-rendered-title-minimize-failure",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect((globalThis as any).browser.windows.update).toHaveBeenCalledWith(
      612,
      {
        state: "minimized",
      },
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })

    await vi.advanceTimersByTimeAsync(2100)
    expect(removeWindowMock).toHaveBeenCalledWith(612)
  })

  it("allows manual close while a rendered-title request is still in delayed-release state", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 512 })

    const { handleCloseTempWindow, handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const titleResponse = vi.fn()
    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title",
        requestId: "req-rendered-title-close",
      },
      titleResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(titleResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })

    const closeResponse = vi.fn()
    await handleCloseTempWindow(
      { requestId: "req-rendered-title-close" },
      closeResponse,
    )

    expect(closeResponse).toHaveBeenCalledWith({ success: true })

    await vi.advanceTimersByTimeAsync(2100)
    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).toHaveBeenCalledWith(512)
  })

  it("cleans up a pooled tab context when the browser removes the temp tab externally", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 513 })

    const {
      handleCloseTempWindow,
      handleTempWindowGetRenderedTitle,
      setupTempWindowListeners,
    } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    setupTempWindowListeners()

    const titleResponse = vi.fn()
    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title",
        requestId: "req-rendered-title-tab-removed",
      },
      titleResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(titleResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })

    const onTabRemoved = onTabRemovedMock.mock.calls.at(0)?.[0]
    expect(onTabRemoved).toBeTypeOf("function")

    const { getInternalTabIds } =
      await import("~/services/browsingContext/internalTabsBackground")
    expect(await getInternalTabIds([513])).toContain(513)
    onTabRemoved?.(513)
    await vi.advanceTimersByTimeAsync(1)
    expect(await getInternalTabIds([513])).not.toContain(513)

    const closeResponse = vi.fn()
    await handleCloseTempWindow(
      { requestId: "req-rendered-title-tab-removed" },
      closeResponse,
    )

    expect(closeResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: "messages:background.windowNotFound",
      }),
    )

    await vi.advanceTimersByTimeAsync(2100)
  })

  it("cleans up a pooled popup context when the browser removes the temp window externally", async () => {
    tempContextMode = "window"
    createWindowMock.mockResolvedValueOnce({ id: 613 })
    tabsQueryMock.mockResolvedValueOnce([{ id: 614 }])

    const {
      handleCloseTempWindow,
      handleTempWindowGetRenderedTitle,
      setupTempWindowListeners,
    } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    setupTempWindowListeners()

    const titleResponse = vi.fn()
    const request = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title-window",
        requestId: "req-rendered-title-window-removed",
      },
      titleResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request

    expect(titleResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })

    const onWindowRemoved = onWindowRemovedMock.mock.calls.at(0)?.[0]
    expect(onWindowRemoved).toBeTypeOf("function")

    onWindowRemoved?.(613)
    await vi.advanceTimersByTimeAsync(1)

    const closeResponse = vi.fn()
    await handleCloseTempWindow(
      { requestId: "req-rendered-title-window-removed" },
      closeResponse,
    )

    expect(closeResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: "messages:background.windowNotFound",
      }),
    )

    await vi.advanceTimersByTimeAsync(2100)
  })

  it("cleans up pooled tab contexts on background suspend without double-closing delayed releases", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 615 })
      .mockResolvedValueOnce({ id: 616 })

    const { cleanupTempContextsOnSuspend, handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com/suspend-one",
        fetchUrl: "https://example.com/api/suspend-one",
        fetchOptions: { method: "GET" },
        requestId: "req-suspend-tab-1",
      },
      firstResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    expect(firstResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })

    await cleanupTempContextsOnSuspend()

    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).toHaveBeenCalledWith(615)

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledTimes(1)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com/suspend-two",
        fetchUrl: "https://example.com/api/suspend-two",
        fetchOptions: { method: "GET" },
        requestId: "req-suspend-tab-2",
      },
      secondResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(createTabMock).toHaveBeenLastCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(616, {
      url: "https://example.com/suspend-two",
    })
    expect(secondResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("rejects owned tasks at the raw pool seam before browser work begins", async () => {
    const { executeRawTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()

    type Assert<T extends true> = T
    type RawTempContextTask = Parameters<typeof executeRawTempContextTask>[0]
    type MismatchedTask = {
      kind: "open_context"
      params: { originUrl: "https://example.invalid/mismatched-task" }
    }
    type MismatchedTaskAccepted = MismatchedTask extends RawTempContextTask
      ? true
      : false
    // @ts-expect-error Mismatched kind/params pairs must remain unassignable.
    type _RejectMismatchedTask = Assert<MismatchedTaskAccepted>

    await expect(
      executeRawTempContextTask(
        {
          kind: "api_fallback_fetch",
          params: {
            originUrl: "https://example.invalid",
            fetchUrl: "https://example.invalid/api/fallback",
            fetchOptions: { method: "GET" },
          },
        } as never,
        sendResponse,
      ),
    ).rejects.toThrow(
      "Owned task api_fallback_fetch requires explicit authorization",
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(createWindowMock).not.toHaveBeenCalled()
    expect(tabsUpdateMock).not.toHaveBeenCalled()
    expect(sendMessageMock).not.toHaveBeenCalled()
    expect(sendResponse).not.toHaveBeenCalled()
  })

  it("opens and closes an open_context through the raw pool lifecycle", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 777 })

    const {
      executeRawTempContextTask,
      handleCloseTempWindow,
      setupTempWindowListeners,
    } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()

    setupTempWindowListeners()
    const openRequest = executeRawTempContextTask(
      {
        kind: "open_context",
        params: {
          url: "https://example.invalid/raw-open",
          requestId: "req-raw-open",
        },
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await openRequest

    expect(onTabRemovedMock).toHaveBeenCalledTimes(1)
    expect(onWindowRemovedMock).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(777, {
      url: "https://example.invalid/raw-open",
    })
    expect(sendMessageMock).toHaveBeenCalledWith(
      777,
      expect.objectContaining({
        action: RuntimeActionIds.ContentCheckCapGuard,
        requestId: "req-raw-open",
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      tabId: 777,
    })

    const closeResponse = vi.fn()
    await handleCloseTempWindow({ requestId: "req-raw-open" }, closeResponse)

    expect(removeTabMock).toHaveBeenCalledWith(777)
    expect(closeResponse).toHaveBeenCalledWith({ success: true })
  })

  it("removes a raw-pool tab by tabs.remove when its ID collides with a window ID", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 901 })

    const { executeRawTempContextTask, handleCloseTempWindow } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const openRequest = executeRawTempContextTask(
      {
        kind: "open_context",
        params: {
          url: "https://example.invalid/tab-window-id-collision",
          requestId: "req-tab-window-id-collision",
        },
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await openRequest
    await handleCloseTempWindow(
      { requestId: "req-tab-window-id-collision" },
      vi.fn(),
    )

    expect(removeTabMock).toHaveBeenCalledWith(901)
    expect(removeWindowMock).not.toHaveBeenCalledWith(901)
  })

  it("cleans up pooled popup contexts on background suspend and forces a fresh popup next time", async () => {
    tempContextMode = "window"
    createWindowMock
      .mockResolvedValueOnce({ id: 617 })
      .mockResolvedValueOnce({ id: 618 })
    tabsQueryMock
      .mockResolvedValueOnce([{ id: 619 }])
      .mockResolvedValueOnce([{ id: 619 }])
      .mockResolvedValueOnce([{ id: 620 }])

    const { cleanupTempContextsOnSuspend, handleTempWindowGetRenderedTitle } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title-suspend",
        requestId: "req-suspend-window-1",
      },
      firstResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    expect(firstResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })

    await cleanupTempContextsOnSuspend()

    expect(removeWindowMock).toHaveBeenCalledTimes(1)
    expect(removeWindowMock).toHaveBeenCalledWith(617)

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeWindowMock).toHaveBeenCalledTimes(1)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowGetRenderedTitle(
      {
        originUrl: "https://example.com/rendered-title-suspend",
        requestId: "req-suspend-window-2",
      },
      secondResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createWindowMock).toHaveBeenCalledTimes(2)
    expect(secondResponse).toHaveBeenCalledWith({
      success: true,
      title: "Example title",
    })
  })

  it("fails fast when the temp tab disappears before the page becomes ready", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 506 })
    tabsGetMock.mockRejectedValueOnce(new Error("tab disappeared"))

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/tab-disappeared",
        fetchOptions: { method: "GET" },
        requestId: "req-tab-disappeared",
      },
      sendResponse,
    )

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "tab disappeared",
      code: undefined,
    })
    expect(removeTabMock).toHaveBeenCalledWith(506)
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      506,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )
  })

  it("returns a page-load timeout when the temp context never finishes loading", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 507 })
    tabsGetMock.mockResolvedValue({ status: "loading" })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/still-loading",
        fetchOptions: { method: "GET" },
        requestId: "req-loading-timeout",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(20_100)
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "messages:background.pageLoadTimeout",
      code: undefined,
    })
    expect(removeTabMock).toHaveBeenCalledWith(507)
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      507,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )
  })

  it("dispatches an authorized feedback task with its acquisition policy and reply", async () => {
    const { executeAuthorizedTempContextTask } =
      await import("~/services/browsingContext/tempPage/taskDispatch")
    const params = {
      originUrl: "https://example.com",
      requestId: "feedback-dispatch",
      input: { baseUrl: "https://example.com", siteType: "new-api" as const },
    }
    const authorize = vi
      .fn()
      .mockResolvedValue({ kind: "allowed", adapter: "tab" })
    const reply = vi.fn()
    await executeAuthorizedTempContextTask(
      { kind: "checkin_feedback_scan", params },
      "options",
      authorize,
      reply,
    )
    expect(executeTempCheckinFeedbackScan).toHaveBeenCalledWith(
      params,
      expect.any(Boolean),
      authorize,
      reply,
    )
  })

  it("cancels readiness immediately if its owner aborts during page creation", async () => {
    tempContextMode = "tab"
    const controller = new AbortController()
    createTabMock.mockImplementationOnce(async () => {
      controller.abort()
      return { id: 509 }
    })
    const { tempWindowBackgroundRuntime } =
      await import("~/services/browsingContext/tempPage/runtime")
    await expect(
      tempWindowBackgroundRuntime.acquire(
        "https://example.com",
        "feedback-early-close",
        false,
        { signal: controller.signal },
      ),
    ).rejects.toThrow("Temporary page cancelled")
    expect(removeTabMock).toHaveBeenCalledWith(509)
  })

  it("cancels feedback page readiness and stops polling when its owner closes", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 508 })
    tabsGetMock.mockResolvedValue({ status: "loading" })
    const { tempWindowBackgroundRuntime } =
      await import("~/services/browsingContext/tempPage/runtime")
    const controller = new AbortController()
    const pending = tempWindowBackgroundRuntime.acquire(
      "https://example.com",
      "feedback-loading-close",
      false,
      { signal: controller.signal },
    )
    const rejected = expect(pending).rejects.toThrow("Temporary page cancelled")
    await vi.advanceTimersByTimeAsync(200)
    controller.abort()
    await rejected
    expect(removeTabMock).toHaveBeenCalledWith(508)
    const calls = tabsGetMock.mock.calls.length
    await vi.advanceTimersByTimeAsync(20000)
    expect(tabsGetMock).toHaveBeenCalledTimes(calls)
  })

  it("returns a failure response when the content script never answers the temp fetch", async () => {
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return undefined
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )
    createWindowMock.mockRejectedValueOnce(
      new Error("Popup windows are not allowed on this runtime"),
    )
    createTabMock.mockResolvedValueOnce({ id: 505 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/no-response",
        fetchOptions: { method: "GET" },
        requestId: "req-no-response",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "No response from temp window fetch",
    })
    expect(removeTabMock).toHaveBeenCalledWith(505)
  })

  it("classifies downstream unsuccessful temp fetch responses by status and code", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 510 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: false,
              status: 429,
              code: API_ERROR_CODES.HTTP_429,
              error: "rate limited",
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/rate-limited",
        fetchOptions: { method: "GET" },
        requestId: "req-rate-limited",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(1000)
    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      status: 429,
      code: API_ERROR_CODES.HTTP_429,
      error: "rate limited",
    })
    expectNoPerRequestTempWindowCompletion()
    expect(recordTempWindowFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      PRODUCT_ANALYTICS_ERROR_CATEGORIES.RateLimit,
    )
    expect(removeTabMock).toHaveBeenCalledWith(510)
  })

  it("waits for protection guards to pass before issuing the temp fetch", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 508 })

    let cloudflareAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            cloudflareAttempts += 1
            return {
              success: true,
              passed: cloudflareAttempts >= 2,
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "guard-cleared",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/guard-wait",
        fetchOptions: { method: "GET" },
        requestId: "req-guard-wait",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(400)
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      508,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )

    await vi.advanceTimersByTimeAsync(700)
    await request

    const fetchCalls = sendMessageMock.mock.calls.filter(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )
    expect(fetchCalls).toHaveLength(1)
    expect(cloudflareAttempts).toBeGreaterThanOrEqual(2)
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "guard-cleared",
      },
    })
  })

  it("retries after a transient guard-check messaging failure instead of failing the temp fetch", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 509 })

    let capAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
            capAttempts += 1
            if (capAttempts === 1) {
              throw new Error("content script not ready")
            }
            return { success: true, passed: true }
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "guard-recovered",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/guard-retry",
        fetchOptions: { method: "GET" },
        requestId: "req-guard-retry",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(1200)
    await request

    expect(capAttempts).toBeGreaterThanOrEqual(2)
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "guard-recovered",
      },
    })
  })

  it("reuses a live same-origin tab context before delayed release and recreates it after idle cleanup", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 606 })
      .mockResolvedValueOnce({ id: 607 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com/a",
        fetchUrl: "https://example.com/api/first",
        fetchOptions: { method: "GET" },
        requestId: "req-reuse-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com/b",
        fetchUrl: "https://example.com/api/second",
        fetchOptions: { method: "GET" },
        requestId: "req-reuse-2",
      },
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(1)
    const fetchCallsBeforeCleanup = sendMessageMock.mock.calls.filter(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )
    expect(fetchCallsBeforeCleanup).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(2500)
    expect(removeTabMock).toHaveBeenCalledWith(606)

    const thirdResponse = vi.fn()
    const thirdRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com/c",
        fetchUrl: "https://example.com/api/third",
        fetchOptions: { method: "GET" },
        requestId: "req-reuse-3",
      },
      thirdResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await thirdRequest

    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(createTabMock).toHaveBeenLastCalledWith("about:blank", false)
    expect(tabsUpdateMock).toHaveBeenCalledWith(607, {
      url: "https://example.com/c",
    })
  })

  it("serializes complete operations that reuse a same-origin temp tab", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 608 })

    const fetchDeferreds = Array.from({ length: 2 }, () =>
      createDeferred<{
        success: boolean
        data: {
          success: boolean
          message: string
          data: string
        }
      }>(),
    )
    let fetchAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetRenderedTitle:
            return { success: true, title: "Example title" }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: true,
              data: {
                userId: "user-1",
                user: "alice",
                accessToken: "access-token",
                siteTypeHint: "new-api",
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return atIndex(fetchDeferreds, fetchAttempts++).promise
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/one",
        fetchUrl: "https://example.invalid/api/one",
        fetchOptions: { method: "GET" },
        requestId: "req-overlap-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/two",
        fetchUrl: "https://example.invalid/api/two",
        fetchOptions: { method: "GET" },
        requestId: "req-overlap-2",
      },
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    expect(fetchAttempts).toBe(1)
    expect(secondResponse).not.toHaveBeenCalled()

    atIndex(fetchDeferreds, 0).resolve({
      success: true,
      data: {
        success: true,
        message: "",
        data: "first-result",
      },
    })
    await firstRequest
    await vi.advanceTimersByTimeAsync(500)

    expect(fetchAttempts).toBe(2)

    atIndex(fetchDeferreds, 1).resolve({
      success: true,
      data: {
        success: true,
        message: "",
        data: "second-result",
      },
    })
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(1)
  })

  it("rechecks an interactive lease against its current page before navigating elsewhere", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValue({ id: 619 })
    const pageUrl = "https://example.com/checkin"
    tabsGetMock.mockResolvedValue({ url: pageUrl, status: "loading" })
    let guardNeedsRecheck = false
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentCheckCloudflareGuard: {
            const passed = !guardNeedsRecheck
            guardNeedsRecheck = false
            return { success: true, passed }
          }
          case RuntimeActionIds.ContentGetDocumentState:
            return { url: pageUrl, readyState: "interactive", timeOrigin: 1 }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { tempWindowBackgroundRuntime } =
      await import("~/services/browsingContext/tempPage/runtime")
    const options = { allowInteractive: true }
    const first = tempWindowBackgroundRuntime.acquire(
      pageUrl,
      "first-interactive-lease",
      false,
      options,
    )
    await vi.advanceTimersByTimeAsync(21_000)
    const initial = await first
    await initial.release()

    guardNeedsRecheck = true
    const second = tempWindowBackgroundRuntime.acquire(
      "https://example.com/other",
      "second-interactive-lease",
      false,
      options,
    )
    await vi.advanceTimersByTimeAsync(21_000)
    const reused = await second
    try {
      expect(reused.tabId).toBe(initial.tabId)
      expect(createTabMock).toHaveBeenCalledOnce()
      expect(removeTabMock).not.toHaveBeenCalled()
    } finally {
      await reused.release({ forceClose: true })
    }
  })

  it("re-authorizes queued same-origin work before reusing a pooled context", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 609 })
    const firstFetch = createDeferred<{
      success: boolean
      data: { success: boolean; message: string; data: string }
    }>()
    let fetchAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        if (message.action === RuntimeActionIds.ContentShowShieldBypassUi) {
          return undefined
        }
        if (
          message.action === RuntimeActionIds.ContentCheckCapGuard ||
          message.action === RuntimeActionIds.ContentCheckAliyunGuard ||
          message.action === RuntimeActionIds.ContentCheckCloudflareGuard
        ) {
          return { success: true, passed: true }
        }
        if (message.action === RuntimeActionIds.ContentPerformTempWindowFetch) {
          fetchAttempts += 1
          return await firstFetch.promise
        }
        throw new Error(`Unexpected action: ${message.action}`)
      },
    )

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const task = (requestId: string, suffix: string) => ({
      kind: "api_fallback_fetch" as const,
      params: {
        originUrl: `https://example.invalid/${suffix}`,
        fetchUrl: `https://example.invalid/api/${suffix}`,
        fetchOptions: { method: "GET" },
        requestId,
      },
    })
    let automaticEnabled = true
    const authorizeAtAcquire = vi.fn(async () =>
      automaticEnabled
        ? {
            kind: "allowed" as const,
            adapter: "tab" as const,
            feature: "account_refresh" as const,
            operation: "fetch" as const,
            cause: "api_error_fallback" as const,
            surface: "background" as const,
          }
        : {
            kind: "denied" as const,
            reason: "automatic_disabled" as const,
            feature: "account_refresh" as const,
            operation: "fetch" as const,
            cause: "api_error_fallback" as const,
            surface: "background" as const,
          },
    )

    const firstResponse = vi.fn()
    const firstRequest = executeAuthorizedTempContextTask(
      task("req-authorize-1", "one"),
      authorizeAtAcquire,
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(authorizeAtAcquire).toHaveBeenCalledTimes(1)

    const secondResponse = vi.fn()
    const secondRequest = executeAuthorizedTempContextTask(
      task("req-authorize-2", "two"),
      authorizeAtAcquire,
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(authorizeAtAcquire).toHaveBeenCalledTimes(1)

    automaticEnabled = false
    firstFetch.resolve({
      success: true,
      data: { success: true, message: "", data: "first" },
    })
    await firstRequest
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(authorizeAtAcquire).toHaveBeenCalledTimes(2)
    expect(fetchAttempts).toBe(1)
    expect(createTabMock).toHaveBeenCalledTimes(1)
    expect(secondResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: API_ERROR_CODES.TEMP_WINDOW_DISABLED,
      }),
    )
  })

  it("completes an unknown-domain session read without nested site detection or acquire", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 649 })
    getSiteTypeMock.mockImplementation(() => new Promise(() => {}))

    const { executeAuthorizedTempContextTask } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const authorizeAtAcquire = vi.fn(async () => ({
      kind: "allowed" as const,
      adapter: "tab" as const,
      feature: "account_refresh" as const,
      operation: "session_read" as const,
      cause: "session_required" as const,
      surface: "background" as const,
    }))
    const sendResponse = vi.fn()

    const execution = executeAuthorizedTempContextTask(
      {
        kind: "session_read",
        params: {
          url: "https://unknown.example.invalid/account",
          requestId: "req-unknown-domain-session",
          siteType: "new-api",
        },
      },
      authorizeAtAcquire,
      sendResponse,
    )

    // Preserve the response bound without waiting on the real clock.
    await advanceTempWindowTimersUntil(
      () => sendResponse.mock.calls.length > 0,
      1_500,
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: expect.objectContaining({ siteType: "new-api" }),
    })
    await execution

    expect(getSiteTypeMock).not.toHaveBeenCalled()
    expect(authorizeAtAcquire).toHaveBeenCalledTimes(1)
    expect(createTabMock).toHaveBeenCalledTimes(1)
  })

  it("recreates a context for queued same-origin work after force close", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 650 })
      .mockResolvedValueOnce({ id: 651 })

    const firstFetchDeferred = createDeferred<{
      success: boolean
      data: {
        success: boolean
        message: string
        data: string
      }
    }>()
    let fetchAttempt = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            fetchAttempt += 1
            if (fetchAttempt === 1) {
              return firstFetchDeferred.promise
            }

            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "recovered-result",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleCloseTempWindow, handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/force-close-one",
        fetchUrl: "https://example.invalid/api/force-close-one",
        fetchOptions: { method: "GET" },
        requestId: "req-force-close-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/force-close-two",
        fetchUrl: "https://example.invalid/api/force-close-two",
        fetchOptions: { method: "GET" },
        requestId: "req-force-close-2",
      },
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    expect(createTabMock).toHaveBeenCalledTimes(1)
    expect(fetchAttempt).toBe(1)
    expect(secondResponse).not.toHaveBeenCalled()

    const closeResponse = vi.fn()
    await handleCloseTempWindow(
      { requestId: "req-force-close-1" },
      closeResponse,
    )

    expect(closeResponse).toHaveBeenCalledWith({ success: true })

    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).toHaveBeenCalledWith(650)

    firstFetchDeferred.reject(new Error("active temp tab was force-closed"))
    await firstRequest
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(firstResponse).toHaveBeenCalledWith({
      success: false,
      error: "active temp tab was force-closed",
      code: undefined,
    })
    expect(secondResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "recovered-result",
      },
    })
    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(fetchAttempt).toBe(2)
  })

  it("recreates a fresh context before refilling queued same-origin work after a natural handler error", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 660 })
      .mockResolvedValueOnce({ id: 661 })

    const fetchDeferreds = Array.from({ length: 2 }, () =>
      createDeferred<{
        success: boolean
        data: {
          success: boolean
          message: string
          data: string
        }
      }>(),
    )
    let fetchAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return atIndex(fetchDeferreds, fetchAttempts++).promise
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/natural-error-one",
        fetchUrl: "https://example.invalid/api/natural-error-one",
        fetchOptions: { method: "GET" },
        requestId: "req-natural-error-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.invalid/natural-error-two",
        fetchUrl: "https://example.invalid/api/natural-error-two",
        fetchOptions: { method: "GET" },
        requestId: "req-natural-error-2",
      },
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)

    expect(fetchAttempts).toBe(1)

    atIndex(fetchDeferreds, 0).reject(new Error("natural temp fetch failed"))
    await firstRequest
    await vi.advanceTimersByTimeAsync(500)

    const fetchTabIds = sendMessageMock.mock.calls
      .filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
      )
      .map(([tabId]) => tabId)
    expect(fetchTabIds).toEqual([660, 661])
    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).toHaveBeenCalledWith(660)

    await vi.advanceTimersByTimeAsync(2000)

    expect(removeTabMock).toHaveBeenCalledTimes(1)
    expect(removeTabMock).not.toHaveBeenCalledWith(661)
    expect(secondResponse).not.toHaveBeenCalled()

    atIndex(fetchDeferreds, 1).resolve({
      success: true,
      data: {
        success: true,
        message: "",
        data: "recovered-after-natural-error",
      },
    })
    await secondRequest

    expect(firstResponse).toHaveBeenCalledWith({
      success: false,
      error: "natural temp fetch failed",
      code: undefined,
    })
    expect(secondResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "recovered-after-natural-error",
      },
    })
  })

  it("limits active temp-page handlers to three and continuously refills capacity", async () => {
    tempContextMode = "tab"
    createTabMock.mockImplementation(async () => ({
      id: 700 + createTabMock.mock.calls.length,
    }))

    const fetchDeferreds = Array.from({ length: 4 }, () =>
      createDeferred<{
        success: boolean
        data: {
          success: boolean
          message: string
          data: string
        }
      }>(),
    )
    let fetchAttempts = 0
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return atIndex(fetchDeferreds, fetchAttempts++).promise
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const requests = Array.from({ length: 4 }, (_, index) => {
      const siteNumber = index + 1
      return handleTempWindowFetch(
        {
          originUrl: `https://site-${siteNumber}.example.invalid`,
          fetchUrl: `https://site-${siteNumber}.example.invalid/api/data`,
          fetchOptions: { method: "GET" },
          requestId: `req-global-limit-${siteNumber}`,
        },
        vi.fn(),
      )
    })

    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchAttempts).toBe(3)

    atIndex(fetchDeferreds, 0).resolve({
      success: true,
      data: { success: true, message: "", data: "result-1" },
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchAttempts).toBe(4)

    fetchDeferreds.slice(1).forEach((deferred, index) => {
      deferred.resolve({
        success: true,
        data: {
          success: true,
          message: "",
          data: `result-${index + 2}`,
        },
      })
    })
    await Promise.all(requests)
  })

  it("drops a stale pooled context and creates a fresh tab for the next same-origin fetch", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 708 })
      .mockResolvedValueOnce({ id: 709 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/first",
        fetchOptions: { method: "GET" },
        requestId: "req-stale-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    tabsGetMock.mockRejectedValueOnce(new Error("tab missing"))

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/second",
        fetchOptions: { method: "GET" },
        requestId: "req-stale-2",
      },
      secondResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(removeTabMock).not.toHaveBeenCalledWith(708)
    const fetchCalls = sendMessageMock.mock.calls.filter(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )
    expect(fetchCalls.at(-1)?.[0]).toBe(709)
  })

  it("ignores a delayed release after stale-context replacement", async () => {
    tempContextMode = "tab"
    createTabMock
      .mockResolvedValueOnce({ id: 710 })
      .mockResolvedValueOnce({ id: 711 })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstResponse = vi.fn()
    const firstRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/delayed-release",
        fetchOptions: { method: "GET" },
        requestId: "req-delayed-release-1",
      },
      firstResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await firstRequest

    const staleTabCheck = createDeferred<{ status: string }>()
    tabsGetMock.mockImplementationOnce(() => staleTabCheck.promise)

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/stale-replacement",
        fetchOptions: { method: "GET" },
        requestId: "req-delayed-release-2",
      },
      secondResponse,
    )

    await vi.advanceTimersByTimeAsync(0)
    expect(createTabMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(2000)
    staleTabCheck.reject(new Error("tab disappeared during reuse"))
    await vi.advanceTimersByTimeAsync(500)
    await secondRequest

    expect(createTabMock).toHaveBeenCalledTimes(2)
    expect(sendMessageMock.mock.calls.at(-1)?.[0]).toBe(711)
    expect(secondResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
    expect(removeTabMock).not.toHaveBeenCalledWith(710)
  })

  it("omits abort signals from content temp fetch messages", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 605 })
    const abortController = new AbortController()

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/models",
        fetchOptions: {
          method: "POST",
          signal: abortController.signal,
        },
        requestId: "req-signal",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(1000)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(fetchCall?.[1].fetchOptions).toEqual({
      method: "POST",
    })
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it.each([true, false])(
    "reuses a session tab for a challenged Bearer read only after successful rule removal (removed=%s)",
    async (removed) => {
      tempContextMode = "tab"
      createTabMock
        .mockResolvedValueOnce({ id: 606 })
        .mockResolvedValueOnce({ id: 607 })
      applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_606)
      removeTempWindowCookieRuleMock.mockResolvedValueOnce(removed)
      const { handleTempWindowFetch } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const originUrl = "https://example.com"
      const savedResponse = vi.fn()
      const saved = handleTempWindowFetch(
        {
          originUrl,
          fetchUrl: originUrl + "/api/token/",
          requestId: "saved-session",
          authType: AuthTypeEnum.Cookie,
          cookieAuthSessionCookie: "session=saved",
          fetchOptions: { method: "GET" },
        },
        savedResponse,
      )
      await vi.advanceTimersByTimeAsync(500)
      await saved
      expect(savedResponse).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ success: true }),
      )
      expect(removeTempWindowCookieRuleMock).toHaveBeenCalledWith(1_000_606)

      const draft = handleTempWindowFetch(
        {
          originUrl,
          fetchUrl: originUrl + "/api/user/self",
          requestId: "draft",
          authType: AuthTypeEnum.AccessToken,
          scriptChallengeRead: true,
          fetchOptions: {
            method: "GET",
            credentials: "omit",
            headers: { Authorization: "Bearer draft" },
          },
        },
        vi.fn(),
      )
      await vi.advanceTimersByTimeAsync(500)
      await draft
      expect(applyTempWindowCookieRuleMock).toHaveBeenCalledOnce()
      expect(sendMessageMock).toHaveBeenCalledWith(
        removed ? 606 : 607,
        expect.objectContaining({
          requestId: "draft",
          scriptChallengeRead: true,
          fetchOptions: expect.objectContaining({ credentials: "omit" }),
        }),
      )
      expect(removeTabMock).toHaveBeenCalledTimes(removed ? 0 : 1)
    },
  )

  it("injects a WAF cookie rule for token-auth temp fetches and removes it afterward", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 606 })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=1")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_606)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/token-auth",
        fetchOptions: {
          method: "GET",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-token-auth",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(1000)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(getCookieHeaderForUrlMock).toHaveBeenCalledWith(
      "https://example.com/api/token-auth",
      {
        includeSession: false,
      },
    )
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith({
      tabId: 606,
      url: "https://example.com/api/token-auth",
      cookieHeader: "cf_clearance=1",
    })
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "include",
      }),
    )
    expect(removeTempWindowCookieRuleMock).toHaveBeenCalledWith(1_000_606)
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("reads WAF cookies from the requested cookie store for temp fetches", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({
      id: 616,
      cookieStoreId: "firefox-container-1",
    })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=container")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_616)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/token-auth-cookie-store",
        fetchOptions: {
          method: "GET",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-token-auth-cookie-store",
        cookieStoreId: "firefox-container-1",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(1000)
    await request

    expect(createTabMock).toHaveBeenCalledWith("about:blank", false, {
      cookieStoreId: "firefox-container-1",
    })
    expect(getCookieHeaderForUrlMock).toHaveBeenCalledWith(
      "https://example.com/api/token-auth-cookie-store",
      {
        includeSession: false,
        storeId: "firefox-container-1",
      },
    )
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith({
      tabId: 616,
      url: "https://example.com/api/token-auth-cookie-store",
      cookieHeader: "cf_clearance=container",
    })
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("keeps token-auth fetch credentials omitted when the WAF cookie rule cannot be installed", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 607 })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=1")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(null)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/token-auth-no-rule",
        fetchOptions: {
          method: "GET",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-token-auth-no-rule",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(1000)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(getCookieHeaderForUrlMock).toHaveBeenCalledWith(
      "https://example.com/api/token-auth-no-rule",
      {
        includeSession: false,
      },
    )
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith({
      tabId: 607,
      url: "https://example.com/api/token-auth-no-rule",
      cookieHeader: "cf_clearance=1",
    })
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "omit",
      }),
    )
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("keeps token-auth fetch credentials omitted when no WAF cookie header is available", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 608 })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("")

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/token-auth-no-cookie-header",
        fetchOptions: {
          method: "GET",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-token-auth-no-cookie-header",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(1000)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(getCookieHeaderForUrlMock).toHaveBeenCalledWith(
      "https://example.com/api/token-auth-no-cookie-header",
      {
        includeSession: false,
      },
    )
    expect(applyTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "omit",
      }),
    )
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("injects merged WAF and session cookies for Chromium cookie-auth fetches", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 707 })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=1")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_707)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/cookie-auth",
        fetchOptions: {
          method: "GET",
        },
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=abc",
        requestId: "req-cookie-auth",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tabId: 707,
        url: "https://example.com/api/cookie-auth",
        cookieHeader: expect.stringContaining("cf_clearance=1"),
      }),
    )
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        cookieHeader: expect.stringContaining("session=abc"),
      }),
    )
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "include",
      }),
    )
    expect(removeTempWindowCookieRuleMock).toHaveBeenCalledWith(1_000_707)
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("falls back to the stored account session cookie for Chromium cookie-auth fetches", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 708 })
    getAccountByIdMock.mockResolvedValueOnce({
      cookieAuth: {
        sessionCookie: "session=from-storage",
      },
    })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=1")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_708)

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/cookie-auth-stored-session",
        fetchOptions: {
          method: "GET",
        },
        authType: AuthTypeEnum.Cookie,
        accountId: "account-1",
        requestId: "req-cookie-auth-stored-session",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(getAccountByIdMock).toHaveBeenCalledWith("account-1")
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tabId: 708,
        url: "https://example.com/api/cookie-auth-stored-session",
        cookieHeader: expect.stringContaining("cf_clearance=1"),
      }),
    )
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        cookieHeader: expect.stringContaining("session=from-storage"),
      }),
    )
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "include",
      }),
    )
    expect(removeTempWindowCookieRuleMock).toHaveBeenCalledWith(1_000_708)
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("does not inject cookie-auth overrides when the stored account has no usable session cookie", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 709 })
    getAccountByIdMock.mockResolvedValueOnce({
      cookieAuth: {
        sessionCookie: "   ",
      },
    })

    const { handleTempWindowFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowFetch(
      {
        originUrl: "https://example.com",
        fetchUrl: "https://example.com/api/cookie-auth-no-session",
        fetchOptions: {
          method: "GET",
        },
        authType: AuthTypeEnum.Cookie,
        accountId: "account-no-session",
        requestId: "req-cookie-auth-no-session",
      },
      sendResponse,
    )
    await vi.advanceTimersByTimeAsync(500)
    await request

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(getAccountByIdMock).toHaveBeenCalledWith("account-no-session")
    expect(getCookieHeaderForUrlMock).not.toHaveBeenCalledWith(
      "https://example.com/api/cookie-auth-no-session",
      {
        includeSession: false,
      },
    )
    expect(applyTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        method: "GET",
      }),
    )
    expect(fetchCall?.[1].fetchOptions).not.toEqual(
      expect.objectContaining({
        credentials: "include",
      }),
    )
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
    })
  })

  it("adds Firefox auth headers during turnstile fetches without using DNR cookie rules", async () => {
    tempContextMode = "tab"
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)
    createTabMock.mockResolvedValueOnce({ id: 808 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: " token-123 ",
              detection: {
                hasTurnstile: true,
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "ok",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const pending = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/checkin",
        fetchOptions: {
          method: "POST",
        },
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=abc",
        requestId: "req-turnstile-firefox",
        turnstileParamName: "cf-turnstile-response",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await pending

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(fetchCall?.[1].fetchUrl).toContain("cf-turnstile-response=token-123")
    expect(addAuthMethodHeaderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        [COOKIE_SESSION_OVERRIDE_HEADER_NAME.toLowerCase()]: "session=abc",
      }),
      AUTH_MODE.COOKIE_AUTH_MODE,
    )
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "include",
        headers: expect.objectContaining({
          [COOKIE_SESSION_OVERRIDE_HEADER_NAME.toLowerCase()]: "session=abc",
          "X-Auth-Mode": AUTH_MODE.COOKIE_AUTH_MODE,
        }),
      }),
    )
    expect(applyTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
      turnstile: {
        status: "token_obtained",
        hasTurnstile: true,
      },
    })
    expect(recordTempWindowTurnstileFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      undefined,
    )
  })

  it("adds Firefox token-auth headers during turnstile fetches without cookie overrides", async () => {
    tempContextMode = "tab"
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)
    createTabMock.mockResolvedValueOnce({ id: 811 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "token-xyz",
              detection: {
                hasTurnstile: true,
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "ok",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const pending = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/token-checkin",
        fetchOptions: {
          method: "POST",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-turnstile-firefox-token-auth",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await pending

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(addAuthMethodHeaderMock).toHaveBeenCalledWith(
      {},
      AUTH_MODE.TOKEN_AUTH_MODE,
    )
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        credentials: "omit",
        headers: expect.objectContaining({
          "X-Auth-Mode": AUTH_MODE.TOKEN_AUTH_MODE,
        }),
      }),
    )
    expect(fetchCall?.[1].fetchOptions.headers).not.toEqual(
      expect.objectContaining({
        [COOKIE_SESSION_OVERRIDE_HEADER_NAME.toLowerCase()]: expect.any(String),
      }),
    )
    expect(applyTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
      turnstile: {
        status: "token_obtained",
        hasTurnstile: true,
      },
    })
  })

  /** Acquires a verified temporary context and attempts the supplied replay request. */
  async function runTurnstileReplay(input: {
    body?: string
    placement?: "query" | "json-body" | "header"
    paramName?: string
    headers?: Record<string, string>
    fetchUrl?: string
    provider?: "cap"
    allowSignInCap?: boolean
  }) {
    tempContextMode = "tab"
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)
    createTabMock.mockResolvedValueOnce({ id: 811 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "token-xyz",
              detection: {
                hasTurnstile: true,
              },
              ...(input.provider === "cap" ? { provider: "cap" } : {}),
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "ok",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const pending = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: input.fetchUrl ?? "https://example.com/api/token-checkin",
        fetchOptions: {
          method: "POST",
          credentials: "omit",
          ...(input.body === undefined ? {} : { body: input.body }),
          ...(input.headers ? { headers: input.headers } : {}),
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-turnstile-replay",
        ...(input.placement
          ? { turnstileTokenPlacement: input.placement }
          : {}),
        ...(input.paramName ? { turnstileParamName: input.paramName } : {}),
        ...(input.allowSignInCap ? { allowSignInCap: true } : {}),
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await pending

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    return { fetchCall, sendResponse }
  }

  const runTurnstileJsonBody = (body: string) =>
    runTurnstileReplay({
      body,
      placement: "json-body",
      paramName: "turnstile_token",
    })

  it("attaches Turnstile to a JSON object while preserving fields and keeping it out of the URL", async () => {
    const { fetchCall } = await runTurnstileJsonBody(
      JSON.stringify({ existing: 7 }),
    )
    expect(fetchCall?.[1].fetchUrl).toBe(
      "https://example.com/api/token-checkin",
    )
    expect(JSON.parse(fetchCall?.[1].fetchOptions.body)).toEqual({
      existing: 7,
      turnstile_token: "token-xyz",
    })
    expect(fetchCall?.[1].fetchOptions.headers).toMatchObject({
      "content-type": "application/json",
      "X-Auth-Mode": AUTH_MODE.TOKEN_AUTH_MODE,
    })
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
  })

  it.each(["null", "[]", "7"])(
    "rejects a non-object JSON token body before dispatch (%s)",
    async (body) => {
      const { fetchCall, sendResponse } = await runTurnstileJsonBody(body)
      expect(fetchCall).toBeUndefined()
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.stringContaining(
            "Turnstile JSON body must be an object",
          ),
        }),
      )
    },
  )

  it("attaches Turnstile in a request header without changing the URL or body", async () => {
    const { fetchCall, sendResponse } = await runTurnstileReplay({
      fetchUrl: "https://example.com/api/user/checkin",
      body: "{}",
      placement: "header",
      paramName: "X-Turnstile-Token",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer saved-token",
      },
    })

    expect(fetchCall?.[1].fetchUrl).toBe("https://example.com/api/user/checkin")
    expect(fetchCall?.[1].fetchOptions.body).toBe("{}")
    const headers = new Headers(fetchCall?.[1].fetchOptions.headers)
    expect(headers.get("X-Turnstile-Token")).toBe("token-xyz")
    expect(headers.get("Content-Type")).toBe("application/json")
    expect(headers.get("Authorization")).toBe("Bearer saved-token")
    expect(headers.get("X-Auth-Mode")).toBe(AUTH_MODE.TOKEN_AUTH_MODE)
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
  })

  it("attaches a Cap-obtained token in a configured request header", async () => {
    const { fetchCall, sendResponse } = await runTurnstileReplay({
      fetchUrl: "https://example.com/api/user/checkin",
      body: "{}",
      placement: "header",
      paramName: "X-Turnstile-Token",
      provider: "cap",
      allowSignInCap: true,
    })

    const waitCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentWaitForTurnstileToken,
    )
    expect(waitCall?.[1].signInCapOrigin).toBe("https://example.com")
    expect(
      new Headers(fetchCall?.[1].fetchOptions.headers).get("X-Turnstile-Token"),
    ).toBe("token-xyz")
    expect(fetchCall?.[1].fetchUrl).toBe("https://example.com/api/user/checkin")
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        turnstile: expect.objectContaining({ provider: "cap" }),
      }),
    )
  })

  it("rejects a reserved Turnstile token header name before dispatch", async () => {
    const { fetchCall, sendResponse } = await runTurnstileReplay({
      fetchUrl: "https://example.com/api/user/checkin",
      body: "{}",
      placement: "header",
      paramName: "Authorization",
    })

    expect(fetchCall).toBeUndefined()
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.stringContaining("Invalid Turnstile token header name"),
      }),
    )
  })

  it("defaults to Firefox cookie-auth mode headers when turnstile fetches have no explicit auth hints", async () => {
    tempContextMode = "tab"
    isProtectionBypassFirefoxEnvMock.mockReturnValue(true)
    createTabMock.mockResolvedValueOnce({ id: 812 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "token-cookie-default",
              detection: {
                hasTurnstile: true,
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: true,
              data: {
                success: true,
                message: "",
                data: "ok",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const pending = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/default-cookie-mode",
        fetchOptions: {
          method: "POST",
        },
        requestId: "req-turnstile-firefox-default-cookie-mode",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(500)
    await pending

    const fetchCall = sendMessageMock.mock.calls.find(
      ([, message]) =>
        message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
    )

    expect(addAuthMethodHeaderMock).toHaveBeenCalledWith(
      {},
      AUTH_MODE.COOKIE_AUTH_MODE,
    )
    expect(fetchCall?.[1].fetchOptions).toEqual(
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "X-Auth-Mode": AUTH_MODE.COOKIE_AUTH_MODE,
        }),
      }),
    )
    expect(fetchCall?.[1].fetchOptions.headers).not.toEqual(
      expect.objectContaining({
        [COOKIE_SESSION_OVERRIDE_HEADER_NAME.toLowerCase()]: expect.any(String),
      }),
    )
    expect(applyTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      data: {
        success: true,
        message: "",
        data: "ok",
      },
      turnstile: {
        status: "token_obtained",
        hasTurnstile: true,
      },
    })
  })

  it.each(["timeout", "manual_required"] as const)(
    "returns structured turnstile %s metadata without submitting",
    async (status) => {
      tempContextMode = "tab"
      createTabMock.mockResolvedValueOnce({ id: 809 })
      sendMessageMock.mockImplementation(
        async (_tabId: number, message: { action: string }) => {
          switch (message.action) {
            case RuntimeActionIds.ContentShowShieldBypassUi:
              return undefined
            case RuntimeActionIds.ContentCheckCapGuard:
            case RuntimeActionIds.ContentCheckAliyunGuard:
            case RuntimeActionIds.ContentCheckCloudflareGuard:
              return { success: true, passed: true }
            case RuntimeActionIds.ContentWaitForTurnstileToken:
              return {
                success: true,
                status,
                detection: {
                  hasTurnstile: true,
                },
              }
            default:
              throw new Error(`Unexpected action: ${message.action}`)
          }
        },
      )

      const { handleTempWindowTurnstileFetch } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

      const sendResponse = vi.fn()
      handleTempWindowTurnstileFetch(
        {
          originUrl: "https://example.com",
          pageUrl: "https://example.com/checkin",
          fetchUrl: "https://example.com/api/checkin",
          fetchOptions: {
            method: "POST",
          },
          requestId: "req-turnstile-timeout",
          allowManualVerification: status === "timeout",
        },
        sendResponse,
      )

      // The turnstile wait resolves immediately in this fixture, but the
      // delayed release needs clock advancement while the request settles.
      const settled = vi.waitUntil(() => sendResponse.mock.calls.length > 0, {
        timeout: 5000,
      })
      await vi.advanceTimersByTimeAsync(2500)
      await settled

      expect(
        sendMessageMock.mock.calls.map(([, message]) => message),
      ).toContainEqual(
        expect.objectContaining({
          action: RuntimeActionIds.ContentWaitForTurnstileToken,
          allowManualVerification: status === "timeout",
        }),
      )
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: "Turnstile token not available",
        turnstile: {
          status,
          hasTurnstile: true,
        },
      })
      expect(sendMessageMock).not.toHaveBeenCalledWith(
        809,
        expect.objectContaining({
          action: RuntimeActionIds.ContentPerformTempWindowFetch,
        }),
      )
      expectNoPerRequestTempWindowCompletion()
      expect(recordTempWindowTurnstileFetchResultMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        status === "timeout"
          ? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Timeout
          : PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
      )
      // The pool schedules the delayed release via setTimeout(2000); advance
      // fake timers instead of sleeping on real time (matches other suites here).
      await vi.advanceTimersByTimeAsync(2500)
      expect(removeTabMock).toHaveBeenCalledWith(809)
      expect(removeTempWindowCookieRuleMock).not.toHaveBeenCalled()
    },
  )

  it("surfaces a missing post-turnstile fetch response and still cleans up cookie rules", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 810 })
    getCookieHeaderForUrlMock.mockResolvedValueOnce("cf_clearance=1")
    applyTempWindowCookieRuleMock.mockResolvedValueOnce(1_000_810)
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "token-xyz",
              detection: {
                hasTurnstile: true,
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return undefined
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/checkin",
        fetchOptions: {
          method: "POST",
          credentials: "omit",
        },
        authType: AuthTypeEnum.AccessToken,
        requestId: "req-turnstile-no-fetch-response",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(1000)
    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "No response from temp window fetch",
      code: undefined,
      turnstile: {
        status: "token_obtained",
        hasTurnstile: true,
      },
    })
    expect(applyTempWindowCookieRuleMock).toHaveBeenCalledWith({
      tabId: 810,
      url: "https://example.com/api/checkin?turnstile=token-xyz",
      cookieHeader: "cf_clearance=1",
    })
    expectNoPerRequestTempWindowCompletion()
    expect(recordTempWindowTurnstileFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      PRODUCT_ANALYTICS_ERROR_CATEGORIES.Network,
    )

    const analyticsCallsJson = JSON.stringify(
      recordTempWindowTurnstileFetchResultMock.mock.calls,
    )
    expect(analyticsCallsJson).not.toContain("token-xyz")
    expect(analyticsCallsJson).not.toContain("turnstile=token-xyz")
    expect(analyticsCallsJson).not.toContain(
      "https://example.com/api/checkin?turnstile=token-xyz",
    )
    expect(analyticsCallsJson).not.toContain("cf_clearance=1")
    expect(removeTempWindowCookieRuleMock).toHaveBeenCalledWith(1_000_810)
    expect(removeTabMock).toHaveBeenCalledWith(810)
  })

  it("classifies downstream unsuccessful turnstile temp fetch responses by status and code", async () => {
    tempContextMode = "tab"
    createTabMock.mockResolvedValueOnce({ id: 813 })
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "token-xyz",
              detection: {
                hasTurnstile: true,
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return {
              success: false,
              status: 401,
              code: API_ERROR_CODES.HTTP_401,
              error: "unauthorized",
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowTurnstileFetch } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.com",
        pageUrl: "https://example.com/checkin",
        fetchUrl: "https://example.com/api/auth-required",
        fetchOptions: {
          method: "POST",
        },
        requestId: "req-turnstile-auth-required",
      },
      sendResponse,
    )

    await vi.advanceTimersByTimeAsync(1000)
    await request
    await vi.advanceTimersByTimeAsync(2500)

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      status: 401,
      code: API_ERROR_CODES.HTTP_401,
      error: "unauthorized",
      turnstile: {
        status: "token_obtained",
        hasTurnstile: true,
      },
    })
    expectNoPerRequestTempWindowCompletion()
    expect(recordTempWindowTurnstileFetchResultMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
    )
    expect(removeTabMock).toHaveBeenCalledWith(813)
  })
})
