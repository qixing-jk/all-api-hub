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
  params: VerificationWaitOptions & {
    origin: string
    readTurnstilePageToken: () => Promise<string | null>
  },
): Promise<TurnstileTokenWaitResult | undefined> {
  if (location.origin !== params.origin) return
  const widgets = () =>
    Array.from(document.querySelectorAll(capWidget.selector)).filter(
      (widget) => isSignInCapWidget(widget) && isCheckInElementShown(widget),
    )
  const initial = await waitForVerificationAppearance(() => {
    const current = widgets()
    if (current.length) return current
    if (detectTurnstileWidget().hasTurnstile) return []
  })
  // No Cap attempt means the ordinary Turnstile wait and context fallback apply.
  const widget = initial?.length === 1 ? initial[0] : undefined
  if (!widget || capWidget.state(widget) === capWidget.verified) return
  const readTurnstile = async (): Promise<
    TurnstileTokenWaitResult | undefined
  > => {
    const token =
      readTurnstileTokenFromDom() ?? (await params.readTurnstilePageToken())
    if (token)
      return {
        detection: detectTurnstileWidget(),
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
        token,
      }
  }
  const ready = await readTurnstile()
  if (ready) return ready
  const observed = observeProofWidgets(capWidget, () => {
    const current = widgets()
    return current.length === 1 && current[0] === widget ? current : []
  })
  if (!observed?.isPending()) return
  const result = await waitForVerificationCompletion(observed, params)
  const current = widgets()
  const provider = PAGE_VERIFICATION_PROVIDERS.Cap
  const detection = detectTurnstileWidget()
  if (
    result.status === PAGE_VERIFICATION_STATUSES.Completed &&
    current.length === 1 &&
    current[0] === widget
  ) {
    const token = widget
      .querySelector<HTMLInputElement>('input[type="hidden"][name="cap-token"]')
      ?.value.trim()
    if (token)
      return {
        provider,
        detection,
        token,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
      }
  }
  // A proof may have arrived while Cap was pending. Only read it passively,
  // without starting a second challenge or extending the reminder window.
  return (
    (await readTurnstile()) ?? {
      provider,
      detection,
      token: null,
      status:
        params.allowManualVerification === false
          ? TURNSTILE_TOKEN_WAIT_STATUSES.ManualRequired
          : TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
    }
  )
}
