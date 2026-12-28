import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  handleApproveLinuxDoOAuth,
  handleCheckCapGuard,
  handleCheckCloudflareGuard,
  handleClearAgentRouterOAuthEvidence,
  handleCompleteAgentRouterOAuth,
  handleGetLocalStorage,
  handleGetRenderedTitle,
  handleGetUserFromLocalStorage,
  handleInspectCheckinPage,
  handleOpenRouterManagementKeyAction,
  handlePerformTempWindowFetch,
  handlePrepareAgentRouterOAuth,
  handleRequestyManagementKeyAction,
  handleShowShieldBypassUi,
  handleTriggerCheckinPageAction,
  handleWaitAndGetUserInfo,
  handleWaitForTurnstileToken,
} from "~/entrypoints/content/messageHandlers/handlers"
import { synchronizeDahlWebsiteKeyNames } from "~/services/apiService/dahl/keyNamePage"
import {
  isTokenSessionContentErrorCode,
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/sessionError"
import {
  handleClearNewApiOAuthEvidence,
  handleCompleteNewApiOAuth,
  handlePrepareNewApiOAuth,
} from "~/services/apiService/newApiFamily/oauth/newApiContent"
import {
  handleClearNewApiPasswordLogin,
  handleNewApiPasswordLogin,
} from "~/services/apiService/newApiFamily/passwordLogin"
import {
  handleNewApiPasswordUi,
  readNewApiDashboardSessionAuth,
} from "~/services/apiService/newApiFamily/passwordUi"
import {
  handleClearSub2ApiPasswordLogin,
  handleSub2ApiPasswordLogin,
} from "~/services/apiService/sub2api/auth/passwordLogin"
import { handleSub2ApiPasswordUi } from "~/services/apiService/sub2api/auth/passwordUi"
import {
  handleClearSub2ApiOAuthEvidence,
  handleCompleteSub2ApiOAuth,
  handlePrepareSub2ApiOAuth,
} from "~/services/apiService/sub2api/oauth/content"
import { showAccessTokenCue } from "~/services/browsingContext/newApiAccessTokenPage/cue"
import { detectAliyunWafChallenge } from "~/services/protectionBypass/aliyunWaf"
import { onRuntimeMessage } from "~/utils/browser/runtimeMessages"

import { handleCheckAliyunGuard } from "./handlers/aliyunGuard"
import { handleInspectCredentialPage } from "./handlers/credentialPage"
import {
  handleSub2ApiBrowserSession,
  isSub2ApiSessionSender,
} from "./handlers/sub2apiBrowserSession"
import { detectCapChallengePage } from "./utils/capGuard"
import { detectCloudflareChallengePage } from "./utils/cloudflareGuard"

/** Navigation can replace the page after the tab checks. Only report the site's own challenges. */
function checkTokenRecoveryPage(expectedOrigin: unknown) {
  if (expectedOrigin !== location.origin)
    throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE)
  if (
    detectCapChallengePage().isChallenge ||
    detectCloudflareChallengePage().isChallenge ||
    detectAliyunWafChallenge(document).isChallenge
  )
    throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE)
  if (document.readyState === "loading")
    throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE)
}

/**
 * Registers content-script message handlers for fetching storage data,
 * checking guard status, relaying temp fetches, etc.
 * Each branch replies via sendResponse so browser.runtime ports stay alive.
 */
export function setupContentMessageHandlers() {
  let feedbackGeneration = 0
  return onRuntimeMessage((request, sender, sendResponse) => {
    if (
      request.action === RuntimeActionIds.ContentPrepareNewApiTokenSession ||
      request.action === RuntimeActionIds.ContentCancelNewApiTokenSession ||
      request.action === RuntimeActionIds.ContentNewApiTokenPasskey ||
      request.action === RuntimeActionIds.ContentCancelNewApiTokenPasskey
    ) {
      void import("~/services/apiService/newApiFamily/accessTokens/content")
        .then(async (module) => {
          if (
            request.action ===
              RuntimeActionIds.ContentCancelNewApiTokenPasskey ||
            request.action === RuntimeActionIds.ContentCancelNewApiTokenSession
          ) {
            const cancel =
              request.action ===
              RuntimeActionIds.ContentCancelNewApiTokenSession
                ? module.cancelNewApiTokenSession
                : module.cancelNewApiTokenPasskey
            cancel(request.expectedOrigin, request.requestId)
            sendResponse({ success: true })
            return
          }
          if (
            request.action ===
              RuntimeActionIds.ContentPrepareNewApiTokenSession &&
            request.checkPage === true
          )
            checkTokenRecoveryPage(request.expectedOrigin)
          const data =
            request.action === RuntimeActionIds.ContentPrepareNewApiTokenSession
              ? await module.prepareNewApiTokenSession(
                  request.expectedOrigin,
                  request.expectedIdentity,
                  request.requestId,
                  request.reconnect === true,
                )
              : await module.requestNewApiTokenPasskey(
                  request.expectedOrigin,
                  request.options,
                  request.requestId,
                )
          sendResponse({ success: true, data })
        })
        .catch((error: unknown) => {
          const code =
            request.action ===
              RuntimeActionIds.ContentPrepareNewApiTokenSession &&
            error instanceof NewApiTokenSessionError &&
            isTokenSessionContentErrorCode(error.code)
              ? error.code
              : undefined
          sendResponse(code ? { success: false, code } : { success: false })
        })
      return true
    }
    if (request.action === RuntimeActionIds.ContentNewApiDashboardSessionAuth) {
      sendResponse(readNewApiDashboardSessionAuth(request.expectedOrigin))
      return false
    }
    if (request.action === RuntimeActionIds.ContentNewApiPasswordUi)
      return handleNewApiPasswordUi(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentSub2ApiPasswordUi)
      return handleSub2ApiPasswordUi(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentNewApiPasswordLogin)
      return handleNewApiPasswordLogin(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentClearNewApiPasswordLogin)
      return handleClearNewApiPasswordLogin(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentSub2ApiPasswordLogin)
      return handleSub2ApiPasswordLogin(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentClearSub2ApiPasswordLogin)
      return handleClearSub2ApiPasswordLogin(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentCheckInFeedbackHint) {
      if (request.hint?.withdraw) feedbackGeneration++
      const generation = feedbackGeneration
      void Promise.all([
        import("~/entrypoints/content/shared/uiRoot"),
        import("~/features/CheckInFeedback/GitHubFeedbackNotice"),
      ])
        .then(async ([ui, { showGitHubFeedbackHint }]) => {
          if (!request.hint?.withdraw) await ui.ensureRedemptionToastUi()
          sendResponse({
            presented:
              generation === feedbackGeneration &&
              (await showGitHubFeedbackHint(request.hint)),
          })
        })
        .catch(() => sendResponse({ presented: false }))
      return true
    }
    if (request.action === RuntimeActionIds.TurnstileAssistPageNotice) {
      void Promise.all([
        import("~/entrypoints/content/shared/uiRoot"),
        import("~/lib/notify/content"),
        import("~/services/checkin/turnstile/assistPageNotice"),
      ])
        .then(
          async ([
            ui,
            { default: notify },
            { showTurnstileAssistPageNotice },
          ]) => {
            await ui.ensureRedemptionToastUi()
            sendResponse({
              presented: showTurnstileAssistPageNotice(request, notify),
            })
          },
        )
        .catch(() => sendResponse({ presented: false }))
      return true
    }
    if (request.action === RuntimeActionIds.ContentSyncDahlKeyNames) {
      void synchronizeDahlWebsiteKeyNames(request)
        .then(sendResponse)
        .catch(() => sendResponse({ success: false }))
      return true
    }
    if (request.action === RuntimeActionIds.ContentPrepareSub2ApiOAuth)
      return handlePrepareSub2ApiOAuth(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentCompleteSub2ApiOAuth)
      return handleCompleteSub2ApiOAuth(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentClearSub2ApiOAuthEvidence)
      return handleClearSub2ApiOAuthEvidence(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentPrepareNewApiOAuth)
      return handlePrepareNewApiOAuth(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentCompleteNewApiOAuth)
      return handleCompleteNewApiOAuth(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentClearNewApiOAuthEvidence)
      return handleClearNewApiOAuthEvidence(request, sendResponse)
    if (request.action === RuntimeActionIds.ContentPrepareAgentRouterOAuth) {
      return handlePrepareAgentRouterOAuth(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentCompleteAgentRouterOAuth) {
      return handleCompleteAgentRouterOAuth(sendResponse)
    }

    if (
      request.action === RuntimeActionIds.ContentClearAgentRouterOAuthEvidence
    ) {
      return handleClearAgentRouterOAuthEvidence(sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentApproveLinuxDoOAuth) {
      return handleApproveLinuxDoOAuth(request, sendResponse)
    }

    if (
      request.action === RuntimeActionIds.ContentCheckinFeedbackScan ||
      request.action === RuntimeActionIds.ContentCancelCheckinFeedbackScan
    ) {
      void import("~/services/checkin/feedback/pageScan")
        .then(({ handlePageFeedbackScan }) =>
          handlePageFeedbackScan(request, sendResponse),
        )
        .catch(() => sendResponse({ success: false }))
      return true
    }
    if (request.action === RuntimeActionIds.ContentGetLocalStorage) {
      return handleGetLocalStorage(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentGetUserFromLocalStorage) {
      return handleGetUserFromLocalStorage(request, sendResponse)
    }
    if (
      request.action === RuntimeActionIds.ContentConnectSub2ApiBrowserSession ||
      request.action === RuntimeActionIds.ContentDescribeSub2ApiBrowserSession
    ) {
      return handleSub2ApiBrowserSession(request, sender, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentGetDocumentState) {
      sendResponse({
        url: window.location.href,
        readyState: document.readyState,
        timeOrigin: performance.timeOrigin,
      })
      return false
    }

    if (
      request.action === RuntimeActionIds.ContentCheckCapGuard ||
      request.action === RuntimeActionIds.ContentCheckCloudflareGuard ||
      request.action === RuntimeActionIds.ContentCheckAliyunGuard
    ) {
      // A retry can reach a different document than the one the tab API reported.
      const reply =
        request.includeOrigin === true
          ? (result: unknown) =>
              sendResponse(
                Object.assign({}, result, { origin: location.origin }),
              )
          : sendResponse
      if (request.action === RuntimeActionIds.ContentCheckCapGuard)
        return handleCheckCapGuard(request, reply)
      if (request.action === RuntimeActionIds.ContentCheckCloudflareGuard)
        return handleCheckCloudflareGuard(request, reply)
      return handleCheckAliyunGuard(reply)
    }

    if (request.action === RuntimeActionIds.ContentWaitForTurnstileToken) {
      return handleWaitForTurnstileToken(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentTriggerCheckinPageAction) {
      return handleTriggerCheckinPageAction(request, sendResponse)
    }
    if (request.action === RuntimeActionIds.ContentInspectCheckinPage) {
      return handleInspectCheckinPage(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentWaitAndGetUserInfo) {
      return handleWaitAndGetUserInfo(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentPerformTempWindowFetch) {
      if (request.browserSession && !isSub2ApiSessionSender(sender)) return
      return handlePerformTempWindowFetch(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentInspectCredentialPage) {
      void handleInspectCredentialPage(request, sendResponse)
      return true
    }
    if (
      request.action === RuntimeActionIds.ContentHighlightAccessTokenSection
    ) {
      void showAccessTokenCue(request.openedSite).then(
        () => sendResponse({ success: true }),
        () => sendResponse({ success: false }),
      )
      return true
    }
    if (request.action === RuntimeActionIds.ContentGetRenderedTitle) {
      return handleGetRenderedTitle(request, sendResponse)
    }

    if (request.action === RuntimeActionIds.ContentShowShieldBypassUi) {
      return handleShowShieldBypassUi(request, sendResponse)
    }

    if (
      request.action === RuntimeActionIds.ContentOpenRouterManagementKeyAction
    ) {
      return handleOpenRouterManagementKeyAction(request, sendResponse)
    }

    if (
      request.action === RuntimeActionIds.ContentRequestyManagementKeyAction
    ) {
      return handleRequestyManagementKeyAction(request, sendResponse)
    }
  })
}
