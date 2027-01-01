import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import { createTempContextTurnstileAssist } from "~/services/browsingContext/tempPage/turnstileAssist"
import { TURNSTILE_ASSIST_PRESENTATIONS } from "~/services/checkin/turnstile/assistPresentation"
import { AuthTypeEnum } from "~/types/auth"
import { TEMP_WINDOW_TURNSTILE_STATUSES } from "~/types/tempWindowFetch"
import {
  PAGE_VERIFICATION_PROVIDERS,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"

import { advanceTempWindowTimersUntil } from "./advanceTempWindowTimers"
import { createTempPageTabFixture } from "./tempPageTabFixture"

const originalBrowser = (globalThis as any).browser

const {
  getAccountByIdMock,
  getCookieHeaderForUrlMock,
  addAuthMethodHeaderMock,
  applyTempWindowCookieRuleMock,
  removeTempWindowCookieRuleMock,
  applyTempWindowDownloadBlockRuleMock,
  removeTempWindowDownloadBlockRuleMock,
  applyFirefoxTempWindowDownloadBlockRuleMock,
  removeFirefoxTempWindowDownloadBlockRuleMock,
  isProtectionBypassFirefoxEnvMock,
  getSiteTypeMock,
  createBrowserFocusObservationMock,
  recordShieldBypassFocusObservationMock,
  recordShieldBypassTempWindowFetchResultMock,
  recordShieldBypassTempWindowTurnstileFetchResultMock,
  clearNotificationMock,
} = vi.hoisted(() => ({
  getAccountByIdMock: vi.fn(),
  getCookieHeaderForUrlMock: vi.fn(),
  addAuthMethodHeaderMock: vi.fn(),
  applyTempWindowCookieRuleMock: vi.fn(),
  removeTempWindowCookieRuleMock: vi.fn(),
  applyTempWindowDownloadBlockRuleMock: vi.fn(),
  removeTempWindowDownloadBlockRuleMock: vi.fn(),
  applyFirefoxTempWindowDownloadBlockRuleMock: vi.fn(),
  removeFirefoxTempWindowDownloadBlockRuleMock: vi.fn(),
  isProtectionBypassFirefoxEnvMock: vi.fn(),
  getSiteTypeMock: vi.fn(),
  createBrowserFocusObservationMock: vi.fn(),
  recordShieldBypassFocusObservationMock: vi.fn(),
  recordShieldBypassTempWindowFetchResultMock: vi.fn(),
  recordShieldBypassTempWindowTurnstileFetchResultMock: vi.fn(),
  clearNotificationMock: vi.fn(),
}))

vi.mock("~/utils/browser/notifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/notifications")>()
  return {
    ...actual,
    clearNotification: (id: string) => clearNotificationMock(id),
  }
})

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAccountById: getAccountByIdMock },
}))

vi.mock("~/services/productAnalytics/facts/shieldBypassSummary", () => ({
  recordShieldBypassTempWindowFetchResult:
    recordShieldBypassTempWindowFetchResultMock,
  recordShieldBypassTempWindowTurnstileFetchResult:
    recordShieldBypassTempWindowTurnstileFetchResultMock,
  recordShieldBypassFocusObservation: recordShieldBypassFocusObservationMock,
}))

vi.mock("~/utils/browser/dnrCookieInjector", () => ({
  applyTempWindowCookieRule: applyTempWindowCookieRuleMock,
  removeTempWindowCookieRule: removeTempWindowCookieRuleMock,
  applyTempWindowDownloadBlockRule: applyTempWindowDownloadBlockRuleMock,
  removeTempWindowDownloadBlockRule: removeTempWindowDownloadBlockRuleMock,
}))

vi.mock("~/utils/browser/firefoxTempWindowDownloadBlocker", () => ({
  applyFirefoxTempWindowDownloadBlockRule:
    applyFirefoxTempWindowDownloadBlockRuleMock,
  removeFirefoxTempWindowDownloadBlockRule:
    removeFirefoxTempWindowDownloadBlockRuleMock,
}))

vi.mock("~/utils/browser/protectionBypass", () => ({
  isProtectionBypassFirefoxEnv: isProtectionBypassFirefoxEnvMock,
}))

vi.mock("~/services/siteDetection/detectSiteType", () => ({
  getAccountSiteType: getSiteTypeMock,
}))

/** Creates a promise whose settlement the test drives. */
const createDeferred = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })

  return { promise, resolve }
}

type ContentWaitDeferred = ReturnType<typeof createDeferred<any>>

type PresentedAssist = {
  presented: boolean
  reason?: string
  focused?: boolean
  notified?: boolean
}

/** Settles the temp-context ready checks the pool performs while opening. */
async function settleTempContextReadiness() {
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(500)
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(500)
}

/**
 * Waits long enough for a presentation to have happened, so "nothing was
 * presented yet" assertions cannot pass merely because the call is still queued
 * on its own microtasks.
 */
async function flushAssistWork() {
  for (let step = 0; step < 5; step += 1) {
    await vi.advanceTimersByTimeAsync(20)
    await Promise.resolve()
  }
}

/** Runs the pool's delayed temp-context release for a finished request. */
async function settleTempContextRelease() {
  await vi.advanceTimersByTimeAsync(2_100)
  await Promise.resolve()
}

describe("tempWindowPool Turnstile assist turns", () => {
  let createTabMock: Mock
  let createWindowMock: Mock
  let hasWindowsApiMock: Mock
  let onTabRemovedMock: Mock
  let onWindowRemovedMock: Mock
  let hasPermissionMock: Mock
  let sendMessageMock: Mock
  let tabsGetMock: Mock
  let tabsQueryMock: Mock
  let tabsUpdateMock: Mock
  let windowsUpdateMock: Mock
  let notificationCreateMock: Mock
  let notificationClearMock: Mock
  let notificationClickListeners: Array<(notificationId: string) => void>
  let runtimeMessageListeners: Array<
    (
      message: any,
      sender: any,
      sendResponse: (res?: any) => void,
    ) => void | boolean
  >
  let getPreferencesMock: Mock
  let turnstileAssistPresentation: string
  let createdContexts: Array<{ windowId: number; tabId: number }>
  let contentWaits: Map<number, ContentWaitDeferred>
  let presentFromPool: typeof import("./tempWindowPoolTestAdapter").presentTempContextForTurnstileAssist

  let fetchFromPool: typeof import("./tempWindowPoolTestAdapter").handleTempWindowTurnstileFetch

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()

    createdContexts = []
    contentWaits = new Map()
    notificationClickListeners = []
    runtimeMessageListeners = []
    turnstileAssistPresentation = TURNSTILE_ASSIST_PRESENTATIONS.Page

    getAccountByIdMock.mockReset()
    getCookieHeaderForUrlMock.mockReset().mockResolvedValue("")
    addAuthMethodHeaderMock
      .mockReset()
      .mockImplementation(async (headers: HeadersInit, mode: string) => ({
        ...(headers as Record<string, string>),
        "X-Auth-Mode": mode,
      }))
    applyTempWindowCookieRuleMock.mockReset().mockResolvedValue(null)
    removeTempWindowCookieRuleMock.mockReset().mockResolvedValue(true)
    applyTempWindowDownloadBlockRuleMock.mockReset().mockResolvedValue(null)
    removeTempWindowDownloadBlockRuleMock
      .mockReset()
      .mockResolvedValue(undefined)
    applyFirefoxTempWindowDownloadBlockRuleMock
      .mockReset()
      .mockResolvedValue(null)
    removeFirefoxTempWindowDownloadBlockRuleMock
      .mockReset()
      .mockResolvedValue(undefined)
    isProtectionBypassFirefoxEnvMock.mockReset().mockReturnValue(false)
    getSiteTypeMock.mockReset().mockResolvedValue("new-api")
    createBrowserFocusObservationMock.mockReset().mockImplementation(() => ({
      finish: vi.fn().mockResolvedValue({
        start: "focused",
        transition: "remained_focused",
        end: "focused",
      }),
      cancel: vi.fn(),
    }))
    recordShieldBypassFocusObservationMock
      .mockReset()
      .mockResolvedValue(undefined)
    recordShieldBypassTempWindowFetchResultMock
      .mockReset()
      .mockResolvedValue(undefined)
    recordShieldBypassTempWindowTurnstileFetchResultMock
      .mockReset()
      .mockResolvedValue(undefined)

    createTabMock = vi.fn()
    createWindowMock = vi.fn(async () => {
      const windowId = 101 + createdContexts.length
      const tabId = 201 + createdContexts.length
      createdContexts.push({ windowId, tabId })
      return { id: windowId }
    })
    hasWindowsApiMock = vi.fn(() => true)
    onTabRemovedMock = vi.fn(() => () => {})
    onWindowRemovedMock = vi.fn(() => () => {})
    hasPermissionMock = vi.fn().mockResolvedValue(true)
    tabsGetMock = vi.fn(async (tabId: number) => ({
      id: tabId,
      status: "complete",
      windowId: createdContexts.find((item) => item.tabId === tabId)?.windowId,
    }))
    tabsQueryMock = vi.fn(async (query?: { windowId?: number }) => {
      const match = createdContexts.find(
        (item) => item.windowId === query?.windowId,
      )
      return match ? [{ id: match.tabId }] : []
    })
    tabsUpdateMock = vi.fn().mockResolvedValue(undefined)
    windowsUpdateMock = vi.fn().mockResolvedValue(undefined)
    notificationCreateMock = vi.fn(
      async (notificationId: string) => notificationId,
    )
    notificationClearMock = vi.fn().mockResolvedValue(true)
    clearNotificationMock
      .mockReset()
      .mockImplementation(async (id: string) => notificationClearMock(id))
    getPreferencesMock = vi.fn(async () => ({
      tempWindowFallback: {
        tempContextMode: "window",
        turnstileAssistPresentation,
      },
    }))
    sendMessageMock = vi.fn(
      async (tabId: number, message: { action: string }) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken: {
            const deferred = createDeferred<any>()
            contentWaits.set(tabId, deferred)
            return deferred.promise
          }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return { success: true, status: 200, data: { success: true } }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )
    ;(globalThis as any).browser = {
      storage: originalBrowser.storage,
      runtime: {
        getManifest: vi.fn(() => ({
          optional_permissions: ["notifications"],
        })),
        getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
        sendMessage: vi.fn().mockResolvedValue(undefined),
        onMessage: {
          addListener: vi.fn((listener) => {
            runtimeMessageListeners.push(listener)
          }),
          removeListener: vi.fn(),
        },
      },
      scripting: {
        executeScript: vi.fn(async () => [
          { result: { hasApi: true, token: "token-from-probe" } },
        ]),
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
        update: windowsUpdateMock,
      },
      alarms: {
        create: vi.fn(),
        get: vi.fn().mockResolvedValue(undefined),
      },
      notifications: {
        getPermissionLevel: vi.fn().mockResolvedValue("granted"),
        create: notificationCreateMock,
        clear: notificationClearMock,
        onClicked: {
          addListener: vi.fn((listener: (id: string) => void) => {
            notificationClickListeners.push(listener)
          }),
          removeListener: vi.fn(),
        },
      },
    }

    vi.doMock("~/utils/browser/tabs", async (importOriginal) => ({
      ...(await importOriginal<typeof import("~/utils/browser/tabs")>()),
      createTab: createTabMock,
      onTabRemoved: onTabRemovedMock,
    }))
    vi.doMock("~/utils/browser/windows", async (importOriginal) => ({
      ...(await importOriginal<typeof import("~/utils/browser/windows")>()),
      createWindow: createWindowMock,
      hasWindowsAPI: hasWindowsApiMock,
      onWindowRemoved: onWindowRemovedMock,
    }))
    vi.doMock(
      "~/services/permissions/permissionManager",
      async (importOriginal) => {
        const actual =
          await importOriginal<
            typeof import("~/services/permissions/permissionManager")
          >()

        return {
          ...actual,
          hasPermission: hasPermissionMock,
        }
      },
    )
    vi.doMock("~/utils/browser/cookieHelper", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/cookieHelper")>()

      return {
        ...actual,
        addAuthMethodHeader: addAuthMethodHeaderMock,
        getCookieHeaderForUrl: getCookieHeaderForUrlMock,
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
    vi.doMock("~/services/preferences/userPreferences", () => ({
      userPreferences: { getPreferences: getPreferencesMock },
    }))
    vi.doMock("~/utils/i18n/core", () => ({
      t: vi.fn((key: string) => key),
    }))
    // Load the pool fixture before the behavior clock starts. Cold module
    // transforms on Windows must not race a running fake-timer scenario.
    const adapter = await import("./tempWindowPoolTestAdapter")
    presentFromPool = adapter.presentTempContextForTurnstileAssist
    fetchFromPool = adapter.handleTempWindowTurnstileFetch
  }, 120_000)

  afterEach(() => {
    ;(globalThis as any).browser = originalBrowser
    vi.useRealTimers()
    vi.doUnmock("~/utils/browser/tabs")
    vi.doUnmock("~/utils/browser/windows")
    vi.doUnmock("~/services/permissions/permissionManager")
    vi.doUnmock("~/services/preferences/userPreferences")
    vi.doUnmock("~/utils/i18n/core")
    vi.resetModules()
    vi.restoreAllMocks()
  })

  /** Windows the pool brought to the foreground, in call order. */
  function focusedWindowIds() {
    return windowsUpdateMock.mock.calls
      .filter(
        ([, options]) =>
          (options as { focused?: boolean } | undefined)?.focused === true,
      )
      .map(([windowId]) => windowId)
  }

  async function startCapReplay(
    beforeFetchDispatch: () => Promise<void>,
    token: string | null = "fixture",
    fallback?: "same tab" | "regular tab",
    provider:
      | typeof PAGE_VERIFICATION_PROVIDERS.Cap
      | typeof PAGE_VERIFICATION_PROVIDERS.Altcha = PAGE_VERIFICATION_PROVIDERS.Cap,
  ) {
    const origin = "https://example.invalid"
    const respond = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: origin,
        pageUrl: origin + "/console/personal",
        fetchUrl: origin + "/api/user/checkin",
        fetchOptions: { method: "POST" },
        authType: AuthTypeEnum.AccessToken,
        requestId: "cap-replay",
        allowSignInCap: fallback !== "regular tab",
        afterSignInCap: fallback === "regular tab",
        turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
      },
      respond,
      { beforeFetchDispatch },
    )
    await settleTempContextReadiness()
    const { tabId } = createdContexts[0]!
    expect(sendMessageMock).toHaveBeenCalledWith(
      tabId,
      expect.objectContaining({
        action: RuntimeActionIds.ContentWaitForTurnstileToken,
        ...(fallback !== "regular tab" ? { signInCapOrigin: origin } : {}),
      }),
    )
    contentWaits.get(tabId)!.resolve({
      success: true,
      provider: fallback ? undefined : provider,
      ...(fallback === "same tab" ? { afterSignInCap: true } : {}),
      status: token
        ? TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
        : TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
      token,
      detection: { hasTurnstile: false },
    })
    return { pending, respond }
  }

  it.each([
    PAGE_VERIFICATION_PROVIDERS.Cap,
    PAGE_VERIFICATION_PROVIDERS.Altcha,
  ] as const)(
    "reports no upstream dispatch when sign-in %s times out without proof",
    async (provider) => {
      const beforeFetchDispatch = vi.fn()
      const { pending, respond } = await startCapReplay(
        beforeFetchDispatch,
        null,
        undefined,
        provider,
      )
      await pending
      expect(beforeFetchDispatch).not.toHaveBeenCalled()
      expect(respond).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          turnstile: expect.objectContaining({
            provider,
            status: "timeout",
          }),
          transportLifecycle: {
            upstreamRequestDispatched: false,
            upstreamResponseReceived: false,
          },
        }),
      )
    },
  )

  it("attaches a sign-in ALTCHA payload as the turnstile query param and records replay time", async () => {
    const beforeFetchDispatch = vi.fn()
    const { pending, respond } = await startCapReplay(
      beforeFetchDispatch,
      "altcha-proof-payload",
      undefined,
      PAGE_VERIFICATION_PROVIDERS.Altcha,
    )
    await pending
    expect(beforeFetchDispatch).toHaveBeenCalledOnce()
    expect(sendMessageMock).toHaveBeenCalledWith(
      createdContexts[0]!.tabId,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
        fetchUrl:
          "https://example.invalid/api/user/checkin?turnstile=altcha-proof-payload",
      }),
    )
    expect(respond).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        turnstile: expect.objectContaining({
          provider: "altcha",
          replayDispatchedAt: expect.any(Number),
        }),
      }),
    )
  })

  it("forwards dialog ALTCHA capture fields in regular context and omits undispatchedLifecycle when nativeSubmitted", async () => {
    const respond = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://flowbee.top",
        pageUrl: "https://flowbee.top/invite",
        fetchUrl: "https://flowbee.top/api/user/checkin",
        authType: AuthTypeEnum.AccessToken,
        siteType: SITE_TYPES.NEW_API,
        expectedUserId: "1109",
        allowSignInCap: true,
        allowDialogAltcha: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
        requestId: "flowbee-dialog-bg",
      },
      respond,
    )
    await settleTempContextReadiness()
    const { tabId } = createdContexts[0]!
    expect(sendMessageMock).toHaveBeenCalledWith(
      tabId,
      expect.objectContaining({
        action: RuntimeActionIds.ContentWaitForTurnstileToken,
        signInCapOrigin: "https://flowbee.top",
        allowDialogAltcha: true,
        expectedUserId: "1109",
        siteType: SITE_TYPES.NEW_API,
      }),
    )
    contentWaits.get(tabId)!.resolve({
      success: true,
      provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
      status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
      token: null,
      nativeSubmitted: true,
      detection: { hasTurnstile: false, reasons: [], score: 0 },
    })
    await pending
    expect(
      sendMessageMock.mock.calls.some(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
      ),
    ).toBe(false)
    expect(respond).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        turnstile: expect.objectContaining({
          provider: "altcha",
          status: "timeout",
          nativeSubmitted: true,
        }),
      }),
    )
    expect(respond.mock.calls[0]?.[0]).not.toHaveProperty("transportLifecycle")
  })

  it("passes the account site type to native page source scanning and carries optional dialog fields only when present", async () => {
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentInspectCheckinPage) {
        const inspections = sendMessageMock.mock.calls.filter(
          ([, item]) =>
            item.action === RuntimeActionIds.ContentInspectCheckinPage,
        ).length
        return inspections > 1
          ? {
              success: true,
              hasTarget: true,
              pageUrl: "https://flowbee.top/daily",
            }
          : { success: true, hasTarget: false, candidates: [] }
      }
      if (message.action === RuntimeActionIds.ContentCheckinFeedbackScan) {
        return {
          success: true,
          data: {
            pageCandidates: [{ path: "/daily", sources: ["script"] }],
            status: "complete",
            resources: { discovered: 0, scanned: 0 },
          },
        }
      }
      return original(tabId, message)
    })
    const respond = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://flowbee.top",
        pageUrl: "https://flowbee.top/invite",
        fetchUrl: "https://flowbee.top/api/user/checkin",
        authType: AuthTypeEnum.AccessToken,
        siteType: SITE_TYPES.NEW_API,
        allowSignInCap: true,
        allowDialogAltcha: true,
        discoverCheckInPage: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
        requestId: "flowbee-scan",
      },
      respond,
    )
    await settleTempContextReadiness()
    const { tabId } = createdContexts[0]!
    const scanCall = sendMessageMock.mock.calls.find(
      ([id, message]) =>
        id === tabId &&
        message.action === RuntimeActionIds.ContentCheckinFeedbackScan,
    )
    expect(scanCall?.[1]).toMatchObject({
      params: { input: { siteType: SITE_TYPES.NEW_API } },
    })
    await advanceTempWindowTimersUntil(
      () => contentWaits.size > 0 || respond.mock.calls.length > 0,
      10_000,
    )
    if (contentWaits.size > 0) {
      contentWaits.get(tabId)!.resolve({
        success: true,
        status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
        token: "scan-token",
        detection: { hasTurnstile: true },
      })
    }
    await pending
  })

  it("omits an absent account site type from dialog ALTCHA content requests", async () => {
    const respond = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://flowbee.top",
        pageUrl: "https://flowbee.top/invite",
        fetchUrl: "https://flowbee.top/api/user/checkin",
        authType: AuthTypeEnum.AccessToken,
        allowSignInCap: true,
        allowDialogAltcha: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
        requestId: "flowbee-dialog-no-site-type",
      },
      respond,
    )
    await settleTempContextReadiness()
    const { tabId } = createdContexts[0]!
    const waitCall = sendMessageMock.mock.calls.find(
      ([id, message]) =>
        id === tabId &&
        message.action === RuntimeActionIds.ContentWaitForTurnstileToken,
    )
    expect(waitCall?.[1]).not.toHaveProperty("siteType")
    contentWaits.get(tabId)!.resolve({
      success: true,
      status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
      token: "no-site-type-token",
      detection: { hasTurnstile: true },
    })
    await pending
  })

  it("resets preTrigger to none in incognito when allowDialogAltcha is stripped so sign-in ALTCHA borrowing still runs", async () => {
    const respond = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://flowbee.top",
        pageUrl: "https://flowbee.top/profile",
        fetchUrl: "https://flowbee.top/api/user/checkin",
        authType: AuthTypeEnum.AccessToken,
        siteType: SITE_TYPES.NEW_API,
        expectedUserId: "1109",
        useIncognito: true,
        allowSignInCap: true,
        allowDialogAltcha: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
        requestId: "flowbee-incognito-bg",
      },
      respond,
    )
    await settleTempContextReadiness()
    const { tabId } = createdContexts[0]!
    const waitCall = sendMessageMock.mock.calls.find(
      ([id, message]) =>
        id === tabId &&
        message.action === RuntimeActionIds.ContentWaitForTurnstileToken,
    )
    expect(waitCall?.[1]).toMatchObject({
      action: RuntimeActionIds.ContentWaitForTurnstileToken,
      signInCapOrigin: "https://flowbee.top",
      preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    })
    expect(waitCall?.[1]).not.toHaveProperty("allowDialogAltcha")
    contentWaits.get(tabId)!.resolve({
      success: true,
      provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
      status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
      token: "flowbee-incognito-signin-proof",
      detection: { hasTurnstile: false, reasons: [], score: 0 },
    })
    await pending
    expect(sendMessageMock).toHaveBeenCalledWith(
      tabId,
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
        fetchUrl:
          "https://flowbee.top/api/user/checkin?turnstile=flowbee-incognito-signin-proof",
      }),
    )
  })

  it.each(["same tab", "regular tab"] as const)(
    "retains dispatch time for a lost Turnstile reply after Cap in the %s",
    async (fallback) => {
      const original = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action === RuntimeActionIds.ContentPerformTempWindowFetch)
          throw new Error("tab vanished")
        return original(tabId, message)
      })
      const { pending, respond } = await startCapReplay(
        vi.fn(),
        "turnstile",
        fallback,
      )
      await pending
      expect(respond).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          turnstile: expect.objectContaining({
            replayDispatchedAt: expect.any(Number),
          }),
        }),
      )
    },
  )

  it.each([true, false])(
    "binds Cap to the admitted replay time even if the tab reply is lost (reply=%s)",
    async (reply) => {
      const original = sendMessageMock.getMockImplementation()!
      const midnight = new Date(2026, 11, 24).getTime()
      vi.setSystemTime(midnight - 5000)
      const beforeFetchDispatch = vi.fn(async () => {
        vi.setSystemTime(midnight + 100)
      })
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action === RuntimeActionIds.ContentPerformTempWindowFetch) {
          vi.setSystemTime(midnight + 500)
          if (!reply) throw new Error("tab vanished")
        }
        return original(tabId, message)
      })
      const { pending, respond } = await startCapReplay(beforeFetchDispatch)
      await pending
      expect(beforeFetchDispatch).toHaveBeenCalledOnce()
      expect(respond).toHaveBeenCalledWith(
        expect.objectContaining({
          success: reply,
          turnstile: expect.objectContaining({
            provider: "cap",
            replayDispatchedAt: midnight + 100,
          }),
        }),
      )
    },
  )

  it.each([
    "account changed",
    "receiver ready",
    "receiver never ready",
  ] as const)(
    "keeps an unavailable Cap receiver separate from a lost reply (%s)",
    async (scenario) => {
      const original = sendMessageMock.getMockImplementation()!
      const blocked = new Error("account unavailable")
      const admit = vi.fn(async () => {
        if (scenario === "account changed" && admit.mock.calls.length > 1)
          throw blocked
      })
      const deliveries: number[] = []
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action === RuntimeActionIds.ContentPerformTempWindowFetch) {
          deliveries.push(Date.now())
          if (deliveries.length === 1 || scenario === "receiver never ready")
            throw new Error("Receiving end does not exist")
        }
        return original(tabId, message)
      })
      const { pending, respond } = await startCapReplay(admit)
      const result = pending.catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(7000)
      if (scenario === "receiver ready") {
        expect(deliveries).toHaveLength(2)
        expect(respond).toHaveBeenCalledWith(
          expect.objectContaining({
            success: true,
            turnstile: expect.objectContaining({
              replayDispatchedAt: deliveries[1],
            }),
          }),
        )
      } else {
        if (scenario === "account changed") {
          expect(await result).toBe(blocked)
          expect(deliveries).toHaveLength(1)
        } else {
          expect(await result).toEqual(
            new Error("Receiving end does not exist"),
          )
        }
        expect(respond).not.toHaveBeenCalled()
      }
    },
  )

  it.each([
    {
      authType: AuthTypeEnum.Cookie,
      page: "https://example.invalid",
      api: "https://example.invalid",
    },
    {
      authType: AuthTypeEnum.AccessToken,
      page: "https://other.invalid",
      api: "https://example.invalid",
    },
    {
      authType: AuthTypeEnum.AccessToken,
      page: "https://example.invalid",
      api: "https://other.invalid",
    },
  ])(
    "withholds sign-in Cap outside the saved token origin ($authType, $page, $api)",
    async ({ authType, page, api }) => {
      const respond = vi.fn()
      const pending = fetchFromPool(
        {
          originUrl: "https://example.invalid",
          pageUrl: page + "/console/personal",
          fetchUrl: api + "/api/user/checkin",
          authType,
          requestId: "cap-boundary",
          allowSignInCap: true,
        },
        respond,
      )
      await settleTempContextReadiness()
      const { tabId } = createdContexts[0]!
      const wait = sendMessageMock.mock.calls.find(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentWaitForTurnstileToken,
      )
      expect(wait?.[1]).toBeDefined()
      expect(wait?.[1]).not.toHaveProperty("signInCapOrigin")
      contentWaits.get(tabId)!.resolve({
        success: true,
        status: TEMP_WINDOW_TURNSTILE_STATUSES.NotPresent,
      })
      await pending
      expect(respond).toHaveBeenCalledWith(
        expect.objectContaining({ success: false }),
      )
    },
  )

  it("checks admission after receiving the token before sending to the verification tab", async () => {
    const blocked = new Error("account unavailable")
    const beforeFetchDispatch = vi.fn().mockRejectedValue(blocked)
    const sendResponse = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://luna-ai.shop",
        pageUrl: "https://luna-ai.shop/points",
        fetchUrl: "https://luna-ai.shop/api/v1/user/points/check-in",
        fetchOptions: { method: "POST" },
        requestId: "guarded-checkin",
      },
      sendResponse,
      { beforeFetchDispatch },
    )
    await settleTempContextReadiness()
    expect(beforeFetchDispatch).not.toHaveBeenCalled()
    contentWaits.get(createdContexts[0]!.tabId)!.resolve({
      success: true,
      status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
      token: "verified",
      detection: { hasTurnstile: true, reasons: [], score: 1 },
    })
    await expect(pending).rejects.toBe(blocked)
    expect(beforeFetchDispatch).toHaveBeenCalledOnce()
    expect(sendResponse).not.toHaveBeenCalled()
    expect(
      sendMessageMock.mock.calls.some(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
      ),
    ).toBe(false)
  })

  it.each([
    "success",
    "uncertain",
    "wrong endpoint",
    "wrong origin",
    "wrong account",
    "wrong method",
    "wrong field",
    "wrong cookie store",
    "challenge document",
  ])(
    "returns the bound document outcome without posting in the verification tab (%s)",
    async (outcome) => {
      const sendResponse = vi.fn()
      const error = new Error("unconfirmed write")
      const origin = "https://luna-ai.shop"
      const fetchContext = {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        origin,
        tabId: 42,
        browserSession: { id: "lease", userId: "7" },
      } as const
      const resume = vi
        .spyOn(
          await import("~/services/apiService/sub2api/auth/browserSessionClient"),
          "resumeSub2ApiCheckInSession",
        )
        .mockResolvedValue(fetchContext)
      const post = vi
        .spyOn(
          await import("~/services/apiService/sub2api/checkin/lunaAiCheckIn"),
          "postLunaAiCheckIn",
        )
        .mockImplementation(async () => {
          if (outcome === "uncertain") throw error
          return { ok: true, status: 200, headers: {}, body: { awarded: true } }
        })
      const boundCheckIn = {
        request: {
          accountId: "saved",
          baseUrl: origin,
          siteType: SITE_TYPES.SUB2API,
          auth: { authType: AuthTypeEnum.Cookie, userId: "7" },
          directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
          currentTabFallback: API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
          fetchContext: { ...fetchContext, tabId: 42 },
        },
        beforeResume: vi.fn(),
        prepareDispatch: vi.fn().mockResolvedValue(vi.fn()),
      }
      const pending = fetchFromPool(
        {
          originUrl: origin,
          pageUrl:
            outcome === "wrong origin"
              ? "https://other.example/points"
              : origin + "/points",
          fetchUrl:
            origin +
            (outcome === "wrong endpoint"
              ? "/api/v1/keys"
              : "/api/v1/user/points/check-in"),
          fetchOptions: {
            method: outcome === "wrong method" ? "GET" : "POST",
            body: "{}",
            credentials: "omit",
          },
          requestId: "bound-checkin",
          cookieStoreId:
            outcome === "wrong cookie store" ? "other-store" : undefined,
          authType: AuthTypeEnum.Cookie,
          accountId: outcome === "wrong account" ? "other" : "saved",
          siteType: SITE_TYPES.SUB2API,
          turnstileTokenPlacement: "json-body",
          turnstileParamName:
            outcome === "wrong field" ? "other" : "turnstile_token",
        },
        sendResponse,
        { boundCheckIn },
      )
      await settleTempContextReadiness()
      const context = createdContexts[0]!
      if (outcome === "challenge document")
        boundCheckIn.request.fetchContext.tabId = context.tabId
      contentWaits.get(context.tabId)!.resolve({
        success: true,
        status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
        token: "verified",
        detection: { hasTurnstile: true, reasons: [], score: 1 },
      })
      if (outcome !== "success" && outcome !== "uncertain") {
        await expect(pending).rejects.toThrow("Invalid bound check-in task")
        expect(resume).not.toHaveBeenCalled()
        expect(post).not.toHaveBeenCalled()
        expect(sendResponse).not.toHaveBeenCalled()
        return
      }
      if (outcome === "uncertain") {
        await expect(pending).rejects.toBe(error)
        expect(sendResponse).not.toHaveBeenCalled()
      } else {
        await pending
        expect(sendResponse).toHaveBeenCalledWith(
          expect.objectContaining({ success: true, data: { awarded: true } }),
        )
      }
      expect(post).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ fetchContext }),
        "verified",
        expect.any(Function),
      )
      expect(
        sendMessageMock.mock.calls.some(
          ([, message]) =>
            message.action === RuntimeActionIds.ContentPerformTempWindowFetch,
        ),
      ).toBe(false)
    },
  )

  /** Starts one in-flight Turnstile fetch for a distinct origin. */
  it("keeps a usable default verification page without exploring its links", async () => {
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) =>
      message.action === RuntimeActionIds.ContentInspectCheckinPage
        ? { success: true, hasTarget: true, candidates: ["/daily"] }
        : original(tabId, message),
    )
    const response = vi.fn()
    const request = fetchFromPool(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/checkin",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        requestId: "widget-default",
        discoverCheckInPage: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
      },
      response,
    )
    await settleTempContextReadiness()
    const context = createdContexts[0]!
    contentWaits.get(context.tabId)!.resolve({
      success: true,
      status: "found",
      token: "token-default",
      detection: { hasTurnstile: true, reasons: [], score: 1 },
    })
    await request
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    )
    expect(
      tabsUpdateMock.mock.calls.some(
        ([, options]) => options?.url === "https://example.invalid/daily",
      ),
    ).toBe(false)
    expect(sendMessageMock).toHaveBeenCalledWith(
      context.tabId,
      expect.objectContaining({
        action: RuntimeActionIds.ContentInspectCheckinPage,
        acceptVerificationWidget: true,
      }),
    )
  })

  it("stops before verification when no candidate exposes a usable check-in control", async () => {
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) =>
      message.action === RuntimeActionIds.ContentInspectCheckinPage
        ? { success: true, hasTarget: false, candidates: [] }
        : original(tabId, message),
    )
    const reply = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/checkin",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        requestId: "no-checkin-widget",
        discoverCheckInPage: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
      },
      reply,
    )
    // Stop at the response without draining the pool's delayed cleanup timer.
    await advanceTempWindowTimersUntil(
      () => reply.mock.calls.length > 0,
      10_000,
    )
    expect(reply).toHaveBeenCalled()
    await pending
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        success: false,
        turnstile: expect.objectContaining({ status: "not_present" }),
      }),
    )
    expect(contentWaits.size).toBe(0)
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )
  })

  it("returns the discovered page for manual recovery when verification yields no token", async () => {
    const original = sendMessageMock.getMockImplementation()!
    let inspections = 0
    sendMessageMock.mockImplementation(async (tabId, message) =>
      message.action === RuntimeActionIds.ContentInspectCheckinPage
        ? {
            success: true,
            hasTarget: ++inspections > 1,
            candidates: ["/rewards?tab=daily"],
          }
        : original(tabId, message),
    )
    const reply = vi.fn()
    const pending = fetchFromPool(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/checkin",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        requestId: "recover-discovered-page",
        discoverCheckInPage: true,
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
      },
      reply,
    )
    // Advance discovery only until the content wait is registered. This test
    // still controls the verification timeout response below.
    await advanceTempWindowTimersUntil(() => contentWaits.size > 0, 10_000)
    expect(contentWaits.size).toBe(1)
    contentWaits.get(createdContexts[0]!.tabId)!.resolve({
      success: true,
      status: "timeout",
      detection: { hasTurnstile: true, reasons: [], score: 1 },
    })
    await pending
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        success: false,
        pageUrl: "https://example.invalid/rewards?tab=daily",
        turnstile: expect.objectContaining({ status: "timeout" }),
      }),
    )
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
      }),
    )
  })

  async function startTurnstileFetch(requestId: string, origin: string) {
    const sendResponse = vi.fn()
    const request = fetchFromPool(
      {
        originUrl: origin,
        pageUrl: `${origin}/checkin`,
        fetchUrl: `${origin}/api/checkin`,
        fetchOptions: { method: "POST" },
        requestId,
      },
      sendResponse,
    )

    await settleTempContextReadiness()
    return { request, sendResponse }
  }

  /** Asks the pool to present one waiting verification window. */
  async function presentAssist(
    requestId: string,
    options?: { forceFocus?: boolean },
  ) {
    return (await presentFromPool(requestId, options)) as PresentedAssist
  }

  async function finish(task: Awaited<ReturnType<typeof startTurnstileFetch>>) {
    for (const deferred of contentWaits.values())
      deferred.resolve({ success: false, status: "timeout" })
    await task.request
    await settleTempContextRelease()
  }

  it("keeps failed reminders in the background without enabling another channel", async () => {
    turnstileAssistPresentation = "page"
    const task = await startTurnstileFetch("req-failed", "https://a.invalid")
    expect(await presentAssist("req-failed")).toMatchObject({
      presented: false,
      reason: "notice_unavailable",
    })
    expect(focusedWindowIds()).toEqual([])
    expect(notificationCreateMock).not.toHaveBeenCalled()
    await finish(task)
  })

  it("sends both enabled reminders and clears the page reminder on completion", async () => {
    turnstileAssistPresentation = "both"
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValue({
      presented: true,
    })
    const task = await startTurnstileFetch("req-both", "https://a.invalid")
    expect(await presentAssist("req-both")).toMatchObject({
      presented: true,
      focused: false,
      channels: ["page", "system"],
    })
    expect(notificationCreateMock).toHaveBeenCalledWith(
      "all-api-hub:turnstile-assist:req-both",
      expect.objectContaining({
        iconUrl: "chrome-extension://test/icons/128.png",
        isClickable: true,
      }),
    )
    expect(focusedWindowIds()).toEqual([])
    await finish(task)
    expect(
      (globalThis as any).browser.runtime.sendMessage,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "req-both", dismiss: true }),
    )
  })

  it("does not use page reminders when only browser notifications are enabled", async () => {
    turnstileAssistPresentation = "notify"
    notificationCreateMock.mockResolvedValue(null)
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValue({
      presented: true,
    })
    const task = await startTurnstileFetch("req-system", "https://a.invalid")
    expect(await presentAssist("req-system")).toMatchObject({
      presented: false,
    })
    expect(
      (globalThis as any).browser.runtime.sendMessage,
    ).not.toHaveBeenCalled()
    expect(focusedWindowIds()).toEqual([])
    await finish(task)
  })

  it("stays quiet when both channels are disabled", async () => {
    turnstileAssistPresentation = "quiet"
    const task = await startTurnstileFetch("req-quiet", "https://a.invalid")
    expect(await presentAssist("req-quiet")).toMatchObject({
      presented: false,
      reason: "quiet",
    })
    expect(focusedWindowIds()).toEqual([])
    expect(notificationCreateMock).not.toHaveBeenCalled()
    await finish(task)
  })

  it("focuses verification only after the user clicks a browser notification", async () => {
    turnstileAssistPresentation = "notify"
    const task = await startTurnstileFetch("req-click", "https://a.invalid")
    expect(await presentAssist("req-click")).toMatchObject({
      presented: true,
      focused: false,
    })
    expect(focusedWindowIds()).toEqual([])
    const { setupTempWindowListeners } =
      await import("./tempWindowPoolTestAdapter")
    setupTempWindowListeners()
    notificationClickListeners.forEach((listener) =>
      listener("all-api-hub:turnstile-assist:req-click"),
    )
    await flushAssistWork()
    expect(focusedWindowIds()).toEqual([101])
    expect(sendMessageMock).toHaveBeenCalledWith(
      createdContexts[0]!.tabId,
      expect.objectContaining({
        action: "verificationAssistOpened",
        requestId: "req-click",
      }),
      expect.anything(),
    )
    await finish(task)
    notificationClickListeners.forEach((listener) =>
      listener("all-api-hub:turnstile-assist:req-click"),
    )
    await flushAssistWork()
    expect(focusedWindowIds()).toEqual([101])
  })

  it("validates request and context existence and failure handling during assist presentation", async () => {
    expect(await presentAssist("")).toEqual({
      presented: false,
      reason: "missing_request",
    })
    expect(await presentAssist("nonexistent")).toEqual({
      presented: false,
      reason: "missing_context",
    })

    const task = await startTurnstileFetch(
      "req-present-fail",
      "https://a.invalid",
    )
    windowsUpdateMock.mockRejectedValueOnce(new Error("window crashed"))
    expect(
      await presentAssist("req-present-fail", { forceFocus: true }),
    ).toEqual({
      presented: false,
      reason: "present_failed",
    })
    await finish(task)
  })

  it.each([
    "available",
    "unavailable",
    "quiet",
    "disabled",
    "expired",
    "expired during sleep",
    "removed",
  ])(
    "retries an undelivered authorization reminder once while live (%s)",
    async (mode) => {
      const { createTempContextTurnstileAssist } =
        await import("~/services/browsingContext/tempPage/turnstileAssist")
      const login = {
        tabId: 304,
        authorization: {
          site: "Gateway",
          account: "member",
          checkIn: true,
          provider: "GitHub",
          deadline: Date.now() + (mode === "expired" ? 2_000 : 25_000),
        },
      }
      let live = true
      const assist = createTempContextTurnstileAssist({
        getRequestContext: () => (live ? login : undefined),
        hasTab: () => true,
      })
      if (mode === "quiet") turnstileAssistPresentation = "quiet"
      const send = vi.fn().mockResolvedValue({ presented: false })
      Object.assign(globalThis.browser.runtime, { sendMessage: send })
      const delivery = assist.present("auth")
      await vi.advanceTimersByTimeAsync(1_000)
      expect(send).toHaveBeenCalledTimes(mode === "quiet" ? 0 : 1)
      if (mode === "available") send.mockResolvedValue({ presented: true })
      if (mode === "disabled") turnstileAssistPresentation = "quiet"
      if (mode === "removed") live = false
      if (mode === "expired during sleep")
        vi.setSystemTime(login.authorization.deadline)
      await vi.advanceTimersByTimeAsync(9_000)
      await expect(delivery).resolves.toMatchObject({
        presented: mode === "available",
      })
      expect(send).toHaveBeenCalledTimes(
        mode === "quiet"
          ? 0
          : ["available", "unavailable"].includes(mode)
            ? 2
            : 1,
      )
      expect(notificationCreateMock).not.toHaveBeenCalled()
      expect(windowsUpdateMock).not.toHaveBeenCalled()
    },
  )

  it.each(["expired", "context", "authorization"])(
    "rejects a stale notification after delivery without clearing a replacement (%s)",
    async (mode) => {
      const { createTempContextTurnstileAssist } =
        await import("~/services/browsingContext/tempPage/turnstileAssist")
      turnstileAssistPresentation = "notify"
      const authorization = {
        site: "Gateway",
        account: "member",
        checkIn: true,
        provider: "GitHub",
        deadline: Date.now() + 1_000,
      }
      let login = { tabId: 304, authorization }
      const assist = createTempContextTurnstileAssist({
        getRequestContext: () => login,
        hasTab: () => true,
      })
      const pending = createDeferred<string>()
      notificationCreateMock.mockReturnValueOnce(pending.promise)
      const delivery = assist.present("auth")
      await flushAssistWork()
      expect(notificationCreateMock).toHaveBeenCalledOnce()
      if (mode === "context") login = { ...login }
      if (mode === "authorization") login.authorization = { ...authorization }
      vi.setSystemTime(authorization.deadline)
      const id = "all-api-hub:turnstile-assist:auth"
      pending.resolve(id)
      await expect(delivery).resolves.toEqual({
        presented: false,
        reason: "missing_context",
      })
      if (mode === "expired")
        expect(notificationClearMock).toHaveBeenCalledWith(id)
      else expect(notificationClearMock).not.toHaveBeenCalled()
    },
  )

  it("rejects a late provider notice without removing the next reminder for the same login", async () => {
    const { setupTempWindowListeners } =
      await import("./tempWindowPoolTestAdapter")
    const {
      clearAuthorizationNotice,
      registerLoginVerificationContext,
      requestLoginVerificationAssist,
    } = await import("~/services/browserLogin/verificationContexts")
    setupTempWindowListeners()
    const handler = runtimeMessageListeners.at(-1)!
    const login = {
      tabId: 304,
      ownerWindowId: 999,
      reserveManualWait: vi.fn(),
      authorization: {
        site: "Gateway",
        account: "member",
        checkIn: false,
        provider: "GitHub",
        deadline: Date.now() + 45_000,
      },
    }
    const dispose = registerLoginVerificationContext("login", login)
    const delivery = createDeferred<{ presented: boolean }>()
    const send = vi
      .fn()
      .mockReturnValueOnce(delivery.promise)
      .mockResolvedValue({ presented: true })
    Object.assign(globalThis.browser.runtime, { sendMessage: send })
    const first = requestLoginVerificationAssist("login")
    await flushAssistWork()
    const firstId = send.mock.calls[0]![0].requestId
    const authorization = login.authorization
    clearAuthorizationNotice("login")
    login.authorization = { ...authorization, provider: "Linux DO" }
    await expect(requestLoginVerificationAssist("login")).resolves.toBe(true)
    const nextId = send.mock.calls.at(-1)![0].requestId
    delivery.resolve({ presented: true })
    await expect(first).resolves.toBe(false)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: firstId, dismiss: true }),
    )
    const open = async (requestId: string) => {
      const reply = vi.fn()
      handler(
        { action: RuntimeActionIds.TurnstileAssistOpen, requestId },
        {},
        reply,
      )
      await flushAssistWork()
      return reply.mock.calls[0]![0].presented
    }
    expect(await open(firstId)).toBe(false)
    expect(windowsUpdateMock).not.toHaveBeenCalled()
    expect(login.reserveManualWait).not.toHaveBeenCalled()
    windowsUpdateMock.mockRejectedValueOnce(new Error("focus refused"))
    expect(await open(nextId)).toBe(false)
    const retryId = send.mock.calls.at(-1)![0].requestId
    expect(retryId).not.toBe(nextId)
    expect(await open(nextId)).toBe(false)
    expect(await open(retryId)).toBe(true)
    expect(login.reserveManualWait).toHaveBeenCalledTimes(2)
    dispose()
  })

  it.each(["before", "lookup", "window", "tab"])(
    "stops focusing as soon as authorization ends (%s)",
    async (phase) => {
      const reserveManualWait = vi.fn(() => Date.now() + 45_000)
      const login = {
        tabId: 304,
        ownerWindowId: phase === "lookup" ? undefined : 999,
        reserveManualWait,
        authorization: {
          site: "Site",
          account: "member",
          checkIn: false,
          provider: "GitHub",
          deadline: Date.now() + 10,
        },
      }
      const assist = createTempContextTurnstileAssist({
        getRequestContext: () => login,
        hasTab: () => true,
      })
      const focus = createDeferred<void>()
      if (phase === "before") await vi.advanceTimersByTimeAsync(11)
      if (phase === "lookup")
        tabsGetMock.mockReturnValueOnce(
          focus.promise.then(() => ({ windowId: 999 })),
        )
      if (phase === "window")
        windowsUpdateMock.mockReturnValueOnce(focus.promise)
      if (phase === "tab") tabsUpdateMock.mockReturnValueOnce(focus.promise)
      const result = assist.present("login", { forceFocus: true })
      await vi.advanceTimersByTimeAsync(45_001)
      focus.resolve()
      await expect(result).resolves.toMatchObject({
        presented: false,
        reason: "missing_context",
      })
      expect(windowsUpdateMock).toHaveBeenCalledTimes(
        phase === "before" || phase === "lookup" ? 0 : 1,
      )
      expect(tabsUpdateMock).toHaveBeenCalledTimes(phase === "tab" ? 1 : 0)
      expect(reserveManualWait).toHaveBeenCalledTimes(
        phase === "before" ? 0 : 1,
      )
    },
  )

  it.each(["provider", "removed", "replaced"])(
    "stops a pending site Open when the context changes (%s)",
    async (phase) => {
      const reserveManualWait = vi.fn()
      const login = { tabId: 304, ownerWindowId: 999, reserveManualWait }
      let current: typeof login | undefined = login
      const assist = createTempContextTurnstileAssist({
        getRequestContext: () => current,
        hasTab: () => true,
      })
      windowsUpdateMock.mockImplementationOnce(async () => {
        if (phase === "provider")
          Object.assign(login, {
            authorization: { deadline: Date.now() + 45_000 },
          })
        else current = phase === "removed" ? undefined : { ...login }
      })
      await expect(
        assist.present("login", { forceFocus: true }),
      ).resolves.toMatchObject({ presented: false })
      expect(tabsUpdateMock).not.toHaveBeenCalled()
      expect(reserveManualWait).not.toHaveBeenCalled()
    },
  )

  it("activates the waiting tab when no owning window is available", async () => {
    const tab = { tabId: 304 }
    const assist = createTempContextTurnstileAssist({
      getRequestContext: () => tab,
      hasTab: () => true,
    })
    await expect(
      assist.present("tab-only", { forceFocus: true }),
    ).resolves.toMatchObject({ presented: true })
    expect(windowsUpdateMock).not.toHaveBeenCalled()
    expect(tabsUpdateMock).toHaveBeenCalledWith(304, { active: true })
  })

  it.each([
    "disconnect",
    "accepted",
    "refused",
    "expired",
    "loading",
    "failed",
    "unloaded",
    "closed",
  ])(
    "isolates page-owned OAuth labels and waits for the login owner (%s)",
    async (mode) => {
      const addListener = vi.fn()
      const runtime = globalThis.browser.runtime
      Object.assign(runtime, { onConnect: { addListener } })
      const { setupTempWindowListeners } =
        await import("./tempWindowPoolTestAdapter")
      const { LOGIN_NOTICE_PORT, hasLoginVerificationTab } =
        await import("~/services/browserLogin/verificationContexts")
      setupTempWindowListeners()
      const connect = addListener.mock.calls[0]![0]
      const port = {
        name: LOGIN_NOTICE_PORT,
        disconnect: vi.fn(),
        postMessage: vi.fn(),
        onDisconnect: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
      }
      connect({ ...port, name: "another-port" })
      expect(port.disconnect).not.toHaveBeenCalled()
      connect({ ...port, sender: { url: "https://external.invalid/" } })
      expect(port.disconnect).toHaveBeenCalledOnce()
      expect(port.onMessage.addListener).not.toHaveBeenCalled()
      connect({
        ...port,
        sender: { url: "chrome-extension://test/options.html" },
      })
      tabsQueryMock.mockResolvedValue([{ id: 999 }])
      sendMessageMock.mockResolvedValue({ presented: true })
      const authorization = {
        site: "Gateway",
        account: "member",
        checkIn: false,
        provider: "GitHub",
        deadline: Date.now() + 45_000,
      }
      const receive = port.onMessage.addListener.mock.calls[0]![0]
      const disconnect = port.onDisconnect.addListener.mock.calls[0]![0]
      receive({ tabId: 304 })
      if (mode === "unloaded") {
        disconnect()
        expect(runtime.sendMessage).not.toHaveBeenCalled()
        return
      }
      if (mode === "failed")
        getPreferencesMock.mockRejectedValueOnce(new Error("unavailable"))
      receive({
        tabId: 304,
        ownerWindowId: 999,
        authorization,
      })
      expect(hasLoginVerificationTab(304)).toBe(false)
      if (mode === "loading") {
        disconnect()
        await vi.advanceTimersByTimeAsync(0)
        expect(port.postMessage).not.toHaveBeenCalled()
        return
      }
      const probe = vi.fn()
      runtimeMessageListeners.at(-1)!(
        { action: RuntimeActionIds.TurnstileReadPageApi },
        { tab: { id: 304 } },
        probe,
      )
      await vi.advanceTimersByTimeAsync(0)
      expect(probe).toHaveBeenCalledWith({
        success: false,
        token: null,
        hasApi: false,
      })
      if (mode === "failed") {
        expect(port.postMessage).toHaveBeenCalledWith({ presented: false })
        disconnect()
        return
      }
      receive({ keepAlive: true })
      expect(port.postMessage).toHaveBeenCalledWith({ presented: true })
      expect(runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ authorization }),
      )
      const [tabId, message] = sendMessageMock.mock.calls[0]!
      expect(tabId).toBe(999)
      expect(message).toEqual({
        action: RuntimeActionIds.TurnstileAssistPageNotice,
        reason: "login",
        requestId: expect.any(String),
      })
      if (mode === "closed") {
        port.postMessage.mockImplementationOnce(() => {
          throw new Error("page closed")
        })
        await expect(
          presentAssist(message.requestId, { forceFocus: true }),
        ).resolves.toMatchObject({ presented: false })
        disconnect()
      } else if (mode === "disconnect") disconnect()
      else {
        // A system notification and a page action may be clicked together.
        const opened = Promise.all([
          presentAssist(message.requestId, { forceFocus: true }),
          presentAssist(message.requestId, { forceFocus: true }),
        ])
        await vi.advanceTimersByTimeAsync(0)
        expect(windowsUpdateMock).not.toHaveBeenCalled()
        expect(tabsUpdateMock).not.toHaveBeenCalled()
        expect(port.postMessage).toHaveBeenCalledWith({ open: true })
        expect(port.postMessage).toHaveBeenCalledTimes(2)
        if (mode === "accepted") receive({ accepted: true })
        else if (mode === "refused") receive({ accepted: false })
        else disconnect()
        if (mode === "refused")
          await expect(opened).resolves.toMatchObject([
            { reason: "focus_failed" },
            { reason: "focus_failed" },
          ])
        await expect(opened).resolves.toMatchObject([
          { presented: mode === "accepted" },
          { presented: mode === "accepted" },
        ])
      }
      expect(
        sendMessageMock.mock.calls.some(
          ([, notice]) =>
            notice.dismiss && notice.requestId === message.requestId,
        ),
      ).toBe(true)
      await expect(presentAssist(message.requestId)).resolves.toMatchObject({
        presented: false,
        reason: "missing_context",
      })
    },
  )

  it("falls back to focused window and active tab when runtime message is not presented", async () => {
    turnstileAssistPresentation = "page"
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValue({
      presented: false,
    })
    tabsQueryMock.mockImplementation(
      async (query?: {
        windowId?: number
        active?: boolean
        lastFocusedWindow?: boolean
      }) => {
        if (query?.windowId != null) {
          const match = createdContexts.find(
            (item) => item.windowId === query.windowId,
          )
          return match ? [{ id: match.tabId }] : []
        }
        if (query?.active) return [{ id: 999 }]
        return []
      },
    )
    sendMessageMock.mockImplementation(
      async (tabId: number, message: { action: string }) => {
        if (message.action === RuntimeActionIds.TurnstileAssistPageNotice) {
          return { presented: true }
        }
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken: {
            const deferred = createDeferred<any>()
            contentWaits.set(tabId, deferred)
            return deferred.promise
          }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return { success: true, status: 200, data: { success: true } }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const task = await startTurnstileFetch(
      "req-tab-fallback",
      "https://a.invalid",
    )
    const assistResult = await presentAssist("req-tab-fallback")
    expect(assistResult).toMatchObject({
      presented: true,
      channels: ["page"],
    })
    expect(sendMessageMock).toHaveBeenCalledWith(
      999,
      expect.objectContaining({
        action: RuntimeActionIds.TurnstileAssistPageNotice,
        requestId: "req-tab-fallback",
      }),
      expect.anything(),
    )

    await finish(task)
    expect(sendMessageMock).toHaveBeenCalledWith(
      999,
      expect.objectContaining({
        action: RuntimeActionIds.TurnstileAssistPageNotice,
        requestId: "req-tab-fallback",
        dismiss: true,
      }),
      expect.anything(),
    )
  })

  it("handles turnstile assist runtime messages for assist requests, probe api, and user click open", async () => {
    const { setupTempWindowListeners } =
      await import("./tempWindowPoolTestAdapter")
    setupTempWindowListeners()
    const handler = runtimeMessageListeners[0]!

    // Unrecognized action
    expect(handler({ action: "unknown_action" }, {}, vi.fn())).toBeUndefined()

    const task = await startTurnstileFetch("req-msg", "https://a.invalid")

    // 1. TurnstileRequestUserAssist
    const replyUserAssist = vi.fn()
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValue({
      presented: true,
    })
    expect(
      handler(
        {
          action: RuntimeActionIds.TurnstileRequestUserAssist,
          requestId: "req-msg",
        },
        {},
        replyUserAssist,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(replyUserAssist).toHaveBeenCalledWith(
      expect.objectContaining({ presented: true }),
    )

    // 2. TurnstileReadPageApi
    const replyProbe = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileReadPageApi, allowExecute: true },
        { tab: { id: 201 } },
        replyProbe,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(replyProbe).toHaveBeenCalledWith({
      success: true,
      token: "token-from-probe",
      hasApi: true,
    })

    // Status-only reads never return the page token to the extension.
    ;(globalThis as any).browser.scripting.executeScript.mockResolvedValueOnce([
      { result: { hasApi: true, hasToken: true, executed: false } },
    ])
    const replyStatusOnly = vi.fn()
    expect(
      handler(
        {
          action: RuntimeActionIds.TurnstileReadPageApi,
          allowExecute: true,
          statusOnly: true,
        },
        { tab: { id: 201 } },
        replyStatusOnly,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(replyStatusOnly).toHaveBeenCalledWith({
      success: true,
      hasApi: true,
      hasToken: true,
      executed: false,
    })
    expect(replyStatusOnly.mock.calls[0]?.[0]).not.toHaveProperty("token")

    // Probe missing tab
    const replyProbeMissing = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileReadPageApi },
        { tab: { id: 999 } },
        replyProbeMissing,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(replyProbeMissing).toHaveBeenCalledWith({
      success: false,
      token: null,
      hasApi: false,
    })

    const missingStatus = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileReadPageApi, statusOnly: true },
        { tab: { id: 999 } },
        missingStatus,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(missingStatus).toHaveBeenCalledWith({
      success: false,
      hasApi: false,
      hasToken: false,
    })

    // 3. TurnstileAssistOpen - missing notice
    const replyOpenMissing = vi.fn()
    expect(
      handler(
        {
          action: RuntimeActionIds.TurnstileAssistOpen,
          requestId: "no-notice",
        },
        {},
        replyOpenMissing,
      ),
    ).toBe(true)
    expect(replyOpenMissing).toHaveBeenCalledWith({
      presented: false,
      reason: "missing_notice",
    })

    // 4. TurnstileAssistOpen - with notice registered via tab fallback
    tabsQueryMock.mockImplementation(
      async (query?: { windowId?: number; active?: boolean }) => {
        if (query?.active) return [{ id: 999 }]
        return []
      },
    )
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValue({
      presented: false,
    })
    const prevSendMessage = sendMessageMock.getMockImplementation()
    sendMessageMock.mockImplementation(
      async (tabId: number, message: { action: string }, ...args) => {
        if (message.action === RuntimeActionIds.TurnstileAssistPageNotice) {
          return { presented: true }
        }
        return (prevSendMessage as ((...args: any[]) => any) | undefined)?.(
          tabId,
          message,
          ...args,
        )
      },
    )
    await presentAssist("req-msg")

    // Mismatched sender tab
    const replyMismatch = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileAssistOpen, requestId: "req-msg" },
        { tab: { id: 888 } },
        replyMismatch,
      ),
    ).toBe(true)
    expect(replyMismatch).toHaveBeenCalledWith({
      presented: false,
      reason: "missing_notice",
    })

    // Matching sender tab
    const replyMatch = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileAssistOpen, requestId: "req-msg" },
        { tab: { id: 999 } },
        replyMatch,
      ),
    ).toBe(true)
    await flushAssistWork()
    expect(replyMatch).toHaveBeenCalledWith(
      expect.objectContaining({ presented: true, focused: true }),
    )
    expect(focusedWindowIds()).toContain(101)

    await finish(task)
  })

  it("ignores notification clicks with unrelated notification IDs", async () => {
    const { setupTempWindowListeners } =
      await import("./tempWindowPoolTestAdapter")
    setupTempWindowListeners()
    notificationClickListeners.forEach((listener) =>
      listener("unrelated-notification-id"),
    )
    await flushAssistWork()
    expect(focusedWindowIds()).toEqual([])
  })

  it("covers turnstile assist edge cases for detached contexts, tab resolution, and notice handling", async () => {
    // 1. Line 90: clearNotification rejection in drop
    clearNotificationMock.mockRejectedValueOnce(new Error("clear failed"))
    const assist = createTempContextTurnstileAssist({
      getRequestContext: () => undefined,
      hasTab: () => false,
    })
    expect(() => assist.drop("req-drop")).not.toThrow()
    await Promise.resolve()

    // 2. Lines 134, 136, 137: context without ownerWindowId resolving window from getTab
    tabsGetMock.mockResolvedValueOnce({ id: 301, windowId: 777 })
    const tabOnlyContext: any = { tabId: 301 }
    const assistTabOnly = createTempContextTurnstileAssist({
      getRequestContext: () => tabOnlyContext,
      hasTab: () => true,
    })
    const forceFocusRes = await assistTabOnly.present("req-no-win", {
      forceFocus: true,
    })
    expect(forceFocusRes).toMatchObject({ presented: true, focused: true })
    expect(windowsUpdateMock).toHaveBeenCalledWith(777, expect.anything())

    // 3. Lines 176, 177: context detachment during deliverTurnstileAssistNotice
    turnstileAssistPresentation = "page"
    let detachableContext: any = { tabId: 302, ownerWindowId: 888 }
    const assistDetachable = createTempContextTurnstileAssist({
      getRequestContext: () => detachableContext,
      hasTab: () => true,
    })
    ;(globalThis as any).browser.runtime.sendMessage.mockImplementationOnce(
      async () => {
        detachableContext = undefined
        return { presented: true }
      },
    )
    const detachedRes = await assistDetachable.present("req-detach")
    expect(detachedRes).toEqual({ presented: false, reason: "missing_context" })

    // 4. Line 197: context missing immediately after clearAssistNotice during forceFocus
    let getContextCall = 0
    const assistVolatile = createTempContextTurnstileAssist({
      getRequestContext: () => {
        getContextCall++
        return getContextCall === 1 ? ({ tabId: 303 } as any) : undefined
      },
      hasTab: () => true,
    })
    const volatileRes = await assistVolatile.present("req-volatile", {
      forceFocus: true,
    })
    expect(volatileRes).toEqual({ presented: false, reason: "missing_context" })

    // 5. Line 65: queryTabs error in notifyCurrentPage
    tabsQueryMock.mockRejectedValueOnce(new Error("tabs query failed"))
    ;(globalThis as any).browser.runtime.sendMessage.mockResolvedValueOnce({
      presented: false,
    })
    const assistQueryFail = createTempContextTurnstileAssist({
      getRequestContext: () => ({ tabId: 304, ownerWindowId: 999 }) as any,
      hasTab: () => true,
    })
    const failRes = await assistQueryFail.present("req-query-fail")
    expect(failRes).toMatchObject({
      presented: false,
      reason: "notice_unavailable",
    })

    // 6. Line 275: TurnstileAssistOpen with non-string requestId
    assist.setup()
    const lastHandler =
      runtimeMessageListeners[runtimeMessageListeners.length - 1]!
    const replyNonString = vi.fn()
    expect(
      lastHandler(
        { action: RuntimeActionIds.TurnstileAssistOpen, requestId: 12345 },
        {},
        replyNonString,
      ),
    ).toBe(true)
    expect(replyNonString).toHaveBeenCalledWith({
      presented: false,
      reason: "missing_notice",
    })
  })
  it.each(["login-session", "login"] as const)(
    "delivers the matching native login reminder for %s",
    async (reason) => {
      turnstileAssistPresentation = TURNSTILE_ASSIST_PRESENTATIONS.Notify
      const { createTempContextTurnstileAssist: createAssist } =
        await import("~/services/browsingContext/tempPage/turnstileAssist")
      const assist = createAssist({
        getRequestContext: () => ({ tabId: 304, ownerWindowId: 999, reason }),
        hasTab: () => true,
      })
      await expect(assist.present("login-reminder")).resolves.toMatchObject({
        presented: true,
      })
      expect(notificationCreateMock).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          message:
            reason === "login-session"
              ? "shieldBypass:notification.loginSessionBody"
              : "shieldBypass:notification.loginAssistBody",
        }),
      )
    },
  )
  it.each([
    [{ requestId: undefined }, {}],
    [{ requestId: "missing" }, {}],
    [{ requestId: "owned" }, { tab: { id: 999 } }],
  ])("rejects unsolicited login assistance %j", (request, sender) => {
    const assist = createTempContextTurnstileAssist({
      getRequestContext: (id) => (id === "owned" ? { tabId: 304 } : undefined),
      hasTab: () => true,
    })
    assist.setup()
    const handler = runtimeMessageListeners[runtimeMessageListeners.length - 1]!
    const reply = vi.fn()
    expect(
      handler(
        { action: RuntimeActionIds.TurnstileRequestUserAssist, ...request },
        sender,
        reply,
      ),
    ).toBe(true)
    expect(reply).toHaveBeenCalledExactlyOnceWith({
      presented: false,
      reason: "missing_context",
    })
    expect(notificationCreateMock).not.toHaveBeenCalled()
    expect(windowsUpdateMock).not.toHaveBeenCalled()
  })
})
