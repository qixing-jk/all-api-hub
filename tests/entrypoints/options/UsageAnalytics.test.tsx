import { act, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import UsageAnalytics from "~/entrypoints/options/pages/UsageAnalytics"
import { createUsageAnalyticsPreview } from "~/features/UsageAnalytics/data/createUsageAnalyticsPreview"
import toast from "~/lib/notify"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { createEmptyUsageHistoryAccountStore } from "~/services/history/usageHistory/core"
import { sendUsageHistoryMessage } from "~/services/history/usageHistory/messaging"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { USAGE_HISTORY_STORE_SCHEMA_VERSION } from "~/types/usageHistory"
import { openSettingsTab } from "~/utils/navigation"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { render, screen } from "~~/tests/test-utils/render"

const { useThemeMock, useUserPreferencesContextMock } = vi.hoisted(() => ({
  useThemeMock: vi.fn(),
  useUserPreferencesContextMock: vi.fn(),
}))

vi.mock("~/components/charts/EChart", () => ({
  EChart: ({ className }: { className?: string }) => (
    <div className={className} data-testid="usage-analytics-chart" />
  ),
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow: vi.fn() },
}))

vi.mock("~/services/history/usageHistory/storage", () => ({
  usageHistoryStorage: { getStore: vi.fn() },
}))

vi.mock("~/utils/navigation", async () => {
  const actual = await vi.importActual<any>("~/utils/navigation")
  return { ...actual, openSettingsTab: vi.fn() }
})
vi.mock("~/utils/navigation/optionsPage", async () => {
  const actual = await vi.importActual<any>("~/utils/navigation/optionsPage")
  return { ...actual, pushWithinOptionsPage: vi.fn() }
})

vi.mock("~/contexts/ThemeContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/ThemeContext")>()
  return {
    ...actual,
    useTheme: () => useThemeMock(),
  }
})

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()
  return {
    ...actual,
    useUserPreferencesContext: () => useUserPreferencesContextMock(),
  }
})

vi.mock("~/lib/notify", () => ({
  default: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

vi.mock("~/services/history/usageHistory/messaging", () => ({
  sendUsageHistoryMessage: vi.fn(),
}))
describe("UsageAnalytics", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendUsageHistoryMessage).mockResolvedValue({
      success: true,
      data: null,
    })
    useThemeMock.mockReturnValue({ resolvedTheme: "light" })
    useUserPreferencesContextMock.mockReturnValue({ currencyType: "USD" })
  })

  function renderManualReport() {
    const { accounts, store } = createUsageAnalyticsPreview("mixed")
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue(accounts)
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue(store)
    useUserPreferencesContextMock.mockReturnValue({
      currencyType: "USD",
      preferences: { usageHistory: { enabled: true, scheduleMode: "manual" } },
    })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    return { accounts, store }
  }
  it.each([true, false])(
    "distinguishes partial imports and links to sync health (%s)",
    async (partial) => {
      const { accounts } = renderManualReport()
      vi.mocked(sendUsageHistoryMessage).mockResolvedValueOnce({
        success: true,
        data: {
          totals: { success: 1, skipped: 0, error: 0, unsupported: 0 },
          perAccount: [
            {
              accountId: accounts[0]!.id,
              status: "success",
              ingestedCount: 100,
              pagesFetched: 1,
              itemsFetched: 100,
              partial,
            },
          ],
        },
      })
      await userEvent.click(
        await screen.findByRole("button", {
          name: "usageAnalytics:actions.syncNow",
        }),
      )
      if (!partial) {
        expect(toast.success).toHaveBeenCalledOnce()
        expect(toast.warning).not.toHaveBeenCalled()
        return
      }
      expect(toast.success).not.toHaveBeenCalled()
      expect(toast.warning).toHaveBeenCalledWith(
        "usageAnalytics:messages.warning.syncCompletedWithIssues",
        expect.objectContaining({
          action: expect.objectContaining({
            label: "usageAnalytics:syncTab.actions.viewStatus",
          }),
        }),
      )
      const options = vi.mocked(toast.warning).mock.calls[0]![1]
      act(() => options?.action?.onClick())
      expect(await screen.findByRole("dialog")).toBeVisible()
    },
  )

  it.each(["missing", "error"])(
    "recovers from the %s cancel response and ends cancellation before local reload",
    async (reason) => {
      const { store } = renderManualReport()
      const pending = createDeferred<{ success: true; data: null }>()
      const reload = createDeferred<typeof store>()
      const sync = await screen.findByRole("button", {
        name: "usageAnalytics:actions.syncNow",
      })
      vi.mocked(usageHistoryStorage.getStore).mockReturnValueOnce(
        reload.promise,
      )
      vi.mocked(sendUsageHistoryMessage).mockReturnValueOnce(pending.promise)
      await userEvent.click(sync)
      const cancel = screen.getByRole("button", {
        name: "common:actions.cancel",
      })
      if (reason === "error")
        vi.mocked(sendUsageHistoryMessage).mockRejectedValueOnce(
          Error("cancel failed"),
        )
      else vi.mocked(sendUsageHistoryMessage).mockResolvedValueOnce(null)
      await userEvent.click(cancel)
      await waitFor(() => expect(cancel).toBeEnabled())
      if (reason === "error")
        expect(toast.error).toHaveBeenCalledWith("cancel failed")
      await act(async () => pending.resolve({ success: true, data: null }))
      expect(cancel).not.toBeInTheDocument()
      expect(
        screen.getByRole("button", { name: "usageAnalytics:actions.syncNow" }),
      ).toBeDisabled()
      await act(async () => reload.resolve(store))
      expect(
        screen.getByRole("button", { name: "usageAnalytics:actions.syncNow" }),
      ).toBeEnabled()
    },
  )

  it("keeps both counters on the last completed account and cancels from the sheet", async () => {
    const { store } = renderManualReport()
    const pending = createDeferred<{ success: true; data: null }>()
    const reload = createDeferred<typeof store>()
    const button = await screen.findByRole("button", {
      name: "usageAnalytics:dashboard.health",
    })
    vi.mocked(usageHistoryStorage.getStore).mockReturnValueOnce(reload.promise)
    vi.mocked(sendUsageHistoryMessage)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ completed: 1 })
    await userEvent.click(button)
    const sheet = within(await screen.findByRole("dialog"))
    await userEvent.click(
      sheet.getByRole("button", { name: /actions.syncNow/ }),
    )
    await waitFor(() => expect(button).toHaveTextContent("1/4"), {
      timeout: 3000,
    })
    const cancel = sheet.getByRole("button", { name: /actions.cancel/ })
    expect(cancel).toHaveTextContent("1/4")
    await userEvent.click(cancel)
    expect(cancel).toBeDisabled()
    await act(async () => pending.resolve({ success: true, data: null }))
    const rowAction = () =>
      sheet.getAllByRole("button", {
        name: "usageAnalytics:syncTab.table.rowActions",
      })[0]!
    expect(rowAction()).toBeDisabled()
    await act(async () => reload.resolve(store))
    expect(rowAction()).toBeEnabled()
    expect(sheet.getByRole("button", { name: /actions.syncNow/ })).toBeEnabled()
  })

  it("opens failed-account status and filters unsupported accounts without sending a request", async () => {
    const account = buildSiteAccount({ id: "unavailable" })
    const row = createEmptyUsageHistoryAccountStore()
    row.status = {
      state: "unsupported",
      lastError: "Unsupported endpoint",
      unsupportedUntil: Date.now() + 60000,
    }
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([account])
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { unavailable: row },
    })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await userEvent.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:syncTab.actions.viewStatus",
      }),
    )
    const sheet = within(await screen.findByRole("dialog"))
    expect(
      sheet.getByText("usageAnalytics:dashboard.collectionUnsupported"),
    ).toBeVisible()
    await userEvent.type(sheet.getByRole("textbox"), "not-present")
    expect(sheet.getByText("usageAnalytics:syncTab.table.empty")).toBeVisible()
    expect(sendUsageHistoryMessage).not.toHaveBeenCalled()
  })

  it("manually starts the first import from an empty report", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "first" }),
    ])
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: {},
    })
    useUserPreferencesContextMock.mockReturnValue({
      currencyType: "USD",
      preferences: { usageHistory: { enabled: true, scheduleMode: "manual" } },
    })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await userEvent.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:actions.syncNow",
      }),
    )
    expect(sendUsageHistoryMessage).toHaveBeenCalledWith(
      UsageHistoryMessageTypes.SyncNow,
      expect.objectContaining({ accountIds: ["first"], pageOpen: false }),
    )
  })

  it("does not announce completion after the worker confirms cancellation", async () => {
    renderManualReport()
    vi.mocked(sendUsageHistoryMessage).mockResolvedValueOnce({
      success: true,
      data: {
        cancelled: true,
        totals: { success: 0, error: 0, skipped: 1, unsupported: 0 },
        perAccount: [],
      },
    })
    await userEvent.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:actions.syncNow",
      }),
    )
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: "usageAnalytics:actions.syncNow" }),
    ).toBeEnabled()
  })

  it("keeps a late negative cancellation response from reopening the previous run", async () => {
    renderManualReport()
    const pending = createDeferred<{ success: true; data: null }>()
    const cancellation = createDeferred<null>()
    const sync = await screen.findByRole("button", {
      name: "usageAnalytics:actions.syncNow",
    })
    vi.mocked(sendUsageHistoryMessage)
      .mockReturnValueOnce(pending.promise)
      .mockReturnValueOnce(cancellation.promise)
    await userEvent.click(sync)
    const cancel = screen.getByRole("button", { name: "common:actions.cancel" })
    await userEvent.click(cancel)
    await act(async () => pending.resolve({ success: true, data: null }))
    await act(async () => cancellation.resolve(null))
    expect(
      screen.queryByRole("button", { name: "common:actions.cancel" }),
    ).toBeNull()
    expect(
      screen.getByRole("button", { name: "usageAnalytics:actions.syncNow" }),
    ).toBeEnabled()
  })

  it("shows cached metrics, auto-syncs only stale enabled accounts once and cancels the same batch", async () => {
    const { accounts, store } = createUsageAnalyticsPreview("mixed")
    accounts[2]!.disabled = true
    store.accounts[accounts[1]!.id]!.status = {
      state: "success",
      lastSuccessAt: Date.now(),
    }
    store.accounts[accounts[3]!.id]!.status = {
      state: "unsupported",
      unsupportedUntil: Date.now() + 600000,
    }
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue(accounts)
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue(store)
    const pending = createDeferred<{ success: true; data: null }>()
    vi.mocked(sendUsageHistoryMessage).mockReturnValueOnce(pending.promise)
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await screen.findByText("usageAnalytics:summary.totalTokens")
    const cancel = await screen.findByRole("button", {
      name: "common:actions.cancel",
    })
    expect(screen.getByRole("progressbar").firstElementChild).toHaveStyle({
      width: "0%",
    })
    expect(
      screen.getByRole("button", { name: "usageAnalytics:dashboard.health" }),
    ).toHaveTextContent("0/1")
    const request = vi.mocked(sendUsageHistoryMessage).mock.calls[0]?.[1]
    expect(request).toMatchObject({
      pageOpen: true,
      accountIds: [accounts[0]!.id],
      runId: expect.any(String),
    })
    await userEvent.click(cancel)
    expect(sendUsageHistoryMessage).toHaveBeenCalledWith(
      UsageHistoryMessageTypes.ControlSync,
      { runId: (request as { runId: string }).runId, cancel: true },
    )
    pending.resolve({ success: true, data: null })
    await screen.findByRole("button", {
      name: "usageAnalytics:actions.syncNow",
    })
    expect(
      vi
        .mocked(sendUsageHistoryMessage)
        .mock.calls.filter(
          ([event]) => event === UsageHistoryMessageTypes.SyncNow,
        ),
    ).toHaveLength(1)
  })
  it.each(["separate", "identical", "fresh"] as const)(
    "targets pending and retry actions for %s accounts",
    async (scenario) => {
      const { accounts, store } = createUsageAnalyticsPreview("mixed")
      for (const row of Object.values(store.accounts))
        row.status = { state: "success", lastSuccessAt: Date.now() }
      const failed = accounts[0]!.id
      const pending = accounts[1]!.id
      store.accounts[failed]!.status = {
        state: "error",
        lastError: "403",
        lastSuccessAt: Date.now(),
      }
      if (scenario === "identical")
        delete store.accounts[failed]!.status.lastSuccessAt
      if (scenario === "separate")
        store.accounts[pending]!.status = { state: "never" }
      vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue(
        accounts,
      )
      vi.mocked(usageHistoryStorage.getStore).mockResolvedValue(store)
      useUserPreferencesContextMock.mockReturnValue({
        currencyType: "USD",
        preferences: { usageHistory: { enabled: false } },
      })
      render(<UsageAnalytics />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      const user = userEvent.setup()
      const health = await screen.findByRole("button", {
        name: /usageAnalytics:dashboard.health/,
      })
      expect(health).toHaveAttribute(
        "aria-description",
        "usageAnalytics:dashboard.issues · 1",
      )
      await user.click(health)
      const button = screen.queryByRole("button", { name: /dashboard.pending/ })
      if (scenario === "separate") {
        await user.click(button!)
        expect(sendUsageHistoryMessage).toHaveBeenCalledWith(
          UsageHistoryMessageTypes.SyncNow,
          expect.objectContaining({
            accountIds: [pending],
            pageOpen: false,
            pendingOnly: true,
          }),
        )
      } else expect(button).toBeNull()
      const retry = screen.getByRole("button", {
        name: /common:actions.retry.*1/,
      })
      await user.click(retry)
      expect(sendUsageHistoryMessage).toHaveBeenLastCalledWith(
        UsageHistoryMessageTypes.SyncNow,
        expect.objectContaining({ accountIds: [failed], pendingOnly: false }),
      )
      const row = within(screen.getByRole("row", { name: /403/ }))
      expect(
        row.getByText(
          scenario === "identical"
            ? "usageAnalytics:dashboard.collectionUnknown"
            : "usageAnalytics:dashboard.collectionSupported",
        ),
      ).toBeVisible()
      await user.click(
        row.getByRole("button", { name: "common:actions.retry" }),
      )
      expect(sendUsageHistoryMessage).toHaveBeenLastCalledWith(
        UsageHistoryMessageTypes.SyncNow,
        expect.objectContaining({ accountIds: [failed] }),
      )
      expect(
        vi.mocked(sendUsageHistoryMessage).mock.lastCall?.[1],
      ).not.toMatchObject({
        pendingOnly: true,
      })
    },
  )
  it.each([true, false])(
    "explains paused or disabled accounts without assuming saved history (%s)",
    async (disabled) => {
      vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
        buildSiteAccount({ disabled }),
      ])
      vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
        schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
        accounts: {},
      })
      useUserPreferencesContextMock.mockReturnValue({
        currencyType: "USD",
        preferences: { usageHistory: { enabled: false } },
      })
      render(<UsageAnalytics />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      expect(
        await screen.findByText(
          disabled
            ? "usageAnalytics:dashboard.disabledHint"
            : "usageAnalytics:dashboard.pausedHint",
        ),
      ).toBeVisible()
    },
  )
  it("reloads newly enabled accounts without requesting logs", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([] as any)
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: 2,
      accounts: {},
    } as any)

    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("balanceHistory:empty.noAccounts")

    await userEvent.click(
      screen.getByRole("button", { name: "balanceHistory:actions.addAccount" }),
    )
    expect(pushWithinOptionsPage).toHaveBeenCalledWith("#account", {
      action: "add",
    })
    expect(screen.queryByText("usageAnalytics:actions.syncNow")).toBeNull()
    expect(screen.getByText("balanceHistory:actions.addAccount")).toBeVisible()
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount(),
    ])
    await userEvent.click(
      screen.getByRole("button", { name: "common:actions.refresh" }),
    )
    await screen.findByText("usageAnalytics:dashboard.first")
    expect(sendUsageHistoryMessage).not.toHaveBeenCalled()
    expect(screen.getByText("usageAnalytics:actions.syncNow")).toBeVisible()
    expect(
      screen.queryByText("usageAnalytics:actions.applySettings"),
    ).toBeNull()
  })

  it.each(["manual", undefined])(
    "waits for preferences before the first sync (%s)",
    async (mode) => {
      const { accounts, store } = createUsageAnalyticsPreview("mixed")
      vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue(
        accounts,
      )
      vi.mocked(usageHistoryStorage.getStore).mockResolvedValue(store)
      useUserPreferencesContextMock.mockReturnValue({
        currencyType: "USD",
        isLoading: true,
        preferences: null,
      })
      const view = render(<UsageAnalytics />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      await screen.findByText("usageAnalytics:summary.totalTokens")
      expect(sendUsageHistoryMessage).not.toHaveBeenCalled()
      useUserPreferencesContextMock.mockReturnValue({
        currencyType: "USD",
        isLoading: false,
        preferences: mode
          ? { usageHistory: { enabled: true, scheduleMode: mode } }
          : {},
      })
      view.rerender(<UsageAnalytics />)
      expect(sendUsageHistoryMessage).toHaveBeenCalledTimes(mode ? 0 : 1)
    },
  )

  it("offers pending sync only after a failed history read recovers", async () => {
    const user = userEvent.setup()
    const { accounts, store } = createUsageAnalyticsPreview("mixed")
    const [fresh, pending] = accounts
    store.accounts[fresh!.id]!.status = {
      state: "success",
      lastSuccessAt: Date.now(),
    }
    delete store.accounts[pending!.id]
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue(
      accounts.slice(0, 2),
    )
    vi.mocked(usageHistoryStorage.getStore)
      .mockRejectedValueOnce(new Error("read failed"))
      .mockResolvedValue(store)
    useUserPreferencesContextMock.mockReturnValue({
      currencyType: "USD",
      preferences: { usageHistory: { enabled: true, scheduleMode: "manual" } },
    })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(
      await screen.findByRole("button", { name: /dashboard.health/ }),
    )
    const sheet = within(screen.getByRole("dialog"))
    expect(
      sheet.getByRole("button", { name: /actions.syncNow.*2/ }),
    ).toBeEnabled()
    expect(
      sheet.queryByRole("button", { name: /dashboard.pending/ }),
    ).toBeNull()
    await user.click(
      sheet.getByRole("button", { name: "common:actions.retry" }),
    )
    expect(
      await sheet.findByRole("button", { name: /dashboard.pending.*1/ }),
    ).toBeEnabled()
    expect(sendUsageHistoryMessage).not.toHaveBeenCalled()
  })

  it("shows a recoverable load error instead of presenting unknown stored data as empty", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([])
    vi.mocked(usageHistoryStorage.getStore)
      .mockRejectedValueOnce(new Error("Unsupported usage history schema"))
      .mockResolvedValueOnce({
        schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
        accounts: {},
      })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(
      await screen.findByText("usageAnalytics:messages.error.loadTitle"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("balanceHistory:empty.noAccounts"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId("usage-analytics-chart"),
    ).not.toBeInTheDocument()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "common:actions.retry" }))
    expect(
      await screen.findByText("balanceHistory:empty.noAccounts"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("usageAnalytics:messages.error.loadTitle"),
    ).not.toBeInTheDocument()
  })

  it("keeps the last loaded metrics visible and explains a failed reload", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "a" }),
    ])
    const account = createEmptyUsageHistoryAccountStore()
    account.status = { state: "success", lastSuccessAt: Date.now() }
    account.daily["2026-01-01"] = {
      requests: 19,
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      referenceCostUsd: 0.000002,
    }
    vi.mocked(usageHistoryStorage.getStore)
      .mockResolvedValueOnce({
        schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
        accounts: { a: account },
      })
      .mockRejectedValueOnce(new Error("read failed"))
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(await screen.findByText("19")).toBeInTheDocument()
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", { name: "usageAnalytics:actions.syncNow" }),
      )
    expect(
      await screen.findByText(
        "usageAnalytics:messages.error.lastLoadedDescription",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("19")).toBeInTheDocument()
    expect(
      screen.queryByText("balanceHistory:empty.noAccounts"),
    ).not.toBeInTheDocument()
  })

  it("shows migrated USD reference costs using the current account exchange rate", async () => {
    useUserPreferencesContextMock.mockReturnValue({ currencyType: "CNY" })
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "a", exchange_rate: 7.5 }),
    ])
    const account = createEmptyUsageHistoryAccountStore()
    account.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 8,
      completionTokens: 2,
      totalTokens: 10,
      referenceCostUsd: 2,
    }
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a: account },
    })
    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(
      await screen.findByText("usageAnalytics:summary.referenceCost"),
    ).toBeInTheDocument()
    expect(screen.getByText("¥15.00")).toBeInTheDocument()
  })

  it("pushes back-stack history when opening account usage settings", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([] as any)
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: 2,
      accounts: {},
    } as any)

    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const user = userEvent.setup()
    await user.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:dashboard.help",
      }),
    )
    const emptyCardTitle = await screen.findByRole("dialog")
    const emptyCardContent = emptyCardTitle.parentElement
    expect(emptyCardContent).not.toBeNull()

    await user.click(
      within(emptyCardContent as HTMLElement).getByRole("button", {
        name: "usageAnalytics:actions.openAccountUsageSettings",
      }),
    )

    expect(vi.mocked(pushWithinOptionsPage)).toHaveBeenCalledWith("#basic", {
      tab: "accountUsage",
      anchor: "usage-history-sync",
    })
  })

  it("opens account usage settings from the title shortcut", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([] as any)
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: 2,
      accounts: {},
    } as any)

    render(<UsageAnalytics />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const user = userEvent.setup()
    const pageTitle = await screen.findByRole("heading", {
      name: "usageAnalytics:title",
    })
    const titleActionContainer = pageTitle.parentElement
    expect(titleActionContainer).not.toBeNull()

    await user.click(
      within(titleActionContainer as HTMLElement).getByRole("button", {
        name: "usageAnalytics:actions.openAccountUsageSettings",
      }),
    )

    expect(vi.mocked(openSettingsTab)).toHaveBeenCalledWith("accountUsage", {
      anchor: "usage-history-sync",
      preserveHistory: true,
    })
  })
})
