import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { atIndex } from "~~/tests/test-utils/indexedAccess"

const {
  applyActionClickBehaviorMock,
  getPreferencesMock,
  getPreferencesStrictMock,
  getAllAccountsMock,
  exportAccountDataMock,
  importAccountDataMock,
  initializeCookieInterceptorsMock,
  initializeServicesMock,
  loggerErrorMock,
  loggerWarnMock,
  migrateAccountsConfigMock,
  reclaimOrphanedTempPagesMock,
  rotateTempPageBrowserSessionMock,
  setupActionClickBehaviorListenerMock,
  setupAddJobsMock,
  setupTempPageReclaimRetryListenerMock,
  setupCheckInFeedbackTabHintsMock,
  triggerStartupSettingsSnapshotMock,
  triggerStartupShieldBypassDailySummaryMock,
  triggerStartupSiteEcosystemSnapshotMock,
  triggerStartupSponsorRecommendationsDailySummaryMock,
} = vi.hoisted(() => ({
  applyActionClickBehaviorMock: vi.fn(),
  getPreferencesMock: vi.fn(),
  getPreferencesStrictMock: vi.fn(),
  getAllAccountsMock: vi.fn(),
  exportAccountDataMock: vi.fn(),
  importAccountDataMock: vi.fn(),
  initializeCookieInterceptorsMock: vi.fn(),
  initializeServicesMock: vi.fn(),
  loggerErrorMock: vi.fn(),
  loggerWarnMock: vi.fn(),
  migrateAccountsConfigMock: vi.fn(),
  reclaimOrphanedTempPagesMock: vi.fn(),
  rotateTempPageBrowserSessionMock: vi.fn(),
  setupActionClickBehaviorListenerMock: vi.fn(),
  setupAddJobsMock: vi.fn(),
  setupTempPageReclaimRetryListenerMock: vi.fn(),
  setupCheckInFeedbackTabHintsMock: vi.fn(),
  triggerStartupSettingsSnapshotMock: vi.fn(),
  triggerStartupShieldBypassDailySummaryMock: vi.fn(),
  triggerStartupSiteEcosystemSnapshotMock: vi.fn(),
  triggerStartupSponsorRecommendationsDailySummaryMock: vi.fn(),
}))

const originalBrowser = (globalThis as any).browser

describe("background onSuspend temp-context cleanup", () => {
  let onInstalledListener:
    ((details: { reason: string }) => void | Promise<void>) | undefined
  let onStartupListener: (() => void | Promise<void>) | undefined
  let onSuspendListener: (() => void | Promise<void>) | undefined
  let cleanupTempContextsOnSuspendMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    onInstalledListener = undefined
    onStartupListener = undefined
    onSuspendListener = undefined
    cleanupTempContextsOnSuspendMock = vi.fn().mockResolvedValue(undefined)
    setupAddJobsMock.mockReset()
    applyActionClickBehaviorMock.mockReset().mockResolvedValue(undefined)
    getPreferencesMock.mockReset().mockResolvedValue({
      actionClickBehavior: "popup",
    })
    getPreferencesStrictMock.mockReset().mockResolvedValue({
      actionClickBehavior: "popup",
    })
    getAllAccountsMock.mockReset().mockResolvedValue([])
    exportAccountDataMock.mockReset().mockResolvedValue({ accounts: [] })
    importAccountDataMock.mockReset().mockResolvedValue(undefined)
    migrateAccountsConfigMock.mockReset().mockImplementation((accounts) => ({
      accounts,
      migratedCount: 0,
    }))
    initializeCookieInterceptorsMock.mockReset().mockResolvedValue(undefined)
    initializeServicesMock.mockReset().mockResolvedValue(undefined)
    loggerErrorMock.mockReset()
    loggerWarnMock.mockReset()
    reclaimOrphanedTempPagesMock
      .mockReset()
      .mockResolvedValue({ outcomes: [], reclaimedCount: 0 })
    rotateTempPageBrowserSessionMock
      .mockReset()
      .mockResolvedValue("browser-session-1")
    setupActionClickBehaviorListenerMock.mockReset()
    setupTempPageReclaimRetryListenerMock.mockReset()
    setupCheckInFeedbackTabHintsMock.mockReset()
    triggerStartupSettingsSnapshotMock.mockReset()
    triggerStartupShieldBypassDailySummaryMock.mockReset()
    triggerStartupSiteEcosystemSnapshotMock.mockReset()
    triggerStartupSponsorRecommendationsDailySummaryMock.mockReset()

    vi.resetModules()
    ;(globalThis as any).browser = {
      runtime: {
        id: "test-extension-id",
      },
    }
    ;(globalThis as any).defineBackground = (factory: () => unknown) =>
      factory()

    vi.doMock("~/utils/browser/runtime", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/runtime")>()
      return {
        ...actual,
        getManifest: vi.fn(() => ({ version: "2.39.0" })),
        onInstalled: vi.fn(
          (listener: (details: { reason: string }) => void | Promise<void>) => {
            onInstalledListener = listener
          },
        ),
        onStartup: vi.fn((listener: () => void | Promise<void>) => {
          onStartupListener = listener
        }),
        onSuspend: vi.fn((listener: () => void | Promise<void>) => {
          onSuspendListener = listener
        }),
      }
    })

    vi.doMock("~/services/browsingContext/tempPage/runtime", () => ({
      cleanupTempContextsOnSuspend: cleanupTempContextsOnSuspendMock,
      setupTempWindowListeners: vi.fn(),
    }))
    vi.doMock("~/entrypoints/background/tempContextReclamation", () => ({
      reclaimOrphanedTempPages: reclaimOrphanedTempPagesMock,
      rotateTempPageBrowserSession: rotateTempPageBrowserSessionMock,
      setupTempPageReclaimRetryListener: setupTempPageReclaimRetryListenerMock,
    }))
    vi.doMock(
      "~/services/accounts/accountKeyAutoProvisioning/runAddJobs",
      () => ({
        setupAddJobs: setupAddJobsMock,
      }),
    )
    vi.doMock("~/entrypoints/background/runtimeMessages", () => ({
      setupRuntimeMessageListeners: vi.fn(),
    }))
    vi.doMock("~/services/checkin/feedback/githubTab", () => ({
      setupCheckInFeedbackTabHints: setupCheckInFeedbackTabHintsMock,
    }))
    vi.doMock("~/services/preferences/runtime/contextMenus", () => ({
      setupContextMenus: vi.fn(),
    }))
    vi.doMock("~/entrypoints/background/cookieInterceptor", () => ({
      initializeCookieInterceptors: initializeCookieInterceptorsMock,
      setupCookieInterceptorListeners: vi.fn(),
    }))
    vi.doMock("~/entrypoints/background/devActionBranding", () => ({
      applyDevActionBranding: vi.fn().mockResolvedValue(undefined),
    }))
    vi.doMock("~/entrypoints/background/servicesInit", () => ({
      initializeServices: initializeServicesMock,
    }))
    vi.doMock("~/services/preferences/runtime/actionClickBehavior", () => ({
      applyActionClickBehavior: applyActionClickBehaviorMock,
      setupActionClickBehaviorListener: setupActionClickBehaviorListenerMock,
    }))
    vi.doMock("~/services/productAnalytics/runtime/runtime", () => ({
      setupProductAnalyticsAccountChangeListener: vi.fn(),
      setupProductAnalyticsPreferencesChangeListener: vi.fn(),
      triggerStartupSettingsSnapshot: triggerStartupSettingsSnapshotMock,
      triggerStartupShieldBypassDailySummary:
        triggerStartupShieldBypassDailySummaryMock,
      triggerStartupSiteEcosystemSnapshot:
        triggerStartupSiteEcosystemSnapshotMock,
      triggerStartupSponsorRecommendationsDailySummary:
        triggerStartupSponsorRecommendationsDailySummaryMock,
    }))
    vi.doMock("~/services/preferences/userPreferences", () => ({
      userPreferences: {
        getPreferences: getPreferencesMock,
        getPreferencesStrict: getPreferencesStrictMock,
      },
    }))
    vi.doMock("~/services/tags/tagStorage", () => ({
      tagStorage: {
        ensureLegacyMigration: vi.fn().mockResolvedValue(undefined),
      },
    }))
    vi.doMock("~/services/accounts/accountStorage/accountQueries", () => ({
      accountQueries: { getAllAccounts: getAllAccountsMock },
    }))
    vi.doMock("~/services/accounts/accountStorage/accountDataTransfer", () => ({
      accountDataTransfer: {
        exportData: exportAccountDataMock,
        importData: importAccountDataMock,
      },
    }))
    vi.doMock("~/services/accounts/migrations/accountDataMigration", () => ({
      migrateAccountsConfig: migrateAccountsConfigMock,
    }))
    vi.doMock("~/services/permissions/permissionManager", () => ({
      OPTIONAL_PERMISSIONS: [],
      hasPermissions: vi.fn().mockResolvedValue(true),
    }))
    vi.doMock("~/services/permissions/optionalPermissionState", () => ({
      hasNewOptionalPermissions: vi.fn().mockResolvedValue(false),
      setLastSeenOptionalPermissions: vi.fn().mockResolvedValue(undefined),
    }))
    vi.doMock("~/services/updates/changelogOnUpdateState", () => ({
      changelogOnUpdateState: {
        setPendingVersion: vi.fn().mockResolvedValue(undefined),
      },
    }))
    vi.doMock("~/utils/core/logger", () => ({
      setLogHistoryWriter: vi.fn(),
      createLogger: vi.fn(() => ({
        debug: vi.fn(),
        error: loggerErrorMock,
        info: vi.fn(),
        warn: loggerWarnMock,
      })),
    }))
    vi.doMock("~/utils/navigation/optionsPage", () => ({
      openOrFocusOptionsMenuItem: vi.fn(),
    }))
  })

  afterEach(() => {
    ;(globalThis as any).browser = originalBrowser
    delete (globalThis as any).defineBackground

    vi.doUnmock("~/utils/browser/extensionStorage")
    vi.doUnmock("~/utils/browser/tabs")
    vi.doUnmock("~/utils/browser/windows")
    vi.doUnmock("~/utils/browser/runtimeMessages")
    vi.doUnmock("~/utils/browser/runtime")
    vi.doUnmock("~/utils/browser/bookmarks")
    vi.doUnmock("~/utils/browser/storage")
    vi.doUnmock("~/utils/browser/sidePanel")
    vi.doUnmock("~/utils/browser/alarms")
    vi.doUnmock("~/utils/browser/notifications")
    vi.doUnmock("~/utils/browser/contextMenus")
    vi.doUnmock("~/utils/browser/cookies")
    vi.doUnmock("~/utils/browser/action")
    vi.doUnmock("~/utils/browser/permissions")
    vi.doUnmock("~/services/browsingContext/tempPage/runtime")
    vi.doUnmock("~/entrypoints/background/tempContextReclamation")
    vi.doUnmock("~/services/accounts/accountKeyAutoProvisioning/runAddJobs")
    vi.doUnmock("~/entrypoints/background/runtimeMessages")
    vi.doUnmock("~/services/checkin/feedback/githubTab")
    vi.doUnmock("~/services/preferences/runtime/contextMenus")
    vi.doUnmock("~/entrypoints/background/cookieInterceptor")
    vi.doUnmock("~/entrypoints/background/devActionBranding")
    vi.doUnmock("~/entrypoints/background/servicesInit")
    vi.doUnmock("~/services/preferences/runtime/actionClickBehavior")
    vi.doUnmock("~/services/productAnalytics/runtime/runtime")
    vi.doUnmock("~/services/preferences/userPreferences")
    vi.doUnmock("~/services/tags/tagStorage")
    vi.doUnmock("~/services/accounts/accountStorage/accountQueries")
    vi.doUnmock("~/services/accounts/accountStorage/accountDataTransfer")
    vi.doUnmock("~/services/accounts/migrations/accountDataMigration")
    vi.doUnmock("~/services/permissions/permissionManager")
    vi.doUnmock("~/services/permissions/optionalPermissionState")
    vi.doUnmock("~/services/updates/changelogOnUpdateState")
    vi.doUnmock("~/utils/core/logger")
    vi.doUnmock("~/utils/navigation/optionsPage")

    vi.resetModules()
    vi.restoreAllMocks()
  })

  it("registers runtime.onSuspend and delegates to temp-context cleanup", async () => {
    await import("~/entrypoints/background/index")

    expect(onSuspendListener).toBeTypeOf("function")

    onSuspendListener?.()

    expect(cleanupTempContextsOnSuspendMock).toHaveBeenCalledTimes(1)
  })

  it("registers the reclamation retry listener during background startup", async () => {
    await import("~/entrypoints/background/index")

    // Registered synchronously, before any await, so an alarm that woke this
    // worker is handled in the same activation.
    expect(setupTempPageReclaimRetryListenerMock).toHaveBeenCalledTimes(1)
    expect(setupCheckInFeedbackTabHintsMock).toHaveBeenCalledTimes(1)
  })

  it("can execute a native check-in task from background startup without runtime messaging", async () => {
    const result = { success: true, reason: "clicked" }
    const sendRuntimeMessage = vi.fn().mockResolvedValue(undefined)
    vi.doMock("~/utils/browser/runtimeMessages", () => ({ sendRuntimeMessage }))
    vi.doMock("~/entrypoints/background/protectionBypassCoordinator", () => ({
      protectionBypassCoordinator: { execute: async () => result },
    }))

    try {
      await import("~/entrypoints/background/index")
      const { tempWindowTriggerCheckinPageAction } =
        await import("~/utils/browser/tempWindowFetch")

      await expect(
        tempWindowTriggerCheckinPageAction({
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          siteType: "new-api",
          expectedUserId: "42",
          protectionBypassExecution: {
            version: 2,
            kind: "user_command",
            command: "manual_checkin",
            surface: "options",
          },
        }),
      ).resolves.toEqual(result)
      expect(sendRuntimeMessage).not.toHaveBeenCalled()
    } finally {
      vi.doUnmock("~/entrypoints/background/protectionBypassCoordinator")
    }
  })

  it("starts a new temp-page browser session on browser startup", async () => {
    await import("~/entrypoints/background/index")

    expect(onStartupListener).toBeTypeOf("function")
    await onStartupListener?.()

    expect(rotateTempPageBrowserSessionMock).toHaveBeenCalledTimes(1)
  })

  it("waits for browser-start rotation before the first orphan sweep", async () => {
    let finishRotation!: (session: string) => void
    let finishServices!: () => void
    initializeServicesMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishServices = resolve
      }),
    )
    rotateTempPageBrowserSessionMock.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finishRotation = resolve
      }),
    )

    await import("~/entrypoints/background/index")
    const startup = onStartupListener?.()
    finishServices()
    await vi.waitFor(() => {
      expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
    })
    expect(reclaimOrphanedTempPagesMock).not.toHaveBeenCalled()

    finishRotation("browser-session-2")
    await startup
    await vi.waitFor(() => {
      expect(reclaimOrphanedTempPagesMock).toHaveBeenCalledTimes(1)
    })
  })

  it("logs a failed browser-session rotation and continues startup", async () => {
    const failure = new Error("storage unavailable")
    rotateTempPageBrowserSessionMock.mockRejectedValueOnce(failure)

    await import("~/entrypoints/background/index")
    await onStartupListener?.()

    expect(loggerWarnMock).toHaveBeenCalledWith(
      "Failed to start a new temp-page browser session",
      failure,
    )
    await vi.waitFor(() => {
      expect(reclaimOrphanedTempPagesMock).toHaveBeenCalledTimes(1)
    })
  })

  it("reclaims temporary pages left behind by the previous worker on every start", async () => {
    await import("~/entrypoints/background/index")

    await vi.waitFor(() => {
      expect(reclaimOrphanedTempPagesMock).toHaveBeenCalledTimes(1)
    })
    expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
  })

  it("keeps background startup alive when reclamation fails", async () => {
    const reclamationError = new Error("reclamation failed")
    reclaimOrphanedTempPagesMock.mockRejectedValueOnce(reclamationError)

    await import("~/entrypoints/background/index")

    await vi.waitFor(() => {
      expect(loggerWarnMock).toHaveBeenCalledWith(
        "Failed to reclaim orphaned temporary pages",
        reclamationError,
      )
    })
    expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
  })

  it("preserves the full account envelope while installing migrated accounts", async () => {
    const accounts = [{ id: "legacy-account" }]
    const migrated = [{ id: "migrated-account" }]
    const exportedEnvelope = {
      accounts,
      bookmarks: [{ id: "bookmark-1" }],
      pinnedAccountIds: ["legacy-account", "bookmark-1"],
      orderedAccountIds: ["bookmark-1", "legacy-account"],
      deletedEntryRecords: { removed: { deletedAt: 1 } },
    }
    getAllAccountsMock.mockResolvedValue(accounts)
    migrateAccountsConfigMock.mockReturnValue({
      accounts: migrated,
      migratedCount: 1,
    })
    exportAccountDataMock.mockResolvedValue(exportedEnvelope)

    await import("~/entrypoints/background/index")
    expect(onInstalledListener).toBeTypeOf("function")

    await onInstalledListener?.({ reason: "install" })

    expect(importAccountDataMock).toHaveBeenCalledWith({
      ...exportedEnvelope,
      accounts: migrated,
    })
  })

  it("registers toolbar clicks and starts services before background startup awaits", async () => {
    await import("~/entrypoints/background/index")
    expect(setupAddJobsMock).toHaveBeenCalledTimes(1)

    await vi.waitFor(() => {
      expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
    })
    expect(setupActionClickBehaviorListenerMock).toHaveBeenCalledTimes(1)
    expect(
      setupActionClickBehaviorListenerMock.mock.invocationCallOrder[0],
    ).toBeLessThan(atIndex(initializeServicesMock.mock.invocationCallOrder, 0))
    expect(initializeServicesMock.mock.invocationCallOrder[0]).toBeLessThan(
      atIndex(getPreferencesStrictMock.mock.invocationCallOrder, 0),
    )
    expect(applyActionClickBehaviorMock).toHaveBeenCalledWith("popup")
  })

  it("continues background startup when toolbar reconciliation fails", async () => {
    applyActionClickBehaviorMock.mockRejectedValueOnce(
      new Error("toolbar projection failed"),
    )

    await import("~/entrypoints/background/index")

    await vi.waitFor(() => {
      expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
    })

    expect(initializeServicesMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupSiteEcosystemSnapshotMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupSettingsSnapshotMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupShieldBypassDailySummaryMock).toHaveBeenCalledTimes(1)
    expect(
      triggerStartupSponsorRecommendationsDailySummaryMock,
    ).toHaveBeenCalledTimes(1)
  })

  it("continues background startup when strict toolbar preference storage fails", async () => {
    const storageError = new Error("preference storage unavailable")
    getPreferencesStrictMock.mockRejectedValueOnce(storageError)

    await import("~/entrypoints/background/index")

    await vi.waitFor(() => {
      expect(initializeCookieInterceptorsMock).toHaveBeenCalledTimes(1)
    })

    expect(applyActionClickBehaviorMock).not.toHaveBeenCalled()
    expect(initializeServicesMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupSiteEcosystemSnapshotMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupSettingsSnapshotMock).toHaveBeenCalledTimes(1)
    expect(triggerStartupShieldBypassDailySummaryMock).toHaveBeenCalledTimes(1)
    expect(
      triggerStartupSponsorRecommendationsDailySummaryMock,
    ).toHaveBeenCalledTimes(1)
    expect(loggerWarnMock).toHaveBeenCalledWith(
      "Failed to reconcile toolbar action click behavior",
      storageError,
    )
  })

  it("logs an essential service initialization failure without an unhandled rejection", async () => {
    const serviceInitializationError = new Error(
      "service initialization failed",
    )
    initializeServicesMock.mockRejectedValueOnce(serviceInitializationError)
    getPreferencesStrictMock.mockImplementationOnce(() => new Promise(() => {}))

    await import("~/entrypoints/background/index")

    await vi.waitFor(() => {
      expect(loggerErrorMock).toHaveBeenCalledWith(
        "Failed to initialize background startup",
        serviceInitializationError,
      )
    })

    expect(initializeCookieInterceptorsMock).not.toHaveBeenCalled()
  })
})
