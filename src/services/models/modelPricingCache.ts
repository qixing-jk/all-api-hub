import { Storage } from "@plasmohq/storage"

import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { createLogger } from "~/utils/core/logger"

/**
 * Unified logger scoped to persisted model-pricing cache operations.
 */
const logger = createLogger("ModelPricingCache")

const STORAGE_KEYS = {
  PRICING_CACHE: "modelCatalog_cache_v2",
} as const

export const MODEL_PRICING_CACHE_TTL_MS = 10 * 60 * 1000

interface CachedPricingEntry {
  pricing: ModelCatalogSnapshot
  lastUpdated: number
}

type PricingCacheMap = Record<string, CachedPricingEntry>
type PricingCacheMutation =
  | { key: string; pricing: ModelCatalogSnapshot; signal?: AbortSignal }
  | { key: string }

class ModelPricingCacheService {
  private storage: Storage
  private pendingRead?: Promise<PricingCacheMap | undefined>
  private pendingWrite?: {
    updates: PricingCacheMutation[]
    done: Promise<void>
  }

  constructor() {
    this.storage = new Storage({
      area: "local",
    })
  }

  /** Share only the in-flight table read. Each caller applies its own TTL. */
  private readTable() {
    if (this.pendingRead) return this.pendingRead
    const read = this.storage
      .get<PricingCacheMap>(STORAGE_KEYS.PRICING_CACHE)
      .finally(() => {
        if (this.pendingRead === read) this.pendingRead = undefined
      })
    this.pendingRead = read
    return read
  }

  async get(
    cacheKey: string,
    ttlMs: number = MODEL_PRICING_CACHE_TTL_MS,
  ): Promise<ModelCatalogSnapshot | null> {
    return (await this.getEntry(cacheKey, ttlMs))?.pricing ?? null
  }

  /** Keep the observation time when presenting a cached quote without a catalog request. */
  async getEntry(
    cacheKey: string,
    ttlMs: number = MODEL_PRICING_CACHE_TTL_MS,
  ): Promise<CachedPricingEntry | null> {
    try {
      const entry = (await this.readTable())?.[cacheKey]
      if (!entry) return null

      if (Date.now() - entry.lastUpdated > ttlMs) {
        return null
      }
      return entry
    } catch (error) {
      logger.error("Failed to get cache", error)
      return null
    }
  }

  private mutate(update: PricingCacheMutation) {
    this.pendingRead = undefined
    if (this.pendingWrite) {
      this.pendingWrite.updates.push(update)
      return this.pendingWrite.done
    }
    // Close the local batch before requesting its place in the cross-page
    // queue. Later writes must not jump ahead of another page's invalidation.
    const updates = [update]
    const done = Promise.resolve().then(() => {
      this.pendingWrite = undefined
      return this.commitUpdates(updates)
    })
    this.pendingWrite = { updates, done }
    return done
  }

  private commitUpdates(updates: PricingCacheMutation[]) {
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.MODEL_PRICING_CACHE,
      async () => {
        const cache =
          (await this.storage.get<PricingCacheMap>(
            STORAGE_KEYS.PRICING_CACHE,
          )) || {}
        let changed = false
        for (const entry of updates) {
          if ("pricing" in entry) {
            if (entry.signal?.aborted) continue
            cache[entry.key] = {
              pricing: entry.pricing,
              lastUpdated: Date.now(),
            }
          } else {
            delete cache[entry.key]
          }
          changed = true
        }
        if (!changed) return
        await this.storage.set(STORAGE_KEYS.PRICING_CACHE, cache)
        this.pendingRead = undefined
      },
    )
  }

  async set(
    cacheKey: string,
    pricing: ModelCatalogSnapshot,
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      await this.mutate({ key: cacheKey, pricing, signal })
    } catch (error) {
      logger.error("Failed to set cache", error)
    }
  }

  async invalidate(cacheKey: string): Promise<void> {
    try {
      await this.mutate({ key: cacheKey })
    } catch (error) {
      logger.error("Failed to invalidate cache", error)
    }
  }
}

export const modelPricingCache = new ModelPricingCacheService()
