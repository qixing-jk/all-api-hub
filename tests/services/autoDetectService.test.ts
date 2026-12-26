import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_DETECT_DIAGNOSTIC_EVENTS,
  AUTO_DETECT_ERROR_CODES,
  AUTO_DETECT_FETCH_CONTEXT_KINDS,
  AUTO_DETECT_SOURCE_REASONS,
  AUTO_DETECT_STRATEGIES,
} from "~/constants/autoDetect"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { handleGetUserFromLocalStorage } from "~/entrypoints/content/messageHandlers/handlers/storage"
import { readAccountBrowserSessionFromTab } from "~/services/accountBrowserSession/sessionReader"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND } from "~/services/accountSiteOnboarding/contracts"
import { createAccountDetectionDiagnostics } from "~/services/accountSiteOnboarding/diagnostics"
import * as detectionDiagnostics from "~/services/accountSiteOnboarding/diagnostics"
import { API_SERVICE_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { autoDetectSmart as autoDetectSmartProduction } from "~/services/siteDetection/autoDetectService"
import { autoDetectViaBackground } from "~/services/siteDetection/sources/background"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"

const {
  mockExecuteProtectionBypassTask,
  mockFetchUserInfo,
  mockGetActiveOrAllTabs,
  mockGetActiveTabs,
  mockGetAccountSiteType,
  mockGetCurrentTempWindowRequestSource,
  mockgetSiteTypeCapabilities,
  mockIsMessageReceiverUnavailableError,
  mockIsExtensionBackground,
  mockReadAccountBrowserSessionFromTab,
  mockSendRuntimeMessage,
  mockHasCookiesForUrl,
} = vi.hoisted(() => ({
  mockExecuteProtectionBypassTask: vi.fn(),
  mockFetchUserInfo: vi.fn(),
  mockGetActiveOrAllTabs: vi.fn(),
  mockGetActiveTabs: vi.fn(),
  mockGetAccountSiteType: vi.fn(),
  mockGetCurrentTempWindowRequestSource: vi.fn(),
  mockgetSiteTypeCapabilities: vi.fn(),
  mockIsMessageReceiverUnavailableError: vi.fn(),
  mockIsExtensionBackground: vi.fn(),
  mockReadAccountBrowserSessionFromTab: vi.fn(),
  mockSendRuntimeMessage: vi.fn(),
  mockHasCookiesForUrl: vi.fn(),
}))

vi.mock("~/utils/browser", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser")>()
  return {
    ...actual,
    isExtensionBackground: mockIsExtensionBackground,
  }
})

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: mockgetSiteTypeCapabilities,
}))

vi.mock("~/services/accountBrowserSession", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/accountBrowserSession")>()

  return {
    ...actual,
    readAccountBrowserSessionFromTab: mockReadAccountBrowserSessionFromTab,
  }
})

vi.mock("~/services/siteDetection/detectSiteType", () => ({
  getAccountSiteType: mockGetAccountSiteType,
}))

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()

  return {
    ...actual,
    getActiveOrAllTabs: mockGetActiveOrAllTabs,
    getActiveTabs: mockGetActiveTabs,
  }
})
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()

  return {
    ...actual,
    isMessageReceiverUnavailableError: mockIsMessageReceiverUnavailableError,
    sendRuntimeMessage: mockSendRuntimeMessage,
  }
})

vi.mock("~/utils/browser/tempWindowRequestSource", () => ({
  getCurrentTempWindowRequestSource: mockGetCurrentTempWindowRequestSource,
}))

vi.mock("~/utils/browser/cookieHelper", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/cookieHelper")>()
  return {
    ...actual,
    hasCookiesForUrl: mockHasCookiesForUrl,
  }
})

vi.mock("~/utils/browser/tempWindowFetch", () => ({
  executeProtectionBypassTask: async (request: unknown) => {
    if (!mockIsExtensionBackground()) {
      return mockSendRuntimeMessage({
        action: RuntimeActionIds.ProtectionBypassExecuteTask,
        ...(request as object),
      })
    }

    let response: unknown
    let responded = false
    await mockExecuteProtectionBypassTask(
      request,
      undefined,
      (value: unknown) => {
        if (!responded) response = value
        responded = true
      },
    )
    if (!responded) throw new Error("handler completed without response")
    return response
  },
}))

const testExecution = userCommandExecution(
  PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
)

function autoDetectSmart(
  url: string,
  protectionBypassExecution?: Parameters<typeof autoDetectSmartProduction>[1],
) {
  return autoDetectSmartProduction(url, protectionBypassExecution)
}

describe("autoDetectSmart", () => {
  const browserAny = globalThis.browser as any
  const originalRuntime = browserAny.runtime
  const originalTabs = browserAny.tabs
  const originalScripting = browserAny.scripting
  const originalWindow = (globalThis as any).window

  beforeEach(() => {
    vi.resetAllMocks()

    if (originalWindow === undefined) {
      delete (globalThis as any).window
    } else {
      ;(globalThis as any).window = originalWindow
    }

    browserAny.runtime = originalRuntime ?? {}
    browserAny.scripting = originalScripting
    browserAny.tabs = {
      ...(typeof originalTabs === "object" && originalTabs ? originalTabs : {}),
      query: vi.fn().mockResolvedValue([]),
      sendMessage: vi.fn(),
    }

    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.NEW_API)
    mockIsExtensionBackground.mockReturnValue(false)
    mockHasCookiesForUrl.mockResolvedValue(true)
    mockGetCurrentTempWindowRequestSource.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Background,
    )
    mockGetActiveOrAllTabs.mockResolvedValue([])
    mockGetActiveTabs.mockResolvedValue([])
    mockIsMessageReceiverUnavailableError.mockReturnValue(false)
    mockReadAccountBrowserSessionFromTab.mockResolvedValue(null)
    mockSendRuntimeMessage.mockResolvedValue(null)
    mockgetSiteTypeCapabilities.mockReturnValue({
      account: {
        bootstrap: {
          fetchUserInfo: mockFetchUserInfo,
        },
      },
    })
    mockFetchUserInfo.mockResolvedValue({
      id: 1,
      username: "tester",
    })
  })

  it.each(["https://apione.ai", "https://apione.ai/"])(
    "detects %s through the console without inspecting browser cookies",
    async (url) => {
      mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.APIONE)
      mockHasCookiesForUrl.mockResolvedValue(false)
      mockFetchUserInfo.mockResolvedValue({
        id: "alice@example.org",
        username: "Alice",
      })

      const result = await autoDetectSmart(url)

      expect(result).toMatchObject({
        success: true,
        data: { userId: "alice@example.org", siteType: SITE_TYPES.APIONE },
      })
      expect(mockHasCookiesForUrl).not.toHaveBeenCalled()
      expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
    },
  )

  it.each([true, false])(
    "records an unexpected browser capability failure and preserves the error (caller trace: %s)",
    async (callerOwnsTrace) => {
      const failure = new Error("Browser API became unavailable")
      browserAny.tabs = {
        get query() {
          throw failure
        },
      }
      const trace = createAccountDetectionDiagnostics()
      const record = vi.spyOn(trace, "record")
      const finish = vi.spyOn(trace, "finish")
      const factory = vi
        .spyOn(detectionDiagnostics, "createAccountDetectionDiagnostics")
        .mockReturnValue(trace)

      try {
        await expect(
          autoDetectSmartProduction(
            "https://site.example.invalid",
            undefined,
            callerOwnsTrace ? trace : undefined,
          ),
        ).rejects.toBe(failure)

        if (callerOwnsTrace) {
          expect(record).toHaveBeenLastCalledWith(
            AUTO_DETECT_DIAGNOSTIC_EVENTS.SiteDetectionFinished,
            { success: false, reason: AUTO_DETECT_SOURCE_REASONS.Exception },
          )
          expect(finish).not.toHaveBeenCalled()
          expect(factory).not.toHaveBeenCalled()
        } else {
          expect(finish).toHaveBeenCalledExactlyOnceWith(
            detectionDiagnostics.ACCOUNT_DETECTION_OUTCOMES.Failed,
            { reason: AUTO_DETECT_SOURCE_REASONS.Exception },
          )
          expect(factory).toHaveBeenCalledOnce()
        }
        expect(mockFetchUserInfo).not.toHaveBeenCalled()
      } finally {
        factory.mockRestore()
      }
    },
  )

  it("normalizes browser identity while preserving provider fields separately", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 7, active: true, url: "https://site.example.invalid" },
    ])
    const rawUser = {
      id: 42,
      username: "alice",
      display_name: "Alice",
      role: 10,
    }
    mockReadAccountBrowserSessionFromTab.mockResolvedValue({
      userId: "42",
      user: rawUser,
      accessToken: "dashboard-token",
      siteTypeHint: SITE_TYPES.NEW_API,
    })

    const result = await autoDetectSmartProduction(
      "https://site.example.invalid",
    )
    expect(result.success).toBe(true)
    expect(result.data?.user).toEqual({ id: "42", username: "alice" })
    expect(result.data).toHaveProperty("rawUser", rawUser)
    expect(result.data?.accessToken).toBe("dashboard-token")
  })

  it("normalizes API identity without exposing credentials in the user model", async () => {
    browserAny.runtime = null
    browserAny.tabs = null
    mockFetchUserInfo.mockResolvedValue({
      id: 42,
      username: "alice",
      access_token: "api-token",
    })

    const result = await autoDetectSmartProduction(
      "https://site.example.invalid",
    )
    expect(result.success).toBe(true)
    expect(result.data?.user).toEqual({ id: "42", username: "alice" })
    expect(result.data?.rawUser).toEqual({
      id: 42,
      username: "alice",
      access_token: "api-token",
    })
    expect(result.data?.accessToken).toBe("api-token")
  })

  it("does not invent a username when the browser payload has no string username", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 7, active: true, url: "https://site.example.invalid" },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValue({
      userId: "account-42",
      user: { id: 42, username: 123, email: "alice@example.invalid" },
      siteTypeHint: SITE_TYPES.NEW_API,
    })

    const result = await autoDetectSmartProduction(
      "https://site.example.invalid",
    )
    expect(result.success).toBe(true)
    expect(result.data?.user).toEqual({ id: "account-42" })
    expect(result.data?.rawUser).toHaveProperty(
      "email",
      "alice@example.invalid",
    )
  })

  it("keeps the matched-tab recovery order and reload hint when every source fails", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 7, active: true, url: "https://site.example.invalid" },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementation(async (options) => {
      options.onError?.(new Error("no receiver"))
      return null
    })
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockFetchUserInfo.mockResolvedValue(null)
    const diagnostics = createAccountDetectionDiagnostics()
    const record = vi.spyOn(diagnostics, "record")

    const result = await autoDetectSmartProduction(
      "https://site.example.invalid",
      testExecution,
      diagnostics,
    )

    expect(result.errorCode).toBe(
      AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE,
    )
    expect(
      record.mock.calls
        .filter(([event]) => event === "strategy_finished")
        .map(([, details]) => details?.strategy),
    ).toEqual([
      AUTO_DETECT_STRATEGIES.CurrentTab,
      AUTO_DETECT_STRATEGIES.BackgroundTempContext,
      AUTO_DETECT_STRATEGIES.BackgroundTempContext,
      AUTO_DETECT_STRATEGIES.DirectApi,
    ])
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledOnce()
  })

  it("preserves a specific API failure instead of replacing it with the current-tab reload hint", async () => {
    browserAny.runtime = null
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 7, active: true, url: "https://site.example.invalid" },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementation(async (options) => {
      options.onError?.(new Error("no receiver"))
      return null
    })
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockFetchUserInfo.mockResolvedValue(null)
    mockGetAccountSiteType
      .mockResolvedValueOnce(SITE_TYPES.NEW_API)
      .mockResolvedValueOnce(SITE_TYPES.NEW_API)
      .mockRejectedValueOnce(new Error("specific classification failure"))

    await expect(
      autoDetectSmart("https://site.example.invalid", testExecution),
    ).resolves.toMatchObject({
      success: false,
      error: "specific classification failure",
      errorCode: AUTO_DETECT_ERROR_CODES.SITE_TYPE_DETECTION_FAILED,
      autoDetectContext: { strategy: AUTO_DETECT_STRATEGIES.DirectApi },
    })
  })

  it("carries one diagnostic ID from the current tab to a temp-context fallback", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 7, active: true, url: "https://site.example.invalid" },
    ])
    mockFetchUserInfo.mockResolvedValue(null)
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: { userId: "2", user: { id: 2 } },
    })
    const diagnostics = createAccountDetectionDiagnostics({
      requestId: "detect-chain",
    })
    const record = vi.spyOn(diagnostics, "record")
    const result = await autoDetectSmartProduction(
      "https://site.example.invalid",
      testExecution,
      diagnostics,
    )
    expect(result.success).toBe(true)
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith(
      expect.objectContaining({ diagnostics }),
    )
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({
          params: expect.objectContaining({ diagnosticId: "detect-chain" }),
        }),
      }),
    )
    expect(record).toHaveBeenCalledWith(
      "strategy_finished",
      expect.objectContaining({
        strategy: AUTO_DETECT_STRATEGIES.CurrentTab,
        success: false,
      }),
    )
  })

  it.each([false, true])(
    "preserves background detection metadata with a matched tab: %s",
    async (matched) => {
      if (matched) {
        mockGetActiveOrAllTabs.mockResolvedValue([
          {
            id: 7,
            active: true,
            url: "https://site.example.invalid/dashboard",
            incognito: true,
            cookieStoreId: "firefox-container-1",
          },
        ])
      }
      mockFetchUserInfo.mockResolvedValue(null)
      mockSendRuntimeMessage.mockResolvedValue({
        success: true,
        data: { userId: "2", user: { id: 2 } },
      })
      const diagnostics = {
        requestId: "detect-background",
        record: vi.fn(),
        finish: vi.fn(),
      }

      const result = await autoDetectSmartProduction(
        "https://site.example.invalid/console",
        testExecution,
        diagnostics,
      )

      expect(result.success).toBe(true)
      expect(result.autoDetectContext).toMatchObject({
        strategy: AUTO_DETECT_STRATEGIES.BackgroundTempContext,
        siteType: SITE_TYPES.NEW_API,
        currentTabMatched: matched,
        incognitoContextUsed: matched,
        fetchContextKind: matched
          ? AUTO_DETECT_FETCH_CONTEXT_KINDS.CurrentTab
          : AUTO_DETECT_FETCH_CONTEXT_KINDS.None,
      })
      expect(diagnostics.record).toHaveBeenCalledWith("strategy_started", {
        strategy: AUTO_DETECT_STRATEGIES.BackgroundTempContext,
        ...(matched ? { currentTabMatched: true } : {}),
      })
      expect(diagnostics.finish).not.toHaveBeenCalled()
      if (matched) {
        expect(result.data?.fetchContext).toMatchObject({
          tabId: 7,
          incognito: true,
          cookieStoreId: "firefox-container-1",
        })
        expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            task: expect.objectContaining({
              params: expect.objectContaining({
                diagnosticId: diagnostics.requestId,
                useIncognito: true,
                cookieStoreId: "firefox-container-1",
              }),
            }),
          }),
        )
      }
    },
  )

  it.each(["MV3 service worker", "Firefox MV2 background page"])(
    "routes background session detection directly through the coordinator in a %s",
    async () => {
      mockIsExtensionBackground.mockReturnValue(true)
      mockExecuteProtectionBypassTask.mockImplementationOnce(
        async (_request, sender, sendResponse) => {
          expect(sender).toBeUndefined()
          sendResponse({
            success: true,
            data: {
              siteType: SITE_TYPES.NEW_API,
              userId: "21",
              user: { id: 21, username: "background-user" },
            },
          })
        },
      )

      const result = await autoDetectSmart(
        "https://unknown.example.invalid/account",
        testExecution,
      )

      expect(result).toMatchObject({
        success: true,
        data: {
          siteType: SITE_TYPES.NEW_API,
          userId: "21",
        },
      })
      expect(mockExecuteProtectionBypassTask).toHaveBeenCalledWith(
        expect.objectContaining({
          task: {
            kind: "session_read",
            params: expect.objectContaining({
              siteType: SITE_TYPES.NEW_API,
              url: "https://unknown.example.invalid/account",
            }),
          },
        }),
        undefined,
        expect.any(Function),
      )
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    },
  )

  it("uses runtime messaging for non-background session detection", async () => {
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: true,
      data: {
        siteType: SITE_TYPES.NEW_API,
        userId: "22",
        user: { id: 22, username: "popup-user" },
      },
    })

    const result = await autoDetectSmart(
      "https://unknown.example.invalid/account",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.ProtectionBypassExecuteTask,
        task: {
          kind: "session_read",
          params: expect.objectContaining({ siteType: SITE_TYPES.NEW_API }),
        },
      }),
    )
    expect(mockExecuteProtectionBypassTask).not.toHaveBeenCalled()
  })

  afterEach(() => {
    vi.useRealTimers()
    if (originalWindow === undefined) {
      delete (globalThis as any).window
    } else {
      ;(globalThis as any).window = originalWindow
    }
    browserAny.runtime = originalRuntime
    browserAny.tabs = originalTabs
    browserAny.scripting = originalScripting
  })

  it("uses the active tab content-script flow when the current tab matches the target origin", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 1,
        active: true,
        url: "https://example.invalid/dashboard",
      },
    ])
    mockGetActiveTabs.mockResolvedValue([{ id: 1 }])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      siteTypeHint: SITE_TYPES.NEW_API,
      userId: "12",
      user: { id: 12, username: "alice" },
      accessToken: "current-tab-token",
      transientAuth: {
        kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
        token: "placeholder-current-tab-token",
        expiresAt: 2_000_000_000,
        sessionId: "placeholder-current-tab-session",
        origin: "https://example.invalid",
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 1,
        origin: "https://example.invalid",
      },
    })

    const result = await autoDetectSmart(
      "https://example.invalid/api/user/self",
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "12",
        user: { id: "12", username: "alice" },
        siteType: SITE_TYPES.NEW_API,
        accessToken: "current-tab-token",
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "placeholder-current-tab-token",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-current-tab-session",
          origin: "https://example.invalid",
        },
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 1,
          origin: "https://example.invalid",
        },
      },
    })
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it.each(["empty", "failed"])(
    "does not read another tab when the active browser context is %s",
    async (queryResult) => {
      if (queryResult === "failed")
        mockGetActiveOrAllTabs.mockRejectedValue(new Error("tabs unavailable"))
      else mockGetActiveOrAllTabs.mockResolvedValue([])
      browserAny.tabs.query.mockResolvedValue([
        { id: 20, url: "https://example.invalid", incognito: false },
      ])
      browserAny.tabs.sendMessage.mockResolvedValue({
        success: true,
        data: { userId: "12", siteTypeHint: SITE_TYPES.NEW_API },
      })
      mockFetchUserInfo.mockResolvedValue(null)
      const result = await autoDetectSmart(
        "https://example.invalid",
        testExecution,
      )
      expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
      expect(result.autoDetectContext?.strategy).not.toBe(
        AUTO_DETECT_STRATEGIES.ExistingTab,
      )
    },
  )

  it("skips passive classification without eligible tabs and preserves bypass classification for fallback", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([
      { id: 20, url: "https://example.invalid", incognito: true },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: { userId: "88" },
    })
    const result = await autoDetectSmart(
      "https://example.invalid",
      testExecution,
    )
    expect(result.success).toBe(true)
    expect(mockGetAccountSiteType).not.toHaveBeenCalledWith(
      "https://example.invalid",
      undefined,
      undefined,
      { deferNewApi: expect.any(Function) },
    )
    expect(mockGetAccountSiteType).toHaveBeenCalledWith(
      "https://example.invalid",
      testExecution,
      undefined,
    )
    expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it.each(["direct", "unknown", "reject"])(
    "reads the logged-in site tab after %s classification while keeping temporary pages optional",
    async (classification) => {
      mockGetAccountSiteType.mockImplementation(async (_url, execution) =>
        execution === testExecution || classification === "direct"
          ? SITE_TYPES.NEW_API
          : classification === "reject"
            ? Promise.reject(new Error("Protected site classification blocked"))
            : SITE_TYPES.UNKNOWN,
      )
      mockGetActiveOrAllTabs.mockResolvedValue([
        { id: 10, active: true, url: "chrome-extension://test/options.html" },
      ])
      browserAny.tabs.query.mockResolvedValue([
        { id: 10, active: true, url: "chrome-extension://test/options.html" },
        { id: 20, active: false, url: "https://example.invalid/dashboard" },
      ])
      browserAny.tabs.sendMessage.mockResolvedValue({
        success: true,
        data: {
          userId: "12",
          user: { id: 12, username: "alice" },
        },
      })
      mockFetchUserInfo.mockResolvedValue(null)

      const result = await autoDetectSmart(
        "https://example.invalid",
        testExecution,
      )

      expect(result).toMatchObject({
        success: true,
        data: {
          userId: "12",
          fetchContext: {
            kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
            tabId: 20,
            origin: "https://example.invalid",
          },
        },
        autoDetectContext: {
          strategy: AUTO_DETECT_STRATEGIES.ExistingTab,
          currentTabMatched: false,
        },
      })
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
      expect(mockGetAccountSiteType).toHaveBeenCalledTimes(
        classification === "direct" ? 1 : 2,
      )
      expect(mockGetAccountSiteType).toHaveBeenNthCalledWith(
        1,
        "https://example.invalid",
        undefined,
        undefined,
        { deferNewApi: expect.any(Function) },
      )
      if (classification !== "direct") {
        expect(mockGetAccountSiteType).toHaveBeenNthCalledWith(
          2,
          "https://example.invalid",
          testExecution,
          undefined,
          { priorNewApiSignature: false },
        )
      }
    },
  )

  it.each([
    {
      name: "valid credentials",
      auth: { refreshToken: "refresh", tokenExpiresAt: 123 },
      expectedAuth: { refreshToken: "refresh", tokenExpiresAt: 123 },
      accessToken: "access",
      expectedAccessToken: "access",
    },
    {
      name: "whitespace and non-finite expiry",
      auth: { refreshToken: " refresh ", tokenExpiresAt: Infinity },
      expectedAuth: { refreshToken: "refresh" },
      accessToken: " access ",
      expectedAccessToken: "access",
    },
    {
      name: "unusable credentials",
      auth: { refreshToken: " " },
      expectedAuth: undefined,
      accessToken: " ",
      expectedAccessToken: undefined,
    },
  ])(
    "normalizes temp-session $name through the shared session contract",
    async ({ auth, expectedAuth, accessToken, expectedAccessToken }) => {
      mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.SUB2API)
      mockSendRuntimeMessage.mockResolvedValue({
        success: true,
        data: {
          userId: 42,
          user: { id: 42, username: "temp-user" },
          accessToken,
          sub2apiAuth: auth,
        },
      })
      const fetchContext = {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        incognito: true,
        cookieStoreId: "container-1",
      } as const
      const result = await autoDetectViaBackground({
        url: "https://example.invalid",
        fetchContext,
        protectionBypassExecution: testExecution,
      })
      expect(result.success).toBe(true)
      expect(result.data).toMatchObject({
        userId: "42",
        user: { id: "42", username: "temp-user" },
        siteType: SITE_TYPES.SUB2API,
        fetchContext,
      })
      expect(result.data?.accessToken).toBe(expectedAccessToken)
      expect(result.data?.sub2apiAuth).toEqual(expectedAuth)
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
      expect(mockSendRuntimeMessage).toHaveBeenCalledOnce()
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          task: expect.objectContaining({
            params: expect.objectContaining({
              useIncognito: true,
              cookieStoreId: "container-1",
            }),
          }),
        }),
      )
    },
  )

  it.each(["invalid-session", "worker-rejection"])(
    "recovers background session %s through the API without accepting invalid identity",
    async (kind) => {
      mockIsExtensionBackground.mockReturnValue(true)
      mockExecuteProtectionBypassTask.mockImplementation(
        async (_request, _sender, respond) => {
          if (kind === "worker-rejection")
            throw new Error("Session worker unavailable")
          respond({
            success: true,
            data: {
              userId: " ",
              user: { id: " ", username: "invalid-session" },
            },
          })
        },
      )
      const diagnostics = createAccountDetectionDiagnostics({
        requestId: "fallback-session",
      })
      const record = vi.spyOn(diagnostics, "record")
      const result = await autoDetectSmartProduction(
        "https://example.invalid",
        testExecution,
        diagnostics,
      )
      expect(result).toMatchObject({
        success: true,
        data: { userId: "1", user: { username: "tester" } },
      })
      expect(mockFetchUserInfo).toHaveBeenCalledOnce()
      expect(record).toHaveBeenCalledWith(
        kind === "worker-rejection" ? "source_fallback" : "session_invalid",
        expect.objectContaining({
          reason: kind === "worker-rejection" ? "exception" : "user_id_missing",
        }),
      )
    },
  )

  it.each([
    { incognito: false, cookieStoreId: undefined },
    { incognito: true, cookieStoreId: undefined },
    { incognito: false, cookieStoreId: "container-1" },
  ])(
    "keeps existing-tab detection within the Options browser context %j",
    async (browserContext) => {
      const optionsTab = {
        id: 10,
        active: true,
        url: "chrome-extension://test/options.html",
        ...browserContext,
      }
      mockGetActiveOrAllTabs.mockResolvedValue([optionsTab])
      browserAny.tabs.query.mockResolvedValue([
        optionsTab,
        {
          id: 21,
          url: "https://example.invalid/dashboard",
          incognito: !browserContext.incognito,
        },
        {
          id: 22,
          url: "https://other.example.invalid/dashboard",
          ...browserContext,
        },
        ...(browserContext.cookieStoreId
          ? [
              {
                id: 23,
                url: "https://example.invalid",
                cookieStoreId: "container-2",
              },
            ]
          : []),
        { id: 20, url: "https://example.invalid/dashboard", ...browserContext },
      ])
      browserAny.tabs.sendMessage.mockResolvedValue({
        success: true,
        data: { userId: "12", siteTypeHint: SITE_TYPES.NEW_API },
      })

      const result = await autoDetectSmart(
        "https://example.invalid",
        testExecution,
      )

      expect(result).toMatchObject({
        success: true,
        data: {
          userId: "12",
          fetchContext: {
            tabId: 20,
            ...(browserContext.incognito ? { incognito: true } : {}),
            ...(browserContext.cookieStoreId
              ? { cookieStoreId: browserContext.cookieStoreId }
              : {}),
          },
        },
      })
      expect(browserAny.tabs.sendMessage).toHaveBeenCalledTimes(1)
      expect(browserAny.tabs.sendMessage).toHaveBeenCalledWith(
        20,
        expect.anything(),
      )
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
      expect(mockGetAccountSiteType).toHaveBeenCalledWith(
        "https://example.invalid",
        undefined,
        undefined,
        { deferNewApi: expect.any(Function) },
      )
    },
  )

  it("keeps background fallback when an existing site tab has no usable session", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([
      { id: 20, url: "https://example.invalid/dashboard" },
    ])
    browserAny.tabs.sendMessage.mockResolvedValue({ success: false })
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: { userId: "88", user: { id: 88, username: "background-user" } },
    })

    const result = await autoDetectSmart(
      "https://example.invalid",
      testExecution,
    )

    expect(result).toMatchObject({
      success: true,
      data: { userId: "88" },
      autoDetectContext: {
        strategy: AUTO_DETECT_STRATEGIES.BackgroundTempContext,
      },
    })
    expect(mockSendRuntimeMessage).toHaveBeenCalled()
  })

  it("records an existing-tab classification failure and recovers through background detection", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([
      { id: 20, url: "https://example.invalid/dashboard" },
    ])
    mockGetAccountSiteType
      .mockRejectedValueOnce(new Error("passive probe failed"))
      .mockRejectedValueOnce(new Error("passive probe failed"))
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: { userId: "88", siteTypeHint: SITE_TYPES.NEW_API },
    })
    const diagnostics = createAccountDetectionDiagnostics({
      requestId: "existing-tab-failure",
    })
    const record = vi.spyOn(diagnostics, "record")
    const result = await autoDetectSmartProduction(
      "https://example.invalid",
      testExecution,
      diagnostics,
    )
    expect(result).toMatchObject({
      success: true,
      data: { userId: "88" },
      autoDetectContext: {
        strategy: AUTO_DETECT_STRATEGIES.BackgroundTempContext,
      },
    })
    expect(record).toHaveBeenCalledWith(
      "source_failed",
      expect.objectContaining({
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        error: "passive probe failed",
      }),
    )
    expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it("uses direct evidence immediately without browser recovery authority", async () => {
    const url = "https://example.invalid"
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([{ id: 20, url }])
    browserAny.tabs.sendMessage.mockResolvedValue({
      success: true,
      data: { userId: "12" },
    })
    const result = await autoDetectSmartProduction(url)
    expect(result.data).toMatchObject({
      userId: "12",
      siteType: SITE_TYPES.NEW_API,
    })
    expect(mockGetAccountSiteType).toHaveBeenCalledExactlyOnceWith(
      url,
      undefined,
      undefined,
      undefined,
    )
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
  })

  it.each(["specific", "failed", "superseded"])(
    "keeps direct New API evidence for an existing tab when browser classification is %s",
    async (retry) => {
      const url = "https://example.invalid"
      let current = true
      mockGetActiveOrAllTabs.mockResolvedValue([
        { id: 10, active: true, url: "chrome-extension://test/options.html" },
      ])
      browserAny.tabs.query.mockResolvedValue([{ id: 20, url }])
      browserAny.tabs.sendMessage.mockResolvedValue({
        success: true,
        data: { userId: "12" },
      })
      mockGetAccountSiteType
        .mockImplementationOnce(
          async (_url, _execution, _isCurrent, recovery) => {
            recovery.deferNewApi()
            return SITE_TYPES.UNKNOWN
          },
        )
        .mockImplementationOnce(async () => {
          if (retry === "superseded") current = false
          if (retry === "failed" || !current) throw new Error("retry failed")
          return SITE_TYPES.VELOERA
        })
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(mockGetAccountSiteType).toHaveBeenCalledTimes(2)
      expect(mockGetAccountSiteType.mock.lastCall?.[3]).toEqual({
        priorNewApiSignature: true,
      })
      if (retry === "superseded") {
        expect(result.success).toBe(false)
        expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
      } else {
        expect(result.data).toMatchObject({
          userId: "12",
          siteType:
            retry === "specific" ? SITE_TYPES.VELOERA : SITE_TYPES.NEW_API,
        })
        expect(result.autoDetectContext?.strategy).toBe(
          AUTO_DETECT_STRATEGIES.ExistingTab,
        )
      }
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.UNKNOWN])(
    "uses bypass-aware classification for an existing session without a recognized site type: %s",
    async (classifiedType) => {
      mockGetActiveOrAllTabs.mockResolvedValue([
        { id: 10, active: true, url: "chrome-extension://test/options.html" },
      ])
      browserAny.tabs.query.mockResolvedValue([
        { id: 20, url: "https://example.invalid/dashboard" },
      ])
      browserAny.tabs.sendMessage.mockResolvedValue({
        success: true,
        data: { userId: "12" },
      })
      mockGetAccountSiteType.mockImplementation(async (_url, execution) =>
        execution ? classifiedType : SITE_TYPES.UNKNOWN,
      )
      mockSendRuntimeMessage.mockResolvedValue({
        success: true,
        data: { userId: "88", siteTypeHint: SITE_TYPES.NEW_API },
      })
      const result = await autoDetectSmart(
        "https://example.invalid",
        testExecution,
      )
      expect(result).toMatchObject({
        success: true,
        data: {
          siteType: SITE_TYPES.NEW_API,
          userId: classifiedType === SITE_TYPES.UNKNOWN ? "88" : "12",
        },
        autoDetectContext: {
          strategy:
            classifiedType === SITE_TYPES.UNKNOWN
              ? AUTO_DETECT_STRATEGIES.BackgroundTempContext
              : AUTO_DETECT_STRATEGIES.ExistingTab,
        },
      })
      expect(mockGetAccountSiteType).toHaveBeenCalledWith(
        "https://example.invalid",
        testExecution,
        undefined,
        { priorNewApiSignature: false },
      )
    },
  )

  it("does not read an incognito site's account from regular Options", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([
      { id: 20, url: "https://example.invalid/dashboard", incognito: true },
    ])
    mockFetchUserInfo.mockResolvedValue(null)

    const result = await autoDetectSmart(
      "https://example.invalid",
      testExecution,
    )

    expect(result.success).toBe(false)
    expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
    expect(mockSendRuntimeMessage).toHaveBeenCalled()
  })

  it("returns a current-tab fetch context when current-tab detection succeeds", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 101,
        active: true,
        url: "https://example.com/dashboard",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      userId: "12",
      user: { id: 12, username: "alice" },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
        origin: "https://example.com",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "12",
        user: { id: "12", username: "alice" },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 101,
          origin: "https://example.com",
          incognito: true,
          cookieStoreId: "1-incognito",
        },
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith({
      diagnostics: expect.objectContaining({ requestId: expect.any(String) }),
      tabId: 101,
      baseUrl: "https://example.com/console",
      expectedOrigin: "https://example.com",
      siteType: SITE_TYPES.NEW_API,
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
        origin: "https://example.com",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
      onError: expect.any(Function),
    })
    expect(mockGetActiveTabs).not.toHaveBeenCalled()
  })

  it("carries onboarding execution through current-tab session reads", async () => {
    const protectionBypassExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
    )
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 101,
        active: true,
        url: "https://example.com/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      userId: "12",
      user: { id: 12, username: "alice" },
    })

    await autoDetectSmart(
      "https://example.com/console",
      protectionBypassExecution,
    )

    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith(
      expect.objectContaining({ protectionBypassExecution }),
    )
  })

  it("carries onboarding execution through background auto-detect messages", async () => {
    const protectionBypassExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
    )
    mockGetActiveOrAllTabs.mockResolvedValue([])
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: true,
      data: {
        userId: "12",
        user: { id: 12, username: "alice" },
      },
    })

    await autoDetectSmart(
      "https://example.com/console",
      protectionBypassExecution,
    )

    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.ProtectionBypassExecuteTask,
        execution: protectionBypassExecution,
        task: {
          kind: "session_read",
          params: expect.not.objectContaining({ protectionBypassExecution }),
        },
      }),
    )
  })

  it("detects a white-label modern New API through a temp page after an existing tab cannot receive messages", async () => {
    vi.useFakeTimers()
    const baseUrl = "https://white-label.example.invalid"
    const transientAuth = {
      kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
      token: "placeholder-dashboard-token",
      expiresAt: 2_000_000_000,
      sessionId: "placeholder-session",
      origin: baseUrl,
    }
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.UNKNOWN)
    browserAny.tabs.query.mockResolvedValue([
      { id: 101, active: false, url: `${baseUrl}/console` },
    ])
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 10, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.sendMessage.mockRejectedValue(
      new Error(
        "Could not establish connection. Receiving end does not exist.",
      ),
    )
    mockHasCookiesForUrl.mockResolvedValue(false)
    mockFetchUserInfo.mockRejectedValue(
      new Error("Unauthorized, invalid access token"),
    )
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: true,
      data: {
        userId: "1",
        user: { id: 1, username: "test-user" },
        siteTypeHint: SITE_TYPES.NEW_API,
        transientAuth,
      },
    })

    const detection = autoDetectSmart(baseUrl, testExecution)
    await vi.runAllTimersAsync()
    const result = await detection

    expect(result).toMatchObject({
      success: true,
      data: { userId: "1", siteType: SITE_TYPES.NEW_API, transientAuth },
    })
    expect(browserAny.tabs.sendMessage).toHaveBeenCalledWith(
      101,
      expect.objectContaining({
        action: RuntimeActionIds.ContentGetUserFromLocalStorage,
      }),
    )
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: testExecution,
        task: {
          kind: "session_read",
          params: expect.objectContaining({
            url: baseUrl,
            siteType: SITE_TYPES.UNKNOWN,
            allowSessionProbe: true,
          }),
        },
      }),
    )
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
    expect(mockHasCookiesForUrl).not.toHaveBeenCalled()
  })

  it.each([
    [SITE_TYPES.NEW_API, "https://other.example.invalid"],
    [SITE_TYPES.SUB2API, "https://white-label.example.invalid"],
    [SITE_TYPES.UNKNOWN, "https://white-label.example.invalid"],
  ])(
    "rejects temp-page New API auth with incompatible site hint %s or origin %s",
    async (hint, origin) => {
      mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.UNKNOWN)
      mockSendRuntimeMessage.mockResolvedValueOnce({
        success: true,
        data: {
          userId: "1",
          siteTypeHint: hint,
          transientAuth: {
            kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
            token: "placeholder-token",
            expiresAt: 2_000_000_000,
            sessionId: "placeholder-session",
            origin,
          },
        },
      })
      const result = await autoDetectSmart(
        "https://white-label.example.invalid",
        testExecution,
      )
      expect(result.data).not.toHaveProperty("transientAuth")
    },
  )

  it("returns privacy-safe current-tab metadata when current-tab detection succeeds", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 101,
        active: true,
        url: "https://example.com/dashboard",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      userId: "12",
      user: { id: 12, username: "alice" },
      transientAuth: {
        kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
        token: "placeholder-private-token",
        expiresAt: 2_000_000_000,
        sessionId: "placeholder-private-session",
        origin: "https://example.com",
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
        origin: "https://example.com",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.autoDetectContext).toEqual({
      strategy: AUTO_DETECT_STRATEGIES.CurrentTab,
      fetchContextKind: AUTO_DETECT_FETCH_CONTEXT_KINDS.CurrentTab,
      incognitoContextUsed: true,
      currentTabMatched: true,
      siteType: SITE_TYPES.NEW_API,
    })
    expect(JSON.stringify(result.autoDetectContext)).not.toContain(
      "placeholder-private-token",
    )
    expect(JSON.stringify(result.autoDetectContext)).not.toContain(
      "placeholder-private-session",
    )
    expect(result.autoDetectContext).not.toHaveProperty("transientAuth")
  })

  it("keeps incognito current-tab context on API fallback when content user data is missing", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 102,
        active: true,
        url: "https://example.com/dashboard",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockFetchUserInfo.mockResolvedValue({
      id: 13,
      username: "api-incognito-user",
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "13",
        user: { id: "13", username: "api-incognito-user" },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 102,
          origin: "https://example.com",
          incognito: true,
          cookieStoreId: "1-incognito",
        },
      },
    })
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith(SITE_TYPES.NEW_API)
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      baseUrl: "https://example.com/console",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 102,
        origin: "https://example.com",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
      protectionBypassExecution: testExecution,
    })
  })

  it("uses the browser-session reader for current-tab auto-detect before API fallback", async () => {
    mockGetAccountSiteType.mockResolvedValueOnce(SITE_TYPES.SUB2API)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 201,
        active: true,
        url: "https://sub2.example.com/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.SUB2API,
      siteTypeHint: SITE_TYPES.SUB2API,
      userId: "42",
      user: { username: "tab-user" },
      accessToken: "jwt-from-tab",
      sub2apiAuth: { refreshToken: "refresh-from-tab" },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 201,
        origin: "https://sub2.example.com",
      },
    })

    const result = await autoDetectSmart("https://sub2.example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "42",
        user: { username: "tab-user" },
        siteType: SITE_TYPES.SUB2API,
        accessToken: "jwt-from-tab",
        sub2apiAuth: { refreshToken: "refresh-from-tab" },
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith({
      diagnostics: expect.objectContaining({ requestId: expect.any(String) }),
      tabId: 201,
      baseUrl: "https://sub2.example.com/console",
      expectedOrigin: "https://sub2.example.com",
      siteType: SITE_TYPES.SUB2API,
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 201,
        origin: "https://sub2.example.com",
      },
      onError: expect.any(Function),
    })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("preserves the complete Kimi browser session during current-tab auto-detect", async () => {
    mockGetAccountSiteType.mockResolvedValueOnce(SITE_TYPES.KIMI_GLOBAL)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 201,
        active: true,
        url: "https://platform.kimi.ai/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.KIMI_GLOBAL,
      siteTypeHint: SITE_TYPES.KIMI_GLOBAL,
      userId: "42",
      user: { username: "tab-user" },
      accessToken: "jwt-from-tab",
      kimiOpenPlatformAuth: {
        refreshToken: "refresh-from-tab",
        organizationId: "org",
        tokenExpiresAt: 123,
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 201,
        origin: "https://platform.kimi.ai",
      },
    })

    const result = await autoDetectSmart("https://platform.kimi.ai/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "42",
        user: { username: "tab-user" },
        siteType: SITE_TYPES.KIMI_GLOBAL,
        accessToken: "jwt-from-tab",
        kimiOpenPlatformAuth: {
          refreshToken: "refresh-from-tab",
          organizationId: "org",
          tokenExpiresAt: 123,
        },
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith({
      diagnostics: expect.objectContaining({ requestId: expect.any(String) }),
      tabId: 201,
      baseUrl: "https://platform.kimi.ai/console",
      expectedOrigin: "https://platform.kimi.ai",
      siteType: SITE_TYPES.KIMI_GLOBAL,
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 201,
        origin: "https://platform.kimi.ai",
      },
      onError: expect.any(Function),
    })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("enables the modern New API probe only for unknown current-tab sites", async () => {
    mockGetAccountSiteType.mockResolvedValueOnce(SITE_TYPES.UNKNOWN)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 301,
        active: true,
        url: "https://white-label.example.invalid/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      siteTypeHint: SITE_TYPES.NEW_API,
      userId: "43",
      user: { username: "modern-user" },
      accessToken: "modern-jwt",
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 301,
        origin: "https://white-label.example.invalid",
      },
    })

    const result = await autoDetectSmart(
      "https://white-label.example.invalid/console",
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        siteType: SITE_TYPES.NEW_API,
        userId: "43",
        accessToken: "modern-jwt",
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith(
      expect.objectContaining({
        tabId: 301,
        siteType: SITE_TYPES.UNKNOWN,
        expectedOrigin: "https://white-label.example.invalid",
        allowSessionProbe: true,
      }),
    )
  })

  it("does not report Sub2API API fallback success from cookie-auth user-info calls", async () => {
    mockGetAccountSiteType.mockResolvedValueOnce(SITE_TYPES.SUB2API)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 201,
        active: true,
        url: "https://sub2.example.com/dashboard",
      },
    ])
    mockFetchUserInfo.mockRejectedValue(
      new Error("messages:sub2api.loginRequired"),
    )

    const result = await autoDetectSmart("https://sub2.example.com/console")

    expect(result.success).toBe(false)
    expect(result.data).toBeUndefined()
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith(SITE_TYPES.SUB2API)
    expect(mockFetchUserInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: {
          authType: AuthTypeEnum.Cookie,
        },
      }),
    )
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://sub2.example.com/console",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 201,
        origin: "https://sub2.example.com",
      },
    })
  })

  it("falls back when the detected site type has no account bootstrap capability", async () => {
    browserAny.runtime = null
    mockgetSiteTypeCapabilities.mockReturnValue({})
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 1,
        active: true,
        url: "https://example.com/home",
      },
    ])

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.success).toBe(false)
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith(SITE_TYPES.NEW_API)
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("keeps current-tab context when content script fails with a non-receiver error and API fallback succeeds", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 107,
        active: true,
        url: "https://example.com/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
      async (options) => {
        options.onError?.(new Error("content storage failed"))
        return null
      },
    )
    mockIsMessageReceiverUnavailableError.mockReturnValue(false)
    mockFetchUserInfo.mockResolvedValueOnce({
      id: 18,
      username: "api-after-content-error",
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "18",
      user: { id: "18", username: "api-after-content-error" },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 107,
        origin: "https://example.com",
      },
    })
  })

  it("falls back when current-tab error classification throws", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 108,
        active: true,
        url: "https://example.com/dashboard",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
      async (options) => {
        options.onError?.(new Error("content storage failed"))
        return null
      },
    )
    mockIsMessageReceiverUnavailableError.mockImplementationOnce(() => {
      throw new Error("classifier failed")
    })
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: true,
      data: {
        userId: "19",
        user: { id: 19, username: "background-after-classifier-error" },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "19",
      user: { id: "19", username: "background-after-classifier-error" },
    })
    expect(mockSendRuntimeMessage).toHaveBeenCalledTimes(1)
  })

  it("falls back when site type resolution fails after current-tab data is found", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 106,
        active: true,
        url: "https://example.com/dashboard",
      },
    ])
    mockGetAccountSiteType
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("site type failed"))
      .mockResolvedValue(SITE_TYPES.NEW_API)
    mockFetchUserInfo.mockResolvedValueOnce({
      id: 17,
      username: "fallback-after-site-type-failure",
    })
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      userId: "16",
      user: { id: 16, username: "content-user" },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 106,
        origin: "https://example.com",
      },
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "17",
        user: {
          id: "17",
          username: "fallback-after-site-type-failure",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 106,
          origin: "https://example.com",
        },
      },
    })
    expect(mockFetchUserInfo).toHaveBeenCalledTimes(1)
  })

  it("uses the matched current tab id instead of re-querying active tabs", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 101,
        active: true,
        url: "https://example.com/dashboard",
      },
    ])
    mockGetActiveTabs.mockResolvedValue([
      {
        id: 202,
        active: true,
        url: "https://other.example.com/home",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.NEW_API,
      userId: "12",
      user: { id: 12, username: "alice" },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
        origin: "https://example.com",
      },
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "12",
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith({
      diagnostics: expect.objectContaining({ requestId: expect.any(String) }),
      tabId: 101,
      baseUrl: "https://example.com/console",
      expectedOrigin: "https://example.com",
      siteType: SITE_TYPES.NEW_API,
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 101,
        origin: "https://example.com",
      },
      onError: expect.any(Function),
    })
    expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalledWith(
      expect.objectContaining({ tabId: 202 }),
    )
    expect(mockGetActiveTabs).not.toHaveBeenCalled()
  })

  it("skips current-tab detection from an AIHubMix console tab and uses the API origin background flow", async () => {
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.AIHUBMIX)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 2,
        active: true,
        url: "https://console.aihubmix.com/statistics",
      },
    ])
    mockGetActiveTabs.mockResolvedValue([{ id: 2 }])
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "7",
        user: { id: 7, username: "aihubmix-user" },
        accessToken: "console-session-token",
        siteTypeHint: SITE_TYPES.AIHUBMIX,
      },
    })

    const result = await autoDetectSmart("https://aihubmix.com", testExecution)

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "7",
        user: { id: "7", username: "aihubmix-user" },
        siteType: SITE_TYPES.AIHUBMIX,
        accessToken: "console-session-token",
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.ProtectionBypassExecuteTask,
      execution: testExecution,
      task: {
        kind: "session_read",
        params: {
          requestId: expect.any(String),
          diagnosticId: expect.any(String),
          siteType: SITE_TYPES.AIHUBMIX,
          url: "https://aihubmix.com",
        },
      },
    })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("captures popup temp-window source once and propagates it through background and API fallback", async () => {
    mockGetCurrentTempWindowRequestSource
      .mockReturnValueOnce(TEMP_WINDOW_REQUEST_SOURCES.Popup)
      .mockReturnValue(TEMP_WINDOW_REQUEST_SOURCES.Background)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 2,
        active: true,
        url: "https://other.example.invalid/statistics",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue(null)

    const result = await autoDetectSmart(
      "https://example.invalid",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.ProtectionBypassExecuteTask,
      execution: testExecution,
      task: {
        kind: "session_read",
        params: {
          requestId: expect.any(String),
          diagnosticId: expect.any(String),
          siteType: SITE_TYPES.NEW_API,
          url: "https://example.invalid",
        },
      },
    })
    expect(mockGetCurrentTempWindowRequestSource).toHaveBeenCalledTimes(1)
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      baseUrl: "https://example.invalid",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
      protectionBypassExecution: testExecution,
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
    })
  })

  it.each([
    ["missing", undefined],
    ["blank", "   "],
  ])(
    "uses API fallback for a successful background result with a %s user id and preserves Popup source",
    async (_label, userId) => {
      mockGetCurrentTempWindowRequestSource
        .mockReturnValueOnce(TEMP_WINDOW_REQUEST_SOURCES.Popup)
        .mockReturnValue(TEMP_WINDOW_REQUEST_SOURCES.Background)
      mockGetActiveOrAllTabs.mockResolvedValue([
        {
          id: 3,
          active: true,
          url: "https://other.example.invalid/statistics",
        },
      ])
      mockSendRuntimeMessage.mockResolvedValueOnce({
        success: true,
        data: {
          userId,
          user: { username: "background-user-without-id" },
        },
      })
      mockFetchUserInfo.mockResolvedValueOnce({
        id: 31,
        username: "api-fallback-user",
      })

      const result = await autoDetectSmart("https://example.invalid")

      expect(result).toMatchObject({
        success: true,
        data: {
          userId: "31",
          user: {
            id: "31",
            username: "api-fallback-user",
          },
          siteType: SITE_TYPES.NEW_API,
        },
      })
      expect(mockGetCurrentTempWindowRequestSource).toHaveBeenCalledTimes(1)
      expect(mockFetchUserInfo).toHaveBeenCalledWith({
        directRequestReason: "caller_managed" as const,
        baseUrl: "https://example.invalid",
        auth: {
          authType: AuthTypeEnum.Cookie,
        },
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      })
    },
  )

  it("uses current-tab detection for AIHubMix when the active tab is the API origin", async () => {
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.AIHUBMIX)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 2,
        active: true,
        url: "https://aihubmix.com/statistics",
      },
    ])
    mockGetActiveTabs.mockResolvedValue([{ id: 2 }])
    mockReadAccountBrowserSessionFromTab.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.AIHUBMIX,
      siteTypeHint: SITE_TYPES.AIHUBMIX,
      userId: "7",
      user: { id: 7, username: "aihubmix-user" },
      accessToken: "main-origin-session-token",
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 2,
        origin: "https://aihubmix.com",
      },
    })

    const result = await autoDetectSmart("https://console.aihubmix.com")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "7",
        user: { id: "7", username: "aihubmix-user" },
        siteType: SITE_TYPES.AIHUBMIX,
        accessToken: "main-origin-session-token",
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 2,
          origin: "https://aihubmix.com",
        },
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledWith({
      diagnostics: expect.objectContaining({ requestId: expect.any(String) }),
      tabId: 2,
      baseUrl: "https://aihubmix.com",
      expectedOrigin: "https://aihubmix.com",
      siteType: SITE_TYPES.AIHUBMIX,
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 2,
        origin: "https://aihubmix.com",
      },
      onError: expect.any(Function),
    })
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("surfaces a current-tab reload hint when the content script is unavailable and direct fallback stays generic", async () => {
    browserAny.runtime = null

    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 1,
        active: true,
        url: "https://example.com/settings",
      },
    ])
    mockGetActiveTabs.mockResolvedValue([{ id: 1 }])
    mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
      async (options) => {
        options.onError?.(new Error("no receiver"))
        return null
      },
    )
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockFetchUserInfo.mockResolvedValue(null)

    const result = await autoDetectSmart("https://example.com/api/user/self")

    expect(result).toMatchObject({
      success: false,
      error: "messages:autodetect.currentTabNeedsReload",
      errorCode: AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE,
    })
  })

  it.each([
    "https://other.example.invalid",
    "https://site.example.invalid",
    "https://site.example.invalid:8443",
  ])(
    "only refreshes the selected origin when the current tab navigates to %s during classification",
    async (destination) => {
      const origin = "https://site.example.invalid:8443"
      const url = `${origin}/console`
      mockGetActiveOrAllTabs.mockResolvedValue([{ id: 7, active: true, url }])
      mockGetAccountSiteType.mockImplementationOnce(async () => {
        vi.stubGlobal("location", new URL("/dashboard", destination))
        return SITE_TYPES.NEW_API
      })
      mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
        readAccountBrowserSessionFromTab,
      )
      browserAny.tabs.sendMessage.mockImplementation(
        (_tabId: number, message: unknown) =>
          new Promise((resolve) =>
            handleGetUserFromLocalStorage(message, resolve),
          ),
      )
      const refresh = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 404 }))
      vi.stubGlobal("fetch", refresh)
      try {
        await autoDetectSmart(url, testExecution)
        expect(browserAny.tabs.sendMessage).toHaveBeenCalledOnce()
        if (destination === origin) {
          expect(refresh).toHaveBeenCalledWith(
            `${origin}/api/user/auth/refresh`,
            expect.objectContaining({ method: "POST", credentials: "include" }),
          )
        } else {
          expect(refresh).not.toHaveBeenCalled()
          expect(mockFetchUserInfo).toHaveBeenCalledWith(
            expect.objectContaining({
              baseUrl: url,
              fetchContext: expect.objectContaining({ origin, tabId: 7 }),
            }),
          )
        }
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it("recovers an old current tab on explicit detection without refreshing the page", async () => {
    const url = "https://site.example.invalid"
    mockGetActiveOrAllTabs.mockResolvedValue([{ id: 7, active: true, url }])
    browserAny.tabs.get = vi.fn().mockResolvedValue({ id: 7, url })
    browserAny.runtime = {
      ...originalRuntime,
      getManifest: () => ({
        content_scripts: [
          { matches: ["<all_urls>"], js: ["content-scripts/content.js"] },
        ],
      }),
    }
    browserAny.scripting = {
      executeScript: vi.fn().mockResolvedValue([{ frameId: 0 }]),
    }
    mockFetchUserInfo.mockResolvedValue(null)
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockReadAccountBrowserSessionFromTab
      .mockImplementationOnce(async (options) => {
        options.onError?.(
          new Error(
            "Could not establish connection. Receiving end does not exist.",
          ),
        )
        return null
      })
      .mockResolvedValueOnce({
        userId: "42",
        user: { username: "Recovered User" },
        siteTypeHint: SITE_TYPES.NEW_API,
      })

    await expect(autoDetectSmart(url, testExecution)).resolves.toMatchObject({
      success: true,
      data: { userId: "42", user: { username: "Recovered User" } },
      autoDetectContext: { strategy: AUTO_DETECT_STRATEGIES.CurrentTab },
    })
    expect(browserAny.scripting.executeScript).toHaveBeenCalledExactlyOnceWith({
      target: { tabId: 7 },
      files: ["content-scripts/content.js"],
    })
    expect(mockReadAccountBrowserSessionFromTab).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ expectedOrigin: new URL(url).origin }),
    )
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
  })

  it.each([
    "navigated",
    "permission-denied",
    "receiver-still-missing",
    "receiver-attaches-late",
    "signed-out",
    "passive",
  ])(
    "keeps current-tab recovery bounded and preserves the actual failure: %s",
    async (scenario) => {
      const url = "https://site.example.invalid"
      mockGetActiveOrAllTabs.mockResolvedValue([{ id: 7, active: true, url }])
      browserAny.tabs.get = vi.fn().mockResolvedValue({
        id: 7,
        url: scenario === "navigated" ? "https://other.example.invalid" : url,
      })
      browserAny.runtime = {
        ...originalRuntime,
        getManifest: () => ({
          content_scripts: [
            { matches: ["<all_urls>"], js: ["content-scripts/content.js"] },
          ],
        }),
      }
      const executeScript = vi.fn().mockResolvedValue([{ frameId: 0 }])
      if (scenario === "permission-denied")
        executeScript.mockRejectedValue(new Error("Cannot access this page"))
      browserAny.scripting = { executeScript }
      mockFetchUserInfo.mockResolvedValue(null)
      mockIsMessageReceiverUnavailableError.mockReturnValue(true)
      mockReadAccountBrowserSessionFromTab.mockImplementation(
        async (options) => {
          const attempts =
            mockReadAccountBrowserSessionFromTab.mock.calls.length
          if (
            scenario === "signed-out"
              ? attempts === 1
              : scenario === "receiver-attaches-late"
                ? attempts < 4
                : true
          )
            options.onError?.(new Error("Receiving end does not exist"))
          return null
        },
      )

      const result = await autoDetectSmart(
        url,
        scenario === "passive" ? undefined : testExecution,
      )
      expect(result.success).toBe(false)
      expect(result.errorCode).toBe(
        ["signed-out", "receiver-attaches-late"].includes(scenario)
          ? undefined
          : AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE,
      )
      expect(executeScript).toHaveBeenCalledTimes(
        ["navigated", "passive"].includes(scenario) ? 0 : 1,
      )
      expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledTimes(
        ["receiver-still-missing", "receiver-attaches-late"].includes(scenario)
          ? 4
          : scenario === "signed-out"
            ? 2
            : 1,
      )
    },
  )

  it("preserves the Kimi session read through background messaging", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([])
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.KIMI_GLOBAL)
    const auth = {
      refreshToken: "refresh",
      organizationId: "org",
      tokenExpiresAt: 123,
    }
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "user",
        user: { id: "user", username: "User" },
        accessToken: "access",
        kimiOpenPlatformAuth: auth,
        siteTypeHint: SITE_TYPES.KIMI_GLOBAL,
      },
    })
    await expect(
      autoDetectSmart("https://platform.kimi.ai", testExecution),
    ).resolves.toMatchObject({
      success: true,
      data: {
        userId: "user",
        accessToken: "access",
        kimiOpenPlatformAuth: auth,
        siteType: SITE_TYPES.KIMI_GLOBAL,
      },
    })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("falls back to background messaging when the current tab does not match the target origin", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 10,
        active: true,
        url: "https://other.example.invalid/profile",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "88",
        user: { id: 88, username: "background-user" },
        accessToken: "background-token",
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "placeholder-background-token",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-background-session",
          origin: "HTTPS://EXAMPLE.INVALID:443/",
        },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.invalid/console",
      testExecution,
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "88",
        user: { id: "88", username: "background-user" },
        siteType: SITE_TYPES.NEW_API,
        accessToken: "background-token",
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "placeholder-background-token",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-background-session",
          origin: "https://example.invalid",
        },
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("drops malformed transient auth from a background response while preserving identity", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 11,
        active: true,
        url: "https://other.example.invalid/profile",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "89",
        user: { id: 89, username: "background-user" },
        transientAuth: {
          kind: NEW_API_DASHBOARD_TRANSIENT_AUTH_KIND,
          token: "   ",
          expiresAt: 2_000_000_000,
          sessionId: "placeholder-background-session",
          origin: "https://example.invalid",
        },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.invalid/console",
      testExecution,
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "89",
        user: { id: "89", username: "background-user" },
        siteType: SITE_TYPES.NEW_API,
      },
    })
    expect(result.data).not.toHaveProperty("transientAuth")
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("uses active incognito tab context for background fallback even when the origin does not match", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 104,
        active: true,
        url: "https://other.example.com/profile",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "89",
        user: { id: 89, username: "background-incognito-user" },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "89",
      siteType: SITE_TYPES.NEW_API,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    })
    expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.ProtectionBypassExecuteTask,
      execution: testExecution,
      task: {
        kind: "session_read",
        params: {
          requestId: expect.any(String),
          diagnosticId: expect.any(String),
          siteType: SITE_TYPES.NEW_API,
          url: "https://example.com/console",
          useIncognito: true,
          cookieStoreId: "1-incognito",
        },
      },
    })
  })

  it("asks background auto-detect to use incognito when a matching current tab cannot provide content data", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 103,
        active: true,
        url: "https://example.com/dashboard",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockFetchUserInfo.mockResolvedValue(null)
    mockSendRuntimeMessage.mockResolvedValue({
      success: true,
      data: {
        userId: "14",
        user: { id: 14, username: "background-incognito-user" },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "14",
      siteType: SITE_TYPES.NEW_API,
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId: 103,
        origin: "https://example.com",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    })
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.ProtectionBypassExecuteTask,
      execution: testExecution,
      task: {
        kind: "session_read",
        params: {
          requestId: expect.any(String),
          diagnosticId: expect.any(String),
          siteType: SITE_TYPES.NEW_API,
          url: "https://example.com/console",
          useIncognito: true,
          cookieStoreId: "1-incognito",
        },
      },
    })
  })

  it("uses API fallback when background auto-detect cannot return user data", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 20,
        active: true,
        url: "https://different.example.com/home",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: false,
      data: undefined,
    })
    mockFetchUserInfo.mockResolvedValue({
      id: 9,
      username: "api-user",
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "9",
        user: {
          id: "9",
          username: "api-user",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(result.data).not.toHaveProperty("transientAuth")
  })

  it("preserves popup temp-window source when background auto-detect throws", async () => {
    mockGetCurrentTempWindowRequestSource
      .mockReturnValueOnce(TEMP_WINDOW_REQUEST_SOURCES.Popup)
      .mockReturnValue(TEMP_WINDOW_REQUEST_SOURCES.Background)
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 23,
        active: true,
        url: "https://different.example.invalid/home",
      },
    ])
    mockSendRuntimeMessage.mockRejectedValueOnce(new Error("runtime failed"))
    mockFetchUserInfo.mockResolvedValueOnce({
      id: 23,
      username: "api-after-runtime-throw",
    })

    const result = await autoDetectSmart("https://example.invalid/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "23",
        user: {
          id: "23",
          username: "api-after-runtime-throw",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(mockGetCurrentTempWindowRequestSource).toHaveBeenCalledTimes(1)
    expect(mockFetchUserInfo).toHaveBeenCalledTimes(1)
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://example.invalid/console",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
    })
  })

  it("falls back to direct detection when API fallback after background data miss throws", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 24,
        active: true,
        url: "https://different.example.com/home",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: false,
      data: undefined,
    })
    mockFetchUserInfo
      .mockRejectedValueOnce(new Error("context api failed"))
      .mockResolvedValueOnce({
        id: 24,
        username: "direct-after-api-throw",
      })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "24",
        user: {
          id: "24",
          username: "direct-after-api-throw",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(mockFetchUserInfo).toHaveBeenCalledTimes(2)
  })

  it("keeps active incognito tab context on API fallback after background cannot return user data", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 105,
        active: true,
        url: "https://different.example.com/home",
        incognito: true,
        cookieStoreId: "1-incognito",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: false,
      data: undefined,
    })
    mockFetchUserInfo.mockResolvedValue({
      id: 15,
      username: "api-incognito-context-user",
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "15",
        user: {
          id: "15",
          username: "api-incognito-context-user",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
          incognito: true,
          cookieStoreId: "1-incognito",
        },
      },
    })
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith(SITE_TYPES.NEW_API)
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "https://example.com/console",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
      fetchContext: {
        kind: API_SERVICE_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        incognito: true,
        cookieStoreId: "1-incognito",
      },
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    })
  })

  it("keeps API fallback access tokens only when the adapter returns a string", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 21,
        active: true,
        url: "https://different.example.com/home",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValue({
      success: false,
      data: undefined,
    })
    mockFetchUserInfo
      .mockResolvedValueOnce({
        id: 10,
        username: "api-user",
        access_token: "api-access-token",
      })
      .mockResolvedValueOnce({
        id: 11,
        username: "api-user-with-object-token",
        access_token: { value: "not-a-string" },
      })

    await expect(
      autoDetectSmart("https://example.com/console"),
    ).resolves.toMatchObject({
      success: true,
      data: {
        userId: "10",
        user: {
          id: "10",
          username: "api-user",
        },
        rawUser: { id: 10, access_token: "api-access-token" },
        siteType: SITE_TYPES.NEW_API,
        accessToken: "api-access-token",
        sub2apiAuth: undefined,
      },
    })

    await expect(
      autoDetectSmart("https://example.com/console"),
    ).resolves.toMatchObject({
      success: true,
      data: {
        userId: "11",
        user: {
          id: "11",
          username: "api-user-with-object-token",
        },
        rawUser: { id: 11, access_token: { value: "not-a-string" } },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
  })

  it("falls back to direct detection when background site-type detection throws", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 30,
        active: true,
        url: "https://different.example.com/home",
      },
    ])
    mockGetAccountSiteType
      .mockRejectedValueOnce(new Error("background detect failed"))
      .mockResolvedValueOnce(SITE_TYPES.NEW_API)
    mockFetchUserInfo.mockResolvedValue({
      id: 21,
      username: "direct-user",
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "21",
        user: {
          id: "21",
          username: "direct-user",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("falls back to direct detection when background auto-detect returns an unsuccessful result", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 31,
        active: true,
        url: "https://different.example.com/home",
      },
    ])
    mockFetchUserInfo.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 22,
      username: "direct-after-background-failure",
    })

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "22",
        user: {
          id: "22",
          username: "direct-after-background-failure",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockFetchUserInfo).toHaveBeenCalledTimes(2)
    expect(result.autoDetectContext).toEqual({
      strategy: AUTO_DETECT_STRATEGIES.DirectApi,
      fetchContextKind: AUTO_DETECT_FETCH_CONTEXT_KINDS.None,
      incognitoContextUsed: false,
      currentTabMatched: false,
      siteType: SITE_TYPES.NEW_API,
    })
  })

  it("falls back to background after current-tab context creation throws", async () => {
    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 32,
        active: true,
        url: "http://[::1",
      },
      {
        id: 33,
        active: false,
        url: "https://different.example.com/home",
      },
    ])
    mockSendRuntimeMessage.mockResolvedValueOnce({
      success: true,
      data: {
        userId: "32",
        user: { id: 32, username: "background-after-current-tab-throw" },
        siteTypeHint: SITE_TYPES.NEW_API,
      },
    })

    const result = await autoDetectSmart(
      "https://example.com/console",
      testExecution,
    )

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      userId: "32",
      user: { id: "32", username: "background-after-current-tab-throw" },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
    expect(mockSendRuntimeMessage).toHaveBeenCalledTimes(1)
  })

  it("returns a current-tab reload hint when content and API fallback both fail", async () => {
    browserAny.runtime = null

    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 33,
        active: true,
        url: "https://example.com/home",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
      async (options) => {
        options.onError?.(new Error("no receiver"))
        return null
      },
    )
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockFetchUserInfo.mockResolvedValue(null)

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: false,
      error: "messages:autodetect.currentTabNeedsReload",
      errorCode: AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE,
      autoDetectContext: {
        strategy: AUTO_DETECT_STRATEGIES.CurrentTab,
        siteType: SITE_TYPES.NEW_API,
        fetchContextKind: AUTO_DETECT_FETCH_CONTEXT_KINDS.CurrentTab,
        incognitoContextUsed: false,
        currentTabMatched: true,
      },
    })
  })

  it("keeps safe current-tab context on reload hint failures from incognito tabs", async () => {
    browserAny.runtime = null

    mockGetActiveOrAllTabs.mockResolvedValue([
      {
        id: 34,
        active: true,
        url: "https://example.com/home",
        incognito: true,
        cookieStoreId: "private-store",
      },
    ])
    mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
      async (options) => {
        options.onError?.(new Error("no receiver"))
        return null
      },
    )
    mockIsMessageReceiverUnavailableError.mockReturnValue(true)
    mockFetchUserInfo.mockResolvedValue(null)

    const result = await autoDetectSmart("https://example.com/console")

    expect(result).toMatchObject({
      success: false,
      errorCode: AUTO_DETECT_ERROR_CODES.CURRENT_TAB_CONTENT_SCRIPT_UNAVAILABLE,
      autoDetectContext: {
        strategy: AUTO_DETECT_STRATEGIES.CurrentTab,
        siteType: SITE_TYPES.NEW_API,
        fetchContextKind: AUTO_DETECT_FETCH_CONTEXT_KINDS.CurrentTab,
        incognitoContextUsed: true,
        currentTabMatched: true,
      },
    })
  })

  it("falls back to direct detection when browser tab and runtime capabilities are unavailable", async () => {
    browserAny.tabs = null
    browserAny.runtime = null
    mockGetAccountSiteType.mockRejectedValue(new Error("detect failed"))

    const result = await autoDetectSmart("https://example.com")

    expect(result).toMatchObject({
      success: false,
      error: "detect failed",
      errorCode: AUTO_DETECT_ERROR_CODES.SITE_TYPE_DETECTION_FAILED,
    })
  })

  it("skips the direct API fallback when the target site has no cookies", async () => {
    // With no tabs and no background messaging, the ladder falls straight to the
    // direct API fallback. Isolate it so a cookie fetch is the only thing left.
    browserAny.tabs = null
    browserAny.runtime = null
    mockHasCookiesForUrl.mockResolvedValue(false)
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.NEW_API)
    // Would succeed if it ran; proves the direct request never went out.
    mockFetchUserInfo.mockResolvedValue({ id: 1, username: "tester" })

    const result = await autoDetectSmart("https://example.com")

    expect(result).toMatchObject({ success: false })
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it.each([
    "current",
    "existing",
    "protected existing",
    "background",
    "direct",
  ])(
    "skips session discovery via %s if the draft changes during classification",
    async (route) => {
      const url = "https://example.invalid"
      if (route === "current") {
        mockGetActiveOrAllTabs.mockResolvedValue([{ id: 1, active: true, url }])
      } else if (route === "existing" || route === "protected existing") {
        mockGetActiveOrAllTabs.mockResolvedValue([
          { id: 1, active: true, url: "chrome-extension://test/options.html" },
        ])
        browserAny.tabs.query.mockResolvedValue([{ id: 2, active: false, url }])
        if (route === "protected existing")
          mockGetAccountSiteType.mockResolvedValueOnce(SITE_TYPES.UNKNOWN)
      } else if (route === "direct") {
        browserAny.tabs = null
        browserAny.runtime = null
      } else {
        browserAny.tabs = null
        mockIsExtensionBackground.mockReturnValue(true)
      }
      let current = true
      mockGetAccountSiteType.mockImplementationOnce(async () => {
        current = false
        return SITE_TYPES.NEW_API
      })
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(result.success).toBe(false)
      expect(mockGetAccountSiteType).toHaveBeenCalledTimes(
        route === "protected existing" ? 2 : 1,
      )
      expect(mockGetAccountSiteType.mock.lastCall?.[2]).toEqual(
        expect.any(Function),
      )
      expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
      if (route === "existing" || route === "protected existing")
        expect(browserAny.tabs.sendMessage).not.toHaveBeenCalled()
      expect(mockHasCookiesForUrl).not.toHaveBeenCalled()
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
      expect(mockExecuteProtectionBypassTask).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
    },
  )

  it.each(["tab lookup", "script injection"])(
    "stops before retrying a session read if the draft changes during %s",
    async (stage) => {
      const url = "https://example.invalid"
      let current = true
      mockGetActiveOrAllTabs.mockResolvedValue([{ id: 7, active: true, url }])
      browserAny.tabs.get = vi.fn(async () => {
        if (stage === "tab lookup") current = false
        return { id: 7, url }
      })
      browserAny.runtime = {
        ...originalRuntime,
        getManifest: () => ({
          content_scripts: [
            { matches: ["<all_urls>"], js: ["content-scripts/content.js"] },
          ],
        }),
      }
      browserAny.scripting = {
        executeScript: vi.fn(async () => {
          current = false
          return [{ frameId: 0 }]
        }),
      }
      mockIsMessageReceiverUnavailableError.mockReturnValue(true)
      mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
        async (options) => {
          options.onError?.(new Error("no receiver"))
          return null
        },
      )
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(current).toBe(false)
      expect(result.success).toBe(false)
      expect(browserAny.scripting.executeScript).toHaveBeenCalledTimes(
        stage === "tab lookup" ? 0 : 1,
      )
      expect(mockReadAccountBrowserSessionFromTab).toHaveBeenCalledOnce()
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
    },
  )

  it.each(["current", "background"])(
    "skips Cookie fallback when superseded during the %s session read",
    async (route) => {
      const url = "https://example.invalid"
      let current = true
      const supersede = async () => {
        current = false
        return null
      }
      if (route === "current") {
        mockGetActiveOrAllTabs.mockResolvedValue([{ id: 1, active: true, url }])
        mockReadAccountBrowserSessionFromTab.mockImplementationOnce(supersede)
      } else {
        browserAny.tabs = null
        mockSendRuntimeMessage.mockImplementationOnce(supersede)
      }
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(current).toBe(false)
      expect(result.success).toBe(false)
      expect(mockGetAccountSiteType).toHaveBeenCalledOnce()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
    },
  )

  it.each(["current", "background"])(
    "does not reclassify a late %s session without a site hint",
    async (route) => {
      const url = "https://example.invalid"
      let current = true
      const session = { userId: "12", user: { id: 12, username: "alice" } }
      if (route === "current") {
        mockGetActiveOrAllTabs.mockResolvedValue([{ id: 1, active: true, url }])
        mockReadAccountBrowserSessionFromTab.mockImplementationOnce(
          async () => {
            current = false
            return session
          },
        )
      } else {
        browserAny.tabs = null
        mockSendRuntimeMessage.mockImplementationOnce(async () => {
          current = false
          return { success: true, data: session }
        })
      }
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(current).toBe(false)
      expect(result.success).toBe(false)
      expect(mockGetAccountSiteType).toHaveBeenCalledOnce()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
    },
  )

  it("skips classification if the draft changes while finding the active tab", async () => {
    const url = "https://example.invalid"
    let current = true
    mockGetActiveOrAllTabs.mockImplementationOnce(async () => {
      current = false
      return [{ id: 1, active: true, url }]
    })
    const result = await autoDetectSmartProduction(
      url,
      testExecution,
      undefined,
      () => current,
    )
    expect(result.success).toBe(false)
    expect(mockGetAccountSiteType).not.toHaveBeenCalled()
    expect(mockReadAccountBrowserSessionFromTab).not.toHaveBeenCalled()
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "retries an existing tab after a receiver error only for the current draft (current: %s)",
    async (stillCurrent) => {
      const url = "https://example.invalid"
      let current = true
      mockGetActiveOrAllTabs.mockResolvedValue([
        { id: 1, active: true, url: "chrome-extension://test/options.html" },
      ])
      browserAny.tabs.query.mockResolvedValue([{ id: 2, active: false, url }])
      browserAny.tabs.sendMessage
        .mockImplementationOnce(async () => {
          current = stillCurrent
          throw new Error("Receiving end does not exist")
        })
        .mockResolvedValueOnce({
          success: true,
          data: { userId: "12", user: { id: 12, username: "alice" } },
        })
      const result = await autoDetectSmartProduction(
        url,
        testExecution,
        undefined,
        () => current,
      )
      expect(result.success).toBe(stillCurrent)
      expect(browserAny.tabs.sendMessage).toHaveBeenCalledTimes(
        stillCurrent ? 2 : 1,
      )
      expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
      expect(mockFetchUserInfo).not.toHaveBeenCalled()
    },
  )

  it("stops scanning existing tabs when the draft changes during the first read", async () => {
    const url = "https://example.invalid"
    let current = true
    mockGetActiveOrAllTabs.mockResolvedValue([
      { id: 1, active: true, url: "chrome-extension://test/options.html" },
    ])
    browserAny.tabs.query.mockResolvedValue([
      { id: 2, active: false, url },
      { id: 3, active: false, url },
    ])
    browserAny.tabs.sendMessage.mockImplementationOnce(async () => {
      current = false
      return null
    })
    const result = await autoDetectSmartProduction(
      url,
      testExecution,
      undefined,
      () => current,
    )
    expect(current).toBe(false)
    expect(result.success).toBe(false)
    expect(browserAny.tabs.sendMessage).toHaveBeenCalledOnce()
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
  })

  it("records a superseded draft separately from a missing session", async () => {
    const diagnostics = createAccountDetectionDiagnostics()
    const record = vi.spyOn(diagnostics, "record")
    const result = await autoDetectSmartProduction(
      "https://example.invalid",
      testExecution,
      diagnostics,
      () => false,
    )
    expect(result.success).toBe(false)
    expect(record).toHaveBeenCalledWith(
      AUTO_DETECT_DIAGNOSTIC_EVENTS.SiteDetectionFinished,
      expect.objectContaining({ success: false, reason: "superseded" }),
    )
    expect(mockGetAccountSiteType).not.toHaveBeenCalled()
  })

  it("does not start a cookie bootstrap for a superseded detection attempt", async () => {
    browserAny.tabs = null
    browserAny.runtime = null
    let current = true
    mockHasCookiesForUrl.mockImplementationOnce(async () => {
      current = false
      return true
    })
    const result = await autoDetectSmartProduction(
      "https://example.com",
      testExecution,
      undefined,
      () => current,
    )
    expect(mockHasCookiesForUrl).toHaveBeenCalledOnce()
    expect(mockFetchUserInfo).not.toHaveBeenCalled()
    expect(result.success).toBe(false)
  })

  it("runs the direct API fallback when the target site has cookies", async () => {
    browserAny.tabs = null
    browserAny.runtime = null
    mockHasCookiesForUrl.mockResolvedValue(true)
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.NEW_API)
    mockFetchUserInfo.mockResolvedValue({ id: 1, username: "tester" })

    const result = await autoDetectSmart("https://example.com")

    expect(result).toMatchObject({ success: true })
    expect(mockFetchUserInfo).toHaveBeenCalled()
  })

  it("keeps an invalid input URL on the direct detection path", async () => {
    browserAny.tabs = null
    browserAny.runtime = null
    mockFetchUserInfo.mockResolvedValue({
      id: 42,
      username: "invalid-url-user",
    })

    const result = await autoDetectSmart("not a url")

    expect(result).toMatchObject({
      success: true,
      data: {
        userId: "42",
        user: {
          id: "42",
          username: "invalid-url-user",
        },
        siteType: SITE_TYPES.NEW_API,
        accessToken: undefined,
        sub2apiAuth: undefined,
      },
    })
    expect(result.data).not.toHaveProperty("fetchContext")
    expect(mockFetchUserInfo).toHaveBeenCalledWith({
      directRequestReason: "caller_managed" as const,
      baseUrl: "not a url",
      auth: {
        authType: AuthTypeEnum.Cookie,
      },
    })
  })
})
