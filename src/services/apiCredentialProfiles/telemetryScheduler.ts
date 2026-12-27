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
  hasSnapshotCooldown,
  scheduledContext,
  shouldAttemptRefresh,
  TELEMETRY_REFRESH_INTERVAL_MINUTES,
} from "~/services/apiCredentialProfiles/telemetryRefreshBackoff"
import { notifyTaskResult } from "~/services/notifications/taskNotificationService"
import {
  API_CREDENTIAL_TELEMETRY_MODES,
  type ApiCredentialProfile,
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

import { confirmedProfileExpiry } from "./telemetry/config"
import {
  ScheduledTelemetryDeferredError,
  TelemetryRefreshSupersededError,
} from "./telemetry/contracts"

const logger = createLogger("CredentialTelemetryScheduler")

type ScheduledObservation = {
  context: string
  snapshot: ApiCredentialTelemetrySnapshot
  expiryOnly: boolean
}

/** Only the original credential and query may own the delivered signals. */
async function currentProfile(profileId: string, context: string) {
  const profile = await apiCredentialProfilesStorage.getProfileById(profileId)
  if (
    !profile?.telemetrySnapshot ||
    (await scheduledContext(profile)) !== context
  )
    return
  return { profile, snapshot: profile.telemetrySnapshot }
}

/** A manual refresh supersedes this sweep until delivery starts. */
async function currentObservation(
  profileId: string,
  observation: ScheduledObservation,
) {
  const current = await currentProfile(profileId, observation.context)
  if (current?.snapshot.lastSyncTime === observation.snapshot.lastSyncTime)
    return current.profile
}

/** A failed or deferred read cannot confirm any current financial facts. */
function allowanceSignals(
  profile: ApiCredentialProfile,
  snapshot: ApiCredentialTelemetrySnapshot,
  expiryOnly: boolean,
) {
  if (!expiryOnly)
    return buildAllowanceSignals(getCredentialAllowanceFacts(profile, snapshot))
  const expiresAt = snapshot.source
    ? confirmedProfileExpiry(profile, snapshot)
    : snapshot.lastConfirmedExpiry
  return buildAllowanceSignals({ usage: { expiresAt } })
}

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
  private activeSweep?: Promise<SweepResult>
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
  runScheduledRefresh(): Promise<SweepResult> {
    this.activeSweep ??= this.refreshProfiles().finally(() => {
      this.activeSweep = undefined
    })
    return this.activeSweep
  }

  /** One alarm owns the full cycle through delivery and acknowledgment. */
  private async refreshProfiles(): Promise<SweepResult> {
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

    const sweepStartedAt = Date.now()
    let refreshed = 0
    let failed = 0
    let skipped = 0
    const snapshots = new Map<string, ScheduledObservation>()

    for (const profile of eligible) {
      const context = await scheduledContext(profile)
      const preserveExpiry = () => {
        if (profile.telemetrySnapshot)
          snapshots.set(profile.id, {
            context,
            snapshot: profile.telemetrySnapshot,
            expiryOnly: true,
          })
      }
      let entry
      try {
        entry = await apiCredentialTelemetryBackoff.getEntry(
          profile.id,
          context,
        )
      } catch (error) {
        failed += 1
        preserveExpiry()
        logger.warn("Failed to read telemetry cooldown", {
          profileId: profile.id,
          error: getErrorMessage(error),
        })
        continue
      }
      // The worker can stop after the snapshot is saved but before the
      // corresponding backoff record is written. Keep that provider deadline.
      const now = Date.now()
      if (
        hasSnapshotCooldown(profile, now) ||
        !shouldAttemptRefresh({
          consecutiveFailures: entry?.consecutiveFailures ?? 0,
          lastAttemptAt: entry?.lastAttemptAt,
          sweepStartedAt: entry?.sweepStartedAt,
          retryAfterMs: entry?.retryAfterMs,
          now,
        })
      ) {
        preserveExpiry()
        skipped += 1
        continue
      }

      try {
        const snapshot = await refreshApiCredentialProfileTelemetry(
          profile.id,
          profile,
          "scheduled",
        )
        // A usage adapter supplying the snapshot's source is the only signal
        // that this provider is actually readable; models alone is not enough.
        const usageSucceeded = snapshot.source !== undefined
        // A 429 carries the server's own cooldown in the attempt summary; honour
        // it so we wait as long as the provider asked rather than guessing.
        const retryAfterMs = getRetryAfterDelayMs(snapshot.attempts ?? [])
        await apiCredentialTelemetryBackoff.recordOutcome({
          profileId: profile.id,
          usageSucceeded,
          sweepStartedAt,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
          context,
          now: Date.now(),
        })

        snapshots.set(profile.id, {
          context,
          snapshot,
          expiryOnly: !usageSucceeded,
        })
        if (usageSucceeded) {
          refreshed += 1
        } else {
          failed += 1
        }
      } catch (error) {
        // One bad endpoint must not abort the sweep. A fetch that threw still
        // leaves any 429 cooldown in the persisted snapshot, so read it back.
        if (error instanceof ScheduledTelemetryDeferredError) {
          preserveExpiry()
          skipped += 1
          continue
        }
        failed += 1
        const superseded = error instanceof TelemetryRefreshSupersededError
        if (superseded && !error.retryAfterMs) continue
        const now = Date.now()
        if (!superseded) preserveExpiry()
        // A rejected snapshot cannot replace the manual result. Its provider
        // deadline still applies if recordOutcome finds the same query under lock.
        const retryAfterMs = superseded
          ? error.retryAfterMs
          : await readPersistedRetryAfterMs(profile.id)
        await apiCredentialTelemetryBackoff
          .recordOutcome({
            profileId: profile.id,
            usageSucceeded: false,
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
            context,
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
    refreshed: ReadonlyMap<string, ScheduledObservation>,
  ): Promise<number> {
    let notified = 0

    for (const [profileId, observation] of refreshed) {
      try {
        const { context, snapshot, expiryOnly } = observation
        const profile = await currentObservation(profileId, observation)
        if (!profile) continue

        const signals = allowanceSignals(profile, snapshot, expiryOnly).filter(
          (signal) => signal.level !== API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
        )
        const signalContext = (signal: ApiCredentialAllowanceSignal) =>
          signal.kind === API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry
            ? `${context}:${signal.expiresAt}`
            : context
        const pending: ApiCredentialAllowanceSignal[] = []
        for (const signal of signals) {
          const previous = await apiCredentialAllowanceAlertState.getLevel(
            profileId,
            signal.id,
            signalContext(signal),
          )
          if (shouldNotifyAllowanceCrossing(signal.level, previous)) {
            pending.push(signal)
          } else if (previous !== undefined && previous !== signal.level) {
            // Recovery is independent of which other signals need delivery.
            await apiCredentialAllowanceAlertState.recordLevel({
              profileId,
              context: signalContext(signal),
              signalId: signal.id,
              nextLevel: signal.level,
            })
          }
        }
        if (!pending.length) continue
        const latest = await currentObservation(profileId, observation)
        if (!latest) continue
        const crossings = pending.filter(
          (signal) =>
            signal.kind !== API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry ||
            !isExpiryPaused(latest, signal),
        )
        if (!crossings.length) continue

        const levelLabel = crossings.some(
          (signal) => signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
        )
          ? t("apiCredentialProfiles:allowanceAlert.critical")
          : t("apiCredentialProfiles:allowanceAlert.low")
        const sent = await notifyTaskResult(
          {
            task: TASK_NOTIFICATION_TASKS.CredentialAllowance,
            status: TASK_NOTIFICATION_STATUSES.Success,
            title: t("apiCredentialProfiles:allowanceAlert.title", {
              profile: latest.name,
              level: levelLabel,
            }),
            message: crossings
              .map((signal) =>
                expiryOnly &&
                signal.kind === API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry
                  ? t(
                      "apiCredentialProfiles:allowanceAlert.lastConfirmedExpiry",
                      { date: new Date(signal.expiresAt).toLocaleString() },
                    )
                  : formatAlertLine(signal),
              )
              .join("\n"),
          },
          {
            isCurrent: async () => {
              const owner = await currentObservation(profileId, observation)
              return (
                !!owner &&
                owner.name === latest.name &&
                crossings.every(
                  (signal) =>
                    signal.kind !==
                      API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry ||
                    !isExpiryPaused(owner, signal),
                )
              )
            },
          },
        )

        if (!sent) continue
        notified += 1
        // A refresh during delivery can change just one of several signals.
        // Acknowledge each delivered condition that still describes this key.
        const current = await currentProfile(profileId, context)
        if (!current) continue
        const { snapshot: saved } = current
        const refreshedSignals =
          saved.lastSyncTime === snapshot.lastSyncTime
            ? undefined
            : allowanceSignals(current.profile, saved, !saved.source)
        for (const signal of crossings) {
          if (
            refreshedSignals &&
            // Missing financial data cannot establish recovery. A known
            // deadline can still change even when the usage request failed.
            (saved.source ||
              signal.kind === API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry) &&
            !refreshedSignals.some(
              (next) =>
                next.id === signal.id &&
                next.level === signal.level &&
                signalContext(next) === signalContext(signal),
            )
          )
            continue
          await apiCredentialAllowanceAlertState.recordLevel({
            profileId,
            context: signalContext(signal),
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

type SweepResult = {
  refreshed: number
  failed: number
  skipped: number
  notified: number
}
