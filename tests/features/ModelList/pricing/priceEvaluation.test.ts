import { describe, expect, it } from "vitest"

import { createProfileSource } from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import type {
  CalculatedModelItem,
  ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import { getModelItemKey } from "~/features/ModelList/presentation/modelListItems"
import {
  calculateModelListPrices,
  rankModelListPrices,
} from "~/features/ModelList/pricing/priceEvaluation"
import { MODEL_UNAVAILABLE_PRICE_REASONS } from "~/services/modelList/pricingModel"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_QUOTE_STATUSES,
  QUOTA_ROUNDING_MODES,
} from "~/services/modelPricing/quotaPricing"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"

const options = {
  showRealPrice: false,
  priceComparisonWeights: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
}
function calculate(rawItems: ModelListItem[], groups?: string[]) {
  return calculateModelListPrices({
    ...options,
    rawItems,
    getGroupCandidates: () => groups,
  })
}

describe("model list price evaluation", () => {
  it("compares CNY prices using each catalog's reported conversion", () => {
    const items = calculate([
      buildModelListItemFixture("provider-rate", { a: 1 }),
      buildModelListItemFixture("account-rate", { a: 1 }),
    ])
    for (const item of items)
      item.calculatedPrice = {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: { input: 5, output: 25 },
      }
    items[0]!.model.price_metadata = {
      source: "provider-catalog",
      precision: "exact",
      usd_to_cny_rate: 6.7,
    }
    const result = rankModelListPrices({
      ...options,
      items: [items[1]!, items[0]!],
      showRealPrice: true,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result[0]!.source).toEqual(items[0]!.source)
    expect(result[0]!.isLowestPrice).toBe(true)
    expect(result[1]!.isLowestPrice).toBe(false)
  })
  it("keeps raw model identifiers distinct from expanded group offers", () => {
    const base = buildModelListItemFixture("one", { a: 1, b: 3 })
    const raw = {
      ...base,
      model: { ...base.model, model_name: 'model:group:"b"' },
    }
    const expanded = calculateModelListPrices({
      ...options,
      rawItems: [base, raw],
      getGroupCandidates: () => undefined,
      expandGroups: true,
    })
    const normal = calculate([raw])[0]!
    const groupOffer = expanded.find(
      (item) =>
        item.model.model_name === "model" && item.comparisonGroup === "b",
    )!
    expect(getModelItemKey(normal)).not.toBe(getModelItemKey(groupOffer))
    expect(new Set(expanded.map(getModelItemKey)).size).toBe(4)
  })

  it("keeps unpriced groups and sources without groups visible during expansion", () => {
    const unpriced = buildModelListItemFixture("unpriced", { a: 1 })
    const noGroups = buildModelListItemFixture("no-groups", {})
    noGroups.groupContext = {
      ...noGroups.groupContext,
      accessState: "not-applicable",
    }
    const expanded = calculateModelListPrices({
      ...options,
      rawItems: [unpriced, noGroups],
      getGroupCandidates: () => undefined,
      expandGroups: true,
    })
    expect(expanded.map((item) => item.comparisonGroup)).toEqual([
      "a",
      "b",
      undefined,
    ])
    expect(expanded[1]?.calculatedPrice).toMatchObject({
      kind: "unavailable",
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
    })
    expect(expanded[1]?.activeGroupContext.actionGroups).toEqual(["b"])
    expect(
      calculateModelListPrices({
        ...options,
        rawItems: [unpriced],
        getGroupCandidates: () => [],
        expandGroups: true,
      }),
    ).toHaveLength(1)
    expect(calculate([unpriced])).toHaveLength(1)
  })
  it("compares every included account group independently when expanded", () => {
    const items = calculateModelListPrices({
      ...options,
      rawItems: [
        buildModelListItemFixture("one", { a: 1, b: 3 }),
        buildModelListItemFixture("two", { a: 2, b: 4 }),
      ],
      getGroupCandidates: () => undefined,
      expandGroups: true,
    })
    const ranked = rankModelListPrices({
      ...options,
      items,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      compareAcrossSources: true,
    })
    expect(
      ranked.map((item) => [
        item.source.kind === "account" ? item.source.account.id : "profile",
        item.effectiveGroup,
        item.isLowestPrice,
      ]),
    ).toEqual([
      ["one", "a", true],
      ["two", "a", false],
      ["one", "b", false],
      ["two", "b", false],
    ])
    expect(
      calculateModelListPrices({
        ...options,
        rawItems: [buildModelListItemFixture("one", { a: 1, b: 3 })],
        getGroupCandidates: () => ["b"],
        expandGroups: true,
      }).map((item) => item.effectiveGroup),
    ).toEqual(["b"])
  })
  it("retains unavailable-price metadata when comparing a legacy model without a plan", () => {
    const item = buildModelListItemFixture("no-price", { a: 1 })
    item.model.price_metadata = {
      source: "none",
      precision: "unavailable",
      unavailable_reason: "official-price-missing",
    }
    const result = calculateModelListPrices({
      ...options,
      rawItems: [item],
      getGroupCandidates: () => ["a"],
      isPriceComparisonActive: true,
    })[0]!
    expect(result.calculatedPrice).toMatchObject({
      kind: "unavailable",
      isComparisonActive: true,
      reason: "official-price-missing",
    })
    expect(result.calculatedPrice.publishedPricing).toBeDefined()
    expect(result.calculatedPrice.quote).toBeUndefined()
  })
  it.each(["tokens", "metered"] as const)(
    "browses %s rates independently of scenario selection and quotation",
    (usageMode) => {
      const item = buildModelListItemFixture("published", {})
      item.groupContext = {
        ...item.groupContext,
        accessState: "not-applicable",
      }
      item.model.pricingPlan = {
        rates: {
          input: { amount: 2, currency: "USD", unit: "token", per: 1000000 },
        },
        rules: [
          {
            id: "quality",
            conditions: [
              { kind: "selection", axis: "videoQuality", value: "720p" },
            ],
            rates: {
              videoSeconds: {
                amount: 0.157,
                currency: "USD",
                unit: "second",
                per: 1,
              },
            },
          },
        ],
        usageMode,
        groupMultiplier: "included",
        source: { kind: "catalog" },
        issues: [],
      }
      const browse = calculateModelListPrices({
        ...options,
        rawItems: [item],
        getGroupCandidates: () => undefined,
        isPriceComparisonActive: false,
        pricingScenario: {
          purpose: "token-index",
          videoQuality: "1080p",
          usage: {},
        },
      })[0]!
      expect(browse.calculatedPrice.quote).toBeUndefined()
      expect(browse.calculatedPrice.publishedPricing?.schedule).toEqual([
        { id: "base", conditions: [], rates: item.model.pricingPlan.rates },
        ...item.model.pricingPlan.rules,
      ])
      expect(browse.calculatedPrice.publishedPricing?.source.kind).toBe(
        "catalog",
      )
    },
  )
  it.each(["pending", "included"] as const)(
    "applies %s group rates consistently while browsing",
    (groupMultiplier) => {
      const item = buildModelListItemFixture("group-price", { a: 2 })
      item.model.pricingPlan = {
        rates: {
          videoSeconds: {
            amount: 0.1,
            currency: "USD",
            per: 1,
            unit: "second",
          },
        },
        rules: [],
        groupMultiplier,
        source: { kind: "account" },
        issues: [],
      }
      const result = calculateModelListPrices({
        ...options,
        rawItems: [item],
        getGroupCandidates: () => ["a"],
        isPriceComparisonActive: false,
      })[0]!
      expect(
        result.calculatedPrice.publishedPricing?.schedule[0]?.rates.videoSeconds
          ?.amount,
      ).toBe(groupMultiplier === "pending" ? 0.2 : 0.1)
    },
  )
  it("browses legacy per-call input and output rates through the common published schedule", () => {
    const item = buildModelListItemFixture("split-call", { a: 2 })
    item.model.quota_type = 1
    item.model.model_price = { input: 3, output: 0 }
    const result = calculateModelListPrices({
      ...options,
      rawItems: [item],
      getGroupCandidates: () => ["a"],
      isPriceComparisonActive: false,
    })[0]!
    expect(result.calculatedPrice.publishedPricing?.schedule[0]?.rates).toEqual(
      {
        input: { amount: 0.012, currency: "USD", per: 1, unit: "request" },
        output: { amount: 0, currency: "USD", per: 1, unit: "request" },
      },
    )
    expect(result.calculatedPrice.quote).toBeUndefined()
  })
  it("keeps unquotable profile quota rows out of price minima", () => {
    const item = buildModelListItemFixture("quota-profile", {})
    item.source = createProfileSource({
      id: "profile",
      name: "Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example/v1",
      apiKey: "test",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })
    item.source.capabilities = {
      ...item.source.capabilities,
      supportsPricing: true,
    }
    item.groupContext = { ...item.groupContext, accessState: "not-applicable" }
    item.model.quotaPricing = {
      unit: {
        id: "token",
        label: "Token",
        displayScale: 1000000,
        displayLabel: "M Token",
      },
      rates: { input: { amount: 1, per: 1 } },
      adjustments: [],
      comparisonScope: QUOTA_COMPARISON_SCOPES.Source,
      rounding: QUOTA_ROUNDING_MODES.Floor,
      sourceUrl: "https://profile.example/pricing",
    }
    const result = rankModelListPrices({
      ...options,
      items: calculateModelListPrices({
        ...options,
        rawItems: [item],
        priceComparisonWeights: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        getGroupCandidates: () => undefined,
      }),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result[0]!.isPriceComparable).toBe(false)
    expect(result[0]!.isLowestPrice).toBe(false)
    expect(result[0]!.calculatedPrice.quotaQuote).toMatchObject({
      status: QUOTA_QUOTE_STATUSES.Unavailable,
    })
  })
  it.each(["reference", "source", "different-asset", "unit", "display-only"])(
    "limits cross-source quota minima to settled shared assets (%s)",
    (scope) => {
      const raw = [8, 2].map((amount, index) => {
        const item = buildModelListItemFixture(`quota-source-${index}`, {})
        if (scope === "display-only") {
          item.source = {
            ...item.source,
            capabilities: {
              ...item.source.capabilities,
              supportsPricing: false,
            },
          }
          item.model.price_metadata = {
            source: "provider-catalog",
            precision: "unavailable",
          }
        }
        item.groupContext = {
          ...item.groupContext,
          accessState: "not-applicable",
        }
        item.model.quotaPricing = {
          unit: {
            id: scope === "different-asset" ? `asset-${index}` : "same-asset",
            label: "Credit",
            displayLabel: "M Credit",
            displayScale: 1e6,
          },
          rates: { input: { amount, per: 1 }, output: { amount: 0, per: 1 } },
          adjustments:
            scope === "reference"
              ? [{ id: "tier", label: { en: "Tier" } }]
              : [],
          comparisonScope: scope === "source" ? "source" : "unit",
          rounding: QUOTA_ROUNDING_MODES.Floor,
          sourceUrl: "https://quota.example/pricing",
        }
        return item
      })
      const result = rankModelListPrices({
        ...options,
        items: calculate(raw),
        sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
        compareAcrossSources: true,
      })
      expect(result.filter((item) => item.isLowestPrice).length).toBe(
        scope === "unit" ? 1 : 0,
      )
      expect(result.every((item) => item.isPriceComparable)).toBe(
        scope !== "display-only",
      )
    },
  )
  it("sorts native quota consumption within its own asset and source without money conversion", () => {
    const raw = [6, 2, 0].map((amount, index) => {
      const item = buildModelListItemFixture(`quota-${index}`, {})
      if (item.source.kind === "account")
        item.source.account.id = "same-account"
      item.model.model_name = `model-${index}`
      item.groupContext = {
        ...item.groupContext,
        accessState: "not-applicable",
      }
      item.model.price_metadata = {
        source: "provider-catalog",
        precision: "unavailable",
      }
      item.model.quotaPricing = {
        unit: {
          id: "https://quota.example/credit",
          label: "Credit",
          displayLabel: "M Credit",
          displayScale: 1e6,
        },
        rates: { input: { amount, per: 1 }, output: { amount: 0, per: 1 } },
        adjustments: [{ id: "tier", label: { en: "Account tier" } }],
        comparisonScope: QUOTA_COMPARISON_SCOPES.Source,
        rounding: QUOTA_ROUNDING_MODES.Floor,
        sourceUrl: "https://quota.example/pricing",
      }
      return item
    })
    const items = calculateModelListPrices({
      ...options,
      rawItems: raw,
      priceComparisonWeights: {
        input: 1,
        output: 0,
        cacheRead: null,
        cacheWrite: null,
      },
      getGroupCandidates: () => undefined,
    })
    expect(items[0]?.calculatedPrice.quotaQuote).toMatchObject({
      status: QUOTA_QUOTE_STATUSES.Reference,
      baseAmount: 6_000_000,
      amount: null,
    })
    const ranked = rankModelListPrices({
      ...options,
      items,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(ranked.map((item) => item.model.model_name)).toEqual([
      "model-2",
      "model-1",
      "model-0",
    ])
    expect(
      ranked.every((item) => item.calculatedPrice.kind === "unavailable"),
    ).toBe(true)
    expect(ranked.every((item) => item.isPriceComparable)).toBe(true)
  })
  it.each([false, true])(
    "sorts finite secondary prices before missing ones in either input order (reverse: %s)",
    (reverse) => {
      const items = calculate([
        buildModelListItemFixture("missing-secondary", { a: 1 }),
        buildModelListItemFixture("finite-secondary", { a: 1 }),
      ])
      for (const [index, item] of items.entries()) {
        item.model = { ...item.model, quota_type: 1 }
        item.calculatedPrice = {
          kind: CALCULATED_PRICE_KINDS.PER_CALL,
          usdPerCall: { input: 1, output: index === 0 ? Number.NaN : 2 },
        }
      }
      const result = rankModelListPrices({
        ...options,
        items: reverse ? [...items].reverse() : items,
        sortMode: MODEL_LIST_SORT_MODES.PRICE_DESC,
        compareAcrossSources: true,
      })
      expect(result.map((item) => item.source)).toEqual([
        atIndex(items, 1).source,
        atIndex(items, 0).source,
      ])
      expect(result.map((item) => item.isLowestPrice)).toEqual([true, false])
    },
  )
  it("uses profile names to order equal legacy prices without account currency conversion", () => {
    const items = calculate([
      buildModelListItemFixture("zulu", { a: 1 }),
      buildModelListItemFixture("alpha", { a: 1 }),
    ])
    for (const [index, item] of items.entries()) {
      item.source = createProfileSource({
        id: `profile-${index}`,
        name: index === 0 ? "Zulu" : "Alpha",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://profile.example.invalid/v1",
        apiKey: "example-key",
        tagIds: [],
        notes: "",
        createdAt: 1,
        updatedAt: 1,
      })
      item.calculatedPrice = {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: { input: 1, output: 1 },
      }
    }
    const result = rankModelListPrices({
      ...options,
      items,
      showRealPrice: true,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result.map((item) => item.source)).toEqual([
      atIndex(items, 1).source,
      atIndex(items, 0).source,
    ])
    expect(result.every((item) => item.isLowestPrice)).toBe(true)
  })
  it("ranks legacy token prices using output and cache weights in the account currency", () => {
    const items = calculate([
      buildModelListItemFixture("cached", { a: 1 }),
      buildModelListItemFixture("uncached", { a: 1 }),
    ])
    atIndex(items, 0).calculatedPrice = {
      kind: CALCULATED_PRICE_KINDS.TOKEN,
      usdPerMillionTokens: {
        input: 10,
        output: 2,
        cacheRead: 1,
        cacheWrite: 1,
      },
    }
    atIndex(items, 1).calculatedPrice = {
      kind: CALCULATED_PRICE_KINDS.TOKEN,
      usdPerMillionTokens: {
        input: 1,
        output: 10,
        cacheRead: 4,
        cacheWrite: 4,
      },
    }
    const result = rankModelListPrices({
      ...options,
      items,
      showRealPrice: true,
      priceComparisonWeights: {
        input: 1,
        output: 1,
        cacheRead: 2,
        cacheWrite: 2,
      },
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result.map((item) => item.source)).toEqual(
      items.map((item) => item.source),
    )
    expect(result.map((item) => item.isLowestPrice)).toEqual([true, false])
  })
  it("orders legacy per-call prices by input then output and keeps missing prices last", () => {
    const items = calculate([
      buildModelListItemFixture("high-output", { a: 1 }),
      buildModelListItemFixture("low-output", { a: 1 }),
      buildModelListItemFixture("missing", { a: 1 }),
    ])
    for (const item of items) item.model = { ...item.model, quota_type: 1 }
    atIndex(items, 0).calculatedPrice = {
      kind: CALCULATED_PRICE_KINDS.PER_CALL,
      usdPerCall: { input: 1, output: 3 },
    }
    atIndex(items, 1).calculatedPrice = {
      kind: CALCULATED_PRICE_KINDS.PER_CALL,
      usdPerCall: { input: 1, output: 2 },
    }
    atIndex(items, 2).calculatedPrice = {
      kind: CALCULATED_PRICE_KINDS.PER_CALL,
      usdPerCall: { input: Number.NaN, output: Number.NaN },
    }
    const result = rankModelListPrices({
      ...options,
      items,
      showRealPrice: true,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result.map((item) => item.source)).toEqual([
      atIndex(items, 1).source,
      atIndex(items, 0).source,
      atIndex(items, 2).source,
    ])
    expect(result.map((item) => item.isLowestPrice)).toEqual([
      true,
      false,
      false,
    ])
    expect(result.map((item) => item.isPriceComparable)).toEqual([
      true,
      true,
      false,
    ])
  })
  it("compares finite legacy secondary prices even when the primary price is missing", () => {
    const items = calculate([
      buildModelListItemFixture("missing-output", { a: 1 }),
      buildModelListItemFixture("finite-output", { a: 1 }),
    ])
    for (const [index, item] of items.entries()) {
      item.model = { ...item.model, quota_type: 1 }
      item.calculatedPrice = {
        kind: CALCULATED_PRICE_KINDS.PER_CALL,
        usdPerCall: { input: Number.NaN, output: index === 0 ? Number.NaN : 2 },
      }
    }
    const result = rankModelListPrices({
      ...options,
      items,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_DESC,
      compareAcrossSources: true,
    })
    expect(result.map((item) => item.isPriceComparable)).toEqual([true, false])
    expect(atIndex(result, 0).source).toEqual(atIndex(items, 1).source)
  })
  it("breaks equal prices by source labels and preserves order for identical row keys", () => {
    const first = atIndex(
      calculate([buildModelListItemFixture("first", { a: 1 })]),
      0,
    )
    const second = atIndex(
      calculate([buildModelListItemFixture("second", { a: 1 })]),
      0,
    )
    if (first.source.kind === "account") first.source.account.name = "Zulu"
    if (second.source.kind === "account") second.source.account.name = "Alpha"
    const duplicate: CalculatedModelItem = {
      ...second,
      hasUniquelyOptimalGroup: true,
    }
    const result = rankModelListPrices({
      ...options,
      items: [first, second, duplicate],
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result.map((item) => item.source)).toEqual([
      second.source,
      duplicate.source,
      first.source,
    ])
    expect(result.map((item) => item.hasUniquelyOptimalGroup)).toEqual([
      undefined,
      true,
      undefined,
    ])
  })
  it("retains revealed unavailable rows without fabricating prices or actions", () => {
    const denied = buildModelListItemFixture("a", {}, [])
    const destructuredSource0 = calculate([denied], [])
    const [item] = [atIndex(destructuredSource0, 0)]
    expect(item.calculatedPrice.kind).toBe(CALCULATED_PRICE_KINDS.UNAVAILABLE)
    expect(item.activeGroupContext.actionGroups).toEqual([])
    expect(item.effectiveGroup).toBeUndefined()
  })
  it("selects a valid zero multiplier and limits action scope to the selected best group", () => {
    const item = atIndex(
      calculate([buildModelListItemFixture("a", { a: 1, b: 0 })]),
      0,
    )
    expect(item.effectiveGroup).toBe("b")
    expect(item.activeGroupContext.actionGroups).toEqual(["b"])
    expect(item.hasUniquelyOptimalGroup).toBe(true)
  })
  it("breaks tied group prices deterministically without claiming a unique optimum", () => {
    const item = atIndex(
      calculate([buildModelListItemFixture("a", { a: 1, b: 1 })], ["b", "a"]),
      0,
    )
    expect(item.effectiveGroup).toBe("a")
    expect(item.hasUniquelyOptimalGroup).toBe(false)
  })
  it("returns unavailable when active groups have no ratios", () => {
    const item = buildModelListItemFixture("a", { a: 1, b: 2 })
    const result = atIndex(calculate([{ ...item, groupRatios: {} }]), 0)
    expect(result.calculatedPrice).toMatchObject({
      kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
    })
    expect(result.effectiveGroup).toBeUndefined()
  })

  it("reports per-call billing when a per-call model has no usable group ratio", () => {
    const item = buildModelListItemFixture("a", { a: 1, b: 2 })
    const result = atIndex(
      calculate([
        {
          ...item,
          model: { ...item.model, quota_type: 1 },
          groupRatios: {},
        },
      ]),
      0,
    )
    expect(result.calculatedPrice).toMatchObject({
      kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
      billingMode: "per-call",
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
    })
    expect(result.effectiveGroup).toBeUndefined()
  })

  it("keeps a usable unpriced group visible without inventing a multiplier", () => {
    const item = atIndex(
      calculate([buildModelListItemFixture("a", {})], ["b"]),
      0,
    )
    expect(item.calculatedPrice.kind).toBe(CALCULATED_PRICE_KINDS.UNAVAILABLE)
    expect(item.activeGroupContext.actionGroups).toEqual(["b"])
  })
  it("marks tied complete minima and keeps unpriced rows last without mutating the input", () => {
    const items = calculate([
      buildModelListItemFixture("missing", {}),
      buildModelListItemFixture("costly", { a: 2 }),
      buildModelListItemFixture("first", { a: 1 }),
      buildModelListItemFixture("second", { a: 1 }),
    ])
    const before = structuredClone(items)
    const result = rankModelListPrices({
      ...options,
      items,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(
      result.map((i) =>
        i.source.kind === "account" ? i.source.account.id : "",
      ),
    ).toEqual(["first", "second", "costly", "missing"])
    expect(result.map((i) => i.isLowestPrice)).toEqual([
      true,
      true,
      false,
      false,
    ])
    expect(result.map((i) => i.isPriceComparable)).toEqual([
      true,
      true,
      true,
      false,
    ])
    expect(items).toEqual(before)
  })
})
