import { afterEach, describe, expect, it, vi } from "vitest"

import {
  connectNativeHost,
  getRuntimeLastErrorMessage,
} from "~/utils/browser/runtime"

describe("native messaging runtime adapters", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("uses the browser runtime when it exposes connectNative", () => {
    const port = { onDisconnect: { addListener: vi.fn() } }
    const connectNative = vi.fn(() => port)
    vi.stubGlobal("browser", { runtime: { connectNative } })
    vi.stubGlobal("chrome", {
      runtime: { connectNative: vi.fn(() => undefined) },
    })

    expect(connectNativeHost("bridge.host")).toBe(port)
    expect(connectNative).toHaveBeenCalledWith("bridge.host")
  })

  it("falls back to the Chromium runtime and reports its last error", () => {
    const port = { onDisconnect: { addListener: vi.fn() } }
    const connectNative = vi.fn(() => port)
    vi.stubGlobal("browser", { runtime: {} })
    vi.stubGlobal("chrome", {
      runtime: {
        connectNative,
        lastError: { message: "Native host not found" },
      },
    })

    expect(connectNativeHost("bridge.host")).toBe(port)
    expect(connectNative).toHaveBeenCalledWith("bridge.host")
    expect(getRuntimeLastErrorMessage()).toBe("Native host not found")
  })

  it("returns no host connection when neither runtime supports Native Messaging", () => {
    vi.stubGlobal("browser", { runtime: {} })
    vi.stubGlobal("chrome", { runtime: {} })

    expect(connectNativeHost("bridge.host")).toBeUndefined()
    expect(getRuntimeLastErrorMessage()).toBeUndefined()
  })
})
