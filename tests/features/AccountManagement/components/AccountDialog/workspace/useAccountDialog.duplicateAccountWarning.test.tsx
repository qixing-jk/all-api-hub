import { http, HttpResponse } from "msw"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_EXECUTION_VERSION } from "~/services/protectionBypass/contracts"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const { mockOpenWithAccount, mockOpenDefaultTokenQuickCreateDialogForAccount } =
  vi.hoisted(() => ({
    mockOpenWithAccount: vi.fn(),
    mockOpenDefaultTokenQuickCreateDialogForAccount: vi.fn(),
  }))

vi.mock("~/lib/notify", () => ({
  default: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  },
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({
    openWithAccount: mockOpenWithAccount,
    openDefaultTokenQuickCreateDialogForAccount:
      mockOpenDefaultTokenQuickCreateDialogForAccount,
  }),
}))

vi.mock("~/services/protectionBypass/client", () => ({
  withProtectionBypassUserCommand: async (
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
}))

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return {
    ...actual,
    getActiveTabs: vi.fn(async () => []),
    getAllTabs: vi.fn(async () => []),
    onTabActivated: vi.fn(() => () => {}),
    onTabUpdated: vi.fn(() => () => {}),
  }
})
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: vi.fn() }
})

describe("useAccountDialog duplicate account warning", () => {
  const defaultAccountInfo = buildSiteAccount().account_info

  beforeEach(async () => {
    server.resetHandlers()
    // Post-save refresh runs in the background; keep it inside these test sites.
    server.use(
      http.get("https://api.example.com/*", () =>
        HttpResponse.json({ success: false }, { status: 500 }),
      ),
      http.get("https://sub2.example.com/api/v1/usage/stats", () =>
        HttpResponse.json({ code: 0, data: {} }),
      ),
      // Post-save discovery also probes optional check-in routes. Keep those
      // requests local instead of leaving real network work in a closed worker.
      http.get("https://sub2.example.com/*", () =>
        HttpResponse.json({ message: "Not supported" }, { status: 404 }),
      ),
    )
    await accountStorage.clearAllData()
    await userPreferences.resetToDefaults()
  })

  /**
   * Render the account dialog hook with defaults tuned for duplicate-warning tests.
   */
  async function renderDuplicateWarningHook(
    options: {
      mode?: (typeof DIALOG_MODES)[keyof typeof DIALOG_MODES]
      account?: Parameters<typeof useAccountDialog>[0]["account"]
    } = {},
  ) {
    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const hook = renderHook(() =>
      useAccountDialog({
        mode: options.mode ?? DIALOG_MODES.ADD,
        isOpen: true,
        onClose,
        onSuccess,
        account: options.account ?? null,
      }),
    )

    await waitFor(() => {
      expect(hook.result.current.state).toBeTruthy()
    })

    return {
      ...hook,
      onClose,
      onSuccess,
    }
  }

  it("opens manual add without a duplicate prompt until the account identity is known", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.showManualForm).toBe(true)
    })
    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
  })

  it("rejects even an immediate admission when the draft changes before the caller resumes", async () => {
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      const admission = result.current.handlers.handleShowManualForm()
      result.current.setters.setUrl("https://other.example.com")
      await admission
    })
    expect(result.current.state.showManualForm).toBe(false)
  })

  it.each([
    "url",
    "userId",
    "accessToken",
    "siteType",
    "cookie",
    "draft-userId",
    "draft-siteType",
  ] as const)(
    "cancels the pending confirmation when %s changes",
    async (field) => {
      await accountStorage.addAccount(
        buildSiteAccount({ site_url: "https://api.example.com" }),
      )
      const { result } = await renderDuplicateWarningHook()
      await act(async () => {
        result.current.setters.setUrl("https://api.example.com")
        result.current.setters.setUserId(defaultAccountInfo.id)
      })
      let attempt!: Promise<void>
      act(() => {
        attempt = result.current.handlers.handleShowManualForm()
      })
      await waitFor(() =>
        expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
      )
      act(() => {
        if (field === "url")
          result.current.setters.setUrl("https://other.example.com")
        else if (field === "userId")
          result.current.setters.setUserId("other-user")
        else if (field === "accessToken")
          result.current.setters.setAccessToken("other-token")
        else if (field === "siteType")
          result.current.setters.setSiteType(SITE_TYPES.SUB2API)
        else if (field === "draft-userId")
          result.current.setters.setDraftPartial({ userId: "other-user" })
        else if (field === "draft-siteType")
          result.current.setters.setDraftPartial({
            siteType: SITE_TYPES.SUB2API,
          })
        else result.current.setters.setCookieAuthSessionCookie("session=other")
      })
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
      await act(async () => {
        result.current.handlers.handleDuplicateAccountWarningContinue()
        await attempt
      })
      expect(result.current.state.showManualForm).toBe(false)
    },
  )

  it("keeps current manual admission available when duplicate storage lookup fails", async () => {
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })
    const lookup = vi
      .spyOn(accountQueries, "getAllAccountsOrThrow")
      .mockRejectedValueOnce(new Error("storage unavailable"))
    try {
      await act(async () => {
        await result.current.handlers.handleShowManualForm()
      })
      expect(result.current.state.showManualForm).toBe(true)
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    } finally {
      lookup.mockRestore()
    }
  })

  it("ignores a duplicate lookup that finishes after closing", async () => {
    const existing = buildSiteAccount({ site_url: "https://api.example.com" })
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl(existing.site_url)
      result.current.setters.setUserId(existing.account_info.id)
    })
    let resolveLookup!: (value: (typeof existing)[]) => void
    const lookup = vi
      .spyOn(accountQueries, "getAllAccountsOrThrow")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLookup = resolve
          }),
      )
    try {
      let attempt!: Promise<void>
      act(() => {
        attempt = result.current.handlers.handleShowManualForm()
      })
      await act(async () => {
        await result.current.handlers.handleClose()
      })
      await act(async () => {
        resolveLookup([existing])
        await Promise.resolve()
      })
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
      await act(async () => {
        await attempt
      })
      expect(result.current.state.showManualForm).toBe(false)
    } finally {
      lookup.mockRestore()
    }
  })

  it("rejects an old lookup after URL changes away and back in one batch", async () => {
    const existing = buildSiteAccount({ site_url: "https://api.example.com" })
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl(existing.site_url)
      result.current.setters.setUserId(existing.account_info.id)
    })
    let resolveLookup!: (value: (typeof existing)[]) => void
    const lookup = vi
      .spyOn(accountQueries, "getAllAccountsOrThrow")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLookup = resolve
          }),
      )
    try {
      let attempt!: Promise<void>
      act(() => {
        attempt = result.current.handlers.handleShowManualForm()
      })
      act(() => {
        result.current.setters.setUrl("https://other.example.com")
        result.current.setters.setUrl(existing.site_url)
      })
      await act(async () => {
        resolveLookup([existing])
        await attempt
      })
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
      expect(result.current.state.showManualForm).toBe(false)
    } finally {
      lookup.mockRestore()
    }
  })

  it("settles a pending confirmation when the dialog unmounts", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({ site_url: "https://api.example.com" }),
    )
    const { result, unmount } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })
    let attempt!: Promise<void>
    act(() => {
      attempt = result.current.handlers.handleShowManualForm()
    })
    await waitFor(() =>
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
    )
    await act(async () => {
      unmount()
      await attempt
    })
  })

  it("keeps a newer confirmation when an earlier lookup finishes last", async () => {
    const existing = buildSiteAccount({ site_url: "https://api.example.com" })
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl(existing.site_url)
      result.current.setters.setUserId(existing.account_info.id)
    })
    let resolveLookup!: (value: (typeof existing)[]) => void
    const lookup = vi
      .spyOn(accountQueries, "getAllAccountsOrThrow")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLookup = resolve
          }),
      )
      .mockResolvedValueOnce([existing])
    try {
      let earlier!: Promise<void>
      let newer!: Promise<void>
      act(() => {
        earlier = result.current.handlers.handleShowManualForm()
        newer = result.current.handlers.handleShowManualForm()
      })
      await waitFor(() =>
        expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
      )
      await act(async () => {
        resolveLookup([existing])
        await earlier
      })
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      await act(async () => {
        result.current.handlers.handleDuplicateAccountWarningContinue()
        await newer
      })
      expect(result.current.state.showManualForm).toBe(true)
    } finally {
      lookup.mockRestore()
    }
  })

  it("does not confirm a replacement prompt when an earlier preference write finishes", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({ site_url: "https://api.example.com" }),
    )
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })
    let first!: Promise<void>
    act(() => {
      first = result.current.handlers.handleShowManualForm()
    })
    await waitFor(() =>
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
    )
    const preferences = await userPreferences.getPreferences()
    let resolveWrite!: (
      value: Awaited<
        ReturnType<typeof userPreferences.updateWarnOnDuplicateAccountAdd>
      >,
    ) => void
    const write = vi
      .spyOn(userPreferences, "updateWarnOnDuplicateAccountAdd")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveWrite = resolve
          }),
      )
    try {
      let disabling!: Promise<void>
      let replacement!: Promise<void>
      act(() => {
        disabling =
          result.current.handlers.handleDuplicateAccountWarningDisableAndContinue()
      })
      act(() => {
        replacement = result.current.handlers.handleShowManualForm()
      })
      await act(async () => {
        await first
      })
      await waitFor(() =>
        expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
      )
      await act(async () => {
        resolveWrite({
          ok: true,
          preferences: { ...preferences, warnOnDuplicateAccountAdd: false },
        })
        await disabling
      })
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      expect(result.current.state.showManualForm).toBe(false)
      await act(async () => {
        result.current.handlers.handleDuplicateAccountWarningCancel()
        await replacement
      })
    } finally {
      write.mockRestore()
    }
  })

  it("cancels saving when the credential changes while confirmation is pending", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({ site_url: "https://api.example.com" }),
    )
    const { result, onSuccess } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
      result.current.setters.setAccessToken("original-token")
    })
    let saving!: ReturnType<typeof result.current.handlers.handleSaveAccount>
    act(() => {
      saving = result.current.handlers.handleSaveAccount()
    })
    await waitFor(() =>
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true),
    )
    await act(async () => {
      result.current.setters.setAccessToken("replacement-token")
      expect(await saving).toBeNull()
    })
    expect(onSuccess).not.toHaveBeenCalled()
    expect(await accountStorage.getAllAccounts()).toHaveLength(1)
  })

  it("checks the completed account identity before saving a manual addition", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com/v1/",
      }),
    )
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
    })
    await act(async () => {
      await result.current.handlers.handleShowManualForm()
    })
    await act(async () => {
      result.current.setters.setSiteName("Test")
      result.current.setters.setUsername("renamed-user")
      result.current.setters.setAccessToken("new-test-token")
      result.current.setters.setUserId(defaultAccountInfo.id)
      result.current.setters.setExchangeRate("7")
    })

    let savePromise: ReturnType<
      typeof result.current.handlers.handleSaveAccount
    >
    act(() => {
      savePromise = result.current.handlers.handleSaveAccount({
        skipAutoProvisionKeyOnAccountAdd: true,
      })
    })
    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        existingUserId: defaultAccountInfo.id,
        existingUsername: defaultAccountInfo.username,
      })
    })
    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningCancel()
      await savePromise
    })
    expect(await accountStorage.getAllAccounts()).toHaveLength(1)
  })

  it("warns for a known duplicate identity and saves after confirmation", async () => {
    server.use(
      http.get("https://api.example.com/api/log/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
      http.get("https://api.example.com/api/user/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
    )

    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com/v1/",
      }),
    )

    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })

    const beforeAccounts = await accountStorage.getAllAccounts()
    expect(beforeAccounts).toHaveLength(1)

    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningContinue()
      await manualAddPromise
    })

    await act(async () => {
      result.current.setters.setSiteName("Test")
      result.current.setters.setUsername("user")
      result.current.setters.setAccessToken("token")
      result.current.setters.setUserId("1")
      result.current.setters.setExchangeRate("7")
    })

    await act(async () => {
      await result.current.handlers.handleSaveAccount({
        skipAutoProvisionKeyOnAccountAdd: true,
      })
    })

    const afterAccounts = await accountStorage.getAllAccounts()
    expect(afterAccounts).toHaveLength(2)
  })

  it("skips warning when preference is disabled", async () => {
    server.use(
      http.get("https://api.example.com/api/log/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
      http.get("https://api.example.com/api/user/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
    )

    await userPreferences.updateWarnOnDuplicateAccountAdd(false)

    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://api.example.com")
      await result.current.handlers.handleShowManualForm()
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)

    await act(async () => {
      result.current.setters.setSiteName("Test")
      result.current.setters.setUsername("user")
      result.current.setters.setAccessToken("token")
      result.current.setters.setUserId("1")
      result.current.setters.setExchangeRate("7")
    })

    await act(async () => {
      await result.current.handlers.handleSaveAccount()
    })

    const afterAccounts = await accountStorage.getAllAccounts()
    expect(afterAccounts).toHaveLength(2)
  })

  it("skips duplicate warning when the target URL is empty", async () => {
    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      await result.current.handlers.handleShowManualForm()
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.showManualForm).toBe(true)
  })

  it("warns for AIHubMix duplicates across main and console hostnames", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "AIHubMix Existing",
        site_url: "https://aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          ...defaultAccountInfo,
          id: "11",
          username: "AIHubMix User",
        },
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.setters.setUrl(
        "https://console.aihubmix.com/statistics?tab=detail",
      )
      result.current.setters.setSiteType(SITE_TYPES.AIHUBMIX)
      result.current.setters.setUserId("11")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })
    expect(result.current.state.duplicateAccountWarning.siteUrl).toBe(
      "https://console.aihubmix.com",
    )
    expect(result.current.state.duplicateAccountWarning.existingUserId).toBe(
      "11",
    )
  })

  it("warns for AIHubMix duplicates before the add draft site type is selected", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "AIHubMix Existing",
        site_url: "https://console.aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          ...defaultAccountInfo,
          id: "11",
          username: "AIHubMix User",
        },
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://aihubmix.com")
      result.current.setters.setUserId("11")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        siteUrl: "https://console.aihubmix.com",
        existingUserId: "11",
        existingUsername: "AIHubMix User",
      })
    })
  })

  it("normalizes duplicate warning account identities before exact-match detection", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "AIHubMix Existing",
        site_url: "https://aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          ...defaultAccountInfo,
          id: "aihubmix-user",
          username: "AIHubMix User",
        },
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.setters.setUrl("https://console.aihubmix.com")
      result.current.setters.setSiteType(SITE_TYPES.AIHUBMIX)
      result.current.setters.setUserId(" aihubmix-user ")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })
    expect(result.current.state.duplicateAccountWarning.existingUserId).toBe(
      "aihubmix-user",
    )
    expect(result.current.state.duplicateAccountWarning.existingUsername).toBe(
      "AIHubMix User",
    )
  })

  it("skips duplicate warning in edit mode", async () => {
    const existingAccount = buildSiteAccount({
      id: "existing-edit-account",
      site_name: "Existing",
      site_url: "https://api.example.com",
      account_info: {
        ...defaultAccountInfo,
        id: "9",
        username: "existing-user",
        access_token: "existing-token",
      },
    })

    await accountStorage.addAccount(existingAccount)

    const { result } = await renderDuplicateWarningHook({
      mode: DIALOG_MODES.EDIT,
      account: accountStorage.convertToDisplayData(existingAccount),
    })

    await act(async () => {
      await result.current.handlers.handleShowManualForm()
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
  })

  it("keeps the manual add flow blocked when duplicate warning is canceled", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange(
        "https://API.EXAMPLE.com/path?q=1",
      )
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        siteUrl: "https://api.example.com",
      })
    })

    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningCancel()
      await manualAddPromise
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.showManualForm).toBe(false)
  })

  it("disables future duplicate warnings and continues the pending add flow", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })

    await act(async () => {
      await result.current.handlers.handleDuplicateAccountWarningDisableAndContinue()
      await manualAddPromise
    })

    const preferences = await userPreferences.getPreferences()
    expect(preferences.warnOnDuplicateAccountAdd).toBe(false)
    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.showManualForm).toBe(true)
  })

  it("keeps the duplicate warning open when disabling future warnings fails", async () => {
    const updatePreferenceSpy = vi
      .spyOn(userPreferences, "updateWarnOnDuplicateAccountAdd")
      .mockResolvedValueOnce({
        ok: false,
        reason: {
          type: "storage-error",
          error: new Error("save failed"),
        },
      })

    try {
      await accountStorage.addAccount(
        buildSiteAccount({
          site_name: "Existing",
          site_url: "https://api.example.com",
        }),
      )

      const { result } = await renderDuplicateWarningHook()

      await act(async () => {
        result.current.handlers.handleUrlChange("https://api.example.com")
        result.current.setters.setUserId(defaultAccountInfo.id)
      })

      act(() => {
        void result.current.handlers.handleShowManualForm()
      })

      await waitFor(() => {
        expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      })

      await act(async () => {
        await result.current.handlers.handleDuplicateAccountWarningDisableAndContinue()
      })

      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      expect(result.current.state.showManualForm).toBe(false)
    } finally {
      updatePreferenceSpy.mockRestore()
    }
  })

  it("keeps the duplicate warning open when disabling future warnings rejects", async () => {
    const updatePreferenceSpy = vi
      .spyOn(userPreferences, "updateWarnOnDuplicateAccountAdd")
      .mockRejectedValueOnce(new Error("storage unavailable"))

    try {
      await accountStorage.addAccount(
        buildSiteAccount({
          site_name: "Existing",
          site_url: "https://api.example.com",
        }),
      )

      const { result } = await renderDuplicateWarningHook()

      await act(async () => {
        result.current.handlers.handleUrlChange("https://api.example.com")
        result.current.setters.setUserId(defaultAccountInfo.id)
      })

      act(() => {
        void result.current.handlers.handleShowManualForm()
      })

      await waitFor(() => {
        expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      })

      await act(async () => {
        await result.current.handlers.handleDuplicateAccountWarningDisableAndContinue()
      })

      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
      expect(result.current.state.showManualForm).toBe(false)
    } finally {
      updatePreferenceSpy.mockRestore()
    }
  })

  it("cancels a pending duplicate warning and closes the dialog cleanly", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const { result, onClose } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })

    await act(async () => {
      result.current.handlers.handleClose()
      await manualAddPromise
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.showManualForm).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("closes an open duplicate warning when the parent closes the dialog", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com",
      }),
    )

    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result, rerender } = renderHook(
      ({ isOpen }: { isOpen: boolean }) =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen,
          onClose,
          onSuccess,
        }),
      {
        initialProps: { isOpen: true },
      },
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })

    rerender({ isOpen: false })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    })

    await act(async () => {
      await manualAddPromise
    })
  })

  it("suppresses repeated prompts for the same site identity until the URL changes", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing",
        site_url: "https://api.example.com/v1/",
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange(
        "https://API.EXAMPLE.com/v1/users?x=1",
      )
      result.current.setters.setUserId(defaultAccountInfo.id)
    })

    let firstManualAddPromise!: Promise<void>
    act(() => {
      firstManualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        siteUrl: "https://api.example.com",
      })
    })

    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningContinue()
      await firstManualAddPromise
    })

    expect(result.current.state.showManualForm).toBe(true)

    await act(async () => {
      result.current.setters.setShowManualForm(false)
    })

    await act(async () => {
      await result.current.handlers.handleShowManualForm()
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.showManualForm).toBe(true)

    await act(async () => {
      result.current.setters.setShowManualForm(false)
      result.current.handlers.handleUrlChange("https://other.example.com")
      result.current.handlers.handleUrlChange("https://api.example.com")
    })

    let secondManualAddPromise!: Promise<void>
    act(() => {
      secondManualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.isOpen).toBe(true)
    })

    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningCancel()
      await secondManualAddPromise
    })
  })

  it("requires a new confirmation when the account identity changes on the same site", async () => {
    for (const id of ["1", "2"]) {
      await accountStorage.addAccount(
        buildSiteAccount({
          site_url: "https://api.example.com",
          account_info: { ...defaultAccountInfo, id },
        }),
      )
    }
    const { result } = await renderDuplicateWarningHook()
    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId("1")
    })

    let firstAttempt!: Promise<void>
    act(() => {
      firstAttempt = result.current.handlers.handleShowManualForm()
    })
    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning.existingUserId).toBe(
        "1",
      )
    })
    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningContinue()
      await firstAttempt
    })
    await act(async () => {
      result.current.setters.setUserId("2")
      result.current.setters.setShowManualForm(false)
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })
    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        existingUserId: "2",
      })
    })
  })

  it("preserves invalid manual URL input and clears the site name when the URL becomes blank", async () => {
    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.setters.setSiteName("Detected Site")
      result.current.handlers.handleUrlChange("not a valid url")
    })

    expect(result.current.state.url).toBe("not a valid url")
    expect(result.current.state.siteName).toBe("Detected Site")

    await act(async () => {
      result.current.handlers.handleUrlChange("   ")
    })

    expect(result.current.state.url).toBe("")
    expect(result.current.state.siteName).toBe("")
  })

  it("shows exact duplicate metadata only when the user id matches an existing account", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing A",
        site_url: "https://api.example.com",
        account_info: {
          ...defaultAccountInfo,
          id: "42",
          username: "matching-user",
          access_token: "matching-token",
        },
      }),
    )
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing B",
        site_url: "https://api.example.com",
        account_info: {
          ...defaultAccountInfo,
          id: "84",
          username: "other-user",
          access_token: "other-token",
        },
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId("42")
    })

    let manualAddPromise!: Promise<void>
    act(() => {
      manualAddPromise = result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.duplicateAccountWarning).toMatchObject({
        isOpen: true,
        existingAccountsCount: 1,
        existingUserId: "42",
        existingUsername: "matching-user",
      })
    })

    await act(async () => {
      result.current.handlers.handleDuplicateAccountWarningCancel()
      await manualAddPromise
    })
  })

  it("allows a different user on the same site without a duplicate prompt", async () => {
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing A",
        site_url: "https://api.example.com",
        account_info: {
          ...defaultAccountInfo,
          id: "42",
          username: "matching-user",
          access_token: "matching-token",
        },
      }),
    )
    await accountStorage.addAccount(
      buildSiteAccount({
        site_name: "Existing B",
        site_url: "https://api.example.com",
        account_info: {
          ...defaultAccountInfo,
          id: "84",
          username: "other-user",
          access_token: "other-token",
        },
      }),
    )

    const { result } = await renderDuplicateWarningHook()

    await act(async () => {
      result.current.handlers.handleUrlChange("https://api.example.com")
      result.current.setters.setUserId("999")
    })

    act(() => {
      void result.current.handlers.handleShowManualForm()
    })

    await waitFor(() => {
      expect(result.current.state.showManualForm).toBe(true)
    })
    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
  })

  it("opens the Sub2API key creation dialog after saving a Sub2API account", async () => {
    server.use(
      http.get("https://sub2.example.com/api/v1/auth/me", () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: {
            id: 1,
            username: "",
            email: "sub2@example.com",
            balance: 0,
          },
        }),
      ),
    )

    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType("sub2api")
      result.current.setters.setSiteName("Sub2")
      result.current.setters.setUsername("")
      result.current.setters.setAccessToken("jwt-token")
      result.current.setters.setUserId("1")
      result.current.setters.setExchangeRate("7")
    })

    await act(async () => {
      await result.current.handlers.handleSaveAccount()
    })

    expect(
      mockOpenDefaultTokenQuickCreateDialogForAccount,
    ).toHaveBeenCalledTimes(1)
    expect(
      mockOpenDefaultTokenQuickCreateDialogForAccount,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        siteType: "sub2api",
        baseUrl: "https://sub2.example.com",
      }),
    )
  })

  it("keeps the save successful when the Sub2API follow-up dialog throws", async () => {
    server.use(
      http.get("https://sub2.example.com/api/v1/auth/me", () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: {
            id: 1,
            username: "",
            email: "sub2@example.com",
            balance: 0,
          },
        }),
      ),
    )
    mockOpenDefaultTokenQuickCreateDialogForAccount.mockRejectedValueOnce(
      new Error("dialog failed"),
    )

    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType("sub2api")
      result.current.setters.setSiteName("Sub2")
      result.current.setters.setUsername("")
      result.current.setters.setAccessToken("jwt-token")
      result.current.setters.setUserId("1")
      result.current.setters.setExchangeRate("7")
    })

    let saveResult:
      | Awaited<
          ReturnType<(typeof result.current.handlers)["handleSaveAccount"]>
        >
      | undefined
    await act(async () => {
      saveResult = await result.current.handlers.handleSaveAccount()
    })

    expect(saveResult).toMatchObject({ success: true })
    expect(
      mockOpenDefaultTokenQuickCreateDialogForAccount,
    ).toHaveBeenCalledTimes(1)

    const savedAccounts = await accountStorage.getAllAccounts()
    expect(savedAccounts).toHaveLength(1)
    expect(savedAccounts[0]).toMatchObject({
      site_name: "Sub2",
      site_type: "sub2api",
      site_url: "https://sub2.example.com",
    })
  })
})
