import {
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import { coerceApiCredentialTelemetryConfig } from "~/services/apiCredentialProfiles/storage/configCodec"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import {
  getTelemetryAdapter,
  queryModels,
  runUsageAdapter,
  sourceForMode,
  type AdapterSuccess,
} from "~/services/apiCredentialProfiles/telemetry/adapters"
import {
  attemptFromError,
  createAttempt,
  prepareTelemetrySecrets,
} from "~/services/apiCredentialProfiles/telemetry/attempts"
import {
  ScheduledTelemetryDeferredError,
  TelemetryRefreshSupersededError,
} from "~/services/apiCredentialProfiles/telemetry/contracts"
import {
  hasTelemetryUsageData,
  resolveTelemetryModes,
} from "~/services/apiCredentialProfiles/telemetry/modePlanner"
import { getRetryAfterDelayMs } from "~/services/apiCredentialProfiles/telemetry/retryAfter"
import { buildTelemetrySnapshot } from "~/services/apiCredentialProfiles/telemetry/snapshotBuilder"
import {
  apiCredentialTelemetryBackoff,
  hasSnapshotCooldown,
  scheduledContext,
} from "~/services/apiCredentialProfiles/telemetryRefreshBackoff"
import type {
  ApiCredentialProfile,
  ApiCredentialTelemetryAttempt,
  ApiCredentialTelemetrySnapshot,
} from "~/types/apiCredentialProfiles"
import {
  API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES,
  API_CREDENTIAL_TELEMETRY_MODES,
} from "~/types/apiCredentialProfiles"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("CredentialTelemetry")

/**
 * Refreshes and persists telemetry for one API credential profile.
 */
export async function refreshApiCredentialProfileTelemetry(
  profileId: string,
  expected?: ApiCredentialProfile,
  trigger: "manual" | "scheduled" = "manual",
): Promise<ApiCredentialTelemetrySnapshot> {
  const admit = () =>
    apiCredentialProfilesStorage.beginTelemetryRefresh(profileId, expected)
  const locks = globalThis.navigator?.locks
  if (!locks?.request) {
    // The storage fallback only serializes writes in one context. An alarm
    // must not overwrite a replacement or deletion saved by the options page.
    if (trigger === "scheduled") throw new ScheduledTelemetryDeferredError()
    return refreshAdmittedProfile(await admit(), trigger)
  }

  // Manual checks can still supersede each other. An alarm must yield to them,
  // and holds the exclusive lock only during admission, never over the network.
  const name = `all-api-hub:credential-refresh:${profileId}`
  if (trigger === "manual")
    return locks.request(name, { mode: "shared" }, async () =>
      refreshAdmittedProfile(await admit(), trigger),
    )
  const profile = await locks.request(
    name,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new ScheduledTelemetryDeferredError()
      // A manual check may have completed since the sweep listed this row.
      const current = await admit()
      const entry = await apiCredentialTelemetryBackoff.getEntry(
        profileId,
        await scheduledContext(current),
      )
      const now = Date.now()
      if (
        hasSnapshotCooldown(current, now) ||
        (entry?.retryAfterMs &&
          now >= entry.lastAttemptAt &&
          now - entry.lastAttemptAt < entry.retryAfterMs)
      )
        throw new ScheduledTelemetryDeferredError()
      return current
    },
  )
  return refreshAdmittedProfile(profile, trigger)
}

/** Query one admitted generation and commit only if it is still current. */
async function refreshAdmittedProfile(
  profile: ApiCredentialProfile,
  trigger: "manual" | "scheduled",
) {
  const config = coerceApiCredentialTelemetryConfig(profile.telemetryConfig, {
    baseUrl: profile.baseUrl,
  })
  const secrets = prepareTelemetrySecrets([
    profile.apiKey,
    ...Object.values(profile.requestHeaders ?? {}),
    config.customEndpoint?.bearerToken,
  ])
  const modes = resolveTelemetryModes(profile, config)
  const attempts: ApiCredentialTelemetryAttempt[] = []
  // A user can disable the query during admission, model discovery, or a probe.
  const assertCurrent = async () => {
    const current = await apiCredentialProfilesStorage.getProfileById(
      profile.id,
    )
    if (
      current?.telemetryRefreshGeneration !== profile.telemetryRefreshGeneration
    )
      throw new TelemetryRefreshSupersededError(getRetryAfterDelayMs(attempts))
  }
  if (trigger === "scheduled") await assertCurrent()
  const models =
    config.mode !== API_CREDENTIAL_TELEMETRY_MODES.Disabled
      ? await queryModels(profile, attempts)
      : undefined
  let usageResult: AdapterSuccess | null = null

  for (const mode of modes) {
    if (trigger === "scheduled") {
      if (getRetryAfterDelayMs(attempts)) break
      await assertCurrent()
    }
    try {
      const result = await runUsageAdapter(
        profile,
        mode,
        config,
        trigger === "scheduled" ? assertCurrent : undefined,
      )
      if (hasTelemetryUsageData(result.data)) {
        usageResult = result
        attempts.push(...(result.attempts ?? []))
        attempts.push(
          createAttempt(
            result.source,
            result.endpoint,
            API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Success,
            "Fetched usage",
            secrets,
          ),
        )
        break
      }

      attempts.push(
        createAttempt(
          result.source,
          result.endpoint,
          API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Unsupported,
          "No usage fields returned",
          secrets,
        ),
      )
    } catch (error) {
      if (error instanceof TelemetryRefreshSupersededError) throw error
      const endpoint =
        mode === API_CREDENTIAL_TELEMETRY_MODES.CustomReadOnlyEndpoint
          ? config.customEndpoint?.endpoint || "custom"
          : getTelemetryAdapter(mode).defaultEndpoint
      attempts.push(
        attemptFromError(sourceForMode(mode), endpoint, error, secrets),
      )
    }
  }

  const snapshot = buildTelemetrySnapshot({
    now: Date.now(),
    attempts,
    models,
    usageResult,
    context: {
      profileId: profile.id,
      baseUrl: usageResult?.reportingAuthority ?? profile.baseUrl,
      observedAt: Date.now(),
    },
  })

  const accepted = await apiCredentialProfilesStorage.updateTelemetrySnapshot(
    profile.id,
    snapshot,
    profile,
    usageResult?.data.balanceCoverage === FINANCIAL_COVERAGE.Complete
      ? FINANCIAL_ENUMERATION.Complete
      : FINANCIAL_ENUMERATION.Partial,
  )
  const delay = getRetryAfterDelayMs(attempts)
  if (trigger === "manual" && delay) {
    // A superseded result has no saved snapshot to recover the deadline from.
    const maxAttempts = accepted.accepted ? 1 : 2
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await apiCredentialTelemetryBackoff.recordManualCooldown(
          profile,
          delay,
          snapshot.lastSyncTime,
        )
        break
      } catch {
        logger.warn("Could not save manual telemetry cooldown", {
          attempt,
          maxAttempts,
        })
      }
    }
  }
  if (!accepted.accepted) throw new TelemetryRefreshSupersededError(delay)
  if (!accepted.profile.telemetrySnapshot)
    throw new Error("Telemetry context changed before acceptance")
  return accepted.profile.telemetrySnapshot
}
