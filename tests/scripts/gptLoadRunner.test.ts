import { afterEach, describe, expect, it, vi } from "vitest"

import { defaultCdpUrl } from "~~/scripts/cdp/client.mjs"
import { parseArgs } from "~~/scripts/test-gpt-load-e2e-live.mjs"

afterEach(() => vi.unstubAllEnvs())

describe("gpt-load live runner CDP defaults", () => {
  it("uses the worktree profile port by default", () => {
    vi.stubEnv("AAH_SHARED_ENV", "0")
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_PORT", "")
    vi.stubEnv("CDP_URL", "")

    expect(parseArgs([]).cdpUrl).toBe(defaultCdpUrl())
  })

  it("resolves the shared profile port when requested", () => {
    vi.stubEnv("AAH_SHARED_ENV", "0")
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("AAH_DEV_PROFILE_DIR", "")
    vi.stubEnv("CDP_URL", "")
    vi.stubEnv("CDP_PORT", "")

    expect(parseArgs(["--shared"]).cdpUrl).toBe("http://127.0.0.1:9222")
  })

  it("keeps explicit CLI and environment endpoint overrides", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    vi.stubEnv("CDP_URL", "http://127.0.0.1:9555")

    expect(parseArgs([]).cdpUrl).toBe("http://127.0.0.1:9555")
    expect(parseArgs(["--cdp=http://127.0.0.1:9666"]).cdpUrl).toBe(
      "http://127.0.0.1:9666",
    )
  })
})
