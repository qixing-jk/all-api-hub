import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  executeMainWorldFunction,
  injectContentScript,
} from "~/utils/browser/scripting"

describe("executeMainWorldFunction", () => {
  const originalBrowser = (globalThis as any).browser

  beforeEach(() => {
    ;(globalThis as any).browser = {
      scripting: {
        executeScript: vi.fn(),
      },
    }
  })

  afterEach(() => {
    ;(globalThis as any).browser = originalBrowser
  })

  it("leaves invalid origins and unavailable scripting untouched", async () => {
    await expect(injectContentScript(1, "invalid")).resolves.toBe(false)
    await expect(
      injectContentScript(1, "https://example.invalid"),
    ).resolves.toBe(false)
  })

  it("ignores dynamically registered scripts outside the global content-script match", async () => {
    const executeScript = vi.fn()
    ;(globalThis as any).browser = {
      tabs: { get: async () => ({ url: "https://example.invalid" }) },
      runtime: { getManifest: () => ({}) },
      scripting: {
        executeScript,
        getRegisteredContentScripts: async () => [
          { matches: ["https://other.invalid/*"], js: ["other.js"] },
          { matches: ["<all_urls>"] },
        ],
      },
    }
    await expect(
      injectContentScript(1, "https://example.invalid"),
    ).resolves.toBe(false)
    expect(executeScript).not.toHaveBeenCalled()
  })

  it("returns null when browser.scripting.executeScript is unavailable", async () => {
    ;(globalThis as any).browser = {}
    const result = await executeMainWorldFunction(1, () => "test")
    expect(result).toBeNull()
  })

  it("executes function in MAIN world and returns the result", async () => {
    const executeScriptMock = (globalThis as any).browser.scripting
      .executeScript
    executeScriptMock.mockResolvedValue([
      { result: { token: "cf-token", hasApi: true } },
    ])

    const fn = (arg: boolean) => ({ token: "cf-token", hasApi: arg })
    const result = await executeMainWorldFunction(101, fn, [true])

    expect(executeScriptMock).toHaveBeenCalledWith({
      target: { tabId: 101 },
      args: [true],
      func: fn,
      world: "MAIN",
    })
    expect(result).toEqual({ token: "cf-token", hasApi: true })
  })

  it("returns null when injection reports an error", async () => {
    const executeScriptMock = (globalThis as any).browser.scripting
      .executeScript
    executeScriptMock.mockResolvedValue([
      { error: new Error("Execution failed"), result: null },
    ])

    const result = await executeMainWorldFunction(101, () => "ignored")
    expect(result).toBeNull()
  })

  it("returns null when executeScript rejects", async () => {
    const executeScriptMock = (globalThis as any).browser.scripting
      .executeScript
    executeScriptMock.mockRejectedValue(new Error("Tab closed"))

    const result = await executeMainWorldFunction(101, () => "ignored")
    expect(result).toBeNull()
  })

  it("skips injection after navigation while reading registered scripts", async () => {
    let url = "https://site.example.invalid/profile"
    const executeScript = vi.fn().mockResolvedValue([{ frameId: 0 }])
    ;(globalThis as any).browser = {
      tabs: { get: vi.fn(async () => ({ url })) },
      runtime: { getManifest: () => ({}) },
      scripting: {
        executeScript,
        getRegisteredContentScripts: vi.fn(async () => {
          url = "https://other.example.invalid/"
          return [{ matches: ["<all_urls>"], js: ["content.js"] }]
        }),
      },
    }
    await expect(
      injectContentScript(1, "https://site.example.invalid"),
    ).resolves.toBe(false)
    expect(executeScript).not.toHaveBeenCalled()
  })

  it("restores the WXT development script when it is registered dynamically", async () => {
    const executeScript = vi.fn().mockResolvedValue([{ frameId: 0 }])
    ;(globalThis as any).browser = {
      tabs: {
        get: vi
          .fn()
          .mockResolvedValue({ url: "https://site.example.invalid/profile" }),
      },
      runtime: { getManifest: () => ({}) },
      scripting: {
        executeScript,
        getRegisteredContentScripts: vi.fn().mockResolvedValue([
          {
            id: "wxt:content",
            matches: ["<all_urls>"],
            js: ["content-scripts/content.js"],
          },
        ]),
      },
    }
    await expect(
      injectContentScript(1, "https://site.example.invalid"),
    ).resolves.toBe(true)
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 1 },
      files: ["content-scripts/content.js"],
    })
  })
})
