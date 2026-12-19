import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import UsageHistorySyncSettingsSection from "~/features/BasicSettings/components/tabs/UsageHistorySync/UsageHistorySyncSettingsSection"
import {
  USAGE_HISTORY_SCHEDULE_MODE,
  type UsageHistoryScheduleMode,
} from "~/types/usageHistory"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { fireEvent, render, screen, waitFor } from "~~/tests/test-utils/render"

const noop = vi.fn()

describe("UsageHistorySyncSettingsSection", () => {
  it("allows a paused profile to leave an unsupported timer and choose manual sync", async () => {
    const user = userEvent.setup()
    function Subject() {
      const [mode, setMode] = useState<UsageHistoryScheduleMode>(
        USAGE_HISTORY_SCHEDULE_MODE.ALARM,
      )
      return (
        <UsageHistorySyncSettingsSection
          reset={{
            onReset: async () => ({ ok: true }),
            resetDisabled: true,
            resetRequiresConfirmation: false,
          }}
          enabled={false}
          onEnabledChange={noop}
          retentionDays={30}
          onRetentionDaysChange={noop}
          scheduleMode={mode}
          onScheduleModeChange={setMode}
          syncIntervalMinutes={360}
          onSyncIntervalMinutesChange={noop}
          alarmsSupported={false}
          onApplySettings={noop}
        />
      )
    }
    render(<Subject />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const timer = screen.getByRole("switch", {
      name: "usageAnalytics:settings.timer",
    })
    expect(timer).toBeChecked()
    await user.click(timer)
    expect(timer).not.toBeChecked()
    expect(timer).toBeDisabled()
    const manual = screen.getByRole("switch", {
      name: "usageAnalytics:settings.scheduleModes.manual",
    })
    await user.click(manual)
    expect(manual).toBeChecked()
    await user.click(manual)
    expect(manual).not.toBeChecked()
  })

  it.each([true, false])(
    "sequences Apply after the interval save result %s and permits retry after failure",
    async (saved) => {
      const user = userEvent.setup()
      const pending = createDeferred<boolean>()
      const apply = vi.fn()
      const commit = vi.fn<(value: number) => Promise<boolean>>(
        () => pending.promise,
      )
      function Subject() {
        const [saving, setSaving] = useState(false)
        return (
          <UsageHistorySyncSettingsSection
            reset={{
              onReset: async () => ({ ok: true }),
              resetDisabled: true,
              resetRequiresConfirmation: false,
            }}
            enabled
            onEnabledChange={noop}
            retentionDays={14}
            onRetentionDaysChange={noop}
            scheduleMode={USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH}
            onScheduleModeChange={noop}
            syncIntervalMinutes={360}
            onSyncIntervalMinutesChange={noop}
            onSyncIntervalMinutesCommit={async (value) => {
              setSaving(true)
              try {
                return await commit(value)
              } finally {
                setSaving(false)
              }
            }}
            isSavingSettings={saving}
            alarmsSupported
            onApplySettings={apply}
          />
        )
      }
      render(<Subject />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      const interval = atIndex(screen.getAllByRole("spinbutton"), 1)
      await user.clear(interval)
      await user.type(interval, "2")
      await user.click(
        screen.getByRole("button", {
          name: "usageAnalytics:actions.applySettings",
        }),
      )
      expect(commit).toHaveBeenCalledExactlyOnceWith(120)
      await act(async () => pending.resolve(saved))
      if (saved) {
        expect(apply).toHaveBeenCalledOnce()
        return
      }
      expect(apply).not.toHaveBeenCalled()
      expect(interval).toHaveValue(2)
      commit.mockResolvedValue(true)
      await user.click(
        screen.getByRole("button", {
          name: "usageAnalytics:actions.applySettings",
        }),
      )
      await waitFor(() => expect(apply).toHaveBeenCalledOnce())
      expect(commit).toHaveBeenCalledTimes(2)
    },
  )

  it("allows reset to discard an invalid interval draft even when saved preferences are default", async () => {
    const user = userEvent.setup()
    const onReset = vi.fn().mockResolvedValue({ ok: true })
    render(
      <UsageHistorySyncSettingsSection
        reset={{
          onReset,
          resetDisabled: true,
          resetRequiresConfirmation: false,
        }}
        enabled={false}
        onEnabledChange={noop}
        retentionDays={30}
        onRetentionDaysChange={noop}
        scheduleMode={USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH}
        onScheduleModeChange={noop}
        syncIntervalMinutes={360}
        onSyncIntervalMinutesChange={noop}
        onSyncIntervalMinutesCommit={async () => false}
        alarmsSupported
        onApplySettings={noop}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const interval = atIndex(screen.getAllByRole("spinbutton"), 1)
    await user.clear(interval)
    const reset = screen.getByRole("button", { name: "common:actions.reset" })
    expect(reset).toBeEnabled()
    await user.click(reset)
    expect(interval).toHaveValue(6)
    expect(onReset).toHaveBeenCalledOnce()
  })

  it("preserves a stored fractional-hour interval when focused and blurred without edits", async () => {
    const user = userEvent.setup()
    const commit = vi.fn()
    render(
      <UsageHistorySyncSettingsSection
        reset={{
          onReset: async () => ({ ok: true }),
          resetDisabled: false,
          resetRequiresConfirmation: false,
        }}
        enabled
        onEnabledChange={noop}
        retentionDays={14}
        onRetentionDaysChange={noop}
        scheduleMode={USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH}
        onScheduleModeChange={noop}
        syncIntervalMinutes={90}
        onSyncIntervalMinutesChange={noop}
        onSyncIntervalMinutesCommit={commit}
        alarmsSupported
        onApplySettings={noop}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(atIndex(screen.getAllByRole("spinbutton"), 1))
    await user.click(screen.getByText("usageAnalytics:syncTab.settingsTitle"))
    expect(commit).not.toHaveBeenCalled()
  })

  it("saves an interval draft when keyboard focus leaves Apply without applying retention", async () => {
    const user = userEvent.setup()
    const commit = vi.fn()
    render(
      <UsageHistorySyncSettingsSection
        reset={{
          onReset: async () => ({ ok: true }),
          resetDisabled: false,
          resetRequiresConfirmation: false,
        }}
        enabled
        onEnabledChange={noop}
        retentionDays={14}
        onRetentionDaysChange={noop}
        scheduleMode={USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH}
        onScheduleModeChange={noop}
        syncIntervalMinutes={360}
        onSyncIntervalMinutesChange={noop}
        onSyncIntervalMinutesCommit={commit}
        alarmsSupported
        onApplySettings={noop}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.clear(atIndex(screen.getAllByRole("spinbutton"), 1))
    await user.type(atIndex(screen.getAllByRole("spinbutton"), 1), "2")
    await user.tab()
    await user.click(screen.getByText("usageAnalytics:syncTab.settingsTitle"))
    expect(commit).toHaveBeenCalledExactlyOnceWith(120)
  })

  it("keeps the legacy interval callback and search target attached to the interval field", () => {
    const change = vi.fn()
    const { container } = render(
      <UsageHistorySyncSettingsSection
        reset={{
          onReset: async () => ({ ok: true }),
          resetDisabled: true,
          resetRequiresConfirmation: false,
        }}
        enabled={true}
        onEnabledChange={noop}
        retentionDays={30}
        onRetentionDaysChange={noop}
        scheduleMode={USAGE_HISTORY_SCHEDULE_MODE.MANUAL}
        onScheduleModeChange={noop}
        syncIntervalMinutes={360}
        onSyncIntervalMinutesChange={change}
        alarmsSupported={true}
        onApplySettings={noop}
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const intervalTarget = container.querySelector(
      `#${SETTINGS_ANCHORS.USAGE_HISTORY_INTERVAL_HOURS}`,
    )

    fireEvent.change(atIndex(screen.getAllByRole("spinbutton"), 1), {
      target: { value: "2" },
    })
    expect(change).toHaveBeenCalledExactlyOnceWith(120)
    expect(intervalTarget).not.toBeNull()
    expect(intervalTarget).toHaveTextContent(
      "usageAnalytics:settings.syncIntervalHours",
    )
    expect(intervalTarget).not.toHaveTextContent(
      "usageAnalytics:settings.scheduleMode",
    )
  })
})
