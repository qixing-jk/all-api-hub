import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { COOKIE_IMPORT_FAILURE_REASONS } from "~/constants/cookieImport"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { WEB_AI_API_CHECK_TARGET_IDS } from "~/features/BasicSettings/components/tabs/WebAiApiCheck/searchTargets"
import { setupAccountBrowserIdentityRateLimitMessaging } from "~/services/accountBrowserSession/identityRateLimit"
import { setupAccountKeyRepairMessagingListeners } from "~/services/accounts/accountKeyAutoProvisioning"
import { setupAutoRefreshMessagingListeners } from "~/services/accounts/refresh/autoRefreshService"
import { getAccountCookieCredential } from "~/services/accountSiteDefinitions/cookieSessions"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { getInternalTabIds } from "~/services/browsingContext/internalTabsBackground"
import { PAGE_CONTEXT } from "~/services/browsingContext/pageContext"
import { cancelTempCheckinFeedbackScan } from "~/services/browsingContext/tempPage/checkinFeedbackScan"
import { cancelTempCheckinPageDiscovery } from "~/services/browsingContext/tempPage/checkinPageDiscovery"
import {
  cancelTempWindowOpenRouterManagementKeyAction,
  markTempWindowOpenRouterManagementKeyDispatched,
} from "~/services/browsingContext/tempPage/openrouterManagementKeyAction"
import { handleCloseTempWindow } from "~/services/browsingContext/tempPage/runtime"
import { setupAutoCheckinMessagingListeners } from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { setupExternalCheckInMessagingListeners } from "~/services/checkin/externalCheckInService"
import {
  dismissCheckInFeedbackTabHint,
  openCheckInFeedbackIssueTab,
} from "~/services/checkin/feedback/githubTab"
import { setupDailyBalanceHistoryMessagingListeners } from "~/services/history/dailyBalanceHistory/scheduler"
import { setupUsageHistoryMessagingListeners } from "~/services/history/usageHistory/scheduler"
import { setupLdohSiteLookupMessagingListeners } from "~/services/integrations/ldohSiteLookup/background"
import {
  appendLogHistory,
  clearLogHistory,
} from "~/services/logging/logHistory"
import { setupChannelConfigMessagingListeners } from "~/services/managedSites/configuration/channelConfigHandlers"
import { parseNewApiOwnedSessionRequest } from "~/services/managedSites/newApiOwnedSession/contracts"
import { setupManagedSiteModelSyncMessagingListeners } from "~/services/models/modelSync"
import { setupTaskNotificationMessagingListeners } from "~/services/notifications/taskNotificationService"
import { setupPreferencesMessagingListeners } from "~/services/preferences/runtime/runtimePreferencesService"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { trackStarPromotionAction } from "~/services/productAnalytics/facts/starPromotion"
import { setupProductAnalyticsMessagingListeners } from "~/services/productAnalytics/runtime/runtime"
import { setupProductAnnouncementMessagingListeners } from "~/services/productAnnouncements/service"
import {
  isProtectionBypassExecution,
  isTempContextTask,
} from "~/services/protectionBypass/contracts"
import { setupRedemptionAssistMessagingListeners } from "~/services/redemption/redemptionAssist"
import { setupSiteAnnouncementsMessagingListeners } from "~/services/siteAnnouncements/runtimeMessages"
import { openStarPromotionRepository } from "~/services/starPromotion/openRepository"
import { classifyAllApiHubRepoPageUrl } from "~/services/starPromotion/repoPage"
import { starPromotionState } from "~/services/starPromotion/state"
import { setupReleaseUpdateMessagingListeners } from "~/services/updates/releaseUpdateService"
import { setupWebAiApiCheckMessagingListeners } from "~/services/verification/webAiApiCheck/background"
import { setupWebdavAutoSyncMessagingListeners } from "~/services/webdav/autoSync/webdavAutoSyncMessageHandlers"
import {
  getCookieHeaderForUrlResult,
  hasCookieReadPermissionForUrl,
} from "~/utils/browser/cookieHelper"
import { getAllCookieStores, hasCookieStoresAPI } from "~/utils/browser/cookies"
import { extractSessionCookieHeader } from "~/utils/browser/cookieString"
import { getRawExtensionApi } from "~/utils/browser/devApiExplorer"
import { containsPermissions } from "~/utils/browser/permissions"
import { getExtensionURL } from "~/utils/browser/runtime"
import { onRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"
import { openProtectionBypassHistory } from "~/utils/navigation"
import { openBugReportPage } from "~/utils/navigation/feedbackPages"
import { openOrFocusOptionsMenuItem } from "~/utils/navigation/optionsPage"

import { trackCookieInterceptorUrl } from "./cookieInterceptor"
import { protectionBypassCoordinator } from "./protectionBypassCoordinator"
import {
  handleTempContextDebugMessage,
  isTempContextDebugAction,
} from "./tempContextDebug"

/**
 * Unified logger scoped to background runtime message routing.
 */
const logger = createLogger("RuntimeMessages")

/**
 * Resolves the browser cookie store that should be used for a cookie import request.
 */
async function resolveCookieStoreIdFromImportRequest(
  request: Record<string, unknown>,
): Promise<string | undefined> {
  if (
    typeof request.cookieStoreId === "string" &&
    request.cookieStoreId.trim()
  ) {
    return request.cookieStoreId.trim()
  }

  if (
    typeof request.sourceTabId !== "number" ||
    request.sourceTabIncognito !== true ||
    !hasCookieStoresAPI()
  ) {
    return undefined
  }

  try {
    const cookieStores = await getAllCookieStores()
    return cookieStores.find((store) =>
      store.tabIds?.includes(request.sourceTabId as number),
    )?.id
  } catch (error) {
    logger.warn("Failed to resolve source tab cookie store", {
      error: getErrorMessage(error),
      sourceTabId: request.sourceTabId,
    })
    return undefined
  }
}

/**
 * Registers runtime message handlers for background scripts.
 * Routes browser.runtime messages to feature-specific handlers based on action prefixes.
 */
export function setupRuntimeMessageListeners() {
  setupAccountBrowserIdentityRateLimitMessaging()
  setupReleaseUpdateMessagingListeners()
  setupLdohSiteLookupMessagingListeners()
  setupTaskNotificationMessagingListeners()
  setupChannelConfigMessagingListeners()
  setupExternalCheckInMessagingListeners()
  setupAutoRefreshMessagingListeners()
  setupWebdavAutoSyncMessagingListeners()
  setupUsageHistoryMessagingListeners()
  setupDailyBalanceHistoryMessagingListeners()
  setupSiteAnnouncementsMessagingListeners()
  setupProductAnnouncementMessagingListeners()
  setupPreferencesMessagingListeners()
  setupManagedSiteModelSyncMessagingListeners()
  setupAccountKeyRepairMessagingListeners()
  setupAutoCheckinMessagingListeners()
  setupWebAiApiCheckMessagingListeners()
  setupRedemptionAssistMessagingListeners()
  setupProductAnalyticsMessagingListeners()

  // 处理来自 popup 的消息
  onRuntimeMessage((request, sender, sendResponse) => {
    try {
      const newApiOwnedSessionRequest = parseNewApiOwnedSessionRequest(request)
      if (newApiOwnedSessionRequest) {
        void import("~/services/managedSites/newApiOwnedSession/background")
          .then(({ handleNewApiOwnedSessionRequest }) =>
            handleNewApiOwnedSessionRequest(newApiOwnedSessionRequest),
          )
          .then(sendResponse)
          .catch((error) => {
            logger.warn("New API owned-session command failed", { error })
            sendResponse({ success: false })
          })
        return true
      }

      if (request.action === RuntimeActionIds.PermissionsCheck) {
        void containsPermissions(request.permissions)
          .then((hasPermission) => {
            sendResponse({ hasPermission })
          })
          .catch((error) => {
            sendResponse({
              hasPermission: false,
              error: getErrorMessage(error),
            })
          })
        return true
      }

      if (request.action === RuntimeActionIds.StarPromotionOpenRepository) {
        void openStarPromotionRepository().then((success) =>
          sendResponse({ success }),
        )
        return true
      }

      if (request.action === RuntimeActionIds.ContentStarPromotionReport) {
        // Only trust reports that originate from the All API Hub repository page.
        const fromRepoPage = classifyAllApiHubRepoPageUrl(sender.url) !== null
        if (!fromRepoPage || typeof request.starred !== "boolean") {
          sendResponse({ success: false })
          return true
        }

        void starPromotionState
          .recordGitHubStarState(request.starred, {
            starRemoved: request.starRemoved === true,
          })
          .then(() => {
            if (request.starred)
              trackStarPromotionAction(
                PRODUCT_ANALYTICS_ACTION_IDS.SuppressStarPromotionDetected,
                {
                  surfaceId:
                    PRODUCT_ANALYTICS_SURFACE_IDS.ContentRepositoryStarDetection,
                  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
                },
              )
            sendResponse({ success: true })
          })
          .catch(() => sendResponse({ success: false }))
        return true
      }

      if (request.action === RuntimeActionIds.LogHistoryClear) {
        void clearLogHistory()
          .then(() => sendResponse({ success: true }))
          .catch(() => sendResponse({ success: false }))
        return true
      }

      if (request.action === RuntimeActionIds.CloudflareGuardLog) {
        if (request.logEntry) {
          void appendLogHistory(request.logEntry)
            .then(() => sendResponse({ success: true }))
            .catch(() => sendResponse({ success: false }))
          return true
        }
        try {
          const isAccountDiagnostic =
            request.details?.diagnosticScope === "account_detection"
          const log =
            isAccountDiagnostic && request.event === "detection_finished"
              ? logger.info
              : logger.debug
          log(isAccountDiagnostic ? "AccountDetectionRelay" : "CFGuardRelay", {
            event: request.event ?? null,
            requestId: request?.details?.requestId ?? null,
            details: request.details ?? null,
            sender: {
              tabId: sender?.tab?.id ?? null,
              frameId: sender?.frameId ?? null,
              url: sender?.url ?? null,
            },
          })
        } catch {
          // ignore logging errors
        }

        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.ProtectionBypassExecuteTask) {
        // Plain command intent is accepted only from internal extension
        // messaging. Reassess this trust boundary before adding
        // externally_connectable, onMessageExternal, or onConnectExternal.
        if (
          !isProtectionBypassExecution(request.execution) ||
          !isTempContextTask(request.task)
        ) {
          sendResponse({
            success: false,
            error: t("messages:background.tempWindowPolicyContextInvalid"),
            code: API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID,
          })
          return true
        }
        void protectionBypassCoordinator
          .execute({ task: request.task, execution: request.execution })
          .then(sendResponse)
          .catch((error) => {
            sendResponse({ success: false, error: getErrorMessage(error) })
          })
        return true
      }

      if (request.action === RuntimeActionIds.CancelCheckinFeedbackScan) {
        cancelTempCheckinFeedbackScan(
          typeof request.requestId === "string" ? request.requestId : "",
        )
        sendResponse({ success: true })
        return true
      }
      if (request.action === RuntimeActionIds.CancelCheckinPageDiscovery) {
        cancelTempCheckinPageDiscovery(
          typeof request.requestId === "string" ? request.requestId : "",
        )
        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.CloseTempWindow) {
        void handleCloseTempWindow(request, sendResponse)
        return true
      }

      if (request.action === RuntimeActionIds.GetInternalTabIds) {
        if (
          !Array.isArray(request.tabIds) ||
          !request.tabIds.every(
            (id: unknown) =>
              typeof id === "number" && Number.isSafeInteger(id) && id >= 0,
          )
        ) {
          sendResponse({ success: false })
          return true
        }
        void getInternalTabIds(request.tabIds)
          .then((tabIds) => sendResponse({ success: true, tabIds }))
          .catch((error) => {
            logger.warn("Unable to confirm internal tab ownership", { error })
            sendResponse({ success: false })
          })
        return true
      }

      if (request.action === RuntimeActionIds.GetSenderPageContext) {
        const tabId = sender.tab?.id
        if (
          typeof tabId !== "number" ||
          !Number.isSafeInteger(tabId) ||
          tabId < 0
        ) {
          sendResponse({ success: false, pageContext: PAGE_CONTEXT.Unknown })
          return true
        }
        void getInternalTabIds([tabId])
          .then((ids) =>
            sendResponse({
              success: true,
              pageContext: ids.includes(tabId)
                ? PAGE_CONTEXT.Internal
                : PAGE_CONTEXT.Ordinary,
            }),
          )
          .catch(() =>
            sendResponse({ success: false, pageContext: PAGE_CONTEXT.Unknown }),
          )
        return true
      }

      if (
        request.action ===
        RuntimeActionIds.TempWindowCancelOpenRouterManagementKeyAction
      ) {
        const requestId =
          typeof request.requestId === "string" ? request.requestId : ""
        sendResponse(cancelTempWindowOpenRouterManagementKeyAction(requestId))
        return true
      }

      if (
        request.action ===
        RuntimeActionIds.TempWindowOpenRouterManagementKeyDispatched
      ) {
        const requestId =
          typeof request.requestId === "string" ? request.requestId : ""
        const marked =
          markTempWindowOpenRouterManagementKeyDispatched(requestId)
        sendResponse({ requestId, marked })
        return true
      }

      if (request.action === RuntimeActionIds.CookieInterceptorTrackUrl) {
        logger.debug("Runtime action", {
          action: RuntimeActionIds.CookieInterceptorTrackUrl,
          url: request.url,
          ttlMs: request.ttlMs,
        })
        void trackCookieInterceptorUrl(request.url, request.ttlMs)
          .then(() => {
            sendResponse({ success: true })
          })
          .catch((error) => {
            sendResponse({ success: false, error: getErrorMessage(error) })
          })
        return true
      }

      if (
        request.action ===
        RuntimeActionIds.AccountDialogImportCookieAuthSessionCookie
      ) {
        void (async () => {
          try {
            const hasCookiePermission = await hasCookieReadPermissionForUrl(
              request.url,
            )

            if (!hasCookiePermission) {
              sendResponse({
                success: false,
                errorCode: COOKIE_IMPORT_FAILURE_REASONS.PermissionDenied,
              })
              return
            }

            const cookieStoreId =
              await resolveCookieStoreIdFromImportRequest(request)
            const result = await getCookieHeaderForUrlResult(request.url, {
              includeSession: true,
              ...(cookieStoreId ? { storeId: cookieStoreId } : {}),
            })
            const sessionHeader = extractSessionCookieHeader(
              result.header,
              getAccountCookieCredential(request.siteType, request.url),
            )
            if (sessionHeader) {
              sendResponse({
                success: true,
                data: sessionHeader,
                ...(cookieStoreId ? { cookieStoreId } : {}),
              })
            } else {
              sendResponse({
                success: false,
                errorCode:
                  result.failureReason ??
                  COOKIE_IMPORT_FAILURE_REASONS.NoCookiesFound,
                ...(result.errorMessage ? { error: result.errorMessage } : {}),
              })
            }
          } catch (error) {
            sendResponse({ success: false, error: getErrorMessage(error) })
          }
        })()
        return true
      }

      if (
        request.action === RuntimeActionIds.AccountDialogCancelCookieRecovery
      ) {
        void import("~/services/accountCredentialRecovery/manual")
          .then(({ cancelAccountCookieRecovery }) =>
            sendResponse(cancelAccountCookieRecovery(request.requestId)),
          )
          .catch(() => sendResponse(false))
        return true
      }

      if (
        request.action === RuntimeActionIds.AccountDialogRecoverCookieSession
      ) {
        void import("~/services/accountCredentialRecovery/manual")
          .then(({ recoverAccountCookieForDialog }) =>
            recoverAccountCookieForDialog(request),
          )
          .then(sendResponse)
          .catch(() => sendResponse({ status: BROWSER_LOGIN_STATUS.Failed }))
        return true
      }

      if (request.action === RuntimeActionIds.OpenSettingsCheckinRedeem) {
        openOrFocusOptionsMenuItem(MENU_ITEM_IDS.BASIC, {
          tab: "checkinRedeem",
          anchor: "redemption-assist",
        })
        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.OpenSettingsShieldBypass) {
        openOrFocusOptionsMenuItem(MENU_ITEM_IDS.BASIC, {
          tab: "refresh",
          anchor: "shield-settings",
        })
        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.OpenSettingsTurnstileAssist) {
        void openOrFocusOptionsMenuItem(MENU_ITEM_IDS.BASIC, {
          tab: "notifications",
          anchor: SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
        })
          .then(() => sendResponse({ success: true }))
          .catch((error) =>
            sendResponse({ success: false, error: getErrorMessage(error) }),
          )
        return true
      }

      if (request.action === RuntimeActionIds.OpenSettingsShieldHistory) {
        void openProtectionBypassHistory()
          .then(() => sendResponse({ success: true }))
          .catch((error) => {
            sendResponse({ success: false, error: getErrorMessage(error) })
          })
        return true
      }

      if (
        request.action === RuntimeActionIds.OpenSettingsApiCredentialProfiles
      ) {
        openOrFocusOptionsMenuItem(MENU_ITEM_IDS.API_CREDENTIAL_PROFILES)
        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.OpenSettingsWebAiApiCheck) {
        openOrFocusOptionsMenuItem(MENU_ITEM_IDS.BASIC, {
          tab: "webAiApiCheck",
          anchor: WEB_AI_API_CHECK_TARGET_IDS.enhancedAutoDetect,
        })
        sendResponse({ success: true })
        return true
      }

      if (request.action === RuntimeActionIds.OpenCheckInFeedbackIssue) {
        if (!sender.url?.startsWith(getExtensionURL(""))) {
          sendResponse({ success: false })
          return true
        }
        void openCheckInFeedbackIssueTab(request.url, request.hint)
          .then(() => sendResponse({ success: true }))
          .catch(() => sendResponse({ success: false }))
        return true
      }

      if (request.action === RuntimeActionIds.DismissCheckInFeedbackHint) {
        if (typeof sender.tab?.id !== "number") {
          sendResponse({ success: false })
          return true
        }
        void dismissCheckInFeedbackTabHint(sender.tab.id)
          .then(() => sendResponse({ success: true }))
          .catch(() => sendResponse({ success: false }))
        return true
      }

      if (request.action === RuntimeActionIds.OpenFeedbackBugReport) {
        void openBugReportPage()
          .then(() => {
            sendResponse({ success: true })
          })
          .catch((error) => {
            sendResponse({ success: false, error: getErrorMessage(error) })
          })
        return true
      }

      if (request.action === RuntimeActionIds.DevExecuteBrowserApi) {
        const payload = (request.payload || {}) as {
          path?: string
          args?: unknown[]
        }
        void (async () => {
          try {
            const root = getRawExtensionApi() || globalThis
            const segments = (payload.path || "").split(".").filter(Boolean)
            let parent: unknown = null
            let target: unknown = root
            for (const seg of segments) {
              if (target == null) {
                throw new Error(
                  `Cannot read property '${seg}' of ${String(target)}`,
                )
              }
              parent = target
              target = (target as Record<string, unknown>)[seg]
            }

            let result: unknown
            if (typeof target === "function") {
              result = await target.apply(parent, payload.args || [])
            } else {
              result = target
            }

            sendResponse({ success: true, data: result })
          } catch (error) {
            sendResponse({ success: false, error: getErrorMessage(error) })
          }
        })()
        return true
      }

      if (isTempContextDebugAction(request.action)) {
        void handleTempContextDebugMessage(request, sendResponse)
        return true
      }

      return undefined
    } catch (error) {
      logger.error("Error handling runtime message", error)
      sendResponse({ success: false, error: getErrorMessage(error) })
      return true
    }
  })
}
