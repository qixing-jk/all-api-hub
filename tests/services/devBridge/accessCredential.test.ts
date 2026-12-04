import { describe, expect, it } from "vitest"

import {
  createAccessCredentialVerifier,
  verifyAccessCredential,
} from "~/services/devBridge/accessCredential"

describe("developer bridge access credential", () => {
  it("stores a salted verifier and accepts only the matching password", async () => {
    const first = await createAccessCredentialVerifier(
      "a sufficiently long passphrase",
    )
    const second = await createAccessCredentialVerifier(
      "a sufficiently long passphrase",
    )

    expect(first.verifier).not.toBe("a sufficiently long passphrase")
    expect(first.salt).not.toBe(second.salt)
    expect(
      await verifyAccessCredential("a sufficiently long passphrase", first),
    ).toBe(true)
    expect(await verifyAccessCredential("another passphrase", first)).toBe(
      false,
    )
  })

  it("rejects malformed stored verifiers before deriving a password", async () => {
    await expect(verifyAccessCredential("passphrase", undefined)).resolves.toBe(
      false,
    )
    await expect(
      verifyAccessCredential("passphrase", {
        salt: "not-hex",
        verifier: "not-a-verifier",
        iterations: 210_000,
      }),
    ).resolves.toBe(false)
  })
})
