import {
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_TOKEN_WAIT_STATUSES,
  type TurnstileTokenWaitResult,
} from "~/types/turnstile"

import { isCheckInElementShown } from "./discovery/evidence/visibility"
import {
  capWidget,
  isSignInCapWidget,
  observeProofWidgets,
} from "./nativeProof"
import {
  detectTurnstileWidget,
  readTurnstileTokenFromDom,
} from "./turnstile/dom"
import {
  waitForVerificationAppearance,
  waitForVerificationCompletion,
  type VerificationWaitOptions,
} from "./verificationWait"

/**
 * Only the observed same-origin New API sign-in form may supply a check-in
 * response. Native check-in dialogs submit through their own callback.
 */
export async function waitForSignInCap(
  params: VerificationWaitOptions & { origin: string },
): Promise<TurnstileTokenWaitResult | undefined> {
  if (location.origin !== params.origin) return
  const widgets = () =>
    Array.from(document.querySelectorAll(capWidget.selector)).filter(
      (widget) => isSignInCapWidget(widget) && isCheckInElementShown(widget),
    )
  const initial = await waitForVerificationAppearance(() => {
    const current = widgets()
    // An existing Turnstile response is usable independently of a stale Cap.
    if (current.length) return readTurnstileTokenFromDom() ? [] : current
    if (detectTurnstileWidget().hasTurnstile) return []
  })
  if (!initial?.length) return
  const detection = detectTurnstileWidget()
  const provider = PAGE_VERIFICATION_PROVIDERS.Cap
  const unavailable = {
    provider,
    detection,
    token: null,
    status:
      params.allowManualVerification === false
        ? TURNSTILE_TOKEN_WAIT_STATUSES.ManualRequired
        : TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
  } as const
  const [widget] = initial
  if (!widget || initial.length !== 1) return unavailable
  const observed = observeProofWidgets(capWidget, () => {
    const current = widgets()
    return current.length === 1 && current[0] === widget ? current : []
  })
  // Nothing started on an already completed or detached widget. Let Turnstile
  // read its page API and report absence so the usual context fallback applies.
  if (!observed?.isPending()) return
  const result = await waitForVerificationCompletion(observed, params)
  const current = widgets()
  if (
    result.status !== PAGE_VERIFICATION_STATUSES.Completed ||
    current.length !== 1 ||
    current[0] !== widget
  )
    return unavailable
  const token = widget
    .querySelector<HTMLInputElement>('input[type="hidden"][name="cap-token"]')
    ?.value.trim()
  return token
    ? {
        provider,
        detection,
        token,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
      }
    : unavailable
}
