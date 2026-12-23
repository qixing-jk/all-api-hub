import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import type { AccountDialogRecoveryState } from "~/features/AccountManagement/components/AccountDialog/models"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import {
  prepareAccountDialogRecovery,
  receiveAccountDialogRecovery,
} from "~/features/AccountManagement/dialogs/accountDialogRecovery"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { loginAccount } from "~/services/accountLogin"
import { autoDetectAccount } from "~/services/accounts/accountAutoDetection"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import { discardSub2ApiLoginCredential } from "~/services/apiAdapters/sub2api/auth/credentialCleanup"
import {
  PROTECTION_BYPASS_EXECUTION_VERSION,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import {
  buildCheckInConfig,
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const {
  mockOpenWithAccount,
  mockOpenDefaultTokenQuickCreateDialogForAccount,
  mockResolveAccountBrowserSession,
  mockGetCurrentTempWindowRequestSource,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockOpenWithAccount: vi.fn(),
  mockOpenDefaultTokenQuickCreateDialogForAccount: vi.fn(),
  mockResolveAccountBrowserSession: vi.fn(),
  mockGetCurrentTempWindowRequestSource: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: mockToastSuccess,
    info: vi.fn(),
    error: mockToastError,
    loading: vi.fn(),
  },
}))

vi.mock("~/services/accountLogin", () => ({ loginAccount: vi.fn() }))
vi.mock("~/services/accounts/accountAutoDetection", () => ({
  autoDetectAccount: vi.fn(),
}))
vi.mock("~/services/apiAdapters/sub2api/auth/credentialCleanup", () => ({
  discardSub2ApiLoginCredential: vi.fn(),
}))
vi.mock("~/services/accountCredentialRecovery/result", () => ({
  verifyRecoveredCredential: async (
    result: Awaited<ReturnType<typeof loginAccount>>,
  ) => result,
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({
    openWithAccount: mockOpenWithAccount,
    openDefaultTokenQuickCreateDialogForAccount:
      mockOpenDefaultTokenQuickCreateDialogForAccount,
  }),
}))

vi.mock("~/services/accountBrowserSession", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/accountBrowserSession")>()

  return {
    ...actual,
    resolveAccountBrowserSession: mockResolveAccountBrowserSession,
  }
})

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: vi.fn(() => ({
    complete: vi.fn(),
  })),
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
    getActiveTab: vi.fn(async () => ({ id: 1, windowId: 7 })),
    getActiveTabs: vi.fn(async () => []),
    onTabActivated: vi.fn(() => () => {}),
    onTabUpdated: vi.fn(() => () => {}),
  }
})
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: vi.fn() }
})

vi.mock("~/utils/browser/tempWindowRequestSource", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/utils/browser/tempWindowRequestSource")
    >()

  return {
    ...actual,
    getCurrentTempWindowRequestSource: mockGetCurrentTempWindowRequestSource,
  }
})

describe("useAccountDialog Sub2API constraints", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockResolveAccountBrowserSession.mockResolvedValue(null)
    mockGetCurrentTempWindowRequestSource.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Background,
    )
    await accountStorage.clearAllData()
    ;(globalThis.browser.tabs.sendMessage as any) = vi.fn()
  })

  async function openIndependentAccount(withLogin = false) {
    // Isolate the committed edit from any later website synchronization.
    const refresh = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValue(null)
    onTestFinished(() => refresh.mockRestore())
    const saved = buildSiteAccount({
      site_type: SITE_TYPES.SUB2API,
      site_url: "https://sub2.example.com",
      login: withLogin
        ? {
            methodId: ACCOUNT_LOGIN_METHODS.Password,
            credentials: {
              username: "member@example.com",
              password: "fixture",
            },
            automaticRecovery: false,
          }
        : undefined,
      sub2apiAuth: {
        refreshToken: "loaded-refresh",
        tokenExpiresAt: 2000000000000,
      },
    })
    saved.id = await accountStorage.addAccount(saved)
    const account = accountStorage.convertToDisplayData(saved)
    const open = async (recoveryState?: AccountDialogRecoveryState) => {
      const dialog = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.EDIT,
          isOpen: true,
          account,
          recoveryState,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() =>
        expect(dialog.result.current.state.siteType).toBe(SITE_TYPES.SUB2API),
      )
      return dialog
    }
    const dialog = await open()
    expect(dialog.result.current.state.sub2apiUseRefreshToken).toBe(true)
    return { saved, dialog, open }
  }

  type IndependentEditor = Awaited<ReturnType<typeof openIndependentAccount>>

  function selectBrowser(dialog: IndependentEditor["dialog"]) {
    act(() =>
      dialog.result.current.handlers.handleSub2apiUseRefreshTokenChange(false),
    )
  }

  async function stageHandoff(
    { dialog, open }: IndependentEditor,
    handoff: AccountDialogRecoveryState,
  ) {
    const prepared = await prepareAccountDialogRecovery(handoff)
    dialog.unmount()
    return async () => {
      const accept = vi.fn((_state: AccountDialogRecoveryState) => true)
      expect(await receiveAccountDialogRecovery(prepared.id, accept)).toBe(true)
      return open(accept.mock.calls[0]![0])
    }
  }

  function stageLoginHandoff(editor: IndependentEditor, omitSnapshot = false) {
    const handoff = editor.dialog.result.current.state.sub2apiLoginRecoveryState
    if (!handoff) throw new Error("Missing Sub2API login handoff")
    return stageHandoff(
      editor,
      omitSnapshot ? { ...handoff, loadedSub2ApiAuth: undefined } : handoff,
    )
  }

  it.each([true, false])(
    "requires an explicit Browser selection across access-token recovery (selected=%s)",
    async (selected) => {
      const editor = await openIndependentAccount()
      vi.mocked(autoDetectAccount).mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Verification required",
        detailedError: {
          type: AutoDetectErrorType.ACCESS_TOKEN_VERIFICATION_REQUIRED,
          message: "Verification required",
        },
      })
      await act(async () => {
        await editor.dialog.result.current.handlers.handleAutoDetect()
      })
      if (selected) selectBrowser(editor.dialog)
      else
        act(() =>
          editor.dialog.result.current.setters.setSub2apiUseRefreshToken(false),
        )
      const handoff = editor.dialog.result.current.state.tokenRecoveryState
      if (!handoff) throw new Error("Missing access-token recovery handoff")
      const resume = await stageHandoff(editor, handoff)
      const receiver = await resume()
      expect(receiver.result.current.state.sub2apiUseRefreshToken).toBe(false)
      act(() => receiver.result.current.setters.setAccessToken("manual-access"))
      await act(async () => {
        expect(
          (await receiver.result.current.handlers.handleSaveAccount())?.success,
        ).toBe(true)
      })
      const stored = await accountStorage.getAccountById(editor.saved.id)
      expect(stored?.account_info.access_token).toBe("manual-access")
      if (selected) expect(stored).not.toHaveProperty("sub2apiAuth")
      else expect(stored?.sub2apiAuth).toEqual(editor.saved.sub2apiAuth)
    },
  )

  async function switchAfterLogin(credentialIssued: boolean) {
    const editor = await openIndependentAccount(true)
    const { saved } = editor
    // The popup draft is already different from the stored session before login.
    act(() =>
      editor.dialog.result.current.setters.setSub2apiRefreshToken(
        "draft-refresh",
      ),
    )
    const resume = await stageLoginHandoff(editor)
    vi.mocked(loginAccount).mockResolvedValueOnce({
      status: BROWSER_LOGIN_STATUS.Authenticated,
      identity: saved.account_info.id,
      ...(credentialIssued ? { evidence: { credentialIssued: true } } : {}),
      credential: {
        accessToken: "login-access",
        sub2apiAuth: { refreshToken: "login-refresh" },
      },
    })
    const receiver = await resume()
    await waitFor(() =>
      expect(receiver.result.current.state.accessToken).toBe("login-access"),
    )
    selectBrowser(receiver)
    expect(receiver.result.current.state.accessToken).toBe("login-access")
    expect(discardSub2ApiLoginCredential).not.toHaveBeenCalled()
    return { ...editor, receiver }
  }

  it.each([true, false])(
    "keeps the acquired bearer when saving Browser after a Popup login handoff (issued=%s)",
    async (issued) => {
      const { saved, open, receiver } = await switchAfterLogin(issued)
      await act(async () => {
        expect(
          (await receiver.result.current.handlers.handleSaveAccount())?.success,
        ).toBe(true)
      })
      receiver.unmount()
      expect(discardSub2ApiLoginCredential).not.toHaveBeenCalled()
      const stored = await accountStorage.getAccountById(saved.id)
      expect(stored?.account_info.access_token).toBe("login-access")
      expect.soft(stored).not.toHaveProperty("sub2apiAuth")
      const reopened = await open()
      expect(reopened.result.current.state.sub2apiUseRefreshToken).toBe(false)
      expect(reopened.result.current.state.accessToken).toBe("login-access")
    },
  )

  it("revokes the issued pair on cancel after selecting Browser and leaves storage untouched", async () => {
    const { saved, receiver } = await switchAfterLogin(true)
    receiver.unmount()
    expect(discardSub2ApiLoginCredential).toHaveBeenCalledExactlyOnceWith(
      saved.site_url,
      {
        accessToken: "login-access",
        sub2apiAuth: { refreshToken: "login-refresh" },
      },
    )
    expect(await accountStorage.getAccountById(saved.id)).toMatchObject({
      account_info: { access_token: saved.account_info.access_token },
      sub2apiAuth: saved.sub2apiAuth,
    })
  })

  it("does not use an old Popup draft without a snapshot as authority to delete renewal credentials", async () => {
    const editor = await openIndependentAccount(true)
    const resume = await stageLoginHandoff(editor, true)
    vi.mocked(loginAccount).mockResolvedValueOnce({
      status: BROWSER_LOGIN_STATUS.Cancelled,
    })
    const receiver = await resume()
    selectBrowser(receiver)
    await act(async () => {
      await receiver.result.current.handlers.handleSaveAccount()
    })
    const latest = await accountStorage.getAccountById(editor.saved.id)
    expect(latest?.sub2apiAuth).toEqual(editor.saved.sub2apiAuth)
  })

  it("saves Browser mode without renewal credentials and reopens in Browser mode", async () => {
    const { saved, dialog, open } = await openIndependentAccount()
    selectBrowser(dialog)
    await act(async () => {
      const result = await dialog.result.current.handlers.handleSaveAccount()
      expect(result?.success).toBe(true)
    })
    dialog.unmount()

    const updated = await accountStorage.getAccountById(saved.id)
    expect(updated?.account_info.access_token).toBe("test-token")
    expect.soft(updated).not.toHaveProperty("sub2apiAuth")
    const reopened = await open()
    expect(reopened.result.current.state.sub2apiUseRefreshToken).toBe(false)
  })

  it("does not clear the saved session when a policy reset follows an Independent selection", async () => {
    const { saved, dialog } = await openIndependentAccount()
    selectBrowser(dialog)
    act(() =>
      dialog.result.current.handlers.handleSub2apiUseRefreshTokenChange(true),
    )
    act(() => dialog.result.current.setters.setSiteType(SITE_TYPES.NEW_API))
    act(() => dialog.result.current.setters.setSiteType(SITE_TYPES.SUB2API))
    expect(dialog.result.current.state.sub2apiUseRefreshToken).toBe(false)
    await act(async () => {
      expect(
        (await dialog.result.current.handlers.handleSaveAccount())?.success,
      ).toBe(true)
    })
    expect(
      (await accountStorage.getAccountById(saved.id))?.sub2apiAuth,
    ).toEqual(saved.sub2apiAuth)
  })

  it.each([
    { handoff: false, switchToBrowser: false },
    { handoff: false, switchToBrowser: true },
    { handoff: true, switchToBrowser: false },
    { handoff: true, switchToBrowser: true },
  ])(
    "preserves a background rotation during an edit (Popup handoff=$handoff, switch to Browser=$switchToBrowser)",
    async ({ handoff, switchToBrowser }) => {
      const editor = await openIndependentAccount(handoff)
      const { saved } = editor
      act(() => editor.dialog.result.current.setters.setNotes("edited note"))
      const resume = handoff ? await stageLoginHandoff(editor) : undefined
      if (!handoff && switchToBrowser) selectBrowser(editor.dialog)
      const rotated = {
        refreshToken: "rotated-refresh",
        tokenExpiresAt: 2100000000000,
      }
      await accountStorage.updateSub2ApiAuth(saved.id, {
        expectedOrigin: saved.site_url,
        expectedUserId: saved.account_info.id,
        accessToken: "rotated-access",
        ...rotated,
      })

      if (resume)
        vi.mocked(loginAccount).mockResolvedValueOnce({
          status: BROWSER_LOGIN_STATUS.Cancelled,
        })
      const dialog = resume ? await resume() : editor.dialog
      if (resume && switchToBrowser) selectBrowser(dialog)
      await act(async () => {
        const save = dialog.result.current.handlers.handleSaveAccount()
        if (switchToBrowser) {
          await expect(save).rejects.toThrow(
            "shieldBypass:history.denials.resource_stale",
          )
        } else {
          expect((await save)?.success).toBe(true)
        }
      })
      const latest = await accountStorage.getAccountById(saved.id)
      expect(latest?.notes).toBe(switchToBrowser ? saved.notes : "edited note")
      expect(latest?.account_info.access_token).toBe("rotated-access")
      expect(latest?.sub2apiAuth).toEqual(rotated)
    },
  )

  it("does not dispatch a Sub2API session import for another site", async () => {
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://new-api.example.com")
    })
    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })
    expect(mockResolveAccountBrowserSession).not.toHaveBeenCalled()
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it("invalidates an in-flight import when refresh-token mode is set directly", async () => {
    let reject!: (error: Error) => void
    mockResolveAccountBrowserSession.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail
      }),
    )
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })
    let pending!: Promise<void>
    await act(async () => {
      pending = result.current.handlers.handleImportSub2apiSession()
    })
    expect(result.current.state.isImportingSub2apiSession).toBe(true)
    act(() => result.current.setters.setSub2apiUseRefreshToken(true))
    await act(async () => {
      reject(new Error("late browser failure"))
      await pending
    })
    expect(result.current.state.sub2apiUseRefreshToken).toBe(true)
    expect(result.current.state.isImportingSub2apiSession).toBe(false)
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it("imports a refresh token without replacing an existing JWT when the optional access token is absent", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      sub2apiAuth: { refreshToken: "refresh" },
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setAccessToken("existing-token")
    })
    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })
    expect(result.current.state.accessToken).toBe("existing-token")
    expect(result.current.state.sub2apiRefreshToken).toBe("refresh")
    expect(mockToastSuccess).toHaveBeenCalledOnce()
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it("scopes edit-mode session imports to the reauthentication user command", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      sub2apiAuth: { refreshToken: "replacement-refresh" },
    })
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2.example.com",
    })
    account.id = await accountStorage.addAccount(
      buildSiteAccount({
        id: account.id,
        site_type: SITE_TYPES.SUB2API,
        site_url: account.baseUrl,
      }),
    )
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        isOpen: true,
        onClose: vi.fn(),
        account,
      }),
    )
    await waitFor(() =>
      expect(result.current?.state.siteType).toBe(SITE_TYPES.SUB2API),
    )
    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })
    expect(mockResolveAccountBrowserSession).toHaveBeenCalledWith(
      expect.objectContaining({
        protectionBypassExecution: expect.objectContaining({
          command: PROTECTION_BYPASS_USER_COMMANDS.ReauthenticateAccount,
        }),
      }),
    )
    expect(result.current.state.sub2apiRefreshToken).toBe("replacement-refresh")
  })

  it("forces Sub2API dialogs back to JWT auth, clears cookie sessions, and keeps candidate-backed automatic intent", async () => {
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      result.current.setters.setCookieAuthSessionCookie("session=abc")
      result.current.setters.setCheckIn(
        buildCheckInConfig({ automaticExecutionEnabled: true }),
      )
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await waitFor(() => {
      expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
      expect(result.current.state.cookieAuthSessionCookie).toBe("")
      expect(result.current.state.checkIn.automaticExecutionEnabled).toBe(true)
    })
  })

  it("clears stored refresh-token mode when the dialog leaves Sub2API", async () => {
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.handlers.handleSub2apiUseRefreshTokenChange(true)
      result.current.setters.setSub2apiRefreshToken("refresh-token")
      result.current.setters.setSub2apiTokenExpiresAt(123456)
    })

    await waitFor(() => {
      expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
      expect(result.current.state.sub2apiUseRefreshToken).toBe(true)
      expect(result.current.state.sub2apiRefreshToken).toBe("refresh-token")
      expect(result.current.state.sub2apiTokenExpiresAt).toBe(123456)
    })

    await act(async () => {
      result.current.setters.setSiteType("one-api")
    })

    await waitFor(() => {
      expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
      expect(result.current.state.sub2apiRefreshToken).toBe("")
      expect(result.current.state.sub2apiTokenExpiresAt).toBeNull()
    })
  })

  it("explicitly disabling refresh-token mode clears captured Sub2API credentials", async () => {
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setSub2apiRefreshToken("refresh-token")
      result.current.setters.setSub2apiTokenExpiresAt(654321)
    })

    await act(async () => {
      result.current.handlers.handleSub2apiUseRefreshTokenChange(false)
    })

    expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe("")
    expect(result.current.state.sub2apiTokenExpiresAt).toBeNull()
  })

  it("requires a refresh token before the form becomes valid in Sub2API refresh-token mode", async () => {
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setSiteName("Sub2API")
      result.current.setters.setUsername("user")
      result.current.setters.setUserId("1")
      result.current.setters.setExchangeRate("7")
      result.current.setters.setAccessToken("jwt-token")
    })

    await act(async () => {
      result.current.handlers.handleSub2apiUseRefreshTokenChange(true)
    })

    expect(result.current.state.isFormValid).toBe(false)

    await act(async () => {
      result.current.setters.setSub2apiRefreshToken("refresh-token")
    })

    await waitFor(() => {
      expect(result.current.state.isFormValid).toBe(true)
    })
  })

  it.each([
    "url",
    "url-round-trip",
    "site-type",
    "close",
    "refresh-mode",
    "credentials",
  ])("ignores a pending Sub2API import after changing %s", async (change) => {
    let finish!: (value: unknown) => void
    mockResolveAccountBrowserSession.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.handlers.handleSub2apiUseRefreshTokenChange(true)
    })
    let pending!: Promise<void>
    await act(async () => {
      pending = result.current.handlers.handleImportSub2apiSession()
    })
    expect(result.current.state.isImportingSub2apiSession).toBe(true)
    await act(async () => {
      if (change === "url")
        result.current.setters.setUrl("https://other.example.com")
      if (change === "url-round-trip") {
        result.current.setters.setUrl("https://other.example.com")
        result.current.setters.setUrl("https://sub2.example.com")
      }
      if (change === "site-type")
        result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      if (change === "close") await result.current.handlers.handleClose()
      if (change === "refresh-mode")
        result.current.handlers.handleSub2apiUseRefreshTokenChange(false)
      if (change === "credentials")
        result.current.setters.setAccessToken("manually-edited-token")
    })
    const draftBeforeCompletion = result.current.state.draft
    await act(async () => {
      finish({
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        siteType: SITE_TYPES.SUB2API,
        accessToken: "stale-token",
        userId: "42",
        user: { username: "stale-user" },
        sub2apiAuth: { refreshToken: "stale-refresh", tokenExpiresAt: 123 },
      })
      await pending
    })
    expect(result.current.state.draft).toEqual(draftBeforeCompletion)
    expect(result.current.state.isImportingSub2apiSession).toBe(false)
    expect(mockToastSuccess).not.toHaveBeenCalled()
  })

  it("keeps the newer import loading when an older request completes", async () => {
    let finishOld!: (value: unknown) => void
    let finishNew!: (value: unknown) => void
    mockResolveAccountBrowserSession
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOld = resolve
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishNew = resolve
        }),
      )
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })
    let oldRequest!: Promise<void>
    let newRequest!: Promise<void>
    await act(async () => {
      oldRequest = result.current.handlers.handleImportSub2apiSession()
    })
    await act(async () => {
      newRequest = result.current.handlers.handleImportSub2apiSession()
    })
    await act(async () => {
      finishOld(null)
      await oldRequest
    })
    expect(result.current.state.isImportingSub2apiSession).toBe(true)
    expect(mockToastError).not.toHaveBeenCalled()
    await act(async () => {
      finishNew({
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        siteType: SITE_TYPES.SUB2API,
        accessToken: "new-token",
        sub2apiAuth: { refreshToken: "new-refresh" },
      })
      await newRequest
    })
    expect(result.current.state.accessToken).toBe("new-token")
    expect(result.current.state.sub2apiRefreshToken).toBe("new-refresh")
    expect(result.current.state.isImportingSub2apiSession).toBe(false)
  })

  it("imports Sub2API session data through the browser-session reader", async () => {
    mockResolveAccountBrowserSession.mockImplementationOnce(async (options) => {
      const noRefreshSession = {
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        siteType: SITE_TYPES.SUB2API,
        userId: "41",
        user: { username: "missing-refresh-user" },
        accessToken: "jwt-without-refresh",
      }
      const blankRefreshSession = {
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        siteType: SITE_TYPES.SUB2API,
        userId: "41",
        user: { username: "blank-refresh-user" },
        accessToken: "jwt-with-blank-refresh",
        sub2apiAuth: {
          refreshToken: "   ",
        },
      }
      const usableSession = {
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        siteType: SITE_TYPES.SUB2API,
        userId: "42",
        user: { username: "tab-user" },
        accessToken: "jwt-from-reader",
        sub2apiAuth: {
          refreshToken: "refresh-from-reader",
          tokenExpiresAt: 123456,
        },
      }

      expect(options.isUsableSession(noRefreshSession)).toBe(false)
      expect(options.isUsableSession(blankRefreshSession)).toBe(false)
      expect(options.isUsableSession(usableSession)).toBe(true)

      return usableSession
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
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.com")
      expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(mockResolveAccountBrowserSession).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2.example.com",
        siteType: SITE_TYPES.SUB2API,
        useExistingTabs: true,
        useTempWindow: true,
        requestIdPrefix: "account-dialog-sub2api-import",
        isUsableSession: expect.any(Function),
      }),
    )
    expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe("refresh-from-reader")
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(123456)
    expect(result.current.state.accessToken).toBe("jwt-from-reader")
    expect(result.current.state.userId).toBe("42")
    expect(result.current.state.username).toBe("tab-user")
    expect(mockToastSuccess).toHaveBeenCalled()
  })

  it("passes the initiating Popup source to the Sub2API browser-session import", async () => {
    mockGetCurrentTempWindowRequestSource.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(mockGetCurrentTempWindowRequestSource).toHaveBeenCalledTimes(1)
    expect(mockResolveAccountBrowserSession).toHaveBeenCalledWith(
      expect.objectContaining({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      }),
    )
  })

  it("passes the current private tab context to the Sub2API browser-session import", async () => {
    const { getActiveTabs } = await import("~/utils/browser/tabs")
    vi.mocked(getActiveTabs).mockResolvedValue([
      {
        id: 99,
        url: "https://sub2.example.com/dashboard",
        incognito: true,
        cookieStoreId: "firefox-container-1",
      } as browser.tabs.Tab,
    ])
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB,
      siteType: SITE_TYPES.SUB2API,
      userId: "42",
      user: { username: "private-tab-user" },
      accessToken: "jwt-from-private-tab",
      sub2apiAuth: {
        refreshToken: "refresh-from-private-tab",
      },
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
        "https://sub2.example.com",
      )
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(mockResolveAccountBrowserSession).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2.example.com",
        currentTab: {
          tabId: 99,
          incognito: true,
          cookieStoreId: "firefox-container-1",
        },
      }),
    )
    expect(result.current.state.sub2apiRefreshToken).toBe(
      "refresh-from-private-tab",
    )
  })

  it("shows missing-session feedback when the browser-session reader finds no usable Sub2API session", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce(null)
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.com")
      expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(result.current.state.sub2apiRefreshToken).toBe("")
    expect(result.current.state.accessToken).toBe("")
    expect(result.current.state.userId).toBe("")
    expect(mockToastError).toHaveBeenCalled()
  })

  it("hydrates Sub2API session fields from the browser-session reader temp-window result", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
      siteType: SITE_TYPES.SUB2API,
      accessToken: "jwt-from-background",
      userId: "7",
      user: { username: "bg-user" },
      sub2apiAuth: {
        refreshToken: "refresh-from-background",
        tokenExpiresAt: 987654,
      },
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
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe(
      "refresh-from-background",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(987654)
    expect(result.current.state.accessToken).toBe("jwt-from-background")
    expect(result.current.state.userId).toBe("7")
    expect(result.current.state.username).toBe("bg-user")
    expect(mockToastSuccess).toHaveBeenCalled()
  })

  it("keeps existing JWT fields when the imported optional Sub2API values are malformed", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
      siteType: SITE_TYPES.SUB2API,
      accessToken: "   ",
      userId: "",
      user: { username: "   " },
      sub2apiAuth: {
        refreshToken: "refresh-from-background",
        tokenExpiresAt: Number.POSITIVE_INFINITY,
      },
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
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setAccessToken("existing-jwt")
      result.current.setters.setUserId("99")
      result.current.setters.setUsername("existing-user")
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(result.current.state.sub2apiRefreshToken).toBe(
      "refresh-from-background",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBeNull()
    expect(result.current.state.accessToken).toBe("existing-jwt")
    expect(result.current.state.userId).toBe("99")
    expect(result.current.state.username).toBe("existing-user")
    expect(mockToastSuccess).toHaveBeenCalled()
  })

  it("normalizes missing stored site types when loading edit-mode accounts with Sub2API auth", async () => {
    const getAccountByIdSpy = vi
      .spyOn(accountStorage, "getAccountById")
      .mockResolvedValueOnce({
        id: "legacy-sub2api-account",
        site_name: "Stored Sub2API Account",
        site_url: "https://sub2.example.com",
        site_type: "",
        exchange_rate: 7,
        notes: "",
        tagIds: [],
        disabled: false,
        excludeFromTotalBalance: false,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          customCheckIn: {
            url: "",
            redeemUrl: "",
            openRedeemWithCheckIn: true,
            isCheckedInToday: false,
          },
        }),
        health: { status: "healthy" },
        authType: AuthTypeEnum.AccessToken,
        sub2apiAuth: {
          refreshToken: "stored-refresh-token",
          tokenExpiresAt: 654321,
        },
        account_info: {
          id: "88",
          access_token: "stored-jwt",
          username: "stored-user",
          quota: 0,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
        last_sync_time: 0,
        created_at: 0,
        updated_at: 0,
      } as any)
    const account = { id: "legacy-sub2api-account" } as any

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.com")
    })

    expect(result.current.state.phase).toBe("account-form")
    expect(result.current.state.formSource).toBe("existing-account")
    expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    expect(result.current.state.sub2apiUseRefreshToken).toBe(true)
    expect(result.current.state.sub2apiRefreshToken).toBe(
      "stored-refresh-token",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(654321)
    expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
    getAccountByIdSpy.mockRestore()
  })

  it("normalizes invalid stored site types when loading edit-mode accounts with Sub2API auth", async () => {
    const getAccountByIdSpy = vi
      .spyOn(accountStorage, "getAccountById")
      .mockResolvedValueOnce({
        id: "invalid-site-type-sub2api-account",
        site_name: "Invalid Site Type Sub2API Account",
        site_url: "https://sub2.example.com",
        site_type: "legacy-invalid-site",
        exchange_rate: 7,
        notes: "",
        tagIds: [],
        disabled: false,
        excludeFromTotalBalance: false,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          customCheckIn: {
            url: "",
            redeemUrl: "",
            openRedeemWithCheckIn: true,
            isCheckedInToday: false,
          },
        }),
        health: { status: "healthy" },
        authType: AuthTypeEnum.AccessToken,
        sub2apiAuth: {
          refreshToken: "stored-refresh-token",
          tokenExpiresAt: 654321,
        },
        account_info: {
          id: "88",
          access_token: "stored-jwt",
          username: "stored-user",
          quota: 0,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
        last_sync_time: 0,
        created_at: 0,
        updated_at: 0,
      } as any)
    const account = { id: "invalid-site-type-sub2api-account" } as any

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.com")
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    expect(result.current.state.sub2apiUseRefreshToken).toBe(true)
    expect(result.current.state.sub2apiRefreshToken).toBe(
      "stored-refresh-token",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(654321)
    getAccountByIdSpy.mockRestore()
  })

  it("falls back to the canonical unknown site when stored site type metadata is missing", async () => {
    const getAccountByIdSpy = vi
      .spyOn(accountStorage, "getAccountById")
      .mockResolvedValueOnce({
        id: "legacy-unknown-account",
        site_name: "Stored Unknown Account",
        site_url: "https://unknown.example.com",
        site_type: "",
        exchange_rate: 7,
        notes: "",
        tagIds: [],
        disabled: false,
        excludeFromTotalBalance: false,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          customCheckIn: {
            url: "",
            redeemUrl: "",
            openRedeemWithCheckIn: true,
            isCheckedInToday: false,
          },
        }),
        health: { status: "healthy" },
        authType: AuthTypeEnum.Cookie,
        cookieAuth: {
          sessionCookie: "session=stored",
        },
        account_info: {
          id: "89",
          access_token: "",
          username: "stored-cookie-user",
          quota: 0,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
        last_sync_time: 0,
        created_at: 0,
        updated_at: 0,
      } as any)
    const account = { id: "legacy-unknown-account" } as any

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://unknown.example.com")
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.UNKNOWN)
    expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe("")
    expect(result.current.state.sub2apiTokenExpiresAt).toBeNull()
    expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
    expect(result.current.state.cookieAuthSessionCookie).toBe("session=stored")
    getAccountByIdSpy.mockRestore()
  })

  it("imports a usable Sub2API session even when the browser-session reader handles tab enumeration failures", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
      siteType: SITE_TYPES.SUB2API,
      accessToken: "jwt-from-background",
      userId: "77",
      user: { username: "bg-user" },
      sub2apiAuth: {
        refreshToken: "refresh-from-background",
        tokenExpiresAt: 222333,
      },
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
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(result.current.state.sub2apiRefreshToken).toBe(
      "refresh-from-background",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(222333)
    expect(result.current.state.accessToken).toBe("jwt-from-background")
    expect(result.current.state.userId).toBe("77")
    expect(result.current.state.username).toBe("bg-user")
    expect(mockToastSuccess).toHaveBeenCalled()
  })

  it("shows missing-session feedback when Sub2API session import cannot find a usable session and resets the loading state", async () => {
    mockResolveAccountBrowserSession.mockResolvedValueOnce(null)
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })

    expect(mockToastError).toHaveBeenCalledWith(
      "accountDialog:messages.importSub2apiSessionMissing",
    )
    expect(result.current.state.isImportingSub2apiSession).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe("")
  })
})
