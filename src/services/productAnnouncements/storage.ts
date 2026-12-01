import { Storage } from "@plasmohq/storage"

import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { createLogger } from "~/utils/core/logger"
import { isPlainObject } from "~/utils/core/object"

import type {
  ProductAnnouncementState,
  RawProductAnnouncementFeed,
} from "./types"

const logger = createLogger("ProductAnnouncementStorage")
const PRODUCT_ANNOUNCEMENT_STATE_SCHEMA_VERSION = 1 as const

/**
 * Creates an empty product announcement state with the current schema version.
 */
function createEmptyState(): ProductAnnouncementState {
  return {
    schemaVersion: PRODUCT_ANNOUNCEMENT_STATE_SCHEMA_VERSION,
    dismissed: {},
    seenAt: {},
    lastShownAt: {},
  }
}

/**
 * Keeps only string-to-number record entries from persisted state maps.
 */
function sanitizeNumberRecord(value: unknown): Record<string, number> {
  if (!isPlainObject(value)) {
    return {}
  }

  const entries: [string, number][] = []
  for (const [key, recordValue] of Object.entries(value)) {
    const trimmedKey = key.trim()
    if (
      trimmedKey &&
      typeof recordValue === "number" &&
      Number.isFinite(recordValue)
    ) {
      entries.push([trimmedKey, recordValue])
    }
  }

  return Object.fromEntries(entries)
}

/**
 * Validates persisted state and drops data from incompatible schemas.
 */
function sanitizeState(value: unknown): ProductAnnouncementState {
  if (
    !isPlainObject(value) ||
    value.schemaVersion !== PRODUCT_ANNOUNCEMENT_STATE_SCHEMA_VERSION
  ) {
    return createEmptyState()
  }

  const state: ProductAnnouncementState = {
    schemaVersion: PRODUCT_ANNOUNCEMENT_STATE_SCHEMA_VERSION,
    dismissed: sanitizeNumberRecord(value.dismissed),
    seenAt: sanitizeNumberRecord(value.seenAt),
    lastShownAt: sanitizeNumberRecord(value.lastShownAt),
  }

  if (
    typeof value.lastFetchedAt === "number" &&
    Number.isFinite(value.lastFetchedAt)
  ) {
    state.lastFetchedAt = value.lastFetchedAt
  }

  if (isPlainObject(value.cachedFeed)) {
    state.cachedFeed = value.cachedFeed as RawProductAnnouncementFeed
  }

  let seenRevision = Object.fromEntries(
    Object.entries(sanitizeNumberRecord(value.seenRevision)).filter(
      ([, revision]) => Number.isInteger(revision) && revision > 0,
    ),
  )
  // Pin shipped timestamp-only read state before replacing the cached feed.
  // Missing notices retain their read status until their next known revision.
  for (const entries of [
    state.cachedFeed?.announcements,
    state.cachedFeed?.targetedAnnouncements,
  ]) {
    if (!Array.isArray(entries)) continue
    for (const notice of entries) {
      if (!isPlainObject(notice) || typeof notice.id !== "string") continue
      const id = notice.id.trim()
      if (
        id &&
        typeof state.seenAt[id] === "number" &&
        !Object.hasOwn(seenRevision, id) &&
        typeof notice.revision === "number" &&
        Number.isInteger(notice.revision) &&
        notice.revision > 0
      ) {
        seenRevision = { ...seenRevision, [id]: notice.revision }
      }
    }
  }
  if (Object.keys(seenRevision).length > 0) state.seenRevision = seenRevision

  return state
}

class ProductAnnouncementStorage {
  private storage = new Storage({ area: "local" })

  private async withStorageWriteLock<T>(work: () => Promise<T>): Promise<T> {
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.PRODUCT_ANNOUNCEMENTS,
      work,
    )
  }

  async getState(): Promise<ProductAnnouncementState> {
    try {
      return await this.readState()
    } catch (error) {
      logger.warn("Failed to load product announcement state", error)
      return createEmptyState()
    }
  }

  private async setState(state: ProductAnnouncementState): Promise<void> {
    await this.storage.set(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE, state)
  }

  private async readState(): Promise<ProductAnnouncementState> {
    return sanitizeState(
      await this.storage.get(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE),
    )
  }

  async updateState(
    updater: (
      state: ProductAnnouncementState,
    ) => ProductAnnouncementState | void,
  ): Promise<ProductAnnouncementState> {
    return this.withStorageWriteLock(async () => {
      const current = await this.readState()
      const updated = updater(current) ?? current
      const sanitized = sanitizeState(updated)
      await this.setState(sanitized)
      return sanitized
    })
  }
}

export const productAnnouncementStorage = new ProductAnnouncementStorage()
