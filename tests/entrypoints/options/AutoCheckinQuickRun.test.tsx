import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import * as userPreferencesContext from "~/contexts/UserPreferencesContext"
import AutoCheckin from "~/entrypoints/options/pages/AutoCheckin"
import { useAutoCheckinStatusWorkspace } from "~/features/AutoCheckin/workspace/useAutoCheckinStatusWorkspace"
import { DevPanel } from "~/features/DevPanel/DevPanel"
import { DevPanelProvider } from "~/features/DevPanel/DevPanelSectionsContext"
import { UpdateLogDialogProvider } from "~/features/UpdateLog"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  PROTECTION_BYPASS_EXECUTION_VERSION,
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { fireEvent, render, screen, waitFor } from "~~/tests/test-utils/render"

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, reject, resolve }
}

const {
  startProductAnalyticsActionMock,
  completeProductAnalyticsActionMock,
  trackProductAnalyticsActionStartedMock,
  sendAutoCheckinMessageMock,
  pushWithinOptionsPageMock,
  getCurrentTempWindowRequestSourceMock,
  withProtectionBypassUserCommandMock,
} = vi.hoisted(() => ({
  startProductAnalyticsActionMock: vi.fn(),
  completeProductAnalyticsActionMock: vi.fn(),
  trackProductAnalyticsActionStartedMock: vi.fn(),
  sendAutoCheckinMessageMock: vi.fn(),
  pushWithinOptionsPageMock: vi.fn(),
  getCurrentTempWindowRequestSourceMock: vi.fn(),
  withProtectionBypassUserCommandMock: vi.fn(),
}))

vi.mock("~/utils/browser/tempWindowRequestSource", () => ({
  getCurrentTempWindowRequestSource: getCurrentTempWindowRequestSourceMock,
}))

vi.mock("~/lib/notify", () => ({
  default: {
    loading: vi.fn(),
    dismiss: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: startProductAnalyticsActionMock,
  trackProductAnalyticsActionStarted: trackProductAnalyticsActionStartedMock,
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: {
    getAllAccounts: vi.fn(),
  },
}))

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()

  return { ...actual, pushWithinOptionsPage: pushWithinOptionsPageMock }
})

vi.mock("~/services/checkin/autoCheckin/messaging", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/checkin/autoCheckin/messaging")
    >()

  return {
    ...actual,
    sendAutoCheckinMessage: sendAutoCheckinMessageMock,
  }
})

vi.mock("~/services/protectionBypass/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/protectionBypass/client")>()
  return {
    ...actual,
    withProtectionBypassUserCommand: withProtectionBypassUserCommandMock,
  }
})

vi.mock("~/utils/core/environment", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/core/environment")>()

  return {
    ...actual,
    isDevelopmentMode: () => true,
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe("AutoCheckin quick run", () => {
  beforeEach(() => {
    getCurrentTempWindowRequestSourceMock.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([] as any)
    withProtectionBypassUserCommandMock.mockImplementation(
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

  it("shows an account setup empty state when no account can run auto check-in", async () => {
    const user = userEvent.setup()
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return {
          success: true,
          data: { perAccount: {} },
        }
      }

      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    expect(
      await screen.findByText("autoCheckin:execution.empty.noAccounts"),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.empty.addAccount",
      }),
    )

    expect(pushWithinOptionsPageMock).toHaveBeenCalledWith(
      `#${MENU_ITEM_IDS.ACCOUNT}`,
    )
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinAccountSetup,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinEmptyState,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          targetKind: "options_page",
        },
      },
    )
  })

  it("uses the batch-check-in title and description when automatic runs are disabled", async () => {
    vi.spyOn(
      userPreferencesContext,
      "useUserPreferencesContext",
    ).mockReturnValue({
      preferences: {
        autoCheckin: {
          globalEnabled: false,
        },
      },
    } as any)
    sendAutoCheckinMessageMock.mockResolvedValue({
      success: true,
      data: { perAccount: {} },
    })

    render(<AutoCheckin routeParams={{}} />)

    expect(
      await screen.findByText("autoCheckin:execution.manualTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("autoCheckin:manualDescription"),
    ).toBeInTheDocument()
  })

  it("shows an account setup empty state when no enabled account supports detection", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([
      {
        id: "manual-account",
        disabled: false,
        site_type: SITE_TYPES.NEW_API,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: false,
          automaticExecutionEnabled: true,
        }),
      },
    ] as any)
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return {
          success: true,
          data: { perAccount: {} },
        }
      }

      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    expect(
      await screen.findByText(
        "autoCheckin:execution.empty.noDetectionAccounts",
      ),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.empty.openAccounts",
      }),
    )

    expect(pushWithinOptionsPageMock).toHaveBeenCalledWith(
      `#${MENU_ITEM_IDS.ACCOUNT}`,
    )
  })

  it("recognizes a selected method as ready for auto check-in", async () => {
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([
      {
        id: "ready-account",
        disabled: false,
        site_type: SITE_TYPES.NEW_API,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      },
    ] as any)
    sendAutoCheckinMessageMock.mockResolvedValue({
      success: true,
      data: { perAccount: {} },
    })

    render(<AutoCheckin routeParams={{}} />)

    expect(
      await screen.findByText(
        /autoCheckin:execution\.empty\.no(?:History|Results)$/,
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("autoCheckin:execution.empty.noDetectionAccounts"),
    ).not.toBeInTheDocument()
  })

  it("does not block auto check-in results when account setup lookup fails", async () => {
    vi.mocked(accountQueries.getAllAccounts).mockRejectedValue(
      new Error("account storage unavailable"),
    )
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return {
          success: true,
          data: {
            perAccount: {
              alpha: {
                accountId: "alpha",
                accountName: "Alpha",
                status: CHECKIN_RESULT_STATUS.SUCCESS,
                timestamp: 1700000000000,
                message: "ok",
              },
            },
          },
        }
      }

      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    expect(await screen.findByText("Alpha")).toBeInTheDocument()
    expect(
      screen.queryByText("autoCheckin:execution.empty.noAccounts"),
    ).not.toBeInTheDocument()
  })

  it("lets the user retry an unavailable check-in status", async () => {
    const user = userEvent.setup()
    sendAutoCheckinMessageMock.mockImplementationOnce(async () => ({
      success: false,
    }))
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus)
        return {
          success: true,
          data: {
            perAccount: {
              alpha: {
                accountId: "alpha",
                accountName: "Recovered account",
                status: CHECKIN_RESULT_STATUS.SUCCESS,
                timestamp: 1700000000000,
              },
            },
          },
        }
      return { success: true }
    })
    render(<AutoCheckin routeParams={{}} />)

    const retry = await screen.findByRole("button", {
      name: "autoCheckin:execution.retryStatusLoad",
    })
    await user.click(retry)
    expect(await screen.findByText("Recovered account")).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "autoCheckin:execution.retryStatusLoad",
      }),
    ).not.toBeInTheDocument()
  })

  it("keeps the latest website account without dropping other pending lookups", async () => {
    const pending = createDeferred<void>()
    const lookups: string[] = []
    sendAutoCheckinMessageMock.mockImplementation(async (type, payload) => {
      if (type === AutoCheckinMessageTypes.GetAccountInfo) {
        const id = payload.accountId
        lookups.push(id)
        await pending.promise
        return { success: true, data: buildDisplaySiteData({ id }) }
      }
      return {
        success: true,
        data: {
          perAccount: {
            website: {
              accountId: "website",
              accountName: "Website",
              status: CHECKIN_RESULT_STATUS.SKIPPED,
              reasonCode: "manual_checkin_required",
              timestamp: 1,
            },
            other: {
              accountId: "other",
              accountName: "Other",
              status: CHECKIN_RESULT_STATUS.SUCCESS,
              timestamp: 2,
            },
          },
        },
      }
    })
    const { result } = renderHook(() => useAutoCheckinStatusWorkspace(false))
    await waitFor(() => expect(lookups).toHaveLength(2))
    const saved = buildSiteAccount({
      id: "website",
      site_url: "https://updated.example",
    })
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([saved])
    await act(async () => {
      await result.current.loadStatus()
      pending.resolve()
    })
    expect(result.current.accountInfoById.website?.baseUrl).toBe(saved.site_url)
    expect(result.current.accountInfoById.other?.id).toBe("other")
    expect(lookups).toHaveLength(2)
  })

  it("refreshes the displayed CNY reward when the saved account rate changes", async () => {
    const user = userEvent.setup()
    const usePreferences = userPreferencesContext.useUserPreferencesContext
    vi.spyOn(
      userPreferencesContext,
      "useUserPreferencesContext",
    ).mockImplementation(() => ({
      ...usePreferences(),
      currencyType: "CNY",
      currencyDisplay: "CNY",
    }))
    const savedAccount = buildSiteAccount({ id: "alpha", exchange_rate: 6.5 })
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([savedAccount])
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetAccountInfo)
        return {
          success: true,
          data: buildDisplaySiteData({ id: "alpha", exchangeRate: 6.5 }),
        }
      if (type === AutoCheckinMessageTypes.GetStatus)
        return {
          success: true,
          data: {
            perAccount: {
              alpha: {
                accountId: "alpha",
                accountName: "Alpha",
                status: CHECKIN_RESULT_STATUS.SUCCESS,
                timestamp: 1700000000000,
                reward: { quota: 500000 },
              },
            },
          },
        }
      return { success: true }
    })
    render(<AutoCheckin routeParams={{}} />)

    expect(await screen.findByText("+¥6.50")).toBeVisible()
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValue([
      { ...savedAccount, exchange_rate: 7.25 },
    ])
    await user.click(
      screen.getByRole("button", { name: "autoCheckin:execution.runNow" }),
    )
    expect(await screen.findByText("+¥7.25")).toBeVisible()
    expect(screen.queryByText("+¥6.50")).not.toBeInTheDocument()
  })

  it("captures the popup source when routeParams.runNow triggers a run", async () => {
    const navigation = await import("~/utils/navigation/optionsPage")
    const navigateWithinOptionsPageSpy = vi
      .spyOn(navigation, "navigateWithinOptionsPage")
      .mockImplementation(vi.fn() as any)

    let statusCalls = 0
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        statusCalls += 1
        return {
          success: true,
          data:
            statusCalls === 1
              ? { perAccount: {} }
              : {
                  perAccount: {},
                  summary: {
                    totalEligible: 3,
                    executed: 3,
                    successCount: 2,
                    failedCount: 1,
                    skippedCount: 0,
                    needsRetry: true,
                  },
                },
        }
      }
      if (type === AutoCheckinMessageTypes.RunNow) {
        return { success: true }
      }
      return { success: true }
    })

    render(<AutoCheckin routeParams={{ runNow: "true" }} />)

    await screen.findByRole("button", { name: /execution\.runNow/i })

    expect(sendAutoCheckinMessageMock).toHaveBeenCalledWith(
      AutoCheckinMessageTypes.GetStatus,
    )
    expect(sendAutoCheckinMessageMock).toHaveBeenCalledWith(
      AutoCheckinMessageTypes.RunNow,
      {
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          PROTECTION_BYPASS_SURFACES.Popup,
        ),
      },
    )
    expect(withProtectionBypassUserCommandMock).toHaveBeenCalledWith(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      PROTECTION_BYPASS_SURFACES.Popup,
      expect.any(Function),
    )
    expect(getCurrentTempWindowRequestSourceMock).toHaveBeenCalledTimes(1)
    expect(
      sendAutoCheckinMessageMock.mock.calls.filter(
        ([type]) => type === AutoCheckinMessageTypes.RunNow,
      ),
    ).toHaveLength(1)
    expect(navigateWithinOptionsPageSpy).toHaveBeenCalled()
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunAutoCheckinNow,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinActionBar,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        {
          insights: {
            itemCount: 3,
            successCount: 2,
            failureCount: 1,
            skippedCount: 0,
          },
        },
      )
    })
  })

  it("does not auto-trigger runNow when routeParams.runNow is absent", async () => {
    sendAutoCheckinMessageMock.mockResolvedValue({
      success: true,
      data: { perAccount: {} },
    })

    render(<AutoCheckin routeParams={{}} />)

    await screen.findByRole("button", { name: /execution\.runNow/i })

    expect(sendAutoCheckinMessageMock).toHaveBeenCalledWith(
      AutoCheckinMessageTypes.GetStatus,
    )
    expect(sendAutoCheckinMessageMock).not.toHaveBeenCalledWith(
      AutoCheckinMessageTypes.RunNow,
      expect.anything(),
    )
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("completes run-now analytics as skipped when every eligible account is skipped", async () => {
    const user = userEvent.setup()

    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return { success: true, data: { perAccount: {} } }
      }
      if (type === AutoCheckinMessageTypes.RunNow) {
        return {
          success: true,
          summary: {
            totalEligible: 2,
            executed: 0,
            successCount: 0,
            failedCount: 0,
            skippedCount: 2,
            needsRetry: false,
          },
        }
      }
      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", { name: /execution\.runNow/i }),
    )

    await screen.findByRole("button", { name: /execution\.runNow/i })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      {
        insights: {
          itemCount: 0,
          successCount: 0,
          failureCount: 0,
          skippedCount: 2,
        },
      },
    )
  })

  it("keeps run now busy through rejection cleanup and permits retry", async () => {
    const user = userEvent.setup()
    const firstAttempt = createDeferred<{ success: boolean }>()
    let runNowAttempts = 0

    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return { success: true, data: { perAccount: {} } }
      }
      if (type === AutoCheckinMessageTypes.RunNow) {
        runNowAttempts += 1
        if (runNowAttempts === 1) return await firstAttempt.promise
        return { success: true }
      }
      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.runNow",
      }),
    )

    const pendingButton = screen.getByRole("button", {
      name: "autoCheckin:messages.loading.running",
    })
    expect(pendingButton).toBeDisabled()
    expect(pendingButton).toHaveAttribute("aria-busy", "true")
    const refreshButton = screen.getByRole("button", {
      name: "common:actions.refresh",
    })
    expect(refreshButton).toBeDisabled()
    expect(refreshButton).not.toHaveAttribute("aria-busy")
    await user.click(pendingButton)
    expect(runNowAttempts).toBe(1)

    firstAttempt.reject(new Error("run failed"))
    const restoredButton = await screen.findByRole("button", {
      name: "autoCheckin:execution.runNow",
    })
    expect(restoredButton).toBeEnabled()

    await user.click(restoredButton)
    await waitFor(() => expect(runNowAttempts).toBe(2))
  })

  it("passes the popup temp-window source through dev panel pretrigger diagnostics", async () => {
    getCurrentTempWindowRequestSourceMock.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return { success: true, data: { perAccount: {} } }
      }
      if (type === AutoCheckinMessageTypes.PretriggerDailyOnUiOpen) {
        return { success: true, eligible: true, started: false }
      }
      return { success: true }
    })

    // The panel's dialog section registers through the app-layout provider.
    render(
      <UpdateLogDialogProvider>
        <DevPanelProvider surface="options" page={MENU_ITEM_IDS.AUTO_CHECKIN}>
          <AutoCheckin routeParams={{}} />
          <DevPanel />
        </DevPanelProvider>
      </UpdateLogDialogProvider>,
    )

    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Dev: Open dev panel" }))
    await userEvent.setup().click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.debug.evaluateUiOpenPretrigger",
      }),
    )

    // The page receives the raw response through the panel bridge and shows
    // its diagnostics dialog.
    expect(
      await screen.findByText(
        "autoCheckin:execution.debug.uiOpenPretriggerDiagnosticsTitle",
      ),
    ).toBeInTheDocument()
  })

  it("coalesces rapid run-now clicks into one user command", async () => {
    const run = createDeferred<{ success: boolean }>()
    sendAutoCheckinMessageMock.mockImplementation(async (type: string) => {
      if (type === AutoCheckinMessageTypes.GetStatus) {
        return { success: true, data: { perAccount: {} } }
      }
      if (type === AutoCheckinMessageTypes.RunNow) return await run.promise
      return { success: true }
    })

    render(<AutoCheckin routeParams={{}} />)

    const button = await screen.findByRole("button", {
      name: "autoCheckin:execution.runNow",
    })
    fireEvent.click(button)
    fireEvent.click(button)

    expect(withProtectionBypassUserCommandMock).toHaveBeenCalledTimes(1)
    expect(
      sendAutoCheckinMessageMock.mock.calls.filter(
        ([type]) => type === AutoCheckinMessageTypes.RunNow,
      ),
    ).toHaveLength(1)

    run.resolve({ success: true })
    await screen.findByRole("button", {
      name: "autoCheckin:execution.runNow",
    })
  })
})
