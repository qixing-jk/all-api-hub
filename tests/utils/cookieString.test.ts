import { describe, expect, it } from "vitest"

import {
  mergeCookieHeaders,
  normalizeCookieHeaderValue,
  parseCookieHeader,
} from "~/utils/browser/cookieString"

describe("cookieString", () => {
  describe("normalizeCookieHeaderValue", () => {
    it("strips a leading Cookie: prefix", () => {
      expect(normalizeCookieHeaderValue("Cookie: a=1; b=2")).toBe("a=1; b=2")
      expect(normalizeCookieHeaderValue("cookie: a=1")).toBe("a=1")
      expect(normalizeCookieHeaderValue("  COOKIE :   a=1  ")).toBe("a=1")
    })

    it("returns an empty string for whitespace-only values", () => {
      expect(normalizeCookieHeaderValue("   ")).toBe("")
    })
  })

  describe("parseCookieHeader", () => {
    it("parses Cookie: prefixed values", () => {
      const map = parseCookieHeader("Cookie: a=1; b=2")
      expect(map.get("a")).toBe("1")
      expect(map.get("b")).toBe("2")
    })

    it("ignores empty and malformed cookie segments", () => {
      const map = parseCookieHeader("Cookie: a=1;; invalid; =oops; b=2;")

      expect(Array.from(map.entries())).toEqual([
        ["a", "1"],
        ["b", "2"],
      ])
    })
  })

  describe("mergeCookieHeaders", () => {
    it("returns an empty string when both inputs are empty", () => {
      expect(mergeCookieHeaders("", "")).toBe("")
    })

    it("overrides duplicate cookies and preserves the merged header order", () => {
      expect(mergeCookieHeaders("a=1; b=old", "b=new; c=3")).toBe(
        "a=1; b=new; c=3",
      )
    })
  })
})
