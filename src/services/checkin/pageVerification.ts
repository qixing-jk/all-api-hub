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
  type PageVerificationProvider,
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
  provider: PageVerificationProvider
  surfaces: readonly Element[]
  isPending: () => boolean
  interactionState?: () => VerificationInteractionState
  tryAutoVerify?: () => void
}

type PageVerificationBaseline = {
  widgets: ReadonlySet<Element>
  surfaces: ReadonlyMap<Element, string>
}
type VerificationRoot = Document | Element
type ResolveVerificationScope = () => Element | undefined
const VERIFICATION_SURFACES = {
  Action: "action",
  Modal: "modal",
  Page: "page",
} as const
type VerificationSurface =
  (typeof VERIFICATION_SURFACES)[keyof typeof VERIFICATION_SURFACES]

const CAPTCHA_HINT = /captcha|verification\s*code|验证码|驗證碼/i
const GENERIC_CHALLENGE_SURFACE_SELECTOR = "img, canvas, [style*='background']"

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

/**
 * Find local verification UI without requiring a vendor's CSS naming.
 * @yields Visible challenges paired with local instructions and controls.
 */
function* observeGenericVerification(
  root: VerificationRoot,
): Generator<ObservedVerification> {
  const scopes = new Set<Element>()
  for (const surface of root.querySelectorAll(
    GENERIC_CHALLENGE_SURFACE_SELECTOR,
  )) {
    if (!hasChallengeSurface(surface)) continue
    let scope = surface.parentElement
    for (
      let depth = 0;
      scope && root.contains(scope) && depth < 4;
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
      scope.querySelectorAll(GENERIC_CHALLENGE_SURFACE_SELECTOR),
    ).filter(hasChallengeSurface)
    const visualHint = surfaces.some(hasCaptchaHint)
    const hasCurrentSurface = () =>
      Array.from(
        scope.querySelectorAll(GENERIC_CHALLENGE_SURFACE_SELECTOR),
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
        surfaces,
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
        surfaces,
        provider: PAGE_VERIFICATION_PROVIDERS.Interactive,
        isPending: () => isCheckInElementShown(scope) && hasCurrentSurface(),
      }
    }
  }
}

/** Only visible, interactive vendor widgets can require user intervention. */
function isShownVendorWidget(element: Element): boolean {
  return (
    isCheckInElementShown(element) &&
    !element.closest('.grecaptcha-badge, [data-size="invisible"]') &&
    !/[?&]size=invisible\b/i.test(element.getAttribute("src") ?? "")
  )
}

/** List visible interactive widgets from a single vendor. */
function shownVendorWidgets(
  selector: string,
  root: VerificationRoot = document,
): Element[] {
  return queryIncludingRoot(root, selector).filter(isShownVendorWidget)
}

/** Include a scoped element when it is itself a matching challenge container. */
function queryIncludingRoot(
  root: VerificationRoot,
  selector: string,
): Element[] {
  const matched = Array.from(root.querySelectorAll(selector))
  if (root instanceof Element && root.matches(selector)) matched.unshift(root)
  return matched
}

const VERIFICATION_DIALOG_SELECTOR = 'dialog, [role="dialog"]'
const TURNSTILE_HIDDEN_RESPONSE_FIELD_SELECTOR = `input[type="hidden"]${TURNSTILE_RESPONSE_FIELD_SELECTOR}`

/** Keep post-click widgets within their initially observed containers during hydration. */
function observeVendorWidgets(
  selector: string,
  readRoot: () => VerificationRoot | undefined,
  existingWidgets?: ReadonlySet<Element>,
  trackRootReplacement = false,
): () => Element[] {
  const scopeOf = (element: Element) =>
    element.closest(`${VERIFICATION_DIALOG_SELECTOR}, form, section`)
  const candidates = () => {
    const root = readRoot()
    return root
      ? shownVendorWidgets(selector, root).filter(
          (element) => !existingWidgets?.has(element),
        )
      : []
  }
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

/** Hidden response fields can identify a visible widget outside the light DOM. */
function shownTurnstileResponseFields(
  root: VerificationRoot | undefined,
  surface: VerificationSurface,
) {
  return Array.from(
    root?.querySelectorAll<HTMLInputElement>(
      TURNSTILE_HIDDEN_RESPONSE_FIELD_SELECTOR,
    ) ?? [],
  ).filter(
    (field) =>
      (surface !== VERIFICATION_SURFACES.Page ||
        field.closest(VERIFICATION_DIALOG_SELECTOR)) &&
      field.parentElement &&
      isCheckInElementShown(field.parentElement) &&
      !field.closest('[data-size="invisible"]'),
  )
}

/** Only DOM identity and resource metadata are needed to recognize a changed challenge. */
function challengeSurfaceSource(element: Element): string {
  return element.tagName === "IMG"
    ? JSON.stringify([
        element.getAttribute("src"),
        element.getAttribute("srcset"),
      ])
    : getComputedStyle(element).backgroundImage
}

/** Remember unchanged challenges so they are not attributed to a click. */
export function capturePageVerificationBaseline(): PageVerificationBaseline {
  return {
    widgets: new Set([
      ...WIDGETS.flatMap((widget) => shownVendorWidgets(widget.widget)),
      ...shownVendorWidgets("altcha-widget"),
      ...shownTurnstileResponseFields(document, VERIFICATION_SURFACES.Page),
    ]),
    surfaces: new Map(
      Array.from(observeNonVendorVerification(document)).flatMap(
        ({ surfaces }) =>
          surfaces.map((surface) => [surface, challengeSurfaceSource(surface)]),
      ),
    ),
  }
}

/** Let ALTCHA's own checkbox run its PoW and native callback, without exporting proof. */
function observeAltcha(
  readRoot: () => VerificationRoot | undefined,
  existingWidgets?: ReadonlySet<Element>,
): ObservedVerification | undefined {
  // Native ALTCHA activation can replace the root widget. Keep following that
  // container without repeating activation; ordinary vendor roots retain identity.
  const currentWidgets = observeVendorWidgets(
    "altcha-widget",
    readRoot,
    existingWidgets,
    true,
  )
  const initialWidgets = currentWidgets()
  if (!initialWidgets.length) return undefined
  let activated = false
  const root = (element: Element) => element.shadowRoot ?? element
  const state = (element: Element) =>
    root(element)
      .querySelector(".altcha[data-state]")
      ?.getAttribute("data-state")
  return {
    provider: PAGE_VERIFICATION_PROVIDERS.Altcha,
    surfaces: initialWidgets,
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
  root: VerificationRoot | undefined,
): boolean {
  return activeWidgets.filter(isCheckInElementShown).every((element) => {
    for (
      let scope: Element | null = element;
      scope &&
      root?.contains(scope) &&
      scope !== document.body &&
      scope !== document.documentElement;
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
      const containedWidgets = shownVendorWidgets(widget.widget, scope)
      return (
        containedWidgets.every((candidate) =>
          activeWidgets.includes(candidate),
        ) && fields.every((field) => !!field.value?.trim())
      )
    }
    return false
  })
}

/**
 * Share non-vendor challenge evidence between the click baseline and its wait.
 * @yields Visible puzzle and image challenges with their current surface evidence.
 */
function* observeNonVendorVerification(
  root: VerificationRoot,
): Generator<ObservedVerification> {
  // Recognizable interactive captcha containers must also have a rendered
  // challenge surface; an empty/loading/error container is insufficient.
  const panelSelector = ".captcha-panel, .geetest_panel, .geetest_holder"
  for (const panel of queryIncludingRoot(root, panelSelector)) {
    if (!isCheckInElementShown(panel)) continue
    const currentSurfaces = () =>
      Array.from(panel.querySelectorAll("img, canvas, .gc-picture")).filter(
        hasChallengeSurface,
      )
    const surfaces = currentSurfaces()
    if (surfaces.length)
      yield {
        surfaces,
        provider: PAGE_VERIFICATION_PROVIDERS.Interactive,
        isPending: () => currentSurfaces().length > 0,
      }
  }

  // Require both the challenge image and its answer field in the same UI.
  // A loaded script, dialog title or error message alone is not evidence.
  for (const scope of root.querySelectorAll(
    '[role="dialog"], dialog, form, [class*="captcha"], [id*="captcha"]',
  )) {
    if (!isCheckInElementShown(scope)) continue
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
    const surfaces = images()
    if (surfaces.length && inputs().length)
      yield {
        surfaces,
        provider: PAGE_VERIFICATION_PROVIDERS.Image,
        // Typing is not verification. Let the native page submit the answer.
        isPending: () =>
          isCheckInElementShown(scope) &&
          !!(images().length || inputs().length),
      }
  }
  yield* observeGenericVerification(root)
}

/** Collect evidence owned by one action surface or blocking modal. */
function collectVerification(
  readRoot: () => VerificationRoot | undefined,
  surface: VerificationSurface,
  baseline?: PageVerificationBaseline,
  interaction?: ReturnType<typeof observeTurnstileInteraction>,
): ObservedVerification[] {
  const root = readRoot()
  if (!root) return []
  const existingWidgets = baseline?.widgets
  const observations: ObservedVerification[] = []
  const altcha = observeAltcha(readRoot, existingWidgets)
  if (altcha) observations.push(altcha)
  for (const widget of WIDGETS) {
    const activeWidgets = observeVendorWidgets(
      widget.widget,
      readRoot,
      existingWidgets,
    )
    const initialWidgets = activeWidgets()
    if (!initialWidgets.length) continue
    const observed: ObservedVerification = {
      provider: widget.provider,
      surfaces: initialWidgets,
      isPending: () =>
        !hasActiveWidgetResponse(widget, activeWidgets(), readRoot()),
      interactionState:
        widget.provider === PAGE_VERIFICATION_PROVIDERS.Turnstile && interaction
          ? () => interaction.read(activeWidgets())
          : undefined,
    }
    observations.push(observed)
  }

  for (const observation of observeNonVendorVerification(root)) {
    if (
      !baseline ||
      observation.surfaces.some(
        (surface) =>
          baseline.surfaces.get(surface) !== challengeSurfaceSource(surface),
      )
    )
      observations.push(observation)
  }
  const turnstile =
    surface === VERIFICATION_SURFACES.Page
      ? observeTurnstileDialogs(root, existingWidgets, interaction)
      : observeScopedTurnstileFields(readRoot, surface, interaction)
  if (turnstile) observations.push(turnstile)
  return observations
}

/** Keep inline verification attached to the native action while its scope hydrates. */
function observeScopedTurnstileFields(
  readRoot: () => VerificationRoot | undefined,
  surface:
    typeof VERIFICATION_SURFACES.Action | typeof VERIFICATION_SURFACES.Modal,
  interaction?: ReturnType<typeof observeTurnstileInteraction>,
): ObservedVerification | undefined {
  const fields = () => shownTurnstileResponseFields(readRoot(), surface)
  const initialFields = fields()
  if (!initialFields.length) return undefined
  return {
    provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
    surfaces: initialFields,
    isPending: () => {
      const current = fields()
      if (current.length) return current.some((field) => !field.value.trim())
      const currentRoot = readRoot()
      // A missing action scope cannot release a known pre-click wait. A blocking
      // modal can finish by closing.
      return (
        surface === VERIFICATION_SURFACES.Action ||
        (currentRoot instanceof Element && isCheckInElementShown(currentRoot))
      )
    },
    interactionState: interaction
      ? () => interaction.read(fields())
      : undefined,
  }
}

/** Observe the shadow-hosted Turnstile fields in the dialogs opened by the action. */
function observeTurnstileDialogs(
  root: VerificationRoot,
  existingWidgets?: ReadonlySet<Element>,
  interaction?: ReturnType<typeof observeTurnstileInteraction>,
): ObservedVerification | undefined {
  const newDialogFields = () =>
    shownTurnstileResponseFields(root, VERIFICATION_SURFACES.Page).filter(
      (field) => !existingWidgets?.has(field),
    )
  const initialDialogFields = newDialogFields()
  if (!initialDialogFields.length) return undefined
  // An unrelated dialog appearing later must not extend this completion deadline.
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
  return {
    provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
    surfaces: initialDialogFields,
    // The site owns submission. A response or closed dialog only ends this wait.
    isPending: () => currentDialogFields().some((field) => !field.value.trim()),
    interactionState: interaction
      ? () => interaction.read(currentDialogFields())
      : undefined,
  }
}

/** Observe the action surface and modals that prevent interaction with it. */
function observeVerification(
  baseline?: PageVerificationBaseline,
  interaction?: ReturnType<typeof observeTurnstileInteraction>,
  resolveScope?: ResolveVerificationScope,
) {
  const observations = collectVerification(
    resolveScope ?? (() => document),
    resolveScope ? VERIFICATION_SURFACES.Action : VERIFICATION_SURFACES.Page,
    baseline,
    interaction,
  )
  if (resolveScope) {
    const scope = resolveScope()
    const modalSelector = globalThis.CSS?.supports?.("selector(:modal)")
      ? 'dialog:modal, [aria-modal="true"]'
      : '[aria-modal="true"]'
    for (const modal of document.querySelectorAll(modalSelector)) {
      if (!scope?.contains(modal) && isCheckInElementShown(modal)) {
        observations.push(
          ...collectVerification(
            () => modal,
            VERIFICATION_SURFACES.Modal,
            baseline,
            interaction,
          ),
        )
      }
    }
  }
  return combineVerificationObservations(observations)
}

/** Report the next pending challenge while retaining the complete set being watched. */
function combineVerificationObservations(observations: ObservedVerification[]) {
  if (!observations.length) return undefined
  // Retain every challenge seen for this action. Switching providers must not
  // reacquire unrelated dialogs or reset an ALTCHA activation/reminder window.
  const current = () =>
    observations.find((observation) => observation.isPending()) ??
    observations[0]!
  return {
    observations,
    providers: [...new Set(observations.map(({ provider }) => provider))],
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

/** Attribute later providers only to dialogs that already showed action-owned verification. */
function trackPostClickDialogs(
  initial: readonly ObservedVerification[],
  baseline: PageVerificationBaseline,
  interaction: ReturnType<typeof observeTurnstileInteraction>,
) {
  const retained = [...initial]
  const dialogs = new Map<Element, Set<PageVerificationProvider>>()
  for (const { provider, surfaces } of initial) {
    for (const surface of surfaces) {
      const dialog = surface.closest(VERIFICATION_DIALOG_SELECTOR)
      if (!dialog) continue
      const providers =
        dialogs.get(dialog) ?? new Set<PageVerificationProvider>()
      providers.add(provider)
      dialogs.set(dialog, providers)
    }
  }
  return () => {
    for (const [dialog, providers] of dialogs) {
      if (!isCheckInElementShown(dialog)) continue
      for (const observation of collectVerification(
        () => dialog,
        VERIFICATION_SURFACES.Page,
        baseline,
        interaction,
      )) {
        if (
          providers.has(observation.provider) ||
          observation.surfaces.some(
            (surface) =>
              surface.closest(VERIFICATION_DIALOG_SELECTOR) !== dialog,
          ) ||
          !observation.isPending()
        )
          continue
        // Each provider keeps its original observer, including ALTCHA's one activation.
        providers.add(observation.provider)
        retained.push(observation)
      }
    }
    return combineVerificationObservations(retained)
  }
}

/** Whether the current native page exposes verification that must not be bypassed. */
export function hasPageVerification(): boolean {
  return Boolean(observeVerification())
}

/** Inspect the action at the point of submission and retain only provider evidence. */
export function inspectPageVerification(
  resolveScope: ResolveVerificationScope,
  expectedProviders: readonly PageVerificationProvider[] = [],
):
  | { pending: PageVerificationResult }
  | { completedProviders: readonly PageVerificationProvider[] } {
  const observed = observeVerification(undefined, undefined, resolveScope)
  const completedProviders = observed?.providers ?? []
  const pending = observed?.isPending()
    ? observed.provider
    : expectedProviders.find(
        (provider) => !completedProviders.includes(provider),
      )
  return pending
    ? {
        pending: {
          status: PAGE_VERIFICATION_STATUSES.Required,
          provider: pending,
        },
      }
    : { completedProviders }
}

/** Observes native-page verification; the page owns submission and token use. */
export async function waitForPageVerification(params: {
  allowManualVerification?: boolean
  requestId?: string
  baseline?: PageVerificationBaseline
  resolveScope?: ResolveVerificationScope
  requestAssist: () => Promise<unknown> | unknown
}): Promise<PageVerificationResult> {
  const interaction = observeTurnstileInteraction()
  const manualWindow = createVerificationManualWindow(
    params.allowManualVerification === false ? undefined : params.requestId,
  )
  try {
    const appearanceDeadline = Date.now() + APPEARANCE_WAIT_MS
    let observed: ReturnType<typeof observeVerification>
    while (Date.now() <= appearanceDeadline) {
      observed = observeVerification(
        params.baseline,
        interaction,
        params.resolveScope,
      )
      if (observed) break
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
    }
    if (!observed) return { status: PAGE_VERIFICATION_STATUSES.NotPresent }

    const refreshPostClickDialogs =
      !params.resolveScope && params.baseline
        ? trackPostClickDialogs(
            observed.observations,
            params.baseline,
            interaction,
          )
        : undefined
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
        const next = params.resolveScope
          ? observeVerification(
              params.baseline,
              interaction,
              params.resolveScope,
            )
          : refreshPostClickDialogs?.()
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
