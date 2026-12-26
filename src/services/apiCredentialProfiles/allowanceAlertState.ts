import {
  API_CREDENTIAL_ALLOWANCE_LEVELS,
  type ApiCredentialAllowanceLevel,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import { API_CREDENTIAL_PROFILES_STORAGE_KEYS } from "~/services/core/storageKeys"
import { createLogger } from "~/utils/core/logger"

import { ScheduledProfileState } from "./storage/scheduledProfileState"

const logger = createLogger("ApiCredentialAllowanceAlertState")

/**
 * Persisted "already notified" state for credential allowance alerts.
 *
 * One entry per profile and signal so a crossing
 * into low/critical notifies once, and recovery resets the baseline so the
 * next drop notifies again.
 */
export type ApiCredentialAllowanceAlertEntry = {
  /** Profile id the entry belongs to. */
  profileId: string
  context?: string
  /** Signal id the stored level was observed on. */
  signalId: string
  /** Level that was last notified. `normal` means "recovered, ready to re-fire". */
  level: ApiCredentialAllowanceLevel
  notifiedAt: number
}

/** Accept only levels recorded for the matching profile and signal. */
function coerceEntry(
  key: string,
  raw: unknown,
): ApiCredentialAllowanceAlertEntry | null {
  if (!raw || typeof raw !== "object") return null
  const entry = raw as Record<string, unknown>
  if (
    typeof entry.profileId !== "string" ||
    typeof entry.signalId !== "string" ||
    typeof entry.notifiedAt !== "number"
  ) {
    return null
  }
  const level = entry.level
  if (
    level !== API_CREDENTIAL_ALLOWANCE_LEVELS.Critical &&
    level !== API_CREDENTIAL_ALLOWANCE_LEVELS.Low &&
    level !== API_CREDENTIAL_ALLOWANCE_LEVELS.Normal
  ) {
    return null
  }
  // The stored key is the source of truth for identity; drop mismatches.
  if (key !== `${entry.profileId}:${entry.signalId}`) return null
  return {
    profileId: entry.profileId,
    ...(typeof entry.context === "string" ? { context: entry.context } : {}),
    signalId: entry.signalId,
    level,
    notifiedAt: entry.notifiedAt,
  }
}

/**
 * Ranks levels by severity for transition checks. `unknown` is deliberately
 * absent: an unreadable signal must never overwrite a stored low/critical,
 * or one failed fetch would silence the next real crossing.
 */
const LEVEL_SEVERITY: Record<
  Exclude<
    ApiCredentialAllowanceLevel,
    typeof API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown
  >,
  number
> = {
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Normal]: 0,
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Low]: 1,
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Critical]: 2,
}

/**
 * Decides whether a newly observed level warrants a notification, given the
 * previously notified level.
 *
 * Fires when the new level is strictly worse than the stored one (including
 * when nothing was stored yet); treats `unknown` as "no news", leaving the
 * stored level untouched; treats recovery to normal as a silent reset.
 */
export function shouldNotifyAllowanceCrossing(
  currentLevel: ApiCredentialAllowanceLevel,
  previousLevel: ApiCredentialAllowanceLevel | undefined,
): boolean {
  if (currentLevel === API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown) return false
  if (currentLevel === API_CREDENTIAL_ALLOWANCE_LEVELS.Normal) return false
  if (previousLevel === undefined) return true
  if (previousLevel === API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown) return true
  return LEVEL_SEVERITY[currentLevel] > LEVEL_SEVERITY[previousLevel]
}

class ApiCredentialAllowanceAlertStateService {
  private readonly state = new ScheduledProfileState(
    API_CREDENTIAL_PROFILES_STORAGE_KEYS.ALLOWANCE_ALERT_STATE,
    coerceEntry,
  )

  /** Loads the stored level for one profile's signal, if any. */
  async getLevel(
    profileId: string,
    signalId: string,
    context?: string,
  ): Promise<ApiCredentialAllowanceLevel | undefined> {
    const entry = await this.state.get(`${profileId}:${signalId}`)
    return entry?.context === context ? entry?.level : undefined
  }

  /**
   * Records the outcome of one evaluation for a profile's signal.
   *
   * `nextLevel === undefined` means the signal produced nothing usable
   * (no signal, or unknown level): the stored entry is left as-is.
   */
  async recordLevel(params: {
    profileId: string
    signalId: string
    context?: string
    nextLevel: ApiCredentialAllowanceLevel | undefined
    now?: number
  }): Promise<void> {
    if (params.nextLevel === undefined) return
    if (params.nextLevel === API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown) return
    const level = params.nextLevel
    const notifiedAt = params.now ?? Date.now()

    await this.state.update(`${params.profileId}:${params.signalId}`, () => ({
      profileId: params.profileId,
      ...(params.context ? { context: params.context } : {}),
      signalId: params.signalId,
      level,
      notifiedAt,
    }))
  }

  /**
   * Removes entries for profiles that no longer exist.
   *
   * Liveness is read with `listProfileIdsOrThrow`, which propagates read
   * failures: an unreadable profile store must skip pruning rather than
   * delete every entry.
   */
  async pruneDeletedProfiles(
    listProfileIds: () => Promise<string[]>,
  ): Promise<{ removed: number }> {
    let liveIds: Set<string>
    try {
      liveIds = new Set(await listProfileIds())
    } catch (error) {
      logger.warn("Skipping allowance alert prune; profiles unreadable", {
        error,
      })
      return { removed: 0 }
    }

    return this.state.prune(liveIds)
  }
}

export const apiCredentialAllowanceAlertState =
  new ApiCredentialAllowanceAlertStateService()
