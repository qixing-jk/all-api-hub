import { describe, expect, it, vi } from "vitest"

import {
  generateSecret,
  SECRET_FORMAT,
  SECRET_STRENGTH,
  secretStrength,
} from "~/utils/crypto/secretGenerator"

describe("generated secrets", () => {
  it("rejects bytes outside uniform buckets and preserves both alphabets", () => {
    const random = vi
      .spyOn(crypto, "getRandomValues")
      .mockImplementationOnce(
        (buffer) => (buffer as Uint8Array).fill(255) as typeof buffer,
      )
      .mockImplementation((buffer) => {
        const bytes = buffer as Uint8Array
        for (let index = 0; index < bytes.length; index++)
          bytes[index] = index * 3
        return buffer
      })
    try {
      const token = generateSecret(SECRET_FORMAT.Random)
      expect(token).toMatch(/^[a-zA-Z0-9]{32}$/)
      expect(random.mock.calls.length).toBeGreaterThan(1)
      expect(secretStrength(token)).toBe(SECRET_STRENGTH.Strong)
      const groups = generateSecret(SECRET_FORMAT.Grouped)
      expect(groups).toMatch(
        /^(?:[23456789abcdefghjkmnpqrstuvwxyz]{4}-){4}[23456789abcdefghjkmnpqrstuvwxyz]{4}$/,
      )
      expect(secretStrength(groups)).toBe(SECRET_STRENGTH.Strong)
    } finally {
      random.mockRestore()
    }
  })
  it("warns about short, repetitive and sequential manual passwords", () => {
    for (const text of [
      "short",
      "12345678901234567890",
      "abcd".repeat(8),
      "abcdefghijklmnopqrs",
    ])
      expect(secretStrength(text)).toBe(SECRET_STRENGTH.Weak)
    expect(secretStrength("RANDOMPHRASE")).toBe(SECRET_STRENGTH.Medium)
    expect(secretStrength("randomphrase")).toBe(SECRET_STRENGTH.Medium)
  })
})
