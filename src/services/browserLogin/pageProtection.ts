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
import {
  PROTECTION_PROBE_TIMEOUT_MS,
  ProtectionPageTimeoutError,
} from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { sleep } from "~/utils/core/async"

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

type PageProtectionContext = {
  tabId: number
  origin: string
  requestId: string
  /** Absent during login. Check-in requires a delivered reminder to extend the wait. */
  allowManualVerification?: boolean
  signal?: AbortSignal
  document?: { url: string; allowLoadedRedirect?: boolean; timeoutMs?: number }
  assertOrigin(): Promise<void>
  interactionDeadline(): number
}

/** Check only the owned page. Never dispatch a site action from a readiness probe. */
async function checkPage(
  context: PageProtectionContext,
  signal?: AbortSignal,
  onProbeActive?: (active: boolean) => void,
) {
  await context.assertOrigin()
  signal?.throwIfAborted()
  const meta = {
    requestId: context.requestId,
    origin: context.origin,
    signal,
    onProbeActive,
  }
  if (context.document)
    await waitForTabDocumentReady(context.tabId, context.document.url, {
      ...meta,
      allowLoadedRedirect: context.document.allowLoadedRedirect,
      timeoutMs: context.document.timeoutMs,
    })
  else await waitForTabComplete(context.tabId, meta)
  await context.assertOrigin()
}

/** Automatic clearance can finish while notification delivery is still pending. */
async function waitForDeliveryOrClearance(context: PageProtectionContext) {
  const stop = new AbortController()
  const signals = [context.signal, stop.signal]
  let probeActive = false
  let deliveryFailed = false
  const onProbeActive = (active: boolean) => {
    probeActive = active
    if (!active && deliveryFailed) stop.abort()
  }
  const delivery = runAbortableTask(
    () => requestLoginVerificationAssist(context.requestId),
    { signals, timeoutMs: TURNSTILE_ASSIST_TURN_WAIT_MS },
  ).catch(() => false)
  const clearance = runAbortableTask(
    async (signal) => {
      for (;;) {
        signal?.throwIfAborted()
        try {
          await checkPage(context, signal, onProbeActive)
          return "ready" as const
        } catch (error) {
          if (!(error instanceof ProtectionPageTimeoutError))
            throw new BrowserLoginPageUnavailableError()
          onProbeActive(false)
          await sleep(PROTECTION_RECHECK_DELAY_MS)
        }
      }
    },
    { signals },
  )
  try {
    const result = await Promise.race([delivery, clearance])
    if (result !== false || !probeActive) return result
    // Let only the active automatic probe finish. Do not grant a manual wait
    // or start another poll when delivery failed.
    deliveryFailed = true
    return await runAbortableTask(() => clearance, {
      timeoutMs: PROTECTION_PROBE_TIMEOUT_MS,
    }).catch((error) => {
      if (stop.signal.aborted || error?.name === "TimeoutError") return false
      throw error
    })
  } finally {
    stop.abort()
  }
}

/** Waits in the owned login page, including the existing reminder's bounded extension. */
export async function waitForBrowserLoginPageProtection(
  context: PageProtectionContext,
): Promise<void> {
  const { signal } = context
  let manualDeadline = 0
  const deadline = () => Math.max(manualDeadline, context.interactionDeadline())
  for (;;) {
    const remaining = deadline() - Date.now()
    if (manualDeadline && remaining <= 0) throw new ProtectionPageTimeoutError()
    try {
      await runAbortableTask((signal) => checkPage(context, signal), {
        signals: [signal],
        ...(manualDeadline ? { timeoutMs: remaining } : {}),
      })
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
          const presented = await waitForDeliveryOrClearance(context)
          signal?.throwIfAborted()
          if (presented === "ready") return
          if (!presented) throw error
        } else {
          // Reminder delivery is observational during login.
          void requestLoginVerificationAssist(context.requestId).catch(
            () => false,
          )
        }
        manualDeadline = Date.now() + TURNSTILE_MANUAL_WAIT_MS
      }
      await runAbortableTask(() => sleep(PROTECTION_RECHECK_DELAY_MS), {
        signals: [signal],
      })
    }
  }
}
