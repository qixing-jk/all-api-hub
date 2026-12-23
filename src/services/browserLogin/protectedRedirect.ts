import { LOGIN_REDIRECT_STAGES } from "~/constants/browserLogin"
import { TURNSTILE_MANUAL_WAIT_MS } from "~/constants/turnstile"
import { waitForTabDocumentReady } from "~/services/browsingContext/tempPage/browserAdapter"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import {
  clearAuthorizationNotice,
  type VerificationContext,
} from "./verificationContexts"

const logger = createLogger("BrowserLogin")
const REMINDER_DELAY_MS = 20_000

export class AuthTimeoutError extends Error {}
export type WaitForLoginTab = (
  predicate: (tab: browser.tabs.Tab) => boolean,
  timeoutMs: number,
) => Promise<browser.tabs.Tab>

type Stage = (typeof LOGIN_REDIRECT_STAGES)[keyof typeof LOGIN_REDIRECT_STAGES]
type Notice = NonNullable<VerificationContext["authorization"]>

export interface ProtectedRedirect {
  timeoutMs: number
  notice: Omit<Notice, "deadline">
  isComplete(url: URL): boolean
  stageFor(url: URL): Stage | undefined
  onReady?(signal: AbortSignal): Promise<void>
}

export interface RedirectTimeout {
  error: AuthTimeoutError
  verification?: Stage
  lastUrl?: URL
}

interface RedirectContext {
  tabId: number
  requestId: string
  waitForTab: WaitForLoginTab
  remind(notice: Notice): Promise<boolean>
  openedDeadline(): number
}

/**
 * Follow callbacks while probing only the current, explicitly matched document.
 * A redirect can complete without ever displaying an interactive page.
 */
export async function waitForProtectedRedirect(
  context: RedirectContext,
  redirect: ProtectedRedirect,
): Promise<RedirectTimeout | undefined> {
  const { timeoutMs, notice } = redirect
  const deadline = Date.now() + timeoutMs
  const interaction = new AbortController()
  let verification: Stage | undefined
  let lastUrl: URL | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let probe: AbortController | undefined

  const observe = (stage?: Stage) => {
    if (stage === verification) return
    verification = stage
    clearTimeout(timer)
    if (!stage) clearAuthorizationNotice(context.requestId)
    else if (!context.openedDeadline()) {
      timer = setTimeout(() => {
        timer = undefined
        void context
          .remind({
            ...notice,
            deadline,
            provider:
              stage === LOGIN_REDIRECT_STAGES.Site
                ? notice.site
                : notice.provider,
          })
          .catch((error) =>
            logger.warn("Login reminder failed", getErrorMessage(error)),
          )
      }, REMINDER_DELAY_MS)
    }
  }
  const stopProbe = (nextStage?: Stage) => {
    probe?.abort()
    probe = undefined
    // A new document needs its own probe. Keep an existing reminder for the
    // same authorization stage until that document is confirmed ready.
    if (!nextStage || nextStage !== verification || timer !== undefined)
      observe()
  }
  const check = async (url: URL, stage: Stage) => {
    const controller = new AbortController()
    probe = controller
    try {
      // Omit requestId so CAP reports challenges without starting its widget.
      await waitForTabDocumentReady(context.tabId, url.href, {
        origin: url.origin,
        signal: controller.signal,
        probeInteractiveImmediately: true,
        onVerification: (required) => {
          if (!controller.signal.aborted) observe(required ? stage : undefined)
        },
        // Callback, navigation or the outer deadline cancels this read.
        timeoutMs: timeoutMs + TURNSTILE_MANUAL_WAIT_MS,
      })
      if (controller.signal.aborted) return
    } catch (error) {
      if (!controller.signal.aborted)
        logger.warn("Login page check failed", getErrorMessage(error))
      return
    } finally {
      if (probe === controller) stopProbe()
    }
    await redirect.onReady?.(interaction.signal)
  }
  const inspect = (tab: browser.tabs.Tab) => {
    if (!tab.url) return false
    try {
      const url = new URL(tab.url)
      if (tab.status === "complete" && redirect.isComplete(url)) return true
      if (lastUrl?.href === url.href && probe) return false
      const stage = redirect.stageFor(url)
      if (probe) stopProbe(lastUrl?.origin === url.origin ? stage : undefined)
      lastUrl = url
      if (stage)
        void check(url, stage).catch((error) =>
          logger.warn("Login interaction failed", getErrorMessage(error)),
        )
    } catch {
      // Ignore incomplete URLs during navigation.
    }
    return false
  }
  let remaining = timeoutMs
  try {
    for (;;) {
      try {
        await context.waitForTab(inspect, remaining)
        return
      } catch (error) {
        if (!(error instanceof AuthTimeoutError)) throw error
        remaining = context.openedDeadline() - Date.now()
        if (remaining <= 0) return { error, verification, lastUrl }
      }
    }
  } finally {
    // Stop origin checks and undelivered action retries before login cleanup.
    interaction.abort()
    stopProbe()
  }
}
