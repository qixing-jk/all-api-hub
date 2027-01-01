import { describe, expect, it } from "vitest"

import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

describe("sanitizeSensitiveErrorText", () => {
  it("redacts common credential shapes while preserving useful diagnostics", () => {
    const sanitized = sanitizeSensitiveErrorText(
      "Provider rejected Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature, and sk-sensitivekey12345 with status 403",
    )

    expect(sanitized).toContain("Provider rejected")
    expect(sanitized).toContain("status 403")
    expect(sanitized).toContain("Bearer [REDACTED]")
    expect(sanitized).not.toContain("eyJhbGciOiJIUzI1NiJ9.payload.signature")
    expect(sanitized).not.toContain("sk-sensitivekey12345")
  })

  it("redacts complete bearer values containing base64 token characters", () => {
    expect(
      sanitizeSensitiveErrorText(
        "Provider rejected Bearer header.payload+/cipher.iv.tag== with status 401",
      ),
    ).toBe("Provider rejected Bearer [REDACTED] with status 401")
  })

  it("preserves compact provider text when it is not identified as a secret", () => {
    const diagnostic =
      "Provider diagnostic eyJhbGciOiJIUzI1NiJ9.payload.signaturevalue rejected"

    expect(sanitizeSensitiveErrorText(diagnostic)).toBe(diagnostic)
  })

  it("removes sensitive URL suffixes and named secret values", () => {
    expect(
      sanitizeSensitiveErrorText(
        "Request https://api.example.invalid/v1?api_key=secret#debug failed; token=another-secret",
      ),
    ).toBe("Request https://api.example.invalid/v1 failed; token=[REDACTED]")
  })

  it.each(["?route=internal", "#private"])(
    "strips credentials from a root URL with %s alongside a known secret",
    (suffix) => {
      expect(
        sanitizeSensitiveErrorText(
          `Rejected demo-session at https://reader:sample@upstream.invalid${suffix}`,
          ["demo-session"],
        ),
      ).toBe("Rejected [REDACTED] at https://upstream.invalid/")
    },
  )

  it("removes URL credentials even when masking the host makes it unparseable", () => {
    const message = sanitizeSensitiveErrorText(
      "Rejected https://reader:sample@tenant.invalid/v1",
      ["tenant"],
    )
    expect(message).toContain("Rejected")
    expect(message).not.toMatch(/reader|sample|tenant/)
  })
})
