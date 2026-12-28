// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { autoCheckinAlarmSchedule } from "~/services/checkin/autoCheckin/scheduling/alarmSchedule"
import { computeNextRetryTriggerTime } from "~/services/checkin/autoCheckin/scheduling/dailyPlanning"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  createDeferred,
  mockedAccountStorage,
  mockedAutoCheckinStorage,
  mockedBrowserApi,
  mockedUserPreferences,
  resolveProviderForTest,
  runnableCheckIn,
  schedulerTestState,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"

describe("autoCheckinScheduler retry scheduling", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("plans the first eligible retry without holding other origins behind a longer pause", () => {
    const now = new Date(2026, 11, 27, 12)
    const config = {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 1,
        maxAttemptsPerDay: 3,
      },
    }
    const next = (deadlines: number[]) =>
      +computeNextRetryTriggerTime(config, null, now, deadlines) - +now
    expect(next([+now + 180000, +now + 120000])).toBe(120000)
    expect(next([+now + 180000, 0])).toBe(60000)
  })

  it("returns a short fallback delay when retry timing inputs are invalid", () => {
    vi.useFakeTimers()
    const now = new Date(2024, 0, 1, 9, 30, 0)
    vi.setSystemTime(now)

    const nextRetryTime = computeNextRetryTriggerTime(
      {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 0,
          maxAttemptsPerDay: 3,
        },
      },
      {
        lastRunAt: "not-a-date",
      },
      now,
    )

    expect(nextRetryTime.getTime()).toBe(now.getTime() + 15_000)

    vi.useRealTimers()
  })

  it("spaces retries by the configured interval when the stored lastRunAt is stale", () => {
    vi.useFakeTimers()
    const now = new Date(2024, 0, 1, 12, 0, 0)
    vi.setSystemTime(now)

    const nextRetryTime = computeNextRetryTriggerTime(
      {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
      {
        // The last run finished longer than the interval ago (for example
        // because a later status write failed), so `lastRunAt + interval`
        // already lies in the past.
        lastRunAt: new Date(now.getTime() - 60 * 60_000).toISOString(),
      },
      now,
    )

    expect(nextRetryTime.getTime()).toBe(now.getTime() + 30 * 60_000)

    vi.useRealTimers()
  })

  it("clears the retry alarm without persisting when no status exists", async () => {
    schedulerTestState.storedStatus = null

    await expect(
      (autoCheckinAlarmSchedule as any).clearRetryAlarmAndState(),
    ).resolves.toBeUndefined()

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(schedulerTestState.statusWriteCount).toBe(0)
  })

  it("clears daily schedule metadata without persisting when no status exists", async () => {
    schedulerTestState.storedStatus = null

    await expect(
      (autoCheckinAlarmSchedule as any).clearDailyScheduleStatus(),
    ).resolves.toBeUndefined()

    expect(schedulerTestState.storedStatus).toBeNull()
    expect(schedulerTestState.statusWriteCount).toBe(0)
  })

  it("keeps persisted results when clearing the retry schedule", async () => {
    schedulerTestState.storedStatus = {
      lastRunAt: "2024-01-01T09:00:00.000Z",
      lastRunResult: "partial",
      perAccount: { a: { accountId: "a", status: "success" } },
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    }

    await (autoCheckinAlarmSchedule as any).clearRetryAlarmAndState()

    expect(schedulerTestState.storedStatus.lastRunResult).toBe("partial")
    expect(schedulerTestState.storedStatus.perAccount).toEqual({
      a: { accountId: "a", status: "success" },
    })
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
  })

  it("clears retry alarm and retains ledger when maxAttempts is omitted", async () => {
    schedulerTestState.storedStatus = {
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    }

    await (autoCheckinAlarmSchedule as any).clearRetryAlarm()

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2024-01-01",
      pendingAccountIds: ["a"],
      attemptsByAccount: { a: 1 },
    })
  })

  it.each(["https://old.example/path", "https://new.example"])(
    "honors only cooldowns from the current origin when restoring an alarm for %s",
    async (site_url) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 0, 1, 9))
      const until = Date.now() + 3600000
      mockedAccountStorage.getAllAccounts.mockResolvedValue([
        { id: "a", site_url },
      ])
      schedulerTestState.storedStatus = {
        lastDailyRunDay: "2024-01-01",
        lastRunAt: new Date().toISOString(),
        perAccount: {
          a: {
            siteRetryOrigin: "https://old.example",
            messageParams: { siteRetryAt: until },
          },
        },
        retryState: {
          day: "2024-01-01",
          pendingAccountIds: ["a"],
          attemptsByAccount: { a: 1 },
        },
      } as any
      schedulerTestState.alarmStore.autoCheckinRetry = {
        name: "autoCheckinRetry",
        scheduledTime: until,
      }
      await autoCheckinAlarmSchedule.scheduleRetryAlarm(
        {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 1,
            maxAttemptsPerDay: 3,
          },
        },
        { preserveExisting: true },
      )
      expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
        new Date(
          site_url.includes("old") ? until : Date.now() + 60000,
        ).toISOString(),
      )
    },
  )

  it.each([
    { delay: 30000, pending: ["a", "b"] },
    { delay: 3300000, pending: ["a", "b"] },
    { delay: 3300000, pending: ["b"] },
  ])(
    "brings a cooldown alarm forward only for earlier pending work ($delay ms, $pending)",
    async ({ delay, pending }) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 0, 1, 12, 5))
      const site = "https://limited.example"
      const until = Date.now() + 3300000
      mockedAccountStorage.getAllAccounts.mockResolvedValue([
        { id: "a", site_url: site },
        { id: "b", site_url: "https://other.example" },
      ])
      schedulerTestState.storedStatus = {
        lastRunAt: new Date().toISOString(),
        perAccount: {
          a: { siteRetryOrigin: site, messageParams: { siteRetryAt: until } },
        },
        retryState: {
          day: "2024-01-01",
          pendingAccountIds: pending,
          attemptsByAccount: { a: 1, b: 1 },
        },
      } as any
      schedulerTestState.alarmStore.autoCheckinRetry = {
        name: "autoCheckinRetry",
        scheduledTime: Date.now() + delay,
      }
      await autoCheckinAlarmSchedule.scheduleRetryAlarm(
        {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 1,
            maxAttemptsPerDay: 3,
          },
        },
        { preserveExisting: true },
      )
      expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
        new Date(Date.now() + Math.min(delay, 60000)).toISOString(),
      )
      expect(mockedBrowserApi.createAlarm).toHaveBeenCalledTimes(
        delay > 60000 ? 1 : 0,
      )
    },
  )

  it("keeps a working same-day alarm when an earlier replacement cannot be created", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 12, 5))
    const scheduledTime = Date.now() + 3300000
    const existing = { name: "autoCheckinRetry", scheduledTime }
    schedulerTestState.alarmStore.autoCheckinRetry = existing
    schedulerTestState.storedStatus = {
      lastRunAt: new Date().toISOString(),
      nextRetryScheduledAt: new Date(scheduledTime).toISOString(),
      pendingRetry: true,
      retryAlarmTargetDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["b"],
        attemptsByAccount: { b: 1 },
      },
    }
    mockedBrowserApi.createAlarm.mockRejectedValueOnce(
      new Error("cannot replace alarm"),
    )
    await autoCheckinAlarmSchedule.scheduleRetryAlarm(
      {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 1,
          maxAttemptsPerDay: 3,
        },
      },
      { preserveExisting: true },
    )
    expect(mockedBrowserApi.createAlarm).toHaveBeenCalledWith(
      "autoCheckinRetry",
      { when: Date.now() + 60000 },
    )
    expect(schedulerTestState.alarmStore.autoCheckinRetry).toEqual(existing)
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
      new Date(scheduledTime).toISOString(),
    )
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
  })

  it("orders site restoration and a manual retry so a stale cleanup cannot erase the new alarm", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 23, 30))
    const config = {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: true,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 1,
        maxAttemptsPerDay: 3,
      },
    }
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: config,
    })
    const site_url = "https://limited.example"
    const accounts = [{ id: "a", site_url }]
    schedulerTestState.storedStatus = {
      lastRunAt: new Date().toISOString(),
      perAccount: {
        a: {
          siteRetryOrigin: site_url,
          messageParams: { siteRetryAt: Date.now() + 3600000 },
        },
      },
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
    }
    mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)
    const restoring = createDeferred<void>()
    const release = createDeferred<void>()
    mockedBrowserApi.getAlarm.mockImplementationOnce(async () => {
      restoring.resolve()
      await release.promise
      return undefined
    })
    const restore = autoCheckinAlarmSchedule.restoreRetryAfterSiteChange(
      { accounts: [{ id: "a", site_url: "https://other.example" }] },
      { accounts },
    )
    await restoring.promise
    schedulerTestState.storedStatus = {
      ...schedulerTestState.storedStatus,
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a", "b"],
        attemptsByAccount: { a: 1, b: 1 },
      },
    }
    const manual = autoCheckinAlarmSchedule.scheduleRetryAlarm(config)
    await vi.advanceTimersByTimeAsync(0)
    release.resolve()
    await Promise.all([manual, restore])
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(schedulerTestState.alarmStore.autoCheckinRetry?.scheduledTime).toBe(
      Date.now() + 60000,
    )
    expect(
      schedulerTestState.storedStatus.retryState.attemptsByAccount,
    ).toEqual({ a: 1, b: 1 })
  })

  it("syncs a preserved same-day retry alarm back into stored state", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    const scheduledTime = new Date(2024, 0, 1, 9, 45, 0)
    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a", "b"],
        attemptsByAccount: {
          a: 1,
          b: 3,
        },
      },
      pendingRetry: false,
    } as any
    schedulerTestState.alarmStore.autoCheckinRetry = {
      name: "autoCheckinRetry",
      scheduledTime: scheduledTime.getTime(),
    }

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm(
      {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
      {
        preserveExisting: true,
      },
    )

    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    expect(mockedBrowserApi.clearAlarm).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
      scheduledTime.toISOString(),
    )
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBe(
      "2024-01-01",
    )
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(
      schedulerTestState.storedStatus.retryState.pendingAccountIds,
    ).toEqual(["a"])
    // b is out of the work list, out of budget, and still remembered.
    expect(
      schedulerTestState.storedStatus.retryState.attemptsByAccount,
    ).toEqual({ a: 1, b: 3 })

    vi.useRealTimers()
  })

  it.each([
    {
      name: "no retry queue exists",
      status: { lastRunResult: "success" },
      maxAttempts: 3,
    },
    {
      name: "the retry queue is exhausted",
      status: {
        retryState: {
          day: "2024-01-01",
          pendingAccountIds: ["a"],
          attemptsByAccount: { a: 3 },
        },
      },
      maxAttempts: 3,
    },
    {
      name: "the retry schedule is already synchronized",
      status: {
        nextRetryScheduledAt: "2024-01-01T09:45:00.000Z",
        retryAlarmTargetDay: "2024-01-01",
        pendingRetry: true,
        retryState: {
          day: "2024-01-01",
          pendingAccountIds: ["a"],
          attemptsByAccount: { a: 1 },
        },
      },
      maxAttempts: 3,
    },
  ])("does not rewrite status when $name", async ({ status, maxAttempts }) => {
    schedulerTestState.storedStatus = status

    await (autoCheckinAlarmSchedule as any).syncRetryScheduleStatus({
      scheduledIso: "2024-01-01T09:45:00.000Z",
      day: "2024-01-01",
      maxAttempts,
    })

    expect(schedulerTestState.statusWriteCount).toBe(0)
  })

  it("clears an empty retry queue without creating a new schedule", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))
    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: [],
        attemptsByAccount: {},
      },
      pendingRetry: true,
    }

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm({
      ...(DEFAULT_PREFERENCES as any).autoCheckin,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 3,
      },
    })

    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalledWith(
      "autoCheckinRetry",
      expect.anything(),
    )

    vi.useRealTimers()
  })

  it("clears a preserved retry alarm when its target day is stale", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 2, 9, 0, 0))

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-02",
      retryState: {
        day: "2024-01-02",
        pendingAccountIds: ["a"],
        attemptsByAccount: {
          a: 1,
        },
      },
      pendingRetry: true,
    } as any
    schedulerTestState.alarmStore.autoCheckinRetry = {
      name: "autoCheckinRetry",
      scheduledTime: new Date(2024, 0, 1, 23, 30, 0).getTime(),
    }

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm(
      {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
      {
        preserveExisting: true,
      },
    )

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("recreates a missing preserved retry alarm from today's retry state", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    const expectedRetryTime = new Date(2024, 0, 1, 9, 20, 0)
    schedulerTestState.storedStatus = {
      lastRunAt: new Date(2024, 0, 1, 8, 50, 0).toISOString(),
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a", "b"],
        attemptsByAccount: {
          a: 1,
          b: 3,
        },
      },
      pendingRetry: true,
      nextRetryScheduledAt: new Date(2024, 0, 1, 8, 55, 0).toISOString(),
      retryAlarmTargetDay: "2024-01-01",
    } as any

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm(
      {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
      {
        preserveExisting: true,
      },
    )

    expect(mockedBrowserApi.clearAlarm).not.toHaveBeenCalledWith(
      "autoCheckinRetry",
    )
    expect(mockedBrowserApi.createAlarm).toHaveBeenCalledWith(
      "autoCheckinRetry",
      {
        when: expectedRetryTime.getTime(),
      },
    )
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
      expectedRetryTime.toISOString(),
    )
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBe(
      "2024-01-01",
    )
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(
      schedulerTestState.storedStatus.retryState.pendingAccountIds,
    ).toEqual(["a"])
    // b is out of the work list, out of budget, and still remembered.
    expect(
      schedulerTestState.storedStatus.retryState.attemptsByAccount,
    ).toEqual({ a: 1, b: 3 })

    vi.useRealTimers()
  })

  it("keeps today's queue and spent attempts when only cooldown pushes the alarm into tomorrow", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 23, 30))
    const site = "https://limited.example"
    const retryState = {
      day: "2024-01-01",
      pendingAccountIds: ["a"],
      attemptsByAccount: { a: 1 },
    }
    const config = {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 1,
        maxAttemptsPerDay: 3,
      },
    }
    mockedAccountStorage.getAllAccounts.mockResolvedValue([
      { id: "a", site_url: site },
    ])
    schedulerTestState.storedStatus = {
      lastDailyRunDay: retryState.day,
      lastRunAt: new Date().toISOString(),
      perAccount: {
        a: {
          siteRetryOrigin: site,
          messageParams: { siteRetryAt: Date.now() + 3600000 },
        },
      },
      retryState,
      pendingRetry: true,
    } as any

    await autoCheckinAlarmSchedule.scheduleRetryAlarm(config)
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.retryState).toEqual(retryState)

    mockedAccountStorage.getAllAccounts.mockResolvedValue([
      { id: "a", site_url: "https://new.example" },
    ])
    await autoCheckinAlarmSchedule.scheduleRetryAlarm(config, {
      preserveExisting: true,
    })
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBe(
      new Date(Date.now() + 60000).toISOString(),
    )
    expect(schedulerTestState.storedStatus.retryState).toEqual(retryState)
  })

  it("drops retry state instead of scheduling across the day boundary", async () => {
    vi.useFakeTimers()
    const now = new Date(2024, 0, 1, 23, 59, 55)
    vi.setSystemTime(now)

    schedulerTestState.storedStatus = {
      lastRunAt: now.toISOString(),
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: {
          a: 1,
        },
      },
      pendingRetry: true,
    } as any

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm({
      ...(DEFAULT_PREFERENCES as any).autoCheckin,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 3,
      },
    })

    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("ignores stale retry alarms and clears retry state without retrying", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 2, 9, 0, 0))

    schedulerTestState.storedStatus = {
      retryAlarmTargetDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: {
          a: 1,
        },
      },
      pendingRetry: true,
    } as any

    const runRetrySpy = vi.spyOn(
      autoCheckinScheduler as any,
      "runRetryCheckins",
    )

    await (autoCheckinScheduler as any).handleRetryAlarm({
      name: "autoCheckinRetry",
      scheduledTime: Date.now(),
    })

    expect(runRetrySpy).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("clears retry state when retry execution is disabled by config", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: false,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    } as any

    await (autoCheckinScheduler as any).runRetryCheckins()

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(mockedAccountStorage.getAccountById).not.toHaveBeenCalled()
    expect(resolveProviderForTest).not.toHaveBeenCalled()
    expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("clears retry state and skips retry when retryState is from a different day", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 2, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    } as any

    await (autoCheckinScheduler as any).runRetryCheckins()

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(mockedAccountStorage.getAccountById).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("retries a same-day queue that was not created by the daily run", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2023-12-31",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    } as any

    mockedAccountStorage.getAccountById.mockResolvedValue({
      id: "a",
      disabled: false,
      site_name: "Manual Queue",
      site_type: SITE_TYPES.ANYROUTER,
      account_info: { username: "user-a" },
      checkIn: runnableCheckIn(),
    })
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    })

    await (autoCheckinScheduler as any).runRetryCheckins()

    expect(mockedBrowserApi.clearAlarm).not.toHaveBeenCalledWith(
      "autoCheckinRetry",
    )
    expect(mockedAccountStorage.getAccountById).toHaveBeenCalled()
    // The work list is empty; the day's spent attempts are not forgotten.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual([])

    vi.useRealTimers()
  })

  it("does not re-arm the retry alarm when the run cannot persist its results", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 10, 0, 0))

    const config = {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: true,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 3,
      },
    }
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: config,
    })

    schedulerTestState.storedStatus = {
      lastRunAt: "2024-01-01T09:16:00.000Z",
      lastDailyRunDay: "2024-01-01",
      perAccount: {
        b: {
          siteRetryOrigin: "https://limited.example",
          messageParams: { siteRetryAt: Date.now() + 3600000 },
        },
      },
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a", "b"],
        attemptsByAccount: { a: 1, b: 1 },
      },
      pendingRetry: true,
    } as any

    mockedAccountStorage.getAccountById.mockImplementation(
      async (id: string) => ({
        site_url:
          id === "b" ? "https://limited.example" : "https://other.example",
        id,
        disabled: false,
        site_name: "Failing Site",
        site_type: SITE_TYPES.ANYROUTER,
        account_info: { username: "user-a" },
        checkIn: runnableCheckIn(),
      }),
    )
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "failed", retryable: true })),
    })

    // The status write fails, so the queue and its attempt ledger cannot advance.
    mockedAutoCheckinStorage.updateStatus.mockImplementationOnce(async () => ({
      ok: false,
      result: null,
    }))

    await (autoCheckinScheduler as any).handleRetryAlarm({
      name: "autoCheckinRetry",
      scheduledTime: Date.now(),
    })

    // The account was retried, but the alarm must not be re-armed from the
    // stale queue: the loop stops instead of hammering the site.
    expect(mockedAccountStorage.getAccountById).toHaveBeenCalled()
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(schedulerTestState.alarmStore.autoCheckinRetry).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2024-01-01",
      pendingAccountIds: ["a", "b"],
      attemptsByAccount: { a: 1, b: 1 },
    })

    // A failed daily run also suppresses scheduling without advancing attempts.
    await autoCheckinAlarmSchedule.scheduleRetryAlarm(config, {
      suppressRetryRearm: true,
    })
    const accounts = [{ id: "b", site_url: "https://new.example" }]
    mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)
    await autoCheckinAlarmSchedule.restoreRetryAfterSiteChange(
      { accounts: [{ id: "b", site_url: "https://limited.example" }] },
      { accounts },
    )
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()

    // Explicit manual retry and verification still own normal rescheduling.
    await autoCheckinAlarmSchedule.scheduleRetryAlarm(config)
    expect(mockedBrowserApi.createAlarm).toHaveBeenCalledOnce()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    vi.useRealTimers()
  })

  it("clears the retry alarm when there are no pending accounts left", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: [],
        attemptsByAccount: {},
      },
      pendingRetry: true,
    } as any

    await (autoCheckinScheduler as any).runRetryCheckins()

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(mockedAccountStorage.getAccountById).not.toHaveBeenCalled()
    expect(resolveProviderForTest).not.toHaveBeenCalled()
    expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it.each([null, { id: "missing", disabled: true }])(
    "skips a removed or concurrently disabled retry account and falls back to its ID: %j",
    async (currentAccount) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 0, 1, 9, 30, 0))

      mockedUserPreferences.getPreferences.mockResolvedValue({
        autoCheckin: {
          ...(DEFAULT_PREFERENCES as any).autoCheckin,
          globalEnabled: true,
          notifyUiOnCompletion: true,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 30,
            maxAttemptsPerDay: 3,
          },
        },
      })

      schedulerTestState.storedStatus = {
        lastDailyRunDay: "2024-01-01",
        retryState: {
          day: "2024-01-01",
          pendingAccountIds: ["missing"],
          attemptsByAccount: {},
        },
        perAccount: {
          missing: {
            accountId: "missing",
            accountName: "Missing Site",
            status: "failed",
            timestamp: Date.now(),
          },
        },
        summary: {
          totalEligible: 1,
          executed: 1,
          successCount: 0,
          failedCount: 1,
          skippedCount: 0,
          needsRetry: true,
        },
        pendingRetry: true,
      } as any

      mockedAccountStorage.getAllAccounts.mockResolvedValue([])
      mockedAccountStorage.getAccountById.mockResolvedValue(
        currentAccount as any,
      )

      await (autoCheckinScheduler as any).runRetryCheckins()

      expect(resolveProviderForTest).not.toHaveBeenCalled()
      expect(schedulerTestState.storedStatus.perAccount.missing).toMatchObject({
        accountId: "missing",
        accountName: "missing",
        status: "skipped",
        reasonCode: "account_disabled",
      })
      expect(schedulerTestState.storedStatus.summary).toMatchObject({
        totalEligible: 1,
        executed: 0,
        successCount: 0,
        failedCount: 0,
        skippedCount: 1,
        needsRetry: false,
      })
      // This run attempted nothing, so the day has nothing left to remember.
      expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
      expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
      expect(mockedBrowserApi.sendRuntimeMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          action: RuntimeActionIds.AutoCheckinRunCompleted,
          runKind: "retry",
          updatedAccountIds: [],
          summary: expect.objectContaining({
            skippedCount: 1,
            needsRetry: false,
          }),
        }),
        { maxAttempts: 1 },
      )

      vi.useRealTimers()
    },
  )

  it("marks retry accounts that are no longer auto-checkin eligible as skipped", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 30, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["paused"],
        attemptsByAccount: {},
      },
      perAccount: {
        paused: {
          accountId: "paused",
          accountName: "Paused Site · user",
          status: "failed",
          timestamp: Date.now(),
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      accountsSnapshot: [
        {
          accountId: "paused",
          accountName: "Paused Site · user",
        },
      ],
      pendingRetry: true,
    } as any

    const pausedAccount: any = {
      id: "paused",
      disabled: false,
      site_name: "Paused Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(false),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValue([pausedAccount])
    mockedAccountStorage.getAccountById.mockResolvedValue(pausedAccount)
    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(),
    }
    resolveProviderForTest.mockReturnValue(provider)

    await (autoCheckinScheduler as any).runRetryCheckins()

    expect(provider.checkIn).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.perAccount.paused).toMatchObject({
      accountId: "paused",
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      totalEligible: 1,
      executed: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    // This run attempted nothing, so the day has nothing left to remember.
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(mockedBrowserApi.sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        runKind: "retry",
        updatedAccountIds: [],
      }),
      { maxAttempts: 1 },
    )

    vi.useRealTimers()
  })

  it("stops scheduling a queue whose accounts spent the budget", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 3 },
      },
      pendingRetry: true,
    } as any

    await (autoCheckinAlarmSchedule as any).scheduleRetryAlarm({
      ...(DEFAULT_PREFERENCES as any).autoCheckin,
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 3,
      },
    })

    expect(mockedBrowserApi.clearAlarm).toHaveBeenCalledWith("autoCheckinRetry")
    expect(mockedBrowserApi.createAlarm).not.toHaveBeenCalled()
    // The work list empties; the attempts it cost stay on the day's ledger so
    // the next run cannot hand the account a fresh budget.
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2024-01-01",
      pendingAccountIds: [],
      attemptsByAccount: { a: 3 },
    })
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBeUndefined()

    vi.useRealTimers()
  })

  it("keeps an account that a manual retry queued while the run was executing", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      lastDailyRunDay: "2024-01-01",
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["a"],
        attemptsByAccount: { a: 1 },
      },
      pendingRetry: true,
    } as any

    mockedAccountStorage.getAccountById.mockResolvedValue({
      id: "a",
      disabled: false,
      site_name: "Race Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user-a" },
      checkIn: runnableCheckIn(),
    })
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => {
        // A manual single-account retry lands in the queue while this run is
        // between its snapshot read and its write.
        schedulerTestState.storedStatus = {
          ...schedulerTestState.storedStatus,
          retryState: {
            day: "2024-01-01",
            pendingAccountIds: ["a", "b"],
            attemptsByAccount: { a: 1, b: 1 },
          },
        }
        return { status: "success" }
      }),
    })

    await (autoCheckinScheduler as any).runRetryCheckins()

    // a is settled; b was never this run's business and must survive the write.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual(["b"])
    expect(
      schedulerTestState.storedStatus.retryState?.attemptsByAccount,
    ).toEqual({ a: 2, b: 1 })

    vi.useRealTimers()
  })
})
