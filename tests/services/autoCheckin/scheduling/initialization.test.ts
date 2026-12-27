// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import { CHATFLOWS_RESET_ALARM_NAME } from "~/services/checkin/autoCheckin/scheduling/chatflowsResetAlarm"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import {
  ACCOUNT_STORAGE_KEYS,
  AUTO_CHECKIN_SESSION_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import * as storage from "~/utils/browser/storage"
import {
  mockedAccountStorage,
  mockedBrowserApi,
  mockedUserPreferences,
  SCHEDULED_EXECUTION,
  schedulerTestState,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"

describe("autoCheckinScheduler.initialize", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(autoCheckinScheduler as any).isInitialized = false
    mockedBrowserApi.hasAlarmsAPI.mockReturnValue(true)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
      },
    })
  })

  it.each([
    "no alarm",
    "late alarm",
    "guarded",
    "disabled",
    "same origin",
    "unrelated",
    "malformed",
    "previous day",
    "expired",
    "retry off",
  ])(
    "restores only affected same-day retries on an account save (%s)",
    async (scenario) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 0, 1, 23, 30))
      const subscribe = vi
        .spyOn(storage, "onStorageChanged")
        .mockReturnValue(() => {})
      const session = vi
        .spyOn(storage, "getSessionStorageValues")
        .mockResolvedValue({})
      try {
        await autoCheckinScheduler.initialize()
        const listener = subscribe.mock.calls[0]?.[0]
        expect(listener).toBeTypeOf("function")
        vi.clearAllMocks()
        const oldUrl = "https://limited.example"
        const site_url =
          scenario === "same origin" ? oldUrl + "/path" : "https://new.example"
        const until =
          Date.now() +
          (scenario === "expired"
            ? -1
            : scenario === "late alarm"
              ? 1200000
              : 3600000)
        const retryState = {
          day: scenario === "previous day" ? "2023-12-31" : "2024-01-01",
          pendingAccountIds: ["a"],
          attemptsByAccount: { a: 1 },
        }
        schedulerTestState.storedStatus = {
          lastRunAt: new Date().toISOString(),
          retryState,
          perAccount: {
            a: {
              siteRetryOrigin: oldUrl,
              messageParams: { siteRetryAt: until },
            },
          },
        } as any
        if (scenario === "late alarm")
          schedulerTestState.alarmStore.autoCheckinRetry = {
            name: "autoCheckinRetry",
            scheduledTime: until,
          }
        if (scenario === "guarded")
          session.mockResolvedValue({
            [AUTO_CHECKIN_SESSION_STORAGE_KEYS.DAILY_RUN_PERSIST_FAILED_AT]:
              Date.now(),
          })
        mockedUserPreferences.getPreferences.mockResolvedValue({
          autoCheckin: {
            ...DEFAULT_PREFERENCES.autoCheckin!,
            globalEnabled: scenario !== "disabled",
            retryStrategy: {
              enabled: scenario !== "retry off",
              intervalMinutes: 1,
              maxAttemptsPerDay: 3,
            },
          },
        })
        mockedAccountStorage.getAllAccounts.mockResolvedValue([
          { id: "a", site_url },
        ])
        const id = scenario === "unrelated" ? "b" : "a"
        const change = {
          [ACCOUNT_STORAGE_KEYS.ACCOUNTS]: {
            oldValue: JSON.stringify({ accounts: [{ id, site_url: oldUrl }] }),
            newValue:
              scenario === "malformed"
                ? "{"
                : scenario === "late alarm"
                  ? { accounts: [{ id, site_url }] }
                  : JSON.stringify({ accounts: [{ id, site_url }] }),
          },
        }
        await listener!(change, "sync")
        await listener!({}, "local")
        expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
        await listener!(change, "local")
        if (scenario === "no alarm" || scenario === "late alarm") {
          expect(mockedBrowserApi.createAlarm).toHaveBeenCalledExactlyOnceWith(
            "autoCheckinRetry",
            { when: Date.now() + 60000 },
          )
        } else expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
        expect(schedulerTestState.storedStatus.retryState).toEqual(retryState)
      } finally {
        session.mockRestore()
        subscribe.mockRestore()
        vi.useRealTimers()
      }
    },
  )

  it("should set up alarm listener and schedule next run when alarms API is available", async () => {
    const scheduleSpy = vi.spyOn(autoCheckinScheduler as any, "scheduleNextRun")

    await autoCheckinScheduler.initialize()

    expect(mockedBrowserApi.onAlarm).toHaveBeenCalledTimes(1)
    expect(scheduleSpy).toHaveBeenCalled()
  })

  it("does not register duplicate listeners when initialize is called twice", async () => {
    const scheduleSpy = vi.spyOn(autoCheckinScheduler as any, "scheduleNextRun")

    await autoCheckinScheduler.initialize()
    await autoCheckinScheduler.initialize()

    expect(mockedBrowserApi.onAlarm).toHaveBeenCalledTimes(1)
    expect(scheduleSpy).toHaveBeenCalledTimes(1)
  })

  it("warns and skips scheduling when the alarms API is unavailable", async () => {
    mockedBrowserApi.hasAlarmsAPI.mockReturnValue(false)
    const scheduleSpy = vi.spyOn(autoCheckinScheduler as any, "scheduleNextRun")

    await autoCheckinScheduler.initialize()

    expect(mockedBrowserApi.onAlarm).not.toHaveBeenCalled()
    expect(scheduleSpy).not.toHaveBeenCalled()
    expect((autoCheckinScheduler as any).isInitialized).toBe(true)
  })

  it("keeps alarm callbacks best-effort when daily or retry handlers throw", async () => {
    const handleDailyAlarmSpy = vi
      .spyOn(autoCheckinScheduler as any, "handleDailyAlarm")
      .mockRejectedValueOnce(new Error("daily failed"))
    const handleRetryAlarmSpy = vi
      .spyOn(autoCheckinScheduler as any, "handleRetryAlarm")
      .mockRejectedValueOnce(new Error("retry failed"))

    await autoCheckinScheduler.initialize()

    const alarmListener = mockedBrowserApi.onAlarm.mock.calls[0]?.[0]
    expect(alarmListener).toBeTypeOf("function")

    await expect(
      alarmListener({
        name: "autoCheckinDaily",
        scheduledTime: Date.now(),
      }),
    ).resolves.toBeUndefined()
    await expect(
      alarmListener({
        name: "autoCheckinRetry",
        scheduledTime: Date.now() + 60_000,
      }),
    ).resolves.toBeUndefined()

    expect(handleDailyAlarmSpy).toHaveBeenCalledTimes(1)
    expect(handleRetryAlarmSpy).toHaveBeenCalledTimes(1)

    handleDailyAlarmSpy.mockRestore()
    handleRetryAlarmSpy.mockRestore()
  })

  it("routes daily and retry alarm events through the installed listener", async () => {
    const handleDailyAlarmSpy = vi
      .spyOn(autoCheckinScheduler as any, "handleDailyAlarm")
      .mockResolvedValue(undefined)
    const handleRetryAlarmSpy = vi
      .spyOn(autoCheckinScheduler as any, "handleRetryAlarm")
      .mockResolvedValue(undefined)

    await autoCheckinScheduler.initialize()

    const alarmListener = mockedBrowserApi.onAlarm.mock.calls[0]?.[0]
    expect(alarmListener).toBeTypeOf("function")

    const dailyAlarm = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now(),
    }
    const retryAlarm = {
      name: "autoCheckinRetry",
      scheduledTime: Date.now() + 60_000,
    }

    await alarmListener(dailyAlarm)
    await alarmListener(retryAlarm)

    expect(handleDailyAlarmSpy).toHaveBeenCalledWith(
      dailyAlarm,
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      SCHEDULED_EXECUTION,
    )
    expect(handleRetryAlarmSpy).toHaveBeenCalledWith(retryAlarm)

    handleDailyAlarmSpy.mockRestore()
    handleRetryAlarmSpy.mockRestore()
  })

  it("routes Chatflows reset alarms through the account-scoped handler", async () => {
    const handleResetSpy = vi
      .spyOn(autoCheckinScheduler as any, "handleChatflowsResetAlarm")
      .mockResolvedValue(undefined)

    await autoCheckinScheduler.initialize()

    const alarmListener = mockedBrowserApi.onAlarm.mock.calls[0]?.[0]
    await expect(
      alarmListener({
        name: CHATFLOWS_RESET_ALARM_NAME,
        scheduledTime: Date.now(),
      }),
    ).resolves.toBeUndefined()
    expect(handleResetSpy).toHaveBeenCalledOnce()
    handleResetSpy.mockRestore()
  })

  it("reports a reset failure without rejecting the installed alarm listener", async () => {
    const handleReset = vi
      .spyOn(autoCheckinScheduler as any, "handleChatflowsResetAlarm")
      .mockRejectedValueOnce(new Error("queue unavailable"))
    const warn = vi.spyOn(logger, "warn")
    try {
      await autoCheckinScheduler.initialize()
      const alarmListener = mockedBrowserApi.onAlarm.mock.calls[0]?.[0]
      await expect(
        alarmListener({
          name: CHATFLOWS_RESET_ALARM_NAME,
          scheduledTime: Date.now(),
        }),
      ).resolves.toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        "Chatflows period reset alarm processing failed",
        { errorType: "Error" },
      )
    } finally {
      handleReset.mockRestore()
      warn.mockRestore()
    }
  })

  it("restores the schedule when the installed listener receives the legacy alarm", async () => {
    const scheduleSpy = vi
      .spyOn(autoCheckinScheduler as any, "scheduleNextRun")
      .mockResolvedValue(undefined)

    await autoCheckinScheduler.initialize()

    const alarmListener = mockedBrowserApi.onAlarm.mock.calls[0]?.[0]
    expect(alarmListener).toBeTypeOf("function")

    await alarmListener({
      name: "autoCheckin",
      scheduledTime: Date.now(),
    })

    expect(scheduleSpy).toHaveBeenCalledTimes(2)
    expect(scheduleSpy).toHaveBeenNthCalledWith(1, {
      preserveExisting: true,
      allowCatchUp: true,
    })
    expect(scheduleSpy).toHaveBeenNthCalledWith(2, {
      allowCatchUp: true,
    })

    scheduleSpy.mockRestore()
  })
})
