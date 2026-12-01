import { beforeEach, describe, expect, it, vi } from "vitest"

import { handleDirectoryBridgeRequest } from "~/services/integrations/aiApiDirectory/background"
import { setupDirectoryPageBridge } from "~/services/integrations/aiApiDirectory/content"
import { directoryImportChannel } from "~/services/integrations/aiApiDirectory/handoff"
import { updateDirectorySettings } from "~/services/integrations/aiApiDirectory/settings"
import { waitFor } from "~~/tests/test-utils/render"

import { directoryFlags, directorySite } from "./fixtures"

const request = {
  type: "ALL_API_HUB_DIRECTORY_IMPORT_REQUEST",
  requestId: "request-1",
  schemaVersion: "1",
  site: directorySite,
}
const sender = {
  url: "https://directory.ai/en/sites/groq",
  frameId: 0,
  tab: { windowId: 7 },
} as browser.runtime.MessageSender

beforeEach(async () => {
  await browser.storage.local.clear()
  await browser.storage.session.clear()
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "Test",
    version: "4.12.0",
  })
  vi.spyOn(browser.tabs, "create").mockResolvedValue({
    id: 123,
  } as browser.tabs.Tab)
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(directoryFlags()))),
  )
  await updateDirectorySettings({
    baseUrl: "https://directory.ai",
    localOptIn: true,
  })
})

describe("directory page bridge", () => {
  it("rejects when local opt-in is off without fetching remote data", async () => {
    await updateDirectorySettings({ localOptIn: false })
    expect(await handleDirectoryBridgeRequest(request, sender)).toEqual({
      status: "rejected",
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("cleans a failed tab handoff and preserves an already pending preview", async () => {
    vi.mocked(browser.tabs.create).mockRejectedValueOnce(
      new Error("tab unavailable"),
    )
    expect(await handleDirectoryBridgeRequest(request, sender)).toEqual({
      status: "rejected",
    })
    expect(await browser.storage.session.get(null)).toEqual({})
    expect(await handleDirectoryBridgeRequest(request, sender)).toEqual({
      status: "accepted",
    })
    const pending = await directoryImportChannel.getPending(7)
    expect(
      await handleDirectoryBridgeRequest(
        { ...request, requestId: "request-2" },
        sender,
      ),
    ).toEqual({ status: "rejected" })
    expect(await directoryImportChannel.getPending(7)).toBe(pending)
  })
  it("rejects malformed public payloads with an ACK without forwarding credentials", async () => {
    const requestImport = vi.fn()
    const postMessage = vi
      .spyOn(window, "postMessage")
      .mockImplementation(() => {})
    const cleanup = setupDirectoryPageBridge({
      requestImport,
      pageOrigin: "https://directory.ai",
    })
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { ...request, site: { ...directorySite, apiKey: "secret" } },
        origin: "https://directory.ai",
        source: window,
      }),
    )
    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ requestId: "request-1", status: "rejected" }),
        "https://directory.ai",
      ),
    )
    expect(requestImport).not.toHaveBeenCalled()
    cleanup()
  })
  it("stages public data and opens confirmation without silently creating an account or bookmark", async () => {
    expect(await handleDirectoryBridgeRequest(request, sender)).toEqual({
      status: "accepted",
    })
    expect(browser.tabs.create).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining("directoryRequest="),
      }),
    )
    const id = await directoryImportChannel.getPending(7)
    expect(id).toBeTruthy()
    const accept = vi.fn(() => true)
    expect(await directoryImportChannel.receive(id!, accept, 7)).toBe(true)
    expect(accept).toHaveBeenCalledWith(
      expect.objectContaining({
        site: directorySite,
        source: "ai-api-directory",
      }),
    )
    expect(Object.keys(await browser.storage.local.get(null))).toEqual([
      "aiApiDirectorySettings_v1",
    ])
  })

  it.each([
    { url: "https://evil.ai", frameId: 0, tab: { windowId: 7 } },
    { url: "https://directory.ai.evil.ai", frameId: 0, tab: { windowId: 7 } },
    { ...sender, frameId: 1 },
  ])("rejects untrusted origins and subframes", async (untrusted) => {
    expect(
      await handleDirectoryBridgeRequest(
        request,
        untrusted as browser.runtime.MessageSender,
      ),
    ).toEqual({ status: "rejected" })
    expect(browser.tabs.create).not.toHaveBeenCalled()
  })

  it.each(["directoryImportEnabled", "directoryWebBridgeEnabled"])(
    "fails closed when %s is disabled",
    async (flag) => {
      vi.mocked(fetch).mockResolvedValue(
        new Response(JSON.stringify({ ...directoryFlags(), [flag]: false })),
      )
      expect(await handleDirectoryBridgeRequest(request, sender)).toEqual({
        status: "rejected",
      })
      expect(await browser.storage.session.get(null)).toEqual({})
    },
  )

  it("ACKs only same-window allowlisted requests with the agreed versioned envelope", async () => {
    await updateDirectorySettings({
      baseUrl: window.location.origin.replace("http:", "https:"),
      localOptIn: true,
    })
    // jsdom's configured page is HTTP; use the event host as an explicit browser-boundary fixture.
    const requestImport = vi.fn().mockResolvedValue({ status: "accepted" })
    const postMessage = vi
      .spyOn(window, "postMessage")
      .mockImplementation(() => {})
    const cleanup = setupDirectoryPageBridge({
      requestImport,
      pageOrigin: "https://directory.ai",
    })
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    window.dispatchEvent(
      new MessageEvent("message", {
        data: request,
        origin: "https://evil.ai",
        source: window,
      }),
    )
    window.dispatchEvent(
      new MessageEvent("message", {
        data: request,
        origin: "https://directory.ai",
        source: window,
      }),
    )
    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: "ALL_API_HUB_DIRECTORY_IMPORT_ACK",
          requestId: "request-1",
          schemaVersion: "1",
          extensionVersion: "4.12.0",
          status: "accepted",
        },
        "https://directory.ai",
      ),
    )
    expect(requestImport).toHaveBeenCalledTimes(1)
    cleanup()
  })
})
