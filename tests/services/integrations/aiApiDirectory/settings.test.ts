import { beforeEach, describe, expect, it, vi } from "vitest"

import { AI_API_DIRECTORY_SETTINGS_KEY } from "~/services/core/storageKeys"
import {
  checkDirectoryGate,
  getDirectorySettings,
  updateDirectorySettings,
} from "~/services/integrations/aiApiDirectory/settings"

import { directoryFlags } from "./fixtures"

beforeEach(async () => {
  await browser.storage.local.clear()
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "Test",
    version: "4.12.0",
  })
})

describe("device-local directory settings", () => {
  it("requires separate consent for observation and resets it when the destination changes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ...directoryFlags(),
              directoryImportEnabled: false,
              observationContributionEnabled: true,
            }),
          ),
      ),
    )
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    expect(await checkDirectoryGate(true, "observation")).toMatchObject({
      remoteEnabled: true,
      effectiveEnabled: false,
      reason: "localOff",
    })
    await updateDirectorySettings({ observationOptIn: true })
    expect(await checkDirectoryGate(true, "observation")).toMatchObject({
      effectiveEnabled: true,
      webBridgeEnabled: false,
    })
    expect((await checkDirectoryGate()).effectiveEnabled).toBe(false)
    await updateDirectorySettings({ baseUrl: "https://other-directory.ai" })
    expect(
      (await checkDirectoryGate(true, "observation")).effectiveEnabled,
    ).toBe(false)
  })

  it("fails closed when the runtime cannot identify the extension version", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
      manifest_version: 3,
      name: "Test",
    } as ReturnType<typeof browser.runtime.getManifest>)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(directoryFlags()))),
    )
    expect((await checkDirectoryGate(true)).effectiveEnabled).toBe(false)
  })
  it("defaults off and preserves concurrent patches", async () => {
    expect(await getDirectorySettings()).toEqual({
      baseUrl: "",
      localOptIn: false,
      observationConsentAcceptedAt: null,
    })
    await Promise.all([
      updateDirectorySettings({ baseUrl: "https://directory.ai" }),
      updateDirectorySettings({ localOptIn: true }),
    ])
    expect(await getDirectorySettings()).toEqual({
      baseUrl: "https://directory.ai",
      localOptIn: true,
      observationConsentAcceptedAt: null,
    })
  })

  it("never overwrites an unreadable preference or clears opt-in after a remote failure", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    expect((await checkDirectoryGate(true)).effectiveEnabled).toBe(false)
    expect((await getDirectorySettings()).localOptIn).toBe(true)
    const write = vi.spyOn(browser.storage.local, "set")
    vi.spyOn(browser.storage.local, "get").mockRejectedValueOnce(
      new Error("unavailable"),
    )
    await expect(
      updateDirectorySettings({ localOptIn: false }),
    ).rejects.toThrow()
    expect(write).not.toHaveBeenCalled()
  })

  it("closes an in-flight permission check when local consent is revoked", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await updateDirectorySettings({ localOptIn: false })
        return new Response(JSON.stringify(directoryFlags()))
      }),
    )
    expect((await checkDirectoryGate(true)).effectiveEnabled).toBe(false)
    expect(
      (await browser.storage.local.get(AI_API_DIRECTORY_SETTINGS_KEY))[
        AI_API_DIRECTORY_SETTINGS_KEY
      ],
    ).toMatchObject({ localOptIn: false })
  })
})
