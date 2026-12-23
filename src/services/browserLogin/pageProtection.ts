import {
  BROWSER_LOGIN_FAILURE_REASONS,
  LOGIN_VERIFICATION_REASONS,
  type LoginVerificationReason,
} from "~/constants/browserLogin"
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
import { sleep } from "~/utils/core/async"

import {
  waitForProtectedRedirect,
  type ProtectedRedirect,
  type WaitForLoginTab,
} from "./protectedRedirect"
import {
  registerLoginVerificationContext,
  requestLoginVerificationAssist,
  type VerificationContext,
} from "./verificationContexts"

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

type LoginPageContext = {
  tabId: number
  origin: string
  requestId: string
  signal?: AbortSignal
  assertOrigin(): Promise<void>
}

type PageProtectionContext = LoginPageContext & {
  /** Absent during login. Check-in requires a delivered reminder to extend the wait. */
  allowManualVerification?: boolean
  document?: { url: string; allowLoadedRedirect?: boolean; timeoutMs?: number }
  interactionDeadline(): number
}

/** One window owns both site and redirect notices, with one extension per phase. */
export function createLoginPageProtection(
  context: LoginPageContext & {
    ownerWindowId?: number
    waitForTab: WaitForLoginTab
  },
) {
  const { requestId, tabId, ownerWindowId, signal } = context
  let deadline = 0
  let redirectDeadline = 0
  let allowManualVerification: boolean | undefined
  const verification: VerificationContext = {
    tabId,
    ownerWindowId,
    reason: LOGIN_VERIFICATION_REASONS.Login,
    reserveManualWait() {
      const reserved = verification.authorization ? redirectDeadline : deadline
      if (reserved) return reserved
      deadline = Date.now() + TURNSTILE_MANUAL_WAIT_MS
      if (verification.authorization) redirectDeadline = deadline
      return deadline
    },
  }
  const interactionDeadline = () => deadline
  const requestAssist = async (
    reason?: LoginVerificationReason,
    authorization?: VerificationContext["authorization"],
  ) => {
    signal?.throwIfAborted()
    verification.reason = reason
    verification.authorization = authorization
    return requestLoginVerificationAssist(requestId)
  }
  return {
    dispose: registerLoginVerificationContext(requestId, verification),
    interactionDeadline,
    requestAssist,
    setVerificationReason(
      reason: LoginVerificationReason,
      allowManual?: boolean,
    ) {
      signal?.throwIfAborted()
      verification.reason = reason
      allowManualVerification = allowManual
    },
    waitForSite: (document?: PageProtectionContext["document"]) =>
      waitForBrowserLoginPageProtection({
        ...context,
        document,
        allowManualVerification,
        interactionDeadline,
      }),
    waitForRedirect: (redirect: ProtectedRedirect) =>
      waitForProtectedRedirect(
        {
          tabId,
          requestId,
          waitForTab: context.waitForTab,
          openedDeadline: () => redirectDeadline,
          remind: (notice) =>
            requestAssist(LOGIN_VERIFICATION_REASONS.Login, notice),
        },
        redirect,
      ),
  }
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
  let probeStarted = false
  let deliveryFailed = false
  const onProbeActive = (active: boolean) => {
    if (active) probeStarted = true
    else if (deliveryFailed) stop.abort()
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
    if (result !== false || !probeStarted) return result
    // The adapter bounds the current or already scheduled probe. Stop before
    // it schedules another one, without starting a separate manual wait.
    deliveryFailed = true
    return await clearance.catch((error) => {
      if (stop.signal.aborted) return false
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
