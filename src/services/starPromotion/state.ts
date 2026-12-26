import { Storage } from "@plasmohq/storage"

import { accountReadModels } from "~/services/accounts/accountStorage/accountReadModels"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { createLogger } from "~/utils/core/logger"

import {
  addCheckinSuccessesOnState,
  completeStarPromotionOnState,
  createDefaultStarPromotionState,
  deferThresholdPromptOnState,
  normalizeStarPromotionState,
  resolveAccountBaseline,
  shouldShowThresholdPromptOnState,
  STAR_PROMOTION_COMPLETION_SOURCES,
  STAR_PROMOTION_STATUSES,
  type StarPromotionState,
} from "./contracts"

/**
 * Unified logger scoped to the star promotion state service.
 */
const logger = createLogger("StarPromotionState")

/**
 * Persists GitHub star promotion state and applies the star/cooldown
 * transitions. Explicit confirmation suppresses every CTA; detected stars can be revalidated.
 */
class StarPromotionStateService {
  private storage: Storage

  constructor() {
    this.storage = new Storage({ area: "local" })
  }

  /** Reads the normalized promotion state, falling back to defaults. */
  async getState(): Promise<StarPromotionState> {
    return (await this.readState()) ?? createDefaultStarPromotionState()
  }

  private async readState(): Promise<StarPromotionState | undefined> {
    try {
      const raw = await this.storage.get(STORAGE_KEYS.STAR_PROMOTION_STATE)
      if (this.hasStoredAccountBaseline(raw)) {
        return normalizeStarPromotionState(raw)
      }

      return await withExtensionStorageWriteLock(
        STORAGE_LOCKS.STAR_PROMOTION,
        async () => {
          const currentRaw = await this.storage.get(
            STORAGE_KEYS.STAR_PROMOTION_STATE,
          )
          if (this.hasStoredAccountBaseline(currentRaw)) {
            return normalizeStarPromotionState(currentRaw)
          }

          const initialized =
            await this.normalizeStateAtStorageBoundary(currentRaw)
          await this.storage.set(STORAGE_KEYS.STAR_PROMOTION_STATE, initialized)
          return initialized
        },
      )
    } catch (error) {
      logger.warn("Failed to read star promotion state", {
        error: error instanceof Error ? error.message : String(error),
      })
      return undefined
    }
  }

  private hasStoredAccountBaseline(raw: unknown): boolean {
    if (typeof raw !== "object" || raw === null) {
      return false
    }

    const baseline = (raw as Partial<StarPromotionState>).baselineAccountCount
    return (
      typeof baseline === "number" && Number.isFinite(baseline) && baseline >= 0
    )
  }

  private async normalizeStateAtStorageBoundary(
    raw: unknown,
  ): Promise<StarPromotionState> {
    if (this.hasStoredAccountBaseline(raw)) {
      return normalizeStarPromotionState(raw)
    }

    const accountCount = await this.readAccountCount()
    if (typeof accountCount !== "number") {
      throw new Error("Account count unavailable for star promotion baseline")
    }

    return {
      ...normalizeStarPromotionState(raw),
      baselineAccountCount: accountCount,
    }
  }

  /**
   * Whether the value threshold currently allows a prompt display. The card is
   * persistent, so this stays true until the user resolves or defers it.
   * Account count is read live; failures degrade to the check-in signal only.
   */
  async isThresholdPromptDue(): Promise<boolean> {
    const [state, accountCount] = await Promise.all([
      this.readState(),
      this.readAccountCount(),
    ])

    // A default zero baseline would count every existing account as new.
    if (!state) return false

    const resolvedBaseline = resolveAccountBaseline(state, accountCount)
    if (resolvedBaseline !== state.baselineAccountCount) {
      // Persist the lowered high-water mark so a user who deleted accounts is
      // not stranded below an old peak until their next deferral.
      await this.mutateState((current) => ({
        ...current,
        baselineAccountCount: resolveAccountBaseline(current, accountCount),
      }))
    }

    return shouldShowThresholdPromptOnState(state, {
      now: Date.now(),
      accountCount,
    })
  }

  /** Accumulates successful auto check-ins toward the next threshold. */
  async addCheckinSuccesses(count: number): Promise<void> {
    if (!Number.isFinite(count) || count <= 0) {
      return
    }

    await this.mutateState((state) => addCheckinSuccessesOnState(state, count))
  }

  /** Applies a non-star exit ("not now" or the close control). */
  async deferThresholdPrompt(): Promise<void> {
    // Pass the live count: a deferral anchors the next ask to the accounts the
    // user actually has right now.
    const accountCount = await this.readAccountCount()
    await this.mutateState((state) =>
      deferThresholdPromptOnState(state, { now: Date.now(), accountCount }),
    )
  }

  /** Completion after explicit confirmation or verified detection. */
  async markCompleted(): Promise<void> {
    await this.mutateState((state) => ({
      ...completeStarPromotionOnState(state),
      completionSource: STAR_PROMOTION_COMPLETION_SOURCES.Confirmed,
    }))
  }

  /** Sync observed state; revoking a detected star restores eligibility with backoff. */
  async recordGitHubStarState(
    starred: boolean,
    observation?: { starRemoved: boolean },
  ): Promise<void> {
    const accountCount = starred ? undefined : await this.readAccountCount()
    await this.mutateState((state) => {
      // An initial unstarred page can be stale in a different repository tab.
      if (
        !starred &&
        !observation?.starRemoved &&
        state.completionSource === STAR_PROMOTION_COMPLETION_SOURCES.Detected
      )
        return state
      if (
        !starred &&
        state.completionSource === STAR_PROMOTION_COMPLETION_SOURCES.Detected
      ) {
        return {
          ...deferThresholdPromptOnState(
            {
              ...state,
              status: STAR_PROMOTION_STATUSES.Active,
              completionSource: undefined,
            },
            { now: Date.now(), accountCount },
          ),
          githubStarred: false,
        }
      }
      return {
        ...(starred ? completeStarPromotionOnState(state) : state),
        ...(starred &&
        state.completionSource !==
          STAR_PROMOTION_COMPLETION_SOURCES.Confirmed &&
        state.status !== STAR_PROMOTION_STATUSES.Completed
          ? { completionSource: STAR_PROMOTION_COMPLETION_SOURCES.Detected }
          : {}),
        githubStarred: starred,
      }
    })
  }

  /** Subscribes to normalized promotion-state changes across extension contexts. */
  watchState(listener: (state: StarPromotionState) => void): () => void {
    const callbacks = {
      [STORAGE_KEYS.STAR_PROMOTION_STATE]: (change) => {
        listener(normalizeStarPromotionState(change.newValue))
      },
    } satisfies Parameters<typeof this.storage.watch>[0]

    if (!this.storage.watch(callbacks)) return () => {}
    return () => this.storage.unwatch(callbacks)
  }

  /** Restores the default promotion state. Dev tooling only. */
  async reset(): Promise<void> {
    try {
      await withExtensionStorageWriteLock(STORAGE_LOCKS.STAR_PROMOTION, () =>
        this.storage.remove(STORAGE_KEYS.STAR_PROMOTION_STATE),
      )
    } catch (error) {
      logger.warn("Failed to reset star promotion state", {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Reads the managed-account count. Returns `undefined` on storage failure so
   * callers fall back to the check-in signal instead of showing a stale gate.
   */
  private async readAccountCount(): Promise<number | undefined> {
    try {
      return await accountReadModels.getManagedAccountCount()
    } catch (error) {
      logger.debug("Account count unavailable for star prompt evaluation", {
        error: error instanceof Error ? error.message : String(error),
      })
      return undefined
    }
  }

  private async mutateState(
    transform: (state: StarPromotionState) => StarPromotionState,
  ): Promise<void> {
    try {
      await withExtensionStorageWriteLock(
        STORAGE_LOCKS.STAR_PROMOTION,
        async () => {
          const current = await this.normalizeStateAtStorageBoundary(
            await this.storage.get(STORAGE_KEYS.STAR_PROMOTION_STATE),
          )
          await this.storage.set(
            STORAGE_KEYS.STAR_PROMOTION_STATE,
            transform(current),
          )
        },
      )
    } catch (error) {
      logger.warn("Failed to update star promotion state", {
        error: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
  }
}

export const starPromotionState = new StarPromotionStateService()
