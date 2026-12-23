import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { handleWaitForTurnstileToken } from "~/entrypoints/content/messageHandlers/handlers/turnstileGuard"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: vi.fn(async () => ({ presented: false })),
  onRuntimeMessage: vi.fn(() => vi.fn()),
}))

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
    vi.clearAllMocks()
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
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("preserves a ready Turnstile response alongside a completed sign-in Cap widget", async () => {
    const { field, panel, start } = mountWidget()
    panel.dataset.state = "done"
    field.value = "stale"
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
  })

  it.each(["page API", "no proof"])(
    "leaves a completed Cap to the normal Turnstile flow with %s",
    async (source) => {
      const { field, panel, start } = mountWidget()
      panel.dataset.state = "done"
      field.value = "stale"
      const token = source === "page API" ? "page-only" : null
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

  it.each(["ambiguous", "replacement", "empty"] as const)(
    "rejects a %s control",
    async (mode) => {
      const { start, panel, widget } = mountWidget()
      if (mode === "ambiguous") mountWidget()
      const response = waitForProof()
      await vi.advanceTimersByTimeAsync(300)
      if (mode === "replacement") {
        widget.remove()
        const other = mountWidget()
        other.field.value = "unrelated"
        other.panel.dataset.state = "done"
      } else panel.dataset.state = "done"
      await vi.advanceTimersByTimeAsync(300)
      expect(start).toHaveBeenCalledTimes(mode === "ambiguous" ? 0 : 1)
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
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(allowManual ? 1 : 0)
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
