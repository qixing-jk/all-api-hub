import { WEBDAV_SYNC_STATUSES, type WebDAVSyncStatus } from "~/types/webdav"
import { getErrorMessage } from "~/utils/core/error"

/** One admission attempt, distinct from the last completed sync's status. */
export const WEBDAV_SYNC_RUN_OUTCOMES = {
  Busy: "busy",
  Success: "success",
  Error: "error",
} as const

type SyncRunOutcome =
  | { kind: typeof WEBDAV_SYNC_RUN_OUTCOMES.Busy }
  | { kind: typeof WEBDAV_SYNC_RUN_OUTCOMES.Success }
  | { kind: typeof WEBDAV_SYNC_RUN_OUTCOMES.Error; error: unknown }

/** Owns the shared run lease and completion facts across all cloud-sync triggers. */
export class WebdavSyncRunLifecycle {
  private isSyncing = false
  private lastSyncTime = 0
  private lastSyncStatus: WebDAVSyncStatus = WEBDAV_SYNC_STATUSES.Idle
  private lastSyncError: string | null = null

  /** Returns completion facts without exposing mutable state. */
  getStatus() {
    return {
      isSyncing: this.isSyncing,
      lastSyncTime: this.lastSyncTime,
      lastSyncStatus: this.lastSyncStatus,
      lastSyncError: this.lastSyncError,
    }
  }

  /** Holds admission through trigger-specific feedback and always releases it. */
  async run(
    work: () => Promise<void>,
    feedback: {
      success?: () => void | Promise<void>
      failure?: (error: unknown) => void | Promise<void>
    } = {},
  ): Promise<SyncRunOutcome> {
    if (this.isSyncing) return { kind: WEBDAV_SYNC_RUN_OUTCOMES.Busy }
    this.isSyncing = true
    try {
      await work()
      this.lastSyncTime = Date.now()
      this.lastSyncStatus = WEBDAV_SYNC_STATUSES.Success
      this.lastSyncError = null
      await feedback.success?.()
      return { kind: WEBDAV_SYNC_RUN_OUTCOMES.Success }
    } catch (error) {
      this.lastSyncStatus = WEBDAV_SYNC_STATUSES.Error
      this.lastSyncError = getErrorMessage(error)
      await feedback.failure?.(error)
      return { kind: WEBDAV_SYNC_RUN_OUTCOMES.Error, error }
    } finally {
      this.isSyncing = false
    }
  }
}
