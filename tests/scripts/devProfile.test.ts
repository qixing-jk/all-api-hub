import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  applyIsolateFlag,
  isIsolatedDevProfile,
  resolveCdpPort,
  resolveDevProfileDir,
} from "~~/scripts/cdp/dev-profile.mjs"

afterEach(() => vi.unstubAllEnvs())

describe("development browser profile", () => {
  it("uses a worktree-local profile and stable isolated port by default", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", undefined)
    vi.stubEnv("AAH_ISOLATE_PROFILE", undefined)
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_PORT", "")
    expect(resolveDevProfileDir(path.resolve("checkout"))).toBe(
      path.resolve("checkout/.browser-data/dev-browser"),
    )
    expect(isIsolatedDevProfile()).toBe(true)
    const port = resolveCdpPort()
    expect(port).toBeGreaterThan(9222)
    expect(resolveCdpPort()).toBe(port)
  })

  it("keeps the worktree profile distinct from the global profile", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", undefined)
    vi.stubEnv("AAH_ISOLATE_PROFILE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    const worktreeProfile = resolveDevProfileDir()
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "0")
    expect(resolveDevProfileDir()).not.toBe(worktreeProfile)
  })

  it("treats an empty isolation setting as the worktree-local default", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "")
    vi.stubEnv("AAH_ISOLATE_PROFILE", "")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    expect(isIsolatedDevProfile()).toBe(true)
    expect(resolveDevProfileDir()).toBe(
      path.resolve(".browser-data/dev-browser"),
    )
  })

  it("uses matching isolated profile and stable port after the CLI flag", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "0")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_PORT", "")
    applyIsolateFlag(["--isolate"])
    expect(resolveDevProfileDir()).toBe(
      path.resolve(".browser-data/dev-browser"),
    )
    const port = resolveCdpPort()
    expect(port).toBeGreaterThan(9222)
    expect(resolveCdpPort()).toBe(port)
  })

  it("selects the existing global shared profile and port explicitly", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_PORT", "")
    applyIsolateFlag(["--shared"])
    expect(isIsolatedDevProfile()).toBe(false)
    expect(path.basename(resolveDevProfileDir())).toBe("dev-browser")
    expect(resolveDevProfileDir()).not.toContain(".browser-data")
    expect(resolveCdpPort()).toBe(9222)
  })

  it("keeps explicit path and port overrides in shared mode", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "legacy-profile")
    vi.stubEnv("CDP_PORT", "9444")
    applyIsolateFlag(["--shared"])
    expect(resolveDevProfileDir()).toBe(path.resolve("legacy-profile"))
    expect(resolveCdpPort()).toBe(9444)
  })

  it("lets an explicit false environment value select the shared profile", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "0")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_PORT", "")
    expect(isIsolatedDevProfile()).toBe(false)
    expect(path.basename(resolveDevProfileDir())).toBe("dev-browser")
    expect(resolveCdpPort()).toBe(9222)
  })

  it("rejects conflicting CLI modes before changing the environment", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    expect(() => applyIsolateFlag(["--shared", "--isolate"])).toThrow(
      "--shared",
    )
    expect(isIsolatedDevProfile()).toBe(true)
  })

  it("honors explicit profile and port overrides", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "custom-profile")
    vi.stubEnv("CDP_PORT", "9444")
    expect(resolveDevProfileDir()).toBe(path.resolve("custom-profile"))
    expect(resolveCdpPort()).toBe(9444)
  })

  it("separates checkouts with the same basename", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    expect(resolveDevProfileDir(path.resolve("a/feature"))).not.toBe(
      resolveDevProfileDir(path.resolve("b/feature")),
    )
  })

  it("resolves the worktree profile through a checkout symlink", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_ISOLATE_PROFILE", "")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aah-worktree-profile-"))
    const alias = `${root}-alias`
    try {
      fs.symlinkSync(root, alias, "junction")
      expect(resolveDevProfileDir(alias)).toBe(
        path.join(fs.realpathSync.native(root), ".browser-data", "dev-browser"),
      )
    } finally {
      fs.rmSync(alias, { recursive: true, force: true })
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each(["invalid", "0", "65536", "1.5"])(
    "rejects invalid CDP port %s",
    (port) => {
      vi.stubEnv("CDP_PORT", port)
      expect(() => resolveCdpPort()).toThrow("CDP_PORT")
    },
  )
})
