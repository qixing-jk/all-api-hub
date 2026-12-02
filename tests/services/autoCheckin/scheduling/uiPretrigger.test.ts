// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import * as checkInInspection from "~/services/checkin/autoCheckin/discovery/inspection"
import * as chatflowsResetQueue from "~/services/checkin/autoCheckin/scheduling/chatflowsResetAlarm"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AUTO_CHECKIN_RUN_TYPE } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import {
  mockedAccountStorage,
  mockedBrowserApi,
  mockedUserPreferences,
  pretriggerDailyOnUiOpenForTest,
  SCHEDULED_EXECUTION,
  schedulerTestState,
  uiOpenExecution,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import {
  buildCheckInConfig,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

describe("autoCheckinScheduler.pretriggerDailyOnUiOpen", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    mockedBrowserApi.hasAlarmsAPI.mockReturnValue(true)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        pretriggerDailyOnUiOpen: true,
      },
    })
  })

  it("starts today's daily run early when eligible", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }

    const today = formatLocalDayKey(new Date())
    vi.spyOn(
      chatflowsResetQueue,
      "scheduleChatflowsResetForCheckedAccounts",
    ).mockRejectedValueOnce(new TypeError("queue unavailable"))
    const warn = vi.spyOn(logger, "warn")

    const runSpy = vi
      .spyOn(autoCheckinScheduler as any, "runCheckins")
      .mockImplementation(async () => {
        await autoCheckinStorage.updateStatus(() => ({
          patch: {
            lastDailyRunDay: today,
            lastRunResult: "success",
            summary: {
              totalEligible: 2,
              executed: 1,
              successCount: 1,
              failedCount: 0,
              skippedCount: 1,
              needsRetry: false,
            },
            pendingRetry: false,
          },
        }))
      })

    const result = await pretriggerDailyOnUiOpenForTest({
      requestId: "req-1",
    })

    expect(result.started).toBe(true)
    expect(warn).toHaveBeenCalledWith(
      "Chatflows period reset alarm processing failed",
      { errorType: "TypeError" },
    )
    expect(result.eligible).toBe(true)
    expect(runSpy).toHaveBeenCalledWith({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      protectionBypassExecution: uiOpenExecution(
        TEMP_WINDOW_REQUEST_SOURCES.Popup,
      ),
    })
    expect(result.summary).toEqual(
      expect.objectContaining({
        totalEligible: 2,
        executed: 1,
        successCount: 1,
        failedCount: 0,
        skippedCount: 1,
      }),
    )

    vi.useRealTimers()
  })

  it("does not announce a pretrigger after the daily batch finishes during alarm lookup", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 23, 9))
    schedulerTestState.storedStatus = { dailyAlarmTargetDay: "2026-01-23" }
    mockedBrowserApi.getAlarm.mockImplementationOnce(async () => {
      schedulerTestState.storedStatus = {
        dailyAlarmTargetDay: "2026-01-23",
        lastDailyRunDay: "2026-01-23",
      }
      return { name: "autoCheckinDaily", scheduledTime: Date.now() + 60_000 }
    })
    const run = vi.spyOn(autoCheckinScheduler, "runCheckins")
    vi.spyOn(autoCheckinScheduler, "scheduleNextRun").mockResolvedValue(
      undefined,
    )
    try {
      const result = await pretriggerDailyOnUiOpenForTest({
        requestId: "skipped-pretrigger",
      })
      expect(result).toMatchObject({
        started: false,
        ineligibleReason: "already_ran_today",
      })
      expect(run).not.toHaveBeenCalled()
      expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("still starts when the pretrigger notification broadcast fails and recalculates summary from per-account results", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }

    mockedBrowserApi.sendRuntimeMessage.mockRejectedValueOnce(
      new Error("popup closed"),
    )

    vi.spyOn(autoCheckinScheduler as any, "runCheckins").mockImplementation(
      async () => {
        await autoCheckinStorage.updateStatus(
          () =>
            ({
              patch: {
                lastDailyRunDay: "2026-01-23",
                lastRunResult: "failed",
                perAccount: {
                  a: { status: "success" },
                  b: { status: "failed" },
                  c: { status: "skipped" },
                },
                summary: undefined,
                pendingRetry: true,
              },
            }) as any,
        )
      },
    )

    const result = await pretriggerDailyOnUiOpenForTest({
      requestId: "req-notify-fails",
    })

    expect(result).toMatchObject({
      started: true,
      eligible: true,
      lastRunResult: "failed",
      summary: {
        totalEligible: 3,
        executed: 2,
        successCount: 1,
        failedCount: 1,
        skippedCount: 1,
        needsRetry: true,
      },
    })
    expect(mockedBrowserApi.sendRuntimeMessage).toHaveBeenCalledWith(
      {
        action: RuntimeActionIds.AutoCheckinPretriggerStarted,
        requestId: "req-notify-fails",
      },
      { maxAttempts: 1 },
    )

    vi.useRealTimers()
  })

  it("does not start when current time is outside the window", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T11:00:00"))

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }

    const runSpy = vi.spyOn(autoCheckinScheduler as any, "runCheckins")

    const result = await pretriggerDailyOnUiOpenForTest({
      requestId: "req-2",
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("outside_time_window")
    expect(runSpy).not.toHaveBeenCalled()

    vi.useRealTimers()
  })

  it("returns eligible=true but does not start in dryRun mode", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }

    const runSpy = vi.spyOn(autoCheckinScheduler as any, "runCheckins")

    const result = await pretriggerDailyOnUiOpenForTest({
      dryRun: true,
      debug: true,
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(true)
    expect(runSpy).not.toHaveBeenCalled()
    expect(mockedAccountStorage.getAllAccounts).not.toHaveBeenCalled()
    expect(result.debug).toEqual(
      expect.objectContaining({
        today: expect.any(String),
        isWithinWindow: true,
        dailyAlarmScheduledTime: expect.any(Number),
      }),
    )

    vi.useRealTimers()
  })

  it("rechecks the reset alarm period before requesting status with auth recovery", async () => {
    vi.useFakeTimers()
    const now = Date.parse("2026-11-26T04:01:00.000Z")
    vi.setSystemTime(now)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    const account = buildSiteAccount({
      id: "chatflows-target",
      site_url: "https://ai.chatflowsai.com",
      site_type: SITE_TYPES.SUB2API,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        },
      }),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    vi.spyOn(checkInInspection, "resolveSelectedCheckInMethod").mockReturnValue(
      AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    )
    vi.spyOn(
      chatflowsResetQueue,
      "takeDueChatflowsResetTargets",
    ).mockResolvedValueOnce([
      {
        accountId: account.id,
        methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        periodKey: "2026-11-24",
        nextResetAt: Date.parse("2026-11-25T04:00:00.000Z"),
      },
    ])
    vi.spyOn(
      chatflowsResetQueue,
      "requeueChatflowsResetTargets",
    ).mockResolvedValue()
    const readStatus = vi.spyOn(
      chatflowsResetQueue,
      "readChatflowsResetAccountStatus",
    )

    await (autoCheckinScheduler as any).runChatflowsResetAlarm()

    expect(readStatus).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it("cancels queued reset work without loading accounts when globally disabled", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: { globalEnabled: false },
    } as any)
    const cancel = vi.spyOn(chatflowsResetQueue, "cancelChatflowsResetAlarm")
    const takeDue = vi.spyOn(
      chatflowsResetQueue,
      "takeDueChatflowsResetTargets",
    )

    await (autoCheckinScheduler as any).runChatflowsResetAlarm()

    expect(cancel).toHaveBeenCalledOnce()
    expect(mockedAccountStorage.getAllAccounts).not.toHaveBeenCalled()
    expect(takeDue).not.toHaveBeenCalled()
  })

  it("stops after consuming the queue when no reset target is due", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    mockedAccountStorage.getAllAccounts.mockResolvedValue([])
    const takeDue = vi
      .spyOn(chatflowsResetQueue, "takeDueChatflowsResetTargets")
      .mockResolvedValueOnce([])
    const readStatus = vi.spyOn(
      chatflowsResetQueue,
      "readChatflowsResetAccountStatus",
    )
    const runSpy = vi.spyOn(autoCheckinScheduler as any, "runCheckins")

    await (autoCheckinScheduler as any).runChatflowsResetAlarm()

    expect(takeDue).toHaveBeenCalledOnce()
    expect(readStatus).not.toHaveBeenCalled()
    expect(runSpy).not.toHaveBeenCalled()
  })

  it("runs only the due Chatflows account after an eligible reset status read", async () => {
    vi.useFakeTimers()
    const now = Date.parse("2026-11-26T04:01:00.000Z")
    vi.setSystemTime(now)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    const account = buildSiteAccount({
      id: "chatflows-target",
      site_url: "https://ai.chatflowsai.com",
      site_type: SITE_TYPES.SUB2API,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        },
      }),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    vi.spyOn(checkInInspection, "resolveSelectedCheckInMethod").mockReturnValue(
      AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    )
    vi.spyOn(
      chatflowsResetQueue,
      "takeDueChatflowsResetTargets",
    ).mockResolvedValueOnce([
      {
        accountId: account.id,
        methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        periodKey: "2026-11-25",
        nextResetAt: Date.parse("2026-11-26T04:00:00.000Z"),
      },
    ])
    vi.spyOn(
      chatflowsResetQueue,
      "requeueChatflowsResetTargets",
    ).mockResolvedValue()
    vi.spyOn(
      chatflowsResetQueue,
      "readChatflowsResetAccountStatus",
    ).mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      evidence: { source: "execution", observedAt: now },
    } as any)
    const runSpy = vi
      .spyOn(autoCheckinScheduler as any, "runCheckins")
      .mockResolvedValue(undefined)

    await (autoCheckinScheduler as any).runChatflowsResetAlarm()

    expect(runSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        runType: AUTO_CHECKIN_RUN_TYPE.MANUAL,
        targetAccountIds: [account.id],
        expectedMethodIdsByAccount: {
          [account.id]: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        },
        scheduledAutomaticExecution: true,
        notifyUiOnCompletion: false,
      }),
    )
    expect(
      chatflowsResetQueue.requeueChatflowsResetTargets,
    ).toHaveBeenCalledWith([])

    vi.useRealTimers()
  })

  it("requeues one inconclusive status read without starting the account run", async () => {
    vi.useFakeTimers()
    const now = Date.parse("2026-11-26T04:01:00.000Z")
    vi.setSystemTime(now)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    const account = buildSiteAccount({
      id: "chatflows-target",
      site_url: "https://ai.chatflowsai.com",
      site_type: SITE_TYPES.SUB2API,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
        },
      }),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    vi.spyOn(checkInInspection, "resolveSelectedCheckInMethod").mockReturnValue(
      AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    )
    const target = {
      accountId: account.id,
      methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
      periodKey: "2026-11-25",
      nextResetAt: Date.parse("2026-11-26T04:00:00.000Z"),
    }
    vi.spyOn(
      chatflowsResetQueue,
      "takeDueChatflowsResetTargets",
    ).mockResolvedValueOnce([target])
    vi.spyOn(
      chatflowsResetQueue,
      "requeueChatflowsResetTargets",
    ).mockResolvedValue()
    vi.spyOn(
      chatflowsResetQueue,
      "readChatflowsResetAccountStatus",
    ).mockResolvedValue(undefined)
    const runSpy = vi.spyOn(autoCheckinScheduler as any, "runCheckins")

    await (autoCheckinScheduler as any).runChatflowsResetAlarm()

    expect(
      chatflowsResetQueue.requeueChatflowsResetTargets,
    ).toHaveBeenCalledWith([
      {
        ...target,
        statusReadAttempts: 1,
        nextAttemptAt: now + 30_000,
      },
    ])
    expect(runSpy).not.toHaveBeenCalled()

    vi.useRealTimers()
  })

  it.each(["read failed", "global opt-out"] as const)(
    "does not claim after a reset status %s",
    async (outcome) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date("2026-11-26T04:01:00.000Z"))
      try {
        const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
        const account = buildSiteAccount({
          id: "chatflows-target",
          site_type: SITE_TYPES.SUB2API,
          checkIn: buildCheckInConfig({
            automaticExecutionEnabled: true,
            selection: { mode: "manual", methodId },
          }),
        })
        const target = {
          accountId: account.id,
          methodId,
          periodKey: "2026-11-25",
          nextResetAt: Date.parse("2026-11-26T04:00:00Z"),
        }
        mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
        vi.spyOn(
          checkInInspection,
          "resolveSelectedCheckInMethod",
        ).mockReturnValue(methodId)
        vi.spyOn(
          chatflowsResetQueue,
          "takeDueChatflowsResetTargets",
        ).mockResolvedValue([target])
        const status = vi.spyOn(
          chatflowsResetQueue,
          "readChatflowsResetAccountStatus",
        )
        const cancel = vi
          .spyOn(chatflowsResetQueue, "cancelChatflowsResetAlarm")
          .mockResolvedValue()
        const requeue = vi
          .spyOn(chatflowsResetQueue, "requeueChatflowsResetTargets")
          .mockResolvedValue()
        const run = vi.spyOn(autoCheckinScheduler, "runCheckins")
        if (outcome === "read failed") {
          status.mockRejectedValueOnce(
            new Error("status transport unavailable"),
          )
        } else {
          status.mockImplementationOnce(async () => {
            mockedUserPreferences.getPreferences.mockResolvedValue({
              autoCheckin: { globalEnabled: false },
            } as any)
            return {
              outcome: "known",
              availability: "enabled",
              today: "not_checked",
              evidence: { source: "probe", observedAt: Date.now() },
            }
          })
        }

        await (autoCheckinScheduler as any).runChatflowsResetAlarm()

        expect(status).toHaveBeenCalledOnce()
        expect(run).not.toHaveBeenCalled()
        if (outcome === "read failed") {
          expect(requeue).toHaveBeenCalledExactlyOnceWith([
            {
              ...target,
              statusReadAttempts: 1,
              nextAttemptAt: Date.now() + 30_000,
            },
          ])
          expect(cancel).not.toHaveBeenCalled()
        } else {
          expect(cancel).toHaveBeenCalledOnce()
          expect(requeue).not.toHaveBeenCalled()
        }
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("restores the reset queue after another alarm arrives during an in-flight run", async () => {
    let finish!: () => void
    const activeRun = new Promise<void>((resolve) => {
      finish = resolve
    })
    const runSpy = vi
      .spyOn(autoCheckinScheduler as any, "runChatflowsResetAlarm")
      .mockReturnValueOnce(activeRun)
    const restoreSpy = vi
      .spyOn(chatflowsResetQueue, "restoreChatflowsResetAlarm")
      .mockResolvedValue()

    const first = (autoCheckinScheduler as any).handleChatflowsResetAlarm()
    const deliveredWhileActive = (
      autoCheckinScheduler as any
    ).handleChatflowsResetAlarm()
    expect(deliveredWhileActive).toBe(first)

    finish()
    await first

    expect(runSpy).toHaveBeenCalledOnce()
    expect(restoreSpy).toHaveBeenCalledOnce()
  })

  it("keeps the original reset failure when restoring the queue also fails", async () => {
    const failure = new Error("reset work failed")
    vi.spyOn(
      autoCheckinScheduler as any,
      "runChatflowsResetAlarm",
    ).mockRejectedValueOnce(failure)
    vi.spyOn(
      chatflowsResetQueue,
      "restoreChatflowsResetAlarm",
    ).mockRejectedValueOnce(new TypeError("queue unavailable"))
    const warn = vi.spyOn(logger, "warn")

    await expect(
      (autoCheckinScheduler as any).handleChatflowsResetAlarm(),
    ).rejects.toBe(failure)
    expect(warn).toHaveBeenCalledWith(
      "Chatflows period reset alarm processing failed",
      { errorType: "TypeError" },
    )
  })

  it("does not start when today's daily run already executed", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const today = formatLocalDayKey(new Date())
    schedulerTestState.storedStatus = { lastDailyRunDay: today }

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }

    const runSpy = vi.spyOn(autoCheckinScheduler as any, "runCheckins")

    const result = await pretriggerDailyOnUiOpenForTest({
      requestId: "req-3",
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("already_ran_today")
    expect(runSpy).not.toHaveBeenCalled()

    vi.useRealTimers()
  })

  it("does not start when today's daily run is already in flight", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const today = formatLocalDayKey(new Date())
    let finish!: () => void
    const work = new Promise<void>((resolve) => {
      finish = resolve
    })
    const runSpy = vi
      .spyOn(autoCheckinScheduler as any, "runCheckins")
      .mockReturnValueOnce(work)
    vi.spyOn(autoCheckinScheduler as any, "scheduleNextRun").mockResolvedValue(
      undefined,
    )
    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: Date.now() + 60_000,
    }
    const activeRun = (autoCheckinScheduler as any).handleDailyAlarm(
      schedulerTestState.alarmStore.autoCheckinDaily,
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      SCHEDULED_EXECUTION,
    )

    const result = await pretriggerDailyOnUiOpenForTest({
      debug: true,
    })

    expect(result).toMatchObject({
      started: false,
      eligible: false,
      ineligibleReason: "daily_run_in_flight",
      debug: expect.objectContaining({
        dailyRunInFlightDay: today,
      }),
    })
    expect(runSpy).toHaveBeenCalledTimes(1)
    finish()
    await activeRun
    vi.useRealTimers()
  })

  it("returns alarms_api_unavailable when the alarms API cannot be used", async () => {
    mockedBrowserApi.hasAlarmsAPI.mockReturnValue(false)

    const result = await pretriggerDailyOnUiOpenForTest({
      debug: true,
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("alarms_api_unavailable")
    expect(mockedUserPreferences.getPreferences).not.toHaveBeenCalled()
  })

  it("returns global_disabled and pretrigger_disabled for the corresponding config gates", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValueOnce({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: true,
      },
    })

    await expect(
      pretriggerDailyOnUiOpenForTest({ debug: true }),
    ).resolves.toMatchObject({
      started: false,
      eligible: false,
      ineligibleReason: "global_disabled",
      debug: expect.objectContaining({
        windowStart: (DEFAULT_PREFERENCES as any).autoCheckin.windowStart,
        windowEnd: (DEFAULT_PREFERENCES as any).autoCheckin.windowEnd,
      }),
    })

    mockedUserPreferences.getPreferences.mockResolvedValueOnce({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        pretriggerDailyOnUiOpen: false,
      },
    })

    await expect(
      pretriggerDailyOnUiOpenForTest({ debug: true }),
    ).resolves.toMatchObject({
      started: false,
      eligible: false,
      ineligibleReason: "pretrigger_disabled",
    })
  })

  it("returns invalid_time_window when the configured time strings cannot be parsed", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValueOnce({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        pretriggerDailyOnUiOpen: true,
        windowStart: "08:xx",
        windowEnd: "10:00",
      },
    })

    const result = await pretriggerDailyOnUiOpenForTest({
      debug: true,
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("invalid_time_window")
    expect(result.debug).toEqual(
      expect.objectContaining({
        windowStartMinutes: null,
        windowEndMinutes: 600,
      }),
    )
  })

  it("returns daily_alarm_missing when no daily alarm is scheduled", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const result = await pretriggerDailyOnUiOpenForTest({
      debug: true,
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("daily_alarm_missing")
    expect(result.debug).toEqual(
      expect.objectContaining({
        dailyAlarmScheduledTime: null,
      }),
    )

    vi.useRealTimers()
  })

  it("returns daily_alarm_not_today when the stored alarm target day is stale", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    schedulerTestState.alarmStore.autoCheckinDaily = {
      name: "autoCheckinDaily",
      scheduledTime: new Date("2026-01-23T09:30:00").getTime(),
    }
    schedulerTestState.storedStatus = {
      dailyAlarmTargetDay: "2026-01-22",
    }

    const result = await pretriggerDailyOnUiOpenForTest({
      debug: true,
    })

    expect(result.started).toBe(false)
    expect(result.eligible).toBe(false)
    expect(result.ineligibleReason).toBe("daily_alarm_not_today")
    expect(result.debug).toEqual(
      expect.objectContaining({
        scheduledTargetDay: "2026-01-23",
        storedTargetDay: "2026-01-22",
        targetDay: "2026-01-22",
      }),
    )

    vi.useRealTimers()
  })
})
