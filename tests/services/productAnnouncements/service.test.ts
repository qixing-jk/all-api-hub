import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { PRODUCT_ANNOUNCEMENT_REFRESH_ALARM } from "~/services/productAnnouncements/constants"
import { productAnnouncementService } from "~/services/productAnnouncements/service"
import { productAnnouncementStorage } from "~/services/productAnnouncements/storage"
import type { RawProductAnnouncementFeed } from "~/services/productAnnouncements/types"
import bundledFeed from "~~/public/product-announcements.json"

import browserTargetingFeed from "./fixtures/browser-targeting-feed.json"

const fetchMock = vi.fn()
const storage = new Storage({ area: "local" })
const browserApiMocks = vi.hoisted(() => ({
  createAlarm: vi.fn(),
  getAlarm: vi.fn(),
  getExtensionVersion: vi.fn(),
  getManifest: vi.fn(),
  onAlarm: vi.fn(),
}))

vi.mock("~~/public/product-announcements.json", () => ({
  default: {
    schemaVersion: 1,
    defaultLocale: "zh-CN",
    announcements: [
      {
        id: "bundled-notice",
        revision: 1,
        severity: "warning",
        priority: 1,
        affectedVersions: ">=3.0.0",
        startsAt: "2026-01-01T00:00:00Z",
        expiresAt: "2027-01-01T00:00:00Z",
        content: {
          "zh-CN": {
            title: "Bundled notice",
            message: "Bundled fallback notice",
          },
        },
      },
    ],
    targetedAnnouncements: [
      {
        id: "bundled-safari",
        revision: 1,
        severity: "warning",
        browsers: ["safari"],
        affectedVersions: ">=4.13.0",
        startsAt: "2026-01-01T00:00:00Z",
        expiresAt: "2027-01-01T00:00:00Z",
        content: {
          "zh-CN": { title: "Safari notice", message: "Bundled Safari notice" },
        },
      },
    ],
    _examples: {
      devAnnouncements: [
        {
          id: "dev-critical-announcement",
          revision: 1,
          severity: "critical",
          priority: 100,
          affectedVersions: "*",
          startsAt: "2026-01-01T00:00:00Z",
          expiresAt: "2027-01-01T00:00:00Z",
          content: {
            "zh-CN": {
              title: "[DEV] Critical risk",
              message: "Development critical announcement",
            },
          },
        },
      ],
    },
  },
}))

vi.mock("~/utils/browser/alarms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/alarms")>()

  return {
    ...actual,
    createAlarm: browserApiMocks.createAlarm,
    getAlarm: browserApiMocks.getAlarm,
    onAlarm: browserApiMocks.onAlarm,
  }
})
vi.mock("~/utils/browser/runtime", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtime")>()

  return {
    ...actual,
    getExtensionVersion: browserApiMocks.getExtensionVersion,
    getManifest: browserApiMocks.getManifest,
  }
})

function resetServiceState() {
  ;(productAnnouncementService as any).isInitialized = false
  ;(productAnnouncementService as any).refreshPromise = null
}

describe("product announcement service", () => {
  beforeEach(async () => {
    resetServiceState()
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [],
      }),
    })
    browserApiMocks.getAlarm.mockResolvedValue({
      name: PRODUCT_ANNOUNCEMENT_REFRESH_ALARM,
    })
    browserApiMocks.getManifest.mockReturnValue({
      manifest_version: 3,
      name: "All API Hub",
      version: "3.44.0",
    })
    browserApiMocks.getExtensionVersion.mockReturnValue("3.44.0")
    browserApiMocks.onAlarm.mockReturnValue(() => {})
    await productAnnouncementStorage.updateState(() => ({
      schemaVersion: 1,
      dismissed: {},
      seenAt: {},
      lastShownAt: {},
    }))
  })

  it.each([
    { build: "firefox", brands: [], riskIds: ["firefox-only"] },
    { build: "safari", brands: [], riskIds: [] },
    {
      build: "chrome",
      brands: ["Chromium", "Google Chrome"],
      riskIds: ["chrome-and-edge", "chrome-only", "chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Microsoft Edge"],
      riskIds: ["chrome-and-edge", "chromium-family", "edge-only"],
    },
    {
      build: "chrome",
      brands: [],
      userAgent: "Chrome/158.0.0.0 Edg/158.0.0.0",
      riskIds: ["chrome-and-edge", "chromium-family", "edge-only"],
    },
    {
      build: "chrome",
      brands: ["Chromium"],
      userAgent: "Chrome/158.0.0.0",
      riskIds: ["chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Brave"],
      riskIds: ["chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Opera"],
      riskIds: ["chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Google Chrome", "Vivaldi"],
      riskIds: ["chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Microsoft Edge", "Vivaldi"],
      riskIds: ["chromium-family"],
    },
    {
      build: "chrome",
      brands: ["Chromium", "Google Chrome"],
      userAgent: "Chrome/158.0.0.0 OPR/141.0.0.0",
      riskIds: ["chromium-family"],
    },
  ])(
    "filters the refreshed feed in $build $brands $userAgent to $riskIds",
    async ({ build, brands, userAgent, riskIds }) => {
      vi.stubEnv("BROWSER", build)
      vi.stubGlobal("navigator", {
        userAgent,
        userAgentData: { brands: brands.map((brand) => ({ brand })) },
      })
      try {
        const now = Date.parse("2026-12-01T00:00:00Z")
        fetchMock.mockResolvedValue({
          ok: true,
          json: async () => ({
            ...browserTargetingFeed,
            targetedAnnouncements: [
              ...browserTargetingFeed.targetedAnnouncements,
              ...["chrome", "edge", "chromium"].map((browser) => ({
                ...browserTargetingFeed.targetedAnnouncements[0],
                id:
                  browser === "chromium"
                    ? "chromium-family"
                    : `${browser}-only`,
                browsers: [browser],
              })),
            ],
          }),
        })

        await expect(
          productAnnouncementService.refreshRemoteFeed(now),
        ).resolves.toBe(true)
        const { view } = await productAnnouncementService.getCurrentState({
          locale: "en",
          currentVersion: "4.13.0",
          now,
        })
        expect(view.notices.map(({ id }) => id)).toEqual([
          ...riskIds,
          "general",
        ])
        expect(view.unseenActiveCount).toBe(riskIds.length + 1)
        expect(view.activeRiskCount).toBe(riskIds.length)
        expect(view.primaryRiskNotice?.id).toBe(riskIds[0])
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it.each([
    {
      build: "chrome",
      brands: ["Google Chrome"],
      userAgent: "",
      visible: true,
    },
    {
      build: "chrome",
      brands: ["Microsoft Edge"],
      userAgent: "",
      visible: true,
    },
    { build: "chrome", brands: ["Chromium"], userAgent: "", visible: true },
    {
      build: "chrome",
      brands: [],
      userAgent: "Chromium/158.0.0.0",
      visible: true,
    },
    {
      build: "chrome",
      brands: [],
      userAgent: "Chrome/158.0.0.0",
      visible: false,
    },
    { build: "chrome", brands: [], userAgent: "", visible: false },
    { build: "firefox", brands: [], userAgent: "", visible: false },
    { build: "safari", brands: [], userAgent: "", visible: false },
  ])(
    "matches the Chromium family in $build $brands $userAgent",
    async ({ build, brands, userAgent, visible }) => {
      vi.stubEnv("BROWSER", build)
      vi.stubGlobal("navigator", {
        userAgent,
        userAgentData: { brands: brands.map((brand) => ({ brand })) },
      })
      try {
        const now = Date.parse("2026-12-01T00:00:00Z")
        const chromiumNotice = {
          ...browserTargetingFeed.targetedAnnouncements[0],
          id: "chromium-family",
          browsers: ["chromium"],
        }
        fetchMock.mockResolvedValue({
          ok: true,
          json: async () => ({
            ...browserTargetingFeed,
            targetedAnnouncements: [chromiumNotice],
          }),
        })

        await expect(
          productAnnouncementService.refreshRemoteFeed(now),
        ).resolves.toBe(true)
        const { view } = await productAnnouncementService.getCurrentState({
          locale: "en",
          currentVersion: "4.13.0",
          now,
        })
        expect(view.notices.map(({ id }) => id)).toEqual(
          visible ? ["chromium-family", "general"] : ["general"],
        )
        expect(view.activeRiskCount).toBe(visible ? 1 : 0)
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it("keeps general notices when browser metadata is unavailable", async () => {
    vi.stubEnv("BROWSER", "chrome")
    vi.stubGlobal("navigator", undefined)
    try {
      const now = Date.parse("2026-12-01T00:00:00Z")
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => browserTargetingFeed,
      })
      await productAnnouncementService.refreshRemoteFeed(now)

      const { view } = await productAnnouncementService.getCurrentState({
        locale: "en",
        currentVersion: "4.13.0",
        now,
      })
      expect(view.notices.map(({ id }) => id)).toEqual(["general"])
      expect(view.activeRiskCount).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    { build: "safari", ids: ["bundled-notice", "bundled-safari"] },
    { build: "firefox", ids: ["bundled-notice"] },
  ])(
    "applies the same browser filter to bundled fallback in $build",
    async ({ build, ids }) => {
      vi.stubEnv("BROWSER", build)
      fetchMock.mockRejectedValue(new Error("network failed"))
      const { view } = await productAnnouncementService.getCurrentState({
        locale: "zh-CN",
        currentVersion: "4.13.0",
        now: Date.parse("2026-06-06T00:00:00Z"),
      })
      expect(view.notices.map(({ id }) => id)).toEqual(ids)
    },
  )

  it("returns cached state immediately when refresh fails", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = Date.parse("2026-06-05T00:00:00Z")
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [],
      }
    })
    fetchMock.mockRejectedValue(new Error("network failed"))

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      cachedFeed: {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [],
      },
    })
  })

  it("marks visible notice ids as seen without dismissing them", async () => {
    await productAnnouncementService.markSeen(
      [{ id: "notice-a", revision: 1 }],
      123,
    )

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenAt: { "notice-a": 123 },
      dismissed: {},
    })
  })

  it.each(["constructor", "toString", "__proto__"])(
    "persists acknowledgements for the announcement ID %s",
    async (id) => {
      await productAnnouncementService.markSeen([{ id, revision: 2 }], 123)
      await productAnnouncementService.markSeen([{ id, revision: 1 }], 456)

      const state = await productAnnouncementStorage.getState()
      expect(state.seenRevision?.[id]).toBe(2)
      expect(state.seenAt[id]).toBe(123)
    },
  )

  it("acknowledges only the displayed revision and never rolls back a newer read", async () => {
    await productAnnouncementService.markSeen(
      [{ id: "notice-a", revision: 2 }],
      123,
    )
    await productAnnouncementService.markSeen(
      [{ id: "notice-a", revision: 1 }],
      456,
    )
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenRevision: { "notice-a": 2 },
      seenAt: { "notice-a": 123 },
      dismissed: {},
    })
  })

  it("trims notice ids before marking them as seen", async () => {
    await productAnnouncementService.markSeen(
      [
        { id: " notice-a ", revision: 1 },
        { id: "   ", revision: 1 },
      ],
      123,
    )

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenAt: { "notice-a": 123 },
      dismissed: {},
    })
  })

  it("ignores empty seen id batches", async () => {
    await productAnnouncementService.markSeen(
      [{ id: " notice-a ", revision: 1 }],
      123,
    )
    await productAnnouncementService.markSeen([{ id: "   ", revision: 1 }], 456)

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      seenAt: { "notice-a": 123 },
    })
  })

  it("dismisses a notice revision", async () => {
    await productAnnouncementService.dismiss(" notice-a ", 2)

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      dismissed: { "notice-a": 2 },
    })
  })

  it("restores a dismissed notice revision", async () => {
    await productAnnouncementService.dismiss(" notice-a ", 2)

    await productAnnouncementService.restore(" notice-a ")

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      dismissed: {},
    })
    await expect(
      storage.get(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE),
    ).resolves.toMatchObject({
      dismissed: {},
    })
  })

  it("ignores whitespace-only restore ids", async () => {
    await productAnnouncementService.dismiss(" notice-a ", 2)

    await productAnnouncementService.restore("   ")

    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      dismissed: { "notice-a": 2 },
    })
  })

  it("restores dismissed bundled development announcements into the active risk view", async () => {
    vi.stubEnv("MODE", "development")

    await productAnnouncementService.dismiss("dev-critical-announcement", 1)
    const dismissedState = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })
    expect(
      dismissedState.view.dismissedNotices.map((notice) => notice.id),
    ).toContain("dev-critical-announcement")

    await productAnnouncementService.restore("dev-critical-announcement")

    const restoredState = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })
    expect(
      restoredState.view.activeNotices.map((notice) => notice.id),
    ).toContain("dev-critical-announcement")
    expect(restoredState.view.primaryRiskNotice?.id).toBe(
      "dev-critical-announcement",
    )
  })

  it("prefers local bundled announcements over cached copies in development", async () => {
    vi.stubEnv("MODE", "development")
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = Date.parse("2026-06-06T00:00:00Z")
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [
          {
            id: "bundled-notice",
            revision: 1,
            severity: "warning",
            priority: 1,
            affectedVersions: ">=3.0.0",
            startsAt: "2026-01-01T00:00:00Z",
            expiresAt: "2027-01-01T00:00:00Z",
            content: {
              "zh-CN": {
                title: "Cached notice",
                message: "Cached remote content",
              },
            },
          },
        ],
      }
    })

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(
      state.view.notices.filter((notice) => notice.id === "bundled-notice"),
    ).toEqual([
      expect.objectContaining({
        title: "Bundled notice",
        message: "Bundled fallback notice",
      }),
    ])
  })

  it("keeps valid cached notices when sibling ids are malformed", async () => {
    vi.stubEnv("MODE", "development")
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = Date.parse("2026-06-06T00:00:00Z")
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [
          null,
          { id: 123 },
          { id: "   " },
          {
            id: "cached-info",
            revision: 1,
            severity: "info",
            priority: 1,
            affectedVersions: "*",
            startsAt: "2026-01-01T00:00:00Z",
            expiresAt: "2027-01-01T00:00:00Z",
            content: {
              "zh-CN": {
                title: "Cached info",
                message: "Cached remote notice",
              },
            },
          },
        ],
      }
    })

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices.map((notice) => notice.id)).toEqual([
      "dev-critical-announcement",
      "bundled-notice",
      "cached-info",
    ])
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      cachedFeed: {
        announcements: expect.arrayContaining([
          null,
          { id: 123 },
          { id: "   " },
        ]),
      },
    })
  })

  it("ignores whitespace-only dismiss ids", async () => {
    await productAnnouncementService.dismiss("   ", 2)

    const state = await productAnnouncementStorage.getState()
    expect(state.dismissed).toEqual({})
  })

  it("treats unsupported HTTP 200 remote feeds as refresh failures", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        schemaVersion: 999,
        defaultLocale: "zh-CN",
        announcements: [],
      }),
    })

    await expect(
      productAnnouncementService.refreshRemoteFeed(123),
    ).resolves.toBe(false)

    const state = await productAnnouncementStorage.getState()
    expect(state.lastFetchedAt).toBeUndefined()
    expect(state.cachedFeed).toBeUndefined()
  })

  it("treats non-success remote responses as refresh failures", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => {
        throw new Error("body should not be read")
      },
    })

    await expect(
      productAnnouncementService.refreshRemoteFeed(123),
    ).resolves.toBe(false)

    const state = await productAnnouncementStorage.getState()
    expect(state.lastFetchedAt).toBeUndefined()
    expect(state.cachedFeed).toBeUndefined()
  })

  it("treats malformed HTTP 200 remote feeds as refresh failures", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: "not-an-array",
      }),
    })

    await expect(
      productAnnouncementService.refreshRemoteFeed(123),
    ).resolves.toBe(false)

    const state = await productAnnouncementStorage.getState()
    expect(state.lastFetchedAt).toBeUndefined()
    expect(state.cachedFeed).toBeUndefined()
  })

  it("times out a stuck remote refresh and clears the single-flight promise", async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_, init?: RequestInit) => {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"))
        })
      })
    })

    try {
      const refresh = productAnnouncementService.refreshRemoteFeed(123)

      await vi.advanceTimersByTimeAsync(15_000)

      await expect(refresh).resolves.toBe(false)
      expect((productAnnouncementService as any).refreshPromise).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("falls back to bundled notices when persisted cached feed is malformed", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = 100
      state.cachedFeed = {
        schemaVersion: 999,
        defaultLocale: "zh-CN",
        announcements: [],
      }
    })

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices).toMatchObject([{ id: "bundled-notice" }])
    expect(state.lastFetchedAt).toBe(100)
  })

  it("falls back to bundled notices when persisted cached feed has malformed shape", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = 100
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: "not-an-array",
      }
    })

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices).toMatchObject([{ id: "bundled-notice" }])
    expect(state.lastFetchedAt).toBe(100)
  })

  it.each([undefined, []])(
    "keeps remote notices in development when the bundle is empty (targets: %j)",
    async (targetedAnnouncements) => {
      vi.stubEnv("MODE", "development")
      vi.stubEnv("BROWSER", "firefox")
      const fixture: RawProductAnnouncementFeed = bundledFeed
      const original = { ...fixture }
      Object.assign(fixture, {
        announcements: [],
        targetedAnnouncements,
        _examples: { devAnnouncements: [] },
      })
      try {
        const now = Date.parse("2026-12-01T00:00:00Z")
        fetchMock.mockResolvedValue({
          ok: true,
          json: async () => browserTargetingFeed,
        })
        await productAnnouncementService.refreshRemoteFeed(now)

        const { view } = await productAnnouncementService.getCurrentState({
          locale: "en",
          currentVersion: "4.13.0",
          now,
        })
        expect(view.notices.map(({ id }) => id)).toEqual([
          "firefox-only",
          "general",
        ])
        expect(view.activeRiskCount).toBe(1)
      } finally {
        Object.assign(fixture, original)
      }
    },
  )

  it("injects bundled development examples only in development mode", async () => {
    vi.stubEnv("MODE", "development")

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices.map((notice) => notice.id)).toEqual([
      "dev-critical-announcement",
      "bundled-notice",
    ])
    expect(state.view.primaryRiskNotice?.id).toBe("dev-critical-announcement")
  })

  it("merges local bundled and cached remote notices in development mode", async () => {
    vi.stubEnv("MODE", "development")
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = 100
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [
          {
            id: "cached-info",
            revision: 1,
            severity: "info",
            priority: 1,
            affectedVersions: "*",
            startsAt: "2026-01-01T00:00:00Z",
            expiresAt: "2027-01-01T00:00:00Z",
            content: {
              "zh-CN": {
                title: "Cached info",
                message: "Cached remote notice",
              },
            },
          },
        ],
      }
    })

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices.map((notice) => notice.id)).toEqual([
      "dev-critical-announcement",
      "bundled-notice",
      "cached-info",
    ])
    await expect(productAnnouncementStorage.getState()).resolves.toMatchObject({
      cachedFeed: {
        announcements: [expect.objectContaining({ id: "cached-info" })],
      },
    })
  })

  it("does not inject bundled development examples outside development mode", async () => {
    vi.stubEnv("MODE", "production")

    const state = await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(state.view.notices.map((notice) => notice.id)).toEqual([
      "bundled-notice",
    ])
  })

  it("starts a non-blocking refresh when cache is missing", async () => {
    await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("starts a non-blocking refresh when cache is missing even with a fresh timestamp", async () => {
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = Date.parse("2026-06-06T00:00:00Z") - 1000
    })

    await productAnnouncementService.getCurrentState({
      locale: "zh-CN",
      currentVersion: "3.44.0",
      now: Date.parse("2026-06-06T00:00:00Z"),
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("starts a single non-blocking refresh for concurrent stale reads", async () => {
    let resolveFetch!: (value: unknown) => void
    const fetchDeferred = new Promise((resolve) => {
      resolveFetch = resolve
    })
    fetchMock.mockReturnValue(fetchDeferred)
    await productAnnouncementStorage.updateState((state) => {
      state.lastFetchedAt = 100
      state.cachedFeed = {
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [],
      }
    })

    await Promise.all([
      productAnnouncementService.getCurrentState({
        locale: "zh-CN",
        currentVersion: "3.44.0",
        now: Date.parse("2026-06-06T00:00:00Z"),
      }),
      productAnnouncementService.getCurrentState({
        locale: "zh-CN",
        currentVersion: "3.44.0",
        now: Date.parse("2026-06-06T00:00:00Z"),
      }),
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    resolveFetch({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        defaultLocale: "zh-CN",
        announcements: [],
      }),
    })
    await vi.waitFor(() => {
      expect((productAnnouncementService as any).refreshPromise).toBeNull()
    })
  })

  it("initializes once and triggers the initial refresh path", async () => {
    const service = new (
      productAnnouncementService as any
    ).constructor() as typeof productAnnouncementService

    await service.initialize()
    await service.initialize()

    expect(browserApiMocks.onAlarm).toHaveBeenCalledTimes(1)
    expect(browserApiMocks.getAlarm).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("ignores unrelated alarms and creates the refresh alarm when missing", async () => {
    browserApiMocks.getAlarm.mockResolvedValue(null)

    await productAnnouncementService.initialize()

    const alarmHandler = browserApiMocks.onAlarm.mock.calls[0]?.[0]
    await alarmHandler({ name: "other-alarm" })

    expect(browserApiMocks.createAlarm).toHaveBeenCalledWith(
      PRODUCT_ANNOUNCEMENT_REFRESH_ALARM,
      {
        delayInMinutes: 720,
        periodInMinutes: 720,
      },
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("refreshes the remote feed when the product announcement alarm fires", async () => {
    await productAnnouncementService.initialize()
    await vi.waitFor(() => {
      expect((productAnnouncementService as any).refreshPromise).toBeNull()
    })

    const alarmHandler = browserApiMocks.onAlarm.mock.calls[0]?.[0]
    await alarmHandler({ name: PRODUCT_ANNOUNCEMENT_REFRESH_ALARM })

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
