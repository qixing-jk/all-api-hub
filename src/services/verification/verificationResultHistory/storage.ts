import { Storage } from "@plasmohq/storage"

import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import {
  listApiCredentialProfileIdsOrThrow,
  readApiCredentialProfilesConfig,
} from "~/services/apiCredentialProfiles/storage/configReader"
import {
  API_VERIFICATION_HISTORY_STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import type { ApiVerificationProbeId } from "~/services/verification/aiApiVerification/types"
import {
  cloneConfig,
  cloneSummaries,
  coerceContextSummary,
  coerceDrawingSummary,
  coerceHistorySummary,
  coerceNeedleSummary,
  coerceTrustedConfig,
  createDefaultConfig,
  sanitizeConfig,
} from "~/services/verification/verificationResultHistory/codec"
import {
  applyOwnerReconcile,
  applyVerificationRetention,
  ORPHAN_SWEEP_INTERVAL_MS,
} from "~/services/verification/verificationResultHistory/retention"
import {
  compatibleModelSummary,
  selectLatestProfileVerificationSummaries,
  selectLatestVerificationSummaries,
  selectLatestVerificationSummary,
} from "~/services/verification/verificationResultHistory/selectors"
import {
  API_VERIFICATION_HISTORY_TARGET_KINDS,
  type ApiVerificationHistoryConfig,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
  type ContextCapacitySummary,
  type DrawingVerificationSummary,
  type NeedleSummary,
} from "~/services/verification/verificationResultHistory/types"
import {
  deriveVerificationHistoryStatus,
  serializeVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory/utils"
import { onStorageChanged } from "~/utils/browser/storage"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("VerificationResultHistoryStorage")

/** Owners whose persisted verification results should be rewritten or dropped. */
export type VerificationOwnerReconcileInput = {
  removeProfileIds?: Iterable<string>
  removeAccountIds?: Iterable<string>
  remapProfileIds?: ReadonlyMap<string, string>
}

/**
 * Subscribe to local-storage writes affecting persisted verification summaries.
 */
export function subscribeToVerificationResultHistoryChanges(
  callback: () => void,
): () => void {
  const listener = (
    changes: Record<string, browser.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== "local") return
    if (
      !changes[
        API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY
      ]
    ) {
      return
    }

    callback()
  }

  return onStorageChanged(listener)
}

type RawConfigRead = {
  config: ApiVerificationHistoryConfig
  /**
   * True when the stored payload needed sanitizing, which means reads still pay
   * the boundary check until the upgraded payload is written back once.
   */
  needsPersist: boolean
}

/** In-memory results for one dialog target since its last settings reset. */
export type VerificationHistoryDraft = {
  replace: boolean
  unsaved?: ApiVerificationHistorySummary
  /** Clear revision seen before a failed merge, used to reject pre-clear rows. */
  failedBaseClearRevision?: number
  /** Write revisions seen before a failed merge, keyed by probe id. */
  failedBaseWriteRevisions?: Record<string, number>
  /** A save can finish housekeeping after a later write or clear commits. */
  committed?: ApiVerificationHistorySummary
}

type ProbeWrite =
  | { replace: true; draft?: VerificationHistoryDraft }
  | { mergeInOrder: ApiVerificationProbeId[]; draft?: VerificationHistoryDraft }

/** A committed save or clear consumes the draft before the lock is released. */
function commitDraft(
  draft?: VerificationHistoryDraft,
  summary?: ApiVerificationHistorySummary,
) {
  if (!draft) return
  draft.replace = false
  delete draft.unsaved
  delete draft.failedBaseClearRevision
  delete draft.failedBaseWriteRevisions
  draft.committed = summary
}

/** Use the latest result per probe, ordered by the current test list. */
function mergeProbeRows(
  saved: ApiVerificationHistorySummary | null | undefined,
  fresh: ApiVerificationHistorySummary,
  order: ApiVerificationProbeId[],
  preserved?: ApiVerificationHistorySummary | null,
  preservedWins?: ReadonlySet<ApiVerificationProbeId>,
) {
  const compatible = (summary?: ApiVerificationHistorySummary | null) =>
    summary?.apiType === fresh.apiType && summary.targetKey === fresh.targetKey
  const byId = new Map(
    compatible(saved) && saved
      ? saved.probes.map((probe) => [
          probe.id,
          // Keep a legacy probe's original fallback time when the merge
          // advances the parent timestamp to the fresh probe's time.
          probe.verifiedAt === undefined
            ? { ...probe, verifiedAt: saved.verifiedAt }
            : probe,
        ])
      : [],
  )
  // Keep unsaved siblings that the current stored summary did not replace.
  // When both contain a probe, the current stored row is newer than the failed
  // draft and remains authoritative.
  if (compatible(preserved)) {
    for (const probe of preserved?.probes ?? []) {
      if (preservedWins?.has(probe.id) || !byId.has(probe.id))
        byId.set(probe.id, probe)
    }
  }
  // The probe completing in this write is newest and must replace either base.
  for (const probe of fresh.probes) byId.set(probe.id, probe)
  const probes = order.flatMap((id) => byId.get(id) ?? [])
  return { ...fresh, probes, status: deriveVerificationHistoryStatus(probes) }
}

class VerificationResultHistoryStorageService {
  private storage: Storage

  /**
   * Whether this instance is currently inside the store lock. Read paths skip the
   * migration write when set, because the lock is not reentrant.
   */
  private storeLockHeld = false

  constructor() {
    this.storage = new Storage({ area: "local" })
  }

  private async withStorageWriteLock<T>(work: () => Promise<T>): Promise<T> {
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.API_VERIFICATION_HISTORY,
      work,
    )
  }

  private async readRawConfig(): Promise<RawConfigRead> {
    const raw = await this.storage.get(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    )
    if (!raw || typeof raw !== "object") {
      return { config: createDefaultConfig(), needsPersist: false }
    }

    const value = raw as Record<string, unknown>
    const trusted = coerceTrustedConfig(value)
    return trusted
      ? { config: trusted, needsPersist: false }
      : { config: sanitizeConfig(value), needsPersist: true }
  }

  private async saveConfig(next: ApiVerificationHistoryConfig): Promise<void> {
    await this.storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      next,
    )
  }

  /**
   * Run one read-modify-write cycle under the store lock.
   *
   * Callers describe how the next config derives from the current one; the write
   * only happens when the mutation reports a change, or when the stored payload
   * still needs upgrading to the current schema version.
   *
   * This is the only method that takes the store lock, and the lock is not
   * reentrant: never call a public read method from `mutation`.
   */
  private async mutateConfig<T>(
    mutation: (config: ApiVerificationHistoryConfig) => {
      result: T
      next: ApiVerificationHistoryConfig
      changed: boolean
    },
    options: {
      validateOwner?: () => Promise<void>
      retryRead?: boolean
      onCommit?: () => void
      onFailure?: () => void
    } = {},
  ): Promise<T> {
    return this.withStorageWriteLock(async () => {
      this.storeLockHeld = true
      try {
        // Retry only a recovery read while retaining our place in the lock.
        const { config, needsPersist } = await (options.retryRead
          ? this.readRawConfig().catch(() => this.readRawConfig())
          : this.readRawConfig())
        if (options.validateOwner) await options.validateOwner()
        const { result, next, changed } = mutation(cloneConfig(config))
        if (changed || needsPersist) {
          await this.saveConfig(next)
        }
        // Settle the draft before the next queued write or clear takes the lock.
        options.onCommit?.()
        return result
      } catch (error) {
        options.onFailure?.()
        throw error
      } finally {
        this.storeLockHeld = false
      }
    })
  }

  /**
   * Read the config for a read-only caller, upgrading legacy payloads once.
   *
   * Must not be called while the store lock is held; the migration write needs
   * the same non-reentrant lock.
   */
  private async readConfigForRead(): Promise<ApiVerificationHistoryConfig> {
    const { config, needsPersist } = await this.readRawConfig()
    if (needsPersist && !this.storeLockHeld) {
      await this.persistReadMigration()
    }
    return config
  }

  /**
   * Write the sanitized payload back so later reads take the trusted path.
   *
   * Mirrors `AccountConfigStore.persistReadMigration`: re-read inside the lock so
   * a concurrent write cannot be reverted by a stale snapshot.
   */
  private async persistReadMigration(): Promise<void> {
    try {
      await this.mutateConfig((config) => ({
        result: undefined,
        next: config,
        changed: false,
      }))
    } catch (error) {
      logger.error("Failed to persist verification history migration", error)
    }
  }

  async listSummaries(): Promise<ApiVerificationHistorySummary[]> {
    const config = await this.readConfigForRead()
    return cloneSummaries(config.summaries)
  }

  async getLatestSummary(
    target: ApiVerificationHistoryTarget,
  ): Promise<ApiVerificationHistorySummary | null> {
    const targetKey = serializeVerificationHistoryTarget(target)

    const { summaries } = await this.readConfigForRead()
    return selectLatestVerificationSummary(summaries, targetKey)
  }

  async getLatestSummaries(
    targets: ApiVerificationHistoryTarget[],
  ): Promise<Record<string, ApiVerificationHistorySummary>> {
    const targetKeys = new Set(
      targets.map((target) => serializeVerificationHistoryTarget(target)),
    )

    if (targetKeys.size === 0) return {}
    const summaries = await this.listSummaries()

    return selectLatestVerificationSummaries(summaries, targetKeys)
  }

  /**
   * Returns the newest profile- or profile-model-scoped API verification for
   * each requested profile, keyed by the profile target used by list views.
   */
  async getLatestProfileSummaries(
    profileIds: string[],
  ): Promise<Record<string, ApiVerificationHistorySummary>> {
    const profileKeyById = new Map(
      profileIds.flatMap((profileId) => {
        const normalizedProfileId = profileId.trim()
        return normalizedProfileId
          ? [
              [
                normalizedProfileId,
                serializeVerificationHistoryTarget({
                  kind: API_VERIFICATION_HISTORY_TARGET_KINDS.Profile,
                  profileId: normalizedProfileId,
                }),
              ],
            ]
          : []
      }),
    )

    if (profileKeyById.size === 0) return {}
    const summaries = await this.listSummaries()

    return selectLatestProfileVerificationSummaries(summaries, profileKeyById)
  }

  /**
   * Store the latest result for each given target in a single write.
   *
   * Batching matters: one batch of N results costs one read, one clone and one
   * write, where N separate `upsertLatestSummary` calls would rewrite the whole
   * store N times.
   * @returns The stored summaries, newest write first.
   */
  async upsertLatestSummaries(
    summaries: ApiVerificationHistorySummary[],
  ): Promise<ApiVerificationHistorySummary[]> {
    return this.storeSummaries(summaries)
  }

  /**
   * Reserve the write as soon as a probe finishes. Under the same lock as
   * deletion, merge only surviving rows and unsaved results in probe order.
   */
  async recoverLatestSummary(
    summary: ApiVerificationHistorySummary,
    write: ProbeWrite,
  ) {
    const [stored] = await this.storeSummaries([summary], undefined, write)
    return stored ?? null
  }

  private async storeSummaries(
    summaries: ApiVerificationHistorySummary[],
    validateOwner?: () => Promise<void>,
    write?: ProbeWrite,
  ) {
    const incoming = summaries
      .map((summary) => coerceHistorySummary(summary))
      .filter(
        (summary): summary is ApiVerificationHistorySummary => summary !== null,
      )
    if (incoming.length === 0) return []

    const now = Date.now()
    // Keep the newest result for each target, with last-entry precedence on ties.
    const batchNewestFirst: ApiVerificationHistorySummary[] = []
    const batchByKey = new Map<string, ApiVerificationHistorySummary>()
    for (const summary of incoming) {
      const previous = batchByKey.get(summary.targetKey)
      if (!previous || summary.verifiedAt >= previous.verifiedAt) {
        batchByKey.delete(summary.targetKey)
        batchByKey.set(summary.targetKey, summary)
      }
    }
    batchNewestFirst.push(...Array.from(batchByKey.values()).reverse())
    const batchKeys = new Set(batchByKey.keys())

    const draft = write?.draft
    const probeOrder =
      write && "mergeInOrder" in write ? write.mergeInOrder : undefined
    const fresh = batchNewestFirst[0]!
    let failedBaseClearRevision: number | undefined
    let failedBaseWriteRevisions: Record<string, number> | undefined
    const { sweepDue, stored } = await this.mutateConfig(
      (config) => {
        failedBaseClearRevision = config.clearRevisions[fresh.targetKey] ?? 0
        if (probeOrder) {
          const clearedAt = config.clearedAtByTarget?.[fresh.targetKey]
          // A failed storage read left the draft's clear revision unknown.
          // Use the durable clear time to distinguish an earlier clear from one
          // that happened after the unsaved probe completed.
          if (
            draft?.unsaved &&
            draft.failedBaseClearRevision === undefined &&
            clearedAt !== undefined &&
            draft.unsaved.verifiedAt <= clearedAt
          ) {
            delete draft.unsaved
            delete draft.failedBaseWriteRevisions
            draft.replace = false
          }
          if (clearedAt !== undefined && fresh.verifiedAt < clearedAt) {
            batchNewestFirst.splice(0)
            batchKeys.delete(fresh.targetKey)
          }
        }
        if (!probeOrder) {
          // A buffered batch can flush after a newer individual verification.
          // Preserve last-entry precedence only for equal verification times.
          for (
            let index = batchNewestFirst.length - 1;
            index >= 0;
            index -= 1
          ) {
            const summary = batchNewestFirst[index]!
            const clearedAt = config.clearedAtByTarget?.[summary.targetKey]
            const current = selectLatestVerificationSummary(
              config.summaries,
              summary.targetKey,
            )
            if (
              (clearedAt !== undefined && summary.verifiedAt <= clearedAt) ||
              (current && current.verifiedAt > summary.verifiedAt)
            ) {
              batchNewestFirst.splice(index, 1)
              batchKeys.delete(summary.targetKey)
            }
          }
        }
        if (batchNewestFirst.length === 0) {
          return {
            result: {
              sweepDue:
                now - config.lastOrphanSweepAt >= ORPHAN_SWEEP_INTERVAL_MS,
              stored: [],
            },
            next: config,
            changed: false,
          }
        }
        if (probeOrder) {
          const current = compatibleModelSummary(
            selectLatestVerificationSummary(config.summaries, fresh.targetKey),
          )
          const clearRevision = config.clearRevisions[fresh.targetKey] ?? 0
          // A failed merge can retain rows from a previous summary in memory.
          // Only an actual clear invalidates those rows. Ordinary sibling writes
          // may have a newer timestamp and must still merge with the draft.
          if (
            draft?.failedBaseClearRevision !== undefined &&
            clearRevision > draft.failedBaseClearRevision
          ) {
            delete draft.unsaved
            delete draft.failedBaseClearRevision
            draft.replace = false
          }
          const currentWriteRevisions =
            config.writeRevisions[fresh.targetKey] ?? {}
          const draftWriteRevisions = draft?.failedBaseWriteRevisions
          const failedDraft = draft?.unsaved
          if (
            draft?.replace &&
            draft.failedBaseClearRevision === undefined &&
            current &&
            draft.unsaved &&
            current.verifiedAt > draft.unsaved.verifiedAt
          ) {
            // A read failure hid a newer concurrent writer. Preserve it instead
            // of letting a replacement based on the unknown snapshot erase it.
            draft.replace = false
          }
          const saved = draft?.replace ? null : current
          const preservedWins = new Set<ApiVerificationProbeId>()
          for (const probe of failedDraft?.probes ?? []) {
            const failedRevision = draftWriteRevisions?.[probe.id]
            const currentRevision = currentWriteRevisions[probe.id] ?? 0
            const currentProbe = current?.probes.find(
              (currentRow) => currentRow.id === probe.id,
            )
            const draftWins =
              failedRevision === undefined
                ? !currentProbe ||
                  (currentProbe.verifiedAt ?? current?.verifiedAt ?? 0) <=
                    (probe.verifiedAt ?? failedDraft!.verifiedAt)
                : currentRevision <= failedRevision
            if (draftWins) {
              preservedWins.add(probe.id)
            }
          }
          failedBaseClearRevision = clearRevision
          failedBaseWriteRevisions = currentWriteRevisions
          batchNewestFirst[0] = mergeProbeRows(
            saved,
            fresh,
            probeOrder,
            draft?.unsaved,
            preservedWins,
          )
        }
        const merged = [
          ...batchNewestFirst,
          ...config.summaries.filter(
            (summary) => !batchKeys.has(summary.targetKey),
          ),
        ]
        const retention = applyVerificationRetention(merged, { now })
        const writeRevisions = { ...config.writeRevisions }
        const tracked = probeOrder ? [fresh] : batchNewestFirst
        for (const summary of tracked) {
          const revisions = { ...(writeRevisions[summary.targetKey] ?? {}) }
          for (const probe of summary.probes) {
            revisions[probe.id] = (revisions[probe.id] ?? 0) + 1
          }
          writeRevisions[summary.targetKey] = revisions
        }

        return {
          result: {
            sweepDue:
              now - config.lastOrphanSweepAt >= ORPHAN_SWEEP_INTERVAL_MS,
            stored: retention.summaries.filter((summary) =>
              batchKeys.has(summary.targetKey),
            ),
          },
          next: {
            ...config,
            summaries: retention.summaries,
            writeRevisions,
            lastUpdated: now,
          },
          changed: true,
        }
      },
      {
        validateOwner,
        retryRead: Boolean(probeOrder),
        onCommit: () => commitDraft(draft, batchNewestFirst[0]),
        onFailure: () => {
          if (!draft) return
          if (probeOrder) draft.unsaved = batchNewestFirst[0]
          else draft.unsaved = fresh
          // The revisions describe this failed snapshot. An unread write
          // replaces the snapshot, so earlier revisions no longer apply.
          if (failedBaseClearRevision !== undefined) {
            draft.failedBaseClearRevision = failedBaseClearRevision
          } else {
            delete draft.failedBaseClearRevision
          }
          if (probeOrder && failedBaseWriteRevisions !== undefined) {
            const baseWriteRevisions = failedBaseWriteRevisions
            draft.failedBaseWriteRevisions = Object.fromEntries(
              (batchNewestFirst[0]?.probes ?? []).map((probe) => [
                probe.id,
                baseWriteRevisions[probe.id] ?? 0,
              ]),
            )
          } else {
            delete draft.failedBaseWriteRevisions
          }
          if (!probeOrder) draft.replace = true
        },
      },
    )

    if (sweepDue) {
      try {
        await this.sweepOrphansInternal(now)
      } catch (error) {
        // The summary write already committed. Cleanup is best effort and must
        // not make callers discard the committed result or keep stale UI state.
        logger.error("Failed to sweep verification history after commit", {
          error,
        })
      }
    }

    return stored
  }

  async upsertLatestSummary(
    summary: ApiVerificationHistorySummary,
    expectedProfile?: { apiKey: string; baseUrl: string },
  ): Promise<ApiVerificationHistorySummary | null> {
    const nextSummary = coerceHistorySummary(summary)
    if (!nextSummary) {
      throw new Error("Invalid verification history summary")
    }

    // A delayed page save can arrive after an edit already invalidated this
    // profile's history. Check ownership under the same lock as reconciliation.
    const validateOwner =
      expectedProfile &&
      (async () => {
        const { target, apiType } = nextSummary
        const { profiles } = await readApiCredentialProfilesConfig()
        if (
          !("profileId" in target) ||
          !profiles.some(
            (profile) =>
              profile.id === target.profileId &&
              profile.apiType === apiType &&
              profile.apiKey === expectedProfile.apiKey &&
              profile.baseUrl === expectedProfile.baseUrl &&
              // Page probes run without the library's credential-level overrides.
              Object.keys(profile.requestHeaders ?? {}).length === 0,
          )
        )
          throw new Error("Credential changed")
      })
    const [stored] = await this.storeSummaries([nextSummary], validateOwner)
    return stored ?? null
  }

  async getDrawingSummary(
    target: ApiVerificationHistoryTarget,
  ): Promise<DrawingVerificationSummary | null> {
    const config = await this.readConfigForRead()
    const key = serializeVerificationHistoryTarget(target)
    const summary = config.drawingSummaries?.find(
      (item) => item.targetKey === key,
    )
    if (summary) return structuredClone(summary)

    if (target.kind === API_VERIFICATION_HISTORY_TARGET_KINDS.Profile) {
      const match = config.drawingSummaries
        ?.filter(
          (item) =>
            item.target.kind ===
              API_VERIFICATION_HISTORY_TARGET_KINDS.ProfileModel &&
            item.target.profileId === target.profileId,
        )
        .sort((a, b) => b.verifiedAt - a.verifiedAt)[0]
      if (match) return structuredClone(match)
    }

    return null
  }

  async getNeedleSummary(
    scopeKey: string,
    target?: ApiVerificationHistoryTarget,
  ): Promise<NeedleSummary | null> {
    const config = await this.readConfigForRead()
    const key = target
      ? serializeVerificationHistoryTarget(target)
      : `connection:${scopeKey}`
    const summary = config.needleSummaries?.find(
      (item) => item.targetKey === key && item.scopeKey === scopeKey,
    )
    return summary &&
      applyVerificationRetention([summary], { now: Date.now() }).summaries
        .length
      ? structuredClone(summary)
      : null
  }

  async upsertNeedleSummary(summary: NeedleSummary): Promise<void> {
    const incoming = coerceNeedleSummary(summary)
    if (!incoming) throw new Error("Invalid needle summary")
    await this.mutateConfig((config) => {
      const current = config.needleSummaries?.find(
        (item) => item.targetKey === incoming.targetKey,
      )
      if (current && current.verifiedAt > incoming.verifiedAt)
        return { result: undefined, changed: false, next: config }
      const retained = applyVerificationRetention(
        [
          incoming,
          ...(config.needleSummaries ?? []).filter(
            (item) => item.targetKey !== incoming.targetKey,
          ),
        ],
        { now: Date.now() },
      )
      return {
        result: undefined,
        changed: true,
        next: {
          ...config,
          needleSummaries: retained.summaries,
          lastUpdated: Date.now(),
        },
      }
    })
    await this.sweepOrphans()
  }

  async getContextSummary(
    scopeKey: string,
    target?: ApiVerificationHistoryTarget,
  ): Promise<ContextCapacitySummary | null> {
    const config = await this.readConfigForRead()
    const key = target
      ? serializeVerificationHistoryTarget(target)
      : `connection:${scopeKey}`
    const summary = config.contextSummaries?.find(
      (item) => item.targetKey === key && item.scopeKey === scopeKey,
    )
    return summary &&
      applyVerificationRetention([summary], { now: Date.now() }).summaries
        .length
      ? structuredClone(summary)
      : null
  }

  async upsertContextSummary(summary: ContextCapacitySummary): Promise<void> {
    const incoming = coerceContextSummary(summary)
    if (!incoming) throw new Error("Invalid context capacity summary")
    await this.mutateConfig((config) => {
      const current = config.contextSummaries?.find(
        (item) => item.targetKey === incoming.targetKey,
      )
      if (current && current.verifiedAt > incoming.verifiedAt)
        return { result: undefined, changed: false, next: config }
      const retained = applyVerificationRetention(
        [
          incoming,
          ...(config.contextSummaries ?? []).filter(
            (item) => item.targetKey !== incoming.targetKey,
          ),
        ],
        { now: Date.now() },
      )
      return {
        result: undefined,
        changed: true,
        next: {
          ...config,
          contextSummaries: retained.summaries,
          lastUpdated: Date.now(),
        },
      }
    })
    await this.sweepOrphans()
  }

  /** Historical inventory match only; the hidden current secret is unverified. */
  async getContextSummaryByInventory(
    target: ApiVerificationHistoryTarget,
    inventoryKey: string,
  ): Promise<ContextCapacitySummary | null> {
    const config = await this.readConfigForRead()
    const key = serializeVerificationHistoryTarget(target)
    const summary = config.contextSummaries?.find(
      (item) => item.targetKey === key && item.inventoryKey === inventoryKey,
    )
    return summary &&
      applyVerificationRetention([summary], { now: Date.now() }).summaries
        .length
      ? structuredClone(summary)
      : null
  }

  async upsertDrawingSummary(
    summary: DrawingVerificationSummary,
  ): Promise<void> {
    const incoming = coerceDrawingSummary(summary)
    if (!incoming) throw new Error("Invalid drawing verification summary")
    await this.mutateConfig((config) => {
      const retained = applyVerificationRetention(
        [
          incoming,
          ...(config.drawingSummaries ?? []).filter(
            (item) => item.targetKey !== incoming.targetKey,
          ),
        ],
        { now: Date.now() },
      )
      return {
        result: undefined,
        changed: true,
        next: {
          ...config,
          drawingSummaries: retained.summaries,
          lastUpdated: Date.now(),
        },
      }
    })
    await this.sweepOrphans()
  }

  async clearTarget(
    target: ApiVerificationHistoryTarget,
    draft?: VerificationHistoryDraft,
  ): Promise<boolean> {
    const targetKey = serializeVerificationHistoryTarget(target)
    const now = Date.now()

    return this.mutateConfig(
      (config) => {
        const summaries = config.summaries.filter(
          (summary) => summary.targetKey !== targetKey,
        )
        const drawingSummaries = config.drawingSummaries?.filter(
          (item) => item.targetKey !== targetKey,
        )
        const needleSummaries = config.needleSummaries?.filter(
          (item) => item.targetKey !== targetKey,
        )
        const contextSummaries = config.contextSummaries?.filter(
          (item) => item.targetKey !== targetKey,
        )
        const removed =
          needleSummaries?.length !== config.needleSummaries?.length ||
          contextSummaries?.length !== config.contextSummaries?.length ||
          summaries.length !== config.summaries.length ||
          drawingSummaries?.length !== config.drawingSummaries?.length
        return {
          result: removed,
          next: {
            ...config,
            summaries,
            ...(contextSummaries ? { contextSummaries } : {}),
            ...(needleSummaries ? { needleSummaries } : {}),
            ...(drawingSummaries ? { drawingSummaries } : {}),
            clearRevisions: {
              ...config.clearRevisions,
              [targetKey]: (config.clearRevisions[targetKey] ?? 0) + 1,
            },
            clearedAtByTarget: {
              ...config.clearedAtByTarget,
              [targetKey]: now,
            },
            lastUpdated: now,
          },
          // Persist the revision even when no rows were present. A clear from
          // another dialog must invalidate a retained failed draft.
          changed: true,
        }
      },
      { onCommit: () => commitDraft(draft) },
    )
  }

  /**
   * Drop results for owners that no longer exist, and rewrite results for profile
   * ids that were merged into another profile.
   *
   * Callers pass what they know; this runs once under the lock so removal always
   * precedes remapping. See `applyOwnerReconcile` for why that order matters.
   */
  async reconcileOwners(
    reconcile: VerificationOwnerReconcileInput,
  ): Promise<{ removed: number; remapped: number }> {
    const normalized = {
      removeProfileIds: reconcile.removeProfileIds
        ? new Set(reconcile.removeProfileIds)
        : undefined,
      removeAccountIds: reconcile.removeAccountIds
        ? new Set(reconcile.removeAccountIds)
        : undefined,
      remapProfileIds: reconcile.remapProfileIds,
    }

    return this.mutateConfig((config) => {
      const needles = applyOwnerReconcile(
        config.needleSummaries ?? [],
        normalized,
      )
      const outcome = applyOwnerReconcile(config.summaries, normalized)
      const drawings = applyOwnerReconcile(
        config.drawingSummaries ?? [],
        normalized,
      )
      const contexts = applyOwnerReconcile(
        config.contextSummaries ?? [],
        normalized,
      )
      const changed =
        needles.removed > 0 ||
        needles.remapped > 0 ||
        contexts.removed > 0 ||
        contexts.remapped > 0 ||
        outcome.removed > 0 ||
        outcome.remapped > 0 ||
        drawings.removed > 0 ||
        drawings.remapped > 0

      return {
        result: {
          removed:
            outcome.removed +
            drawings.removed +
            contexts.removed +
            needles.removed,
          remapped:
            outcome.remapped +
            drawings.remapped +
            contexts.remapped +
            needles.remapped,
        },
        next: {
          ...config,
          summaries: outcome.summaries,
          ...(config.needleSummaries
            ? { needleSummaries: needles.summaries }
            : {}),
          ...(config.contextSummaries
            ? { contextSummaries: contexts.summaries }
            : {}),
          ...(config.drawingSummaries
            ? { drawingSummaries: drawings.summaries }
            : {}),
        },
        changed,
      }
    })
  }

  /**
   * Reap results whose owning account or profile is gone.
   *
   * Throttled: a sweep reads the account and profile stores, so it runs at most
   * once per `ORPHAN_SWEEP_INTERVAL_MS`. This is the backstop for removals that
   * do not call `reconcileOwners` directly.
   *
   * `swept` reports whether every owner source could be read. Each owner kind is
   * only judged against a source that was read in full, so a partial sweep still
   * reclaims what it could prove, and the marker waits for a complete one so the
   * skipped kind is retried on the next write.
   */
  async sweepOrphans(options?: {
    now?: number
  }): Promise<{ removed: number; swept: boolean }> {
    const now = options?.now ?? Date.now()

    const { config } = await this.readRawConfig()
    if (now - config.lastOrphanSweepAt < ORPHAN_SWEEP_INTERVAL_MS) {
      return { removed: 0, swept: false }
    }

    return this.sweepOrphansInternal(now)
  }

  /**
   * Sweep without the throttle pre-check, for callers that already decided it is
   * due. Must be called outside the store lock.
   */
  private async sweepOrphansInternal(
    now: number,
  ): Promise<{ removed: number; swept: boolean }> {
    // Read owner liveness before writing anything. An unreadable store is
    // reported as `undefined`, which skips that ownership check: treating it as
    // "no owners exist" would delete every result it owns.
    let liveProfileIds: Set<string> | undefined
    let liveAccountIds: Set<string> | undefined

    try {
      liveProfileIds = new Set(await listApiCredentialProfileIdsOrThrow())
    } catch (error) {
      logger.error("Skipping profile ownership check; profiles unreadable", {
        error,
      })
    }

    try {
      const accounts = await accountConfigStore.readAccounts()
      liveAccountIds = new Set(accounts.map((account) => account.id))
    } catch (error) {
      logger.error("Skipping account ownership check; accounts unreadable", {
        error,
      })
    }

    const completed =
      liveProfileIds !== undefined && liveAccountIds !== undefined

    return this.mutateConfig((config) => {
      const retention = applyVerificationRetention(config.summaries, {
        now,
        liveProfileIds,
        liveAccountIds,
      })

      const drawings = applyVerificationRetention(
        config.drawingSummaries ?? [],
        { now, liveProfileIds, liveAccountIds },
      )

      const needles = applyVerificationRetention(config.needleSummaries ?? [], {
        now,
        liveProfileIds,
        liveAccountIds,
      })
      const contexts = applyVerificationRetention(
        config.contextSummaries ?? [],
        { now, liveProfileIds, liveAccountIds },
      )
      return {
        result: {
          removed:
            (config.needleSummaries?.length ?? 0) -
            needles.summaries.length +
            (config.contextSummaries?.length ?? 0) -
            contexts.summaries.length +
            config.summaries.length -
            retention.summaries.length +
            (config.drawingSummaries?.length ?? 0) -
            drawings.summaries.length,
          swept: completed,
        },
        next: {
          ...config,
          summaries: retention.summaries,
          ...(config.needleSummaries
            ? { needleSummaries: needles.summaries }
            : {}),
          ...(config.contextSummaries
            ? { contextSummaries: contexts.summaries }
            : {}),
          ...(config.drawingSummaries
            ? { drawingSummaries: drawings.summaries }
            : {}),
          // Only a complete sweep may advance the marker, so a failed owner read
          // retries on the next write instead of stalling for a full interval.
          lastOrphanSweepAt: completed ? now : config.lastOrphanSweepAt,
        },
        changed:
          retention.changed ||
          drawings.changed ||
          contexts.changed ||
          needles.changed ||
          completed,
      }
    })
  }

  async clearAllData(): Promise<void> {
    await this.storage.remove(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    )
  }
}

export const verificationResultHistoryStorage =
  new VerificationResultHistoryStorageService()
