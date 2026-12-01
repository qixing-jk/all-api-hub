import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  maybeAutoStartTurnstile,
  waitForTurnstileToken,
} from "~/entrypoints/content/messageHandlers/utils/turnstileGuard"
import { detectTurnstileWidget } from "~/services/checkin/turnstile/dom"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"

/**
 * Creates a mock DOM element for tests.
 */
function createMockElement<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  setup?: (el: HTMLElementTagNameMap[K]) => void,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tagName)
  setup?.(element)
  return element
}

describe("turnstileGuard", () => {
  beforeEach(() => {
    document.title = ""
    document.body.innerHTML = ""
    globalThis.__aahTurnstileAutoStartState = undefined
    globalThis.__aahTurnstilePreTriggerState = undefined
    vi.restoreAllMocks()
  })

  describe("detectTurnstileWidget", () => {
    it("returns non-turnstile when no markers exist", () => {
      const detection = detectTurnstileWidget()
      expect(detection.hasTurnstile).toBe(false)
      expect(detection.reasons).toEqual([])
    })

    it("detects cf-turnstile response field", () => {
      document.body.innerHTML =
        '<input name="cf-turnstile-response" value=""></input>'
      const detection = detectTurnstileWidget()
      expect(detection.hasTurnstile).toBe(true)
      expect(detection.reasons).toContain("cf-turnstile-response-field")
    })

    it("detects cf-turnstile container", () => {
      document.body.innerHTML = '<div class="cf-turnstile"></div>'
      const detection = detectTurnstileWidget()
      expect(detection.hasTurnstile).toBe(true)
      expect(detection.reasons).toContain("cf-turnstile-class")
    })

    it("detects turnstile script marker", () => {
      document.body.innerHTML =
        '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>'
      const detection = detectTurnstileWidget()
      expect(detection.hasTurnstile).toBe(true)
      expect(detection.reasons).toContain("turnstile-script")
    })

    it("detects turnstile iframe marker", () => {
      document.body.innerHTML =
        '<iframe src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile"></iframe>'
      const detection = detectTurnstileWidget()
      expect(detection.hasTurnstile).toBe(true)
      expect(detection.reasons).toContain("turnstile-iframe")
    })
  })

  describe("maybeAutoStartTurnstile", () => {
    it("skips auto-start when requestId is missing", () => {
      document.body.innerHTML = '<div class="cf-turnstile"></div>'
      const attempt = maybeAutoStartTurnstile({})
      expect(attempt.attempted).toBe(false)
      expect(attempt.reason).toBe("missingRequestId")
    })

    it("skips auto-start when no stable click target is found", () => {
      const attempt = maybeAutoStartTurnstile({ requestId: "req-1" })
      expect(attempt.attempted).toBe(false)
      expect(attempt.reason).toBe("noTarget")
    })

    it("clicks the cf-turnstile container when present", () => {
      const container = createMockElement("div", (el) => {
        el.className = "cf-turnstile"
        el.click = vi.fn()
      })
      document.body.appendChild(container)

      const attempt = maybeAutoStartTurnstile({ requestId: "req-2" })
      expect(attempt.attempted).toBe(true)
      expect(attempt.method).toBe("click")
      expect(container.click).toHaveBeenCalled()
    })

    it("falls back to clicking the turnstile iframe when no container exists", () => {
      const iframe = createMockElement("iframe", (el) => {
        el.setAttribute(
          "src",
          "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile",
        )
        el.click = vi.fn()
      })
      document.body.appendChild(iframe)

      const attempt = maybeAutoStartTurnstile({ requestId: "req-iframe" })

      expect(attempt.attempted).toBe(true)
      expect(attempt.method).toBe("click")
      expect(iframe.click).toHaveBeenCalled()
    })

    it("throttles repeated attempts for the same requestId", () => {
      const container = createMockElement("div", (el) => {
        el.className = "cf-turnstile"
        el.click = vi.fn()
      })
      document.body.appendChild(container)

      const first = maybeAutoStartTurnstile({ requestId: "req-3" })
      const second = maybeAutoStartTurnstile({ requestId: "req-3" })

      expect(first.attempted).toBe(true)
      expect(second.attempted).toBe(false)
      expect(second.reason).toBe("throttled")
      expect(container.click).toHaveBeenCalledTimes(1)
    })

    it("stops after reaching max attempts", () => {
      const container = createMockElement("div", (el) => {
        el.className = "cf-turnstile"
        el.click = vi.fn()
      })
      document.body.appendChild(container)

      let now = 10_000
      vi.spyOn(Date, "now").mockImplementation(() => now)

      maybeAutoStartTurnstile({ requestId: "req-4" })
      now += 2000
      maybeAutoStartTurnstile({ requestId: "req-4" })
      now += 2000
      maybeAutoStartTurnstile({ requestId: "req-4" })
      now += 2000
      const fourth = maybeAutoStartTurnstile({ requestId: "req-4" })

      expect(fourth.attempted).toBe(false)
      expect(fourth.reason).toBe("maxAttempts")
      expect(container.click).toHaveBeenCalledTimes(3)
    })
  })

  describe("waitForTurnstileToken", () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      try {
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it("waits for a configured verification widget that mounts after page readiness", async () => {
      const timer = setTimeout(() => {
        document.body.innerHTML =
          '<input name="cf-turnstile-response" value="late-widget-token">'
      }, 20)
      try {
        const pending = waitForTurnstileToken({
          requestId: "late-widget",
          timeoutMs: 500,
          expectTurnstile: true,
        })
        await vi.advanceTimersByTimeAsync(250)
        await expect(pending).resolves.toMatchObject({
          status: "token_obtained",
          token: "late-widget-token",
        })
      } finally {
        clearTimeout(timer)
      }
    })
    it("returns token_obtained when token is already present", async () => {
      document.body.innerHTML =
        '<input name="cf-turnstile-response" value="token-1"></input>'

      const result = await waitForTurnstileToken({
        requestId: "req-token",
        timeoutMs: 500,
      })

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-1")
    })

    it("ignores invalid and empty response fields before using the first real token", async () => {
      const nonInput = document.createElement("div")
      nonInput.setAttribute("name", "cf-turnstile-response")

      const emptyTextarea = document.createElement("textarea")
      emptyTextarea.setAttribute("name", "cf-turnstile-response")
      emptyTextarea.value = "   "

      const tokenInput = document.createElement("input")
      tokenInput.setAttribute("name", "cf-turnstile-response")
      tokenInput.value = "token-from-later-field"

      document.body.appendChild(nonInput)
      document.body.appendChild(emptyTextarea)
      document.body.appendChild(tokenInput)

      const result = await waitForTurnstileToken({
        requestId: "req-mixed-fields",
        timeoutMs: 500,
      })

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-from-later-field")
    })

    it("returns not_present quickly when no turnstile markers exist", async () => {
      const result = await waitForTurnstileToken({
        requestId: "req-none",
        timeoutMs: 500,
      })

      expect(result.status).toBe("not_present")
      expect(result.token).toBeNull()
      expect(result.detection.hasTurnstile).toBe(false)
    })

    it("returns timeout when Turnstile is present but token never appears", async () => {
      document.body.innerHTML = '<div class="cf-turnstile"></div>'

      const resultPromise = waitForTurnstileToken({
        requestId: "req-timeout",
        timeoutMs: 100,
      })
      const settled = vi.fn()
      void resultPromise.then(settled)
      await vi.advanceTimersByTimeAsync(499)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      const result = await resultPromise

      expect(result.status).toBe("timeout")
      expect(result.token).toBeNull()
      expect(result.detection.hasTurnstile).toBe(true)
    })

    it("auto-starts an existing turnstile widget and resolves once the token field appears", async () => {
      const container = createMockElement("div", (el) => {
        el.className = "cf-turnstile"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-from-auto-start"
          document.body.appendChild(input)
        })
      })
      document.body.appendChild(container)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-auto-start-success",
        timeoutMs: 1500,
      })
      await vi.advanceTimersByTimeAsync(250)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-from-auto-start")
      expect(container.click).toHaveBeenCalledTimes(1)

      const retryAttempt = maybeAutoStartTurnstile({
        requestId: "req-auto-start-success",
      })
      expect(retryAttempt.attempted).toBe(true)
    })

    it("uses preTrigger to click a check-in button and obtain a token", async () => {
      const button = createMockElement("button", (el) => {
        el.textContent = "签到"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-2"
          document.body.appendChild(input)
        })
      })

      document.body.appendChild(button)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-pretrigger",
        timeoutMs: 1500,
        preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-2")
      expect(button.click).toHaveBeenCalledTimes(1)
    })

    it("uses clickSelector preTrigger to render the token field", async () => {
      const trigger = createMockElement("button", (el) => {
        el.className = "turnstile-trigger"
        el.click = vi.fn(() => {
          const input = document.createElement("textarea")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-from-selector"
          document.body.appendChild(input)
        })
      })

      document.body.appendChild(trigger)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-selector",
        timeoutMs: 1500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: ".turnstile-trigger",
        },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-from-selector")
      expect(trigger.click).toHaveBeenCalledTimes(1)
    })

    it("uses clickText preTrigger and ignores already-completed buttons", async () => {
      const completed = createMockElement("button", (el) => {
        el.textContent = "已签到"
        el.click = vi.fn()
      })
      const actionable = createMockElement("button", (el) => {
        el.textContent = "Check in now"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-click-text"
          document.body.appendChild(input)
        })
      })

      document.body.appendChild(completed)
      document.body.appendChild(actionable)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-click-text",
        timeoutMs: 1500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText,
          positivePattern: "check\\s*in",
          negativePattern: "already|已签到",
        },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-click-text")
      expect(completed.click).not.toHaveBeenCalled()
      expect(actionable.click).toHaveBeenCalledTimes(1)
    })

    it("uses a custom clickText candidate selector and skips non-actionable matches", async () => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
      svg.setAttribute("class", "turnstile-candidate")
      svg.textContent = "Check in from svg"

      const empty = createMockElement("button", (el) => {
        el.className = "turnstile-candidate"
        el.textContent = "   "
        el.click = vi.fn()
      })

      const completed = createMockElement("button", (el) => {
        el.className = "turnstile-candidate"
        el.textContent = "Already check in"
        el.click = vi.fn()
      })

      const actionable = createMockElement("button", (el) => {
        el.className = "turnstile-candidate"
        el.textContent = "Check in now"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-custom-candidates"
          document.body.appendChild(input)
        })
      })

      document.body.appendChild(svg)
      document.body.appendChild(empty)
      document.body.appendChild(completed)
      document.body.appendChild(actionable)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-click-text-candidates",
        timeoutMs: 1500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText,
          positivePattern: "check\\s*in",
          negativePattern: "already",
          candidateSelector: ".turnstile-candidate",
        },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-custom-candidates")
      expect(empty.click).not.toHaveBeenCalled()
      expect(completed.click).not.toHaveBeenCalled()
      expect(actionable.click).toHaveBeenCalledTimes(1)
    })

    it("falls back to the default check-in patterns when custom preTrigger patterns are invalid", async () => {
      const button = createMockElement("button", (el) => {
        el.textContent = "签到"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-default-pattern-fallback"
          document.body.appendChild(input)
        })
      })
      document.body.appendChild(button)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-invalid-patterns",
        timeoutMs: 1500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          positivePattern: "(",
          negativePattern: "x".repeat(300),
        },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-default-pattern-fallback")
      expect(button.click).toHaveBeenCalledTimes(1)
    })

    it("accepts a string timeout from runtime messages", async () => {
      const trigger = createMockElement("button", (el) => {
        el.className = "turnstile-string-timeout"
        el.click = vi.fn(() => {
          const input = document.createElement("input")
          input.setAttribute("name", "cf-turnstile-response")
          input.value = "token-string-timeout"
          document.body.appendChild(input)
        })
      })
      document.body.appendChild(trigger)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-string-timeout",
        timeoutMs: "1500",
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: ".turnstile-string-timeout",
        },
      })
      await vi.advanceTimersByTimeAsync(600)
      const result = await resultPromise

      expect(result.status).toBe("token_obtained")
      expect(result.token).toBe("token-string-timeout")
      expect(trigger.click).toHaveBeenCalledTimes(1)
    })

    it("respects a zero-attempt preTrigger throttle and does not click even when a target exists", async () => {
      const button = createMockElement("button", (el) => {
        el.textContent = "签到"
        el.click = vi.fn()
      })
      document.body.appendChild(button)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-zero-max-attempts",
        timeoutMs: 500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          throttle: {
            maxAttempts: 0,
            minIntervalMs: 0,
          },
        },
      })
      await vi.advanceTimersByTimeAsync(500)
      const result = await resultPromise

      expect(result.status).toBe("not_present")
      expect(result.token).toBeNull()
      expect(button.click).not.toHaveBeenCalled()
    })

    it("does not pre-trigger when requestId is blank even if a target exists", async () => {
      const button = createMockElement("button", (el) => {
        el.textContent = "签到"
        el.click = vi.fn()
      })
      document.body.appendChild(button)

      const resultPromise = waitForTurnstileToken({
        requestId: "   ",
        timeoutMs: 500,
        preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      })
      await vi.advanceTimersByTimeAsync(500)
      const result = await resultPromise

      expect(result.status).toBe("not_present")
      expect(result.token).toBeNull()
      expect(button.click).not.toHaveBeenCalled()
    })

    it("throttles repeated preTrigger clicks when the widget never appears", async () => {
      const button = createMockElement("button", (el) => {
        el.textContent = "签到"
        el.click = vi.fn()
      })
      document.body.appendChild(button)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-pretrigger-throttle",
        timeoutMs: 1000,
        preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      })
      await vi.advanceTimersByTimeAsync(1100)
      const result = await resultPromise

      expect(result.status).toBe("not_present")
      expect(result.token).toBeNull()
      expect(button.click).toHaveBeenCalledTimes(1)
    })

    it("returns not_present after timeout when preTrigger is enabled but no target can be found", async () => {
      const resultPromise = waitForTurnstileToken({
        requestId: "req-missing-pretrigger",
        timeoutMs: 500,
        preTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: ".missing-turnstile-trigger",
        },
      })
      await vi.advanceTimersByTimeAsync(500)
      const result = await resultPromise

      expect(result.status).toBe("not_present")
      expect(result.token).toBeNull()
      expect(result.detection.hasTurnstile).toBe(false)
    })

    it("clears auto-start throttling after timeout so the same request can retry", async () => {
      const container = createMockElement("div", (el) => {
        el.className = "cf-turnstile"
        el.click = vi.fn()
      })
      document.body.appendChild(container)

      const firstAttempt = maybeAutoStartTurnstile({ requestId: "req-retry" })
      expect(firstAttempt.attempted).toBe(true)

      const resultPromise = waitForTurnstileToken({
        requestId: "req-retry",
        timeoutMs: 100,
      })
      await vi.advanceTimersByTimeAsync(500)
      const result = await resultPromise

      expect(result.status).toBe("timeout")

      const retryAttempt = maybeAutoStartTurnstile({ requestId: "req-retry" })
      expect(retryAttempt.attempted).toBe(true)
      expect(container.click).toHaveBeenCalledTimes(2)
    })

    it("clears preTrigger throttling after success so the same request can run again immediately", async () => {
      const createTrigger = (token: string) =>
        createMockElement("button", (el) => {
          el.textContent = "签到"
          el.click = vi.fn(() => {
            const input = document.createElement("input")
            input.setAttribute("name", "cf-turnstile-response")
            input.value = token
            document.body.appendChild(input)
          })
        })

      const firstButton = createTrigger("token-first")
      document.body.appendChild(firstButton)

      const firstResultPromise = waitForTurnstileToken({
        requestId: "req-pretrigger-reset",
        timeoutMs: 1500,
        preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      })
      await vi.advanceTimersByTimeAsync(600)
      const firstResult = await firstResultPromise

      expect(firstResult.status).toBe("token_obtained")
      expect(firstButton.click).toHaveBeenCalledTimes(1)

      document.body.innerHTML = ""

      const secondButton = createTrigger("token-second")
      document.body.appendChild(secondButton)

      const secondResultPromise = waitForTurnstileToken({
        requestId: "req-pretrigger-reset",
        timeoutMs: 1500,
        preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      })
      await vi.advanceTimersByTimeAsync(600)
      const secondResult = await secondResultPromise

      expect(secondResult.status).toBe("token_obtained")
      expect(secondResult.token).toBe("token-second")
      expect(secondButton.click).toHaveBeenCalledTimes(1)
    })
  })
})
