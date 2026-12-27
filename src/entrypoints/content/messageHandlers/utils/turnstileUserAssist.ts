import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
  TURNSTILE_PAGE_API_POLL_MS,
  VERIFICATION_REMINDER_WAIT_MS,
} from "~/constants/turnstile"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"

import type { TurnstileUserAssist } from "./turnstileGuard"

/**
 * Builds the in-page assist hooks for a Turnstile wait.
 * The page API read stays in the background so only an owned temp tab is probed.
 */
export function createTurnstileUserAssist(
  requestId?: string,
  onAssistActive?: (active: boolean) => void,
  options: { statusOnly?: boolean } = {},
): TurnstileUserAssist {
  const requestAssist = async () => {
    let presented: boolean
    onAssistActive?.(true)
    try {
      const response = await sendRuntimeMessage<{ presented?: boolean }>({
        action: RuntimeActionIds.TurnstileRequestUserAssist,
        requestId,
      })
      presented = response?.presented === true
    } catch {
      presented = false
    }
    if (!presented) {
      onAssistActive?.(false)
      return false
    }
    // Loaded lazily so content-script UI setup is not pulled into node tests.
    const { showTurnstileManualAssistToast } =
      await import("~/entrypoints/content/shieldBypassAssist/utils/shieldBypassToasts")
    await showTurnstileManualAssistToast()
    return true
  }
  const base = {
    autoAttemptMs: TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
    reminderTimeoutMs: VERIFICATION_REMINDER_WAIT_MS,
    pageTokenIntervalMs: TURNSTILE_PAGE_API_POLL_MS,
    requestAssist,
  }
  if (options.statusOnly) {
    return {
      ...base,
      readPageVerification: async ({ allowExecute }) => {
        try {
          const response = await sendRuntimeMessage<{
            success?: boolean
            hasToken?: unknown
          }>({
            action: RuntimeActionIds.TurnstileReadPageApi,
            allowExecute,
            statusOnly: true,
          })
          return response?.success === true && response.hasToken === true
        } catch {
          return false
        }
      },
    }
  }
  return {
    ...base,
    readPageToken: async ({ allowExecute }) => {
      try {
        const response = await sendRuntimeMessage<{
          success?: boolean
          token?: unknown
        }>({
          action: RuntimeActionIds.TurnstileReadPageApi,
          allowExecute,
        })
        if (!response?.success || typeof response.token !== "string")
          return null
        const token = response.token.trim()
        return token || null
      } catch {
        return null
      }
    },
  }
}
