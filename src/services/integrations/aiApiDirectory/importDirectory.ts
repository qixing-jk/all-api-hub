import {
  isAccountSiteType,
  isUnknownAccountSiteType,
} from "~/constants/siteType"
import { normalizeAddAccountPrefill } from "~/features/AccountManagement/sponsors/addAccountPrefill"
import {
  AI_API_DIRECTORY_ADD_ACCOUNT_PREFILL_SOURCE,
  type DirectoryAddAccountPrefill,
} from "~/features/AccountManagement/sponsors/types"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { bookmarkRepository } from "~/services/accounts/accountStorage/bookmarkRepository"

import {
  directoryExportSchema,
  directorySiteSchema,
  type DirectorySite,
} from "./contracts"
import { directoryEndpoint, fetchDirectoryJson } from "./publicUrl"
import { checkDirectoryGate, getDirectorySettings } from "./settings"

/** Parse a public export or one site without ever accepting a personal backup. */
export function parseDirectoryJson(json: string): DirectorySite[] {
  if (json.length > 2_000_000) throw new Error("directoryTooLarge")
  const value: unknown = JSON.parse(json)
  if (typeof value === "object" && value !== null && "sites" in value)
    return directoryExportSchema.parse(value).sites
  return [directorySiteSchema.parse(value)]
}

/** Fetch only the public directory after fresh remote/local admission. */
export async function fetchDirectorySites(): Promise<DirectorySite[]> {
  if (!(await checkDirectoryGate(true)).effectiveEnabled)
    throw new Error("directoryDisabled")
  const { baseUrl } = await getDirectorySettings()
  const data = await fetchDirectoryJson(directoryEndpoint(baseUrl, ""))
  return directoryExportSchema.parse(data).sites
}

/** Account management requires an explicit directory capability and a known adapter. */
function canPrefillDirectorySite(site: DirectorySite): boolean {
  return (
    site.allApiHub.supportStatus === "full_account" &&
    Boolean(site.apiBaseUrl) &&
    isAccountSiteType(site.allApiHub.siteType) &&
    !isUnknownAccountSiteType(site.allApiHub.siteType)
  )
}

/** Prepare a credential-free draft; this does not save or authenticate an account. */
export async function createDirectoryAccountPrefill(
  input: DirectorySite,
): Promise<DirectoryAddAccountPrefill> {
  const site = directorySiteSchema.parse(input)
  if (!canPrefillDirectorySite(site)) throw new Error("bookmarkOnly")
  if (!(await checkDirectoryGate(true)).effectiveEnabled)
    throw new Error("directoryDisabled")
  const prefill = normalizeAddAccountPrefill({
    source: AI_API_DIRECTORY_ADD_ACCOUNT_PREFILL_SOURCE,
    siteName: site.name,
    siteUrl: site.apiBaseUrl,
    siteType: site.allApiHub.siteType,
    authType: site.allApiHub.defaultAuthType,
  })
  if (prefill?.source !== AI_API_DIRECTORY_ADD_ACCOUNT_PREFILL_SOURCE)
    throw new Error("bookmarkOnly")
  return prefill
}

/** Compare all public endpoint origins without modifying an existing account. */
export async function previewDirectorySites(sites: DirectorySite[]) {
  const [bookmarks, accounts] = await Promise.all([
    bookmarkRepository.getAllBookmarks(),
    accountQueries.getAllAccountsOrThrow(),
  ])
  return sites.map((site) => {
    const origins = new Set(
      [site.homepageUrl, site.consoleUrl, site.apiBaseUrl]
        .filter(Boolean)
        .map((url) => new URL(url!).origin),
    )
    const matches = (url: string) => {
      try {
        return origins.has(new URL(url).origin)
      } catch {
        return false
      }
    }
    return {
      site,
      bookmarkId: bookmarks.find((bookmark) => matches(bookmark.url))?.id,
      hasAccount: accounts.some((account) => matches(account.site_url)),
      canPrefill: canPrefillDirectorySite(site),
    }
  })
}

export interface DirectoryImportResult {
  slug: string
  status: "saved" | "updated" | "duplicate" | "failed" | "blocked"
}

/** Save selected public bookmarks, retaining per-row outcomes and safe retry semantics. */
export async function importDirectoryBookmarks(
  sites: DirectorySite[],
  updateExisting = false,
): Promise<DirectoryImportResult[]> {
  const results: DirectoryImportResult[] = []
  for (const input of sites) {
    try {
      const site = directorySiteSchema.parse(input)
      if (!(await checkDirectoryGate(true)).effectiveEnabled) {
        results.push({ slug: site.slug, status: "blocked" })
        continue
      }
      const [preview] = await previewDirectorySites([site])
      if (!preview) throw new Error("directoryUnavailable")
      if (preview.bookmarkId || preview.hasAccount) {
        if (preview.bookmarkId && updateExisting) {
          const updated = await bookmarkRepository.updateBookmark(
            preview.bookmarkId,
            { name: site.name, url: site.homepageUrl },
          )
          results.push({
            slug: site.slug,
            status: updated ? "updated" : "failed",
          })
        } else results.push({ slug: site.slug, status: "duplicate" })
      } else {
        await bookmarkRepository.addBookmark({
          name: site.name,
          url: site.homepageUrl,
        })
        results.push({ slug: site.slug, status: "saved" })
      }
    } catch {
      results.push({ slug: input.slug, status: "failed" })
    }
  }
  return results
}
