import { createHash } from "node:crypto"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { getPipePath } from "../../../scripts/dev-bridge/pipe-path.mjs"

describe("developer bridge pipe path", () => {
  it("shortens Unix socket paths when the installation directory is long", () => {
    const installationId = "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6"
    const root = path.join("C:\\", "x".repeat(60))
    const pipePath = getPipePath(installationId, { platform: "darwin", root })

    expect(Buffer.byteLength(pipePath)).toBeLessThan(103)
    expect(pipePath).toBe(
      path.join(
        root,
        "s",
        `${createHash("sha256").update(installationId).digest("hex").slice(0, 16)}.sock`,
      ),
    )
  })

  it("uses a short temporary path when the user data directory is too long", () => {
    const installationId = "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6"
    const tempDirectory = path.join(os.tmpdir(), "tmp")
    const pipePath = getPipePath(installationId, {
      platform: "linux",
      root: path.join(os.tmpdir(), "x".repeat(120)),
      tempDirectory,
    })

    expect(Buffer.byteLength(pipePath)).toBeLessThan(107)
    expect(pipePath).toBe(
      path.join(
        tempDirectory,
        "aah",
        `${createHash("sha256").update(installationId).digest("hex").slice(0, 16)}.sock`,
      ),
    )
  })
})
