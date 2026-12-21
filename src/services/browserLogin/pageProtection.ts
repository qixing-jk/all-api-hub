import { BROWSER_LOGIN_FAILURE_REASONS } from "~/constants/browserLogin"
import {
  TURNSTILE_ASSIST_TURN_WAIT_MS,
  TURNSTILE_MANUAL_WAIT_MS,
} from "~/constants/turnstile"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import {
  waitForTabComplete,
  waitForTabDocumentReady,
} from "~/services/browsingContext/tempPage/browserAdapter"
import { ProtectionPageTimeoutError } from "~/services/browsingContext/tempPage/tempContextProtectionGuards"

import { requestLoginVerificationAssist } from "./verificationContexts"

const PROTECTION_RECHECK_DELAY_MS = 750

/** The page could not be inspected; no site action has been admitted. */
class BrowserLoginPageUnavailableError extends Error {}

/** Preserve readiness failures separately from errors in dispatched site work. */
export function getBrowserLoginPageFailureReason(error: unknown) {
  if (error instanceof ProtectionPageTimeoutError)
    return BROWSER_LOGIN_FAILURE_REASONS.VerificationRequired
  if (error instanceof BrowserLoginPageUnavailableError)
    return BROWSER_LOGIN_FAILURE_REASONS.PageUnavailable
  return undefined
}

/** Waits in the owned login page, including the existing reminder's bounded extension. */
export async function waitForBrowserLoginPageProtection(context: {
  tabId: number
  origin: string
  requestId: string
  /** Absent during login. Check-in requires a delivered reminder to extend the wait. */
  allowManualVerification?: boolean
  signal?: AbortSignal
  document?: { url: string; allowLoadedRedirect?: boolean; timeoutMs?: number }
  assertOrigin(): Promise<void>
  interactionDeadline(): number
}): Promise<void> {
  const { signal } = context
  let manualDeadline = 0
  const deadline = () => Math.max(manualDeadline, context.interactionDeadline())
  for (;;) {
    const remaining = deadline() - Date.now()
    if (manualDeadline && remaining <= 0) throw new ProtectionPageTimeoutError()
    try {
      await context.assertOrigin()
      await runAbortableTask(
        (signal) => {
          const meta = {
            requestId: context.requestId,
            origin: context.origin,
            signal,
          }
          return context.document
            ? waitForTabDocumentReady(context.tabId, context.document.url, {
                ...meta,
                allowLoadedRedirect: context.document.allowLoadedRedirect,
                timeoutMs: context.document.timeoutMs,
              })
            : waitForTabComplete(context.tabId, meta)
        },
        {
          signals: [signal],
          ...(manualDeadline ? { timeoutMs: remaining } : {}),
        },
      )
      await context.assertOrigin()
      if (manualDeadline && Date.now() >= deadline())
        throw new ProtectionPageTimeoutError()
      return
    } catch (error) {
      signal?.throwIfAborted()
      if (manualDeadline && Date.now() >= deadline())
        throw new ProtectionPageTimeoutError()
      // Opening the existing reminder can extend its deadline while an
      // earlier guard attempt is in flight. Resume only the page check.
      if (
        manualDeadline &&
        error instanceof Error &&
        error.name === "TimeoutError"
      )
        continue
      if (!(error instanceof ProtectionPageTimeoutError))
        throw new BrowserLoginPageUnavailableError()
      if (!manualDeadline) {
        if (context.allowManualVerification === false) throw error
        if (context.allowManualVerification === true) {
          const presented = await runAbortableTask(
            () => requestLoginVerificationAssist(context.requestId),
            { signals: [signal], timeoutMs: TURNSTILE_ASSIST_TURN_WAIT_MS },
          ).catch(() => false)
          signal?.throwIfAborted()
          if (!presented) throw error
        } else {
          // Reminder delivery is observational during login.
          void requestLoginVerificationAssist(context.requestId).catch(
            () => false,
          )
        }
        manualDeadline = Date.now() + TURNSTILE_MANUAL_WAIT_MS
      }
      await runAbortableTask(
        () =>
          new Promise<void>((resolve) =>
            setTimeout(resolve, PROTECTION_RECHECK_DELAY_MS),
          ),
        { signals: [signal] },
      )
    }
  }
}
