import { act, render, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  AccountActionsProvider,
  useAccountActionsContext,
} from "~/features/AccountManagement/actions/AccountActionsContext"
import { ExternalCheckInMessageTypes } from "~/services/checkin/externalCheckInMessaging"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { PROTECTION_BYPASS_EXECUTION_VERSION } from "~/services/protectionBypass/contracts"
import {
  ACCOUNT_AUTH_HEALTH_STATUS_CODES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { openTargetedOptionsPage } from "~/utils/navigation/optionsPage"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

// Verifies account action flows through the public context API, including
// refresh, enable/disable, copy URL, custom check-in state, and external
// check-in feedback.
const {
  mockLoadAccountData,
  mockReloadAccountsById,
  mockSendExternalCheckInMessage,
  mockToast,
  mockDeleteAccounts,
  mockRefreshAccount,
  mockGetAccountById,
  mockSetAccountDisabled,
  mockSetAccountsDisabled,
  mockMarkAccountAsCustomCheckedIn,
  mockLoggerError,
  mockStartProductAnalyticsAction,
  mockCompleteProductAnalyticsAction,
  mockGetCurrentTempWindowRequestSource,
  mockWithProtectionBypassUserCommand,
} = vi.hoisted(() => ({
  mockLoadAccountData: vi.fn(),
  mockReloadAccountsById: vi.fn(),
  mockSendExternalCheckInMessage: vi.fn(),
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    promise: vi.fn(),
  },
  mockDeleteAccounts: vi.fn(),
  mockRefreshAccount: vi.fn(),
  mockGetAccountById: vi.fn(),
  mockSetAccountDisabled: vi.fn(),
  mockSetAccountsDisabled: vi.fn(),
  mockMarkAccountAsCustomCheckedIn: vi.fn(),
  mockLoggerError: vi.fn(),
  mockStartProductAnalyticsAction: vi.fn(),
  mockCompleteProductAnalyticsAction: vi.fn(),
  mockGetCurrentTempWindowRequestSource: vi.fn(),
  mockWithProtectionBypassUserCommand: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: mockToast,
}))

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/navigation/optionsPage")>()),
  openTargetedOptionsPage: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("~/services/accounts/accountStorage/accountMutations", () => ({
  accountMutations: {
    deleteAccounts: mockDeleteAccounts,
    setAccountDisabled: mockSetAccountDisabled,
    setAccountsDisabled: mockSetAccountsDisabled,
  },
}))
vi.mock("~/services/accounts/accountStorage/accountRefresh", () => ({
  accountRefresh: { refreshAccount: mockRefreshAccount },
}))
vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAccountById: mockGetAccountById },
}))
vi.mock("~/services/accounts/accountStorage/accountCheckInState", () => ({
  accountCheckInState: {
    markAccountAsCustomCheckedIn: mockMarkAccountAsCustomCheckedIn,
  },
}))

vi.mock(
  "~/services/checkin/externalCheckInMessaging",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/checkin/externalCheckInMessaging")
      >()
    return {
      ...actual,
      sendExternalCheckInMessage: mockSendExternalCheckInMessage,
    }
  },
)

vi.mock("~/features/AccountManagement/data/AccountDataContext", () => ({
  useAccountDataContext: () => ({
    loadAccountData: mockLoadAccountData,
    reloadAccountsById: mockReloadAccountsById,
  }),
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    error: mockLoggerError,
  }),
}))

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/productAnalytics/actions")>()

  return {
    ...actual,
    startProductAnalyticsAction: (...args: unknown[]) =>
      mockStartProductAnalyticsAction(...args),
  }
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

vi.mock("~/services/protectionBypass/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/protectionBypass/client")>()
  return {
    ...actual,
    withProtectionBypassUserCommand: mockWithProtectionBypassUserCommand,
  }
})

/**
 * Helper component to capture and expose the AccountActionsContext value.
 */
function ContextProbe({
  onReady,
}: {
  onReady: (ctx: ReturnType<typeof useAccountActionsContext>) => void
}) {
  const ctx = useAccountActionsContext()
  useEffect(() => {
    onReady(ctx)
  }, [ctx, onReady])
  return null
}

const createAccount = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "account-1",
    name: "Account One",
    baseUrl: "https://account.example.com",
    disabled: false,
    checkIn: { customCheckIn: { isCheckedInToday: false } },
    ...overrides,
  }) as any

const expectExternalCheckInAnalyticsStarted = () => {
  expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
    actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAllExternalCheckIns,
    surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementHeader,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  })
}

const withExternalCheckInAnalytics = <T extends Record<string, unknown>>(
  options?: T,
) => ({
  ...options,
  analyticsContext: {
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
    actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAllExternalCheckIns,
    surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementHeader,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  },
})

const renderContext = async () => {
  let captured: ReturnType<typeof useAccountActionsContext> | undefined
  render(
    <AccountActionsProvider>
      <ContextProbe onReady={(ctx) => (captured = ctx)} />
    </AccountActionsProvider>,
  )

  await waitFor(() => {
    expect(captured).toBeDefined()
  })

  return {
    getContext: () => captured!,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetAccountById.mockReset()
  mockGetCurrentTempWindowRequestSource.mockReturnValue(
    TEMP_WINDOW_REQUEST_SOURCES.Background,
  )
  mockToast.promise.mockImplementation(
    async (promise: Promise<unknown>) => promise,
  )
  mockStartProductAnalyticsAction.mockReturnValue({
    complete: mockCompleteProductAnalyticsAction,
  })
  mockWithProtectionBypassUserCommand.mockImplementation(
    async (
      command: string,
      surface: string,
      work: (execution: unknown) => Promise<unknown>,
    ) =>
      work({
        version: PROTECTION_BYPASS_EXECUTION_VERSION,
        kind: "user_command",
        command,
        surface,
      }),
  )
  Object.assign(navigator, {
    clipboard: {
      writeText: vi.fn(),
    },
  })
})

afterEach(() => {
  vi.clearAllMocks()
})

describe("AccountActionsContext", () => {
  it("opens only unchecked external check-ins by default", async () => {
    const { getContext } = await renderContext()

    const accounts = [
      {
        id: "a1",
        checkIn: { customCheckIn: { isCheckedInToday: true } },
      },
      {
        id: "a2",
        checkIn: { customCheckIn: { isCheckedInToday: false } },
      },
      {
        id: "a3",
        checkIn: { customCheckIn: {} },
      },
    ] as any

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: true,
        data: {
          results: [],
          openedCount: 2,
          markedCount: 2,
          failedCount: 0,
          totalCount: 2,
        },
      })
      await getContext().handleOpenExternalCheckIns(
        accounts,
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockSendExternalCheckInMessage).toHaveBeenCalledTimes(1)
    expect(mockSendExternalCheckInMessage).toHaveBeenCalledWith(
      ExternalCheckInMessageTypes.OpenAndMark,
      {
        accountIds: ["a2", "a3"],
        openInNewWindow: false,
      },
    )
    expect(mockLoadAccountData).toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("opens all external check-ins when openAll is true", async () => {
    const { getContext } = await renderContext()

    const accounts = [
      {
        id: "b1",
        checkIn: { customCheckIn: { isCheckedInToday: true } },
      },
      {
        id: "b2",
        checkIn: { customCheckIn: { isCheckedInToday: false } },
      },
    ] as any

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: true,
        data: {
          results: [],
          openedCount: 2,
          markedCount: 2,
          failedCount: 0,
          totalCount: 2,
        },
      })
      await getContext().handleOpenExternalCheckIns(
        accounts,
        withExternalCheckInAnalytics({ openAll: true }),
      )
    })

    expect(mockSendExternalCheckInMessage).toHaveBeenCalledTimes(1)
    expect(mockSendExternalCheckInMessage).toHaveBeenCalledWith(
      ExternalCheckInMessageTypes.OpenAndMark,
      {
        accountIds: ["b1", "b2"],
        openInNewWindow: false,
      },
    )
    expect(mockLoadAccountData).toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("forwards openInNewWindow to background handler", async () => {
    const { getContext } = await renderContext()

    const accounts = [
      {
        id: "w1",
        checkIn: { customCheckIn: { isCheckedInToday: true } },
      },
      {
        id: "w2",
        checkIn: { customCheckIn: { isCheckedInToday: false } },
      },
    ] as any

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: true,
        data: {
          results: [],
          openedCount: 1,
          markedCount: 1,
          failedCount: 0,
          totalCount: 1,
        },
      })
      await getContext().handleOpenExternalCheckIns(
        accounts,
        withExternalCheckInAnalytics({ openInNewWindow: true }),
      )
    })

    expect(mockSendExternalCheckInMessage).toHaveBeenCalledTimes(1)
    expect(mockSendExternalCheckInMessage).toHaveBeenCalledWith(
      ExternalCheckInMessageTypes.OpenAndMark,
      {
        accountIds: ["w2"],
        openInNewWindow: true,
      },
    )
    expect(mockLoadAccountData).toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("shows a toast when no unchecked external check-ins remain", async () => {
    const { getContext } = await renderContext()

    const accounts = [
      {
        id: "c1",
        checkIn: { customCheckIn: { isCheckedInToday: true } },
      },
      {
        id: "c2",
        checkIn: { customCheckIn: { isCheckedInToday: true } },
      },
    ] as any

    await act(async () => {
      await getContext().handleOpenExternalCheckIns(
        accounts,
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockSendExternalCheckInMessage).not.toHaveBeenCalled()
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:toast.error.externalCheckInNonePending",
    )
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
    )
  })

  it("skips unchecked external check-ins without analytics context", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      await getContext().handleOpenExternalCheckIns([
        createAccount({
          id: "checked-without-analytics",
          checkIn: { customCheckIn: { isCheckedInToday: true } },
        }),
      ])
    })

    expect(mockSendExternalCheckInMessage).not.toHaveBeenCalled()
    expect(mockStartProductAnalyticsAction).not.toHaveBeenCalled()
    expect(mockCompleteProductAnalyticsAction).not.toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:toast.error.externalCheckInNonePending",
    )
  })

  it("refreshes enabled accounts, exposes the in-flight id, and skips concurrent refreshes", async () => {
    mockGetCurrentTempWindowRequestSource.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )
    const { getContext } = await renderContext()
    let resolveRefresh: ((value: { refreshed: boolean }) => void) | undefined
    const refreshResult = new Promise<{ refreshed: boolean }>((resolve) => {
      resolveRefresh = resolve
    })
    const account = createAccount({ id: "refresh-1", name: "Refresh Me" })

    mockRefreshAccount.mockReturnValueOnce(refreshResult)

    act(() => {
      void getContext().handleRefreshAccount(account, false)
    })

    await waitFor(() => {
      expect(getContext().refreshingAccountId).toBe("refresh-1")
    })

    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "refresh-2", name: "Skipped" }),
      )
    })

    expect(mockRefreshAccount).toHaveBeenCalledTimes(1)
    expect(mockRefreshAccount).toHaveBeenCalledWith("refresh-1", false, {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      protectionBypassExecution: expect.objectContaining({
        version: PROTECTION_BYPASS_EXECUTION_VERSION,
        kind: "user_command",
      }),
    })
    expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledTimes(1)
    expect(mockGetCurrentTempWindowRequestSource).toHaveBeenCalledTimes(1)

    const refreshToastPromise = mockToast.promise.mock.calls[0]?.[0]
    const toastConfig = mockToast.promise.mock.calls[0]?.[1]
    expect(mockToast.promise).toHaveBeenCalledTimes(1)
    expect(toastConfig.loading).toBe("messages:toast.loading.refreshingAccount")
    expect(toastConfig.error).toBe("messages:toast.error.refreshAccount")
    expect(toastConfig.success("resolved-message")).toBe("resolved-message")

    await act(async () => {
      resolveRefresh?.({
        refreshed: false,
        skippedReason: "interval_not_elapsed",
      } as never)
      await refreshResult
    })

    await expect(refreshToastPromise).resolves.toBe(
      "messages:toast.success.refreshSkipped",
    )
    await waitFor(() => {
      expect(getContext().refreshingAccountId).toBeNull()
    })
    expect(mockLoadAccountData).toHaveBeenCalledTimes(1)
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledTimes(1)
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshAccount,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      {
        diagnostics: {
          context: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
            siteType: account.siteType,
            requestedAuthMode: account.authType,
          },
          outcome: {
            itemCount: 1,
            successCount: 0,
            failureCount: 0,
            skippedCount: 1,
          },
        },
      },
    )
  })

  it("reports an account save failure as a refresh error", async () => {
    const { getContext } = await renderContext()
    mockRefreshAccount.mockResolvedValueOnce({ refreshed: false })
    mockToast.promise.mockImplementationOnce((promise) => promise)
    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "failed-save", name: "Failed save" }),
        false,
      )
    })
    await expect(mockToast.promise.mock.calls[0]?.[0]).rejects.toThrow()
    expect(mockLoggerError).toHaveBeenCalled()
  })

  it("blocks duplicate row refreshes while grant creation is pending", async () => {
    const { getContext } = await renderContext()
    let releaseGrant!: () => void
    const grantReady = new Promise<void>((resolve) => {
      releaseGrant = resolve
    })
    mockWithProtectionBypassUserCommand.mockImplementationOnce(
      async (
        command: string,
        surface: string,
        work: (execution: unknown) => Promise<unknown>,
      ) => {
        await grantReady
        return work({
          version: PROTECTION_BYPASS_EXECUTION_VERSION,
          kind: "user_command",
          command,
          surface,
        })
      },
    )
    mockRefreshAccount.mockResolvedValueOnce({ refreshed: true })
    const account = createAccount({ id: "pending-grant" })

    let firstRefresh!: Promise<void>
    act(() => {
      firstRefresh = getContext().handleRefreshAccount(account, false)
      void getContext().handleRefreshAccount(account, false)
    })

    expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledTimes(1)
    expect(mockRefreshAccount).not.toHaveBeenCalled()

    await act(async () => {
      releaseGrant()
      await firstRefresh
    })

    expect(mockRefreshAccount).toHaveBeenCalledTimes(1)
  })

  it("uses the refreshed success message when account data actually changes", async () => {
    const { getContext } = await renderContext()

    mockRefreshAccount.mockResolvedValueOnce({ refreshed: true })

    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "refresh-success", name: "Fresh Account" }),
      )
    })

    await expect(atIndex(mockToast.promise.mock.calls, 0)[0]).resolves.toBe(
      "messages:toast.success.refreshAccount",
    )
    expect(mockLoadAccountData).toHaveBeenCalledTimes(1)
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        diagnostics: {
          context: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          },
          outcome: {
            itemCount: 1,
            successCount: 1,
            failureCount: 0,
            skippedCount: 0,
          },
        },
      },
    )
  })

  it("guides APIONE users back to the saved browser login after a rejected refresh", async () => {
    const { getContext } = await renderContext()
    const account = createAccount({
      siteType: SITE_TYPES.APIONE,
      authType: AuthTypeEnum.Cookie,
    })
    mockRefreshAccount.mockResolvedValueOnce(null)
    mockGetAccountById.mockResolvedValueOnce({
      id: account.id,
      site_type: SITE_TYPES.APIONE,
      authType: AuthTypeEnum.Cookie,
      health: {
        status: SiteHealthStatus.Warning,
        code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
      },
    })
    await act(async () => {
      await getContext().handleRefreshAccount(account)
    })
    expect(mockToast.warning).toHaveBeenCalledWith(
      "accountDialog:siteInfo.browserCookieSessionOnly",
      { title: "messages:toast.error.refreshAccount" },
    )
  })

  it.each(["returned", "persisted"] as const)(
    "guides a rejected Cookie refresh using %s health to login configuration",
    async (healthSource) => {
      const { getContext } = await renderContext()
      const account = createAccount({
        siteType: SITE_TYPES.ANYROUTER,
        authType: AuthTypeEnum.Cookie,
      })
      const refreshedAccount = {
        id: account.id,
        site_url: account.baseUrl,
        site_type: SITE_TYPES.ANYROUTER,
        authType: AuthTypeEnum.Cookie,
        health: {
          status: SiteHealthStatus.Warning,
          code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
        },
      }
      mockRefreshAccount.mockResolvedValueOnce(
        healthSource === "returned"
          ? { refreshed: true, account: refreshedAccount }
          : null,
      )
      mockGetAccountById.mockResolvedValueOnce(refreshedAccount)
      await act(async () => {
        await getContext().handleRefreshAccount(account)
      })
      expect(mockToast.warning).toHaveBeenCalledWith(
        "accountDialog:login.recoveryFailureDescription",
        expect.objectContaining({
          action: expect.objectContaining({
            label: "accountDialog:login.configureRecovery",
            onClick: expect.any(Function),
          }),
        }),
      )
      await expect(
        atIndex(mockToast.promise.mock.calls, 0)[0],
      ).resolves.toBeNull()
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          diagnostics: expect.objectContaining({
            outcome: {
              itemCount: 1,
              successCount: 0,
              failureCount: 1,
              skippedCount: 0,
            },
          }),
        }),
      )
      await act(async () => {
        await atIndex(mockToast.warning.mock.calls, 0)[1].action.onClick()
      })
      expect(openTargetedOptionsPage).toHaveBeenCalledWith(
        expect.objectContaining({
          inPageSearchParams: {
            action: "edit",
            accountId: account.id,
            focusSection: "account-login",
          },
        }),
      )
      expect(mockRefreshAccount).toHaveBeenCalledTimes(1)
    },
  )

  it("reports a failed recovery configuration navigation so the notification action can be retried", async () => {
    const { getContext } = await renderContext()
    const account = createAccount({
      siteType: SITE_TYPES.ANYROUTER,
      authType: AuthTypeEnum.Cookie,
    })
    mockRefreshAccount.mockResolvedValueOnce({
      refreshed: true,
      account: {
        id: account.id,
        site_url: account.baseUrl,
        site_type: SITE_TYPES.ANYROUTER,
        authType: AuthTypeEnum.Cookie,
        health: {
          status: SiteHealthStatus.Warning,
          code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
        },
      },
    })
    await act(async () => {
      await getContext().handleRefreshAccount(account)
    })
    const navigationError = new Error("Unable to open account configuration")
    vi.mocked(openTargetedOptionsPage).mockRejectedValueOnce(navigationError)
    await expect(
      atIndex(mockToast.warning.mock.calls, 0)[1].action.onClick(),
    ).rejects.toBe(navigationError)
    expect(mockToast.error).toHaveBeenCalledWith(navigationError.message)
    expect(mockLoggerError).toHaveBeenCalledWith(
      "Failed to open account login configuration",
      expect.objectContaining({
        accountId: account.id,
        error: navigationError,
      }),
    )
    expect(mockRefreshAccount).toHaveBeenCalledTimes(1)
  })

  it.each([
    { site_type: SITE_TYPES.NEW_API, authType: AuthTypeEnum.Cookie },
    { site_type: SITE_TYPES.ANYROUTER, authType: AuthTypeEnum.AccessToken },
    {
      site_type: SITE_TYPES.ANYROUTER,
      authType: AuthTypeEnum.Cookie,
      health: { status: SiteHealthStatus.Warning, reason: "HTTP 401 text" },
    },
  ])(
    "keeps other refresh feedback outside login recovery (%j)",
    async (overrides) => {
      const { getContext } = await renderContext()
      mockRefreshAccount.mockResolvedValueOnce({
        refreshed: true,
        account: {
          health: {
            status: SiteHealthStatus.Warning,
            code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
          },
          ...overrides,
        },
      })
      await act(async () => {
        await getContext().handleRefreshAccount(createAccount())
      })
      expect(mockToast.warning).not.toHaveBeenCalled()
      await expect(atIndex(mockToast.promise.mock.calls, 0)[0]).resolves.toBe(
        "messages:toast.success.refreshAccount",
      )
    },
  )

  it("reports partial success when account data refreshed but the check-in query failed", async () => {
    const { getContext } = await renderContext()
    mockRefreshAccount.mockResolvedValueOnce({
      refreshed: true,
      checkInStatusRefreshOutcome: "unavailable",
    })
    await act(async () => {
      await getContext().handleRefreshAccount(createAccount({ id: "partial" }))
    })
    await expect(atIndex(mockToast.promise.mock.calls, 0)[0]).resolves.toBe(
      "account:list.site.checkInRefreshPartial",
    )
    expect(mockLoadAccountData).toHaveBeenCalledOnce()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.anything(),
    )
  })

  it("does not attempt to refresh disabled accounts", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "disabled-refresh", disabled: true }),
      )
    })

    expect(mockRefreshAccount).not.toHaveBeenCalled()
    expect(mockToast.promise).not.toHaveBeenCalled()
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockStartProductAnalyticsAction).not.toHaveBeenCalled()
    expect(mockCompleteProductAnalyticsAction).not.toHaveBeenCalled()
  })

  it("reloads persisted failed health before reporting a failed refresh", async () => {
    const { getContext } = await renderContext()
    mockRefreshAccount.mockResolvedValueOnce(null)
    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "unauthorized", name: "PM-Plan" }),
      )
    })
    await expect(atIndex(mockToast.promise.mock.calls, 0)[0]).rejects.toThrow(
      "messages:toast.error.refreshAccount",
    )
    expect(mockLoadAccountData).toHaveBeenCalledOnce()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.anything(),
    )
  })

  it("tracks failed single refresh outcomes when storage returns false", async () => {
    const { getContext } = await renderContext()

    mockRefreshAccount.mockResolvedValueOnce(false)

    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "refresh-false", name: "False Refresh" }),
      )
    })

    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        diagnostics: {
          context: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          },
          outcome: {
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
            skippedCount: 0,
          },
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Request,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
          },
        },
      },
    )
  })

  it("tracks failed single refresh outcomes when storage throws", async () => {
    const { getContext } = await renderContext()

    mockRefreshAccount.mockRejectedValueOnce(new Error("refresh exploded"))

    await act(async () => {
      await getContext().handleRefreshAccount(
        createAccount({ id: "refresh-throws", name: "Throwing Refresh" }),
      )
    })

    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        diagnostics: {
          context: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          },
          outcome: {
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
            skippedCount: 0,
          },
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Request,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
          },
        },
      },
    )
  })

  it("shows success feedback for both disabling and enabling accounts", async () => {
    const { getContext } = await renderContext()
    const account = createAccount({ id: "toggle-1", name: "Toggle Account" })

    mockSetAccountDisabled
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)

    let disableResult: boolean | undefined
    let enableResult: boolean | undefined
    await act(async () => {
      disableResult = await getContext().handleSetAccountDisabled(account, true)
      enableResult = await getContext().handleSetAccountDisabled(account, false)
    })

    expect(mockSetAccountDisabled).toHaveBeenNthCalledWith(1, "toggle-1", true)
    expect(mockSetAccountDisabled).toHaveBeenNthCalledWith(2, "toggle-1", false)
    expect(disableResult).toBe(true)
    expect(enableResult).toBe(true)
    expect(mockReloadAccountsById).toHaveBeenNthCalledWith(1, ["toggle-1"])
    expect(mockReloadAccountsById).toHaveBeenNthCalledWith(2, ["toggle-1"])
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenNthCalledWith(
      1,
      "messages:toast.success.accountDisabled",
    )
    expect(mockToast.success).toHaveBeenNthCalledWith(
      2,
      "messages:toast.success.accountEnabled",
    )
  })

  it("shows a fallback error when account disable updates fail", async () => {
    const { getContext } = await renderContext()

    mockSetAccountDisabled.mockResolvedValueOnce(false)

    let result: boolean | undefined
    await act(async () => {
      result = await getContext().handleSetAccountDisabled(
        createAccount({ id: "toggle-fail" }),
        true,
      )
    })

    expect(result).toBe(false)
    expect(mockReloadAccountsById).not.toHaveBeenCalled()
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:toast.error.operationFailed",
    )
  })

  it("bulk-disables only accounts that still need updates and reports the updated count", async () => {
    const { getContext } = await renderContext()

    mockSetAccountsDisabled.mockResolvedValueOnce({
      updatedCount: 2,
      updatedIds: ["bulk-a", "bulk-c"],
    })

    await act(async () => {
      await getContext().handleSetAccountsDisabled(
        [
          createAccount({ id: "bulk-a", disabled: false }),
          createAccount({ id: "bulk-b", disabled: true }),
          createAccount({ id: "bulk-c", disabled: false }),
          createAccount({ id: "bulk-a", disabled: false }),
        ],
        true,
      )
    })

    expect(mockSetAccountsDisabled).toHaveBeenCalledWith(
      ["bulk-a", "bulk-c"],
      true,
    )
    expect(mockReloadAccountsById).toHaveBeenCalledWith(["bulk-a", "bulk-c"])
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalledWith(
      "messages:toast.success.accountsDisabled",
    )
  })

  it("bulk-re-enables only accounts that still need updates and reports the updated count", async () => {
    const { getContext } = await renderContext()

    mockSetAccountsDisabled.mockResolvedValueOnce({
      updatedCount: 2,
      updatedIds: ["enable-a", "enable-c"],
    })

    await act(async () => {
      await getContext().handleSetAccountsDisabled(
        [
          createAccount({ id: "enable-a", disabled: true }),
          createAccount({ id: "enable-b", disabled: false }),
          createAccount({ id: "enable-c", disabled: true }),
          createAccount({ id: "enable-a", disabled: true }),
        ],
        false,
      )
    })

    expect(mockSetAccountsDisabled).toHaveBeenCalledWith(
      ["enable-a", "enable-c"],
      false,
    )
    expect(mockReloadAccountsById).toHaveBeenCalledWith([
      "enable-a",
      "enable-c",
    ])
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalledWith(
      "messages:toast.success.accountsEnabled",
    )
  })

  it("shows a generic failure toast when bulk disable returns no updates", async () => {
    const { getContext } = await renderContext()

    mockSetAccountsDisabled.mockResolvedValueOnce({
      updatedCount: 0,
      updatedIds: [],
    })

    await act(async () => {
      await getContext().handleSetAccountsDisabled(
        [createAccount({ id: "bulk-noop", disabled: false })],
        true,
      )
    })

    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockReloadAccountsById).not.toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:toast.error.operationFailedGeneric",
    )
  })

  it("bulk-deletes deduped accounts, reloads data, and reports success", async () => {
    const { getContext } = await renderContext()

    mockDeleteAccounts.mockResolvedValueOnce({
      deletedCount: 2,
      deletedIds: ["delete-a", "delete-b"],
    })

    await act(async () => {
      await expect(
        getContext().handleDeleteAccounts([
          createAccount({ id: "delete-a" }),
          createAccount({ id: "delete-b" }),
          createAccount({ id: "delete-a" }),
        ]),
      ).resolves.toEqual({
        deletedCount: 2,
        deletedIds: ["delete-a", "delete-b"],
      })
    })

    expect(mockDeleteAccounts).toHaveBeenCalledWith(["delete-a", "delete-b"])
    expect(mockLoadAccountData).toHaveBeenCalledTimes(1)
    expect(mockToast.promise).toHaveBeenCalledTimes(1)
  })

  it("skips bulk-delete side effects when no account ids are provided", async () => {
    const { getContext } = await renderContext()

    await expect(getContext().handleDeleteAccounts([])).resolves.toEqual({
      deletedCount: 0,
      deletedIds: [],
    })

    expect(mockDeleteAccounts).not.toHaveBeenCalled()
    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockToast.promise).not.toHaveBeenCalled()
  })

  it("reports a failed bulk deletion without reloading accounts", async () => {
    const { getContext } = await renderContext()
    const failure = new Error("Storage unavailable")
    mockDeleteAccounts.mockRejectedValueOnce(failure)
    mockToast.promise.mockImplementationOnce(
      async (
        promise: Promise<unknown>,
        messages: { error: (error: unknown) => string },
      ) =>
        promise.catch((error) => {
          mockToast.error(messages.error(error))
          throw error
        }),
    )

    await expect(
      getContext().handleDeleteAccounts([createAccount({ id: "delete-a" })]),
    ).rejects.toBe(failure)

    expect(mockToast.error).toHaveBeenCalledWith("account:delete.deleteFailed")
    expect(mockLoadAccountData).not.toHaveBeenCalled()
  })

  it("copies account URLs to the clipboard and reports success", async () => {
    const { getContext } = await renderContext()
    const writeTextMock = vi.mocked(navigator.clipboard.writeText)

    await act(async () => {
      getContext().handleCopyUrl(
        createAccount({
          id: "copy-url",
          name: "Copy URL",
          baseUrl: "https://copied.example.com",
        }),
      )
    })

    expect(writeTextMock).toHaveBeenCalledWith("https://copied.example.com")
    expect(mockToast.success).toHaveBeenCalledWith(
      "messages:toast.success.urlCopied",
    )
  })

  it("marks custom check-ins only for enabled accounts and reloads only on successful updates", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      await getContext().handleMarkCustomCheckInAsCheckedIn(
        createAccount({ id: "checked-disabled", disabled: true }),
      )
    })

    expect(mockMarkAccountAsCustomCheckedIn).not.toHaveBeenCalled()

    mockMarkAccountAsCustomCheckedIn
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)

    await act(async () => {
      await getContext().handleMarkCustomCheckInAsCheckedIn(
        createAccount({ id: "checked-success" }),
      )
      await getContext().handleMarkCustomCheckInAsCheckedIn(
        createAccount({ id: "checked-noop" }),
      )
    })

    expect(mockMarkAccountAsCustomCheckedIn).toHaveBeenNthCalledWith(
      1,
      "checked-success",
    )
    expect(mockMarkAccountAsCustomCheckedIn).toHaveBeenNthCalledWith(
      2,
      "checked-noop",
    )
    expect(mockLoadAccountData).toHaveBeenCalledTimes(1)
  })

  it("reports partial external check-in failures after reloading account data", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: true,
        data: {
          results: [],
          openedCount: 1,
          markedCount: 1,
          failedCount: 1,
          totalCount: 2,
        },
      })
      await getContext().handleOpenExternalCheckIns(
        [createAccount({ id: "open-1" }), createAccount({ id: "open-2" })],
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockLoadAccountData).toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:toast.error.externalCheckInPartialFailed",
    )
    expect(mockToast.success).not.toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        diagnostics: {
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
          },
        },
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      },
    )
  })

  it("falls back to runtime errors when external check-in open responses are empty", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: false,
        error: "Background unavailable",
      })
      await getContext().handleOpenExternalCheckIns(
        [createAccount({ id: "e1" })],
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockLoggerError).toHaveBeenCalledWith(
      "Error opening external check-ins",
      expect.any(Error),
    )
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:errors.operation.failed",
    )
    expect(mockToast.success).not.toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        diagnostics: {
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.InvalidResponseShape,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Response,
          },
        },
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
      },
    )
  })

  it("keeps successful external check-in feedback when account reload fails", async () => {
    const { getContext } = await renderContext()

    mockLoadAccountData.mockRejectedValueOnce(new Error("reload failed"))

    await act(async () => {
      mockSendExternalCheckInMessage.mockResolvedValueOnce({
        success: true,
        data: {
          results: [],
          openedCount: 1,
          markedCount: 1,
          failedCount: 0,
          totalCount: 1,
        },
      })
      await getContext().handleOpenExternalCheckIns(
        [createAccount({ id: "reload-fails" })],
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockLoadAccountData).toHaveBeenCalled()
    expect(mockToast.error).not.toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalledWith(
      "messages:toast.success.externalCheckInOpened",
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("maps structured runtime send failures for external check-ins to safe analytics categories", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      mockSendExternalCheckInMessage.mockRejectedValueOnce(
        Object.assign(new Error("private runtime failure"), {
          code: "TEMP_WINDOW_PERMISSION_REQUIRED",
        }),
      )
      await getContext().handleOpenExternalCheckIns(
        [createAccount({ id: "permission-open" })],
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:errors.operation.failed",
    )
    expect(mockToast.success).not.toHaveBeenCalled()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        diagnostics: {
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Permission,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.PermissionDenied,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Request,
          },
        },
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Permission,
      },
    )
    expect(
      JSON.stringify(mockCompleteProductAnalyticsAction.mock.calls),
    ).not.toContain("private runtime failure")
  })

  it("tracks thrown external check-in errors without blocking user feedback", async () => {
    const { getContext } = await renderContext()

    await act(async () => {
      mockSendExternalCheckInMessage.mockRejectedValueOnce(
        new Error("open failed"),
      )
      mockCompleteProductAnalyticsAction.mockRejectedValueOnce(
        new Error("analytics failed"),
      )
      await getContext().handleOpenExternalCheckIns(
        [createAccount({ id: "throw-1" })],
        withExternalCheckInAnalytics(),
      )
    })

    expect(mockLoadAccountData).not.toHaveBeenCalled()
    expect(mockLoggerError).toHaveBeenCalledWith(
      "Error opening external check-ins",
      expect.any(Error),
    )
    expect(mockToast.error).toHaveBeenCalledWith(
      "messages:errors.operation.failed",
    )
    expect(mockToast.success).not.toHaveBeenCalled()
    expectExternalCheckInAnalyticsStarted()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        diagnostics: {
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Request,
          },
        },
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      },
    )
  })
})
