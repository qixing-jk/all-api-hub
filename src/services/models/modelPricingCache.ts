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

class ModelPricingCacheService {
  private storage: Storage

  constructor() {
    this.storage = new Storage({
      area: "local",
    })
  }

  async get(
    cacheKey: string,
    ttlMs: number = MODEL_PRICING_CACHE_TTL_MS,
  ): Promise<ModelCatalogSnapshot | null> {
    try {
      const cache =
        (await this.storage.get<PricingCacheMap>(STORAGE_KEYS.PRICING_CACHE)) ||
        {}
      const entry = cache[cacheKey]
      if (!entry) return null

      if (Date.now() - entry.lastUpdated > ttlMs) {
        return null
      }
      return entry.pricing
    } catch (error) {
      logger.error("Failed to get cache", error)
      return null
    }
  }

  private mutate(update: (cache: PricingCacheMap) => void) {
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.MODEL_PRICING_CACHE,
      async () => {
        const cache =
          (await this.storage.get<PricingCacheMap>(
            STORAGE_KEYS.PRICING_CACHE,
          )) || {}
        update(cache)
        await this.storage.set(STORAGE_KEYS.PRICING_CACHE, cache)
      },
    )
  }

  async set(cacheKey: string, pricing: ModelCatalogSnapshot): Promise<void> {
    try {
      await this.mutate((cache) => {
        cache[cacheKey] = { pricing, lastUpdated: Date.now() }
      })
    } catch (error) {
      logger.error("Failed to set cache", error)
    }
  }

  async invalidate(cacheKey: string): Promise<void> {
    try {
      await this.mutate((cache) => {
        delete cache[cacheKey]
      })
    } catch (error) {
      logger.error("Failed to invalidate cache", error)
    }
  }
}

export const modelPricingCache = new ModelPricingCacheService()
