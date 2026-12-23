import {
  TURNSTILE_ASSIST_TURN_WAIT_MS,
  TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
  VERIFICATION_AUTO_WAIT_MS,
  VERIFICATION_REMINDER_WAIT_MS,
} from "~/constants/turnstile"
import {
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  type PageVerificationProvider,
  type PageVerificationResult,
} from "~/types/turnstile"

import {
  shouldRequestVerificationAssist,
  VERIFICATION_INTERACTION_STATES,
  type VerificationInteractionState,
} from "./turnstile/interaction"
import { createVerificationManualWindow } from "./verificationManualWindow"

const POLL_INTERVAL_MS = 250
const APPEARANCE_WAIT_MS = 2_000

/** Give the page time to hydrate or redirect before declaring a widget absent. */
export async function waitForVerificationAppearance<T>(
  observe: () => T | undefined,
): Promise<T | undefined> {
  const deadline = Date.now() + APPEARANCE_WAIT_MS
  while (Date.now() <= deadline) {
    const observed = observe()
    if (observed !== undefined) return observed
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
}
export type VerificationWaitOptions = {
  requestId?: string
  allowManualVerification?: boolean
  requestAssist: () => Promise<unknown> | unknown
}

export type ObservedVerification = {
  provider: PageVerificationProvider
  surfaces: readonly Element[]
  isPending: () => boolean
  interactionState?: () => VerificationInteractionState
  tryAutoVerify?: () => void
}

type Verification = Omit<ObservedVerification, "surfaces">

/**
 * Share the automatic, reminder and user interaction budgets across native
 * page submissions and sign-in widgets. A new observation never resets them.
 */
export async function waitForVerificationCompletion(
  observed: Verification,
  params: VerificationWaitOptions,
  refresh?: () => Verification | undefined,
): Promise<PageVerificationResult> {
  const manualWindow = createVerificationManualWindow(
    params.allowManualVerification === false ? undefined : params.requestId,
  )
  try {
    let provider = observed.provider
    const startedAt = Date.now()
    const autoDeadline = startedAt + TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS
    let deadline = autoDeadline
    let assistPendingUntil = 0
    let assistRequested = false
    // Sample state once more after a timer wakes at or beyond the deadline.
    while (true) {
      if (!observed.isPending()) {
        const next = refresh?.()
        if (next?.isPending()) {
          observed = next
          provider = next.provider
        } else {
          // Completion only permits the native action; status still needs readback.
          return { status: PAGE_VERIFICATION_STATUSES.Completed, provider }
        }
      }

      provider = observed.provider
      observed.tryAutoVerify?.()

      const state =
        observed.interactionState?.() ?? VERIFICATION_INTERACTION_STATES.Unknown
      if (state === VERIFICATION_INTERACTION_STATES.Verifying) {
        deadline = Math.max(deadline, startedAt + VERIFICATION_AUTO_WAIT_MS)
      }
      if (
        !assistRequested &&
        shouldRequestVerificationAssist(state, autoDeadline)
      ) {
        if (params.allowManualVerification === false) break
        // Cap has stopped processing. Only a delivered reminder or an opened
        // verification window should extend the wait for a manual retry.
        if (
          provider === PAGE_VERIFICATION_PROVIDERS.Cap &&
          state === VERIFICATION_INTERACTION_STATES.Required
        )
          deadline = Date.now()
        assistRequested = true
        assistPendingUntil = Date.now() + TURNSTILE_ASSIST_TURN_WAIT_MS
        void Promise.resolve()
          .then(() => params.requestAssist())
          .then(
            (accepted) => accepted !== false,
            () => false,
          )
          .then((accepted) => {
            assistPendingUntil = 0
            if (accepted) deadline = Date.now() + VERIFICATION_REMINDER_WAIT_MS
          })
      }
      if (
        Date.now() >=
        manualWindow.getDeadline(Math.max(deadline, assistPendingUntil))
      )
        break
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
    }

    return { status: PAGE_VERIFICATION_STATUSES.Required, provider }
  } finally {
    manualWindow.dispose()
  }
}
