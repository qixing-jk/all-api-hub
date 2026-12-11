import { describe, expect, it } from "vitest"

import { ACCOUNT_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import {
  filterAccountSiteTypesByQuery,
  getAccountSiteTypeDisplayName,
  getAccountSiteTypeSearchTerms,
} from "~/features/AccountManagement/components/AccountDialog/form/siteTypeSelectorOptions"

const SITE_TYPE_OPTIONS = ACCOUNT_SITE_TYPES.filter(
  (siteType) => siteType !== SITE_TYPES.UNKNOWN,
)

describe("Account site type selector search", () => {
  it("uses the onboarding display name and its fallbacks", () => {
    expect(getAccountSiteTypeDisplayName(SITE_TYPES.NEW_API)).toBe("New API")
    expect(getAccountSiteTypeDisplayName(SITE_TYPES.ONE_API)).toBe("One API")
    expect(getAccountSiteTypeDisplayName(SITE_TYPES.UNKNOWN)).toBe("unknown")
  })

  it("keeps every option in the incoming order for an empty query", () => {
    expect(filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "")).toEqual(
      SITE_TYPE_OPTIONS,
    )
    expect(filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "   ")).toEqual(
      SITE_TYPE_OPTIONS,
    )
  })

  it("matches whole words instead of fuzzy letter sequences", () => {
    const results = filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "kimi")

    expect(results[0]).toBe(SITE_TYPES.KIMI)
    expect(results).toContain(SITE_TYPES.KIMI_GLOBAL)
    expect(results).not.toContain(SITE_TYPES.KRILL)
  })

  it("does not include hostname fragments that only contain a query mid-word", () => {
    const results = filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "api")

    expect(results).toContain(SITE_TYPES.ONE_API)
    expect(results).toContain(SITE_TYPES.NEW_API)
    expect(results).not.toContain(SITE_TYPES.RIGHT_CODE)
    expect(results).not.toContain(SITE_TYPES.REQUESTY)
    expect(results).not.toContain(SITE_TYPES.KIMI_GLOBAL)
  })

  it("treats separators and casing as equivalent", () => {
    const hyphenated = filterAccountSiteTypesByQuery(
      SITE_TYPE_OPTIONS,
      "one-api",
    )
    const spaced = filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "One API")

    expect(hyphenated[0]).toBe(SITE_TYPES.ONE_API)
    expect(spaced[0]).toBe(SITE_TYPES.ONE_API)
    expect(hyphenated).toEqual(spaced)
    expect(hyphenated).not.toContain(SITE_TYPES.NEO_API)
    expect(hyphenated).not.toContain(SITE_TYPES.XIAOEN)
  })

  it("matches compact spellings that omit separators", () => {
    expect(filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "oneapi")).toEqual([
      SITE_TYPES.ONE_API,
    ])
    expect(filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "newapi")).toEqual([
      SITE_TYPES.NEW_API,
    ])
  })

  it("matches compact spellings that split a camelCase name", () => {
    expect(
      filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "mid code"),
    ).toEqual([SITE_TYPES.MIDCODE])
    expect(
      filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "fox code"),
    ).toEqual([SITE_TYPES.FOXCODE])
  })

  it("does not match a compact spelling inside a word", () => {
    // `ewap` spans the internal space of `New API` but sits mid-word, so it
    // must not gain the compact exact/prefix fallback.
    expect(filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "ewap")).toEqual([])
  })

  it("finds a site by its hostname", () => {
    const results = filterAccountSiteTypesByQuery(
      SITE_TYPE_OPTIONS,
      "api.laozhang.ai",
    )

    expect(results[0]).toBe(SITE_TYPES.LAOZHANG)
    expect(results).not.toContain(SITE_TYPES.KRILL)
  })

  it("ranks exact and prefix matches above matches inside a word", () => {
    const results = filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "router")

    expect(results).toContain(SITE_TYPES.ROUTERPARK)
    expect(results).toContain(SITE_TYPES.ANYROUTER)
    expect(results.indexOf(SITE_TYPES.ROUTERPARK)).toBeLessThan(
      results.indexOf(SITE_TYPES.ANYROUTER),
    )
  })

  it("keeps detection-title terms searchable without regex syntax", () => {
    expect(
      filterAccountSiteTypesByQuery(SITE_TYPE_OPTIONS, "any router"),
    ).toContain(SITE_TYPES.ANYROUTER)

    const terms = getAccountSiteTypeSearchTerms(SITE_TYPES.ONE_API)
    expect(
      [terms.displayName, terms.id, ...terms.titleTerms].join(" "),
    ).toContain("one api")
    expect(JSON.stringify(terms)).not.toMatch(/\\\\b|\(\?:|\[-_ \]\?|\\\\s/)
  })
})
