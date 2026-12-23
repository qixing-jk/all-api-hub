import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { handleWaitForTurnstileToken } from "~/entrypoints/content/messageHandlers/handlers/turnstileGuard"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: vi.fn(async () => ({ presented: false })),
  onRuntimeMessage: vi.fn(() => vi.fn()),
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
