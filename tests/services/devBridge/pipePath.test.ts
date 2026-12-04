import { createHash } from "node:crypto"
import { chmod, lstat, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  ensurePrivatePipeDirectory,
  getPipePath,
  verifyPrivatePipePath,
} from "../../../scripts/dev-bridge/pipe-path.mjs"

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
    const tempDirectory = path.join("C:\\", "tmp")
    const userId = 1000
    const pipePath = getPipePath(installationId, {
      platform: "linux",
      root: path.join("C:\\", "x".repeat(120)),
      tempDirectory,
      userId,
    })

    expect(Buffer.byteLength(pipePath)).toBeLessThan(107)
    expect(pipePath).toBe(
      path.join(
        tempDirectory,
        `aah-${userId}`,
        `${createHash("sha256").update(installationId).digest("hex").slice(0, 16)}.sock`,
      ),
    )
  })

  it("creates owner-only Unix socket directories and rejects shared ones", async () => {
    const userId = process.getuid?.()
    if (userId === undefined) return
    const root = await mkdtemp(path.join(os.tmpdir(), "aah-pipe-test-"))
    const pipePath = path.join(root, "private", "bridge.sock")
    try {
      await ensurePrivatePipeDirectory(pipePath)
      const directory = await lstat(path.dirname(pipePath))
      expect(directory.uid).toBe(userId)
      expect(directory.mode & 0o077).toBe(0)

      await chmod(path.dirname(pipePath), 0o755)
      await expect(verifyPrivatePipePath(pipePath)).rejects.toThrow(
        "Unix domain socket directory is not private",
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
