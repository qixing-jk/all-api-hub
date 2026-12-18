import { within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import UsageAnalytics from "~/entrypoints/options/pages/UsageAnalytics"
import { createUsageAnalyticsPreview } from "~/features/UsageAnalytics/data/createUsageAnalyticsPreview"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { createEmptyUsageHistoryAccountStore } from "~/services/history/usageHistory/core"
import { sendUsageHistoryMessage } from "~/services/history/usageHistory/messaging"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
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
      expect(
        screen.getByRole("button", { name: /common:actions.retry.*1/ }),
      ).toBeVisible()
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
        schemaVersion: 3,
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
  it("does not render sync-now or apply-settings controls", async () => {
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

    expect(screen.getByText("balanceHistory:actions.addAccount")).toBeVisible()
    expect(screen.queryByText("usageAnalytics:actions.syncNow")).toBeNull()
    expect(
      screen.queryByText("usageAnalytics:actions.applySettings"),
    ).toBeNull()
  })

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
      .mockResolvedValueOnce({ schemaVersion: 3, accounts: {} })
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
      .mockResolvedValueOnce({ schemaVersion: 3, accounts: { a: account } })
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
      schemaVersion: 3,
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
