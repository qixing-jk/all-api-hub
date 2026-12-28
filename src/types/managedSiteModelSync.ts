import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import type {
  RequestScheduling,
  SiteRequestWait,
} from "~/services/apiTransport/requestScheduling"

import type { ChannelModelFilterRule } from "./channelModelFilters"

/**
 * Single channel execution result
 */
export interface ExecutionItemResult {
  resourceRef: ManagedResourceRef
  channelName: string
  ok: boolean
  /** A recorded no-op, never a successful sync or a retryable failure. */
  skipReason?: "excluded"
  retryAt?: number
  httpStatus?: number
  message?: string
  attempts: number
  finishedAt: number
  oldModels?: string[]
  newModels?: string[]
}

/**
 * Execution statistics
 */
export interface ExecutionStatistics {
  /** Channels actually executed, excluding recorded skips. */
  total: number
  successCount: number
  failureCount: number
  limitedCount?: number
  /** Absent in older execution history. */
  skippedCount?: number
  durationMs: number
  startedAt: number
  endedAt: number
}

export const MODEL_SYNC_ITEM_STATUSES = {
  Success: "success",
  Failed: "failed",
  Skipped: "skipped",
} as const

/** Classifies persisted and live results without treating skipped work as a failure. */
export function getModelSyncItemStatus(
  item: Pick<ExecutionItemResult, "ok" | "skipReason">,
): (typeof MODEL_SYNC_ITEM_STATUSES)[keyof typeof MODEL_SYNC_ITEM_STATUSES] {
  return item.skipReason
    ? MODEL_SYNC_ITEM_STATUSES.Skipped
    : item.ok
      ? MODEL_SYNC_ITEM_STATUSES.Success
      : MODEL_SYNC_ITEM_STATUSES.Failed
}

/**
 * Complete execution result with items and stats
 */
export interface ExecutionResult<TItem = ExecutionItemResult> {
  items: TItem[]
  statistics: ExecutionStatistics
}

/** Older executions cannot safely be assigned to a deployment after the fact. */
export type ExecutionHistoryItemResult = Omit<
  ExecutionItemResult,
  "resourceRef"
> & {
  resourceRef: ManagedResourceRef | null
  legacyResourceId?: string
}

export type ExecutionHistoryResult = ExecutionResult<ExecutionHistoryItemResult>

/**
 * New API Model Sync Preferences
 */
export interface ManagedSiteModelSyncPreferences {
  enableSync: boolean
  intervalMs: number
  concurrency: number
  maxRetries: number
  /**
   * Maximum duration allowed for a single channel execution.
   * 0 = unlimited.
   */
  channelProcessingTimeout: number
  rateLimit: {
    requestsPerMinute: number
    burst: number
  }
  /**
   * Optional allow-list of models that can be synced.
   * Empty array = sync all upstream models.
   */
  allowedModels: string[]
  globalChannelModelFilters: ChannelModelFilterRule[]
}

/**
 * Batch execution options
 */
export interface BatchExecutionOptions {
  requestScheduling?: RequestScheduling
  concurrency: number
  maxRetries: number
  /**
   * Maximum duration allowed for a single channel execution.
   * 0 or undefined = unlimited.
   */
  channelProcessingTimeout?: number
  onProgress?: (payload: {
    completed: number
    total: number
    lastResult: ExecutionItemResult
  }) => void | Promise<void>
}

/**
 * Current execution progress
 */
export interface ExecutionProgress {
  siteWait?: SiteRequestWait
  isRunning: boolean
  total: number
  completed: number
  failed: number
  skippedCount?: number
  lastResult?: ExecutionItemResult
  currentChannel?: string
}

/** Live progress is owned by the configuration captured when its run started. */
export interface ScopedExecutionProgress extends ExecutionProgress {
  configFingerprint: string
}
