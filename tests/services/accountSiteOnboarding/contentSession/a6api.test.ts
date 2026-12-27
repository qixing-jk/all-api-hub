// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  A6API_USER_ID_KEY as key,
  A6API_ORIGIN as origin,
} from "~/services/accountSiteDefinitions/identifiers"
import { compatibleUserContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/compatibleUser"

const context = {
  url: origin + "/#/user/settings",
  siteTypeHint: SITE_TYPES.NEW_API,
}

const deniedStorage = {
  getItem: () => {
    throw new DOMException("Denied", "SecurityError")
  },
}

describe("A6API New API onboarding hints", () => {
  beforeEach(() => {
    vi.stubGlobal("location", new URL(context.url))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
    sessionStorage.clear()
  })

  it.each([
    ["17", "17"],
    [null, "23"],
    ["-1", "23"],
    ["1.5", "23"],
  ])(
    "with local ID %s and session ID 23, chooses %s over the admin user",
    async (local, expected) => {
      if (local) localStorage.setItem(key, local)
      sessionStorage.setItem(key, "23")
      localStorage.setItem(
        "user",
        JSON.stringify({ id: 99, username: "admin" }),
      )
      expect(extractor.canExtract(context)).toBe(true)
      expect(await extractor.extract(context)).toEqual({
        userId: expected,
        user: { id: Number(expected) },
        siteTypeHint: SITE_TYPES.NEW_API,
      })
    },
  )

  it("can detect a tab-only hint without an admin record", async () => {
    sessionStorage.setItem(key, "17")
    expect(extractor.canExtract(context)).toBe(true)
    expect(await extractor.extract(context)).toMatchObject({ userId: "17" })
  })

  it("can still use the current tab when local storage is denied", async () => {
    sessionStorage.setItem(key, "17")
    vi.stubGlobal("localStorage", deniedStorage)
    expect(extractor.canExtract(context)).toBe(true)
    expect(await extractor.extract(context)).toMatchObject({ userId: "17" })
  })

  it("keeps the generic fallback when the dedicated IDs are invalid", async () => {
    localStorage.setItem(key, "17x")
    sessionStorage.setItem(key, "0")
    expect(await extractor.extract(context)).toBeNull()
    localStorage.setItem("user", JSON.stringify({ id: 99 }))
    expect(await extractor.extract(context)).toMatchObject({ userId: "99" })
  })

  it.each([
    [origin, "https://a6api.cc.example.org"],
    ["https://other.example", origin],
    ["https://sub.a6api.cc", "https://sub.a6api.cc"],
    ["http://a6api.cc", "http://a6api.cc"],
    ["https://a6api.cc:444", "https://a6api.cc:444"],
  ])("ignores the key on page %s for target %s", async (page, url) => {
    vi.stubGlobal("location", new URL(page))
    localStorage.setItem(key, "17")
    expect(extractor.canExtract({ ...context, url })).toBe(false)
    expect(await extractor.extract({ ...context, url })).toBeNull()
  })

  it.each([SITE_TYPES.UNKNOWN, SITE_TYPES.ONE_API])(
    "ignores the key for %s",
    async (siteTypeHint) => {
      sessionStorage.setItem(key, "17")
      expect(extractor.canExtract({ ...context, siteTypeHint })).toBe(false)
      expect(await extractor.extract({ ...context, siteTypeHint })).toBeNull()
    },
  )

  it("keeps the generic fallback if session storage is unavailable", async () => {
    localStorage.setItem("user", JSON.stringify({ id: 99 }))
    vi.stubGlobal("sessionStorage", deniedStorage)
    expect(extractor.canExtract(context)).toBe(true)
    expect(await extractor.extract(context)).toMatchObject({ userId: "99" })
  })
})
