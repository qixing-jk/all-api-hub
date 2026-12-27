import PQueue from "p-queue"

import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import {
  computeNextDailyTriggerPlan,
  computeNextRetryTriggerTime,
  DAILY_RUN_PERSIST_FAILURE_GUARD_MS,
  type AutoCheckinDailyTriggerPlan,
} from "~/services/checkin/autoCheckin/scheduling/dailyPlanning"
import {
  pruneExhaustedPending,
  siteRetryDeadline,
} from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { AUTO_CHECKIN_SESSION_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { AccountStorageConfig } from "~/types"
import {
  AUTO_CHECKIN_SCHEDULE_MODE,
  type AutoCheckinPreferences,
} from "~/types/autoCheckin"
import {
  clearAlarm,
  createAlarm,
  getAlarm,
  hasAlarmsAPI,
} from "~/utils/browser/alarms"
import { getSessionStorageValues } from "~/utils/browser/storage"
import { formatLocalDayKey } from "~/utils/core/dayKey"

export const AUTO_CHECKIN_ALARM_NAMES = {
  Legacy: "autoCheckin",
  Daily: "autoCheckinDaily",
  Retry: "autoCheckinRetry",
} as const

type RetryScheduleOptions = {
  preserveExisting?: boolean
  suppressRetryRearm?: boolean
}

/** Reconciles browser alarms with durable daily and retry schedule facts. */
class AutoCheckinAlarmSchedule {
  // Browser alarm changes and status writes form one operation in this worker.
  private readonly retryUpdates = new PQueue({ concurrency: 1 })
  private stoppedRetryDay?: string

  private async syncDailyScheduleStatus(
    scheduledTime: Date,
    targetDay = formatLocalDayKey(scheduledTime),
  ) {
    const scheduledIso = scheduledTime.toISOString()

    await autoCheckinStorage.updateStatus((current) => {
      if (
        current?.nextDailyScheduledAt === scheduledIso &&
        current?.dailyAlarmTargetDay === targetDay &&
        current?.nextScheduledAt === scheduledIso
      ) {
        // Already in sync with the alarm; skip the write and the storage
        // change notifications it would emit.
        return { patch: null }
      }

      return {
        patch: {
          nextDailyScheduledAt: scheduledIso,
          dailyAlarmTargetDay: targetDay,
          nextScheduledAt: scheduledIso, // legacy compatibility
        },
      }
    })
  }

  private async clearDailyScheduleStatus() {
    await autoCheckinStorage.updateStatus((current) => ({
      patch: current
        ? {
            nextDailyScheduledAt: undefined,
            dailyAlarmTargetDay: undefined,
            nextScheduledAt: undefined,
          }
        : null,
    }))
  }

  private isExistingDailyAlarmReusable(
    config: AutoCheckinPreferences,
    scheduledTime: Date,
    nextTriggerPlan: AutoCheckinDailyTriggerPlan | null,
  ): boolean {
    if (Number.isNaN(scheduledTime.getTime()) || !nextTriggerPlan) {
      return false
    }

    if (config.scheduleMode !== AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC) {
      return true
    }

    if (nextTriggerPlan.enforceTodayTarget) {
      return (
        formatLocalDayKey(scheduledTime) ===
          formatLocalDayKey(nextTriggerPlan.triggerTime) &&
        scheduledTime.getTime() <= nextTriggerPlan.triggerTime.getTime()
      )
    }

    return (
      formatLocalDayKey(scheduledTime) ===
        formatLocalDayKey(nextTriggerPlan.triggerTime) &&
      scheduledTime.getHours() === nextTriggerPlan.triggerTime.getHours() &&
      scheduledTime.getMinutes() === nextTriggerPlan.triggerTime.getMinutes()
    )
  }

  private async createDailyAlarmForToday(desiredWhen: number): Promise<Date> {
    const now = new Date()
    const today = formatLocalDayKey(now)
    const endOfToday = new Date(now)
    endOfToday.setHours(23, 59, 59, 999)

    let nextWhen = desiredWhen
    if (nextWhen > endOfToday.getTime()) {
      nextWhen = endOfToday.getTime()
    }

    if (nextWhen <= now.getTime()) {
      throw new Error(
        "[AutoCheckin] Cannot schedule daily alarm for today (too close to day boundary)",
      )
    }

    await createAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily, {
      when: nextWhen,
    })

    let alarm = await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)
    let scheduledWhen = alarm?.scheduledTime ?? nextWhen
    let scheduledDay = formatLocalDayKey(new Date(scheduledWhen))

    if (scheduledDay !== today) {
      const fallbackWhen = endOfToday.getTime()
      if (fallbackWhen <= now.getTime()) {
        throw new Error(
          "[AutoCheckin] Cannot schedule daily alarm for today (end-of-day already passed)",
        )
      }

      await createAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily, {
        when: fallbackWhen,
      })
      alarm = await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)
      scheduledWhen = alarm?.scheduledTime ?? fallbackWhen
      scheduledDay = formatLocalDayKey(new Date(scheduledWhen))
    }

    if (scheduledDay !== today) {
      throw new Error(
        `[AutoCheckin] Failed to schedule daily alarm for today (scheduledDay=${scheduledDay}, today=${today})`,
      )
    }

    return new Date(scheduledWhen)
  }

  private async persistenceGuardUntil() {
    let cooldownUntil = 0
    try {
      const values = await getSessionStorageValues(
        AUTO_CHECKIN_SESSION_STORAGE_KEYS.DAILY_RUN_PERSIST_FAILED_AT,
      )
      const failedAt =
        values[AUTO_CHECKIN_SESSION_STORAGE_KEYS.DAILY_RUN_PERSIST_FAILED_AT]
      if (typeof failedAt === "number" && Number.isFinite(failedAt)) {
        cooldownUntil = failedAt + DAILY_RUN_PERSIST_FAILURE_GUARD_MS
      }
    } catch (error) {
      // Unknown cooldown state must not restore an immediate daily/retry run.
      cooldownUntil = Date.now() + DAILY_RUN_PERSIST_FAILURE_GUARD_MS
      logger.warn(
        "Cannot read persistence guard; deferring alarm restoration",
        error,
      )
    }
    return cooldownUntil
  }

  /** A same-day ledger can have no alarm when all sites were cooling past midnight. */
  async restoreRetryAfterSiteChange(previous: unknown, current: unknown) {
    await this.retryUpdates.add(() => this.restoreSiteRetry(previous, current))
  }

  private async restoreSiteRetry(previous: unknown, current: unknown) {
    // Saving an account cannot revive the uncommitted attempts of a stopped run.
    if (this.stoppedRetryDay === formatLocalDayKey()) return
    const status = await autoCheckinStorage.getStatus()
    const now = new Date()
    if (status?.retryState?.day !== formatLocalDayKey(now)) return
    const cooling = status.retryState.pendingAccountIds.filter(
      (id) => status.perAccount?.[id]?.messageParams?.siteRetryAt > +now,
    )
    if (!cooling.length) return

    const sites = (value: unknown) => {
      const snapshot: AccountStorageConfig =
        typeof value === "string"
          ? JSON.parse(value)
          : (value as AccountStorageConfig)
      return new Map(
        snapshot.accounts.map((account) => [account.id, account.site_url]),
      )
    }
    const oldSites = sites(previous)
    const newSites = sites(current)
    if (
      !cooling.some(
        (id) =>
          newSites.has(id) &&
          siteRetryDeadline(status.perAccount?.[id], oldSites.get(id)) !==
            siteRetryDeadline(status.perAccount?.[id], newSites.get(id)),
      )
    )
      return

    const prefs = await userPreferences.getPreferences()
    const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
    if (
      !config.globalEnabled ||
      !config.retryStrategy?.enabled ||
      (await this.persistenceGuardUntil()) > Date.now()
    )
      return
    await this.reconcileRetryAlarm(config, { preserveExisting: true })
  }

  /**
   * Restore/schedule daily + retry alarms.
   *
   * When `preserveExisting` is true we reuse any surviving alarms to avoid
   * re-randomizing on background restarts. Earlier retry work can advance a wake.
   */
  async scheduleNextRun(options?: {
    preserveExisting?: boolean
    allowCatchUp?: boolean
    dailyNotBefore?: number
    suppressRetryRearm?: boolean
  }) {
    if (!hasAlarmsAPI()) {
      logger.warn("Alarms API not supported, cannot schedule")
      return
    }

    const prefs = await userPreferences.getPreferences()
    const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!

    // Always remove the legacy single-alarm schedule to prevent duplicate executions.
    await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Legacy)

    if (!config.globalEnabled) {
      await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)
      await this.retryUpdates.add(async () => {
        await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry)
        logger.info("Auto check-in disabled; alarms cleared")
        await autoCheckinStorage.updateStatus((current) => ({
          patch: current
            ? {
                nextDailyScheduledAt: undefined,
                dailyAlarmTargetDay: undefined,
                nextRetryScheduledAt: undefined,
                retryAlarmTargetDay: undefined,
                retryState: undefined,
                pendingRetry: false,
                nextScheduledAt: undefined,
              }
            : null,
        }))
      })
      return
    }

    const cooldownUntil = await this.persistenceGuardUntil()
    const schedulingOptions =
      cooldownUntil > Date.now()
        ? {
            ...options,
            dailyNotBefore: Math.max(
              options?.dailyNotBefore ?? 0,
              cooldownUntil,
            ),
            suppressRetryRearm: true,
          }
        : options
    await this.scheduleDailyAlarm(config, schedulingOptions)
    await this.scheduleRetryAlarm(config, schedulingOptions)
  }

  /**
   * Schedule the normal daily alarm (once per day) and persist the next schedule.
   *
   * When `preserveExisting` is true we reuse any surviving alarm to avoid
   * re-randomizing on background restarts, only recreating the alarm if missing.
   */
  async scheduleDailyAlarm(
    config: AutoCheckinPreferences,
    options?: {
      preserveExisting?: boolean
      allowCatchUp?: boolean
      dailyNotBefore?: number
    },
  ) {
    const existingAlarm = options?.preserveExisting
      ? await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)
      : undefined
    // Restore a missing daily alarm on a transient read error. Status validation
    // still rejects malformed data, and admission rechecks the stored run day.
    const currentStatus = await autoCheckinStorage.getStatus({
      throwOnError:
        !options?.preserveExisting || !!existingAlarm?.scheduledTime,
    })
    // A failed result write leaves the recorded daily day stale. Plan from
    // the end of its cooldown so random scheduling cannot replay it early.
    const now = new Date(Math.max(Date.now(), options?.dailyNotBefore ?? 0))
    const nextTriggerPlan = computeNextDailyTriggerPlan(
      config,
      currentStatus,
      now,
      { allowCatchUp: options?.allowCatchUp },
    )

    if (options?.preserveExisting && existingAlarm?.scheduledTime) {
      const scheduledTime = new Date(existingAlarm.scheduledTime)
      const targetDay = formatLocalDayKey(scheduledTime)

      if (
        scheduledTime.getTime() < (options?.dailyNotBefore ?? 0) ||
        !this.isExistingDailyAlarmReusable(
          config,
          scheduledTime,
          nextTriggerPlan,
        )
      ) {
        logger.warn(
          "Existing daily alarm no longer matches scheduler state; recreating",
          {
            scheduledTime,
            expectedTriggerTime: nextTriggerPlan?.triggerTime,
          },
        )
      } else {
        // Reuse the surviving alarm; just make sure the stored schedule
        // matches it. The sync skips the write when it already does.
        await this.syncDailyScheduleStatus(scheduledTime, targetDay)
        logger.debug("Synced stored daily schedule with existing alarm")
        return
      }
    }

    if (options?.preserveExisting) {
      logger.warn("Daily alarm missing on startup; restoring")
    }

    await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)

    if (
      !nextTriggerPlan ||
      Number.isNaN(nextTriggerPlan.triggerTime.getTime())
    ) {
      logger.warn("Invalid schedule configuration; daily alarm not scheduled")
      await this.clearDailyScheduleStatus()
      return
    }

    try {
      const scheduledTime = nextTriggerPlan.enforceTodayTarget
        ? await this.createDailyAlarmForToday(
            nextTriggerPlan.triggerTime.getTime(),
          )
        : await (async () => {
            await createAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily, {
              when: nextTriggerPlan.triggerTime.getTime(),
            })

            const alarm = await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Daily)
            return alarm?.scheduledTime != null
              ? new Date(alarm.scheduledTime)
              : nextTriggerPlan.triggerTime
          })()

      await this.syncDailyScheduleStatus(scheduledTime)

      logger.info("Daily alarm scheduled", {
        name: AUTO_CHECKIN_ALARM_NAMES.Daily,
        scheduledTime,
      })
    } catch (error) {
      logger.error("Failed to create daily alarm", error)
      await this.clearDailyScheduleStatus()
    }
  }

  /**
   * Clear the retry alarm without touching the day's retry ledger.
   *
   * The ledger outlives the work list: an account that spent the day's attempt
   * budget must stay spent, so clearing "there is nothing to retry right now"
   * must not also clear what today already cost. Passing `maxAttempts` also drops
   * exhausted accounts from the stored work list, which is how a queue whose
   * accounts all ran out of budget stops looking like pending work.
   */
  async clearRetryAlarm(maxAttempts?: number) {
    await this.retryUpdates.add(() => this.removeRetryAlarm(maxAttempts))
  }

  /** Block account-save restoration until normal scheduling takes over again. */
  async stopAfterRetryPersistenceFailure() {
    await this.retryUpdates.add(async () => {
      this.stoppedRetryDay = formatLocalDayKey()
      await this.removeRetryAlarm()
    })
  }

  private async removeRetryAlarm(maxAttempts?: number) {
    await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry)
    const today = formatLocalDayKey()

    await autoCheckinStorage.updateStatus((current) => {
      if (!current) return { patch: null }
      const ledger = current.retryState
      const nextRetryState =
        maxAttempts != null && ledger?.day === today
          ? pruneExhaustedPending({ state: ledger, maxAttempts })
          : ledger

      return {
        patch: {
          nextRetryScheduledAt: undefined,
          retryAlarmTargetDay: undefined,
          pendingRetry: false,
          ...(nextRetryState === ledger ? {} : { retryState: nextRetryState }),
        },
      }
    })
  }

  /**
   * Clear the retry alarm and today's retry ledger.
   *
   * Used when no retry can happen today at all: another day's ledger, the
   * feature or the retry strategy switched off. "Nothing to retry right now"
   * is `clearRetryAlarm` instead, because the day's spent attempts stay spent.
   */
  async clearRetryAlarmAndState() {
    await this.retryUpdates.add(() => this.removeRetryAlarmAndState())
  }

  private async removeRetryAlarmAndState() {
    await clearAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry)

    await autoCheckinStorage.updateStatus((current) => ({
      patch: current
        ? {
            nextRetryScheduledAt: undefined,
            retryAlarmTargetDay: undefined,
            retryState: undefined,
            pendingRetry: false,
          }
        : null,
    }))
  }

  /**
   * Persist the retry alarm target together with the retry queue it belongs to.
   *
   * The queue is re-derived from the stored status under the write lock rather
   * than from the caller's snapshot, so a run that finished while the alarm was
   * being (re)created keeps its results and its updated queue.
   */
  private async syncRetryScheduleStatus(params: {
    scheduledIso: string
    day: string
    maxAttempts: number
  }) {
    const { scheduledIso, day, maxAttempts } = params

    await autoCheckinStorage.updateStatus((current) => {
      const retryState = current?.retryState

      // Retries are scoped to one local day; a ledger from another day, or none
      // at all, must not be adopted by this alarm.
      if (!retryState || retryState.day !== day) {
        return { patch: null }
      }

      // Pruning the work list must not drop the day's counts: an account that
      // spent the budget stays spent even though nothing is left to run.
      const pruned = pruneExhaustedPending({ state: retryState, maxAttempts })
      const eligiblePending = pruned?.pendingAccountIds ?? []
      if (eligiblePending.length === 0) {
        return { patch: null }
      }

      if (
        current?.nextRetryScheduledAt === scheduledIso &&
        current?.retryAlarmTargetDay === day &&
        current?.pendingRetry === true &&
        retryState.pendingAccountIds.length === eligiblePending.length
      ) {
        // Already in sync with the alarm; skip the write and the storage change
        // notifications it would emit.
        return { patch: null }
      }

      return {
        patch: {
          nextRetryScheduledAt: scheduledIso,
          retryAlarmTargetDay: day,
          retryState: pruned,
          pendingRetry: true,
        },
      }
    })
  }

  /**
   * Schedule the retry alarm and persist the next retry schedule.
   *
   * Invariants:
   * - Retries are scoped to the same local day as the normal run.
   * - Scheduling retries MUST NOT override the daily alarm schedule.
   */
  async scheduleRetryAlarm(
    config: AutoCheckinPreferences,
    options?: RetryScheduleOptions,
  ) {
    await this.retryUpdates.add(async () => {
      await this.reconcileRetryAlarm(config, options)
      // The stop only gates account-save restoration. Manual retries and
      // verification resume normal scheduling, but suppression keeps the stop.
      if (!options?.suppressRetryRearm) this.stoppedRetryDay = undefined
    })
  }

  private async reconcileRetryAlarm(
    config: AutoCheckinPreferences,
    options?: RetryScheduleOptions,
  ) {
    const currentStatus = await autoCheckinStorage.getStatus()
    const now = new Date()
    const today = formatLocalDayKey(now)

    if (!config.retryStrategy?.enabled) {
      await this.removeRetryAlarmAndState()
      return
    }

    // A pending queue is enough. Manual runs do not set lastDailyRunDay.
    if (currentStatus?.retryState?.day !== today) {
      await this.removeRetryAlarmAndState()
      return
    }

    const maxAttempts = config.retryStrategy.maxAttemptsPerDay
    const retryState = currentStatus.retryState
    if (!retryState || retryState.pendingAccountIds.length === 0) {
      await this.removeRetryAlarm(maxAttempts)
      return
    }

    const eligiblePending = retryState.pendingAccountIds.filter((accountId) => {
      const attempts = retryState.attemptsByAccount?.[accountId] ?? 1
      return attempts < maxAttempts
    })

    if (eligiblePending.length === 0) {
      // Every queued account spent the day's budget. Nothing to schedule, and
      // the counts stay: they are what stops the next run from re-adding them.
      await this.removeRetryAlarm(maxAttempts)
      return
    }

    if (options?.suppressRetryRearm) {
      // Failed daily persistence leaves this queue stale. Stop its alarm
      // without resetting the attempts already spent today.
      await this.removeRetryAlarm()
      return
    }

    const cooling = eligiblePending.filter(
      (id) => currentStatus.perAccount?.[id]?.messageParams?.siteRetryAt > +now,
    )
    const deadlines = new Map<string, number>()
    if (cooling.length) {
      const accounts = await accountQueries.getAllAccounts()
      const sites = new Map(
        accounts.map((account) => [account.id, account.site_url]),
      )
      for (const id of cooling)
        deadlines.set(
          id,
          siteRetryDeadline(currentStatus.perAccount?.[id], sites.get(id)),
        )
    }
    const nextRetryTime = computeNextRetryTriggerTime(
      config,
      currentStatus,
      now,
      eligiblePending.map((id) => deadlines.get(id) ?? 0),
    )
    const existingAlarm = options?.preserveExisting
      ? await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry)
      : undefined
    // When an account leaves the queue, its old alarm may outlive its cooldown
    // evidence. Keep legacy alarms without any reliable run time or deadline.
    const earlierWork =
      (cooling.length > 0 ||
        Number.isFinite(Date.parse(currentStatus.lastRunAt ?? ""))) &&
      +nextRetryTime < (existingAlarm?.scheduledTime ?? 0)
    if (existingAlarm?.scheduledTime && !earlierWork) {
      const scheduledTime = new Date(existingAlarm.scheduledTime)
      const scheduledIso = scheduledTime.toISOString()
      const targetDay = formatLocalDayKey(scheduledTime)

      // If the preserved alarm targets a different day, treat it as stale and clear it.
      if (targetDay !== today) {
        await this.removeRetryAlarmAndState()
        return
      }

      await this.syncRetryScheduleStatus({
        scheduledIso,
        day: targetDay,
        maxAttempts,
      })
      logger.debug("Synced stored retry schedule with existing alarm")
      return
    }

    if (options?.preserveExisting && !existingAlarm?.scheduledTime) {
      logger.warn("Retry alarm missing on startup; restoring")
    }

    const retryTargetDay = formatLocalDayKey(nextRetryTime)

    // Do not schedule retries across the day boundary.
    if (retryTargetDay !== today) {
      // A site change can still make today's pending work eligible again.
      const normal = computeNextRetryTriggerTime(config, currentStatus, now)
      if (formatLocalDayKey(normal) === today) {
        await this.removeRetryAlarm(maxAttempts)
      } else {
        await this.removeRetryAlarmAndState()
      }
      return
    }

    try {
      // Creating a same-name alarm replaces the old wake. Clearing it first
      // would lose that fallback if creation fails or the worker stops.
      await createAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry, {
        when: nextRetryTime.getTime(),
      })

      const alarm = await getAlarm(AUTO_CHECKIN_ALARM_NAMES.Retry)
      const scheduledTime =
        alarm?.scheduledTime != null ? new Date(alarm.scheduledTime) : null

      const scheduledIso = (scheduledTime ?? nextRetryTime).toISOString()
      const targetDay = formatLocalDayKey(scheduledTime ?? nextRetryTime)

      await this.syncRetryScheduleStatus({
        scheduledIso,
        day: targetDay,
        maxAttempts,
      })

      logger.info("Retry alarm scheduled", {
        name: AUTO_CHECKIN_ALARM_NAMES.Retry,
        scheduledTime: scheduledTime ?? nextRetryTime,
      })
    } catch (error) {
      logger.error("Failed to create retry alarm", error)
    }
  }

  /** Schedules an explicit same-day debug trigger and persists its accepted time. */
  async scheduleDailyAlarmForToday(desiredWhen: number) {
    const scheduledTime = await this.createDailyAlarmForToday(desiredWhen)
    await this.syncDailyScheduleStatus(scheduledTime)
    return scheduledTime
  }
}
export const autoCheckinAlarmSchedule = new AutoCheckinAlarmSchedule()
