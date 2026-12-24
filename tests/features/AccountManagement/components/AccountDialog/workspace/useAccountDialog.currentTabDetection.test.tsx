import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import {
  PROTECTION_BYPASS_EXECUTION_VERSION,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { isRecord } from "~/utils/core/object"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const originalBrowser = globalThis.browser

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve
  })

  return { promise, resolve }
}

const {
  mockGetSiteName,
  mockGetActiveTabs,
  mockGetAllAccountsOrThrow,
  mockAutoDetectAccount,
  mockValidateAndSaveAccount,
  mockWithProtectionBypassUserCommand,
  onTabActivatedMock,
  onTabUpdatedMock,
  mockUserPreferencesContext,
} = vi.hoisted(() => ({
  mockGetSiteName: vi.fn(),
  mockGetActiveTabs: vi.fn(),
  mockGetAllAccountsOrThrow: vi.fn(),
  mockAutoDetectAccount: vi.fn(),
  mockValidateAndSaveAccount: vi.fn(),
  mockWithProtectionBypassUserCommand: vi.fn(),
  onTabActivatedMock: vi.fn(),
  onTabUpdatedMock: vi.fn(),
  mockUserPreferencesContext: {
    current: {
      warnOnDuplicateAccountAdd: true,
      managedSiteType: "new-api",
      autoFillCurrentSiteUrlOnAccountAdd: false,
    },
  },
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({
    openWithAccount: vi.fn(),
    openDefaultTokenQuickCreateDialogForAccount: vi.fn(),
  }),
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()

  return {
    ...actual,
    useUserPreferencesContext: () => mockUserPreferencesContext.current,
  }
})

vi.mock("~/services/accounts/accountAutoDetection", () => ({
  autoDetectAccount: mockAutoDetectAccount,
}))

vi.mock("~/services/accounts/identity/siteName", () => ({
  getSiteName: mockGetSiteName,
}))

vi.mock(
  "~/services/accounts/editing/accountCreation",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/editing/accountCreation")
      >()
    return {
      ...actual,
      validateAndSaveAccount: mockValidateAndSaveAccount,
    }
  },
)

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow: mockGetAllAccountsOrThrow },
}))
vi.mock("~/services/accounts/accountStorage/accountRefresh", () => ({
  accountRefresh: { refreshAccount: vi.fn() },
}))

vi.mock("~/services/protectionBypass/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/protectionBypass/client")>()
  return {
    ...actual,
    withProtectionBypassUserCommand: mockWithProtectionBypassUserCommand,
  }
})

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return {
    ...actual,
    getActiveTabs: mockGetActiveTabs,
    onTabActivated: onTabActivatedMock,
    onTabUpdated: onTabUpdatedMock,
  }
})
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: vi.fn() }
})

describe("useAccountDialog current tab detection", () => {
  const renderAccountDialogHook = (
    props: Parameters<typeof useAccountDialog>[0],
  ) =>
    renderHook(() => useAccountDialog(props), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPreferencesContext.current = {
      warnOnDuplicateAccountAdd: true,
      managedSiteType: "new-api",
      autoFillCurrentSiteUrlOnAccountAdd: false,
    }

    const queryMock = vi.fn(async () => [])
    ;(globalThis as any).browser = {
      ...originalBrowser,
      tabs: {
        ...(originalBrowser?.tabs ?? {}),
        query: queryMock,
        sendMessage: vi.fn(),
      },
    }

    mockGetSiteName.mockResolvedValue("Detected Site")
    mockGetActiveTabs.mockImplementation(async () => {
      const query = (globalThis as any).browser?.tabs?.query
      if (typeof query !== "function") {
        return []
      }

      try {
        const tabs = await query({ active: true, currentWindow: true })
        if (tabs?.length) {
          return tabs
        }
      } catch {
        // Mirror getActiveTabs fallback behavior for tests that model Firefox Android.
      }

      try {
        return (await query({ active: true })) ?? []
      } catch {
        return []
      }
    })
    onTabActivatedMock.mockImplementation(() => () => {})
    onTabUpdatedMock.mockImplementation(() => () => {})
    mockGetAllAccountsOrThrow.mockResolvedValue([])
    mockValidateAndSaveAccount.mockResolvedValue({
      success: true,
      accountId: "saved-account",
    })
    mockAutoDetectAccount.mockResolvedValue({
      success: false,
      message: "not detected",
    })
    mockWithProtectionBypassUserCommand.mockImplementation(
      async (
        command: unknown,
        surface: unknown,
        work: (execution: unknown) => Promise<unknown>,
      ) =>
        work({
          version: PROTECTION_BYPASS_EXECUTION_VERSION,
          kind: "user_command",
          command,
          surface,
        }),
    )
  })

  it.each([false, true])(
    "settles delayed Cookie detection with a changed URL: %s",
    async (changeUrl) => {
      let finishImport!: (value: unknown) => void
      vi.mocked(sendRuntimeMessage).mockImplementation((message) =>
        typeof message === "object" &&
        message !== null &&
        "action" in message &&
        message.action ===
          RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie
          ? new Promise((resolve) => {
              finishImport = resolve
            })
          : Promise.resolve(undefined),
      )
      mockAutoDetectAccount.mockResolvedValueOnce({
        success: true,
        data: {
          siteType: SITE_TYPES.CUBENCE,
          siteName: "Cubence",
          userId: "7",
          username: "member",
          accessToken: "",
          authType: AuthTypeEnum.Cookie,
          balance: 1,
          exchangeRate: 7,
          checkIn: buildCheckInConfig(),
        },
      })
      const { result } = renderAccountDialogHook({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      })
      await act(async () => {
        result.current.handlers.handleUrlChange("https://cubence.com")
      })
      let detection!: Promise<void>
      act(() => {
        detection = result.current.handlers.handleAutoDetect()
      })
      await waitFor(() => expect(finishImport).toBeTypeOf("function"))
      if (changeUrl) {
        act(() =>
          result.current.handlers.handleUrlChange("https://other.example.com"),
        )
      }
      await act(async () => {
        finishImport({ success: true, data: "token=fixture" })
        await detection
      })
      expect(result.current.state.isDetected).toBe(!changeUrl)
      expect(result.current.state.userId).toBe(changeUrl ? "" : "7")
      expect(result.current.state.cookieAuthSessionCookie).toBe(
        changeUrl ? "" : "token=fixture",
      )
      expect(result.current.state.url).toBe(
        changeUrl ? "https://other.example.com" : "https://cubence.com",
      )
    },
  )

  it("preserves a Cookie edited while site detection is still pending", async () => {
    let finishDetection!: (value: unknown) => void
    mockAutoDetectAccount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishDetection = resolve
        }),
    )
    vi.mocked(sendRuntimeMessage).mockResolvedValue({
      success: true,
      data: "token=browser",
    })
    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
    })
    act(() => result.current.handlers.handleUrlChange("https://cubence.com"))
    let detection!: Promise<void>
    act(() => {
      detection = result.current.handlers.handleAutoDetect()
    })
    await waitFor(() => expect(finishDetection).toBeTypeOf("function"))
    act(() =>
      result.current.setters.setCookieAuthSessionCookie(
        "token=manually-edited",
      ),
    )
    await act(async () => {
      finishDetection({
        success: true,
        data: {
          siteType: SITE_TYPES.CUBENCE,
          siteName: "Cubence",
          userId: "7",
          username: "member",
          accessToken: "",
          authType: AuthTypeEnum.Cookie,
          balance: 1,
          exchangeRate: 7,
          checkIn: buildCheckInConfig(),
        },
      })
      await detection
    })
    expect(result.current.state.cookieAuthSessionCookie).toBe(
      "token=manually-edited",
    )
    expect(
      vi
        .mocked(sendRuntimeMessage)
        .mock.calls.filter(
          ([message]) =>
            isRecord(message) &&
            message.action ===
              RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie,
        ),
    ).toHaveLength(0)
  })

  it("clears website-bound evidence after a fresh unbound Sub2API detection", async () => {
    const detected = {
      username: "User",
      accessToken: "access",
      userId: "17",
      exchangeRate: 7,
      siteName: "Sub2API",
      siteType: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    }
    mockAutoDetectAccount
      .mockResolvedValueOnce({
        kind: "detected",
        success: true,
        data: { ...detected, sub2apiWebsiteSessionBound: true },
      })
      .mockResolvedValueOnce({
        kind: "detected",
        success: true,
        data: detected,
      })
    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })
    await act(async () =>
      result.current.setters.setUrl("https://sub2api.example"),
    )
    await act(async () => result.current.handlers.handleAutoDetect())
    expect(result.current.state.isWebsiteSessionBound).toBe(true)
    await act(async () => result.current.handlers.handleAutoDetect())
    expect(result.current.state.isWebsiteSessionBound).toBe(false)
  })

  it("keeps website ownership evidence when detection returns a recoverable failure", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "manual-action-required",
      success: false,
      message: "Recovery required",
      recoveryData: {
        siteType: SITE_TYPES.SUB2API,
        userId: "17",
        accessToken: "website-access",
        sub2apiWebsiteSessionBound: true,
      },
    })
    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
    })
    await act(async () =>
      result.current.setters.setUrl("https://sub2api.example"),
    )
    await act(async () => result.current.handlers.handleAutoDetect())
    expect(result.current.state.isWebsiteSessionBound).toBe(true)
    expect(result.current.state.accessToken).toBe("website-access")
  })

  it("passes the detected Kimi refresh session to account creation", async () => {
    const auth = {
      refreshToken: "refresh",
      organizationId: "org",
      tokenExpiresAt: 123,
    }
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: true,
      message: "detected",
      data: {
        username: "User",
        accessToken: "access",
        userId: "user",
        exchangeRate: 7,
        siteName: "Kimi",
        siteType: SITE_TYPES.KIMI_GLOBAL,
        authType: AuthTypeEnum.AccessToken,
        kimiOpenPlatformAuth: auth,
        checkIn: buildCheckInConfig(),
      },
    })
    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })
    await act(async () =>
      result.current.setters.setUrl("https://platform.kimi.ai"),
    )
    await act(async () => result.current.handlers.handleAutoDetect())
    await act(async () => result.current.handlers.handleSaveAccount())
    expect(mockValidateAndSaveAccount).toHaveBeenCalledOnce()
    expect(
      mockValidateAndSaveAccount.mock.calls[0]?.[0]?.options,
    ).toMatchObject({
      kimiOpenPlatformAuth: auth,
    })
  })

  it("runs explicit auto-detect under one detect-account intent", async () => {
    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await act(async () => {
      result.current.setters.setUrl("https://example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledWith(
      "detect_account",
      expect.any(String),
      expect.any(Function),
    )
    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://example.invalid",
      AuthTypeEnum.AccessToken,
      userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
        "background",
      ),
      undefined,
      { isCurrent: expect.any(Function) },
    )
  })

  it("loads the current tab url and derived site name for add mode", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 1,
        url: "https://api.example.com/path?q=1",
      },
    ])
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 1,
        url: "https://api.example.com/path?q=1",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe("https://api.example.com")
      expect(result.current.state.siteName).toBe("Detected Site")
    })
  })

  it("falls back to active-tab queries when currentWindow lookups fail", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockImplementation(async (queryInfo) => {
      if (queryInfo?.currentWindow) {
        throw new Error("currentWindow unsupported")
      }

      return [
        {
          id: 2,
          url: "https://fallback.example.com/dashboard",
        },
      ]
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://fallback.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })
  })

  it("clears stale current-tab detection when fallback active-tab lookup returns no tab", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 13,
        url: "https://initial.example.com/path",
      },
    ])
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 13,
        url: "https://initial.example.com/path",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })

    tabsQueryMock.mockImplementation(async (queryInfo) => {
      if (queryInfo?.currentWindow) {
        throw new Error("currentWindow unsupported")
      }

      return []
    })

    await act(async () => {
      await activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
  })

  it("clears current-tab detection when the active tab URL cannot be parsed", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 5,
        url: "not a url",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
    expect(mockGetSiteName).not.toHaveBeenCalled()
  })

  it("clears current-tab detection when the primary active-tab lookup returns no tab", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
    expect(mockGetSiteName).not.toHaveBeenCalled()
  })

  it("clears current-tab detection when the primary active-tab lookup returns a tab without a URL", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([{ id: 16 }])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
    expect(mockGetSiteName).not.toHaveBeenCalled()
  })

  it("clears current-tab detection when active-tab lookup fails", async () => {
    mockGetActiveTabs.mockRejectedValueOnce(new Error("tabs unavailable"))

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
    expect(mockGetSiteName).not.toHaveBeenCalled()
  })

  it("clears current-tab detection when fallback finds a non-http tab", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 14,
        url: "https://initial.example.com/path",
      },
    ])
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 14,
        url: "https://initial.example.com/path",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })

    tabsQueryMock.mockImplementation(async (queryInfo) => {
      if (queryInfo?.currentWindow) {
        throw new Error("currentWindow unsupported")
      }

      return [
        {
          id: 14,
          url: "chrome://extensions",
        },
      ]
    })

    await act(async () => {
      await activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
  })

  it("clears current-tab detection when fallback active-tab lookup returns a tab without a URL", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 15,
        url: "https://initial.example.com/path",
      },
    ])
    tabsQueryMock.mockResolvedValueOnce([
      {
        id: 15,
        url: "https://initial.example.com/path",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })

    tabsQueryMock.mockImplementation(async (queryInfo) => {
      if (queryInfo?.currentWindow) {
        throw new Error("currentWindow unsupported")
      }

      return [{ id: 15 }]
    })

    await act(async () => {
      await activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })
  })

  it("ignores non-http tabs and only refreshes on tab updates for the active tab", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activeTab = {
      id: 3,
      url: "chrome://extensions",
    }
    tabsQueryMock.mockImplementation(async () => [activeTab])

    mockGetActiveTabs.mockImplementation(async () => {
      const query = (globalThis as any).browser?.tabs?.query
      if (typeof query !== "function") {
        return []
      }

      try {
        const tabs = await query({ active: true, currentWindow: true })
        if (tabs?.length) {
          return tabs
        }
      } catch {
        // Mirror getActiveTabs fallback behavior for tests that model Firefox Android.
      }

      try {
        return (await query({ active: true })) ?? []
      } catch {
        return []
      }
    })

    let updatedListener: ((tabId: number) => void | Promise<void>) | undefined
    onTabUpdatedMock.mockImplementation((listener) => {
      updatedListener = listener
      return () => {}
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
      expect(result.current.state.siteName).toBe("")
    })

    await act(async () => {
      await updatedListener?.(123)
    })

    expect(result.current.state.currentTabUrl).toBeNull()
    expect(mockGetSiteName).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 123 }),
    )

    await waitFor(() => {
      expect(mockGetSiteName).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: 4 }),
      )
    })

    activeTab = {
      id: 4,
      url: "https://active.example.com/dashboard",
    }

    await act(async () => {
      await updatedListener?.(4)
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://active.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })
  })

  it("reuses the detected current-tab origin when the user chooses it", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 6,
        url: "https://picked.example.com/path?q=1",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://picked.example.com",
      )
    })

    await act(async () => {
      result.current.handlers.handleUseCurrentTabUrl()
    })

    expect(result.current.state.url).toBe("https://picked.example.com")
  })

  it("applies URL auth defaults when the user chooses the current tab", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 7,
        url: "https://anyrouter.top/console",
      },
    ])

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe("https://anyrouter.top")
    })

    await act(async () => {
      result.current.handlers.handleUseCurrentTabUrl()
    })

    expect(result.current.state.url).toBe("https://anyrouter.top")
    expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
  })

  it("warns about duplicate AIHubMix accounts matched by stable identity", async () => {
    mockGetAllAccountsOrThrow.mockResolvedValue([
      {
        id: "existing-aihubmix",
        site_url: "https://console.aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          id: "aihubmix-user",
          username: "AIHubMix User",
          access_token: "token",
        },
      },
    ])

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setSiteType(SITE_TYPES.AIHUBMIX)
      result.current.setters.setUrl("https://aihubmix.com/statistics")
      result.current.setters.setUserId("aihubmix-user")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        existingUserId: "aihubmix-user",
        existingUsername: "AIHubMix User",
      })
    })

    expect(mockValidateAndSaveAccount).not.toHaveBeenCalled()
  })

  it("prefills the add-account url from the current tab when the setting is enabled", async () => {
    mockUserPreferencesContext.current = {
      ...mockUserPreferencesContext.current,
      autoFillCurrentSiteUrlOnAccountAdd: true,
    }

    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 8,
        url: "https://anyrouter.top/console",
      },
    ])

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe("https://anyrouter.top")
      expect(result.current.state.url).toBe("https://anyrouter.top")
      expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
    })
  })

  it("preserves an explicitly selected auth type during current-tab url prefill", async () => {
    mockUserPreferencesContext.current = {
      ...mockUserPreferencesContext.current,
      autoFillCurrentSiteUrlOnAccountAdd: true,
    }

    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let resolveTabs: ((value: any[]) => void) | null = null
    tabsQueryMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTabs = resolve
        }),
    )

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      resolveTabs?.([
        {
          id: 13,
          url: "https://anyrouter.top/console",
        },
      ])
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe("https://anyrouter.top")
      expect(result.current.state.url).toBe("https://anyrouter.top")
    })
    expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
  })

  it("keeps the url field empty when the setting is disabled", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 9,
        url: "https://manual.example.com/home",
      },
    ])

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://manual.example.com",
      )
    })
    expect(result.current.state.url).toBe("")
  })

  it("does not overwrite a prefilled url after later active-tab updates", async () => {
    mockUserPreferencesContext.current = {
      ...mockUserPreferencesContext.current,
      autoFillCurrentSiteUrlOnAccountAdd: true,
    }

    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activeUrl = "https://first.example.com/path"
    tabsQueryMock.mockImplementation(async () => [
      {
        id: 10,
        url: activeUrl,
      },
    ])

    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://first.example.com")
    })

    activeUrl = "https://second.example.com/path"

    await act(async () => {
      await activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://second.example.com",
      )
    })
    expect(result.current.state.url).toBe("https://first.example.com")
  })

  it("does not overwrite a manually edited url after current-tab detection completes", async () => {
    mockUserPreferencesContext.current = {
      ...mockUserPreferencesContext.current,
      autoFillCurrentSiteUrlOnAccountAdd: true,
    }

    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let resolveTabs: ((value: any[]) => void) | null = null
    tabsQueryMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTabs = resolve
        }),
    )

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.ADD,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await act(async () => {
      result.current.handlers.handleUrlChange("https://typed.example.com/path")
    })

    expect(result.current.state.url).toBe("https://typed.example.com")

    await act(async () => {
      resolveTabs?.([
        {
          id: 11,
          url: "https://detected.example.com/path",
        },
      ])
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://detected.example.com",
      )
    })
    expect(result.current.state.url).toBe("https://typed.example.com")
  })

  it("does not prefill in edit mode even when the setting is enabled", async () => {
    mockUserPreferencesContext.current = {
      ...mockUserPreferencesContext.current,
      autoFillCurrentSiteUrlOnAccountAdd: true,
    }

    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    tabsQueryMock.mockResolvedValue([
      {
        id: 12,
        url: "https://edit.example.com/path",
      },
    ])

    const { result } = renderAccountDialogHook({
      mode: DIALOG_MODES.EDIT,
      account: {
        id: "account-1",
      } as any,
      isOpen: true,
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBeNull()
    })
    expect(result.current.state.url).toBe("")
  })

  it("refreshes current-tab detection when the active tab changes", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activeUrl = "https://initial.example.com/path"
    tabsQueryMock.mockImplementation(async () => [
      {
        id: 7,
        url: activeUrl,
      },
    ])

    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })

    activeUrl = "https://activated.example.com/path"

    await act(async () => {
      await activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://activated.example.com",
      )
      expect(result.current.state.siteName).toBe("Detected Site")
    })
  })

  it("preserves a manual name entered while current-tab naming is pending", async () => {
    const pendingName = createDeferred<string>()
    mockGetSiteName.mockReturnValue(pendingName.promise)
    vi.mocked(globalThis.browser.tabs.query).mockResolvedValue([
      { id: 20, url: "https://initial.example.com/path" } as browser.tabs.Tab,
    ])
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(mockGetSiteName).toHaveBeenCalled())
    act(() => result.current.setters.setSiteName("My relay"))
    await act(async () => pendingName.resolve("Dashboard title"))
    expect(result.current.state.siteName).toBe("My relay")
    act(() => result.current.handlers.handleUseCurrentTabUrl())
    expect(result.current.state.siteName).toBe("My relay")
  })

  it("ignores stale current-tab title resolutions after a newer active-tab detection wins", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activeTab = {
      id: 20,
      url: "https://initial.example.com/path",
    }
    tabsQueryMock.mockImplementation(async () => [activeTab])

    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })

    const slowTitle = createDeferred<string>()
    const fastTitle = createDeferred<string>()
    mockGetSiteName.mockImplementation((tab: browser.tabs.Tab) => {
      if (tab.id === 21) return slowTitle.promise
      if (tab.id === 22) return fastTitle.promise

      return Promise.resolve("Initial Site")
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Initial Site")
    })

    activeTab = {
      id: 21,
      url: "https://slow.example.com/path",
    }
    act(() => {
      void activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://slow.example.com",
      )
    })

    activeTab = {
      id: 22,
      url: "https://fast.example.com/path",
    }
    act(() => {
      void activatedListener?.()
    })

    await act(async () => {
      fastTitle.resolve("Fast Site")
      await fastTitle.promise
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://fast.example.com",
      )
      expect(result.current.state.siteName).toBe("Fast Site")
    })

    await act(async () => {
      slowTitle.resolve("Slow Site")
      await slowTitle.promise
    })

    expect(result.current.state.currentTabUrl).toBe("https://fast.example.com")
    expect(result.current.state.siteName).toBe("Fast Site")

    await act(async () => {
      result.current.handlers.handleUseCurrentTabUrl()
    })

    expect(result.current.state.url).toBe("https://fast.example.com")
    expect(result.current.state.siteName).toBe("Fast Site")
  })

  it("ignores stale fallback active-tab title resolutions after a newer detection wins", async () => {
    const tabsQueryMock = globalThis.browser.tabs.query as ReturnType<
      typeof vi.fn
    >
    let activeTab = {
      id: 23,
      url: "https://fallback-initial.example.com/path",
    }
    tabsQueryMock.mockImplementation(async (queryInfo) => {
      if (queryInfo?.currentWindow) {
        throw new Error("currentWindow unsupported")
      }

      return [activeTab]
    })

    let activatedListener: (() => void | Promise<void>) | undefined
    onTabActivatedMock.mockImplementation((listener) => {
      activatedListener = listener
      return () => {}
    })

    const slowTitle = createDeferred<string>()
    const fastTitle = createDeferred<string>()
    mockGetSiteName.mockImplementation((tab: browser.tabs.Tab) => {
      if (tab.id === 24) return slowTitle.promise
      if (tab.id === 25) return fastTitle.promise

      return Promise.resolve("Fallback Initial Site")
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://fallback-initial.example.com",
      )
      expect(result.current.state.siteName).toBe("Fallback Initial Site")
    })

    activeTab = {
      id: 24,
      url: "https://fallback-slow.example.com/path",
    }
    act(() => {
      void activatedListener?.()
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://fallback-slow.example.com",
      )
    })

    activeTab = {
      id: 25,
      url: "https://fallback-fast.example.com/path",
    }
    act(() => {
      void activatedListener?.()
    })

    await act(async () => {
      fastTitle.resolve("Fallback Fast Site")
      await fastTitle.promise
    })

    await waitFor(() => {
      expect(result.current.state.currentTabUrl).toBe(
        "https://fallback-fast.example.com",
      )
      expect(result.current.state.siteName).toBe("Fallback Fast Site")
    })

    await act(async () => {
      slowTitle.resolve("Fallback Slow Site")
      await slowTitle.promise
    })

    expect(result.current.state.currentTabUrl).toBe(
      "https://fallback-fast.example.com",
    )
    expect(result.current.state.siteName).toBe("Fallback Fast Site")

    await act(async () => {
      result.current.handlers.handleUseCurrentTabUrl()
    })

    expect(result.current.state.url).toBe("https://fallback-fast.example.com")
    expect(result.current.state.siteName).toBe("Fallback Fast Site")
  })
})
