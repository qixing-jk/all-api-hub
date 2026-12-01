import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { PRODUCT_ANNOUNCEMENT_SCHEMA_VERSION } from "~/services/productAnnouncements/constants"
import { productAnnouncementStorage } from "~/services/productAnnouncements/storage"

const storage = new Storage({ area: "local" })

describe("product announcement storage", () => {
  beforeEach(async () => {
    await storage.remove(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE)
  })

  it("pins legacy read state to cached revisions before a feed update", async () => {
    await storage.set(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE, {
      schemaVersion: 1,
      dismissed: { old: 3 },
      lastShownAt: {},
      seenAt: { old: 100, targeted: 200, absent: 300 },
      cachedFeed: {
        schemaVersion: 1,
        announcements: [{ id: "old", revision: 3 }],
        targetedAnnouncements: [{ id: "targeted", revision: 2 }],
      },
    })
    await productAnnouncementStorage.updateState((state) => {
      state.cachedFeed = {
        schemaVersion: 1,
        announcements: [
          { id: "old", revision: 4 },
          { id: "absent", revision: 5 },
        ],
      }
    })
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenAt: { old: 100, targeted: 200, absent: 300 },
      seenRevision: { old: 3, targeted: 2, absent: 5 },
      dismissed: { old: 3 },
    })
    await expect(
      storage.get(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE),
    ).resolves.toMatchObject({
      seenRevision: { old: 3, targeted: 2, absent: 5 },
    })
  })

  it.each(["constructor", "toString", "__proto__"])(
    "pins legacy read state for the announcement ID %s before replacing its feed",
    async (id) => {
      await productAnnouncementStorage.updateState(() => ({
        schemaVersion: 1,
        dismissed: {},
        seenAt: { [id]: 100 },
        lastShownAt: {},
        cachedFeed: {
          schemaVersion: 1,
          announcements: [{ id, revision: 1 }],
        },
      }))
      await productAnnouncementStorage.updateState((state) => {
        state.cachedFeed = {
          schemaVersion: 1,
          announcements: [{ id, revision: 2 }],
        }
      })

      const state = await productAnnouncementStorage.getState()
      expect(state.seenRevision?.[id]).toBe(1)
      expect(state.seenAt[id]).toBe(100)
    },
  )

  it("returns an empty sanitized state by default", async () => {
    await expect(productAnnouncementStorage.getState()).resolves.toEqual({
      schemaVersion: 1,
      dismissed: {},
      seenAt: {},
      lastShownAt: {},
    })
  })

  it("persists cached feed, seen state, and dismissed revisions", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = 100
      state.cachedFeed = {
        schemaVersion: PRODUCT_ANNOUNCEMENT_SCHEMA_VERSION,
        defaultLocale: "zh-CN",
        announcements: [],
      }
      state.seenAt.notice = 200
      state.dismissed.notice = 1
    })

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      lastFetchedAt: 100,
      cachedFeed: {
        schemaVersion: PRODUCT_ANNOUNCEMENT_SCHEMA_VERSION,
        defaultLocale: "zh-CN",
        announcements: [],
      },
      seenAt: { notice: 200 },
      dismissed: { notice: 1 },
    })
  })

  it("sanitizes persisted number records and keeps state across feed schema changes", async () => {
    await storage.set(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE, {
      schemaVersion: 1,
      dismissed: {
        " notice-a ": 1,
        "   ": 2,
        noticeB: "3",
      },
      seenAt: {
        " notice-a ": 100,
        noticeB: Number.NaN,
      },
      lastShownAt: {
        " notice-c ": 200,
        noticeD: Number.POSITIVE_INFINITY,
      },
      cachedFeed: {
        schemaVersion: 999,
        defaultLocale: "zh-CN",
        announcements: [],
      },
    })

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      schemaVersion: 1,
      dismissed: { "notice-a": 1 },
      seenAt: { "notice-a": 100 },
      lastShownAt: { "notice-c": 200 },
      cachedFeed: {
        schemaVersion: 999,
        defaultLocale: "zh-CN",
        announcements: [],
      },
    })
  })

  it("drops non-finite persisted last fetch timestamps", async () => {
    await storage.set(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE, {
      schemaVersion: 1,
      dismissed: {},
      seenAt: {},
      lastShownAt: {},
      lastFetchedAt: Number.POSITIVE_INFINITY,
    })

    await expect(
      productAnnouncementStorage.getState(),
    ).resolves.not.toHaveProperty("lastFetchedAt")
  })

  it("drops malformed persisted state maps", async () => {
    await storage.set(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE, {
      schemaVersion: 1,
      dismissed: null,
      seenAt: [],
      lastShownAt: "not-a-map",
    })

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      dismissed: {},
      seenAt: {},
      lastShownAt: {},
    })
  })

  it("returns an empty state when storage read fails", async () => {
    const getSpy = vi
      .spyOn((productAnnouncementStorage as any).storage, "get")
      .mockRejectedValueOnce(new Error("storage unavailable"))

    await expect(productAnnouncementStorage.getState()).resolves.toEqual({
      schemaVersion: 1,
      dismissed: {},
      seenAt: {},
      lastShownAt: {},
    })

    getSpy.mockRestore()
  })

  it("preserves stored read state when an update cannot read its base", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.seenAt.saved = 100
    })
    const getSpy = vi
      .spyOn((productAnnouncementStorage as any).storage, "get")
      .mockRejectedValueOnce(new Error("storage unavailable"))
    await expect(
      productAnnouncementStorage.updateState((state) => {
        state.seenAt.new = 200
      }),
    ).rejects.toThrow("storage unavailable")
    getSpy.mockRestore()
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenAt: { saved: 100 },
    })
  })
})
