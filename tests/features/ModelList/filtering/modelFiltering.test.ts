import { describe, expect, it } from "vitest"

import { MODEL_CAPABILITY_FILTER_VALUES } from "~/features/ModelList/filtering/modelCapabilityFilters"
import {
  createModelListFilterPipeline,
  projectModelListVendorFilter,
} from "~/features/ModelList/filtering/modelFiltering"
import { MODEL_GROUP_ACCESS_STATES } from "~/features/ModelList/groups/groupContext"
import type { ModelListItem } from "~/features/ModelList/presentation/modelListItems"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"

function item(accountId: string, name: string, vendor: string): ModelListItem {
  const result = buildModelListItemFixture(accountId, { a: 1 })
  return {
    ...result,
    model: { ...result.model, model_name: name },
    source: {
      ...result.source,
      capabilities: {
        ...result.source.capabilities,
        supportsAccountSummary: true,
      },
    },
    resolvedVendor: {
      state: "resolved",
      kind: "custom",
      key: `custom:${vendor}`,
      label: vendor,
      source: "publisher-evidence",
    },
  }
}
function pipeline(
  items: ModelListItem[],
  overrides: Partial<Parameters<typeof createModelListFilterPipeline>[0]> = {},
) {
  return createModelListFilterPipeline({
    items,
    filters: {
      searchTerm: "",
      selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
      selectedGroups: [],
      selectedModelCapabilities: [],
    },
    isAllAccounts: true,
    accountFilterAccountIds: ["a"],
    supportsModelCapabilityFilter: true,
    getGroupCandidates: (_item, groups) => (groups.length ? groups : undefined),
    ...overrides,
  })
}
describe("model list filtering scopes", () => {
  it("hides route-scoped catalog entries when authoritative account routes are empty", () => {
    const row = item("a", "unavailable-route-model", "provider")
    row.offerScopeKind = "route"
    row.groupContext = {
      ...row.groupContext,
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: [],
      usableGroups: [],
      priceableGroups: [],
    }

    const view = pipeline([row]).forVendor(MODEL_VENDOR_FILTER_VALUES.All)

    expect(view.getFilteredModels()).toEqual([])
    expect(view.getFilteredModels({ showUnavailableModels: true })).toEqual([
      row,
    ])
  })

  it("uses known plan billing even when legacy price fields are unavailable", () => {
    const row = item("a", "native-currency", "provider")
    row.model = {
      ...row.model,
      quota_type: 1,
      price_metadata: {
        source: "provider-catalog",
        precision: "unavailable",
        billing_mode_known: false,
      },
      pricingPlan: {
        rates: {},
        rules: [],
        issues: [],
        usageMode: "tokens",
        groupMultiplier: "included",
        source: { kind: "catalog" },
      },
    }
    const view = pipeline([row]).forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(
      view.getFilteredResultCount({
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      }),
    ).toBe(0)
    expect(
      view.getFilteredResultCount({
        selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      }),
    ).toBe(1)
  })

  it("filters and counts the selected group's billing mode", () => {
    const row = buildModelListItemFixture("a", { a: 1, b: 1 })
    const plan = {
      rates: {},
      rules: [],
      groupMultiplier: "included" as const,
      source: { kind: "account" as const },
      issues: [],
    }
    row.model = {
      ...row.model,
      quota_type: 1,
      publishedOffers: [
        {
          scope: { kind: "route", id: "a", label: "a" },
          pricingPlan: { ...plan, usageMode: "request" },
          billingType: 1,
          browsePriority: 0,
        },
        {
          scope: { kind: "route", id: "b", label: "b" },
          pricingPlan: { ...plan, usageMode: "tokens" },
          billingType: 0,
          browsePriority: 1,
        },
      ],
    }
    const view = pipeline([row]).forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(
      view.getFilteredResultCount({
        selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      }),
    ).toBe(1)
    expect(
      view.getFilteredResultCount({
        selectedGroups: ["b"],
        selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      }),
    ).toBe(1)
    expect(
      view.getFilteredResultCount({
        selectedGroups: ["b"],
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      }),
    ).toBe(0)
    expect(
      view.getFilteredResultCount({
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      }),
    ).toBe(1)
    const tokenOnly = {
      selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      showUnavailableModels: true,
    }
    const withNoUsableGroups = (
      accessState: typeof row.groupContext.accessState,
    ) => ({
      ...row,
      groupContext: {
        ...row.groupContext,
        accessState,
        usableGroups: [],
        priceableGroups: [],
      },
    })
    const inaccessible = pipeline([
      withNoUsableGroups("unknown"),
      withNoUsableGroups("known"),
    ]).forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(
      inaccessible.getFilteredResultCount({ showUnavailableModels: true }),
    ).toBe(2)
    expect(inaccessible.getFilteredResultCount(tokenOnly)).toBe(0)
    expect(
      inaccessible.getFilteredResultCount({
        ...tokenOnly,
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      }),
    ).toBe(0)
  })

  it("filters non-group offers by known billing while retaining unknown billing", () => {
    const offer = (
      name: string,
      billingType: 0 | 1,
      usageMode: "tokens" | "request" | "custom",
    ) => {
      const row = item("a", name, "provider")
      const plan = {
        rates: {},
        rules: [],
        groupMultiplier: "included" as const,
        source: { kind: "catalog" as const },
        issues: [],
        usageMode,
      }
      row.groupContext = {
        accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
        supportedGroups: ["channel"],
        usableGroups: [],
        priceableGroups: [],
      }
      row.model = {
        ...row.model,
        quota_type: billingType,
        ...(usageMode === "custom"
          ? {
              price_metadata: {
                source: "none" as const,
                precision: "unavailable" as const,
                billing_mode_known: false,
              },
            }
          : {}),
        pricingPlan: plan,
        publishedOffers: [
          {
            scope: { kind: "route" as const, id: "channel", label: "Channel" },
            pricingPlan: plan,
            billingType,
            browsePriority: 0,
          },
        ],
      }
      return row
    }
    const tokenOffer = offer("token-offer", 0, "tokens")
    const requestOffer = offer("request-offer", 1, "request")
    const unknownOffer = offer("unknown-offer", 0, "custom")
    const view = pipeline([tokenOffer, requestOffer, unknownOffer]).forVendor(
      MODEL_VENDOR_FILTER_VALUES.All,
    )

    expect(
      view
        .getFilteredModels({
          selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
        })
        .map((row) => row.model.model_name),
    ).toEqual(["token-offer", "unknown-offer"])
    expect(
      view
        .getFilteredModels({
          selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
        })
        .map((row) => row.model.model_name),
    ).toEqual(["request-offer", "unknown-offer"])
  })

  it("applies billing filters to non-group legacy rows without published offers", () => {
    const legacyRow = (name: string, quotaType: 0 | 1, billingKnown = true) => {
      const row = item("a", name, "provider")
      row.source.capabilities.supportsPricing = true
      row.groupContext = {
        accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
        supportedGroups: [],
        usableGroups: [],
        priceableGroups: [],
      }
      row.model = {
        ...row.model,
        quota_type: quotaType,
        pricingPlan: undefined,
        publishedOffers: [],
        price_metadata: {
          source: "provider-catalog",
          precision: "exact",
          billing_mode_known: billingKnown,
        },
      }
      return row
    }
    const view = pipeline([
      legacyRow("legacy-token", 0),
      legacyRow("legacy-request", 1),
      legacyRow("legacy-unknown", 0, false),
    ]).forVendor(MODEL_VENDOR_FILTER_VALUES.All)

    expect(
      view
        .getFilteredModels({
          selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
        })
        .map((row) => row.model.model_name),
    ).toEqual(["legacy-token", "legacy-unknown"])
    expect(
      view
        .getFilteredModels({
          selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
        })
        .map((row) => row.model.model_name),
    ).toEqual(["legacy-request", "legacy-unknown"])
  })

  it("hides denied account offers by default and restores them in visibility previews", () => {
    const denied = buildModelListItemFixture("a", { vip: 1 }, ["vip"])
    const allowed = buildModelListItemFixture("b", { a: 1 }, ["a"])
    const result = pipeline([denied, allowed], { accountFilterAccountIds: [] })
    const view = result.forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(view.getFilteredModels()).toEqual([allowed])
    expect(view.getFilteredResultCount()).toBe(1)
    expect(view.getFilteredModels({ showUnavailableModels: true })).toEqual([
      denied,
      allowed,
    ])
    expect(view.getFilteredResultCount({ showUnavailableModels: true })).toBe(2)
    expect(
      pipeline([denied, allowed], { accountFilterAccountIds: ["a"] })
        .forVendor(MODEL_VENDOR_FILTER_VALUES.All)
        .getFilteredModels(),
    ).toEqual([])
  })

  it("preserves unknown, non-group, missing-support and usable-but-unpriced rows", () => {
    const unknown = buildModelListItemFixture("a", {})
    unknown.groupContext = {
      ...unknown.groupContext,
      accessState: "unknown",
      usableGroups: [],
    }
    const nonGroup = buildModelListItemFixture("a", {})
    nonGroup.groupContext = {
      ...nonGroup.groupContext,
      accessState: "not-applicable",
      usableGroups: [],
    }
    const missingSupport = buildModelListItemFixture("a", {}, [])
    missingSupport.groupContext.supportedGroups = []
    const unpriced = buildModelListItemFixture("a", {}, ["a"])
    const items = [unknown, nonGroup, missingSupport, unpriced]
    expect(
      pipeline(items)
        .forVendor(MODEL_VENDOR_FILTER_VALUES.All)
        .getFilteredModels(),
    ).toEqual(items)
  })

  it("reveals denied rows explicitly without widening selected usable groups", () => {
    const denied = buildModelListItemFixture("a", { vip: 1 }, ["vip"])
    const usable = buildModelListItemFixture("a", { b: 1 }, ["b"])
    const result = pipeline([denied, usable]).forVendor(
      MODEL_VENDOR_FILTER_VALUES.All,
    )
    expect(
      result.getFilteredResultCount({
        showUnavailableModels: true,
        selectedGroups: ["a"],
      }),
    ).toBe(1)
    expect(
      result.getFilteredResultCount({
        showUnavailableModels: true,
        selectedGroups: [],
      }),
    ).toBe(2)
  })

  it("honors an explicitly empty group selection while retaining unknown rows", () => {
    const usable = buildModelListItemFixture("a", {}, ["a"])
    // Missing pricing does not exempt a known usable row from group selection.
    usable.source.capabilities.supportsPricing = false
    const unknown = buildModelListItemFixture("a", {}, [])
    unknown.groupContext.accessState = "unknown"
    const denied = buildModelListItemFixture("a", { vip: 1 }, ["vip"])
    const view = pipeline([usable, unknown, denied], {
      getGroupCandidates: () => [],
    }).forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(view.getFilteredModels()).toEqual([unknown])
    expect(view.getFilteredModels({ showUnavailableModels: true })).toEqual([
      unknown,
      denied,
    ])
  })

  it("keeps account summaries independent of account selection and the selected vendor", () => {
    const result = pipeline([
      item("a", "first", "one"),
      item("a", "second", "two"),
      item("b", "third", "one"),
    ])
    const view = result.forVendor("custom:one")
    expect([...result.accountSummaryCountsByAccountId]).toEqual([
      ["a", 2],
      ["b", 1],
    ])
    expect(view.getFilteredModels().map((i) => i.model.model_name)).toEqual([
      "first",
    ])
    const vendors = projectModelListVendorFilter(
      result.accountFilteredBaseRawModels,
      "custom:one",
    )
    expect(vendors.vendorCatalog.map((v) => [v.key, v.count])).toEqual([
      ["custom:one", 1],
      ["custom:two", 1],
    ])
  })
  it("computes capability coverage before capability filtering within the selected account and vendor scope", () => {
    const known = item("a", "known", "one")
    known.modelMetadata = {
      id: "known",
      name: "known",
      provider_id: "one",
      capabilities: { reasoning: true },
    }
    const result = pipeline(
      [known, item("a", "unknown", "one"), item("b", "excluded", "one")],
      {
        filters: {
          searchTerm: "",
          selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
          selectedGroups: [],
          selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.REASONING],
        },
      },
    ).forVendor("custom:one")
    expect(result.getFilteredResultCount()).toBe(1)
    expect(result.modelCapabilityMetadataCoverage).toEqual({
      matched: 1,
      total: 2,
      unmatched: 1,
    })
  })
  it("reconciles the vendor against each draft result without changing the current filter", () => {
    const result = pipeline([
      item("a", "first", "one"),
      item("a", "second", "two"),
    ]).forVendor("custom:one")
    expect(
      result
        .getFilteredModels({ searchTerm: "second" })
        .map((i) => i.model.model_name),
    ).toEqual(["second"])
    expect(result.getFilteredModels().map((i) => i.model.model_name)).toEqual([
      "first",
    ])
  })
  it("keeps catalog-only rows visible under billing and group filters", () => {
    const catalog = item("a", "catalog", "one")
    catalog.source.capabilities.supportsPricing = false
    catalog.groupContext = {
      ...catalog.groupContext,
      accessState: "unknown",
      usableGroups: [],
      priceableGroups: [],
    }
    const result = pipeline([catalog], {
      filters: {
        searchTerm: "",
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
        selectedGroups: ["absent"],
        selectedModelCapabilities: [],
      },
    }).forVendor(MODEL_VENDOR_FILTER_VALUES.All)
    expect(result.getFilteredResultCount()).toBe(1)
  })
})
