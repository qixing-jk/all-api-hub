import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  isAddAccountPrefill,
  isSponsorAddAccountPrefill,
  normalizeAddAccountPrefill,
} from "~/features/AccountManagement/sponsors/addAccountPrefill"
import { bookmarkRepository } from "~/services/accounts/accountStorage/bookmarkRepository"
import {
  createDirectoryAccountPrefill,
  fetchDirectorySites,
  importDirectoryBookmarks,
  parseDirectoryJson,
} from "~/services/integrations/aiApiDirectory/importDirectory"
import { updateDirectorySettings } from "~/services/integrations/aiApiDirectory/settings"

import { directoryFlags, directorySite } from "./fixtures"

beforeEach(async () => {
  await browser.storage.local.clear()
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "Test",
    version: "4.12.0",
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(directoryFlags()))),
  )
})

describe("directory JSON import", () => {
  it("updates a duplicate bookmark only explicitly and retains its notes", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    const id = await bookmarkRepository.addBookmark({
      name: "Old name",
      url: "https://groq.com",
      notes: "Personal note",
    })
    const sites = parseDirectoryJson(JSON.stringify(directorySite))
    expect(await importDirectoryBookmarks(sites, true)).toMatchObject([
      { status: "updated" },
    ])
    expect(await bookmarkRepository.getBookmarkById(id)).toMatchObject({
      name: "Groq",
      notes: "Personal note",
    })
  })
  it("identifies an invalid required field without echoing supplied credentials", () => {
    expect(() =>
      parseDirectoryJson(
        JSON.stringify({ ...directorySite, homepageUrl: "not a URL" }),
      ),
    ).toThrow("homepageUrl")
  })

  it("reports partial storage failure and keeps successful bookmarks available for safe retry", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    const sites = parseDirectoryJson(
      JSON.stringify({
        schemaVersion: "1",
        generatedAt: directorySite.updatedAt,
        sites: [
          directorySite,
          {
            ...directorySite,
            slug: "other",
            name: "Other",
            homepageUrl: "https://other.ai",
            consoleUrl: "https://console.other.ai",
            apiBaseUrl: "https://api.other.ai/v1",
          },
        ],
      }),
    )
    const originalSet = browser.storage.local.set.bind(browser.storage.local)
    vi.spyOn(browser.storage.local, "set").mockImplementation(async (items) => {
      if (JSON.stringify(items).includes("Other"))
        throw new Error("storage quota")
      return originalSet(items)
    })
    expect(await importDirectoryBookmarks(sites)).toMatchObject([
      { status: "saved" },
      { status: "failed" },
    ])
    expect(await bookmarkRepository.getAllBookmarks()).toMatchObject([
      { name: "Groq" },
    ])
  })
  it.each([
    "{",
    JSON.stringify({ accounts: [] }),
    JSON.stringify({ ...directorySite, apiKey: "secret" }),
    JSON.stringify({ ...directorySite, homepageUrl: "http://groq.com" }),
    JSON.stringify({
      ...directorySite,
      apiBaseUrl: "https://secret@api.groq.com/v1",
    }),
    JSON.stringify({
      ...directorySite,
      apiBaseUrl: "https://api.groq.com/v1?key=secret",
    }),
    JSON.stringify({
      ...directorySite,
      allApiHub: { ...directorySite.allApiHub, accessToken: "secret" },
    }),
    JSON.stringify({
      schemaVersion: "1",
      generatedAt: directorySite.updatedAt,
      sites: [directorySite, directorySite],
    }),
  ])("rejects malformed, secret-bearing or unsafe data", (json) => {
    expect(() => parseDirectoryJson(json)).toThrow()
  })

  it("writes only confirmed bookmarks and reports duplicate and partial failures", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    const sites = parseDirectoryJson(JSON.stringify(directorySite))
    expect(await importDirectoryBookmarks(sites)).toMatchObject([
      { status: "saved" },
    ])
    expect(await bookmarkRepository.getAllBookmarks()).toMatchObject([
      { name: "Groq", url: "https://groq.com" },
    ])
    expect(await importDirectoryBookmarks(sites)).toMatchObject([
      { status: "duplicate" },
    ])
    await updateDirectorySettings({ localOptIn: false })
    expect(await importDirectoryBookmarks(sites)).toMatchObject([
      { status: "blocked" },
    ])
  })

  it("prefills supported account sites with a distinct provenance, intact URL and no credentials", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    const [site] = parseDirectoryJson(
      JSON.stringify({
        ...directorySite,
        allApiHub: {
          siteType: "new-api",
          supportStatus: "full_account",
          defaultAuthType: "access_token",
        },
      }),
    )
    const prefill = await createDirectoryAccountPrefill(site!)
    expect(prefill).toEqual({
      source: "ai-api-directory",
      siteName: "Groq",
      siteUrl: "https://api.groq.com/openai/v1",
      siteType: "new-api",
      authType: "access_token",
    })
    expect(normalizeAddAccountPrefill(prefill)).toEqual(prefill)
    expect(isAddAccountPrefill(prefill)).toBe(true)
    expect(isSponsorAddAccountPrefill(prefill)).toBe(false)
    await expect(
      createDirectoryAccountPrefill(
        parseDirectoryJson(JSON.stringify(directorySite))[0]!,
      ),
    ).rejects.toThrow("bookmarkOnly")
  })

  it("fetches the public list directly only while the local and remote gates allow it", async () => {
    await updateDirectorySettings({
      baseUrl: "https://directory.ai",
      localOptIn: true,
    })
    vi.mocked(fetch).mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).endsWith("/flags")
              ? directoryFlags()
              : {
                  schemaVersion: "1",
                  generatedAt: directorySite.updatedAt,
                  sites: [directorySite],
                },
          ),
        ),
    )
    expect(await fetchDirectorySites()).toMatchObject([{ name: "Groq" }])
    await updateDirectorySettings({ localOptIn: false })
    await expect(fetchDirectorySites()).rejects.toThrow("directoryDisabled")
  })
  it("previews a single site or full export while retaining API path prefixes", () => {
    for (const value of [
      directorySite,
      {
        schemaVersion: "1",
        generatedAt: directorySite.updatedAt,
        sites: [directorySite],
      },
    ]) {
      const sites = parseDirectoryJson(JSON.stringify(value))
      expect(sites).toHaveLength(1)
      expect(sites[0]).toMatchObject({
        apiBaseUrl: "https://api.groq.com/openai/v1",
        allApiHub: { supportStatus: "bookmark_only" },
      })
    }
  })
})
