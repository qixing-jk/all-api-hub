import { APP_NOTIFICATION_ICON_PATH } from "~/constants/branding"
import { LOGIN_VERIFICATION_REASONS } from "~/constants/browserLogin"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import type { VerificationContext } from "~/services/browserLogin/verificationContexts"
import { focusVerificationWindow } from "~/services/browsingContext/verificationFocus"
import { deliverTurnstileAssistNotice } from "~/services/checkin/turnstile/assistDelivery"
import {
  probeTurnstilePageApi,
  probeTurnstilePageStatus,
} from "~/services/checkin/turnstile/pageApi"
import {
  BROWSER_NOTIFICATION_AVAILABILITY,
  getBrowserNotificationAvailability,
} from "~/services/notifications/browserNotificationAvailability"
import { normalizeTempWindowFallbackPreferences } from "~/services/preferences/tempWindowFallbackPreferences"
import { userPreferences } from "~/services/preferences/userPreferences"
import { getExtensionResourceUrl } from "~/utils/browser/extensionResourceUrl"
import {
  clearNotification,
  createNotification,
  onNotificationClicked,
} from "~/utils/browser/notifications"
import {
  onRuntimeMessage,
  sendRuntimeMessage,
  sendTabMessageWithRetry,
} from "~/utils/browser/runtimeMessages"
import { executeMainWorldFunction } from "~/utils/browser/scripting"
import { queryTabs } from "~/utils/browser/tabs"
import { sleep } from "~/utils/core/async"
import { getErrorMessage } from "~/utils/core/error"
import { t } from "~/utils/i18n/core"

import { logTempWindow } from "./diagnostics"

const LOGIN_NOTICE_RETRY_MS = 3_000

export type LoginOpenResult = boolean | "focus_failed"

/** Only the originating extension page has authority to focus its login. */
export interface PageLoginNotice {
  reason: typeof LOGIN_VERIFICATION_REASONS.Login
  authorization: NonNullable<VerificationContext["authorization"]>
  openLogin(): Promise<LoginOpenResult>
}

/** Owns Turnstile presentations for request leases in the temporary-page pool. */
export function createTempContextTurnstileAssist({
  getRequestContext,
  hasTab,
}: {
  getRequestContext: (
    requestId: string,
  ) => VerificationContext | PageLoginNotice | undefined
  hasTab: (tabId: number) => boolean
}) {
  const TURNSTILE_ASSIST_NOTIFICATION_PREFIX = "all-api-hub:turnstile-assist:"
  let turnstileAssistNotificationClicksBound = false
  const pageNotices = new Map<string, { tabId?: number }>()

  /** Only the currently focused UI or active web page may acknowledge a reminder. */
  async function notifyCurrentPage(requestId: string) {
    const message = {
      action: RuntimeActionIds.TurnstileAssistPageNotice,
      requestId,
      reason: getRequestContext(requestId)?.reason,
    }
    try {
      // Only extension pages receive the account label, never an unrelated site.
      const response = await sendRuntimeMessage(
        {
          ...message,
          authorization: getRequestContext(requestId)?.authorization,
        },
        { maxAttempts: 1 },
      )
      if (response?.presented === true) {
        pageNotices.set(requestId, {})
        return true
      }
    } catch {
      /* There may be no open extension UI. */
    }
    try {
      const [tab] = await queryTabs({ active: true, lastFocusedWindow: true })
      if (typeof tab?.id !== "number" || hasTab(tab.id)) return false
      const response = await sendTabMessageWithRetry(tab.id, message, {
        maxAttempts: 1,
        frameId: 0,
      })
      if (response?.presented !== true) return false
      pageNotices.set(requestId, { tabId: tab.id })
      return true
    } catch {
      return false
    }
  }

  /** Removes reminders when their request finishes or the user opens verification. */
  function clearAssistNotice(requestId: string) {
    const target = pageNotices.get(requestId)
    pageNotices.delete(requestId)
    const message = {
      action: RuntimeActionIds.TurnstileAssistPageNotice,
      requestId,
      dismiss: true,
    }
    if (target) {
      const pending =
        typeof target.tabId === "number"
          ? sendTabMessageWithRetry(target.tabId, message, {
              maxAttempts: 1,
              frameId: 0,
            })
          : sendRuntimeMessage(message, { maxAttempts: 1 })
      void pending.catch(() => {})
    }
    void clearNotification(
      `${TURNSTILE_ASSIST_NOTIFICATION_PREFIX}${requestId}`,
    ).catch(() => {})
  }

  /** Opens the waiting Turnstile window when its notification is clicked. */
  function bindTurnstileAssistNotificationClicks() {
    if (turnstileAssistNotificationClicksBound) return
    turnstileAssistNotificationClicksBound = true
    onNotificationClicked((notificationId) => {
      if (!notificationId.startsWith(TURNSTILE_ASSIST_NOTIFICATION_PREFIX)) {
        return
      }
      const requestId = notificationId.slice(
        TURNSTILE_ASSIST_NOTIFICATION_PREFIX.length,
      )
      void presentTempContextForTurnstileAssist(requestId, { forceFocus: true })
      void clearNotification(notificationId)
    })
  }

  /** Reports whether a system notification can be created for this assist. */
  async function canNotifyTurnstileAssist() {
    return (
      (await getBrowserNotificationAvailability()) ===
      BROWSER_NOTIFICATION_AVAILABILITY.Available
    )
  }

  /** Sends one clickable notification for the waiting Turnstile window. */
  async function notifyTurnstileAssist(requestId: string) {
    const createdId = await createNotification(
      `${TURNSTILE_ASSIST_NOTIFICATION_PREFIX}${requestId}`,
      {
        type: "basic",
        iconUrl: getExtensionResourceUrl(APP_NOTIFICATION_ICON_PATH),
        title: t("shieldBypass:notification.turnstileAssistTitle"),
        message:
          getRequestContext(requestId)?.reason ===
          LOGIN_VERIFICATION_REASONS.Session
            ? t("shieldBypass:notification.loginSessionBody")
            : getRequestContext(requestId)?.reason ===
                LOGIN_VERIFICATION_REASONS.Login
              ? t("shieldBypass:notification.loginAssistBody")
              : t("shieldBypass:notification.turnstileAssistBody"),
        isClickable: true,
      },
    )
    return createdId !== null
  }

  /** Reminders keep focus in place; only a reminder click opens verification. */
  async function presentTempContextForTurnstileAssist(
    requestId: unknown,
    options: { forceFocus?: boolean } = {},
  ) {
    const normalized = typeof requestId === "string" ? requestId.trim() : ""
    if (!normalized) {
      return { presented: false as const, reason: "missing_request" as const }
    }

    const context = getRequestContext(normalized)
    if (!context) {
      return { presented: false as const, reason: "missing_context" as const }
    }

    if (!options.forceFocus) {
      const { authorization } = context
      const ownsNotice = (current = getRequestContext(normalized)) =>
        current === context && context.authorization === authorization
      const expired = () =>
        authorization && Date.now() >= authorization.deadline
      for (let attempt = 0; ; attempt++) {
        const preference = normalizeTempWindowFallbackPreferences(
          (await userPreferences.getPreferences()).tempWindowFallback,
        ).turnstileAssistPresentation
        if (authorization && (!ownsNotice() || expired()))
          return {
            presented: false as const,
            reason: "missing_context" as const,
          }
        const delivered = await deliverTurnstileAssistNotice(preference, {
          page: () => notifyCurrentPage(normalized),
          system: async () =>
            (await canNotifyTurnstileAssist()) &&
            (await notifyTurnstileAssist(normalized)),
        })
        const current = getRequestContext(normalized)
        // A later owner can reuse the ID. Never dismiss its notice.
        const replaced = authorization && current && !ownsNotice(current)
        if (!current || replaced || expired()) {
          if (!replaced) clearAssistNotice(normalized)
          return {
            presented: false as const,
            reason: "missing_context" as const,
          }
        }
        if (delivered.length > 0)
          return {
            presented: true as const,
            focused: false,
            notified: true,
            channels: delivered,
          }
        // The active page may be changing. Only retry a completely undelivered
        // authorization reminder once, using the latest preferences and owner.
        if (
          attempt === 0 &&
          authorization &&
          preference !== "quiet" &&
          Date.now() + LOGIN_NOTICE_RETRY_MS < authorization.deadline
        ) {
          await sleep(LOGIN_NOTICE_RETRY_MS)
          continue
        }
        return {
          presented: false as const,
          reason:
            preference === "quiet"
              ? ("quiet" as const)
              : ("notice_unavailable" as const),
        }
      }
    }

    clearAssistNotice(normalized)
    if (!getRequestContext(normalized)) {
      return { presented: false as const, reason: "missing_context" as const }
    }

    if ("openLogin" in context) {
      const result = await context.openLogin().catch(() => false)
      if (result === "focus_failed")
        return { presented: false as const, reason: result }
      return result
        ? { presented: true as const, focused: true, notified: false }
        : { presented: false as const, reason: "missing_context" as const }
    }

    let focused = false
    const notified = false
    let windowId: number | null = null
    try {
      const authorization = context.authorization
      const opened = await focusVerificationWindow(
        context,
        () =>
          getRequestContext(normalized) === context &&
          context.authorization === authorization,
      )
      if (!opened || getRequestContext(normalized) !== context)
        return { presented: false as const, reason: "missing_context" as const }
      if (opened.refused) {
        context.retryNotice?.()
        return { presented: false as const, reason: "focus_failed" as const }
      }
      windowId = opened.windowId
      focused = true
      // The active content wait owns the lease; opening a reminder starts its
      // fresh manual budget without creating a second tab or replaying actions.
      await sendTabMessageWithRetry(
        context.tabId,
        {
          action: RuntimeActionIds.ContentVerificationAssistOpened,
          requestId: normalized,
        },
        { maxAttempts: 1, frameId: 0 },
      ).catch(() => {})
    } catch (error) {
      logTempWindow("turnstileUserAssistPresentFailed", {
        requestId: normalized,
        error: getErrorMessage(error),
      })
    }

    if (!focused && !notified) {
      return { presented: false as const, reason: "present_failed" as const }
    }

    logTempWindow("turnstileUserAssistPresented", {
      requestId: normalized,
      tabId: context.tabId,
      windowId,
      focused,
      notified,
    })
    return { presented: true as const, focused, notified }
  }

  /**
   * Reads the official Turnstile client API for a temp tab this extension owns.
   */
  async function readTurnstilePageApiForTab(
    tabId: number | undefined,
    allowExecute: boolean,
    statusOnly = false,
  ) {
    if (typeof tabId !== "number" || !hasTab(tabId)) {
      return statusOnly
        ? { success: false, hasApi: false, hasToken: false }
        : { success: false, token: null, hasApi: false }
    }

    if (statusOnly) {
      const probe = await executeMainWorldFunction(
        tabId,
        probeTurnstilePageStatus,
        [allowExecute],
      )
      return {
        success: true,
        hasApi: Boolean(probe?.hasApi),
        hasToken: probe?.hasToken === true,
        executed: probe?.executed === true,
      }
    }

    const probe = await executeMainWorldFunction(tabId, probeTurnstilePageApi, [
      allowExecute,
    ])
    return {
      success: true,
      token: probe?.token ?? null,
      hasApi: Boolean(probe?.hasApi),
    }
  }

  /**
   * Handles Turnstile assist messages from the temp tab content script.
   */
  function handleTurnstileAssistMessage(
    request: {
      action?: string
      requestId?: unknown
      allowExecute?: unknown
      statusOnly?: unknown
    },
    sender: browser.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) {
    if (request?.action === RuntimeActionIds.TurnstileRequestUserAssist) {
      const context =
        typeof request.requestId === "string"
          ? getRequestContext(request.requestId)
          : undefined
      if (
        !context ||
        "openLogin" in context ||
        (typeof sender.tab?.id === "number" && sender.tab.id !== context.tabId)
      ) {
        sendResponse({ presented: false, reason: "missing_context" })
        return true
      }
      void presentTempContextForTurnstileAssist(request.requestId).then(
        sendResponse,
      )
      return true
    }

    if (request?.action === RuntimeActionIds.TurnstileReadPageApi) {
      void readTurnstilePageApiForTab(
        sender.tab?.id,
        request.allowExecute === true,
        request.statusOnly === true,
      ).then(sendResponse)
      return true
    }

    if (request?.action === RuntimeActionIds.TurnstileAssistOpen) {
      const target =
        typeof request.requestId === "string"
          ? pageNotices.get(request.requestId)
          : undefined
      if (
        !target ||
        (typeof target.tabId === "number" && sender.tab?.id !== target.tabId)
      ) {
        sendResponse({ presented: false, reason: "missing_notice" })
        return true
      }
      clearAssistNotice(request.requestId as string)
      void presentTempContextForTurnstileAssist(request.requestId, {
        forceFocus: true,
      }).then(sendResponse)
      return true
    }

    return undefined
  }

  return {
    present: presentTempContextForTurnstileAssist,
    drop: (requestId: string) => {
      clearAssistNotice(requestId)
    },
    setup: () => {
      onRuntimeMessage(handleTurnstileAssistMessage)
      bindTurnstileAssistNotificationClicks()
    },
  }
}
