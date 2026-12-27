import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { setupRuntimeMessageListeners } from "~/entrypoints/background/runtimeMessages"
import { setupAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/runAddJobs"
import { accountDataTransfer } from "~/services/accounts/accountStorage/accountDataTransfer"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { migrateAccountsConfig } from "~/services/accounts/migrations/accountDataMigration"
import {
  cleanupTempContextsOnSuspend,
  setupTempWindowListeners,
} from "~/services/browsingContext/tempPage/runtime"
import { setupCheckInFeedbackTabHints } from "~/services/checkin/feedback/githubTab"
import { appendLogHistory } from "~/services/logging/logHistory"
import {
  hasNewOptionalPermissions,
  setLastSeenOptionalPermissions,
} from "~/services/permissions/optionalPermissionState"
import {
  hasPermissions,
  OPTIONAL_PERMISSIONS,
} from "~/services/permissions/permissionManager"
import { TOOLBAR_ACTION_CLICK_BEHAVIORS } from "~/services/preferences/preferencesSchema"
import {
  applyActionClickBehavior,
  setupActionClickBehaviorListener,
} from "~/services/preferences/runtime/actionClickBehavior"
import { setupContextMenus } from "~/services/preferences/runtime/contextMenus"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  setupProductAnalyticsAccountChangeListener,
  setupProductAnalyticsPreferencesChangeListener,
  triggerStartupSettingsSnapshot,
  triggerStartupShieldBypassDailySummary,
  triggerStartupSiteEcosystemSnapshot,
  triggerStartupSponsorRecommendationsDailySummary,
} from "~/services/productAnalytics/runtime/runtime"
import { tagStorage } from "~/services/tags/tagStorage"
import { uninstallSurveyService } from "~/services/uninstallSurvey/uninstallSurvey"
import { changelogOnUpdateState } from "~/services/updates/changelogOnUpdateState"
import {
  compareDottedVersions,
  normalizeDottedVersion,
} from "~/services/updates/versionComparison"
import {
  getExtensionVersion,
  getRuntimeId,
  onInstalled,
  onStartup,
  onSuspend,
} from "~/utils/browser/runtime"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { isTestMode } from "~/utils/core/environment"
import { createLogger, setLogHistoryWriter } from "~/utils/core/logger"
import { openOrFocusOptionsMenuItem } from "~/utils/navigation/optionsPage"

import {
  initializeCookieInterceptors,
  setupCookieInterceptorListeners,
} from "./cookieInterceptor"
import { applyDevActionBranding } from "./devActionBranding"
import { protectionBypassCoordinator } from "./protectionBypassCoordinator"
import { initializeServices } from "./servicesInit"
import {
  reclaimOrphanedTempPages,
  rotateTempPageBrowserSession,
  setupTempPageReclaimRetryListener,
} from "./tempContextReclamation"

/**
 * Unified logger scoped to the background entrypoint and lifecycle hooks.
 */
const logger = createLogger("BackgroundEntrypoint")

let browserStartupRotation: Promise<unknown> | undefined

/**
 * Test-mode builds should not auto-open install/update permission onboarding,
 * otherwise E2E suites inherit unrelated tabs/dialogs from the background
 * lifecycle before they can drive a target page.
 */
function shouldAutoOpenPermissionsOnboarding(): boolean {
  return !isTestMode()
}

export default defineBackground(() => {
  registerBackgroundProtectionBypassExecutor(protectionBypassCoordinator)
  setLogHistoryWriter(appendLogHistory)
  logger.debug("Hello background", { id: getRuntimeId() })

  setupActionClickBehaviorListener()

  // Apply dev-only branding early so the toolbar action is visually distinguishable.
  void applyDevActionBranding()

  /**
   * 设置各种事件监听器
   */
  setupCheckInFeedbackTabHints()
  setupRuntimeMessageListeners()
  setupAddJobs()
  void import("~/services/devBridge/nativeHost")
    .then(({ setupDevBridge }) => setupDevBridge())
    .catch((error) => logger.warn("Developer bridge setup failed", error))
  setupTempWindowListeners()
  // Registered before the first await so an alarm wake is handled in this
  // activation rather than the next one.
  setupTempPageReclaimRetryListener()
  setupCookieInterceptorListeners()
  setupContextMenus()
  setupProductAnalyticsAccountChangeListener()
  setupProductAnalyticsPreferencesChangeListener()

  /**
   * 监听插件安装/更新事件
   * 进行配置迁移和服务初始化
   */
  onInstalled(async (details) => {
    logger.info("插件安装/更新，初始化自动刷新服务和 WebDAV 自动同步服务")

    try {
      // Important: await initialization so MV3 service workers keep the install/update event alive.
      // If the worker stops early, alarm-based schedulers may not restore their schedules, which
      // can break features like auto check-in after updates.
      await initializeServices()

      if (details.reason === "install" || details.reason === "update") {
        logger.info("Triggering config migration", { reason: details.reason })

        // Migrate user preferences.
        await userPreferences.getPreferences()
        logger.info("User preferences migration completed")

        // Migrate legacy tag strings into global tag store + tagIds.
        await tagStorage.ensureLegacyMigration()
        logger.info("Tag store migration completed")

        // Load all accounts and migrate
        const accounts = await accountQueries.getAllAccounts()
        const { accounts: migrated, migratedCount } =
          migrateAccountsConfig(accounts)

        if (migratedCount > 0) {
          // Save migrated accounts back
          const config = await accountDataTransfer.exportData()
          await accountDataTransfer.importData({
            ...config,
            accounts: migrated,
          })
          logger.info("Account migration completed", { migratedCount })
        }

        if (
          details.reason === "install" &&
          OPTIONAL_PERMISSIONS.length > 0 &&
          shouldAutoOpenPermissionsOnboarding()
        ) {
          logger.info("First install detected, opening permissions onboarding")
          openOrFocusOptionsMenuItem(MENU_ITEM_IDS.OVERVIEW, {
            onboarding: "permissions",
          })
        } else if (
          details.reason === "install" &&
          OPTIONAL_PERMISSIONS.length > 0
        ) {
          logger.info(
            "First install detected in test build; skipping permissions onboarding auto-open",
          )
        }

        if (details.reason === "update") {
          const version = normalizeDottedVersion(getExtensionVersion(""))
          if (
            version &&
            (compareDottedVersions(version, details.previousVersion) ?? 1) > 0
          ) {
            await changelogOnUpdateState.setPendingVersion(version)
          }
        }

        if (details.reason === "update" && OPTIONAL_PERMISSIONS.length > 0) {
          const hasNew = await hasNewOptionalPermissions(OPTIONAL_PERMISSIONS)
          if (hasNew) {
            const allGranted = await hasPermissions(OPTIONAL_PERMISSIONS)
            if (allGranted) {
              // No missing permissions; refresh snapshot quietly.
              await setLastSeenOptionalPermissions(OPTIONAL_PERMISSIONS)
              logger.info(
                "New optional permissions detected but already granted; snapshot refreshed without prompting",
              )
            } else if (shouldAutoOpenPermissionsOnboarding()) {
              logger.info(
                "Update detected with new optional permissions; prompting user to re-confirm",
              )
              openOrFocusOptionsMenuItem(MENU_ITEM_IDS.OVERVIEW, {
                onboarding: "permissions",
                reason: "new-permissions",
              })
            } else {
              logger.info(
                "Update detected with new optional permissions in test build; skipping onboarding auto-open",
              )
            }
          } else {
            // Keep snapshot fresh on update when nothing new to prompt
            await setLastSeenOptionalPermissions(OPTIONAL_PERMISSIONS)
          }
        }
      }
    } catch (error) {
      logger.error("Failed to handle install/update initialization flow", error)
    }
  })

  /**
   * 监听浏览器启动事件
   *
   * Notes:
   * - Chrome may clear alarms on browser restart; re-initializing here ensures alarm schedules
   *   (auto check-in / model sync / WebDAV auto-sync / usage-history sync) are restored promptly.
   * - Awaiting prevents the MV3 service worker from going idle before schedules are reconciled.
   */
  onStartup(async () => {
    logger.info("浏览器启动，恢复后台服务与 alarms 调度")
    // A browser start begins a new session for temp-page ownership; tab ids do
    // not carry over, so markers from the previous one only get cleared.
    browserStartupRotation = rotateTempPageBrowserSession().catch((error) => {
      logger.warn("Failed to start a new temp-page browser session", error)
    })
    await browserStartupRotation
    try {
      await initializeServices()
    } catch (error) {
      logger.error("Failed to initialize services on startup", error)
    }
  })

  onSuspend(() => {
    // runtime.onSuspend cannot rely on awaited async work, so start the temp-context
    // sweep best-effort without changing the normal delayed request-release flow.
    void cleanupTempContextsOnSuspend().catch((error) => {
      logger.warn("Failed to cleanup temp contexts on suspend", error)
    })
  })

  void main().catch((error) => {
    logger.error("Failed to initialize background startup", error)
  })
})

/**
 * Entrypoint invoked at background startup.
 * Starts services before the first await so alarm listeners are registered during
 * MV3 startup, then awaits them before installing cookie interceptors.
 */
async function main() {
  const servicesInitialization = initializeServices()
  const toolbarReconciliation = (async () => {
    try {
      const prefs = await userPreferences.getPreferencesStrict()
      await applyActionClickBehavior(
        prefs.actionClickBehavior ?? TOOLBAR_ACTION_CLICK_BEHAVIORS.Popup,
      )
    } catch (error) {
      logger.warn("Failed to reconcile toolbar action click behavior", error)
    }
  })()

  await Promise.all([servicesInitialization, toolbarReconciliation])
  await initializeCookieInterceptors()
  triggerStartupSiteEcosystemSnapshot()
  triggerStartupSettingsSnapshot()
  triggerStartupShieldBypassDailySummary()
  triggerStartupSponsorRecommendationsDailySummary()
  // Runs after i18n initialization so the survey URL carries the active UI language.
  void uninstallSurveyService.refresh()
  // Runs on every worker activation, which is the recovery point for temp-window
  // closes lost to the previous worker's death. Never blocks startup.
  // The startup event can still be rotating the browser-session token here.
  if (browserStartupRotation) await browserStartupRotation
  void reclaimOrphanedTempPages().catch((error) => {
    logger.warn("Failed to reclaim orphaned temporary pages", error)
  })
}
