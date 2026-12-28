import type { ManagedSiteMessagesKey } from "~/services/accountSiteDefinitions/contracts"
import type {
  ManagedResourceModelSyncBatchOptions,
  ManagedResourceModelSyncWorkflow,
} from "~/services/apiAdapters/contracts/managedResourceModelSync"
import { type ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  observeSiteRequestWait,
  REQUEST_SCHEDULING_PRIORITIES,
  SITE_REQUEST_SOURCES,
  type RequestScheduling,
  type SiteRequestWait,
} from "~/services/apiTransport/requestScheduling"
import { SiteRequestDeferred } from "~/services/apiTransport/siteRequestLimiter"
import { channelConfigStorage } from "~/services/managedSites/configuration/channelConfigStorage"
import { ensureLegacyChannelConfigMigrationReady } from "~/services/managedSites/configuration/legacyChannelConfigMigration"
import type { ManagedSiteRuntimeConfig } from "~/services/managedSites/configuration/runtimeConfig"
import {
  getManagedSiteRuntimeConfigFingerprint,
  resolveCurrentManagedSiteRuntimeConfig,
} from "~/services/managedSites/configuration/runtimeConfig"
import {
  assertManagedResourceRefForSite,
  createManagedChannelResourceRef,
  getManagedResourceRefKey,
  toManagedUpstreamResourceRef,
} from "~/services/managedSites/managedResourceIdentity"
import {
  getManagedSiteConfigMissingMessage,
  getManagedSiteContext,
  getManagedSiteNoChannelsToSyncMessage,
  getManagedSiteUnsupportedModelSyncMessage,
  supportsManagedSiteModelSync,
} from "~/services/managedSites/utils/managedSite"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  createAutomaticProtectionBypassExecution,
  isManualModelSyncProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_SURFACES,
  type ProtectionBypassAutomaticTrigger,
  type ProtectionBypassExecution,
} from "~/services/protectionBypass/contracts"
import type {
  ManagedModelChannel,
  ManagedModelChannelSummary,
  ManagedModelChannelSummaryListData,
} from "~/types/managedResourceModels"
import { DEFAULT_MODEL_REDIRECT_PREFERENCES } from "~/types/managedSiteModelRedirect"
import {
  getModelSyncItemStatus,
  MODEL_SYNC_ITEM_STATUSES,
  type ExecutionItemResult,
  type ExecutionResult,
  type ScopedExecutionProgress,
} from "~/types/managedSiteModelSync"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

import { sanitizeChannelFiltersForStorage } from "../../managedSites/channelModelFilterRules"
import { userPreferences } from "../../preferences/userPreferences"
import { normalizeChannelProcessingTimeout } from "./channelProcessingTimeout"
import { saveModelSyncExecution } from "./executionResults"
import { ModelSyncService } from "./modelSyncService"
import { RateLimiter } from "./rateLimiter"
import { createModelSyncRedirectUpdater } from "./redirectUpdater"
import { managedSiteModelSyncStorage } from "./storage"

const logger = createLogger("ManagedSiteModelSync")
const resolveModelSyncProtectionExecution = (
  trigger: ProtectionBypassAutomaticTrigger,
  execution?: ProtectionBypassExecution,
): ProtectionBypassExecution =>
  execution ??
  createAutomaticProtectionBypassExecution(
    PROTECTION_BYPASS_FEATURES.ManagedSiteModelSync,
    trigger,
    PROTECTION_BYPASS_SURFACES.Background,
  )

interface ProgressOwner {
  sequence: number
  configFingerprint: string
}

export class ModelSyncInventoryCancelled extends Error {}

/** Owns resource selection, execution, progress identity and completion for model sync. */
export class ModelSyncExecution {
  private cancelQueued?: () => void
  cancelWait(id: number) {
    if (this.currentProgress?.siteWait?.id === id) this.cancelQueued?.()
  }
  private currentProgress: ScopedExecutionProgress | null = null
  private executionSequence = 0
  private latestProgressSequence = 0

  /**
   * Build a ModelSyncService instance using persisted preferences and channel configs.
   * @throws {Error} When New API config is missing.
   */
  private async createService(
    trigger: ProtectionBypassAutomaticTrigger = PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.BackgroundRecovery,
    protectionBypassExecution?: ProtectionBypassExecution,
    preferencesSnapshot?: Awaited<
      ReturnType<typeof userPreferences.getPreferences>
    >,
  ): Promise<ModelSyncService> {
    const userPrefs =
      preferencesSnapshot ?? (await userPreferences.getPreferences())

    const { messagesKey } = getManagedSiteContext(userPrefs)
    const managedConfig = resolveCurrentManagedSiteRuntimeConfig(userPrefs)

    if (!managedConfig) {
      throw new Error(getManagedSiteConfigMissingMessage(t, messagesKey))
    }

    const config =
      userPrefs.managedSiteModelSync ??
      DEFAULT_PREFERENCES.managedSiteModelSync!

    const channelConfigs = await channelConfigStorage.getConfigsForScope({
      managedSiteType: managedConfig.siteType,
      scopeKey: managedConfig.config.baseUrl,
    })

    return new ModelSyncService(
      managedConfig,
      config.rateLimit,
      config.allowedModels,
      channelConfigs,
      sanitizeChannelFiltersForStorage(config.globalChannelModelFilters, {
        idPrefix: "global-channel-filter",
      }),
      resolveModelSyncProtectionExecution(trigger, protectionBypassExecution),
    )
  }

  async listChannels(): Promise<ManagedModelChannelSummaryListData> {
    const userPrefs = await userPreferences.getPreferences()
    const { siteType, messagesKey } = getManagedSiteContext(userPrefs)

    if (!supportsManagedSiteModelSync(siteType)) {
      throw new Error(getManagedSiteUnsupportedModelSyncMessage(t, siteType))
    }

    const createSync =
      getSiteTypeCapabilities(siteType).managedSites?.models?.createSync
    if (createSync) {
      const runtimeConfig = resolveCurrentManagedSiteRuntimeConfig(userPrefs)
      if (!runtimeConfig) {
        throw new Error(getManagedSiteConfigMissingMessage(t, messagesKey))
      }
      return createSync(
        runtimeConfig.config,
        resolveModelSyncProtectionExecution(
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.BackgroundRecovery,
        ),
      ).listChannels()
    }

    const service = await this.createService(undefined, undefined, userPrefs)
    const list = await service.listChannels()
    return {
      items: list.items.map(({ ref, name }) => ({ ref, name })),
      total: list.total,
    }
  }

  /**
   * Execute model sync for all channels (or a filtered subset).
   * Also generates model redirect mappings immediately after successful channel syncs.
   * @param resourceRefs Optional subset of scoped channel references; defaults to all.
   * @returns ExecutionResult with per-channel outcomes and statistics.
   */
  async executeSync(
    resourceRefs?: ManagedResourceRef[],
    trigger: ProtectionBypassAutomaticTrigger = PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.BackgroundRecovery,
    protectionBypassExecution?: ProtectionBypassExecution,
  ): Promise<ExecutionResult> {
    const executionSequence = ++this.executionSequence
    logger.info("Starting execution")

    // Get preferences from userPreferences
    const prefs = await userPreferences.getPreferences()
    const { siteType, messagesKey } = getManagedSiteContext(prefs)
    const progressOwner: ProgressOwner = {
      sequence: executionSequence,
      configFingerprint: getManagedSiteRuntimeConfigFingerprint(
        prefs,
        siteType,
      ),
    }
    const selectedTarget = resolveCurrentManagedSiteRuntimeConfig(prefs)
    if (resourceRefs !== undefined) {
      if (
        !selectedTarget ||
        !Array.isArray(resourceRefs) ||
        resourceRefs.length === 0
      ) {
        throw new Error(
          "A configured managed site and non-empty resource selection are required",
        )
      }
      for (const ref of resourceRefs)
        assertManagedResourceRefForSite(ref, selectedTarget)
    }

    const config =
      prefs.managedSiteModelSync ?? DEFAULT_PREFERENCES.managedSiteModelSync!
    const concurrency = Math.max(1, config.concurrency)
    const { maxRetries } = config
    const channelProcessingTimeout = normalizeChannelProcessingTimeout(
      config.channelProcessingTimeout,
    )

    const excludedResourceRefs =
      !resourceRefs && selectedTarget
        ? Object.values(
            await channelConfigStorage.getConfigsForScope({
              managedSiteType: selectedTarget.siteType,
              scopeKey: selectedTarget.config.baseUrl,
            }),
          )
            .filter((entry) => entry.modelSyncExcluded)
            .map(({ resourceRef }) =>
              createManagedChannelResourceRef(
                resourceRef.managedSiteType,
                resourceRef.scopeKey,
                resourceRef.resourceId,
              ),
            )
        : []

    const createSync =
      getSiteTypeCapabilities(siteType).managedSites?.models?.createSync
    if (createSync) {
      if (!selectedTarget) {
        throw new Error(getManagedSiteConfigMissingMessage(t, messagesKey))
      }
      return this.executeSyncWithProvider(
        createSync(
          selectedTarget.config,
          resolveModelSyncProtectionExecution(
            trigger,
            protectionBypassExecution,
          ),
        ),
        selectedTarget,
        resourceRefs,
        messagesKey,
        { concurrency, maxRetries, channelProcessingTimeout },
        config.rateLimit,
        progressOwner,
        excludedResourceRefs,
        protectionBypassExecution,
      )
    }

    if (!supportsManagedSiteModelSync(siteType)) {
      throw new Error(getManagedSiteUnsupportedModelSyncMessage(t, siteType))
    }

    // Initialize the shared runner for providers with individual model operations.
    if (!selectedTarget) {
      throw new Error(getManagedSiteConfigMissingMessage(t, messagesKey))
    }
    const service = await this.createService(
      trigger,
      protectionBypassExecution,
      prefs,
    )

    const modelRedirectConfig =
      prefs.modelRedirect ?? DEFAULT_MODEL_REDIRECT_PREFERENCES

    const { progress, requestScheduling, inventory } = this.startQueuedProgress(
      progressOwner,
      protectionBypassExecution,
    )
    try {
      const channelListResponse = await inventory(
        service.listChannels(requestScheduling),
      )
      const allChannels = channelListResponse.items

      // Match selected resources within the captured managed-site scope.
      let channels: ManagedModelChannel[]
      let skippedResources: ManagedModelChannelSummary[] = []
      if (resourceRefs && resourceRefs.length > 0) {
        channels = allChannels.filter((c) =>
          resourceRefs.some(
            (ref) =>
              getManagedResourceRefKey(ref) === getManagedResourceRefKey(c.ref),
          ),
        )
      } else {
        const excludedKeys = new Set(
          excludedResourceRefs.map(getManagedResourceRefKey),
        )
        channels = allChannels.filter(
          ({ ref }) => !excludedKeys.has(getManagedResourceRefKey(ref)),
        )
        skippedResources = allChannels.filter(({ ref }) =>
          excludedKeys.has(getManagedResourceRefKey(ref)),
        )
      }

      if (channels.length === 0) {
        if (!resourceRefs && allChannels.length > 0) {
          return this.completeEmptyExecution(progressOwner, skippedResources)
        }
        throw new Error(getManagedSiteNoChannelsToSyncMessage(t, messagesKey))
      }

      await ensureLegacyChannelConfigMigrationReady({
        resourceRefs: channels.map(({ ref }) =>
          toManagedUpstreamResourceRef(ref),
        ),
        bypassBackoff: isManualModelSyncProtectionBypassExecution(
          protectionBypassExecution,
        ),
      })
      // Migration may have resolved selected rules; reload before model writeback.
      service.setChannelConfigs(
        await channelConfigStorage.getConfigsForScope({
          managedSiteType: selectedTarget.siteType,
          scopeKey: selectedTarget.config.baseUrl,
        }),
      )

      const redirectUpdater = createModelSyncRedirectUpdater({
        allChannels,
        service,
        siteType,
        modelRedirectConfig,
      })

      progress.setTotal(channels.length, skippedResources.length)
      let failureCount = 0
      let result = await service.runBatch(channels, {
        requestScheduling,
        concurrency,
        maxRetries,
        channelProcessingTimeout,
        onProgress: async (payload) => {
          if (!payload.lastResult.ok) {
            failureCount += 1
          } else {
            await redirectUpdater.applySuccessfulResult(payload.lastResult)
          }

          progress.update(payload.completed, payload.lastResult, failureCount)
        },
      })

      result = await this.completeExecution(
        result,
        skippedResources,
        !resourceRefs,
      )

      logger.info("Execution completed", {
        successCount: result.statistics.successCount,
        total: result.statistics.total,
      })

      redirectUpdater.logSummary()

      return result
    } finally {
      progress.finish()
    }
  }

  /** Share inventory cancellation and the same queue signal across the full batch. */
  private startQueuedProgress(
    progressOwner: ProgressOwner,
    protectionBypassExecution?: ProtectionBypassExecution,
  ) {
    // Inventory can itself queue behind a previous run's cooldown.
    const controller = new AbortController()
    const progress = this.startProgress(progressOwner, 0, 0, () =>
      controller.abort(new SiteRequestDeferred()),
    )
    const requestScheduling: RequestScheduling = {
      source: SITE_REQUEST_SOURCES.ModelSync,
      priority: isManualModelSyncProtectionBypassExecution(
        protectionBypassExecution,
      )
        ? REQUEST_SCHEDULING_PRIORITIES.Foreground
        : REQUEST_SCHEDULING_PRIORITIES.Background,
      queueSignal: controller.signal,
      onWait: observeSiteRequestWait(progress.wait),
    }
    const inventory = async <T>(pending: Promise<T>) =>
      pending.catch((error) => {
        if (controller.signal.aborted)
          throw new ModelSyncInventoryCancelled(t("common:status.cancelled"))
        throw error
      })
    return { progress, requestScheduling, inventory }
  }

  /** Runs a provider-owned sync batch using only scoped selection and result facts. */
  private async executeSyncWithProvider(
    workflow: ManagedResourceModelSyncWorkflow,
    runtimeConfig: ManagedSiteRuntimeConfig,
    resourceRefs: ManagedResourceRef[] | undefined,
    messagesKey: ManagedSiteMessagesKey,
    options: ManagedResourceModelSyncBatchOptions,
    rateLimit: { requestsPerMinute: number; burst: number } | undefined,
    progressOwner: ProgressOwner,
    excludedResourceRefs: readonly ManagedResourceRef[],
    protectionBypassExecution?: ProtectionBypassExecution,
  ): Promise<ExecutionResult> {
    const { progress, requestScheduling, inventory } = this.startQueuedProgress(
      progressOwner,
      protectionBypassExecution,
    )
    const scheduling = rateLimit
      ? {
          ...requestScheduling,
          budget: new RateLimiter(rateLimit.requestsPerMinute, rateLimit.burst),
        }
      : requestScheduling
    try {
      const batch = await inventory(
        workflow.prepareBatch(resourceRefs, excludedResourceRefs, scheduling),
      )
      const skippedResources = batch.skippedResources ?? []
      if (batch.resources.length === 0) {
        if (!resourceRefs && skippedResources.length > 0) {
          return this.completeEmptyExecution(progressOwner, skippedResources)
        }
        throw new Error(getManagedSiteNoChannelsToSyncMessage(t, messagesKey))
      }
      progress.setTotal(batch.resources.length, skippedResources.length)
      let failureCount = 0
      await ensureLegacyChannelConfigMigrationReady({
        resourceRefs: batch.resources.map(({ ref }) =>
          toManagedUpstreamResourceRef(ref),
        ),
        bypassBackoff: isManualModelSyncProtectionBypassExecution(
          protectionBypassExecution,
        ),
      })
      const channelConfigs = await channelConfigStorage.getConfigsForScope({
        managedSiteType: runtimeConfig.siteType,
        scopeKey: runtimeConfig.config.baseUrl,
      })
      let result = await batch.run({
        ...options,
        requestScheduling: scheduling,
        channelConfigs,
        onProgress: async (payload) => {
          if (!payload.lastResult.ok) {
            failureCount += 1
          }

          progress.update(payload.completed, payload.lastResult, failureCount)
        },
      })

      result = await this.completeExecution(
        result,
        skippedResources,
        !resourceRefs,
      )

      logger.info("Provider execution completed", {
        successCount: result.statistics.successCount,
        total: result.statistics.total,
      })

      return result
    } finally {
      progress.finish()
    }
  }

  /** Retains the captured skip decisions in history, independent of later settings changes. */
  private async completeExecution(
    execution: ExecutionResult,
    skippedResources: readonly ManagedModelChannelSummary[],
    isFullSync: boolean,
  ): Promise<ExecutionResult> {
    const result: ExecutionResult =
      skippedResources.length === 0
        ? execution
        : {
            ...execution,
            items: [
              ...execution.items,
              ...skippedResources.map(({ ref, name }): ExecutionItemResult => ({
                resourceRef: ref,
                channelName: name,
                ok: false,
                skipReason: "excluded",
                attempts: 0,
                finishedAt: execution.statistics.startedAt,
              })),
            ],
            statistics: {
              ...execution.statistics,
              skippedCount: skippedResources.length,
            },
          }
    await saveModelSyncExecution(result, isFullSync)
    return result
  }

  /** A full run with no participating channels retains every skipped inventory entry. */
  private async completeEmptyExecution(
    owner: ProgressOwner,
    skippedResources: readonly ManagedModelChannelSummary[],
  ): Promise<ExecutionResult> {
    const timestamp = Date.now()
    const result: ExecutionResult = {
      items: [],
      statistics: {
        total: 0,
        successCount: 0,
        failureCount: 0,
        durationMs: 0,
        startedAt: timestamp,
        endedAt: timestamp,
      },
    }
    const progress = this.startProgress(owner, 0, skippedResources.length)
    try {
      return await this.completeExecution(result, skippedResources, true)
    } finally {
      progress.finish()
    }
  }

  /**
   * Execute sync for failed channels only
   * @returns ExecutionResult for retry batch.
   * @throws {Error} When no previous execution exists or no failed channels are found.
   */
  async executeFailedOnly(
    protectionBypassExecution?: ProtectionBypassExecution,
  ): Promise<ExecutionResult> {
    const lastExecution = await managedSiteModelSyncStorage.getLastExecution()
    if (!lastExecution) {
      throw new Error("No previous execution found")
    }

    const failedResourceRefs = lastExecution.items
      .filter(
        (item) =>
          getModelSyncItemStatus(item) === MODEL_SYNC_ITEM_STATUSES.Failed,
      )
      .flatMap((item) => (item.resourceRef ? [item.resourceRef] : []))

    if (failedResourceRefs.length === 0) {
      throw new Error("No failed channels to retry")
    }

    return protectionBypassExecution
      ? this.executeSync(
          failedResourceRefs,
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.BackgroundRecovery,
          protectionBypassExecution,
        )
      : this.executeSync(failedResourceRefs)
  }

  /**
   * Get current execution progress
   * @returns Latest progress snapshot or null when idle.
   */
  getProgress(): ScopedExecutionProgress | null {
    return this.currentProgress
  }

  /** Captures run ownership so older callbacks cannot overwrite or clear newer progress. */
  private startProgress(
    owner: ProgressOwner,
    total: number,
    skippedCount = 0,
    cancelQueued?: () => void,
  ) {
    let progress: ScopedExecutionProgress = {
      configFingerprint: owner.configFingerprint,
      isRunning: true,
      total,
      completed: 0,
      failed: 0,
      ...(skippedCount > 0 ? { skippedCount } : {}),
    }
    // Preserve invocation order even when an earlier inventory request finishes later.
    const publish = (next: ScopedExecutionProgress) => {
      if (
        this.currentProgress !== progress &&
        owner.sequence <= this.latestProgressSequence
      )
        return
      this.latestProgressSequence = owner.sequence
      this.currentProgress = progress = next
      this.cancelQueued = cancelQueued
      this.notifyProgress(progress)
    }
    // A cancellable inventory publishes only once it waits or knows the channel count.
    if (!cancelQueued) publish(progress)

    return {
      setTotal: (total: number, skippedCount: number) => {
        publish({
          ...progress,
          total,
          ...(skippedCount ? { skippedCount } : {}),
        })
      },
      wait: (siteWait?: SiteRequestWait) => {
        publish({ ...progress, siteWait })
      },
      update: (
        completed: number,
        lastResult: ExecutionItemResult,
        failed: number,
      ) => {
        if (this.currentProgress !== progress) return

        progress = {
          ...progress,
          completed,
          lastResult,
          currentChannel: lastResult.channelName,
          failed,
        }
        this.currentProgress = progress
        this.notifyProgress(progress)
      },
      finish: () => {
        if (this.currentProgress !== progress) return

        this.cancelQueued = undefined
        this.currentProgress = null
        this.notifyProgress({ ...progress, isRunning: false })
      },
    }
  }

  /**
   * Notify frontend about progress.
   * Swallows missing-receiver errors because UI may not be open.
   */
  private notifyProgress(progress: ScopedExecutionProgress) {
    try {
      void sendRuntimeMessage(
        {
          type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
          payload: progress,
        },
        { maxAttempts: 1 },
      ).catch(() => {
        // Silent: frontend might not be open
      })
    } catch {
      // Silent: frontend might not be open
    }
  }
}
