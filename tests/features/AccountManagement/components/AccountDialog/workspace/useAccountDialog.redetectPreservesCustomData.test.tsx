import { http, HttpResponse } from "msw"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { COOKIE_IMPORT_FAILURE_REASONS } from "~/constants/cookieImport"
import { DIALOG_MODES } from "~/constants/dialogModes"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { getCheckInRedetectionFeedbackPresentation } from "~/features/AccountManagement/components/AccountDialog/checkin/checkInPresentation"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import { BOOKMARK_IMPORT_ADD_ACCOUNT_PREFILL_SOURCE } from "~/features/AccountManagement/sponsors/types"
import toast from "~/lib/notify"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import { API_SERVICE_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import type { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import {
  PROTECTION_BYPASS_EXECUTION_VERSION,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import {
  SITE_TYPE_MISMATCH_OUTCOMES,
  type SiteTypeCheck,
} from "~/services/siteDetection/siteTypeMismatch"
import { AuthTypeEnum, SiteHealthStatus, type CheckInConfig } from "~/types"
import type { AccountAutoDetectResponse } from "~/types/serviceResponse"
import type { TurnstilePreTrigger } from "~/types/turnstile"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

type CheckInDiscoveryResult = Awaited<ReturnType<typeof discoverCheckInMethods>>

const {
  mockRecordSiteTypeObservation,
  mockClearSiteTypeObservation,
  mockAutoDetectAccount,
  mockDiscoverCheckInMethods,
  mockOpenWithAccount,
  mockOpenDefaultTokenQuickCreateDialogForAccount,
  mockCheckSiteTypeMismatch,
  mockAnalyticsComplete,
} = vi.hoisted(() => ({
  mockAutoDetectAccount: vi.fn(),
  mockDiscoverCheckInMethods: vi.fn(),
  mockOpenWithAccount: vi.fn(),
  mockOpenDefaultTokenQuickCreateDialogForAccount: vi.fn(),
  mockCheckSiteTypeMismatch: vi.fn(),
  mockRecordSiteTypeObservation: vi.fn(),
  mockClearSiteTypeObservation: vi.fn(),
  mockAnalyticsComplete: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: Object.assign(vi.fn(), {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  }),
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({
    openWithAccount: mockOpenWithAccount,
    openDefaultTokenQuickCreateDialogForAccount:
      mockOpenDefaultTokenQuickCreateDialogForAccount,
  }),
}))

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/productAnalytics/actions")>()

  return {
    ...actual,
    startProductAnalyticsAction: vi.fn(() => ({
      complete: mockAnalyticsComplete,
    })),
  }
})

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

vi.mock("~/services/accounts/accountAutoDetection", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/accounts/accountAutoDetection")
    >()
  return {
    ...actual,
    autoDetectAccount: mockAutoDetectAccount,
  }
})

vi.mock(
  "~/services/checkin/autoCheckin/discovery/discovery",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/checkin/autoCheckin/discovery/discovery")
      >()
    return {
      ...actual,
      discoverCheckInMethods: mockDiscoverCheckInMethods,
    }
  },
)

vi.mock("~/services/siteDetection/siteTypeObservations", () => ({
  siteTypeObservations: {
    record: mockRecordSiteTypeObservation,
    clear: mockClearSiteTypeObservation,
  },
}))

vi.mock("~/services/siteDetection/siteTypeMismatch", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/siteDetection/siteTypeMismatch")
    >()
  return {
    ...actual,
    checkSiteTypeMismatch: mockCheckSiteTypeMismatch,
  }
})

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return {
    ...actual,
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

describe("useAccountDialog re-detect preservation", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockCheckSiteTypeMismatch.mockResolvedValue({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Undetermined,
    })
    mockRecordSiteTypeObservation.mockReset()
    mockClearSiteTypeObservation.mockReset()
    await accountStorage.clearAllData()
  })

  it.each([DIALOG_MODES.ADD, DIALOG_MODES.EDIT])(
    "connects the Luna browser session only on command in %s mode",
    async (mode) => {
      const url = "https://luna-ai.shop"
      const siteType = SITE_TYPES.SUB2API
      const id = await accountStorage.addAccount(
        buildSiteAccount({
          site_url: url,
          site_type: siteType,
          authType: AuthTypeEnum.Cookie,
          account_info: {
            ...buildSiteAccount().account_info,
            id: "42",
            access_token: "",
          },
        }),
      )
      const account =
        mode === DIALOG_MODES.EDIT
          ? buildDisplaySiteData({ id, baseUrl: url, siteType, userId: "42" })
          : undefined
      const { result } = renderHook(() =>
        useAccountDialog({ mode, account, isOpen: true, onClose: vi.fn() }),
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      if (!account) act(() => result.current.handlers.handleUrlChange(url))
      await waitFor(() =>
        expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie),
      )
      expect(mockAutoDetectAccount).not.toHaveBeenCalled()
      mockAutoDetectAccount.mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Sign in",
      })
      await act(async () => {
        await result.current.handlers.handleAutoDetect()
      })
      expect(mockAutoDetectAccount).toHaveBeenCalledWith(
        url,
        AuthTypeEnum.Cookie,
        expect.anything(),
        undefined,
        expect.objectContaining({
          connectBrowserCookieSession: true,
          ...(account
            ? { existingAccount: expect.objectContaining({ userId: "42" }) }
            : {}),
        }),
      )
    },
  )

  it("keeps the AIMLAPI first connection flow separate from Luna session detection", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: false,
      message: "Verification failed",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => result.current.handlers.handleUrlChange("https://aimlapi.com"))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })
    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://aimlapi.com",
      expect.anything(),
      expect.anything(),
      undefined,
      { allowCredentialCreation: true, isCurrent: expect.any(Function) },
    )
  })

  it("passes the edited secondary AIMLAPI key into credential detection", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: false,
      message: "Verification failed",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://aimlapi.com")
      result.current.setters.setSiteType(SITE_TYPES.AIMLAPI)
      result.current.setters.setAccessToken("management")
      result.current.setters.setAimlApiKey("regular")
    })
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })
    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://aimlapi.com",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      expect.objectContaining({
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: expect.objectContaining({
          siteType: SITE_TYPES.AIMLAPI,
          accessToken: "management",
          aimlApiKey: "regular",
        }),
      }),
    )
  })

  it("keeps a draft credential bound to its source URL when redetecting", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: false,
      message: "Account identity changed",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://original.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
      result.current.setters.setAccessToken("draft-pat")
    })
    act(() => result.current.setters.setUrl("https://changed.example.invalid"))

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://changed.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "draft-pat",
        },
      },
    )
    expect(result.current.state.accessToken).toBe("draft-pat")
  })

  it("keeps a draft credential bound to its source adapter family when the site type changes", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: false,
      message: "Account identity changed",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://original.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
      result.current.setters.setAccessToken("draft-pat")
    })
    act(() => result.current.setters.setSiteType(SITE_TYPES.SUB2API))

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://original.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "draft-pat",
        },
      },
    )
    expect(result.current.state.accessToken).toBe("draft-pat")
  })

  it.each([
    [SITE_TYPES.XIAOEN, 200],
    [SITE_TYPES.NEW_API, undefined],
  ] as const)(
    "keeps discovery on a dashboard path only for origin-only sites (%s)",
    async (siteType, timestamp) => {
      const { result } = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen: true,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      act(() => {
        result.current.setters.setUrl("https://go.toter.me")
        result.current.setters.setSiteType(siteType)
      })
      act(() => {
        result.current.setters.setCheckIn({
          ...result.current.state.checkIn,
          methodKnowledge: { methods: {}, lastFullDiscoveryAt: 200 },
        })
      })
      act(() => result.current.setters.setUrl("https://go.toter.me/dashboard"))
      expect(
        result.current.state.checkIn.methodKnowledge.lastFullDiscoveryAt,
      ).toBe(timestamp)
      act(() => result.current.setters.setUrl("https://free.supxh.xin"))
      expect(
        result.current.state.checkIn.methodKnowledge.lastFullDiscoveryAt,
      ).toBeUndefined()
    },
  )

  it.each(["token", "identity", "auth", "cookie", "url"])(
    "invalidates completed draft discovery when the user changes %s before saving",
    async (field) => {
      const { result } = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen: true,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      act(() => {
        result.current.setters.setUrl("https://original.example.invalid")
        result.current.setters.setSiteType(SITE_TYPES.NEW_API)
        result.current.setters.setUserId("7")
        result.current.setters.setAccessToken("original-token")
        result.current.setters.setCheckIn({
          ...result.current.state.checkIn,
          methodKnowledge: { methods: {}, lastFullDiscoveryAt: 200 },
        })
      })
      expect(
        result.current.state.checkIn.methodKnowledge.lastFullDiscoveryAt,
      ).toBe(200)
      await act(async () => {
        if (field === "token")
          result.current.setters.setAccessToken("replacement-token")
        if (field === "identity") result.current.setters.setUserId("8")
        if (field === "auth")
          result.current.setters.setAuthType(AuthTypeEnum.Cookie)
        if (field === "cookie")
          result.current.setters.setCookieAuthSessionCookie(
            "replacement-session",
          )
        if (field === "url")
          result.current.setters.setUrl("https://another.example.invalid")
      })
      expect(
        result.current.state.checkIn.methodKnowledge.lastFullDiscoveryAt,
      ).toBeUndefined()
    },
  )

  it("preserves a credential entered while an earlier detection is returning recovery data", async () => {
    const detection = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount
      .mockReturnValueOnce(detection.promise)
      .mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Account identity changed",
      })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://original.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
    })
    let detecting: Promise<void>
    act(() => {
      detecting = result.current.handlers.handleAutoDetect()
    })
    await waitFor(() => expect(mockAutoDetectAccount).toHaveBeenCalledOnce())
    act(() => {
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setAccessToken("entered-jwt")
    })
    await act(async () => {
      detection.resolve({
        kind: "detected",
        success: false,
        message: "Detection incomplete",
        recoveryData: {
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "recovered-pat",
        },
      })
      await detecting
    })
    act(() => result.current.setters.setSiteType(SITE_TYPES.NEW_API))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenLastCalledWith(
      "https://original.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.SUB2API,
          userId: "7",
          accessToken: "entered-jwt",
        },
      },
    )
    expect(result.current.state.accessToken).toBe("entered-jwt")
  })

  it.each(["", " \t "])(
    "uses the current site scope after clearing an access token to %j",
    async (emptyToken) => {
      mockAutoDetectAccount.mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Detection incomplete",
      })
      const { result } = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen: true,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      act(() => {
        result.current.setters.setUrl("https://original.example.invalid")
        result.current.setters.setSiteType(SITE_TYPES.SUB2API)
        result.current.setters.setUserId("7")
        result.current.setters.setAccessToken("old-jwt")
      })
      act(() => {
        result.current.setters.setAccessToken(emptyToken)
        result.current.setters.setUrl("https://changed.example.invalid")
        result.current.setters.setSiteType(SITE_TYPES.NEW_API)
        result.current.setters.setAuthType(AuthTypeEnum.Cookie)
        result.current.setters.setCookieAuthSessionCookie("session=current")
      })

      await act(async () => {
        await result.current.handlers.handleAutoDetect()
      })

      expect(mockAutoDetectAccount).toHaveBeenCalledWith(
        "https://changed.example.invalid",
        AuthTypeEnum.Cookie,
        expect.anything(),
        "session=current",
        {
          isCurrent: expect.any(Function),
          allowCredentialCreation: false,
          existingAccount: {
            aimlApiKey: "",
            novitaCredentialMode: undefined,
            url: "https://changed.example.invalid",
            siteType: SITE_TYPES.NEW_API,
            userId: "7",
            accessToken: emptyToken,
          },
        },
      )
    },
  )

  it("binds an imported Sub2API token to its source instead of the replaced token", async () => {
    const browserSessions = await import("~/services/accountBrowserSession")
    const resolveSession = vi
      .spyOn(browserSessions, "resolveAccountBrowserSession")
      .mockResolvedValueOnce({
        source: "existing_tab",
        siteType: SITE_TYPES.SUB2API,
        userId: "7",
        user: { username: "alice" },
        accessToken: "imported-jwt",
        sub2apiAuth: { refreshToken: "imported-refresh" },
      })
    onTestFinished(() => resolveSession.mockRestore())
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: false,
      message: "Account identity changed",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://original.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
      result.current.setters.setAccessToken("old-pat")
    })
    act(() => result.current.setters.setSiteType(SITE_TYPES.SUB2API))
    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
    })
    act(() => result.current.setters.setSiteType(SITE_TYPES.NEW_API))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenCalledWith(
      "https://original.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.SUB2API,
          userId: "7",
          accessToken: "imported-jwt",
        },
      },
    )
    expect(result.current.state.accessToken).toBe("imported-jwt")
  })

  it("preserves an imported credential when earlier detection recovery arrives before the next render", async () => {
    const browserSessions = await import("~/services/accountBrowserSession")
    const resolveSession = vi
      .spyOn(browserSessions, "resolveAccountBrowserSession")
      .mockResolvedValueOnce({
        source: "existing_tab",
        siteType: SITE_TYPES.SUB2API,
        userId: "7",
        user: { username: "alice" },
        accessToken: "imported-jwt",
        sub2apiAuth: { refreshToken: "imported-refresh" },
      })
    onTestFinished(() => resolveSession.mockRestore())
    const detection = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount
      .mockReturnValueOnce(detection.promise)
      .mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Account identity changed",
      })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setters.setUrl("https://original.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
    })
    let detecting: Promise<void>
    act(() => {
      detecting = result.current.handlers.handleAutoDetect()
    })
    await waitFor(() => expect(mockAutoDetectAccount).toHaveBeenCalledOnce())
    act(() => result.current.setters.setSiteType(SITE_TYPES.SUB2API))

    await act(async () => {
      await result.current.handlers.handleImportSub2apiSession()
      detection.resolve({
        kind: "detected",
        success: false,
        message: "Detection incomplete",
        recoveryData: {
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "recovered-pat",
        },
      })
      await detecting
    })
    act(() => result.current.setters.setSiteType(SITE_TYPES.NEW_API))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenLastCalledWith(
      "https://original.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.SUB2API,
          userId: "7",
          accessToken: "imported-jwt",
        },
      },
    )
    expect(result.current.state.accessToken).toBe("imported-jwt")
  })

  it("keeps a recovered credential bound to the site that returned it", async () => {
    mockAutoDetectAccount
      .mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Detection incomplete",
        recoveryData: {
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "recovered-pat",
        },
      })
      .mockResolvedValueOnce({
        kind: "detected",
        success: false,
        message: "Account changed",
      })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())
    act(() => result.current.setters.setUrl("https://original.example.invalid"))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })
    act(() => {
      result.current.setters.setUrl("https://changed.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(mockAutoDetectAccount).toHaveBeenLastCalledWith(
      "https://changed.example.invalid",
      AuthTypeEnum.AccessToken,
      expect.anything(),
      undefined,
      {
        isCurrent: expect.any(Function),
        allowCredentialCreation: false,
        existingAccount: {
          aimlApiKey: "",
          novitaCredentialMode: undefined,
          url: "https://original.example.invalid",
          siteType: SITE_TYPES.NEW_API,
          userId: "7",
          accessToken: "recovered-pat",
        },
      },
    )
  })

  const runBasicAddModeRedetection = async () => {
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
      result.current.setters.setUrl("https://new-api.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
    })
    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    return result
  }

  it.each(["unchanged", "clear", "manual"] as const)(
    "merges a relearned route while the draft route is %s",
    async (edit) => {
      const methodId = "new-api:daily-checkin" as const
      const pending = createDeferred<CheckInDiscoveryResult>()
      mockDiscoverCheckInMethods.mockReturnValueOnce(pending.promise)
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
        result.current.setters.setUrl("https://new-api.example.invalid")
        result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      })
      await act(async () => {
        result.current.setters.setCheckIn({
          ...result.current.state.checkIn,
          routeOverrides: {
            [methodId]: {
              path: "/api/user/old",
              source: "discovery",
              observedAt: 1,
            },
          },
        })
      })
      let detection!: Promise<void>
      await act(async () => {
        detection = result.current.handlers.handleRedetectCheckInMethods()
        await Promise.resolve()
      })
      const editedRoutes =
        edit === "clear"
          ? undefined
          : {
              [methodId]: {
                path: "/api/user/manual",
                source: "manual" as const,
                observedAt: 3,
              },
            }
      if (edit !== "unchanged")
        await act(async () => {
          result.current.setters.setCheckIn({
            ...result.current.state.checkIn,
            routeOverrides: editedRoutes,
          })
        })
      const learnedRoutes = {
        [methodId]: {
          path: "/api/user/new",
          source: "discovery" as const,
          observedAt: 2,
        },
      }
      pending.resolve({
        config: buildCheckInConfig({ routeOverrides: learnedRoutes }),
        decision: { outcome: "resolved", methodId },
        detections: {},
        timedOutMethodIds: [],
      })
      await act(async () => {
        await detection
      })
      expect(result.current.state.checkIn.routeOverrides).toEqual(
        edit === "unchanged" ? learnedRoutes : editedRoutes,
      )
    },
  )

  it("keeps redetection local when the account URL is missing", async () => {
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
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "failed",
      reason: "url-required",
    })
    expect(mockDiscoverCheckInMethods).not.toHaveBeenCalled()
  })

  it.each(["url", "token", "identity", "auth", "cookie"])(
    "ignores a redetection result after the requested %s changes",
    async (field) => {
      const discoveryDeferred = createDeferred<CheckInDiscoveryResult>()
      mockDiscoverCheckInMethods.mockReturnValueOnce(discoveryDeferred.promise)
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
        result.current.setters.setUrl("https://first.example.invalid")
        result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      })

      let redetection!: Promise<void>
      await act(async () => {
        redetection = result.current.handlers.handleRedetectCheckInMethods()
        await Promise.resolve()
      })
      await act(async () => {
        if (field === "url")
          result.current.setters.setUrl("https://second.example.invalid")
        if (field === "token")
          result.current.setters.setAccessToken("replacement")
        if (field === "identity")
          result.current.setters.setUserId("replacement-user")
        if (field === "auth")
          result.current.setters.setAuthType(AuthTypeEnum.Cookie)
        if (field === "cookie")
          result.current.setters.setCookieAuthSessionCookie(
            "replacement-session",
          )
      })
      discoveryDeferred.resolve({
        config: buildCheckInConfig({ automaticExecutionEnabled: true }),
        decision: { outcome: "resolved", methodId: "new-api:daily-checkin" },
        detections: {},
        timedOutMethodIds: [],
      })
      await act(async () => {
        await redetection
      })

      expect(result.current.state.url).toBe(
        field === "url"
          ? "https://second.example.invalid"
          : "https://first.example.invalid",
      )
      expect(result.current.state.checkInRedetectionFeedback).toBeNull()
    },
  )

  it("ignores a site type suggestion that arrives after the site type changed", async () => {
    const mismatchDeferred = createDeferred<SiteTypeCheck>()
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    })
    mockCheckSiteTypeMismatch.mockReturnValueOnce(mismatchDeferred.promise)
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
      result.current.setters.setUrl("https://first.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
    })

    let redetection!: Promise<void>
    await act(async () => {
      redetection = result.current.handlers.handleRedetectCheckInMethods()
    })
    await waitFor(() => expect(mockCheckSiteTypeMismatch).toHaveBeenCalled())
    act(() => {
      result.current.setters.setSiteType(SITE_TYPES.VELOERA)
    })
    mismatchDeferred.resolve({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      mismatch: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })
    await act(async () => {
      await redetection
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.VELOERA)
    expect(result.current.state.checkInRedetectionFeedback).toBeNull()
  })

  it("does not publish a suggestion that goes stale while its observation is recorded", async () => {
    const accountId = await accountStorage.addAccount(
      buildSiteAccount({
        site_url: "https://new-api.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      }),
    )
    const recordDeferred = createDeferred<void>()
    mockRecordSiteTypeObservation.mockReturnValueOnce(recordDeferred.promise)
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    })
    mockCheckSiteTypeMismatch.mockResolvedValueOnce({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      mismatch: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })

    const account = buildDisplaySiteData({
      id: accountId,
      baseUrl: "https://api.example.com",
      siteType: SITE_TYPES.NEW_API,
      userId: "1",
      token: "token",
    })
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
      expect(result.current.state.url).toBe("https://new-api.example.invalid")
    })

    let redetection!: Promise<void>
    await act(async () => {
      redetection = result.current.handlers.handleRedetectCheckInMethods()
    })
    await waitFor(() =>
      expect(mockRecordSiteTypeObservation).toHaveBeenCalled(),
    )
    act(() => {
      result.current.setters.setUrl("https://other.example.invalid")
    })
    recordDeferred.resolve()
    await act(async () => {
      await redetection
    })

    expect(result.current.state.checkInRedetectionFeedback).toBeNull()
    expect(mockAnalyticsComplete).toHaveBeenCalledTimes(1)
  })

  it("supersedes earlier check-in feedback when full detection succeeds", async () => {
    const discovery = {
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    }
    const siteTypeCheck = {
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
    }
    mockDiscoverCheckInMethods.mockResolvedValueOnce(discovery)
    mockCheckSiteTypeMismatch.mockResolvedValueOnce(siteTypeCheck)
    mockAutoDetectAccount.mockResolvedValueOnce({
      kind: "detected",
      success: true,
      message: "ok",
      data: {
        username: "detected-user",
        accessToken: "detected-token",
        userId: "7",
        exchangeRate: 7,
        siteName: "Detected New API",
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
        siteType: SITE_TYPES.NEW_API,
      },
    })

    const result = await runBasicAddModeRedetection()

    expect(result.current.state.checkInRedetectionFeedback).toMatchObject({
      kind: "completed",
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
    })
    const previousRevision = result.current.state.detectionRevision

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.detectionRevision).toBe(previousRevision + 1)
    expect(result.current.state.checkInRedetectionFeedback).toBeNull()

    mockDiscoverCheckInMethods.mockResolvedValueOnce(discovery)
    mockCheckSiteTypeMismatch.mockResolvedValueOnce(siteTypeCheck)

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(result.current.state.checkInRedetectionFeedback).toMatchObject({
      kind: "completed",
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
    })
  })

  it("preserves a custom check-in URL across a failed retry and recovery in Add mode", async () => {
    const data = {
      username: "detected-user",
      accessToken: "detected-token",
      userId: "7",
      exchangeRate: 7,
      siteName: "Gateway",
      siteType: SITE_TYPES.UNKNOWN,
      checkIn: buildCheckInConfig(),
    }
    mockAutoDetectAccount
      .mockResolvedValueOnce({ success: true, data })
      .mockResolvedValueOnce({ success: false, message: "offline" })
      .mockResolvedValueOnce({
        success: true,
        data: { ...data, siteType: SITE_TYPES.NEW_API },
      })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    const detect = () =>
      act(async () => {
        await result.current.handlers.handleAutoDetect()
      })
    act(() => result.current.setters.setUrl("https://gateway.example.com"))
    await detect()
    expect(result.current.state.isDetected).toBe(true)
    const url = "https://gateway.example.com/custom-check-in"
    act(() =>
      result.current.setters.setCheckIn({
        ...result.current.state.checkIn,
        customCheckIn: { ...result.current.state.checkIn.customCheckIn, url },
      }),
    )
    await detect()
    expect(result.current.state.isDetected).toBe(false)
    expect(result.current.state.checkIn.customCheckIn?.url).toBe(url)
    await detect()
    expect(result.current.state.siteType).toBe(SITE_TYPES.NEW_API)
    expect(result.current.state.checkIn.customCheckIn?.url).toBe(url)
  })

  it("prefills detected check-in support on the first add-account auto-detect", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "detected-user",
        accessToken: "detected-token",
        userId: "7",
        exchangeRate: 7,
        siteName: "Detected New API",
        siteType: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          customCheckIn: {
            url: "",
            redeemUrl: "",
            openRedeemWithCheckIn: true,
            isCheckedInToday: false,
          },
        }),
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
      result.current.setters.setUrl("https://new-api.example.com")
    })

    const detectionRevisionBefore = result.current.state.detectionRevision
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.isDetected).toBe(true)
    expect(result.current.state.detectionRevision).toBe(
      detectionRevisionBefore + 1,
    )
    expect(result.current.state.siteType).toBe(SITE_TYPES.NEW_API)
    expect(result.current.state.checkIn.automaticExecutionEnabled).toBe(true)
  })

  it("re-detects only check-in methods without rerunning account auto-detection", async () => {
    const detectedCheckIn = buildCheckInConfig({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        lastFullDiscoveryAt: 250,
        methods: {
          "new-api:daily-checkin": {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 250 },
            },
          },
        },
      },
      selection: {
        mode: "automatic",
        methodId: "new-api:daily-checkin",
      },
    })
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: detectedCheckIn,
      decision: { outcome: "resolved", methodId: "new-api:daily-checkin" },
      detections: {
        "new-api:daily-checkin":
          detectedCheckIn.methodKnowledge.methods["new-api:daily-checkin"]!
            .detection,
      },
      timedOutMethodIds: [],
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
      expect(result.current).toBeTruthy()
    })

    await act(async () => {
      result.current.setters.setUrl("https://new-api.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
      result.current.setters.setUserId("7")
      result.current.setters.setAccessToken("account-token")
    })
    await act(async () => {
      result.current.setters.setCheckIn({
        ...result.current.state.checkIn,
        automaticExecutionEnabled: false,
        customCheckIn: {
          url: "https://check-in.example.invalid",
          redeemUrl: "https://redeem.example.invalid",
          openRedeemWithCheckIn: false,
          isCheckedInToday: false,
        },
      })
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(mockAutoDetectAccount).not.toHaveBeenCalled()
    expect(mockDiscoverCheckInMethods).toHaveBeenCalledWith(
      expect.objectContaining({
        perAdapterTimeoutMs: 60_000,
        deadlineMs: 60_000,
        account: expect.objectContaining({
          site_url: "https://new-api.example.invalid",
          site_type: SITE_TYPES.NEW_API,
          account_info: expect.objectContaining({
            id: "7",
            access_token: "account-token",
          }),
        }),
        request: expect.objectContaining({
          baseUrl: "https://new-api.example.invalid",
          auth: {
            authType: AuthTypeEnum.AccessToken,
            userId: "7",
            accessToken: "account-token",
          },
          protectionBypassExecution: expect.objectContaining({
            command: expect.any(String),
          }),
        }),
      }),
    )
    expect(result.current.state.checkIn).toMatchObject({
      automaticExecutionEnabled: false,
      methodKnowledge: detectedCheckIn.methodKnowledge,
      selection: detectedCheckIn.selection,
    })
    expect(result.current.state.checkIn.customCheckIn).toMatchObject({
      url: "https://check-in.example.invalid",
      redeemUrl: "https://redeem.example.invalid",
      openRedeemWithCheckIn: false,
    })
    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: [],
    })

    act(() => {
      result.current.setters.setUrl("https://changed.example.invalid")
    })
    expect(result.current.state.checkInRedetectionFeedback).toBeNull()
  })

  it("stores persistent feedback when the detected method is disabled by the site", async () => {
    const disabledCheckIn = buildCheckInConfig({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        lastFullDiscoveryAt: 225,
        methods: {
          "new-api:daily-checkin": {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 225 },
            },
            status: {
              outcome: "known",
              availability: "disabled",
              evidence: { source: "probe", observedAt: 225 },
            },
          },
        },
      },
      selection: {
        mode: "automatic",
        methodId: "new-api:daily-checkin",
      },
    })
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: disabledCheckIn,
      decision: { outcome: "resolved", methodId: "new-api:daily-checkin" },
      detections: {
        "new-api:daily-checkin":
          disabledCheckIn.methodKnowledge.methods["new-api:daily-checkin"]!
            .detection,
      },
      timedOutMethodIds: [],
    })

    const result = await runBasicAddModeRedetection()

    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: true,
      disabledMethodId: "new-api:daily-checkin",
      saveRequired: false,
      unknownReasons: [],
    })
  })

  it.each([
    {
      outcome: "ambiguous" as const,
      decision: {
        outcome: "ambiguous" as const,
        methodIds: ["new-api:daily-checkin", "new-api:alternate-checkin"],
      },
    },
    {
      outcome: "unknown" as const,
      decision: { outcome: "unknown" as const },
    },
  ])(
    "stores persistent feedback for $outcome results",
    async ({ decision }) => {
      mockDiscoverCheckInMethods.mockResolvedValueOnce({
        config: buildCheckInConfig({ automaticExecutionEnabled: true }),
        decision,
        detections: {},
        timedOutMethodIds: [],
      })

      const result = await runBasicAddModeRedetection()

      expect(result.current.state.checkInRedetectionFeedback).toEqual({
        kind: "completed",
        decisionOutcome: decision.outcome,
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [],
        siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Undetermined,
      })
    },
  )

  it("stores an unsupported redetection result", async () => {
    server.use(
      http.get("https://new-api.example.invalid/api/status", () =>
        HttpResponse.error(),
      ),
      http.get("https://new-api.example.invalid/", () => HttpResponse.error()),
    )
    const unsupportedCheckIn = buildCheckInConfig({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        lastFullDiscoveryAt: 250,
        methods: {
          "new-api:daily-checkin": {
            detection: {
              outcome: "unsupported",
              evidence: { source: "probe", observedAt: 250 },
            },
          },
        },
      },
      selection: { mode: "automatic" },
    })
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: unsupportedCheckIn,
      decision: { outcome: "unsupported" },
      detections: {
        "new-api:daily-checkin":
          unsupportedCheckIn.methodKnowledge.methods["new-api:daily-checkin"]!
            .detection,
      },
      timedOutMethodIds: [],
    })

    const result = await runBasicAddModeRedetection()

    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "unsupported",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: [],
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Undetermined,
    })
  })

  it("reports the site type the site itself resolves to when no method is found", async () => {
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    })
    mockCheckSiteTypeMismatch.mockResolvedValueOnce({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      mismatch: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })

    const result = await runBasicAddModeRedetection()

    // The probe shares this click's read-only detection context.
    expect(mockCheckSiteTypeMismatch).toHaveBeenCalledWith({
      siteUrl: "https://new-api.example.invalid",
      storedSiteType: SITE_TYPES.NEW_API,
      protectionBypassExecution: expect.objectContaining({
        kind: "user_command",
        command: PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
      }),
    })
    // Add mode has no stored account to attach an observation to.
    expect(mockRecordSiteTypeObservation).not.toHaveBeenCalled()
    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "unknown",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: [],
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      siteTypeSuggestion: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })
  })

  it("skips the site type check once a method resolved", async () => {
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "resolved", methodId: "new-api:daily-checkin" },
      detections: {},
      timedOutMethodIds: [],
    })

    const result = await runBasicAddModeRedetection()

    expect(mockCheckSiteTypeMismatch).not.toHaveBeenCalled()
    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: [],
    })
  })

  it("marks edit-mode redetection feedback as requiring a save", async () => {
    const accountId = await accountStorage.addAccount(
      buildSiteAccount({
        site_url: "https://new-api.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      }),
    )
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({
        automaticExecutionEnabled: true,
        methodKnowledge: {
          lastFullDiscoveryAt: 275,
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 275 },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      }),
      decision: { outcome: "resolved", methodId: "new-api:daily-checkin" },
      detections: {},
      timedOutMethodIds: [],
    })

    const account = { id: accountId } as any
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
      expect(result.current.state.siteType).toBe(SITE_TYPES.NEW_API)
      expect(result.current.state.url).toBe("https://new-api.example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: false,
      saveRequired: true,
      unknownReasons: [],
    })
  })

  it("records the resolved site type for the edited account", async () => {
    const accountId = await accountStorage.addAccount(
      buildSiteAccount({
        site_url: "https://new-api.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      }),
    )
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    })
    mockCheckSiteTypeMismatch.mockResolvedValueOnce({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      mismatch: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })

    const account = buildDisplaySiteData({
      id: accountId,
      baseUrl: "https://api.example.com",
      siteType: SITE_TYPES.NEW_API,
      userId: "1",
      token: "token",
    })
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
      expect(result.current.state.url).toBe("https://new-api.example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(mockRecordSiteTypeObservation).toHaveBeenCalledWith({
      accountId,
      mismatch: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.WONG_GONGYI,
      },
    })
  })

  it("retires the recorded observation once the site agrees with the stored type", async () => {
    const accountId = await accountStorage.addAccount(
      buildSiteAccount({
        site_url: "https://new-api.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      }),
    )
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({ automaticExecutionEnabled: true }),
      decision: { outcome: "unknown" },
      detections: {},
      timedOutMethodIds: [],
    })
    mockCheckSiteTypeMismatch.mockResolvedValueOnce({
      outcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
    })

    const account = { id: accountId } as any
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
      expect(result.current.state.url).toBe("https://new-api.example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(mockClearSiteTypeObservation).toHaveBeenCalledWith(
      accountId,
      SITE_TYPES.NEW_API,
    )
    expect(mockRecordSiteTypeObservation).not.toHaveBeenCalled()
    expect(result.current.state.checkInRedetectionFeedback).not.toHaveProperty(
      "siteTypeSuggestion",
    )
  })

  it("reports the concrete reason for inconclusive edit-mode detection without asking to save", async () => {
    const accountId = await accountStorage.addAccount(
      buildSiteAccount({
        site_url: "https://new-api.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      }),
    )
    const unknownDetection = {
      outcome: "unknown" as const,
      reason: "timeout" as const,
      attemptedAt: 300,
    }
    mockDiscoverCheckInMethods.mockResolvedValueOnce({
      config: buildCheckInConfig({
        automaticExecutionEnabled: true,
        methodKnowledge: {
          lastFullDiscoveryAt: 300,
          methods: {
            "new-api:daily-checkin": { detection: unknownDetection },
          },
        },
      }),
      decision: {
        outcome: "unknown",
        matchedMethodIds: [],
        unknownMethodIds: ["new-api:daily-checkin"],
      },
      detections: { "new-api:daily-checkin": unknownDetection },
      timedOutMethodIds: ["new-api:daily-checkin"],
    })

    const account = { id: accountId } as any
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
      expect(result.current.state.siteType).toBe(SITE_TYPES.NEW_API)
      expect(result.current.state.url).toBe("https://new-api.example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(result.current.state.checkInRedetectionFeedback).toEqual({
      kind: "completed",
      decisionOutcome: "unknown",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: ["timeout"],
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Undetermined,
    })
  })

  it("retranslates redetection failures without changing the draft or detecting again", async () => {
    mockDiscoverCheckInMethods.mockRejectedValueOnce(new Error("network down"))

    const result = await runBasicAddModeRedetection()

    const checkIn = result.current.state.checkIn
    expect(
      getCheckInRedetectionFeedbackPresentation(
        testI18n.getFixedT("en", "accountDialog"),
        result.current.state.checkInRedetectionFeedback,
      )?.title,
    ).toBe("common:feedback.operationFailed")
    testI18n.addResourceBundle(
      "zh-CN",
      "accountDialog",
      (await import("~/locales/zh-CN/accountDialog.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        getCheckInRedetectionFeedbackPresentation(
          testI18n.getFixedT("zh-CN", "accountDialog"),
          result.current.state.checkInRedetectionFeedback,
        )?.title,
      ).toBe(
        testI18n.t("common:feedback.operationFailed", {
          error: "network down",
        }),
      )
      expect(result.current.state.checkIn).toEqual(checkIn)
      expect(mockDiscoverCheckInMethods).toHaveBeenCalledTimes(1)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "accountDialog")
    }
  })

  it("reports a redetection failure when no method is selected", async () => {
    mockDiscoverCheckInMethods.mockRejectedValueOnce(new Error("network down"))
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
      result.current.setters.setUrl("https://new-api.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.NEW_API)
    })
    await act(async () => {
      result.current.setters.setCheckIn({
        ...result.current.state.checkIn,
        selection: { mode: "automatic" },
      })
    })

    await act(async () => {
      await result.current.handlers.handleRedetectCheckInMethods()
    })

    expect(result.current.state.checkInRedetectionFeedback?.kind).toBe("failed")
  })

  it("preserves notes and custom check-in fields when re-detecting an existing account", async () => {
    const turnstilePreTrigger: TurnstilePreTrigger = {
      kind: "clickSelector",
      selector: "#check-in",
    }

    const existingCheckIn: CheckInConfig = buildCheckInConfig({
      automaticExecutionEnabled: false,
      customCheckIn: {
        url: "https://checkin.example.com",
        redeemUrl: "https://redeem.example.com",
        openRedeemWithCheckIn: false,
        isCheckedInToday: true,
        lastCheckInDate: "2026-03-05",
        turnstilePreTrigger,
      },
    })

    const existingNotes = "Keep this note"

    const accountId = await accountStorage.addAccount({
      site_name: "Test",
      site_url: "https://api.example.com",
      health: { status: SiteHealthStatus.Healthy },
      site_type: SITE_TYPES.NEW_API,
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "user",
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      last_sync_time: 0,
      notes: existingNotes,
      tagIds: [],
      authType: AuthTypeEnum.AccessToken,
      checkIn: existingCheckIn,
    } as any)

    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "new-user",
        accessToken: "new-token",
        userId: "1",
        exchangeRate: 7,
        siteName: "Detected",
        siteType: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          methodKnowledge: {
            lastFullDiscoveryAt: 200,
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 200 },
                },
              },
            },
          },
          selection: {
            mode: "automatic",
            methodId: "new-api:daily-checkin",
          },
          customCheckIn: {
            url: "",
            redeemUrl: "",
            openRedeemWithCheckIn: true,
            isCheckedInToday: false,
          },
        }),
      },
    })

    const account = buildDisplaySiteData({
      id: accountId,
      baseUrl: "https://api.example.com",
      siteType: SITE_TYPES.NEW_API,
      userId: "1",
      token: "token",
    })
    const onClose = vi.fn()
    const onSuccess = vi.fn()

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.notes).toBe(existingNotes)
      expect(result.current.state.checkIn.customCheckIn?.url).toBe(
        existingCheckIn.customCheckIn?.url,
      )
      expect(result.current.state.checkIn.customCheckIn?.redeemUrl).toBe(
        existingCheckIn.customCheckIn?.redeemUrl,
      )
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    await waitFor(() => {
      expect(result.current.state.isDetected).toBe(true)
    })

    expect(result.current.state.notes).toBe(existingNotes)
    expect(result.current.state.checkIn.customCheckIn?.url).toBe(
      existingCheckIn.customCheckIn?.url,
    )
    expect(result.current.state.checkIn.customCheckIn?.redeemUrl).toBe(
      existingCheckIn.customCheckIn?.redeemUrl,
    )
    expect(
      result.current.state.checkIn.customCheckIn?.openRedeemWithCheckIn,
    ).toBe(existingCheckIn.customCheckIn?.openRedeemWithCheckIn)
    expect(
      result.current.state.checkIn.customCheckIn?.turnstilePreTrigger,
    ).toEqual(turnstilePreTrigger)
    expect(result.current.state.checkIn.automaticExecutionEnabled).toBe(
      existingCheckIn.automaticExecutionEnabled,
    )

    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValue({
        account: buildSiteAccount({ id: accountId }),
        refreshed: false,
      })

    await act(async () => {
      await result.current.handlers.handleSaveAccount()
    })
    await waitFor(() => expect(refreshAccountSpy).toHaveBeenCalledOnce())
    refreshAccountSpy.mockRestore()

    const saved = await accountStorage.getAccountById(accountId)
    expect(saved?.checkIn.methodKnowledge.lastFullDiscoveryAt).toBe(200)
    expect(
      saved?.checkIn.methodKnowledge.methods["new-api:daily-checkin"]
        ?.detection,
    ).toEqual({
      outcome: "matched",
      evidence: { source: "probe", observedAt: 200 },
    })
    expect(saved?.checkIn.selection).toEqual({
      mode: "automatic",
      methodId: "new-api:daily-checkin",
    })
  })

  it("shows a slow-detect hint for long-running auto-detect requests and clears it after completion", async () => {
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
      result.current.setters.setUrl("https://slow.example.com")
    })

    vi.useFakeTimers()

    try {
      const detectDeferred = createDeferred<AccountAutoDetectResponse>()
      mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)

      let detectPromise!: Promise<void>
      await act(async () => {
        detectPromise = result.current.handlers.handleAutoDetect()
        await Promise.resolve()
      })

      expect(result.current.state.isDetecting).toBe(true)
      expect(result.current.state.isDetectingSlow).toBe(false)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })

      expect(result.current.state.isDetectingSlow).toBe(true)

      detectDeferred.resolve({
        kind: "detected",
        success: true,
        message: "ok",
        data: {
          username: "detected-user",
          accessToken: "detected-token",
          userId: "1",
          exchangeRate: 7,
          siteName: "Detected Site",
          siteType: "unknown",
          checkIn: buildCheckInConfig(),
        },
      })

      await act(async () => {
        await detectPromise
      })

      expect(result.current.state.isDetecting).toBe(false)
      expect(result.current.state.isDetectingSlow).toBe(false)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })

      expect(result.current.state.isDetectingSlow).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("forces detected Sub2API accounts back to JWT auth, keeps refresh-token mode opt-in, and disables built-in check-in", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "sub-user",
        accessToken: "jwt-token",
        userId: "9",
        exchangeRate: 7,
        siteName: "Detected Sub2API",
        siteType: "sub2api",
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
        sub2apiAuth: {
          refreshToken: "refresh-token",
          tokenExpiresAt: 123456789,
        },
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
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      result.current.setters.setCookieAuthSessionCookie("session=abc")
      result.current.setters.setCheckIn(
        buildCheckInConfig({ automaticExecutionEnabled: true }),
      )
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.com")
      expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
      expect(result.current.state.cookieAuthSessionCookie).toBe("session=abc")
      expect(result.current.state.checkIn.automaticExecutionEnabled).toBe(true)
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    await waitFor(() => {
      expect(result.current.state.siteType).toBe("sub2api")
      expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
      expect(result.current.state.cookieAuthSessionCookie).toBe("")
      expect(result.current.state.checkIn.automaticExecutionEnabled).toBe(true)
      expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
      expect(result.current.state.sub2apiRefreshToken).toBe("refresh-token")
      expect(result.current.state.sub2apiTokenExpiresAt).toBe(123456789)
    })
  })

  it("keeps the current site type when auto-detect returns an invalid site type", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "detected-user",
        accessToken: "detected-token",
        userId: "4",
        exchangeRate: 7,
        siteName: "Detected Site",
        siteType: "legacy-invalid-site",
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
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
      result.current.setters.setUrl("https://legacy.example.com")
      result.current.setters.setSiteType(SITE_TYPES.VELOERA)
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.VELOERA)
    expect(result.current.state.username).toBe("detected-user")
    expect(result.current.state.accessToken).toBe("detected-token")
    expect(result.current.state.isDetected).toBe(true)
  })

  it.each([
    {
      name: "re-detects the current login before checking an obsolete draft identity for duplicates",
      mode: DIALOG_MODES.ADD,
      expected: {
        userId: "8",
        accessToken: "different-token",
        isDetected: true,
        detectionError: null,
      },
    },
    {
      name: "keeps a saved account identity during redetection even when its PAT is missing",
      mode: DIALOG_MODES.EDIT,
      expected: {
        userId: "1",
        accessToken: "",
        isDetected: false,
        detectionError: expect.objectContaining({
          type: AutoDetectErrorType.IDENTITY_MISMATCH,
        }),
      },
    },
  ])("$name", async ({ mode, expected }) => {
    const existingAccount = buildSiteAccount({
      site_name: "Existing",
      site_url: "https://api.example.com",
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        ...buildSiteAccount().account_info,
        access_token: "",
      },
    })
    const accountId = await accountStorage.addAccount(existingAccount)
    const { autoDetectAccount } = await vi.importActual<
      typeof import("~/services/accounts/accountAutoDetection")
    >("~/services/accounts/accountAutoDetection")
    mockAutoDetectAccount.mockImplementationOnce(autoDetectAccount)
    const { discoverCheckInMethods } = await vi.importActual<
      typeof import("~/services/checkin/autoCheckin/discovery/discovery")
    >("~/services/checkin/autoCheckin/discovery/discovery")
    mockDiscoverCheckInMethods.mockImplementation(discoverCheckInMethods)
    onTestFinished(() => {
      mockDiscoverCheckInMethods.mockReset()
    })
    server.use(
      http.get(
        "https://api.example.com/api/health",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get(
        "https://api.example.com/api/user/xingya-checkin",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get("https://api.example.com/", () =>
        HttpResponse.html("<title>New API</title>"),
      ),
      http.get(
        "https://api.example.com/api/user/info",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get(
        "https://api.example.com/api/v1/auth/me",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get("https://api.example.com/api/user/self", () =>
        HttpResponse.json({
          success: true,
          data: {
            id: 8,
            username: "different-user",
            access_token: "different-token",
          },
        }),
      ),
      http.get("https://api.example.com/api/status", () =>
        HttpResponse.json({
          success: true,
          data: { system_name: "Detected Site", checkin_enabled: false },
        }),
      ),
      http.get("https://api.example.com/api/user/checkin", () =>
        HttpResponse.json({ success: true, data: { enabled: false } }),
      ),
    )
    const account = buildDisplaySiteData({
      id: accountId,
      baseUrl: existingAccount.site_url,
      siteType: SITE_TYPES.NEW_API,
      userId: "1",
      token: "",
    })

    const { result } = renderHook(() =>
      useAccountDialog({
        mode,
        ...(mode === DIALOG_MODES.EDIT ? { account } : {}),
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state).toBeTruthy()
    })

    if (mode === DIALOG_MODES.EDIT) {
      await waitFor(() => expect(result.current.state.userId).toBe("1"))
    } else {
      await act(async () => {
        result.current.handlers.handleUrlChange("https://api.example.com/users")
        result.current.setters.setUserId(existingAccount.account_info.id)
      })
    }

    let detectPromise!: Promise<void>
    act(() => {
      detectPromise = result.current.handlers.handleAutoDetect()
    })

    await waitFor(() => {
      expect(mockAutoDetectAccount).toHaveBeenCalled()
    })

    await act(async () => {
      await detectPromise
    })

    expect(result.current.state.duplicateAccountWarning.isOpen).toBe(false)
    expect(result.current.state.isDetecting).toBe(false)
    expect(result.current.state).toMatchObject(expected)
  })

  it("clears a failed detection only when the normalized site URL changes", async () => {
    const detailedError = {
      type: AutoDetectErrorType.UNKNOWN,
      message: "Unable to identify the gateway",
    }
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError,
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())
    const url = "https://gateway.example.org"
    act(() => result.current.handlers.handleUrlChange(url))
    await act(() => result.current.handlers.handleAutoDetect())
    expect(result.current.state.detectionError).toEqual(detailedError)

    act(() => result.current.handlers.handleUrlChange(`${url}/console`))
    expect(result.current.state.detectionError).toEqual(detailedError)
    act(() =>
      result.current.handlers.handleUrlChange("https://other.example.org"),
    )
    expect(result.current.state.detectionError).toBeNull()
  })

  it.each([
    [SITE_TYPES.NEW_API, "url", "verification"],
    [SITE_TYPES.NEW_API, "site type", "verification"],
    [SITE_TYPES.NEW_API, "auth type", "verification"],
    [SITE_TYPES.APIYI, "url", "verification"],
    [SITE_TYPES.APIYI, "site type", "verification"],
    [SITE_TYPES.APIYI, "auth type", "verification"],
    [SITE_TYPES.LAOZHANG, "url", "verification"],
    [SITE_TYPES.LAOZHANG, "site type", "verification"],
    [SITE_TYPES.LAOZHANG, "auth type", "verification"],
    [SITE_TYPES.NEW_API, "url", "manual"],
    [SITE_TYPES.NEW_API, "site type", "manual"],
    [SITE_TYPES.NEW_API, "auth type", "manual"],
  ] as const)(
    "clears %s manual token recovery guidance when the %s changes (%s)",
    async (siteType, changedField, recoveryMode) => {
      const detailedError =
        recoveryMode === "manual"
          ? {
              type: AutoDetectErrorType.UNKNOWN,
              message: "Copy an account token to continue",
              recoveryAction: "access_token" as const,
            }
          : {
              type: AutoDetectErrorType.ACCESS_TOKEN_VERIFICATION_REQUIRED,
              message: "Security verification required",
            }
      mockAutoDetectAccount.mockResolvedValueOnce({
        success: false,
        detailedError,
        autoDetectContext: { siteType },
        recoveryData: {
          siteType,
          userId: "42",
          username: "detected-user",
          authType: AuthTypeEnum.AccessToken,
        },
      })
      const { result } = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen: true,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() => expect(result.current.state).toBeTruthy())
      await act(async () => {
        result.current.setters.setUrl("https://verification.example.invalid")
        result.current.setters.setAuthType(AuthTypeEnum.Cookie)
        result.current.setters.setNotes("Keep my notes")
      })
      expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
      await act(async () => {
        await result.current.handlers.handleAutoDetect()
      })

      expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
      expect(result.current.state.showManualForm).toBe(true)
      expect(result.current.state.detectionError).toEqual(detailedError)
      expect(result.current.state.tokenRecoveryState?.draft).toMatchObject({
        siteType,
        authType: AuthTypeEnum.AccessToken,
        userId: "42",
        username: "detected-user",
        notes: "Keep my notes",
      })

      await act(async () => {
        result.current.setters.setSiteType(siteType)
      })
      expect(result.current.state.detectionError).toEqual(detailedError)

      await act(async () => {
        if (changedField === "url") {
          result.current.handlers.handleUrlChange(
            "https://other.example.invalid",
          )
        } else if (changedField === "site type") {
          result.current.setters.setSiteType(
            siteType === SITE_TYPES.NEW_API
              ? SITE_TYPES.APIYI
              : SITE_TYPES.NEW_API,
          )
        } else {
          result.current.setters.setAuthType(AuthTypeEnum.Cookie)
        }
      })
      expect(result.current.state.detectionError).toBeNull()
      const {
        siteType: currentSiteType,
        authType,
        url,
        tokenRecoveryState,
      } = result.current.state
      if (
        currentSiteType === SITE_TYPES.NEW_API &&
        authType === AuthTypeEnum.AccessToken
      ) {
        // A changed target clears the error. A fresh New API draft can still
        // be handed off if a later token verification needs recovery.
        expect(tokenRecoveryState).toMatchObject({
          url,
          draft: { siteType: SITE_TYPES.NEW_API },
        })
        expect(tokenRecoveryState).not.toHaveProperty("detectionError")
      } else {
        expect(tokenRecoveryState).toBeNull()
      }
    },
  )

  it("preserves the concrete credential failure when the language changes", async () => {
    const originalLanguage = testI18n.language
    const detailedError = {
      type: AutoDetectErrorType.UNKNOWN,
      message: "messages:operations.detection.getAccessTokenFailedDetailed",
      recoveryAction: "access_token" as const,
    }
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError,
      autoDetectFailureReason: "token_fetch_failed",
      autoDetectContext: { siteType: SITE_TYPES.NEW_API },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        username: "owner",
        authType: AuthTypeEnum.AccessToken,
      },
    })
    const { result, unmount } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())
    act(() => result.current.setters.setUrl("https://new-api.example.invalid"))
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })
    expect(result.current.state.detectionError).toEqual(detailedError)

    try {
      await act(async () => {
        await testI18n.changeLanguage(originalLanguage === "ja" ? "en" : "ja")
      })
      expect(result.current.state.detectionError).toEqual(detailedError)
    } finally {
      unmount()
      await testI18n.changeLanguage(originalLanguage)
    }
  })

  it("explains when successful cookie detection switches to an access token", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      data: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        username: "user",
        siteName: "Portal",
        exchangeRate: 7,
        checkIn: buildCheckInConfig(),
        accessToken: "token",
        authType: AuthTypeEnum.AccessToken,
      },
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
      result.current.setters.setUrl("https://cookie.example.invalid")
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
    })
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })
    expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
    expect(toast.info).toHaveBeenCalledWith(
      "accountDialog:messages.authTypeChangedToAccessToken",
    )
  })

  it("keeps the cookie session choice when detection reports a rejected cookie", async () => {
    const detailedError = {
      type: AutoDetectErrorType.COOKIE_SESSION_REJECTED,
      message: "messages:operations.detection.cookieSessionRejected",
    }
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError,
      autoDetectFailureReason: "cookie_session_rejected",
      autoDetectContext: { siteType: SITE_TYPES.NEW_API },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        username: "detected-user",
        authType: AuthTypeEnum.Cookie,
      },
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())
    await act(async () => {
      result.current.setters.setUrl("https://cookie.example.invalid")
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
    })
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
    expect(result.current.state.detectionError).toEqual(detailedError)
  })

  it("uses a detected site type to prepare manual completion after auto-detect fails", async () => {
    const detailedError = {
      type: AutoDetectErrorType.UNAUTHORIZED,
      message: "Login required",
      actionText: "Log in",
      helpDocUrl: "https://docs.example.com/auto-detect",
    }

    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError,
      autoDetectContext: {
        siteType: SITE_TYPES.NEW_API,
      },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        siteName: "Detected portal",
        username: "detected-user",
        userId: "42",
        accessToken: "detected-access-token",
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=detected-cookie",
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 101,
          origin: "https://failing.example.com",
          cookieStoreId: " recovered-store ",
        },
        transientAuth: {
          kind: "new-api-dashboard-bearer",
          token: "temporary-dashboard-token",
          expiresAt: 4_102_444_800,
          sessionId: "recovery-session",
          origin: "https://failing.example.com",
        },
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
      result.current.setters.setUrl("https://failing.example.com")
      result.current.setters.setSiteName("My relay")
      result.current.setters.setUsername("my-user")
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://failing.example.com")
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.detectionError).toEqual(detailedError)
    expect(result.current.state.showManualForm).toBe(true)
    expect(result.current.state.siteType).toBe(SITE_TYPES.NEW_API)
    expect(result.current.state.siteName).toBe("My relay")
    expect(result.current.state.username).toBe("my-user")
    expect(result.current.state.userId).toBe("42")
    expect(result.current.state.accessToken).toBe("detected-access-token")
    expect(result.current.state.cookieAuthSessionCookie).toBe(
      "session=detected-cookie",
    )
    expect(result.current.state.url).toBe("https://failing.example.com")
    expect(result.current.state.isDetected).toBe(false)
    expect(result.current.state.isDetecting).toBe(false)

    const { sendRuntimeMessage } =
      await import("~/utils/browser/runtimeMessages")
    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
      success: true,
      data: "session=manual-cookie",
    })
    await act(async () => {
      await result.current.handlers.handleImportCookieAuthSessionCookie()
    })
    expect(sendRuntimeMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie,
        cookieStoreId: "recovered-store",
      }),
    )
  })

  it("ignores recovery from an auto-detect request after the URL changes", async () => {
    const detectDeferred = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)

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
      result.current.setters.setUrl("https://first.example.invalid")
    })

    let detectPromise!: Promise<void>
    await act(async () => {
      detectPromise = result.current.handlers.handleAutoDetect()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(mockAutoDetectAccount).toHaveBeenCalledWith(
        "https://first.example.invalid",
        AuthTypeEnum.AccessToken,
        expect.anything(),
        undefined,
        { isCurrent: expect.any(Function) },
      )
    })

    const isCurrent = mockAutoDetectAccount.mock.lastCall?.[4].isCurrent
    expect(isCurrent()).toBe(true)
    act(() => {
      result.current.setters.setUrl("https://second.example.invalid")
    })
    expect(isCurrent()).toBe(false)
    detectDeferred.resolve({
      kind: "detected",
      success: false,
      message: "Detection incomplete",
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        accessToken: "first-site-token",
      },
    })

    await act(async () => {
      await detectPromise
    })

    expect(result.current.state.url).toBe("https://second.example.invalid")
    expect(result.current.state.showManualForm).toBe(false)
    expect(result.current.state.detectionError).toBeNull()
    expect(result.current.state.userId).toBe("")
    expect(result.current.state.accessToken).toBe("")
  })

  it("ignores a rejected auto-detect request after the URL changes", async () => {
    const detectDeferred = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state).toBeTruthy())

    await act(async () => {
      result.current.setters.setUrl("https://first.example.invalid")
    })
    let detectPromise!: Promise<void>
    await act(async () => {
      detectPromise = result.current.handlers.handleAutoDetect()
      await Promise.resolve()
    })
    act(() => {
      result.current.setters.setUrl("https://second.example.invalid")
    })
    detectDeferred.reject(new Error("stale detection failed"))

    await act(async () => {
      await detectPromise
    })

    expect(result.current.state.url).toBe("https://second.example.invalid")
    expect(result.current.state.showManualForm).toBe(false)
    expect(result.current.state.detectionError).toBeNull()
  })

  it("does not confirm a site migration after the detection URL changes", async () => {
    const detectDeferred = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)
    const savedAccount = buildSiteAccount({
      site_name: "Existing account",
      site_url: "https://api.example.com",
      site_type: SITE_TYPES.ONE_API,
      account_info: {
        ...buildSiteAccount().account_info,
        id: "1",
        access_token: "old-token",
      },
    })
    const accountId = await accountStorage.addAccount(savedAccount)
    const account = buildDisplaySiteData({
      id: accountId,
      baseUrl: savedAccount.site_url,
      siteType: SITE_TYPES.ONE_API,
      userId: "1",
      token: "old-token",
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current.state.url).toBe(account.baseUrl))

    let detectPromise!: Promise<void>
    await act(async () => {
      detectPromise = result.current.handlers.handleAutoDetect()
      await Promise.resolve()
    })
    await waitFor(() => expect(mockAutoDetectAccount).toHaveBeenCalledOnce())
    detectDeferred.resolve({
      kind: "detected",
      success: true,
      message: "Detected account",
      data: {
        username: "user",
        userId: "1",
        siteName: "Detected API",
        exchangeRate: 7,
        accessToken: "new-token",
        authType: AuthTypeEnum.AccessToken,
        siteType: SITE_TYPES.NEW_API,
        checkIn: buildCheckInConfig(),
      },
    })
    await act(async () => detectPromise)
    expect(result.current.handlers.detectionFeedback?.kind).toBe(
      "pending_migration",
    )

    await act(async () => {
      result.current.setters.setUrl("https://next.example.com")
    })
    await act(async () => {
      await result.current.handlers.confirmMigration()
    })

    expect(result.current.state.url).toBe("https://next.example.com")
    expect(result.current.state.siteType).toBe(SITE_TYPES.ONE_API)
    expect(result.current.state.accessToken).toBe("old-token")
    expect(result.current.handlers.detectionFeedback?.kind).toBe(
      "pending_migration",
    )
  })

  it("ignores recovery from an auto-detect request after the dialog is externally closed", async () => {
    const detectDeferred = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)

    const prefill = {
      source: BOOKMARK_IMPORT_ADD_ACCOUNT_PREFILL_SOURCE,
      siteUrl: "https://first.example.invalid",
      siteType: SITE_TYPES.UNKNOWN,
    } as const
    const { result, rerender } = renderHook(
      ({ isOpen }: { isOpen: boolean }) =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen,
          prefill,
          onClose: vi.fn(),
          onSuccess: vi.fn(),
        }),
      { initialProps: { isOpen: true } },
    )

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://first.example.invalid")
    })

    let detectPromise!: Promise<void>
    await act(async () => {
      detectPromise = result.current.handlers.handleAutoDetect()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(mockAutoDetectAccount).toHaveBeenCalledOnce()
    })

    rerender({ isOpen: false })
    await waitFor(() => {
      expect(result.current.state.url).toBe("https://first.example.invalid")
    })
    detectDeferred.resolve({
      kind: "detected",
      success: false,
      message: "Detection incomplete",
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        accessToken: "first-session-token",
      },
    })

    await act(async () => {
      await detectPromise
    })

    expect(result.current.state.showManualForm).toBe(false)
    expect(result.current.state.detectionError).toBeNull()
    expect(result.current.state.userId).toBe("")
    expect(result.current.state.accessToken).toBe("")
  })

  it("ignores recovery from an auto-detect request after the dialog reopens", async () => {
    const detectDeferred = createDeferred<AccountAutoDetectResponse>()
    mockAutoDetectAccount.mockReturnValueOnce(detectDeferred.promise)

    const prefill = {
      source: BOOKMARK_IMPORT_ADD_ACCOUNT_PREFILL_SOURCE,
      siteUrl: "https://first.example.invalid",
      siteType: SITE_TYPES.UNKNOWN,
    } as const
    const { result, rerender } = renderHook(
      ({ isOpen }: { isOpen: boolean }) =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen,
          prefill,
          onClose: vi.fn(),
          onSuccess: vi.fn(),
        }),
      { initialProps: { isOpen: true } },
    )

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://first.example.invalid")
    })

    let detectPromise!: Promise<void>
    await act(async () => {
      detectPromise = result.current.handlers.handleAutoDetect()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(mockAutoDetectAccount).toHaveBeenCalledOnce()
    })

    rerender({ isOpen: false })
    rerender({ isOpen: true })
    await waitFor(() => {
      expect(result.current.state.url).toBe("https://first.example.invalid")
    })
    detectDeferred.resolve({
      kind: "detected",
      success: false,
      message: "Detection incomplete",
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      recoveryData: {
        siteType: SITE_TYPES.NEW_API,
        userId: "42",
        accessToken: "first-session-token",
      },
    })

    await act(async () => {
      await detectPromise
    })

    expect(result.current.state.showManualForm).toBe(false)
    expect(result.current.state.detectionError).toBeNull()
    expect(result.current.state.userId).toBe("")
    expect(result.current.state.accessToken).toBe("")
  })

  it("recovers Sub2API refresh credentials for manual completion after auto-detect fails", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      recoveryData: {
        siteType: SITE_TYPES.SUB2API,
        username: "detected-sub-user",
        userId: "9",
        accessToken: "detected-jwt-token",
        authType: AuthTypeEnum.AccessToken,
        sub2apiAuth: {
          refreshToken: "detected-refresh-token",
          tokenExpiresAt: 123456789,
        },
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
      result.current.setters.setUrl("https://sub2.example.invalid")
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://sub2.example.invalid")
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.showManualForm).toBe(true)
    expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    expect(result.current.state.username).toBe("detected-sub-user")
    expect(result.current.state.userId).toBe("9")
    expect(result.current.state.accessToken).toBe("detected-jwt-token")
    expect(result.current.state.sub2apiUseRefreshToken).toBe(true)
    expect(result.current.state.sub2apiRefreshToken).toBe(
      "detected-refresh-token",
    )
    expect(result.current.state.sub2apiTokenExpiresAt).toBe(123456789)
  })

  it("does not restore recovered Sub2API credentials after an explicit opt-out", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      recoveryData: {
        siteType: SITE_TYPES.SUB2API,
        sub2apiAuth: {
          refreshToken: "detected-refresh-token",
          tokenExpiresAt: 123456789,
        },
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
    await waitFor(() => expect(result.current.state).toBeTruthy())

    await act(async () => {
      result.current.setters.setUrl("https://sub2.example.invalid")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
      result.current.setters.setSub2apiRefreshToken("user-refresh-token")
      result.current.setters.setSub2apiTokenExpiresAt(456)
      result.current.handlers.handleSub2apiUseRefreshTokenChange(false)
    })
    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.sub2apiUseRefreshToken).toBe(false)
    expect(result.current.state.sub2apiRefreshToken).toBe("")
    expect(result.current.state.sub2apiTokenExpiresAt).toBeNull()
  })

  it("does not replace an explicitly selected site type after auto-detect fails", async () => {
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: false,
      detailedError: {
        type: AutoDetectErrorType.INVALID_RESPONSE,
        message: "Detection incomplete",
      },
      autoDetectContext: {
        siteType: SITE_TYPES.NEW_API,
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
      result.current.setters.setUrl("https://failing.example.com")
      result.current.setters.setSiteType(SITE_TYPES.SUB2API)
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.SUB2API)
    expect(result.current.state.showManualForm).toBe(true)
  })

  it.each(["url", "close", "cookie"] as const)(
    "ignores automatic cookie completion after changing %s",
    async (change) => {
      const { sendRuntimeMessage } =
        await import("~/utils/browser/runtimeMessages")
      let resolveCookie!: (response: { success: boolean; data: string }) => void
      vi.mocked(sendRuntimeMessage).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCookie = resolve
        }),
      )
      mockAutoDetectAccount.mockResolvedValueOnce({
        success: true,
        data: {
          username: "user",
          accessToken: "token",
          userId: "1",
          siteName: "Site",
          siteType: "new-api",
          checkIn: buildCheckInConfig(),
        },
      })
      const { result, rerender } = renderHook(
        ({ isOpen }) =>
          useAccountDialog({
            mode: DIALOG_MODES.ADD,
            isOpen,
            onClose: vi.fn(),
          }),
        { initialProps: { isOpen: true } },
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      await act(async () => {
        result.current.setters.setUrl("https://cookie.example.com")
        result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      })
      let detecting!: Promise<void>
      act(() => {
        detecting = result.current.handlers.handleAutoDetect()
      })
      await waitFor(() =>
        expect(sendRuntimeMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            action: RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie,
          }),
        ),
      )
      if (change === "close") rerender({ isOpen: false })
      else
        act(() => {
          if (change === "url")
            result.current.setters.setUrl("https://other.example.com")
          else
            result.current.setters.setCookieAuthSessionCookie("session=manual")
        })
      await act(async () => {
        resolveCookie({ success: true, data: "session=old" })
        await detecting
      })
      expect(result.current.state.cookieAuthSessionCookie).toBe(
        change === "cookie" ? "session=manual" : "",
      )
      if (change !== "cookie")
        expect(result.current.state.isDetected).toBe(false)
    },
  )

  it("auto-imports cookie auth headers after a successful cookie-based auto-detect", async () => {
    const { sendRuntimeMessage } =
      await import("~/utils/browser/runtimeMessages")
    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
      success: true,
      data: " session=abc123 ",
    })
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "cookie-user",
        accessToken: "detected-token",
        userId: "12",
        siteName: "Detected Cookie Site",
        siteType: "new-api",
        checkIn: buildCheckInConfig(),
        fetchContext: {
          kind: API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB,
          tabId: 101,
          origin: "https://cookie.example.com",
          incognito: true,
          cookieStoreId: " 1-incognito ",
        },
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
      result.current.setters.setUrl("https://cookie.example.com")
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      result.current.setters.setExchangeRate("7")
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://cookie.example.com")
      expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
      expect(result.current.state.exchangeRate).toBe("7")
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie,
        url: "https://cookie.example.com",
        cookieStoreId: "1-incognito",
      }),
    )
    expect(result.current.state.cookieAuthSessionCookie).toBe("session=abc123")
    expect(result.current.state.showCookiePermissionWarning).toBe(false)
    expect(result.current.state.exchangeRate).toBe("")
    expect(result.current.state.isDetected).toBe(true)

    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
      success: true,
      data: " session=manual ",
    })

    await act(async () => {
      await result.current.handlers.handleImportCookieAuthSessionCookie()
    })

    expect(sendRuntimeMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie,
        url: "https://cookie.example.com",
        cookieStoreId: "1-incognito",
      }),
    )
    expect(result.current.state.cookieAuthSessionCookie).toBe(
      " session=manual ",
    )
  })

  it("shows backend cookie import errors and toggles manual form visibility", async () => {
    const { sendRuntimeMessage } =
      await import("~/utils/browser/runtimeMessages")
    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
      success: false,
      error: "blocked by browser",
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
      result.current.setters.setUrl("https://cookie.example.com")
      result.current.setters.setShowManualForm(true)
    })

    expect(result.current.state.showManualForm).toBe(true)

    await act(async () => {
      result.current.setters.setShowManualForm(false)
    })

    expect(result.current.state.showManualForm).toBe(false)

    await act(async () => {
      await result.current.handlers.handleImportCookieAuthSessionCookie()
    })

    expect(toast.error).toHaveBeenCalledWith(
      "accountDialog:messages.importCookiesFailed",
    )
  })

  it("switches AIHubMix auto-detect results to access-token mode and skips cookie import", async () => {
    const { sendRuntimeMessage } =
      await import("~/utils/browser/runtimeMessages")
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "aihubmix-user",
        accessToken: "aihubmix-access-token",
        userId: "21",
        siteName: "AIHubMix",
        siteType: SITE_TYPES.AIHUBMIX,
        authType: AuthTypeEnum.AccessToken,
        exchangeRate: 7,
        checkIn: buildCheckInConfig(),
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
      result.current.setters.setUrl("https://console.aihubmix.com")
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
      result.current.setters.setCookieAuthSessionCookie("session=old")
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.siteType).toBe(SITE_TYPES.AIHUBMIX)
    expect(result.current.state.authType).toBe(AuthTypeEnum.AccessToken)
    expect(result.current.state.accessToken).toBe("aihubmix-access-token")
    expect(result.current.state.cookieAuthSessionCookie).toBe("")
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("keeps detection successful but shows the permission warning when cookie auto-import is denied", async () => {
    const { sendRuntimeMessage } =
      await import("~/utils/browser/runtimeMessages")
    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
      success: false,
      errorCode: COOKIE_IMPORT_FAILURE_REASONS.PermissionDenied,
    })
    mockAutoDetectAccount.mockResolvedValueOnce({
      success: true,
      message: "ok",
      data: {
        username: "cookie-user",
        accessToken: "detected-token",
        userId: "18",
        siteName: "Detected Cookie Site",
        siteType: "new-api",
        exchangeRate: 7,
        checkIn: buildCheckInConfig(),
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
      result.current.setters.setUrl("https://cookie.example.com")
      result.current.setters.setAuthType(AuthTypeEnum.Cookie)
    })

    await waitFor(() => {
      expect(result.current.state.url).toBe("https://cookie.example.com")
      expect(result.current.state.authType).toBe(AuthTypeEnum.Cookie)
    })

    await act(async () => {
      await result.current.handlers.handleAutoDetect()
    })

    expect(result.current.state.isDetected).toBe(true)
    expect(result.current.state.cookieAuthSessionCookie).toBe("")
    expect(result.current.state.showCookiePermissionWarning).toBe(true)
    expect(toast.error).toHaveBeenCalledWith(
      "accountDialog:messages.importCookiesPermissionDenied",
    )
  })
})
