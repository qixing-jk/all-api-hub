import { API_CREDENTIAL_PROFILES_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { createLogger } from "~/utils/core/logger"

import { readApiCredentialProfilesConfig } from "./storage/configReader"
import { ScheduledProfileState } from "./storage/scheduledProfileState"
import {
  coerceRetryAfterMs,
  getRetryAfterDelayMs,
} from "./telemetry/retryAfter"

export { getRetryAfterDelayMs } from "./telemetry/retryAfter"

const logger = createLogger("ApiCredentialTelemetryBackoff")

/**
 * Background telemetry refresh cadence.
 *
 * The shortest provider quota window is five hours, so a cadence at or above
 * that period can step over an entire window and miss a credential draining
 * (and resetting) inside it. Thirty minutes samples each window often enough
 * to catch a fast burn while keeping third-party request volume modest.
 */
export const TELEMETRY_REFRESH_INTERVAL_MINUTES = 30

/**
 * Upper bound on the failure backoff.
 *
 * A provider that cannot serve any supported usage shape is not going to start
 * answering on the next try, so the interval doubles per failure until it
 * reaches this ceiling rather than jumping straight to it.
 */
export const TELEMETRY_BACKOFF_MAX_INTERVAL_MINUTES = 6 * 60

/** Keep alert and retry records local to the same query without storing credentials twice. */
export async function scheduledContext(profile: ApiCredentialProfile) {
  const input = JSON.stringify([
    profile.id,
    profile.apiType,
    profile.baseUrl,
    profile.apiKey,
    profile.requestHeaders,
    profile.telemetryConfig,
  ])
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

const MINUTE_MS = 60_000

/** A saved server deadline remains authoritative even if another attempt finished later. */
export function hasSnapshotCooldown(
  profile: ApiCredentialProfile,
  now: number,
) {
  const saved = profile.telemetrySnapshot
  return (
    !!saved &&
    now >= saved.lastSyncTime &&
    now - saved.lastSyncTime < (getRetryAfterDelayMs(saved.attempts) ?? 0)
  )
}

export type ApiCredentialTelemetryBackoffEntry = {
  profileId: string
  context?: string
  /** Consecutive refreshes where no usage mode returned usable data. */
  consecutiveFailures: number
  lastAttemptAt: number
  /** A manual response can wait for the profile lock after it was observed. */
  manualCooldownRecordedAt?: number
  /** Normal cadence follows the alarm. Server cooldowns start at completion. */
  sweepStartedAt?: number
  /** Server-provided cooldown from the last 429/503, if any. */
  retryAfterMs?: number
}

/** Discard invalid cooldown records without losing other profiles. */
function coerceEntry(
  key: string,
  raw: unknown,
): ApiCredentialTelemetryBackoffEntry | null {
  if (!raw || typeof raw !== "object") return null
  const entry = raw as Record<string, unknown>
  if (
    typeof entry.profileId !== "string" ||
    entry.profileId !== key ||
    typeof entry.consecutiveFailures !== "number" ||
    !Number.isInteger(entry.consecutiveFailures) ||
    entry.consecutiveFailures < 0 ||
    typeof entry.lastAttemptAt !== "number" ||
    !Number.isFinite(entry.lastAttemptAt)
  ) {
    return null
  }
  const retryAfterMs = coerceRetryAfterMs(entry.retryAfterMs)
  return {
    profileId: entry.profileId,
    ...(typeof entry.context === "string" ? { context: entry.context } : {}),
    consecutiveFailures: entry.consecutiveFailures,
    lastAttemptAt: entry.lastAttemptAt,
    ...(typeof entry.manualCooldownRecordedAt === "number" &&
    Number.isFinite(entry.manualCooldownRecordedAt)
      ? { manualCooldownRecordedAt: entry.manualCooldownRecordedAt }
      : {}),
    ...(typeof entry.sweepStartedAt === "number" &&
    Number.isFinite(entry.sweepStartedAt)
      ? { sweepStartedAt: entry.sweepStartedAt }
      : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  }
}

/**
 * Resolves the cadence a profile should be refreshed on for its failure count.
 *
 * The interval doubles per consecutive failure and saturates at the ceiling, so
 * a genuinely unreadable provider degrades gradually instead of being punished
 * with the maximum cooldown on the first sign of trouble.
 */
export function getEffectiveRefreshIntervalMinutes(
  consecutiveFailures: number,
): number {
  if (!Number.isFinite(consecutiveFailures) || consecutiveFailures <= 0) {
    return TELEMETRY_REFRESH_INTERVAL_MINUTES
  }
  const failures = Math.floor(consecutiveFailures)
  // Guard the exponent so a large count cannot overflow into Infinity.
  const exponent = Math.min(failures, 16)
  const minutes = TELEMETRY_REFRESH_INTERVAL_MINUTES * 2 ** exponent
  return Math.min(minutes, TELEMETRY_BACKOFF_MAX_INTERVAL_MINUTES)
}

/**
 * Decides whether a profile is due for another refresh attempt.
 *
 * The alarm fires on a fixed global cadence; this gate spreads the actual
 * requests out so a backed-off profile is skipped on most firings instead of
 * being hammered. A server-provided cooldown always wins when longer than the
 * computed backoff. A last attempt in the future (clock moved backwards) is
 * treated as due rather than skipped forever.
 */
export function shouldAttemptRefresh(params: {
  consecutiveFailures: number
  sweepStartedAt?: number
  lastAttemptAt: number | undefined
  retryAfterMs?: number
  now: number
}): boolean {
  if (params.lastAttemptAt === undefined) return true

  const intervalMs =
    getEffectiveRefreshIntervalMinutes(params.consecutiveFailures) * MINUTE_MS
  const serverCooldownMs = params.retryAfterMs ?? 0
  const cadenceStart = params.sweepStartedAt ?? params.lastAttemptAt

  const elapsed = params.now - params.lastAttemptAt
  if (elapsed < 0) return true

  return elapsed >= serverCooldownMs && params.now - cadenceStart >= intervalMs
}

class ApiCredentialTelemetryBackoffService {
  private readonly state = new ScheduledProfileState(
    API_CREDENTIAL_PROFILES_STORAGE_KEYS.TELEMETRY_BACKOFF,
    coerceEntry,
  )

  /** Loads the stored entry for one profile, if any. */
  async getEntry(
    profileId: string,
    context?: string,
  ): Promise<ApiCredentialTelemetryBackoffEntry | undefined> {
    const entry = await this.state.get(profileId)
    return entry?.context === context ? entry : undefined
  }

  /** Loads just the consecutive failure count for one profile. */
  async getConsecutiveFailures(profileId: string): Promise<number> {
    return (await this.getEntry(profileId))?.consecutiveFailures ?? 0
  }

  /** A manual response may extend a provider deadline without changing alarm cadence or failures. */
  async recordManualCooldown(
    profile: ApiCredentialProfile,
    retryAfterMs: number,
    now: number,
  ) {
    await this.recordOutcome({
      profileId: profile.id,
      context: await scheduledContext(profile),
      usageSucceeded: undefined,
      retryAfterMs,
      now,
    })
  }

  /**
   * Records the outcome of one refresh attempt.
   *
   * Usable data resets the streak, but a failed sibling read may still
   * require a server cooldown. The
   * attempt timestamp is always refreshed so the backoff window measures from
   * the last real attempt rather than from the last success.
   */
  async recordOutcome(params: {
    profileId: string
    context?: string
    sweepStartedAt?: number
    /** Undefined for a provider deadline from a manual check. */
    usageSucceeded: boolean | undefined
    retryAfterMs?: number
    now?: number
  }): Promise<void> {
    const now = params.now ?? Date.now()

    const delay = coerceRetryAfterMs(params.retryAfterMs)
    await this.state.update(
      params.profileId,
      (previous) => {
        const prior =
          previous?.context === params.context ? previous : undefined
        // A success can only clear deadlines that predate its own sweep.
        const overlaps =
          prior &&
          params.sweepStartedAt !== undefined &&
          (prior.manualCooldownRecordedAt ?? prior.lastAttemptAt) >=
            params.sweepStartedAt
        const remaining =
          (!params.usageSucceeded || overlaps) && prior?.retryAfterMs
            ? prior.lastAttemptAt + prior.retryAfterMs - now
            : 0
        const retryAfterMs = Math.max(delay ?? 0, remaining)
        if (params.usageSucceeded === undefined) {
          return {
            profileId: params.profileId,
            context: params.context,
            consecutiveFailures: prior?.consecutiveFailures ?? 0,
            sweepStartedAt: prior?.sweepStartedAt ?? prior?.lastAttemptAt ?? 0,
            lastAttemptAt: now,
            manualCooldownRecordedAt: Date.now(),
            retryAfterMs,
          }
        }
        return {
          profileId: params.profileId,
          ...(params.context ? { context: params.context } : {}),
          consecutiveFailures: params.usageSucceeded
            ? 0
            : (prior?.consecutiveFailures ?? 0) + 1,
          lastAttemptAt: now,
          ...(params.usageSucceeded && params.sweepStartedAt !== undefined
            ? { sweepStartedAt: params.sweepStartedAt }
            : {}),
          ...(retryAfterMs > 0 ? { retryAfterMs } : {}),
        }
      },
      params.context
        ? async () => {
            // The query can change while a completed refresh waits for the profile lock.
            const { profiles } = await readApiCredentialProfilesConfig()
            const current = profiles.find(
              (profile) => profile.id === params.profileId,
            )
            return (
              !!current && (await scheduledContext(current)) === params.context
            )
          }
        : undefined,
    )
  }

  /**
   * Removes entries for profiles that no longer exist.
   *
   * An unreadable profile store skips pruning rather than deleting every entry.
   */
  async pruneDeletedProfiles(
    listProfileIds: () => Promise<string[]>,
  ): Promise<{ removed: number }> {
    let liveIds: Set<string>
    try {
      liveIds = new Set(await listProfileIds())
    } catch (error) {
      logger.warn("Skipping telemetry backoff prune; profiles unreadable", {
        error,
      })
      return { removed: 0 }
    }

    return this.state.prune(liveIds)
  }
}

export const apiCredentialTelemetryBackoff =
  new ApiCredentialTelemetryBackoffService()
