import {
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_TOKEN_WAIT_STATUSES,
  type TurnstileTokenWaitResult,
} from "~/types/turnstile"

import { isCheckInElementShown } from "./discovery/evidence/visibility"
import {
  altchaWidget,
  capWidget,
  isSignInAltchaWidget,
  isSignInCapWidget,
  observeProofWidgets,
  readAltchaToken,
} from "./nativeProof"
import {
  detectTurnstileWidget,
  readTurnstileTokenFromDom,
} from "./turnstile/dom"
import { VERIFICATION_INTERACTION_STATES } from "./turnstile/interaction"
import {
  waitForVerificationAppearance,
  waitForVerificationCompletion,
  type VerificationWaitOptions,
} from "./verificationWait"

type SignInProofCandidate = {
  element: Element
  spec: typeof capWidget | typeof altchaWidget
}

/** Collect visible same-origin Cap and ALTCHA widgets inside the sign-in form. */
function readSignInProofCandidates(): SignInProofCandidate[] {
  const capCandidates = Array.from(
    document.querySelectorAll(capWidget.selector),
  )
    .filter(
      (element) => isSignInCapWidget(element) && isCheckInElementShown(element),
    )
    .map((element) => ({ element, spec: capWidget }))
  const altchaCandidates = Array.from(
    document.querySelectorAll(altchaWidget.selector),
  )
    .filter(
      (element) =>
        isSignInAltchaWidget(element) && isCheckInElementShown(element),
    )
    .map((element) => ({ element, spec: altchaWidget }))
  return [...capCandidates, ...altchaCandidates]
}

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
  const initial = await waitForVerificationAppearance(() => {
    const current = readSignInProofCandidates()
    if (current.length) return current
    if (detectTurnstileWidget().hasTurnstile) return []
  })
  // No unambiguous sign-in proof means the ordinary Turnstile wait applies.
  const candidate = initial?.length === 1 ? initial[0] : undefined
  if (
    !candidate ||
    candidate.spec.state(candidate.element) === candidate.spec.verified
  )
    return
  const { element: widget, spec } = candidate
  const isAltcha = spec.provider === PAGE_VERIFICATION_PROVIDERS.Altcha
  let altchaEventPayload: string | null = null
  const onAltchaStateChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{ state?: unknown; payload?: unknown }>
    ).detail
    if (
      detail?.state === altchaWidget.verified &&
      typeof detail.payload === "string" &&
      detail.payload.trim()
    ) {
      altchaEventPayload = detail.payload.trim()
    } else if (
      detail?.state === "error" ||
      detail?.state === "expired" ||
      detail?.state === "unverified"
    ) {
      altchaEventPayload = null
    }
  }
  if (isAltcha) widget.addEventListener("statechange", onAltchaStateChange)
  try {
    const ready =
      readTurnstileTokenFromDom() ??
      (await params.readTurnstilePageToken()) ??
      readTurnstileTokenFromDom()
    if (ready)
      return {
        detection: detectTurnstileWidget(),
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
        token: ready,
      }
    const observed = observeProofWidgets(spec, () => {
      const current = readSignInProofCandidates()
      return current.length === 1 && current[0]!.element === widget
        ? [widget]
        : []
    })
    // The same widget may have finished during the page read. The completion
    // waiter samples its state before activation, but must never take a replacement.
    if (!observed) return
    const result = await waitForVerificationCompletion(observed, params)
    const current = readSignInProofCandidates()
    const provider = spec.provider
    const detection = detectTurnstileWidget()
    if (
      result.status === PAGE_VERIFICATION_STATUSES.Completed &&
      current.length === 1 &&
      current[0]!.element === widget
    ) {
      const token = isAltcha
        ? (readAltchaToken(widget) ?? altchaEventPayload)
        : widget
            .querySelector<HTMLInputElement>(
              'input[type="hidden"][name="cap-token"]',
            )
            ?.value.trim()
      if (token)
        return {
          provider,
          detection,
          token,
          status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
        }
    }
    return {
      provider,
      detection,
      token: null,
      status:
        params.allowManualVerification === false &&
        observed.interactionState?.() ===
          VERIFICATION_INTERACTION_STATES.Required
          ? TURNSTILE_TOKEN_WAIT_STATUSES.ManualRequired
          : TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
    }
  } finally {
    if (isAltcha) widget.removeEventListener("statechange", onAltchaStateChange)
  }
}
