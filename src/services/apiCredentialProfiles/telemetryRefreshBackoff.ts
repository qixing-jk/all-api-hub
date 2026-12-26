import { API_CREDENTIAL_PROFILES_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES,
  type ApiCredentialTelemetryAttempt,
} from "~/types/apiCredentialProfiles"
import { createLogger } from "~/utils/core/logger"

import { ScheduledProfileState } from "./storage/scheduledProfileState"
import { coerceRetryAfterMs } from "./telemetry/retryAfter"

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

const MINUTE_MS = 60_000

export type ApiCredentialTelemetryBackoffEntry = {
  profileId: string
  /** Consecutive refreshes where no usage mode returned usable data. */
  consecutiveFailures: number
  lastAttemptAt: number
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
    consecutiveFailures: entry.consecutiveFailures,
    lastAttemptAt: entry.lastAttemptAt,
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
 * Extracts the largest server-provided cooldown from a set of failed attempts.
 *
 * Only attempts that failed may carry a cooldown; the field is set at parse
 * time from a 429/503 `Retry-After` header rather than recovered from the
 * human-readable message.
 */
export function getRetryAfterDelayMs(
  attempts: ReadonlyArray<
    Pick<ApiCredentialTelemetryAttempt, "status" | "retryAfterMs">
  >,
): number | undefined {
  let largest: number | undefined

  for (const attempt of attempts) {
    if (attempt.status !== API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error)
      continue
    const delay = coerceRetryAfterMs(attempt.retryAfterMs)
    if (delay === undefined) continue
    if (largest === undefined || delay > largest) largest = delay
  }

  return largest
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
  lastAttemptAt: number | undefined
  retryAfterMs?: number
  now: number
}): boolean {
  if (params.lastAttemptAt === undefined) return true

  const intervalMs =
    getEffectiveRefreshIntervalMinutes(params.consecutiveFailures) * MINUTE_MS
  const serverCooldownMs = params.retryAfterMs ?? 0
  const waitMs = Math.max(intervalMs, serverCooldownMs)

  const elapsed = params.now - params.lastAttemptAt
  if (elapsed < 0) return true

  return elapsed >= waitMs
}

class ApiCredentialTelemetryBackoffService {
  private readonly state = new ScheduledProfileState(
    API_CREDENTIAL_PROFILES_STORAGE_KEYS.TELEMETRY_BACKOFF,
    coerceEntry,
  )

  /** Loads the stored entry for one profile, if any. */
  async getEntry(
    profileId: string,
  ): Promise<ApiCredentialTelemetryBackoffEntry | undefined> {
    return this.state.get(profileId)
  }

  /** Loads just the consecutive failure count for one profile. */
  async getConsecutiveFailures(profileId: string): Promise<number> {
    return (await this.getEntry(profileId))?.consecutiveFailures ?? 0
  }

  /**
   * Records the outcome of one refresh attempt.
   *
   * Any usable usage data resets the streak and clears the server cooldown; a
   * failure increments the streak and carries any 429 cooldown forward. The
   * attempt timestamp is always refreshed so the backoff window measures from
   * the last real attempt rather than from the last success.
   */
  async recordOutcome(params: {
    profileId: string
    usageSucceeded: boolean
    retryAfterMs?: number
    now?: number
  }): Promise<void> {
    const now = params.now ?? Date.now()

    const retryAfterMs = params.usageSucceeded ? undefined : params.retryAfterMs
    await this.state.update(params.profileId, (previous) => ({
      profileId: params.profileId,
      consecutiveFailures: params.usageSucceeded
        ? 0
        : (previous?.consecutiveFailures ?? 0) + 1,
      lastAttemptAt: now,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    }))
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
