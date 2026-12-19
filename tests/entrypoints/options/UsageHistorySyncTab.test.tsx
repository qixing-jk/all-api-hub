import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { usageHistorySyncSearchControls } from "~/features/BasicSettings/components/tabs/UsageHistorySync/UsageHistorySync.search"
import UsageHistorySyncTab from "~/features/BasicSettings/components/tabs/UsageHistorySync/UsageHistorySyncTab"
import toast from "~/lib/notify"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { sendUsageHistoryMessage } from "~/services/history/usageHistory/messaging"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  DEFAULT_USAGE_HISTORY_PREFERENCES,
  USAGE_HISTORY_SCHEDULE_MODE,
} from "~/types/usageHistory"
import { hasAlarmsAPI } from "~/utils/browser/alarms"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const { mockToast, mockWarningToast } = vi.hoisted(() => ({
  mockToast: Object.assign(vi.fn(), {
    dismiss: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    success: vi.fn(),
  }),
  mockWarningToast: vi.fn(),
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()
  return {
    ...actual,
    useUserPreferencesContext: vi.fn(),
  }
})

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccounts: vi.fn(), getEnabledAccounts: vi.fn() },
}))

vi.mock("~/services/history/usageHistory/storage", () => ({
  usageHistoryStorage: { getStore: vi.fn() },
}))

vi.mock("~/utils/browser/alarms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/alarms")>()
  return { ...actual, hasAlarmsAPI: vi.fn(() => true) }
})

vi.mock("~/services/history/usageHistory/messaging", () => ({
  sendUsageHistoryMessage: vi.fn(),
}))

const mockedSendUsageHistoryMessage = vi.mocked(sendUsageHistoryMessage)

vi.mock("~/lib/notify", () => ({
  default: { ...mockToast, warning: mockWarningToast },
}))

describe("UsageHistorySyncTab", () => {
  const context = vi.mocked(useUserPreferencesContext, {
    partial: true,
    deep: true,
  })
  const createContextValue = (overrides: Record<string, unknown> = {}) => ({
    preferences: {
      usageHistory: {
        enabled: true,
        retentionDays: 60,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
        syncIntervalMinutes: 360,
      },
    },
    loadPreferences: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  })

  const renderSubject = () => render(<UsageHistorySyncTab />)

  beforeEach(() => {
    vi.clearAllMocks()

    context.mockReturnValue(createContextValue())
    vi.mocked(hasAlarmsAPI).mockReturnValue(true)
    mockedSendUsageHistoryMessage.mockResolvedValue({ success: true, data: {} })
  })

  it("maps the localized manual setting to its own visible search target", async () => {
    renderSubject()
    const manual = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.scheduleModes.manual",
    })
    const item = usageHistorySyncSearchControls.find(
      (item) =>
        item.titleKey === "usageAnalytics:settings.scheduleModes.manual",
    )
    expect(item?.tabId).toBe("accountUsage")
    expect(item?.targetId).toBe(manual.id)
  })
  it("keeps only configuration in settings and lets users opt into timers", async () => {
    renderSubject()
    expect(screen.queryByRole("table")).toBeNull()
    expect(screen.queryByText("usageAnalytics:actions.syncNow")).toBeNull()
    const alarm = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.timer",
    })
    expect(alarm).toHaveAttribute("aria-checked", "false")
    await userEvent.click(alarm)
    expect(mockedSendUsageHistoryMessage).toHaveBeenCalledWith(
      UsageHistoryMessageTypes.UpdateSettings,
      { settings: { scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.ALARM } },
    )
    expect(usageHistoryStorage.getStore).not.toHaveBeenCalled()
  })
  it("confirms a shorter retention reset and restores canonical settings", async () => {
    const user = userEvent.setup()
    renderSubject()
    const reset = await screen.findByRole("button", {
      name: "common:actions.reset",
    })
    await waitFor(() => expect(reset).toBeEnabled())
    await user.click(reset)
    expect(mockedSendUsageHistoryMessage).not.toHaveBeenCalledWith(
      UsageHistoryMessageTypes.UpdateSettings,
      expect.anything(),
    )
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "common:actions.reset",
      }),
    )
    await waitFor(() =>
      expect(screen.getAllByRole("spinbutton")[0]).toHaveValue(
        DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays,
      ),
    )
    expect(mockedSendUsageHistoryMessage).toHaveBeenCalledWith(
      UsageHistoryMessageTypes.UpdateSettings,
      { settings: DEFAULT_USAGE_HISTORY_PREFERENCES },
    )
  })

  it.each([undefined, {}])(
    "uses canonical defaults for missing usage history fields (%j)",
    async (usageHistory) => {
      context.mockReturnValue(
        createContextValue({ preferences: { usageHistory } }),
      )
      renderSubject()

      expect(
        await screen.findByRole("switch", {
          name: "usageAnalytics:settings.enabled",
        }),
      ).toBeChecked()
      const [retention, interval] = screen.getAllByRole("spinbutton")
      expect(retention).toHaveValue(
        DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays,
      )
      expect(interval).toHaveValue(
        DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes / 60,
      )
      expect(
        screen.getByRole("switch", { name: "usageAnalytics:settings.timer" }),
      ).not.toBeChecked()
      expect(mockedSendUsageHistoryMessage).not.toHaveBeenCalled()
    },
  )

  it("preserves explicit settings and fills only missing fields after preferences refresh", async () => {
    context.mockReturnValue(
      createContextValue({
        preferences: {
          usageHistory: {
            enabled: false,
            retentionDays: 30,
            scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
            syncIntervalMinutes: 120,
          },
        },
      }),
    )
    const { rerender } = renderSubject()
    expect(
      await screen.findByRole("switch", {
        name: "usageAnalytics:settings.enabled",
      }),
    ).not.toBeChecked()
    const [retention, interval] = screen.getAllByRole("spinbutton")
    expect(retention).toHaveValue(30)
    expect(interval).toHaveValue(2)

    context.mockReturnValue(
      createContextValue({
        preferences: { usageHistory: { retentionDays: 30 } },
      }),
    )
    rerender(<UsageHistorySyncTab />)
    expect(
      screen.getByRole("switch", { name: "usageAnalytics:settings.enabled" }),
    ).toBeChecked()
    expect(retention).toHaveValue(30)
    expect(interval).toHaveValue(
      DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes / 60,
    )
    expect(
      screen.getByRole("switch", { name: "usageAnalytics:settings.timer" }),
    ).not.toBeChecked()
    expect(mockedSendUsageHistoryMessage).not.toHaveBeenCalled()
  })

  it("reflects a confirmed scheduling change without applying retention", async () => {
    const user = userEvent.setup()
    renderSubject()
    const schedule = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.timer",
    })
    await user.click(schedule)
    await waitFor(() => expect(schedule).toBeChecked())
    expect(
      document.getElementById(SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL),
    ).toContainElement(schedule)
    expect(mockedSendUsageHistoryMessage).toHaveBeenCalledWith(
      UsageHistoryMessageTypes.UpdateSettings,
      { settings: { scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.ALARM } },
    )
  })

  it("shows a cleanup warning without reverting a saved schedule", async () => {
    mockedSendUsageHistoryMessage.mockResolvedValueOnce({
      success: true,
      data: { pruneFailed: true },
    })
    renderSubject()
    const schedule = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.timer",
    })
    await userEvent.click(schedule)
    await waitFor(() => expect(schedule).toBeChecked())
    expect(mockWarningToast).toHaveBeenCalledWith(
      "usageAnalytics:messages.warning.pruneFailed",
    )
    expect(toast.success).not.toHaveBeenCalled()
  })
  it("keeps the effective schedule when background falls back from alarms", async () => {
    const user = userEvent.setup()
    mockedSendUsageHistoryMessage.mockResolvedValueOnce({
      success: true,
      data: { warning: "alarms unavailable" },
    })
    renderSubject()
    const schedule = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.timer",
    })
    await user.click(schedule)
    await waitFor(() => expect(mockWarningToast).toHaveBeenCalled())
    expect(schedule).not.toBeChecked()
  })

  it("automatically saves only the changed toggle without applying retention drafts", async () => {
    const user = userEvent.setup()
    renderSubject()
    const toggle = await screen.findByRole("switch", {
      name: "usageAnalytics:settings.enabled",
    })
    await user.click(toggle)
    await waitFor(() =>
      expect(mockedSendUsageHistoryMessage).toHaveBeenCalledWith(
        UsageHistoryMessageTypes.UpdateSettings,
        { settings: { enabled: false } },
      ),
    )
  })

  it("shows the schedule fallback warning and reloads preferences when settings save succeeds with a warning", async () => {
    const loadPreferences = vi.fn().mockResolvedValue(undefined)
    context.mockReturnValue(createContextValue({ loadPreferences }))
    mockedSendUsageHistoryMessage.mockResolvedValueOnce({
      success: true,
      data: { warning: "alarms unavailable" },
    })

    renderSubject()

    fireEvent.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:actions.applySettings",
      }),
    )

    await waitFor(() => {
      expect(mockWarningToast).toHaveBeenCalledWith(
        "usageAnalytics:messages.warning.scheduleFallback",
      )
    })

    expect(toast.success).not.toHaveBeenCalled()
    expect(loadPreferences).toHaveBeenCalledTimes(1)
    expect(accountQueries.getEnabledAccounts).not.toHaveBeenCalled()
    expect(usageHistoryStorage.getStore).not.toHaveBeenCalled()
  })

  it("surfaces translated save failures without reloading preferences when settings persistence fails", async () => {
    const loadPreferences = vi.fn().mockResolvedValue(undefined)
    context.mockReturnValue(createContextValue({ loadPreferences }))
    mockedSendUsageHistoryMessage.mockResolvedValueOnce({
      success: false,
      error: "bad config",
    })

    renderSubject()

    fireEvent.click(
      await screen.findByRole("button", {
        name: "usageAnalytics:actions.applySettings",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "usageAnalytics:messages.error.settingsSaveFailed",
      )
    })

    expect(loadPreferences).not.toHaveBeenCalled()
    expect(accountQueries.getEnabledAccounts).not.toHaveBeenCalled()
    expect(usageHistoryStorage.getStore).not.toHaveBeenCalled()
  })

  it("preserves manual-only profiles and does not enable unsupported alarms", async () => {
    vi.mocked(hasAlarmsAPI).mockReturnValue(false)
    context.mockReturnValue(
      createContextValue({
        preferences: {
          usageHistory: {
            scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
            retentionDays: 7,
          },
        },
      }),
    )
    renderSubject()
    expect(
      await screen.findByRole("switch", {
        name: "usageAnalytics:settings.scheduleModes.manual",
      }),
    ).toBeChecked()
    expect(
      screen.getByRole("switch", { name: "usageAnalytics:settings.timer" }),
    ).toBeDisabled()
    expect(screen.getAllByRole("spinbutton")[0]).toHaveValue(7)
    expect(mockedSendUsageHistoryMessage).not.toHaveBeenCalled()
  })
})
