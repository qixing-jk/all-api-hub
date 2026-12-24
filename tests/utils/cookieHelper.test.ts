import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  COOKIE_HEADER_READ_FAILURE_REASONS,
  getCookieHeaderForUrl,
  getCookieHeaderForUrlResult,
  hasCookieReadPermissionForUrl,
  hasCookiesForUrl,
} from "~/utils/browser/cookieHelper"

describe("cookieHelper", () => {
  beforeEach(() => {
    const globalAny = globalThis as any
    globalAny.browser ??= {}
    globalAny.browser.cookies = {
      getAll: vi.fn(),
    }
    globalAny.browser.permissions = {
      contains: vi.fn().mockResolvedValue(true),
    }
  })

  it("formats cookie header from browser.cookies.getAll", async () => {
    const getAll = vi
      .fn()
      .mockResolvedValue([
        { name: "a", value: "1" } as any,
        { name: "b", value: "2" } as any,
      ])
    ;(globalThis as any).browser.cookies.getAll = getAll

    const header = await getCookieHeaderForUrl("https://example.com")

    expect(header).toBe("a=1; b=2")
    expect(getAll).toHaveBeenCalledWith({
      url: "https://example.com",
      partitionKey: {},
    })
  })

  it("only supplements a console from its own host or a matching parent domain", async () => {
    const cookie = { value: "1", path: "/", hostOnly: false }
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      { ...cookie, name: "parent", domain: ".example.com" },
      {
        ...cookie,
        name: "host",
        domain: "console.example.com",
        hostOnly: true,
      },
      { ...cookie, name: "restricted", domain: "example.com", hostOnly: true },
      { ...cookie, name: "suffix", domain: ".ample.com" },
    ] as browser.cookies.Cookie[])
    await expect(
      getCookieHeaderForUrl("https://console.example.com/api", {
        consoleScope: true,
        includeSession: false,
      }),
    ).resolves.toBe("parent=1; host=1")
  })

  it("filters out expired cookies", async () => {
    const getAll = vi.fn().mockResolvedValue([
      {
        name: "expired",
        value: "1",
        expirationDate: Date.now() / 1000 - 10,
      } as any,
      {
        name: "valid",
        value: "2",
        expirationDate: Date.now() / 1000 + 10,
      } as any,
    ])
    ;(globalThis as any).browser.cookies.getAll = getAll

    const header = await getCookieHeaderForUrl("https://example.com")

    expect(header).toBe("valid=2")
  })

  it("only imports session chunks from the login's own cookie scope", async () => {
    const login = { domain: "example.com", path: "/", storeId: "0" }
    const tail = { ...login, name: "session_2", value: "own" }
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      { ...login, name: "session", value: "login" },
      tail,
      {
        ...tail,
        value: "embedded",
        partitionKey: { topLevelSite: "https://other.test" },
      },
      { ...tail, value: "parent", domain: ".example.com" },
      { ...tail, value: "other-path", path: "/account" },
    ] as browser.cookies.Cookie[])

    await expect(
      getCookieHeaderForUrl("https://example.com/account"),
    ).resolves.toBe("session=login; session_2=own")
  })

  it.each(["header", "presence"])(
    "reads cookie %s on browsers that reject partitionKey",
    async (operation) => {
      const getAll = vi.fn().mockImplementation((details) => {
        if ("partitionKey" in details) {
          throw new Error(
            "Error in invocation of cookies.getAll(object details, function callback): Error at parameter 'details': Unexpected property: 'partitionKey'.",
          )
        }
        return Promise.resolve([{ name: "session", value: "user-a" }])
      })
      ;(globalThis as any).browser.cookies.getAll = getAll

      if (operation === "header") {
        await expect(
          getCookieHeaderForUrlResult("https://example.com", { storeId: "1" }),
        ).resolves.toEqual({ header: "session=user-a" })
      } else {
        await expect(
          hasCookiesForUrl("https://example.com", { storeId: "1" }),
        ).resolves.toBe(true)
      }
      expect(getAll).toHaveBeenLastCalledWith({
        url: "https://example.com",
        storeId: "1",
      })
    },
  )

  it("excludes the session cookie when includeSession is false", async () => {
    const getAll = vi
      .fn()
      .mockResolvedValue([
        { name: "session", value: "abc" } as any,
        { name: "cf_clearance", value: "def" } as any,
      ])
    ;(globalThis as any).browser.cookies.getAll = getAll

    const header = await getCookieHeaderForUrl("https://example.com", {
      includeSession: false,
    })

    expect(header).toBe("cf_clearance=def")
  })

  it("reads cookies from the requested browser cookie store", async () => {
    const getAll = vi
      .fn()
      .mockResolvedValue([{ name: "session", value: "incognito" } as any])
    ;(globalThis as any).browser.cookies.getAll = getAll

    const header = await getCookieHeaderForUrl("https://example.com", {
      storeId: "1-incognito",
    })

    expect(header).toBe("session=incognito")
    expect(getAll).toHaveBeenCalledWith({
      url: "https://example.com",
      partitionKey: {},
      storeId: "1-incognito",
    })
  })

  it("reports cookies present when a non-expired cookie exists", async () => {
    ;(globalThis as any).browser.cookies.getAll = vi
      .fn()
      .mockResolvedValue([{ name: "a", value: "1" } as any])

    await expect(hasCookiesForUrl("https://example.com")).resolves.toBe(true)
  })

  it("reports no cookies when only expired cookies exist", async () => {
    ;(globalThis as any).browser.cookies.getAll = vi.fn().mockResolvedValue([
      {
        name: "a",
        value: "1",
        expirationDate: Date.now() / 1000 - 10,
      } as any,
    ])

    await expect(hasCookiesForUrl("https://example.com")).resolves.toBe(false)
  })

  it("reports no cookies when cookie read permission is missing", async () => {
    ;(globalThis as any).browser.permissions.contains = vi
      .fn()
      .mockResolvedValue(false)

    await expect(hasCookiesForUrl("https://example.com")).resolves.toBe(false)
  })

  it("reports no cookies when cookies.getAll fails", async () => {
    ;(globalThis as any).browser.cookies.getAll = vi
      .fn()
      .mockRejectedValue(new Error("boom"))

    await expect(hasCookiesForUrl("https://example.com")).resolves.toBe(false)
  })

  it("returns an empty string when cookies.getAll fails", async () => {
    const getAll = vi.fn().mockRejectedValue(new Error("boom"))
    ;(globalThis as any).browser.cookies.getAll = getAll

    await expect(getCookieHeaderForUrl("https://example.com")).resolves.toBe("")
  })

  it("reports permission-denied failures when cookie access is not granted", async () => {
    const getAll = vi
      .fn()
      .mockRejectedValue(new Error("Missing host permission for the tab"))
    ;(globalThis as any).browser.cookies.getAll = getAll

    await expect(
      getCookieHeaderForUrlResult("https://example.com"),
    ).resolves.toMatchObject({
      header: "",
      failureReason: COOKIE_HEADER_READ_FAILURE_REASONS.PermissionDenied,
      errorMessage: "Missing host permission for the tab",
    })
    expect(getAll).toHaveBeenCalledTimes(1)
  })

  it("reports read-failed for non-permission cookie read errors", async () => {
    const getAll = vi
      .fn()
      .mockRejectedValue(new Error("storage backend failed"))
    ;(globalThis as any).browser.cookies.getAll = getAll

    await expect(
      getCookieHeaderForUrlResult("https://example.com"),
    ).resolves.toMatchObject({
      header: "",
      failureReason: COOKIE_HEADER_READ_FAILURE_REASONS.ReadFailed,
      errorMessage: "storage backend failed",
    })
    expect(getAll).toHaveBeenCalledTimes(1)
  })

  it("preserves permission diagnostics when the legacy cookie read fails", async () => {
    const getAll = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unexpected property: 'partitionKey'."))
      .mockRejectedValueOnce(new Error("Missing host permission for the tab"))
    ;(globalThis as any).browser.cookies.getAll = getAll

    await expect(
      getCookieHeaderForUrlResult("https://example.com"),
    ).resolves.toMatchObject({
      header: "",
      failureReason: COOKIE_HEADER_READ_FAILURE_REASONS.PermissionDenied,
      errorMessage: "Missing host permission for the tab",
    })
    expect(getAll).toHaveBeenCalledTimes(2)
  })

  it("checks both cookies permission and target origin before cookie reads", async () => {
    const contains = vi.fn().mockResolvedValue(true)
    ;(globalThis as any).browser.permissions.contains = contains

    await expect(
      hasCookieReadPermissionForUrl("https://example.com/path?foo=bar"),
    ).resolves.toBe(true)

    expect(contains).toHaveBeenCalledWith({
      permissions: ["cookies"],
      origins: ["https://example.com/*"],
    })
  })

  it("returns false for invalid URLs before checking permissions", async () => {
    const contains = vi.fn().mockResolvedValue(true)
    ;(globalThis as any).browser.permissions.contains = contains

    await expect(
      hasCookieReadPermissionForUrl("not-a-valid-url"),
    ).resolves.toBe(false)

    expect(contains).not.toHaveBeenCalled()
  })

  it("does not cache cookie values between calls", async () => {
    const getAll = vi
      .fn()
      .mockResolvedValueOnce([{ name: "a", value: "1" } as any])
      .mockResolvedValueOnce([{ name: "a", value: "2" } as any])
    ;(globalThis as any).browser.cookies.getAll = getAll

    await expect(getCookieHeaderForUrl("https://example.com")).resolves.toBe(
      "a=1",
    )
    await expect(getCookieHeaderForUrl("https://example.com")).resolves.toBe(
      "a=2",
    )
    expect(getAll).toHaveBeenCalledTimes(2)
  })
})
