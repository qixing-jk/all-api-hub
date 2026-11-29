import {
  TURNSTILE_ASSIST_TURN_WAIT_MS,
  TURNSTILE_CONTAINER_SELECTOR,
  TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
  TURNSTILE_IFRAME_SELECTOR,
  TURNSTILE_RESPONSE_FIELD_SELECTOR,
  VERIFICATION_AUTO_WAIT_MS,
  VERIFICATION_REMINDER_WAIT_MS,
} from "~/constants/turnstile"
import { isCheckInElementShown } from "~/services/checkin/discovery/evidence/visibility"
import {
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  type PageVerificationResult,
} from "~/types/turnstile"

import {
  observeTurnstileInteraction,
  shouldRequestVerificationAssist,
  VERIFICATION_INTERACTION_STATES,
  type VerificationInteractionState,
} from "./turnstile/interaction"
import { createVerificationManualWindow } from "./verificationManualWindow"

const APPEARANCE_WAIT_MS = 2_000
const POLL_INTERVAL_MS = 250
const ALTCHA_STATES = {
  Unverified: "unverified",
  Verifying: "verifying",
  Verified: "verified",
} as const

// Scripts and page text alone do not establish that this action needs a captcha.
const WIDGETS = [
  {
    provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
    widget: `${TURNSTILE_CONTAINER_SELECTOR}, ${TURNSTILE_IFRAME_SELECTOR}`,
    response: TURNSTILE_RESPONSE_FIELD_SELECTOR,
  },
  {
    provider: PAGE_VERIFICATION_PROVIDERS.Recaptcha,
    widget:
      '.g-recaptcha, iframe[src*="/recaptcha/api2/anchor"], iframe[src*="/recaptcha/api2/bframe"], iframe[src*="/recaptcha/enterprise/anchor"], iframe[src*="/recaptcha/enterprise/bframe"]',
    response: '[name="g-recaptcha-response"]',
  },
  {
    provider: PAGE_VERIFICATION_PROVIDERS.Hcaptcha,
    widget: '.h-captcha, iframe[src*="hcaptcha.com/captcha"]',
    response: '[name="h-captcha-response"]',
  },
] as const

type ObservedVerification = {
  provider: Exclude<
    PageVerificationResult,
    { status: typeof PAGE_VERIFICATION_STATUSES.NotPresent }
  >["provider"]
  isPending: () => boolean
  interactionState?: () => VerificationInteractionState
  tryAutoVerify?: () => void
}

type ScopedVerification = ObservedVerification & { scope: Element }

const CAPTCHA_HINT = /captcha|verification\s*code|验证码|驗證碼/i

/** Read semantic labels and resource paths without examining entered answers. */
function hasCaptchaHint(element: Element): boolean {
  return CAPTCHA_HINT.test(
    ["alt", "placeholder", "aria-label", "name", "id", "src"]
      .map((attribute) => element.getAttribute(attribute) ?? "")
      .join(" "),
  )
}

const IMAGE_INSTRUCTION =
  /(?:enter|type).{0,40}(?:image|picture|characters)|(?:select|click).{0,70}(?:image|picture|shapes)|(?:drag|slide).{0,60}(?:puzzle|verify|verification)|rotate.{0,40}(?:image|picture)|图形验证码|圖片驗證碼|图片验证码|(?:输入|輸入).{0,15}(?:图|圖|字符)|(?:点选|點選|点击|點擊|拖动|拖動|滑动|滑動|旋转|旋轉).{0,30}(?:图|圖|验证|驗證)/i

/** Require an image resource, drawing surface or image background. */
function hasChallengeSurface(element: Element): boolean {
  return (
    isCheckInElementShown(element) &&
    (element.tagName === "CANVAS" ||
      (element.tagName === "IMG" && !!element.getAttribute("src")) ||
      getComputedStyle(element).backgroundImage.startsWith("url("))
  )
}

/** Find local verification UI without requiring a vendor's CSS naming. */
function* observeGenericVerification(): Generator<ScopedVerification> {
  const scopes = new Set<Element>()
  for (const surface of document.querySelectorAll(
    "img, canvas, [style*='background']",
  )) {
    if (!hasChallengeSurface(surface)) continue
    let scope = surface.parentElement
    for (
      let depth = 0;
      scope && depth < 4;
      depth++, scope = scope.parentElement
    ) {
      if (scope === document.body || scope === document.documentElement) break
      scopes.add(scope)
      if (scope.matches('[role="dialog"], dialog, form, section')) break
    }
  }
  const observedScopes: Element[] = []
  for (const scope of scopes) {
    // Keep the smallest matching challenge container. A broader account section
    // can remain visible after its nested challenge has been removed.
    if (observedScopes.some((observed) => scope.contains(observed))) continue
    if (!isCheckInElementShown(scope)) continue
    const text = (scope.textContent ?? "").slice(0, 2_000)
    const instruction = IMAGE_INSTRUCTION.test(text)
    const surfaces = Array.from(
      scope.querySelectorAll("img, canvas, [style*='background']"),
    ).filter(hasChallengeSurface)
    const visualHint = surfaces.some(hasCaptchaHint)
    const hasCurrentSurface = () =>
      Array.from(
        scope.querySelectorAll("img, canvas, [style*='background']"),
      ).some(
        (element) =>
          hasChallengeSurface(element) &&
          (!visualHint || hasCaptchaHint(element)),
      )
    const inputs = Array.from(
      scope.querySelectorAll<HTMLInputElement>(
        'input:not([type="hidden"]):not([type="password"]):not([type="email"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea',
      ),
    ).filter((input) => isCheckInElementShown(input) && !input.disabled)
    const answer = inputs.some(
      (input) =>
        hasCaptchaHint(input) ||
        Array.from(input.labels ?? []).some((label) =>
          CAPTCHA_HINT.test(label.textContent ?? ""),
        ) ||
        IMAGE_INSTRUCTION.test(
          input.getAttribute("aria-label") ??
            input.getAttribute("placeholder") ??
            "",
        ),
    )
    if (
      surfaces.length &&
      ((visualHint && answer) ||
        (instruction &&
          inputs.length &&
          (answer || /captcha|图形验证码|图片验证码|圖片驗證碼/i.test(text))))
    ) {
      observedScopes.push(scope)
      yield {
        scope,
        provider: PAGE_VERIFICATION_PROVIDERS.Image,
        isPending: () => isCheckInElementShown(scope) && hasCurrentSurface(),
      }
      continue
    }
    if (
      surfaces.length &&
      instruction &&
      (/captcha|verif|human|security|人机|人機|验证|驗證/i.test(text) ||
        /(?:select|click).{0,70}(?:matching|in order|shown above)|(?:drag|slide).{0,60}puzzle|rotate.{0,40}(?:upright|correct)|按.{0,8}(?:顺序|順序)|拼图|拼圖/i.test(
          text,
        )) &&
      Array.from(
        scope.querySelectorAll(
          '[role="slider"], input[type="range"], [tabindex], [draggable="true"], button',
        ),
      ).some(isCheckInElementShown)
    ) {
      observedScopes.push(scope)
      yield {
        scope,
        provider: PAGE_VERIFICATION_PROVIDERS.Interactive,
        isPending: () => isCheckInElementShown(scope) && hasCurrentSurface(),
      }
    }
  }
}

/** Only visible, interactive vendor widgets can require user intervention. */
function shownVendorWidgets(selector: string): Element[] {
  return Array.from(document.querySelectorAll(selector)).filter(
    (element) =>
      isCheckInElementShown(element) &&
      !element.closest('.grecaptcha-badge, [data-size="invisible"]') &&
      !/[?&]size=invisible\b/i.test(element.getAttribute("src") ?? ""),
  )
}

const VERIFICATION_DIALOG_SELECTOR = 'dialog, [role="dialog"]'

/** Keep post-click widgets within their initially observed containers during hydration. */
function observeVendorWidgets(
  selector: string,
  existingWidgets?: ReadonlySet<Element>,
  trackRootReplacement = false,
): () => Element[] {
  const scopeOf = (element: Element) =>
    element.closest(`${VERIFICATION_DIALOG_SELECTOR}, form, section`)
  const candidates = () =>
    shownVendorWidgets(selector).filter(
      (element) => !existingWidgets?.has(element),
    )
  const scopes = candidates().map((element) => ({
    widget: element,
    containers: new Set([
      scopeOf(element) ??
        (trackRootReplacement ? element.parentElement : undefined) ??
        element,
    ]),
    dialog: element.closest(VERIFICATION_DIALOG_SELECTOR),
  }))
  return () =>
    candidates().filter((element) => {
      if (!existingWidgets) return true
      const currentScope = scopeOf(element)
      const currentDialog = element.closest(VERIFICATION_DIALOG_SELECTOR)
      return scopes.some(({ widget, containers, dialog }) => {
        // Moving an owned widget preserves its identity and hydrated subtree,
        // without admitting independent widgets in the destination dialog.
        if (currentDialog !== dialog) return widget.contains(element)
        // Learn wrappers around the owned widget, never independent sibling
        // forms. Retaining a wrapper also permits later hydration inside it.
        if (
          currentScope &&
          (currentScope.contains(widget) || widget.contains(currentScope))
        )
          containers.add(currentScope)
        return (
          Array.from(containers).some((root) => root.contains(element)) &&
          (!currentScope ||
            containers.has(currentScope) ||
            widget.contains(element))
        )
      })
    })
}

/** Hidden response fields in visible dialogs can identify widgets outside the light DOM. */
function shownTurnstileDialogFields(
  root: ParentNode = document,
): HTMLInputElement[] {
  return Array.from(
    root.querySelectorAll<HTMLInputElement>(
      `input[type="hidden"]${TURNSTILE_RESPONSE_FIELD_SELECTOR}`,
    ),
  ).filter((field) => {
    const dialog = field.closest(VERIFICATION_DIALOG_SELECTOR)
    return (
      dialog &&
      field.parentElement &&
      isCheckInElementShown(field.parentElement) &&
      !field.closest('[data-size="invisible"]')
    )
  })
}

/** Remember visible vendor UI so unrelated, unchanged widgets are not attributed to a click. */
export function capturePageVerificationWidgets(): ReadonlySet<Element> {
  return new Set([
    ...WIDGETS.flatMap((widget) => shownVendorWidgets(widget.widget)),
    ...shownVendorWidgets("altcha-widget"),
    ...shownTurnstileDialogFields(),
    ...Array.from(observeNonVendorVerification(), ({ scope }) => scope),
  ])
}

/** Let ALTCHA's own checkbox run its PoW and native callback, without exporting proof. */
function observeAltcha(
  existingWidgets?: ReadonlySet<Element>,
): ObservedVerification | undefined {
  // Native ALTCHA activation can replace the root widget. Keep following that
  // container without repeating activation; ordinary vendor roots retain identity.
  const currentWidgets = observeVendorWidgets(
    "altcha-widget",
    existingWidgets,
    true,
  )
  if (!currentWidgets().length) return undefined
  let activated = false
  const root = (element: Element) => element.shadowRoot ?? element
  const state = (element: Element) =>
    root(element)
      .querySelector(".altcha[data-state]")
      ?.getAttribute("data-state")
  return {
    provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
    isPending: () =>
      currentWidgets().some(
        (element) => state(element) !== ALTCHA_STATES.Verified,
      ),
    interactionState: () => {
      const pending = currentWidgets()
        .map(state)
        .filter((value) => value !== ALTCHA_STATES.Verified)
      return pending.length &&
        pending.every((value) => value === ALTCHA_STATES.Verifying)
        ? VERIFICATION_INTERACTION_STATES.Verifying
        : VERIFICATION_INTERACTION_STATES.Unknown
    },
    tryAutoVerify: () => {
      // Multiple new challenges cannot be attributed to one native action.
      // Leave their completion to the existing manual-assistance path.
      const widgets = currentWidgets()
      if (activated || widgets.length !== 1) return
      const element = widgets[0]!
      if (state(element) !== ALTCHA_STATES.Unverified) return
      const checkbox = root(element).querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      )
      if (
        !checkbox ||
        checkbox.disabled ||
        checkbox.checked ||
        !isCheckInElementShown(checkbox)
      )
        return
      // Native callbacks may replace the widget; that must not authorize replay.
      activated = true
      checkbox.click()
    },
  }
}

/** Accept tokens only from an unambiguous container of the active widgets. */
function hasActiveWidgetResponse(
  widget: (typeof WIDGETS)[number],
  activeWidgets: Element[],
): boolean {
  return activeWidgets.filter(isCheckInElementShown).every((element) => {
    for (
      let scope: Element | null = element;
      scope && scope !== document.body && scope !== document.documentElement;
      scope = scope.parentElement
    ) {
      const fields = Array.from(
        scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          widget.response,
        ),
      ).filter(
        (field) =>
          field.parentElement && isCheckInElementShown(field.parentElement),
      )
      if (!fields.length) continue
      const containedWidgets = Array.from(
        scope.querySelectorAll(widget.widget),
      ).filter(isCheckInElementShown)
      if (scope.matches(widget.widget)) containedWidgets.push(scope)
      return (
        containedWidgets.every((candidate) =>
          activeWidgets.includes(candidate),
        ) && fields.every((field) => !!field.value?.trim())
      )
    }
    return false
  })
}

/** Share non-vendor challenge evidence between the click baseline and its wait. */
function* observeNonVendorVerification(
  existingWidgets?: ReadonlySet<Element>,
): Generator<ScopedVerification> {
  // Recognizable interactive captcha containers must also have a rendered
  // challenge surface; an empty/loading/error container is insufficient.
  for (const panel of document.querySelectorAll(
    ".captcha-panel, .geetest_panel, .geetest_holder",
  )) {
    if (existingWidgets?.has(panel) || !isCheckInElementShown(panel)) continue
    const surface = Array.from(
      panel.querySelectorAll("img, canvas, .gc-picture"),
    ).find((element) => hasChallengeSurface(element))
    if (surface)
      yield {
        scope: panel,
        provider: PAGE_VERIFICATION_PROVIDERS.Interactive,
        isPending: () => isCheckInElementShown(panel),
      }
  }

  // Require both the challenge image and its answer field in the same UI.
  // A loaded script, dialog title or error message alone is not evidence.
  for (const scope of document.querySelectorAll(
    '[role="dialog"], dialog, form, [class*="captcha"], [id*="captcha"]',
  )) {
    if (existingWidgets?.has(scope) || !isCheckInElementShown(scope)) continue
    const images = () =>
      Array.from(scope.querySelectorAll("img")).filter(
        (element) => isCheckInElementShown(element) && hasCaptchaHint(element),
      )
    const inputs = () =>
      Array.from(
        scope.querySelectorAll(
          'input:not([type="hidden"]):not([type="password"]), textarea',
        ),
      ).filter(
        (element) => isCheckInElementShown(element) && hasCaptchaHint(element),
      )
    if (images().length && inputs().length)
      yield {
        scope,
        provider: PAGE_VERIFICATION_PROVIDERS.Image,
        // Typing is not verification. Let the native page submit the answer.
        isPending: () =>
          isCheckInElementShown(scope) &&
          !!(images().length || inputs().length),
      }
  }
  for (const observed of observeGenericVerification()) {
    if (!existingWidgets?.has(observed.scope)) yield observed
  }
}

/** Prefer explicit widget evidence, then recognize unfamiliar verification UI. */
function observeVerification(
  existingWidgets?: ReadonlySet<Element>,
  interaction?: ReturnType<typeof observeTurnstileInteraction>,
  resolveInlineScope?: () => Element | undefined,
): ObservedVerification | undefined {
  const observations: ObservedVerification[] = []
  const altcha = observeAltcha(existingWidgets)
  if (altcha) observations.push(altcha)
  for (const widget of WIDGETS) {
    const activeWidgets = observeVendorWidgets(widget.widget, existingWidgets)
    if (!activeWidgets().length) continue
    const observed: ObservedVerification = {
      provider: widget.provider,
      isPending: () => !hasActiveWidgetResponse(widget, activeWidgets()),
      interactionState: () =>
        widget.provider === PAGE_VERIFICATION_PROVIDERS.Turnstile
          ? (interaction?.read(activeWidgets()) ??
            VERIFICATION_INTERACTION_STATES.Unknown)
          : VERIFICATION_INTERACTION_STATES.Unknown,
    }
    observations.push(observed)
  }

  observations.push(...observeNonVendorVerification(existingWidgets))
  // Explicitly scoped pre-click waits can identify an inline shadow-DOM
  // Turnstile widget by its native response field beside the claim control.
  if (resolveInlineScope) {
    const fields = () =>
      Array.from(
        resolveInlineScope()?.querySelectorAll<HTMLInputElement>(
          `input[type="hidden"]${TURNSTILE_RESPONSE_FIELD_SELECTOR}`,
        ) ?? [],
      ).filter(
        (field) =>
          field.parentElement && isCheckInElementShown(field.parentElement),
      )
    if (fields().length) {
      const observed: ObservedVerification = {
        provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
        // Reacquire the claim scope too: hydration can replace the whole section.
        // Missing evidence cannot release a known pre-click wait.
        isPending: () => {
          const current = fields()
          return !current.length || current.some((field) => !field.value.trim())
        },
        interactionState: () =>
          interaction?.read(fields()) ??
          VERIFICATION_INTERACTION_STATES.Unknown,
      }
      observations.push(observed)
    }
  }
  const newDialogFields = () =>
    shownTurnstileDialogFields().filter((field) => !existingWidgets?.has(field))
  const initialDialogFields = newDialogFields()
  // Post-click waits belong to the dialogs opened by that action. An unrelated
  // dialog appearing later must not extend its completion deadline.
  const observedDialogs = new Set(
    initialDialogFields.map((field) =>
      field.closest(VERIFICATION_DIALOG_SELECTOR),
    ),
  )
  const currentDialogFields = () =>
    newDialogFields().filter(
      (field) =>
        !existingWidgets ||
        observedDialogs.has(field.closest(VERIFICATION_DIALOG_SELECTOR)),
    )
  if (initialDialogFields.length)
    observations.push({
      provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
      // The site owns submission. A response or closed dialog only ends this wait.
      isPending: () =>
        currentDialogFields().some((field) => !field.value.trim()),
      interactionState: () =>
        interaction?.read(currentDialogFields()) ??
        VERIFICATION_INTERACTION_STATES.Unknown,
    })
  if (!observations.length) return undefined
  // Retain every challenge seen for this action. Switching providers must not
  // reacquire unrelated dialogs or reset an ALTCHA activation/reminder window.
  const current = () =>
    observations.find((observation) => observation.isPending()) ??
    observations[0]!
  return {
    get provider() {
      return current().provider
    },
    isPending: () =>
      observations.some((observation) => observation.isPending()),
    interactionState: () =>
      current().interactionState?.() ?? VERIFICATION_INTERACTION_STATES.Unknown,
    tryAutoVerify: () => current().tryAutoVerify?.(),
  }
}

/** Whether the current native page exposes verification that must not be bypassed. */
export function hasPageVerification(): boolean {
  return Boolean(observeVerification())
}

/** Checks current challenges synchronously at the final native mutation boundary. */
export function getPendingPageVerification(
  resolveInlineScope: () => Element | undefined,
): PageVerificationResult | undefined {
  const observed = observeVerification(undefined, undefined, resolveInlineScope)
  return observed?.isPending()
    ? {
        status: PAGE_VERIFICATION_STATUSES.Required,
        provider: observed.provider,
      }
    : undefined
}

/** Observes native-page verification; the page owns submission and token use. */
export async function waitForPageVerification(params: {
  requestId?: string
  existingWidgets?: ReadonlySet<Element>
  resolveInlineScope?: () => Element | undefined
  requestAssist: () => Promise<unknown> | unknown
}): Promise<PageVerificationResult> {
  const interaction = observeTurnstileInteraction()
  const manualWindow = createVerificationManualWindow(params.requestId)
  try {
    const appearanceDeadline = Date.now() + APPEARANCE_WAIT_MS
    let observed: ObservedVerification | undefined
    while (Date.now() <= appearanceDeadline) {
      observed = observeVerification(
        params.existingWidgets,
        interaction,
        params.resolveInlineScope,
      )
      if (observed) break
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
    }
    if (!observed) return { status: PAGE_VERIFICATION_STATUSES.NotPresent }

    let provider = observed.provider
    const startedAt = Date.now()
    const autoDeadline = startedAt + TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS
    let deadline = autoDeadline
    let assistPendingUntil = 0
    let assistRequested = false
    // Sample state once more after a timer wakes at or beyond the deadline.
    while (true) {
      if (!observed.isPending()) {
        // Before a claim, finishing one challenge must not hide another. Keep
        // the same reminder/deadline while switching to current page evidence.
        const next = params.resolveInlineScope
          ? observeVerification(
              params.existingWidgets,
              interaction,
              params.resolveInlineScope,
            )
          : undefined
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
    interaction.dispose()
    manualWindow.dispose()
  }
}
