import { EventEmitter } from "node:events"
import type { BrowserContext, Page, Route } from "@playwright/test"
import { describe, expect, it, vi } from "vitest"

import {
  SPONSOR_CATALOG_SCHEMA_VERSION,
  SPONSOR_REMOTE_CATALOG_V5_URL,
} from "~/features/AccountManagement/sponsors/constants"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import { PRODUCT_ANNOUNCEMENT_REMOTE_URL } from "~/services/productAnnouncements/remoteFeed"
import {
  installExtensionPageGuards,
  stubCommunityRemoteCatalog,
  stubIsolatedPreviewNetwork,
  stubLlmMetadataIndex,
  stubSponsorRemoteCatalog,
  type ExtensionPageGuardOptions,
} from "~~/e2e/utils/commonUserFlows"

describe("installExtensionPageGuards", () => {
  function guardedPage(options?: ExtensionPageGuardOptions) {
    const page = new EventEmitter()
    installExtensionPageGuards(page as unknown as Page, options)
    return page
  }

  it("throws on extension console errors, including resource-load failures", () => {
    const page = guardedPage()
    expect(() =>
      page.emit("console", {
        type: () => "error",
        text: () => "Failed to load resource: net::ERR_FILE_NOT_FOUND",
      }),
    ).toThrowError("Failed to load resource: net::ERR_FILE_NOT_FOUND")
  })

  it.each([
    [
      undefined,
      "Failed to load resource: status of 403 (https://dav.invalid/private-backup.json:2:3)",
    ],
    [
      { omitConsoleErrorSource: true },
      "Failed to load resource: status of 403",
    ],
  ] as const)(
    "keeps HTTP failures fatal and reports the source according to %j",
    (options, expected) => {
      const page = guardedPage(options)
      expect(() =>
        page.emit("console", {
          type: () => "error",
          text: () => "Failed to load resource: status of 403",
          location: () => ({
            url: "https://dav.invalid/private-backup.json",
            lineNumber: 2,
            columnNumber: 3,
          }),
        }),
      ).toThrowError(new Error(expected))
    },
  )

  it("ignores non-error console messages", () => {
    const page = guardedPage()
    expect(() =>
      page.emit("console", {
        type: () => "warning",
        text: () => "non-blocking warning",
      }),
    ).not.toThrow()
  })

  it("ignores configured console-error patterns", () => {
    const page = guardedPage({
      ignoreConsoleErrorPatterns: [/ResizeObserver loop limit exceeded/],
    })
    expect(() =>
      page.emit("console", {
        type: () => "error",
        text: () => "ResizeObserver loop limit exceeded",
      }),
    ).not.toThrow()
  })
})

function createRouteContext() {
  const dispose = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const route = vi.fn<BrowserContext["route"]>().mockResolvedValue({
    dispose,
    [Symbol.asyncDispose]: dispose,
  })
  return { context: { route } as unknown as BrowserContext, route }
}

describe("E2E external route stubs", () => {
  it("covers startup requests while the browser is still installing preview routes", async () => {
    const { context, route } = createRouteContext()
    const installing = stubIsolatedPreviewNetwork(context)
    // The running service worker can fetch before the first route promise resolves.
    const [guard, block] = route.mock.calls[0]!
    const initialRoutes = route.mock.calls.slice(1).map(([matcher]) => matcher)
    const calls = await installing
    expect(guard).toEqual(/^https?:/)
    expect(initialRoutes).toEqual(
      expect.arrayContaining([
        PRODUCT_ANNOUNCEMENT_REMOTE_URL,
        MODEL_METADATA_URL,
        SPONSOR_REMOTE_CATALOG_V5_URL,
        "https://raw.githubusercontent.com/qixing-jk/all-api-hub/main/public/community-resources.v1.json",
      ]),
    )
    const request = () => ({ url: () => "https://models.dev/other?private=1" })
    const abort = vi.fn()
    await block(
      { request, abort } as unknown as Route,
      request() as ReturnType<Route["request"]>,
    )
    expect(abort).toHaveBeenCalled()
    expect(calls).toEqual(["https://models.dev"])
  })

  it("serves a valid empty community catalog without using the network", async () => {
    const { context, route: registerRoute } = createRouteContext()
    await stubCommunityRemoteCatalog(context)
    const [, handler] = registerRoute.mock.calls[0]!
    const route = {
      fulfill: vi.fn(),
      request: () => ({}) as ReturnType<Route["request"]>,
    }

    await handler(route as unknown as Route, route.request())

    expect(route.fulfill).toHaveBeenCalledWith({
      json: { schemaVersion: 1, channels: [] },
    })
  })

  it("stubs metadata, sponsor and community catalog endpoints used by extension pages", async () => {
    const { context, route: registerRoute } = createRouteContext()

    await stubLlmMetadataIndex(context)

    expect(registerRoute).toHaveBeenCalledWith(
      MODEL_METADATA_URL,
      expect.any(Function),
    )
    expect(registerRoute).toHaveBeenCalledWith(
      SPONSOR_REMOTE_CATALOG_V5_URL,
      expect.any(Function),
    )
    expect(registerRoute).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/qixing-jk/all-api-hub/main/public/community-resources.v1.json",
      expect.any(Function),
    )
    expect(
      registerRoute.mock.calls.some(
        ([matcher]) => typeof matcher === "function",
      ),
    ).toBe(false)
  })

  it("rejects unmatched metadata requests without exposing query values", async () => {
    const { context, route: registerRoute } = createRouteContext()
    await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
    const guardedUrl = new URL(
      "/unmatched.json?token=private-query-value",
      MODEL_METADATA_URL,
    )
    const guard = registerRoute.mock.calls.find(
      ([matcher]) => typeof matcher === "function" && matcher(guardedUrl),
    )
    expect(guard).toBeDefined()
    const [matches, handler] = guard!
    if (typeof matches !== "function") throw new Error("Missing origin matcher")
    expect(
      matches(new URL("https://models.dev.example.org/unmatched.json")),
    ).toBe(false)
    expect(matches(new URL("http://models.dev/unmatched.json"))).toBe(false)
    const route = {
      abort: vi.fn(),
      fulfill: vi.fn(),
      request: () =>
        ({ url: () => guardedUrl.href }) as ReturnType<Route["request"]>,
    }

    const error = await Promise.resolve()
      .then(() => handler(route as unknown as Route, route.request()))
      .catch((error: Error) => error)

    expect(route.abort).toHaveBeenCalledWith("blockedbyclient")
    expect(route.fulfill).not.toHaveBeenCalled()
    expect(error.message).toBe(
      "Unstubbed model metadata request: https://models.dev/unmatched.json",
    )
  })

  it("keeps the exact metadata fixture available ahead of its optional guard", async () => {
    const { context, route: registerRoute } = createRouteContext()
    await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
    // BrowserContext routes registered last take precedence.
    const selected = [...registerRoute.mock.calls]
      .reverse()
      .find(([matcher]) =>
        typeof matcher === "function"
          ? matcher(new URL(MODEL_METADATA_URL))
          : matcher === MODEL_METADATA_URL,
      )
    expect(selected).toBeDefined()
    const route = {
      fulfill: vi.fn(),
      abort: vi.fn(),
      request: () => ({}) as ReturnType<Route["request"]>,
    }

    await selected![1](route as unknown as Route, route.request())

    expect(route.fulfill).toHaveBeenCalledWith({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ models: [] }),
    })
    expect(route.abort).not.toHaveBeenCalled()
  })

  it("serves a deterministic empty sponsor catalog for E2E pages", async () => {
    const { context, route: registerRoute } = createRouteContext()

    await stubSponsorRemoteCatalog(context)

    const [, handler] = registerRoute.mock.calls[0]!
    const route = {
      fulfill: vi.fn(),
      request: () => ({}) as ReturnType<Route["request"]>,
    }

    await handler(route as unknown as Route, route.request())

    expect(route.fulfill).toHaveBeenCalledWith({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        schemaVersion: SPONSOR_CATALOG_SCHEMA_VERSION,
        items: [],
      }),
    })
  })
})
