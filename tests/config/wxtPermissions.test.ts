import { afterEach, describe, expect, it, vi } from "vitest"
import type { ConfigEnv } from "wxt"

import wxtConfig from "~~/wxt.config"

async function permissionsFor(browser: string) {
  if (typeof wxtConfig.manifest !== "function")
    throw new Error("Expected a manifest factory")
  return wxtConfig.manifest({
    command: "build",
    browser,
    manifestVersion: browser === "firefox" || browser === "safari" ? 2 : 3,
    mode: "production",
  } as ConfigEnv)
}

describe("request-header permission lifecycle", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("keeps Chromium-only E2E permission promotion out of Safari builds", async () => {
    vi.stubEnv("AAH_E2E_BUILD_VARIANT", "dnr-required")
    vi.resetModules()
    const { default: variantConfig } = await import("~~/wxt.config")
    if (typeof variantConfig.manifest !== "function")
      throw new Error("Expected a manifest factory")
    const manifest = await variantConfig.manifest({
      command: "build",
      browser: "safari",
      manifestVersion: 2,
      mode: "test",
    } as ConfigEnv)
    expect(manifest.permissions).not.toContain("cookies")
    expect(manifest.permissions).not.toContain("sidePanel")
    expect(manifest.optional_permissions).toEqual(
      expect.arrayContaining([
        "cookies",
        "declarativeNetRequestWithHostAccess",
      ]),
    )
  })
  it("initializes Chromium DNR at extension load while Cookie access stays optional", async () => {
    const manifest = await permissionsFor("chrome")
    expect(manifest.permissions).toContain(
      "declarativeNetRequestWithHostAccess",
    )
    expect(manifest.optional_permissions).not.toContain(
      "declarativeNetRequestWithHostAccess",
    )
    expect(manifest.permissions).not.toContain("cookies")
    expect(manifest.optional_permissions).toContain("cookies")
    expect(manifest.host_permissions).toEqual(["<all_urls>"])
  })

  it("retains Firefox optional interception permissions", async () => {
    const manifest = await permissionsFor("firefox")
    expect(manifest.permissions).not.toContain(
      "declarativeNetRequestWithHostAccess",
    )
    expect(manifest.optional_permissions).toEqual(
      expect.arrayContaining(["cookies", "webRequest", "webRequestBlocking"]),
    )
  })

  it("keeps Safari optional permissions separate from Chromium requirements", async () => {
    const manifest = await permissionsFor("safari")
    expect(manifest.browser_specific_settings).toBeUndefined()
    expect(manifest.sandbox).toBeUndefined()
    expect(manifest.permissions).toContain("nativeMessaging")
    expect(manifest.permissions).not.toContain("sidePanel")
    for (const permission of ["bookmarks", "notifications", "clipboardRead"]) {
      expect(manifest.optional_permissions).not.toContain(permission)
    }
    expect(manifest.permissions).not.toContain(
      "declarativeNetRequestWithHostAccess",
    )
    expect(manifest.optional_permissions).toEqual(
      expect.arrayContaining([
        "cookies",
        "declarativeNetRequestWithHostAccess",
      ]),
    )
  })
  it.each(["chrome", "firefox"])(
    "retains supported features for %s",
    async (browser) => {
      const manifest = await permissionsFor(browser)
      expect(manifest.sandbox).toEqual({ pages: ["sandbox.html"] })
      expect(manifest.optional_permissions).toEqual(
        expect.arrayContaining(["bookmarks", "notifications", "clipboardRead"]),
      )
    },
  )
})

describe("favicon permission", () => {
  it.each(["chrome", "edge"])(
    "requires favicon access alongside tabs on %s",
    async (browser) => {
      const manifest = await permissionsFor(browser)
      expect(manifest.permissions).toEqual(
        expect.arrayContaining(["favicon", "tabs"]),
      )
      expect(manifest.optional_permissions).not.toContain("favicon")
    },
  )

  it.each(["chrome", "edge", "firefox"])(
    "declares native messaging as optional for %s",
    async (browser) => {
      const manifest = await permissionsFor(browser)
      expect(manifest.permissions).not.toContain("nativeMessaging")
      expect(manifest.optional_permissions).toContain("nativeMessaging")
    },
  )

  it.each(["firefox", "safari"])(
    "omits Chromium favicon access on %s",
    async (browser) => {
      const manifest = await permissionsFor(browser)
      expect(manifest.permissions).not.toContain("favicon")
      expect(manifest.optional_permissions).not.toContain("favicon")
    },
  )
})
