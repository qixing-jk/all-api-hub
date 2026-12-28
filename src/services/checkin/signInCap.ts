import type { AccountSiteType } from "~/constants/siteType"
import { verifyAccountBrowserIdentity } from "~/services/accountBrowserSession/identityVerification"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
  TURNSTILE_TOKEN_WAIT_STATUSES,
  type TurnstilePreTrigger,
  type TurnstileTokenWaitResult,
} from "~/types/turnstile"

import { isCheckInElementShown } from "./discovery/evidence/visibility"
import {
  altchaWidget,
  capWidget,
  isDialogAltchaWidget,
  isSignInAltchaWidget,
  isSignInCapWidget,
  observeProofWidgets,
  readAltchaToken,
} from "./nativeProof"
import {
  clearCheckinPageActionState,
  resolveCheckinPageActionTarget,
  triggerCheckinPageAction,
} from "./pageAction"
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

const DIALOG_ALTCHA_HYDRATION_WAIT_MS = 1_500
const DIALOG_ALTCHA_APPEARANCE_WAIT_MS = 8_000
const DIALOG_ALTCHA_POLL_INTERVAL_MS = 100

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

/** Collect visible same-origin ALTCHA widgets newly mounted inside a check-in dialog. */
function readDialogAltchaCandidates(
  baselineWidgets: ReadonlySet<Element>,
): Element[] {
  return Array.from(document.querySelectorAll(altchaWidget.selector)).filter(
    (element) =>
      !baselineWidgets.has(element) &&
      isDialogAltchaWidget(element) &&
      isCheckInElementShown(element),
  )
}

/** Wait boundedly for a condition to become non-undefined. */
async function waitUntilObserved<T>(
  observe: () => T | undefined,
  timeoutMs: number,
): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() <= deadline) {
    const observed = observe()
    if (observed !== undefined) return observed
    await new Promise((resolve) =>
      setTimeout(resolve, DIALOG_ALTCHA_POLL_INTERVAL_MS),
    )
  }
}

/**
 * Only the observed same-origin New API sign-in form may supply a check-in
 * response. Native check-in dialogs submit through their own callback unless
 * explicitly intercepted via `waitForDialogAltchaProof`.
 */
export async function waitForSignInCap(
  params: VerificationWaitOptions & {
    origin: string
    readTurnstilePageToken: () => Promise<string | null>
    stopEarly?: () => boolean
  },
): Promise<TurnstileTokenWaitResult | undefined> {
  if (location.origin !== params.origin) return
  const initial = await waitForVerificationAppearance(() => {
    const current = readSignInProofCandidates()
    if (current.length) return current
    if (detectTurnstileWidget().hasTurnstile || params.stopEarly?.()) return []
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

/**
 * Trigger a signed-in check-in dialog (such as Flowbee's `/invite` "Check in
 * now" modal), intercept its `<altcha-widget>` `statechange` in capture phase
 * before the page's auto-submitting `onVerify` callback runs, and return the
 * DOM-flushed proof for extension replay.
 *
 * If the widget verifies without capture-phase interception (for example if the
 * hidden input was not populated before `statechange` fired), replay is
 * forbidden and `nativeSubmitted: true` is returned so the caller reconciles
 * via status readback without risking a duplicate claim.
 */
export async function waitForDialogAltchaProof(
  params: VerificationWaitOptions & {
    origin: string
    preTrigger: TurnstilePreTrigger
    expectedUserId?: string
    siteType?: AccountSiteType
    url?: string
    appearanceTimeoutMs?: number
  },
): Promise<TurnstileTokenWaitResult | undefined> {
  if (location.origin !== params.origin) return
  if (params.preTrigger.kind === TURNSTILE_PRE_TRIGGER_KINDS.None) return

  const target = await waitUntilObserved(
    () => resolveCheckinPageActionTarget(params.preTrigger) ?? undefined,
    DIALOG_ALTCHA_HYDRATION_WAIT_MS,
  )
  if (!target) return

  const normalizedExpectedUserId = normalizeAccountIdentity(
    params.expectedUserId,
  )
  if (normalizedExpectedUserId && params.siteType) {
    const userId = await verifyAccountBrowserIdentity({
      siteType: params.siteType,
      url: params.url ?? location.href,
      fresh: true,
    })
    if (!userId || userId !== normalizedExpectedUserId) return
  }

  const baselineWidgets = new Set(
    document.querySelectorAll(altchaWidget.selector),
  )

  let trackedWidget: Element | null = null
  let capturedToken: string | null = null
  let interceptedWidget: Element | null = null
  let nativeSubmitUnintercepted = false

  const isCandidateDialogWidget = (node: unknown): node is Element =>
    node instanceof Element &&
    !baselineWidgets.has(node) &&
    isDialogAltchaWidget(node) &&
    (trackedWidget === null || node === trackedWidget)

  const onCaptureStateChange = (event: Event) => {
    const candidate = event.target
    if (!isCandidateDialogWidget(candidate)) return
    const state = altchaWidget.state(candidate)
    if (state === altchaWidget.verified) {
      const token = readAltchaToken(candidate)
      if (token) {
        // Stop propagation in capture phase before the page's target listener
        // dispatches its own native check-in POST.
        event.stopPropagation()
        capturedToken = token
        interceptedWidget = candidate
        trackedWidget ??= candidate
      } else {
        // Hidden input was not yet populated; do not swallow blindly and do
        // not allow a second replay submission.
        nativeSubmitUnintercepted = true
        capturedToken = null
        interceptedWidget = null
      }
    } else if (
      state === "error" ||
      state === "expired" ||
      state === "unverified"
    ) {
      capturedToken = null
      if (interceptedWidget === candidate) interceptedWidget = null
    }
  }

  const onCaptureVerified = (event: Event) => {
    const candidate = event.target
    if (!isCandidateDialogWidget(candidate)) return
    if (interceptedWidget === candidate && capturedToken) {
      event.stopPropagation()
    }
  }

  document.addEventListener("statechange", onCaptureStateChange, true)
  document.addEventListener("verified", onCaptureVerified, true)

  try {
    const attempt = triggerCheckinPageAction({
      requestId: params.requestId,
      trigger: {
        ...params.preTrigger,
        throttle: { maxAttempts: 1 },
      },
    })
    if (!attempt.clicked) return

    const appeared = await waitUntilObserved(() => {
      if (interceptedWidget && capturedToken) return [interceptedWidget]
      if (nativeSubmitUnintercepted) return []
      const current = readDialogAltchaCandidates(baselineWidgets)
      return current.length ? current : undefined
    }, params.appearanceTimeoutMs ?? DIALOG_ALTCHA_APPEARANCE_WAIT_MS)

    const detection = detectTurnstileWidget()
    if (interceptedWidget && capturedToken && !nativeSubmitUnintercepted) {
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection,
        token: capturedToken,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
      }
    }
    if (nativeSubmitUnintercepted) {
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
        nativeSubmitted: true,
      }
    }

    const widget = appeared?.length === 1 ? appeared[0] : undefined
    if (!widget) {
      return {
        detection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.NotPresent,
      }
    }
    trackedWidget = widget

    if (altchaWidget.state(widget) === altchaWidget.verified) {
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
        nativeSubmitted: true,
      }
    }

    const observed = observeProofWidgets(altchaWidget, () => {
      const current = readDialogAltchaCandidates(baselineWidgets)
      return current.length === 1 && current[0] === widget ? [widget] : []
    })
    if (!observed) {
      return {
        detection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.NotPresent,
      }
    }

    const result = await waitForVerificationCompletion(observed, params)
    const current = readDialogAltchaCandidates(baselineWidgets)
    const finalDetection = detectTurnstileWidget()
    if (nativeSubmitUnintercepted) {
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection: finalDetection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
        nativeSubmitted: true,
      }
    }
    if (
      result.status === PAGE_VERIFICATION_STATUSES.Completed &&
      current.length === 1 &&
      current[0] === widget
    ) {
      if (interceptedWidget === widget && capturedToken) {
        return {
          provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
          detection: finalDetection,
          token: capturedToken,
          status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
        }
      }
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection: finalDetection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
        nativeSubmitted: true,
      }
    }
    if (result.status === PAGE_VERIFICATION_STATUSES.Completed) {
      return {
        provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
        detection: finalDetection,
        token: null,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
        nativeSubmitted: true,
      }
    }

    return {
      provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
      detection: finalDetection,
      token: null,
      status:
        params.allowManualVerification === false &&
        observed.interactionState?.() ===
          VERIFICATION_INTERACTION_STATES.Required
          ? TURNSTILE_TOKEN_WAIT_STATUSES.ManualRequired
          : TURNSTILE_TOKEN_WAIT_STATUSES.Timeout,
    }
  } finally {
    clearCheckinPageActionState(params.requestId)
    document.removeEventListener("statechange", onCaptureStateChange, true)
    document.removeEventListener("verified", onCaptureVerified, true)
  }
}
