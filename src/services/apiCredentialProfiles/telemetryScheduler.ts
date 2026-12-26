import {
  API_CREDENTIAL_ALLOWANCE_LEVELS,
  API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS,
  buildAllowanceSignals,
  getAllowanceCountdown,
  getCredentialAllowanceFacts,
  isExpiryPaused,
  type ApiCredentialAllowanceSignal,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import {
  formatAllowanceCountdown,
  formatAllowanceSignalLabel,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialTelemetryFormatting"
import {
  apiCredentialAllowanceAlertState,
  shouldNotifyAllowanceCrossing,
} from "~/services/apiCredentialProfiles/allowanceAlertState"
import { coerceApiCredentialTelemetryConfig } from "~/services/apiCredentialProfiles/storage/configCodec"
import { listApiCredentialProfileIdsOrThrow } from "~/services/apiCredentialProfiles/storage/configReader"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { refreshApiCredentialProfileTelemetry } from "~/services/apiCredentialProfiles/telemetry"
import {
  apiCredentialTelemetryBackoff,
  getRetryAfterDelayMs,
  shouldAttemptRefresh,
  TELEMETRY_REFRESH_INTERVAL_MINUTES,
} from "~/services/apiCredentialProfiles/telemetryRefreshBackoff"
import { notifyTaskResult } from "~/services/notifications/taskNotificationService"
import {
  API_CREDENTIAL_TELEMETRY_MODES,
  type ApiCredentialTelemetrySnapshot,
} from "~/types/apiCredentialProfiles"
import {
  TASK_NOTIFICATION_STATUSES,
  TASK_NOTIFICATION_TASKS,
} from "~/types/taskNotifications"
import {
  clearAlarm,
  createAlarm,
  getAlarm,
  hasAlarmsAPI,
  onAlarm,
} from "~/utils/browser/alarms"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

const logger = createLogger("CredentialTelemetryScheduler")

/** Include a reset countdown only for windows with a usable reset time. */
function formatAlertLine(signal: ApiCredentialAllowanceSignal) {
  const translate = t as Parameters<typeof formatAllowanceSignalLabel>[0]
  const label = formatAllowanceSignalLabel(translate, signal)
  if (signal.kind !== API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.QuotaWindow)
    return label
  const countdown = getAllowanceCountdown(signal.resetTime, Date.now())
  return countdown
    ? [label, formatAllowanceCountdown(translate, countdown)].join(" · ")
    : label
}

/**
 * Reads the server cooldown recorded in a profile's persisted snapshot.
 *
 * A refresh that throws part-way still commits whatever attempts it collected
 * through `updateTelemetrySnapshot`, so the 429 cooldown survives and can be
 * recovered here instead of being lost with the thrown error.
 */
async function readPersistedRetryAfterMs(
  profileId: string,
): Promise<number | undefined> {
  try {
    const profile = await apiCredentialProfilesStorage.getProfileById(profileId)
    const attempts = profile?.telemetrySnapshot?.attempts
    return attempts ? getRetryAfterDelayMs(attempts) : undefined
  } catch (error) {
    logger.warn("Failed to read persisted retry-after", {
      profileId,
      error: getErrorMessage(error),
    })
    return undefined
  }
}

/**
 * Scheduler for background credential telemetry refresh + allowance alerts.
 *
 * The options page only refreshes telemetry on demand; without this alarm the
 * allowance vocabulary has no data source outside an open dashboard, so alert
 * evaluation would never run. Each profile refresh is isolated so one bad
 * endpoint cannot abort the sweep.
 */
class CredentialTelemetryScheduler {
  static readonly ALARM_NAME = "credentialTelemetryRefresh"
  private isInitialized = false

  async initialize() {
    if (this.isInitialized) {
      logger.debug("Scheduler already initialized")
      return
    }

    try {
      if (hasAlarmsAPI()) {
        onAlarm(async (alarm) => {
          if (alarm.name === CredentialTelemetryScheduler.ALARM_NAME) {
            await this.runScheduledRefresh()
          }
        })
        await this.setupAlarm()
      } else {
        logger.warn("Alarms API not available, telemetry refresh disabled")
      }

      this.isInitialized = true
      logger.info("Scheduler initialized")
    } catch (error) {
      logger.error("Failed to initialize scheduler", error)
    }
  }

  /**
   * Ensure the alarm exists with the expected period, preserving a matching
   * existing alarm so background restarts do not reset the schedule.
   */
  async setupAlarm() {
    if (!hasAlarmsAPI()) {
      logger.warn("Alarms API not supported, telemetry refresh disabled")
      return
    }

    try {
      const existingAlarm = await getAlarm(
        CredentialTelemetryScheduler.ALARM_NAME,
      )
      if (
        existingAlarm?.periodInMinutes === TELEMETRY_REFRESH_INTERVAL_MINUTES
      ) {
        return
      }

      await clearAlarm(CredentialTelemetryScheduler.ALARM_NAME)
      await createAlarm(CredentialTelemetryScheduler.ALARM_NAME, {
        delayInMinutes: TELEMETRY_REFRESH_INTERVAL_MINUTES,
        periodInMinutes: TELEMETRY_REFRESH_INTERVAL_MINUTES,
      })
      logger.info("Telemetry refresh alarm set", {
        periodInMinutes: TELEMETRY_REFRESH_INTERVAL_MINUTES,
      })
    } catch (error) {
      logger.error("Failed to create telemetry refresh alarm", error)
    }
  }

  /**
   * Refresh telemetry for every telemetry-enabled profile, then evaluate
   * allowance level crossings and notify.
   *
   * The alarm fires on a fixed global cadence; each profile is additionally
   * gated by its own failure-aware cadence so a profile that keeps failing
   * every usage mode is retried less often instead of on every firing.
   */
  async runScheduledRefresh(): Promise<{
    refreshed: number
    failed: number
    skipped: number
    notified: number
  }> {
    let profiles
    try {
      profiles = await apiCredentialProfilesStorage.listProfiles()
    } catch (error) {
      logger.error("Failed to list credential profiles", error)
      return { refreshed: 0, failed: 0, skipped: 0, notified: 0 }
    }

    const eligible = profiles.filter((profile) => {
      const config = coerceApiCredentialTelemetryConfig(
        profile.telemetryConfig,
        { baseUrl: profile.baseUrl },
      )
      return config.mode !== API_CREDENTIAL_TELEMETRY_MODES.Disabled
    })

    const now = Date.now()
    let refreshed = 0
    let failed = 0
    let skipped = 0
    const snapshots = new Map<string, ApiCredentialTelemetrySnapshot>()

    for (const profile of eligible) {
      let entry
      try {
        entry = await apiCredentialTelemetryBackoff.getEntry(profile.id)
      } catch (error) {
        failed += 1
        logger.warn("Failed to read telemetry cooldown", {
          profileId: profile.id,
          error: getErrorMessage(error),
        })
        continue
      }
      if (
        !shouldAttemptRefresh({
          consecutiveFailures: entry?.consecutiveFailures ?? 0,
          lastAttemptAt: entry?.lastAttemptAt,
          retryAfterMs: entry?.retryAfterMs,
          now,
        })
      ) {
        skipped += 1
        continue
      }

      try {
        const snapshot = await refreshApiCredentialProfileTelemetry(profile.id)
        // A usage adapter supplying the snapshot's source is the only signal
        // that this provider is actually readable; models alone is not enough.
        const usageSucceeded = snapshot.source !== undefined
        // A 429 carries the server's own cooldown in the attempt summary; honour
        // it so we wait as long as the provider asked rather than guessing.
        const retryAfterMs = getRetryAfterDelayMs(snapshot.attempts ?? [])
        await apiCredentialTelemetryBackoff.recordOutcome({
          profileId: profile.id,
          usageSucceeded,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
          now,
        })

        if (usageSucceeded) {
          refreshed += 1
          snapshots.set(profile.id, snapshot)
        } else {
          failed += 1
        }
      } catch (error) {
        // One bad endpoint must not abort the sweep. A fetch that threw still
        // leaves any 429 cooldown in the persisted snapshot, so read it back.
        failed += 1
        const retryAfterMs = await readPersistedRetryAfterMs(profile.id)
        await apiCredentialTelemetryBackoff
          .recordOutcome({
            profileId: profile.id,
            usageSucceeded: false,
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
            now,
          })
          .catch(() => {})
        logger.warn("Telemetry refresh failed for profile", {
          profileId: profile.id,
          error: getErrorMessage(error),
        })
      }
    }

    const notified = await this.evaluateAllowanceAlerts(snapshots)

    // Opportunistic prune: entries for deleted profiles would otherwise
    // linger until the next crossing for an unrelated profile.
    try {
      await apiCredentialAllowanceAlertState.pruneDeletedProfiles(
        listApiCredentialProfileIdsOrThrow,
      )
      await apiCredentialTelemetryBackoff.pruneDeletedProfiles(
        listApiCredentialProfileIdsOrThrow,
      )
    } catch (error) {
      logger.warn("Allowance alert state prune failed", error)
    }
    logger.info("Scheduled telemetry refresh completed", {
      eligible: eligible.length,
      refreshed,
      failed,
      skipped,
      notified,
    })

    return { refreshed, failed, skipped, notified }
  }

  /**
   * Loads refreshed profiles, computes allowance signals, and fires one
   * notification per profile whose signals crossed into low/critical.
   */
  private async evaluateAllowanceAlerts(
    refreshed: ReadonlyMap<string, ApiCredentialTelemetrySnapshot>,
  ): Promise<number> {
    let notified = 0

    for (const [profileId, snapshot] of refreshed) {
      try {
        const profile =
          await apiCredentialProfilesStorage.getProfileById(profileId)
        // A manual refresh or replacement may have superseded this sweep.
        if (
          !profile?.telemetrySnapshot ||
          profile.telemetrySnapshot.lastSyncTime !== snapshot.lastSyncTime
        )
          continue

        const signals = buildAllowanceSignals(
          getCredentialAllowanceFacts(profile, snapshot),
        ).filter(
          (signal) => signal.level !== API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
        )
        const crossings = []
        for (const signal of signals) {
          const previous = await apiCredentialAllowanceAlertState.getLevel(
            profileId,
            signal.id,
          )
          if (shouldNotifyAllowanceCrossing(signal.level, previous)) {
            // A pause mutes delivery, but must still allow recovery below.
            if (
              signal.kind === API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry &&
              isExpiryPaused(profile, signal)
            )
              continue
            crossings.push(signal)
          } else if (previous !== undefined && previous !== signal.level) {
            // Recovery is independent of which other signals need delivery.
            await apiCredentialAllowanceAlertState.recordLevel({
              profileId,
              signalId: signal.id,
              nextLevel: signal.level,
            })
          }
        }
        if (!crossings.length) continue

        const levelLabel = crossings.some(
          (signal) => signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
        )
          ? t("apiCredentialProfiles:allowanceAlert.critical")
          : t("apiCredentialProfiles:allowanceAlert.low")
        const sent = await notifyTaskResult({
          task: TASK_NOTIFICATION_TASKS.CredentialAllowance,
          status: TASK_NOTIFICATION_STATUSES.Success,
          title: t("apiCredentialProfiles:allowanceAlert.title", {
            profile: profile.name,
            level: levelLabel,
          }),
          message: crossings.map(formatAlertLine).join("\n"),
        })

        if (!sent) continue
        notified += 1
        for (const signal of crossings) {
          await apiCredentialAllowanceAlertState.recordLevel({
            profileId,
            signalId: signal.id,
            nextLevel: signal.level,
          })
        }
      } catch (error) {
        logger.warn("Allowance evaluation failed for profile", {
          profileId,
          error: getErrorMessage(error),
        })
      }
    }

    return notified
  }
}

// Create singleton instance
export const credentialTelemetryScheduler = new CredentialTelemetryScheduler()
