import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { handleWaitForTurnstileToken } from "~/entrypoints/content/messageHandlers/handlers/turnstileGuard"
import { verifyAccountBrowserIdentity } from "~/services/accountBrowserSession/identityVerification"
import {
  TURNSTILE_PRE_TRIGGER_KINDS,
  type TurnstilePreTrigger,
} from "~/types/turnstile"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: vi.fn(async () => ({ presented: false })),
  onRuntimeMessage: vi.fn(() => vi.fn()),
}))

vi.mock("~/services/accountBrowserSession/identityVerification", () => ({
  verifyAccountBrowserIdentity: vi.fn(),
}))

vi.mock(
  "~/entrypoints/content/shieldBypassAssist/utils/shieldBypassToasts",
  () => ({
    showTurnstileManualAssistToast: vi.fn(),
  }),
)

function mountWidget() {
  const widget = document.createElement("cap-widget")
  widget.setAttribute("data-cap-api-endpoint", "/cap/site/")
  const field = document.createElement("input")
  field.type = "hidden"
  field.name = "cap-token"
  widget.append(field)
  const root = widget.attachShadow({ mode: "open" })
  root.innerHTML =
    '<div class="captcha"><div class="captcha-trigger" role="button"></div></div>'
  const panel = root.querySelector<HTMLElement>(".captcha")!
  const start = vi.fn(() => {
    panel.dataset.state = "verifying"
  })
  root.querySelector("[role=button]")!.addEventListener("click", start)
  document.querySelector("form")!.append(widget)
  return { start, field, panel, widget }
}

function waitForProof(
  origin: string = location.origin,
  allowManualVerification = false,
) {
  const response = vi.fn()
  handleWaitForTurnstileToken(
    {
      requestId: "cap-test",
      signInCapOrigin: origin,
      allowManualVerification,
      preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    },
    response,
  )
  return response
}

describe("New API sign-in verification", () => {
  const initialUrl = location.href
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(sendRuntimeMessage).mockReset()
    history.replaceState(null, "", "/sign-in?redirect=%2Fprofile")
    document.body.innerHTML =
      '<form><input type="password"><button>Sign in</button></form>'
  })
  afterEach(() => {
    history.replaceState(null, "", initialUrl)
    vi.useRealTimers()
  })

  it("waits for the form to mount, starts Cap once and returns only the finished control's response", async () => {
    const submitted = vi.fn()
    document.querySelector("form")!.onsubmit = submitted
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(500)
    const { start, panel, field } = mountWidget()
    await vi.advanceTimersByTimeAsync(13000)
    expect(start).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    field.value = "fixture"
    panel.dataset.state = "done"
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "cap",
        status: "token_obtained",
        token: "fixture",
      }),
    )
    expect(submitted).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledExactlyOnceWith({
      action: RuntimeActionIds.TurnstileReadPageApi,
      allowExecute: false,
    })
  })

  it.each(["pending", "done"])(
    "keeps a ready DOM response alongside a %s Cap widget",
    async (state) => {
      const { field, panel, start } = mountWidget()
      if (state === "done") {
        panel.dataset.state = "done"
        field.value = "stale"
      }
      document.body.insertAdjacentHTML(
        "beforeend",
        '<input name="cf-turnstile-response" value="independent">',
      )
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(0)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "token_obtained",
          token: "independent",
        }),
      )
      expect(start).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).not.toHaveBeenCalled()
    },
  )

  it("does not activate a replacement mounted during the passive page read", async () => {
    const { widget, start } = mountWidget()
    const replacement = vi.fn()
    vi.mocked(sendRuntimeMessage).mockImplementationOnce(async () => {
      widget.remove()
      mountWidget().widget.addEventListener("click", replacement, true)
      return { success: true, token: null }
    })
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: "not_present", token: null }),
    )
    expect(start).not.toHaveBeenCalled()
    expect(replacement).not.toHaveBeenCalled()
  })

  it.each(["cap", "turnstile"])(
    "keeps %s proof that appears during the passive page read",
    async (provider) => {
      const { start, panel, field } = mountWidget()
      vi.mocked(sendRuntimeMessage).mockImplementationOnce(async () => {
        if (provider === "cap") {
          field.value = "fresh"
          panel.dataset.state = "done"
        } else {
          document.body.insertAdjacentHTML(
            "beforeend",
            '<input name="cf-turnstile-response" value="fresh">',
          )
        }
        return { success: true, token: null }
      })
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(500)
      expect(start).not.toHaveBeenCalled()
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          ...(provider === "cap" ? { provider } : {}),
          status: "token_obtained",
          token: "fresh",
        }),
      )
    },
  )

  it("lets a detected Turnstile execute after a tokenless Cap attempt", async () => {
    const { start, panel } = mountWidget()
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="cf-turnstile"></div>',
    )
    vi.mocked(sendRuntimeMessage).mockImplementation(async (message) => ({
      success: true,
      token: (message as { allowExecute?: boolean }).allowExecute
        ? "executed"
        : null,
    }))
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(250)
    panel.dataset.state = "error"
    await vi.advanceTimersByTimeAsync(1000)
    expect(start).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "token_obtained",
        token: "executed",
        afterSignInCap: true,
      }),
    )
    expect(response).not.toHaveBeenCalledWith(
      expect.objectContaining({ provider: "cap" }),
    )
  })

  it("keeps automatic fallback available when Cap stalls with reminders off", async () => {
    mountWidget()
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(46_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "cap",
        status: "timeout",
      }),
    )
  })

  it.each([true, false])(
    "does not duplicate a reminder still in flight after Cap disappears (Turnstile present: %s)",
    async (withTurnstile) => {
      const { panel, widget } = mountWidget()
      if (withTurnstile)
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div class="cf-turnstile"></div>',
        )
      const reminders = vi.fn()
      vi.mocked(sendRuntimeMessage).mockImplementation(async (message) => {
        if (
          (message as { action: string }).action ===
          RuntimeActionIds.TurnstileRequestUserAssist
        ) {
          reminders()
          await new Promise((resolve) => setTimeout(resolve, 20_000))
          return { presented: true }
        }
        return { success: true, token: null }
      })
      const response = waitForProof(location.origin, true)
      await vi.advanceTimersByTimeAsync(250)
      panel.dataset.state = "error"
      await vi.advanceTimersByTimeAsync(500)
      expect(reminders).toHaveBeenCalledOnce()
      widget.remove()
      await vi.advanceTimersByTimeAsync(15_000)
      expect(reminders).toHaveBeenCalledOnce()
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ provider: "cap", token: null }),
      )
      await vi.advanceTimersByTimeAsync(6000)
    },
  )

  it.each([true, false])(
    "shares delivered assistance between Cap and Turnstile (Cap presented: %s)",
    async (presented) => {
      const { panel } = mountWidget()
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
      const reminders = vi.fn()
      vi.mocked(sendRuntimeMessage).mockImplementation(async (message) => {
        if (
          (message as { action: string }).action ===
          RuntimeActionIds.TurnstileRequestUserAssist
        ) {
          reminders()
          return { presented: presented || reminders.mock.calls.length > 1 }
        }
        return { success: true, token: null }
      })
      const response = waitForProof(location.origin, true)
      await vi.advanceTimersByTimeAsync(250)
      panel.dataset.state = "error"
      await vi.advanceTimersByTimeAsync(150_000)
      expect(reminders).toHaveBeenCalledTimes(presented ? 1 : 2)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ provider: "cap", token: null }),
      )
    },
  )

  it.each([
    ["completed", "page-only"],
    ["completed", null],
    ["ambiguous", "page-only"],
    ["ambiguous", null],
  ] as const)(
    "leaves %s Cap controls to the normal Turnstile flow with token %s",
    async (state, token) => {
      const { field, panel, start } = mountWidget()
      panel.dataset.state = "done"
      field.value = "stale"
      const second = state === "ambiguous" ? mountWidget() : undefined
      vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
        success: true,
        token,
      })

      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(0)

      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          status: token ? "token_obtained" : "not_present",
          token,
        }),
      )
      expect(response).not.toHaveBeenCalledWith(
        expect.objectContaining({ provider: "cap" }),
      )
      expect(start).not.toHaveBeenCalled()
      if (second) expect(second.start).not.toHaveBeenCalled()
    },
  )

  it.each(["ready", "after Cap error"] as const)(
    "uses independent page API proof when %s without starting Turnstile",
    async (when) => {
      const { start, panel } = mountWidget()
      if (when === "after Cap error")
        vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({ token: null })
      vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({
        success: true,
        token: "independent",
      })
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(0)
      if (when === "after Cap error") {
        panel.dataset.state = "error"
        await vi.advanceTimersByTimeAsync(500)
      }
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "token_obtained",
          token: "independent",
        }),
      )
      expect(start).toHaveBeenCalledTimes(when === "ready" ? 0 : 1)
      expect(vi.mocked(sendRuntimeMessage).mock.calls).toEqual(
        Array(when === "ready" ? 1 : 2).fill([
          {
            action: RuntimeActionIds.TurnstileReadPageApi,
            allowExecute: false,
          },
        ]),
      )
    },
  )

  it("returns a mounted Turnstile response without waiting for a Cap form", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<input name="cf-turnstile-response" value="existing-token">',
    )
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(0)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        status: "token_obtained",
        token: "existing-token",
      }),
    )
  })

  it("ignores a malformed Cap endpoint without interrupting the verification wait", async () => {
    const { widget, start } = mountWidget()
    widget.setAttribute("data-cap-api-endpoint", "https://[")
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
    widget.setAttribute("data-cap-api-endpoint", "/cap/site/")
    await vi.advanceTimersByTimeAsync(500)
    expect(start).toHaveBeenCalledOnce()
  })

  it("accepts a same-origin client-side redirect while the page is mounting", async () => {
    history.replaceState(null, "", "/console/personal")
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(250)
    history.replaceState(null, "", "/sign-in?redirect=%2Fprofile")
    const { start, panel, field } = mountWidget()
    await vi.advanceTimersByTimeAsync(500)
    expect(start).toHaveBeenCalledOnce()
    field.value = "fixture"
    panel.dataset.state = "done"
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ token: "fixture" }),
    )
  })

  it.each(["replacement", "empty"] as const)(
    "rejects a %s control",
    async (mode) => {
      const { start, panel, widget } = mountWidget()
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(300)
      if (mode === "replacement") {
        widget.remove()
        const other = mountWidget()
        other.field.value = "unrelated"
        other.panel.dataset.state = "done"
      } else panel.dataset.state = "done"
      await vi.advanceTimersByTimeAsync(300)
      expect(start).toHaveBeenCalledOnce()
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ provider: "cap", token: null }),
      )
    },
  )

  it.each([false, true])(
    "keeps the reminder preference after a widget error (%s)",
    async (allowManual) => {
      const { start, panel } = mountWidget()
      const response = waitForProof(location.origin, allowManual)
      await vi.advanceTimersByTimeAsync(500)
      panel.dataset.state = "error"
      await vi.advanceTimersByTimeAsync(1000)
      expect(start).toHaveBeenCalledOnce()
      const reminder = {
        action: RuntimeActionIds.TurnstileRequestUserAssist,
        requestId: "cap-test",
      }
      if (allowManual) expect(sendRuntimeMessage).toHaveBeenCalledWith(reminder)
      else expect(sendRuntimeMessage).not.toHaveBeenCalledWith(reminder)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "cap",
          token: null,
          status: allowManual ? "timeout" : "manual_required",
        }),
      )
    },
  )

  it.each(["hidden", "foreign endpoint", "different page", "not enabled"])(
    "leaves the control untouched when %s",
    async (mode) => {
      const { widget, start } = mountWidget()
      if (mode === "hidden") widget.hidden = true
      if (mode === "foreign endpoint")
        widget.setAttribute(
          "data-cap-api-endpoint",
          "https://other.example.invalid/cap/id/",
        )
      if (mode === "different page") history.replaceState(null, "", "/register")
      waitForProof(mode === "not enabled" ? "" : location.origin)
      await vi.advanceTimersByTimeAsync(15000)
      expect(start).not.toHaveBeenCalled()
    },
  )

  it("does not operate a widget after a cross-origin redirect", async () => {
    const { start } = mountWidget()
    waitForProof("https://other.example.invalid")
    await vi.advanceTimersByTimeAsync(15000)
    expect(start).not.toHaveBeenCalled()
  })
})

function mountAltchaWidget(options?: {
  shadow?: boolean
  challengeAttr?: "challenge" | "challengeurl"
  challengeUrl?: string
  includeHiddenInput?: boolean
  initialState?: string
}) {
  const widget = document.createElement("altcha-widget")
  const attr = options?.challengeAttr ?? "challenge"
  const challengeUrl = options?.challengeUrl ?? "/api/captcha/altcha"
  if (challengeUrl) widget.setAttribute(attr, challengeUrl)
  widget.setAttribute("name", "altcha")

  const root: ShadowRoot | HTMLElement = options?.shadow
    ? widget.attachShadow({ mode: "open" })
    : widget
  const initialState = options?.initialState ?? "unverified"
  const hiddenMarkup =
    options?.includeHiddenInput === false
      ? ""
      : '<input type="hidden" name="altcha">'
  root.innerHTML = `<div class="altcha" data-state="${initialState}"><label><input type="checkbox">I am not a robot</label>${hiddenMarkup}</div>`

  const panel = root.querySelector<HTMLElement>(".altcha")!
  const checkbox = root.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!
  const field = root.querySelector<HTMLInputElement>(
    'input[type="hidden"][name="altcha"]',
  )
  const start = vi.fn(() => {
    panel.dataset.state = "verifying"
  })
  checkbox.addEventListener("click", start)
  document.querySelector("form")!.append(widget)
  return { start, field, panel, checkbox, widget }
}

describe("New API sign-in ALTCHA verification", () => {
  const initialUrl = location.href
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(sendRuntimeMessage).mockReset()
    history.replaceState(null, "", "/sign-in?redirect=%2Finvite")
    document.body.innerHTML =
      '<form><input type="password"><button type="submit">Sign in</button></form>'
  })
  afterEach(() => {
    history.replaceState(null, "", initialUrl)
    vi.useRealTimers()
  })

  it.each([
    { label: "light DOM (Flowbee)", shadow: false, challengeAttr: "challenge" },
    {
      label: "open shadow DOM",
      shadow: true,
      challengeAttr: "challengeurl",
    },
  ] as const)(
    "waits for /sign-in form, starts ALTCHA once and returns hidden input payload ($label)",
    async ({ shadow, challengeAttr }) => {
      const submitted = vi.fn()
      document.querySelector("form")!.onsubmit = submitted
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(500)
      const { start, panel, field } = mountAltchaWidget({
        shadow,
        challengeAttr,
      })
      await vi.advanceTimersByTimeAsync(13_000)
      expect(start).toHaveBeenCalledOnce()
      expect(response).not.toHaveBeenCalled()
      field!.value = "altcha-base64-payload"
      panel.dataset.state = "verified"
      await vi.advanceTimersByTimeAsync(300)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          provider: "altcha",
          status: "token_obtained",
          token: "altcha-base64-payload",
        }),
      )
      expect(submitted).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).toHaveBeenCalledExactlyOnceWith({
        action: RuntimeActionIds.TurnstileReadPageApi,
        allowExecute: false,
      })
    },
  )

  it("captures ALTCHA payload from statechange when hidden input is absent", async () => {
    const response = waitForProof()
    const { start, panel, widget } = mountAltchaWidget({
      includeHiddenInput: false,
    })
    await vi.advanceTimersByTimeAsync(500)
    expect(start).toHaveBeenCalledOnce()
    widget.dispatchEvent(
      new CustomEvent("statechange", {
        detail: { state: "verified", payload: "statechange-payload" },
      }),
    )
    panel.dataset.state = "verified"
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "token_obtained",
        token: "statechange-payload",
      }),
    )
  })

  it("keeps ALTCHA statechange proof that finishes during passive page read", async () => {
    const { start, panel, widget } = mountAltchaWidget({
      includeHiddenInput: false,
    })
    vi.mocked(sendRuntimeMessage).mockImplementationOnce(async () => {
      widget.dispatchEvent(
        new CustomEvent("statechange", {
          detail: { state: "verified", payload: "during-read-payload" },
        }),
      )
      panel.dataset.state = "verified"
      return { success: true, token: null }
    })
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(500)
    expect(start).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        status: "token_obtained",
        token: "during-read-payload",
      }),
    )
  })

  it("ignores stale statechange payload after ALTCHA expires and becomes empty", async () => {
    const response = waitForProof()
    const { panel, widget } = mountAltchaWidget({ includeHiddenInput: false })
    await vi.advanceTimersByTimeAsync(500)
    widget.dispatchEvent(
      new CustomEvent("statechange", {
        detail: { state: "verified", payload: "stale-payload" },
      }),
    )
    widget.dispatchEvent(
      new CustomEvent("statechange", { detail: { state: "expired" } }),
    )
    panel.dataset.state = "verified"
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        token: null,
        status: "timeout",
      }),
    )
  })

  it("clears captured ALTCHA state when the widget returns to unverified", async () => {
    const response = waitForProof()
    const { panel, widget } = mountAltchaWidget({ includeHiddenInput: false })
    await vi.advanceTimersByTimeAsync(500)
    widget.dispatchEvent(
      new CustomEvent("statechange", {
        detail: { state: "verified", payload: "stale-payload" },
      }),
    )
    widget.dispatchEvent(
      new CustomEvent("statechange", { detail: { state: "unverified" } }),
    )
    panel.dataset.state = "verified"
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        token: null,
        status: "timeout",
      }),
    )
  })

  it.each(["error", "expired"] as const)(
    "respects reminder preference when sign-in ALTCHA enters %s (manual=false/true)",
    async (state) => {
      for (const allowManual of [false, true]) {
        vi.mocked(sendRuntimeMessage).mockReset()
        document.body.innerHTML =
          '<form><input type="password"><button>Sign in</button></form>'
        const { start, panel } = mountAltchaWidget()
        const response = waitForProof(location.origin, allowManual)
        await vi.advanceTimersByTimeAsync(500)
        panel.dataset.state = state
        await vi.advanceTimersByTimeAsync(1000)
        expect(start).toHaveBeenCalledOnce()
        const reminder = {
          action: RuntimeActionIds.TurnstileRequestUserAssist,
          requestId: "cap-test",
        }
        if (allowManual)
          expect(sendRuntimeMessage).toHaveBeenCalledWith(reminder)
        else expect(sendRuntimeMessage).not.toHaveBeenCalledWith(reminder)
        expect(response).toHaveBeenCalledWith(
          expect.objectContaining({
            provider: "altcha",
            token: null,
            status: allowManual ? "timeout" : "manual_required",
          }),
        )
      }
    },
  )

  it("lets Turnstile execute after a tokenless sign-in ALTCHA error", async () => {
    const { start, panel } = mountAltchaWidget()
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="cf-turnstile"></div>',
    )
    vi.mocked(sendRuntimeMessage).mockImplementation(async (message) => ({
      success: true,
      token: (message as { allowExecute?: boolean }).allowExecute
        ? "executed-turnstile"
        : null,
    }))
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(250)
    panel.dataset.state = "error"
    await vi.advanceTimersByTimeAsync(1000)
    expect(start).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "token_obtained",
        token: "executed-turnstile",
        afterSignInCap: true,
      }),
    )
  })

  it.each([
    "invite page",
    "hidden",
    "missing challenge",
    "root challenge",
    "foreign challenge",
    "malformed challenge",
    "already verified",
    "ambiguous altcha+cap",
    "without password input",
  ] as const)("leaves ALTCHA untouched when %s", async (mode) => {
    if (mode === "invite page") history.replaceState(null, "", "/invite")
    if (mode === "without password input")
      document.body.innerHTML = "<form><button>Check in</button></form>"
    const { widget, start } = mountAltchaWidget({
      challengeUrl:
        mode === "missing challenge"
          ? ""
          : mode === "root challenge"
            ? "/"
            : mode === "foreign challenge"
              ? "https://other.example.invalid/api/captcha/altcha"
              : mode === "malformed challenge"
                ? "https://["
                : "/api/captcha/altcha",
      initialState: mode === "already verified" ? "verified" : "unverified",
    })
    if (mode === "hidden") widget.hidden = true
    if (mode === "ambiguous altcha+cap") mountWidget()
    waitForProof()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(start).not.toHaveBeenCalled()
  })

  it("rejects a replaced sign-in ALTCHA widget without activating the replacement", async () => {
    const { widget, start } = mountAltchaWidget()
    const replacement = vi.fn()
    vi.mocked(sendRuntimeMessage).mockImplementationOnce(async () => {
      widget.remove()
      mountAltchaWidget().widget.addEventListener("click", replacement, true)
      return { success: true, token: null }
    })
    const response = waitForProof()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: "not_present", token: null }),
    )
    expect(start).not.toHaveBeenCalled()
    expect(replacement).not.toHaveBeenCalled()
  })
})

describe("Flowbee check-in dialog ALTCHA proof capture", () => {
  const initialUrl = location.href

  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(sendRuntimeMessage).mockReset()
    vi.mocked(verifyAccountBrowserIdentity).mockReset()
    vi.mocked(verifyAccountBrowserIdentity).mockResolvedValue("1109")
    history.replaceState(null, "", "/invite")
    document.body.innerHTML =
      '<section><h3>Daily Check-in</h3><button type="button" id="checkin-btn">Check in now</button></section>'
  })

  afterEach(() => {
    history.replaceState(null, "", initialUrl)
    vi.useRealTimers()
  })

  function installFlowbeeCheckInDialog(options?: {
    order?: "dom-before-event" | "event-before-dom" | "silent-dom-only"
    errorFirst?: boolean
    simulateIsolatedWorldDetail?: boolean
    mountDelayMs?: number
    closeDialogOnNativeVerify?: boolean
    preVerified?: boolean
    closeDialogOnSilentComplete?: boolean
    emitVerifiedWithoutTokenOnMount?: boolean
  }) {
    const order = options?.order ?? "dom-before-event"
    const nativeOnVerify = vi.fn()
    const nativeOnExpire = vi.fn()
    const checkboxClicked = vi.fn()
    let retryAction: (() => void) | null = null
    let openCount = 0

    document.getElementById("checkin-btn")!.addEventListener("click", () => {
      openCount += 1
      setTimeout(() => {
        const dialog = document.createElement("div")
        dialog.setAttribute("role", "dialog")
        const container = document.createElement("div")
        dialog.append(container)
        document.body.append(dialog)

        // Matches Flowbee 67910/59253: attach statechange listener BEFORE mounting into DOM.
        const widget = document.createElement("altcha-widget")
        widget.setAttribute("challenge", "/api/captcha/altcha")
        widget.setAttribute("name", "altcha")
        widget.innerHTML =
          '<div class="altcha" data-state="unverified"><label><input type="checkbox">I am not a robot</label><input type="hidden" name="altcha"></div>'
        const panel = widget.querySelector<HTMLElement>(".altcha")!
        const checkbox = widget.querySelector<HTMLInputElement>(
          'input[type="checkbox"]',
        )!
        const hidden = widget.querySelector<HTMLInputElement>(
          'input[type="hidden"][name="altcha"]',
        )!
        if (options?.preVerified) {
          panel.dataset.state = "verified"
          hidden.value = "already-verified-proof"
        }

        widget.addEventListener("statechange", (event) => {
          const detail = (
            event as CustomEvent<{ state?: string; payload?: string }>
          ).detail
          if (
            (detail?.state === "verified" && detail.payload) ||
            (options?.simulateIsolatedWorldDetail &&
              panel.dataset.state === "verified")
          ) {
            nativeOnVerify(detail?.payload ?? hidden.value)
            if (options?.closeDialogOnNativeVerify) dialog.remove()
          } else if (detail?.state === "error" || detail?.state === "expired") {
            nativeOnExpire()
          }
        })

        const completeVerification = (payload: string) => {
          const emitStateChange = () => {
            widget.dispatchEvent(
              new CustomEvent("statechange", {
                detail: options?.simulateIsolatedWorldDetail
                  ? null
                  : { state: "verified", payload },
              }),
            )
            widget.dispatchEvent(
              new CustomEvent("verified", {
                detail: options?.simulateIsolatedWorldDetail
                  ? null
                  : { payload },
              }),
            )
          }
          if (order === "dom-before-event") {
            hidden.value = payload
            panel.dataset.state = "verified"
            emitStateChange()
          } else if (order === "event-before-dom") {
            panel.dataset.state = "verified"
            emitStateChange()
            hidden.value = payload
          } else {
            hidden.value = payload
            panel.dataset.state = "verified"
            if (options?.closeDialogOnSilentComplete)
              setTimeout(() => dialog.remove(), 0)
          }
        }

        let failedOnce = false
        const runVerify = (payload: string) => {
          panel.dataset.state = "verifying"
          setTimeout(() => {
            if (options?.errorFirst && !failedOnce) {
              failedOnce = true
              panel.dataset.state = "error"
              widget.dispatchEvent(
                new CustomEvent("statechange", {
                  detail: { state: "error" },
                }),
              )
              return
            }
            completeVerification(payload)
          }, 200)
        }

        checkbox.addEventListener("click", () => {
          checkboxClicked()
          runVerify("flowbee-dialog-proof")
        })
        retryAction = () => runVerify("flowbee-dialog-retry-proof")
        container.replaceChildren(widget)
        if (options?.emitVerifiedWithoutTokenOnMount) {
          panel.dataset.state = "verified"
          widget.dispatchEvent(
            new CustomEvent("statechange", {
              detail: { state: "verified" },
            }),
          )
        }
      }, options?.mountDelayMs ?? 150)
    })

    return {
      nativeOnVerify,
      nativeOnExpire,
      checkboxClicked,
      getOpenCount: () => openCount,
      triggerRetry: () => retryAction?.(),
    }
  }

  function waitForDialogProof(overrides?: {
    allowManualVerification?: boolean
    expectedUserId?: string
    skipIdentityCheck?: boolean
    omitUrl?: boolean
    origin?: string
    requestId?: string
    preTrigger?: TurnstilePreTrigger
    timeoutMs?: number
  }) {
    const response = vi.fn()
    handleWaitForTurnstileToken(
      {
        requestId: overrides?.requestId ?? "flowbee-dialog-test",
        timeoutMs: overrides?.timeoutMs,
        signInCapOrigin: overrides?.origin ?? location.origin,
        allowDialogAltcha: true,
        ...(!overrides?.skipIdentityCheck
          ? { expectedUserId: overrides?.expectedUserId ?? "1109" }
          : {}),
        siteType: SITE_TYPES.NEW_API,
        ...(!overrides?.omitUrl ? { url: location.href } : {}),
        allowManualVerification: overrides?.allowManualVerification ?? false,
        preTrigger: overrides?.preTrigger ?? {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        },
      },
      response,
    )
    return response
  }

  it("captures proof before Flowbee native onVerify fires when DOM updates before statechange (even with null isolated-world detail)", async () => {
    const fixture = installFlowbeeCheckInDialog({
      order: "dom-before-event",
      simulateIsolatedWorldDetail: true,
    })
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(1_500)

    expect(fixture.getOpenCount()).toBe(1)
    expect(fixture.checkboxClicked).toHaveBeenCalledOnce()
    expect(fixture.nativeOnVerify).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "token_obtained",
        token: "flowbee-dialog-proof",
      }),
    )
  })

  it("forbids replay and flags nativeSubmitted when statechange fires before hidden input is populated (even when dialog closes on native submit)", async () => {
    const fixture = installFlowbeeCheckInDialog({
      order: "event-before-dom",
      closeDialogOnNativeVerify: true,
    })
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(1_500)

    expect(fixture.getOpenCount()).toBe(1)
    expect(fixture.nativeOnVerify).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "timeout",
        token: null,
        nativeSubmitted: true,
      }),
    )
  })

  it("forbids replay and flags nativeSubmitted when dialog widget verifies silently without an intercepted statechange", async () => {
    const fixture = installFlowbeeCheckInDialog({
      order: "silent-dom-only",
    })
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(1_500)

    expect(fixture.getOpenCount()).toBe(1)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "timeout",
        token: null,
        nativeSubmitted: true,
      }),
    )
  })

  it("does not swallow error state and captures retried proof when manual verification is enabled", async () => {
    vi.mocked(sendRuntimeMessage).mockImplementation(async (message) => {
      if (
        (message as { action?: string }).action ===
        RuntimeActionIds.TurnstileRequestUserAssist
      ) {
        return { presented: true }
      }
      return { success: true, token: null }
    })
    const fixture = installFlowbeeCheckInDialog({
      order: "dom-before-event",
      errorFirst: true,
    })
    const response = waitForDialogProof({ allowManualVerification: true })
    await vi.advanceTimersByTimeAsync(1_000)

    expect(fixture.nativeOnExpire).toHaveBeenCalledOnce()
    expect(fixture.nativeOnVerify).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "flowbee-dialog-test",
    })

    fixture.triggerRetry()
    await vi.advanceTimersByTimeAsync(500)

    expect(fixture.nativeOnVerify).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "token_obtained",
        token: "flowbee-dialog-retry-proof",
      }),
    )
  })

  it("refuses to click Check in now when browser identity mismatches expectedUserId", async () => {
    vi.mocked(verifyAccountBrowserIdentity).mockResolvedValue("9999")
    const fixture = installFlowbeeCheckInDialog()
    const response = waitForDialogProof({ expectedUserId: "1109" })
    await vi.advanceTimersByTimeAsync(3_000)

    expect(fixture.getOpenCount()).toBe(0)
    expect(fixture.checkboxClicked).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        status: "not_present",
        token: null,
      }),
    )
  })

  it.each([
    ["different origin", { origin: "https://other.example.invalid" }],
    [
      "disabled pre-trigger",
      { preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None } },
    ],
  ] as const)(
    "does not click Check in now with %s",
    async (_label, overrides) => {
      const fixture = installFlowbeeCheckInDialog()
      const response = waitForDialogProof(overrides)
      await vi.advanceTimersByTimeAsync(4_000)
      expect(fixture.getOpenCount()).toBe(0)
      expect(fixture.checkboxClicked).not.toHaveBeenCalled()
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ status: "not_present", token: null }),
      )
    },
  )

  it("captures dialog proof without an expected identity and defaults the identity URL", async () => {
    const fixture = installFlowbeeCheckInDialog()
    const response = waitForDialogProof({
      skipIdentityCheck: true,
      omitUrl: true,
    })
    await vi.advanceTimersByTimeAsync(1_500)
    expect(fixture.getOpenCount()).toBe(1)
    expect(verifyAccountBrowserIdentity).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "token_obtained",
        token: "flowbee-dialog-proof",
      }),
    )
  })

  it("uses the current page URL when identity verification is enabled without an explicit URL", async () => {
    const fixture = installFlowbeeCheckInDialog()
    const response = waitForDialogProof({ omitUrl: true })
    await vi.advanceTimersByTimeAsync(1_500)
    expect(fixture.getOpenCount()).toBe(1)
    expect(verifyAccountBrowserIdentity).toHaveBeenCalledWith({
      siteType: SITE_TYPES.NEW_API,
      url: location.href,
      fresh: true,
    })
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: "token_obtained" }),
    )
  })

  it("returns manual-required when the dialog ALTCHA errors and reminders are disabled", async () => {
    vi.mocked(sendRuntimeMessage).mockResolvedValue({ presented: false })
    const fixture = installFlowbeeCheckInDialog({ errorFirst: true })
    const response = waitForDialogProof({ allowManualVerification: false })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fixture.nativeOnExpire).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.TurnstileRequestUserAssist,
      }),
    )
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        token: null,
        status: "manual_required",
      }),
    )
  })

  it("reports native submission when a silently verified dialog closes before readback", async () => {
    const fixture = installFlowbeeCheckInDialog({
      order: "silent-dom-only",
      closeDialogOnSilentComplete: true,
    })
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(fixture.getOpenCount()).toBe(1)
    expect(fixture.nativeOnVerify).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        token: null,
        status: "timeout",
        nativeSubmitted: true,
      }),
    )
  })

  it("reports native submission immediately when verification completes before dialog appearance settles", async () => {
    const fixture = installFlowbeeCheckInDialog({
      emitVerifiedWithoutTokenOnMount: true,
    })
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(fixture.getOpenCount()).toBe(1)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "altcha",
        token: null,
        status: "timeout",
        nativeSubmitted: true,
      }),
    )
  })

  it("ignores verification events from a baseline widget while capturing the new dialog widget", async () => {
    const baselineDialog = document.createElement("div")
    baselineDialog.setAttribute("role", "dialog")
    const baseline = document.createElement("altcha-widget")
    baseline.setAttribute("challenge", "/api/captcha/altcha")
    baseline.innerHTML =
      '<div class="altcha" data-state="unverified"><input type="hidden" name="altcha"></div>'
    baselineDialog.append(baseline)
    document.body.append(baselineDialog)
    const fixture = installFlowbeeCheckInDialog()
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(250)
    baseline.querySelector<HTMLInputElement>('input[name="altcha"]')!.value =
      "baseline-proof"
    baseline.querySelector<HTMLElement>(".altcha")!.dataset.state = "verified"
    baseline.dispatchEvent(
      new CustomEvent("statechange", {
        detail: { state: "verified", payload: "baseline-proof" },
      }),
    )
    baseline.dispatchEvent(new CustomEvent("verified"))
    await vi.advanceTimersByTimeAsync(1_250)
    expect(fixture.checkboxClicked).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "token_obtained",
        token: "flowbee-dialog-proof",
      }),
    )
    expect(response).not.toHaveBeenCalledWith(
      expect.objectContaining({ token: "baseline-proof" }),
    )
  })

  it("returns not-present without clicking when the dialog trigger is missing", async () => {
    const fixture = installFlowbeeCheckInDialog()
    const response = waitForDialogProof({
      preTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: "#missing-checkin-button",
      },
      timeoutMs: 0,
    })
    await vi.advanceTimersByTimeAsync(4_000)
    expect(fixture.getOpenCount()).toBe(0)
    expect(response).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: "not_present", token: null }),
    )
  })

  it("returns not-present when the dialog does not hydrate before the appearance budget", async () => {
    const fixture = installFlowbeeCheckInDialog({ mountDelayMs: 20_000 })
    const response = waitForDialogProof({ requestId: "slow-dialog-test" })
    await vi.advanceTimersByTimeAsync(12_000)

    expect(fixture.getOpenCount()).toBe(1)
    expect(response).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: "not_present", token: null }),
    )
  })

  it("flags a dialog that was already verified before capture as native submitted", async () => {
    const fixture = installFlowbeeCheckInDialog({ preVerified: true })
    const response = waitForDialogProof({
      requestId: "pre-verified-dialog-test",
    })
    await vi.advanceTimersByTimeAsync(5_000)

    expect(fixture.getOpenCount()).toBe(1)
    expect(response).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: "timeout",
        token: null,
        nativeSubmitted: true,
      }),
    )
  })

  it("uses the sign-in form ALTCHA widget without clicking Check in now when redirected to /sign-in", async () => {
    history.replaceState(null, "", "/sign-in?redirect=%2Finvite")
    document.body.innerHTML =
      '<form><input type="password"><button>Sign in</button></form>'
    const { panel, field, widget, start } = mountAltchaWidget()
    const response = waitForDialogProof()
    await vi.advanceTimersByTimeAsync(500)
    expect(start).toHaveBeenCalledOnce()
    field!.value = "sign-in-altcha-token"
    panel.dataset.state = "verified"
    widget.dispatchEvent(
      new CustomEvent("statechange", {
        detail: { state: "verified", payload: "sign-in-altcha-token" },
      }),
    )
    await vi.advanceTimersByTimeAsync(300)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        provider: "altcha",
        status: "token_obtained",
        token: "sign-in-altcha-token",
      }),
    )
  })
})
