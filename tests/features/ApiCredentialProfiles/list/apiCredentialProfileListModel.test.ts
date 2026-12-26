import { describe, expect, it } from "vitest"

import { buildApiCredentialProfileListModel } from "~/features/ApiCredentialProfiles/list/apiCredentialProfileListModel"
import { PRODUCT_ANALYTICS_MODE_IDS } from "~/services/productAnalytics/contracts"
import type { Tag } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

function buildProfile(
  overrides: Partial<ApiCredentialProfile> = {},
): ApiCredentialProfile {
  return {
    id: "profile-1",
    name: "Primary credential",
    apiType: "openai",
    baseUrl: "https://gateway.example.invalid",
    apiKey: "sk-example",
    tagIds: [],
    notes: "",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

const tags: Tag[] = [
  { id: "team", name: "Platform Team", createdAt: 1, updatedAt: 1 },
  { id: "unused", name: "Unused Group", createdAt: 1, updatedAt: 1 },
]

describe("buildApiCredentialProfileListModel", () => {
  it("finds full and partial local key values without bypassing tags", () => {
    const input = {
      profiles: [
        buildProfile({ apiKey: "abc-hidden-xyz", tagIds: ["team"] }),
        buildProfile({ id: "other", apiKey: "abc-hidden-xyz" }),
        buildProfile({
          id: "similar",
          apiKey: "abc-change-xyz",
          tagIds: ["team"],
        }),
      ],
      tags,
      tagNameById: new Map<string, string>(),
      selectedTagIds: ["team"],
      apiTypeFilter: "",
      lastFilterMode: null,
    }
    const ids = (searchTerm: string) =>
      buildApiCredentialProfileListModel({
        ...input,
        searchTerm,
      }).filteredProfiles.map(({ id }) => id)
    expect(ids(" abc-hidden-xyz ")).toEqual(["profile-1"])
    expect(ids("HIDDEN")).toEqual(["profile-1"])
    expect(ids("change")).toEqual(["similar"])
  })

  it("normalizes case, whitespace, and full-width search text across profile fields", () => {
    const profile = buildProfile({
      name: "Production Gateway",
      notes: "Shared credential",
      tagIds: ["team"],
    })

    for (const searchTerm of [
      "  PRODUCTION   gateway ",
      "ｇａｔｅｗａｙ．ｅｘａｍｐｌｅ．ｉｎｖａｌｉｄ",
      "platform team",
      "shared credential",
    ]) {
      const model = buildApiCredentialProfileListModel({
        profiles: [profile],
        tags,
        tagNameById: new Map([["team", "Platform Team"]]),
        searchTerm,
        apiTypeFilter: "",
        selectedTagIds: [],
        lastFilterMode: null,
      })

      expect(model.filteredProfiles.map(({ id }) => id)).toEqual([profile.id])
    }
  })

  it("matches search text against the recorded source URL", () => {
    const profile = buildProfile({
      sourceUrl: "https://forum.example.com/t/42?p=3#reply",
    })
    const other = buildProfile({ id: "other" })

    for (const searchTerm of ["forum.example.com", "t/42", "REPLY"]) {
      const model = buildApiCredentialProfileListModel({
        profiles: [profile, other],
        tags,
        tagNameById: new Map(),
        searchTerm,
        apiTypeFilter: "",
        selectedTagIds: [],
        lastFilterMode: null,
      })

      expect(model.filteredProfiles.map(({ id }) => id)).toEqual([profile.id])
    }
  })

  it("combines query, API type, and any selected tag without changing profile order", () => {
    const first = buildProfile({
      id: "first",
      name: "First matching credential",
      apiType: "openai",
      tagIds: ["team"],
    })
    const second = buildProfile({
      id: "second",
      name: "Second matching credential",
      apiType: "openai",
      tagIds: ["secondary"],
    })
    const wrongType = buildProfile({
      id: "wrong-type",
      name: "Matching credential",
      apiType: "anthropic",
      tagIds: ["team"],
    })

    const model = buildApiCredentialProfileListModel({
      profiles: [first, second, wrongType],
      tags,
      tagNameById: new Map([["team", "Platform Team"]]),
      searchTerm: "matching credential",
      apiTypeFilter: " openai ",
      selectedTagIds: ["team", "secondary"],
      lastFilterMode: PRODUCT_ANALYTICS_MODE_IDS.GroupFilter,
    })

    expect(model.filteredProfiles.map(({ id }) => id)).toEqual([
      first.id,
      second.id,
    ])
  })

  it("builds tag options with profile counts while preserving configured order", () => {
    const model = buildApiCredentialProfileListModel({
      profiles: [
        buildProfile({ id: "first", tagIds: ["team", "team", ""] }),
        buildProfile({ id: "second", tagIds: ["team"] }),
      ],
      tags,
      tagNameById: new Map([["team", "Platform Team"]]),
      searchTerm: "",
      apiTypeFilter: "",
      selectedTagIds: [],
      lastFilterMode: null,
    })

    expect(model.tagFilterOptions).toEqual([
      { value: "team", label: "Platform Team", count: 3 },
      { value: "unused", label: "Unused Group", count: 0 },
    ])
  })

  it("reports active filter count and preserves the latest filter mode", () => {
    const model = buildApiCredentialProfileListModel({
      profiles: [],
      tags: [],
      tagNameById: new Map(),
      searchTerm: " query ",
      apiTypeFilter: " openai ",
      selectedTagIds: ["team"],
      lastFilterMode: PRODUCT_ANALYTICS_MODE_IDS.GroupFilter,
    })

    expect(model.activeFilterCount).toBe(3)
    expect(model.analyticsMode).toBe(PRODUCT_ANALYTICS_MODE_IDS.GroupFilter)
  })

  it("derives a stable fallback mode only when filters are active", () => {
    const baseInput = {
      profiles: [],
      tags: [],
      tagNameById: new Map<string, string>(),
      apiTypeFilter: "",
      selectedTagIds: [] as string[],
      lastFilterMode: null,
    }

    expect(
      buildApiCredentialProfileListModel({
        ...baseInput,
        searchTerm: "query",
      }).analyticsMode,
    ).toBe(PRODUCT_ANALYTICS_MODE_IDS.SearchFilter)
    expect(
      buildApiCredentialProfileListModel({
        ...baseInput,
        apiTypeFilter: "openai",
        searchTerm: "",
      }).analyticsMode,
    ).toBe(PRODUCT_ANALYTICS_MODE_IDS.ProviderFilter)
    expect(
      buildApiCredentialProfileListModel({
        ...baseInput,
        selectedTagIds: ["team"],
        searchTerm: "",
      }).analyticsMode,
    ).toBe(PRODUCT_ANALYTICS_MODE_IDS.GroupFilter)
    expect(
      buildApiCredentialProfileListModel({
        ...baseInput,
        searchTerm: "",
      }).analyticsMode,
    ).toBeNull()
  })
})
