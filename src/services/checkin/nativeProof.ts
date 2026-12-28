import { PAGE_VERIFICATION_PROVIDERS } from "~/types/turnstile"

import { isCheckInElementShown } from "./discovery/evidence/visibility"
import { VERIFICATION_INTERACTION_STATES } from "./turnstile/interaction"
import type { ObservedVerification } from "./verificationWait"

const NATIVE_PROOF_STATES = {
  Unverified: "unverified",
  Verifying: "verifying",
  Verified: "verified",
  Done: "done",
  Error: "error",
  Expired: "expired",
} as const

const NEW_API_SIGN_IN_PATH = "/sign-in"

export const altchaWidget = {
  provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
  selector: "altcha-widget",
  challengeAttributes: ["challenge", "challengeurl"] as const,
  verified: NATIVE_PROOF_STATES.Verified,
  state: (element: Element) =>
    (element.shadowRoot ?? element)
      .querySelector(".altcha[data-state]")
      ?.getAttribute("data-state"),
  control(element: Element) {
    if (this.state(element) !== NATIVE_PROOF_STATES.Unverified) return
    const checkbox = (
      element.shadowRoot ?? element
    ).querySelector<HTMLInputElement>('input[type="checkbox"]')
    if (checkbox && !checkbox.disabled && !checkbox.checked) return checkbox
  },
}

// New API can open Cap in a security dialog after the check-in click. Its
// own completion callback submits the claim, even on the "turnstile" route.
export const capWidget = {
  provider: PAGE_VERIFICATION_PROVIDERS.Cap,
  selector: "cap-widget",
  endpointAttribute: "data-cap-api-endpoint",
  clearanceMarker: "__cap_clearance",
  verified: NATIVE_PROOF_STATES.Done,
  state: (element: Element) =>
    element.shadowRoot?.querySelector(".captcha")?.getAttribute("data-state"),
  control(element: Element) {
    return element.shadowRoot?.querySelector<HTMLElement>(
      '.captcha:not([data-state]) .captcha-trigger[role="button"]:not([disabled]):not([aria-disabled="true"])',
    )
  },
}

/** Activate only one unambiguous control, even if its callback replaces the widget. */
export function observeProofWidgets(
  widget: typeof altchaWidget | typeof capWidget,
  currentWidgets: () => Element[],
): ObservedVerification | undefined {
  const initialWidgets = currentWidgets()
  if (!initialWidgets.length) return undefined
  let activated = false
  return {
    provider: widget.provider,
    surfaces: initialWidgets,
    isPending: () =>
      currentWidgets().some(
        (element) => widget.state(element) !== widget.verified,
      ),
    interactionState: () => {
      const pending = currentWidgets()
        .map(widget.state)
        .filter((value) => value !== widget.verified)
      // Cap and ALTCHA stop processing on terminal states until the user retries.
      if (
        (widget === capWidget && pending.includes(NATIVE_PROOF_STATES.Error)) ||
        (widget === altchaWidget &&
          (pending.includes(NATIVE_PROOF_STATES.Error) ||
            pending.includes(NATIVE_PROOF_STATES.Expired)))
      )
        return VERIFICATION_INTERACTION_STATES.Required
      return pending.length &&
        pending.every((value) => value === NATIVE_PROOF_STATES.Verifying)
        ? VERIFICATION_INTERACTION_STATES.Verifying
        : VERIFICATION_INTERACTION_STATES.Unknown
    },
    tryAutoVerify: () => {
      // Multiple new challenges cannot be attributed to one native action.
      // Leave their completion to the existing manual-assistance path.
      const widgets = currentWidgets()
      if (activated || widgets.length !== 1) return
      const control = widget.control(widgets[0]!)
      if (!control || !isCheckInElementShown(control)) return
      // Native callbacks may replace the widget; that must not authorize replay.
      activated = true
      control.click()
    },
  }
}

/**
 * New API mounts a persistent Cap control alongside the sign-in password.
 * A page-level clearance checkpoint instead replaces the document on success.
 */
export function isSignInCapWidget(element: Element): boolean {
  const endpoint = element.getAttribute(capWidget.endpointAttribute)
  if (
    element.localName !== capWidget.selector ||
    location.pathname !== NEW_API_SIGN_IN_PATH ||
    !element.closest("form")?.querySelector('input[type="password"]') ||
    !endpoint
  )
    return false
  try {
    const url = new URL(endpoint, location.href)
    return (
      url.origin === location.origin &&
      !url.pathname.includes(capWidget.clearanceMarker) &&
      /^\/cap\/[^/]+\/?$/.test(url.pathname)
    )
  } catch {
    return false
  }
}

/** Check that an `<altcha-widget>` points to a non-root same-origin challenge endpoint. */
function hasSameOriginAltchaChallenge(element: Element): boolean {
  const endpoint = altchaWidget.challengeAttributes
    .map((attribute) => element.getAttribute(attribute)?.trim())
    .find(Boolean)
  if (!endpoint) return false
  try {
    const url = new URL(endpoint, location.href)
    return url.origin === location.origin && url.pathname.length > 1
  } catch {
    return false
  }
}

/**
 * Flowbee and ALTCHA-enabled New API deployments mount `<altcha-widget>` in
 * the password sign-in form; completing it populates the proof without
 * triggering a check-in or login submission.
 */
export function isSignInAltchaWidget(element: Element): boolean {
  return (
    element.localName === altchaWidget.selector &&
    location.pathname === NEW_API_SIGN_IN_PATH &&
    Boolean(element.closest("form")?.querySelector('input[type="password"]')) &&
    hasSameOriginAltchaChallenge(element)
  )
}

/**
 * Match a same-origin `<altcha-widget>` mounted inside a check-in dialog
 * (for example Flowbee's `/invite` "Security Check" modal).
 */
export function isDialogAltchaWidget(element: Element): boolean {
  return (
    element.localName === altchaWidget.selector &&
    Boolean(element.closest('dialog, [role="dialog"]')) &&
    hasSameOriginAltchaChallenge(element)
  )
}

/** Read a verified ALTCHA proof from open shadow DOM or light DOM hidden input. */
export function readAltchaToken(element: Element): string | null {
  const selector = 'input[type="hidden"][name="altcha"]'
  const fromRoot = (element.shadowRoot ?? element)
    .querySelector<HTMLInputElement>(selector)
    ?.value.trim()
  if (fromRoot) return fromRoot
  const fromLightDom = element
    .querySelector<HTMLInputElement>(selector)
    ?.value.trim()
  return fromLightDom || null
}
