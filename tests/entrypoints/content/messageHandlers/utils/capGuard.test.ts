import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  detectCapChallengePage,
  maybeAutoStartCapChallenge,
} from "~/entrypoints/content/messageHandlers/utils/capGuard"

describe("capGuard", () => {
  beforeEach(() => {
    document.title = ""
    document.body.innerHTML = ""
    delete (globalThis as any).__aahCapAutoStartState
    vi.restoreAllMocks()
  })

  describe("detectCapChallengePage", () => {
    it("keeps an explicit clearance endpoint even inside a sign-in form", () => {
      const originalUrl = location.href
      try {
        history.replaceState(null, "", "/sign-in")
        document.body.innerHTML =
          '<form><input type="password"><cap-widget data-cap-api-endpoint="/cap/__cap_clearance/"></cap-widget></form>'
        expect(detectCapChallengePage().reasons).toContain(
          "cap-clearance-endpoint",
        )
      } finally {
        history.replaceState(null, "", originalUrl)
      }
    })
    it("leaves the inline sign-in widget to the form but still detects a clearance checkpoint", () => {
      const originalUrl = location.href
      try {
        history.replaceState(null, "", "/sign-in?redirect=%2Fprofile")
        document.body.innerHTML =
          '<form><input type="password"><cap-widget data-cap-api-endpoint="/cap/site/"></cap-widget></form>'
        expect(detectCapChallengePage().isChallenge).toBe(false)
        document.body.insertAdjacentHTML(
          "beforeend",
          '<cap-widget data-cap-api-endpoint="/__cap_clearance"></cap-widget>',
        )
        expect(detectCapChallengePage().apiEndpoint).toBe("/__cap_clearance")
      } finally {
        history.replaceState(null, "", originalUrl)
      }
    })

    it("returns non-challenge when cap-widget is absent", () => {
      const detection = detectCapChallengePage()
      expect(detection.isChallenge).toBe(false)
      expect(detection.reasons).toEqual([])
      expect(detection.apiEndpoint).toBeNull()
    })

    it("detects cap-widget presence", () => {
      document.body.innerHTML = "<cap-widget></cap-widget>"
      const detection = detectCapChallengePage()
      expect(detection.isChallenge).toBe(true)
      expect(detection.reasons).toContain("cap-widget")
    })

    it("captures data-cap-api-endpoint and improves confidence", () => {
      document.body.innerHTML =
        '<cap-widget data-cap-api-endpoint="/__cap_clearance"></cap-widget>'
      const detection = detectCapChallengePage()
      expect(detection.isChallenge).toBe(true)
      expect(detection.apiEndpoint).toBe("/__cap_clearance")
      expect(detection.reasons).toContain("cap-api-endpoint")
      expect(detection.reasons).toContain("cap-clearance-endpoint")
    })
  })

  describe("maybeAutoStartCapChallenge", () => {
    it.each([
      [
        "sign-in form",
        '<form><input type="password"><cap-widget id="my-widget" data-cap-api-endpoint="/cap/site/"></cap-widget></form>',
        false,
      ],
      ["second checkpoint", '<cap-widget id="my-widget"></cap-widget>', true],
      [
        "custom checkpoint host",
        '<div id="my-widget" data-cap-api-endpoint="/__cap_clearance"></div>',
        true,
      ],
      ["unrelated element", '<div id="my-widget"></div>', false],
    ] as const)(
      "chooses the correct clearance control alongside a %s",
      (_, markup, useHost) => {
        const originalUrl = location.href
        try {
          history.replaceState(null, "", "/sign-in")
          document.body.innerHTML =
            '<cap-widget data-cap-api-endpoint="/__cap_clearance"></cap-widget>' +
            markup
          const checkpoint = document.querySelector<HTMLElement>("cap-widget")!
          const host = document.getElementById("my-widget")!
          const inner = document.createElement("button")
          host.attachShadow({ mode: "open" }).append(inner)
          const start = vi.spyOn(inner, "click")
          const fallback = vi.spyOn(checkpoint, "click")
          maybeAutoStartCapChallenge({ requestId: "coexisting-cap" })
          expect(start).toHaveBeenCalledTimes(useHost ? 1 : 0)
          expect(fallback).toHaveBeenCalledTimes(useHost ? 0 : 1)
        } finally {
          history.replaceState(null, "", originalUrl)
        }
      },
    )

    it("skips auto-start when requestId is missing", () => {
      document.body.innerHTML = "<cap-widget></cap-widget>"
      const attempt = maybeAutoStartCapChallenge({})
      expect(attempt.attempted).toBe(false)
      expect(attempt.reason).toBe("missingRequestId")
    })

    it("clicks the widget even when solve() exists", () => {
      const widget = document.createElement("cap-widget") as any
      widget.solve = vi.fn()
      widget.click = vi.fn()
      document.body.appendChild(widget)

      const attempt = maybeAutoStartCapChallenge({ requestId: "req-1" })
      expect(widget.solve).not.toHaveBeenCalled()
      expect(widget.click).toHaveBeenCalled()
      expect(attempt.method).toBe("click")
      expect(attempt.attempted).toBe(true)
    })

    it("clicks the widget when a clickable shadowRoot target is not available", () => {
      const widget = document.createElement("cap-widget") as any
      widget.click = vi.fn()
      document.body.appendChild(widget)

      const attempt = maybeAutoStartCapChallenge({ requestId: "req-2" })
      expect(widget.click).toHaveBeenCalled()
      expect(attempt.method).toBe("click")
      expect(attempt.attempted).toBe(true)
    })

    it("prefers clicking an inner shadowRoot node when available", () => {
      const widget = document.createElement("cap-widget") as any
      widget.id = "my-widget"
      widget.click = vi.fn()

      const root = widget.attachShadow({ mode: "open" })
      const outer = document.createElement("div")
      const inner = document.createElement("div") as any
      inner.click = vi.fn()
      outer.appendChild(inner)
      root.appendChild(outer)

      document.body.appendChild(widget)

      const attempt = maybeAutoStartCapChallenge({ requestId: "req-shadow" })

      expect(inner.click).toHaveBeenCalled()
      expect(widget.click).not.toHaveBeenCalled()
      expect(attempt.method).toBe("click")
      expect(attempt.attempted).toBe(true)
    })

    it("throttles repeated attempts for the same requestId", () => {
      const widget = document.createElement("cap-widget") as any
      widget.click = vi.fn()
      document.body.appendChild(widget)

      const first = maybeAutoStartCapChallenge({ requestId: "req-3" })
      const second = maybeAutoStartCapChallenge({ requestId: "req-3" })

      expect(first.attempted).toBe(true)
      expect(second.attempted).toBe(false)
      expect(second.reason).toBe("throttled")
      expect(widget.click).toHaveBeenCalledTimes(1)
    })

    it("stops after reaching max attempts", () => {
      const widget = document.createElement("cap-widget") as any
      widget.click = vi.fn()
      document.body.appendChild(widget)

      let now = 10_000
      vi.spyOn(Date, "now").mockImplementation(() => now)

      maybeAutoStartCapChallenge({ requestId: "req-4" })
      now += 2000
      maybeAutoStartCapChallenge({ requestId: "req-4" })
      now += 2000
      maybeAutoStartCapChallenge({ requestId: "req-4" })
      now += 2000
      const fourth = maybeAutoStartCapChallenge({ requestId: "req-4" })

      expect(fourth.attempted).toBe(false)
      expect(fourth.reason).toBe("maxAttempts")
      expect(widget.click).toHaveBeenCalledTimes(3)
    })
  })
})
