import { cloneDeep } from "lodash-es"
import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { loadModelCardSample } from "~/features/DevPanel/modelCardLoaders"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { projectModelListMetadata } from "~/features/ModelList/catalog/modelMetadataProjection"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { projectModelCard } from "~/features/ModelList/presentation/modelCardProjection"
import type {
  CalculatedModelItem,
  ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import { getModelItemKey } from "~/features/ModelList/presentation/modelListItems"
import { createPriceComparisonDisplayGroups } from "~/features/ModelList/presentation/priceComparisonDisplayGroups"
import { DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS } from "~/features/ModelList/pricing/priceComparison"
import {
  calculateModelListPrices,
  rankModelListPrices,
} from "~/features/ModelList/pricing/priceEvaluation"
import { createBatchVerifyModelItems } from "~/features/ModelList/verification/batchVerification"
import { getOffers } from "~/features/ModelList/workbench/workbenchPrice"
import { buildAIHubMixPricingResponse } from "~/services/apiAdapters/aihubmix/models/catalogMapping"
import { normalizeQulinkModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/qulinkModelPricing"
import { createOpenRouterCatalogPricingResponse } from "~/services/apiAdapters/openrouter/models/providerModelCatalog"
import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  MODEL_CATALOG_SCOPES,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_QUOTE_STATUSES,
  QUOTA_ROUNDING_MODES,
} from "~/services/modelPricing/quotaPricing"
import { createModelIdentityIndex } from "~/services/models/modelMetadata/modelIdentityIndex"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import type { CurrencyType } from "~/types"
import tieredPointsQuote from "~~/tests/services/apiAdapters/newApi/pricing/fixtures/qulink-tiered-points.json"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  buildModelListAccountFixture,
  buildModelListItemFixture,
} from "~~/tests/test-utils/modelListSource"

const options = {
  comparisonCurrency: CURRENCIES.USD,
  priceComparisonWeights: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
}
function calculate(rawItems: ModelListItem[], groups?: string[]) {
  return calculateModelListPrices({
    ...options,
    rawItems,
    getGroupCandidates: () => groups,
  })
}

function rankAcrossSources(
  rawItems: ModelListItem[],
  comparisonCurrency: CurrencyType,
  isPriceComparisonActive: boolean,
  priceComparisonWeights = DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
) {
  const params = { comparisonCurrency, priceComparisonWeights }
  return rankModelListPrices({
    ...params,
    items: calculateModelListPrices({
      ...params,
      rawItems,
      getGroupCandidates: () => undefined,
      isPriceComparisonActive,
    }),
    sortMode: isPriceComparisonActive
      ? MODEL_LIST_SORT_MODES.PRICE_ASC
      : MODEL_LIST_SORT_MODES.DEFAULT,
    compareAcrossSources: true,
  })
}

describe("model list price evaluation", () => {
  it("keeps automatic and pinned verification groups when browsing without an exchange rate", () => {
    const raw = buildModelListItemFixture("legacy", { a: 2, b: 1 })
    if (raw.source.kind === "account") raw.source.account.exchangeRate = 0
    for (const comparisonCurrency of ["USD", "CNY"] as const) {
      for (const pin of [undefined, "a"] as const) {
        const params = { ...options, comparisonCurrency }
        const items = calculateModelListPrices({
          ...params,
          rawItems: [raw],
          getGroupCandidates: () => (pin ? [pin] : undefined),
          isPriceComparisonActive: false,
        })
        const selected = pin ?? "b"
        expect(items[0]!.effectiveGroup).toBe(selected)
        expect(projectModelCard(items[0]!, {}).verification.groups).toEqual([
          selected,
        ])
        expect(createBatchVerifyModelItems(items)[0]!.enableGroups).toEqual([
          selected,
        ])
        const ranked = rankModelListPrices({
          ...params,
          items,
          sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
          compareAcrossSources: true,
        })
        expect(ranked[0]!.isPriceComparable).toBe(comparisonCurrency === "USD")
      }
    }
  })

  it("marks the same lowest fixed rate before and after enabling price sorting", () => {
    const rawItems = (
      [
        ["alpha", "USD", 1, 8],
        ["beta", "CNY", 3.5, 7],
        ["gamma", "USD", 2, 7],
      ] as const
    ).map(([id, currency, amount, exchangeRate]) => {
      const item = buildModelListItemFixture(id, { a: 1 }, ["a"])
      if (item.source.kind === "account")
        item.source.account.exchangeRate = exchangeRate
      item.model.publishedOffers = [
        {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Standard" },
          billingType: BILLING.PER_CALL,
          pricingPlan: {
            rates: { request: { amount, currency, unit: "request", per: 1 } },
            source: { kind: "catalog" },
            groupMultiplier: "included",
            usageMode: "request",
            issues: [],
            rules: [],
          },
        },
      ]
      return item
    })
    for (const comparisonCurrency of ["USD", "CNY"] as const) {
      for (const isPriceComparisonActive of [false, true]) {
        const params = { ...options, comparisonCurrency }
        const ranked = rankModelListPrices({
          ...params,
          items: calculateModelListPrices({
            ...params,
            rawItems,
            getGroupCandidates: () => undefined,
            isPriceComparisonActive,
          }),
          sortMode: isPriceComparisonActive
            ? MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST
            : MODEL_LIST_SORT_MODES.DEFAULT,
          compareAcrossSources: true,
        })
        expect(
          ranked.filter((row) => row.isLowestPrice).map((row) => row.source),
        ).toEqual([rawItems[1]!.source])
        expect(ranked.every((row) => row.isPriceComparable)).toBe(true)
        expect(ranked[0]!.source).toBe(
          rawItems[isPriceComparisonActive ? 1 : 0]!.source,
        )
      }
    }
  })

  it.each([false, true])(
    "keeps AIHubMix token ranking consistent across sort modes (website rules available: %s)",
    (available) => {
      const model = "qwen-flash"
      const alpha = buildModelListItemFixture("alpha", { a: 1 }, ["a"])
      const gamma = buildModelListItemFixture("gamma", { a: 2 }, ["a"])
      for (const item of [alpha, gamma]) {
        item.model.model_name = model
        if (item.source.kind === "account") item.source.account.exchangeRate = 7
      }
      const beta = prepareModelListSource({
        source: createAccountSource({
          ...buildModelListAccountFixture(SITE_TYPES.AIHUBMIX),
          exchangeRate: 7,
        }),
        pricing: buildAIHubMixPricingResponse({
          catalog: [{ model_id: model, pricing: { input: 0.02, output: 0.2 } }],
          userScopedModelIds: [model],
          websiteModels: available
            ? new Map([[model, { model, billing_config: "" }]])
            : new Map(),
        }),
      })
      const rawItems = projectModelListMetadata(
        [alpha, ...beta.items, gamma],
        createModelIdentityIndex([]),
      )
      for (const comparisonCurrency of ["USD", "CNY"] as const) {
        for (const isPriceComparisonActive of [false, true]) {
          const ranked = rankAcrossSources(
            rawItems,
            comparisonCurrency,
            isPriceComparisonActive,
          )
          expect(
            ranked.find((row) => row.source === beta.source)?.isPriceComparable,
          ).toBe(available)
          expect(
            ranked.filter((row) => row.isLowestPrice).map((row) => row.source),
          ).toEqual([available ? beta.source : alpha.source])
          expect(ranked[0]!.source).toBe(
            available && isPriceComparisonActive ? beta.source : alpha.source,
          )
        }
      }
    },
  )

  it.each([
    ["0.000003", false],
    ["0.000008", true],
  ] as const)(
    "uses the complete OpenRouter token quote for minima despite a missing request price (reasoning %s)",
    (reasoning, complete) => {
      const model = "perplexity/sonar-deep-research"
      const alpha = buildModelListItemFixture("alpha", { a: 2 }, ["a"])
      const gamma = buildModelListItemFixture("gamma", { a: 3 }, ["a"])
      for (const item of [alpha, gamma]) {
        item.model.model_name = model
        if (item.source.kind === "account") item.source.account.exchangeRate = 7
      }
      const beta = prepareModelListSource({
        source: createAccountSource({
          ...buildModelListAccountFixture(SITE_TYPES.OPENROUTER),
          exchangeRate: 7,
        }),
        pricing: createOpenRouterCatalogPricingResponse(
          [
            {
              id: model,
              pricing: {
                prompt: "0.000002",
                completion: "0.000008",
                internal_reasoning: reasoning,
                web_search: "0.005",
                request: "-1",
              },
            },
          ],
          MODEL_CATALOG_SCOPES.PERSONALIZED,
        ),
      })
      const rawItems = projectModelListMetadata(
        [alpha, ...beta.items, gamma],
        createModelIdentityIndex([]),
      )
      for (const currency of ["USD", "CNY"] as const) {
        for (const sorted of [false, true]) {
          const ranked = rankAcrossSources(rawItems, currency, sorted)
          const row = ranked.find((item) => item.source === beta.source)!
          expect(row.isPriceComparable).toBe(complete)
          expect(
            ranked
              .filter((item) => item.isLowestPrice)
              .map((item) => item.source),
          ).toEqual([complete ? beta.source : alpha.source])
          expect(ranked[0]!.source).toBe(
            sorted && complete ? beta.source : alpha.source,
          )
          if (sorted) {
            expect(row.calculatedPrice.quote?.status).toBe(
              complete ? "complete" : "partial",
            )
          } else {
            expect(row.calculatedPrice.quote).toBeUndefined()
            expect(
              row.calculatedPrice.publishedPricing?.schedule[0]?.rates.output,
            ).toBeDefined()
          }
        }
      }
    },
  )

  it("compares token rates in their own currencies only with a complete base and known conversion", () => {
    const legacy = buildModelListItemFixture("legacy", { a: 1 }, ["a"])
    const mixed = buildModelListItemFixture("mixed", { a: 2 }, ["a"])
    if (mixed.source.kind !== "account") throw new Error("Expected an account")
    mixed.source.account.exchangeRate = 7
    mixed.model.pricingPlan = {
      rates: {
        input: { amount: 0.0035, per: 1000, unit: "token", currency: "CNY" },
        output: { amount: 1, per: 1_000_000, unit: "token", currency: "USD" },
      },
      groupMultiplier: "pending",
      source: { kind: "catalog" },
      usageMode: "tokens",
      rules: [],
      issues: [],
    }
    const params = {
      ...options,
      priceComparisonWeights: { ...options.priceComparisonWeights, output: 1 },
    }
    const rank = () =>
      rankModelListPrices({
        ...params,
        items: calculateModelListPrices({
          ...params,
          rawItems: [legacy, mixed],
          getGroupCandidates: () => undefined,
        }),
        compareAcrossSources: true,
        sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      }).map((row) => [row.isPriceComparable, row.isLowestPrice])
    // The mixed group costs $1 input + $2 output, against $2 + $2.
    expect(rank()).toEqual([
      [true, false],
      [true, true],
    ])
    mixed.source.account.exchangeRate = 0
    expect(rank()).toEqual([
      [true, false],
      [false, false],
    ])
    mixed.source.account.exchangeRate = 7
    mixed.model.pricingPlan.requiresRuleMatch = true
    expect(rank()).toEqual([
      [true, false],
      [false, false],
    ])
  })

  it("keeps the verification route when a cheaper route has an independent fee warning", () => {
    const item = buildModelListItemFixture("routes", { a: 1, b: 1 })
    item.model.publishedOffers = ["a", "b"].map((id) => {
      const rate = {
        amount: id === "a" ? 2 : 1,
        currency: "USD",
        unit: "token",
        per: 1_000_000,
      } as const
      return {
        scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
        billingType: BILLING.TOKEN,
        pricingPlan: {
          rates: { input: rate, output: rate },
          groupMultiplier: "included",
          source: { kind: "catalog" },
          rules: [],
          issues:
            id === "a" ? [] : [{ code: "unknown-fees", meters: ["request"] }],
        },
      }
    })
    for (const pin of [undefined, "b"]) {
      const rows = calculate([item], pin ? [pin] : undefined)
      const expected = [pin ?? "a"]
      expect(projectModelCard(rows[0]!, {}).verification.groups).toEqual(
        expected,
      )
      expect(createBatchVerifyModelItems(rows)[0]!.enableGroups).toEqual(
        expected,
      )
    }
  })

  it("blocks diagnostics for charged meters and unadjusted group rates when browsing", () => {
    const item = buildModelListItemFixture("catalog", { a: 2 }, ["a"])
    const rate = {
      amount: 1,
      per: 1_000_000,
      unit: "token",
      currency: "USD",
    } as const
    const plan: PricingPlan = {
      rates: { input: rate, output: rate, cacheRead: rate },
      groupMultiplier: "included",
      source: { kind: "catalog" },
      rules: [],
      issues: [{ code: "unsupported-rule", meters: ["cacheRead"] }],
    }
    item.model.pricingPlan = plan
    const comparable = (cacheRead = 0) =>
      rankAcrossSources([item], "USD", false, {
        ...options.priceComparisonWeights,
        cacheRead,
      })[0]!.isPriceComparable
    expect(comparable()).toBe(true)
    expect(comparable(1)).toBe(false)
    plan.groupMultiplier = "pending"
    expect(comparable()).toBe(false)
    plan.groupMultiplier = "included"
    plan.issues = [{ code: "unknown-fees", meters: ["request"] }]
    item.model.quota_type = 1
    plan.rates = {
      request: { amount: 1, per: 1, unit: "request", currency: "USD" },
    }
    expect(comparable()).toBe(false)
    plan.issues = []
    expect(comparable()).toBe(true)
  })

  it("compares native usage without admitting descriptive or incomplete catalog prices", () => {
    const items = calculate([
      ...loadModelCardSample("dahl").items,
      ...loadModelCardSample("emrank").items,
      ...loadModelCardSample("xiaoen").items,
      ...loadModelCardSample("novita").items.slice(1),
    ])
    const ranked = rankModelListPrices({
      ...options,
      items,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(
      ranked
        .filter((row) => row.isPriceComparable)
        .map((row) => row.model.model_name)
        .sort(),
    ).toEqual(["dahl-model", "example/embedding"])
    expect(ranked.some((row) => row.isLowestPrice)).toBe(false)
    expect(items[0]?.calculatedPrice.quotaQuote).toMatchObject({
      status: "complete",
      amount: 1000000,
    })
    expect(items[1]?.calculatedPrice.quotaQuote).toMatchObject({
      status: "reference",
      baseAmount: 3000000,
      amount: null,
      missingAdjustments: ["account-level", "rpm"],
    })
  })
  it("exposes both Qulink context tiers without using either tier for model comparisons", () => {
    const [catalogModel] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [{ ...tieredPointsQuote, provider_id: "P62018", quote_id: "q1" }],
    }).data
    const raw = buildModelListItemFixture("tiered-points", {})
    raw.groupContext = { ...raw.groupContext, accessState: "not-applicable" }
    raw.model = { ...raw.model, ...catalogModel! }

    const [item] = calculate([raw])
    const [ranked] = rankModelListPrices({
      ...options,
      items: [item!],
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })

    expect(ranked?.model.quotaPricing).toBeUndefined()
    expect(ranked?.calculatedPrice.quotaQuote).toBeUndefined()
    expect(
      ranked?.readOfferPrices?.(
        ranked.referenceOfferIds ?? [],
        OFFER_SCOPE.REFERENCE,
      ),
    ).toMatchObject([
      {
        offer: { scope: { label: "P62018 · 输入上下文 ≤ 272,000 Token" } },
        publishedUnitPrices: [{ amount: 3133.44 }, { amount: 15667.2 }],
      },
      {
        offer: { scope: { label: "P62018 · 输入上下文 > 272,000 Token" } },
        publishedUnitPrices: [{ amount: 6266.88 }, { amount: 23500.8 }],
      },
    ])
    expect(ranked?.isPriceComparable).toBe(false)
    expect(ranked?.isLowestPrice).toBe(false)
  })

  it("keeps published search rates in the search-unit group", () => {
    const raw = buildModelListItemFixture("native-search", {})
    raw.model.publishedUnitPrices = [
      {
        asset: { kind: "currency", code: "USD" },
        meter: "search",
        unit: "search",
        amount: 2,
        per: 1,
      },
    ]

    const [item] = calculate([raw])

    expect(createPriceComparisonDisplayGroups([item!])[0]?.publishedUnit).toBe(
      "search",
    )
  })

  it("keeps published unit rates browsable without making an empty money plan a token quote", () => {
    const raw = buildModelListItemFixture("native-image", { a: 1 })
    raw.model.publishedUnitPrices = [
      {
        asset: {
          kind: "quota",
          id: "points",
          label: "Points",
          displayScale: 1,
          displayLabel: "points",
        },
        meter: "image",
        unit: "image",
        amount: 12,
        per: 1,
      },
    ]
    raw.model.pricingPlan = {
      rates: {},
      rules: [],
      source: { kind: "account" },
      groupMultiplier: "included",
      issues: [],
    }

    const [row] = calculateModelListPrices({
      ...options,
      rawItems: [raw],
      getGroupCandidates: () => ["a"],
      isPriceComparisonActive: true,
    })
    expect(row?.model.publishedUnitPrices).toEqual(
      raw.model.publishedUnitPrices,
    )
    expect(row?.calculatedPrice).toMatchObject({
      kind: "unavailable",
      isComparisonActive: true,
    })
    expect(row?.calculatedPrice.quote).toBeUndefined()
  })

  it("does not claim a current route when unpriced actions can use either route", () => {
    const raw = buildModelListItemFixture("unpriced-routes", {})
    raw.model.publishedOffers = ["a", "b"].map((id) => ({
      scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
      billingType: BILLING.TOKEN,
    }))
    const [automatic] = calculate([raw])
    expect(automatic?.effectiveOffer).toBeUndefined()
    expect(automatic?.activeGroupContext.actionGroups).toEqual(["a", "b"])
    const [pinned] = calculate([raw], ["b"])
    expect(pinned?.effectiveOffer?.scope).toMatchObject({
      kind: OFFER_SCOPE.ROUTE,
      id: "b",
    })
    expect(pinned?.activeGroupContext.actionGroups).toEqual(["b"])
  })

  it("groups unpriced routes by the eligible billing mode after filtering", () => {
    const raw = buildModelListItemFixture("unpriced-request-routes", {})
    raw.model.price_metadata = {
      source: "none",
      precision: "unavailable",
      unavailable_reason: "pricing-source-unavailable",
    }
    raw.model.publishedOffers = ["a", "b"].map((id) => ({
      scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
      billingType: BILLING.PER_CALL,
    }))
    const [row] = calculate([raw], ["a", "b"])
    expect(row?.effectiveOffer).toBeUndefined()
    expect(row?.calculatedPrice).toMatchObject({
      kind: "unavailable",
      billingMode: "per-call",
    })
    expect(row?.model.quota_type).toBe(1)
    expect(row?.model.price_metadata).toEqual(raw.model.price_metadata)
    expect(row?.calculatedPrice).toMatchObject({
      reason: "pricing-source-unavailable",
    })
    const [pinned] = calculate([raw], ["b"])
    expect(pinned?.effectiveGroup).toBe("b")
    expect(pinned?.model.price_metadata?.unavailable_reason).toBe(
      "pricing-source-unavailable",
    )
    expect(pinned?.calculatedPrice).toMatchObject({
      reason: "pricing-source-unavailable",
    })
  })

  it("omits the default tariff when every eligible native route is unpriced", () => {
    const raw = buildModelListItemFixture("excluded-default-route", {})
    const defaultPlan: PricingPlan = {
      usageMode: "tokens",
      rates: {
        input: { amount: 5, currency: "USD", unit: "token", per: 1_000_000 },
      },
      rules: [],
      groupMultiplier: "included",
      source: { kind: "catalog" },
      issues: [],
    }
    raw.model.pricingPlan = defaultPlan
    raw.model.publishedOffers = [
      {
        scope: {
          kind: OFFER_SCOPE.ROUTE,
          id: "excluded",
          label: "Excluded default",
        },
        pricingPlan: defaultPlan,
        billingType: BILLING.TOKEN,
      },
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "a" },
        billingType: BILLING.TOKEN,
      },
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "b", label: "b" },
        billingType: BILLING.TOKEN,
      },
    ]
    const [row] = calculate([raw], ["a", "b"])
    expect(row?.model.pricingPlan).toBeUndefined()
    expect(row?.activeGroupContext.actionGroups).toEqual(["a", "b"])
    expect(row?.calculatedPrice).toMatchObject({
      kind: "unavailable",
      reason: "official-price-missing",
    })
  })

  it("does not give mixed unpriced routes a single comparison billing unit", () => {
    const raw = buildModelListItemFixture("mixed-unpriced-routes", {})
    raw.model.publishedOffers = [0, 1].map((billingType) => ({
      scope: {
        kind: OFFER_SCOPE.ROUTE,
        id: billingType === 0 ? "a" : "b",
        label: String(billingType),
      },
      billingType:
        billingType === BILLING.TOKEN ? BILLING.TOKEN : BILLING.PER_CALL,
    }))
    const rows = rankModelListPrices({
      ...options,
      items: calculate([raw]),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      compareAcrossSources: true,
    })
    expect(rows[0]?.effectiveOffer).toBeUndefined()
    expect(createPriceComparisonDisplayGroups(rows)[0]?.unit).toBe("unresolved")
  })

  it("keeps explicitly denied catalog prices out of the ranking", () => {
    const denied = buildModelListItemFixture("denied", { a: 0.5 })
    denied.model.availability = { available: false }
    const result = rankModelListPrices({
      ...options,
      items: calculate([
        denied,
        buildModelListItemFixture("eligible", { a: 1 }),
        buildModelListItemFixture("other", { a: 2 }),
      ]),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(
      result.map(({ isLowestPrice, isPriceComparable }) => [
        isLowestPrice,
        isPriceComparable,
      ]),
    ).toEqual([
      [true, true],
      [false, true],
      [false, false],
    ])
    expect(result[2]?.model.availability?.available).toBe(false)
  })

  it("accounts for eligible hidden billing units when marking collapsed minima", () => {
    const mixed = buildModelListItemFixture("mixed", { a: 1, b: 1 })
    const offer = (
      group: string,
      unit: "token" | "request",
      amount: number,
    ) => ({
      scope: { kind: OFFER_SCOPE.ROUTE, id: group, label: group },
      billingType: unit === "request" ? BILLING.PER_CALL : BILLING.TOKEN,
      browsePriority: unit === "request" ? 1 : 0,
      pricingPlan: {
        usageMode: unit === "request" ? "request" : "tokens",
        rates:
          unit === "request"
            ? { request: { amount, currency: "USD", unit, per: 1 } }
            : { input: { amount, currency: "USD", unit, per: 1_000_000 } },
        source: { kind: "catalog" },
        groupMultiplier: "included",
        rules: [],
        issues: [],
      } satisfies PricingPlan,
    })
    mixed.model.publishedOffers = [
      offer("a", "token", 5),
      offer("b", "request", 0.1),
    ]
    const requestAccounts = [0.3, 0.4].map((amount) => {
      const item = buildModelListItemFixture(String(amount), { a: 1 })
      item.model.publishedOffers = [offer("a", "request", amount)]
      return item
    })
    const rank = (pin?: string, expandGroups = false) =>
      rankModelListPrices({
        ...options,
        items: calculateModelListPrices({
          ...options,
          rawItems: [mixed, ...requestAccounts],
          getGroupCandidates: (item) =>
            item === mixed && pin ? [pin] : ["a", "b"],
          isPriceComparisonActive: true,
          expandGroups,
        }),
        sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
        compareAcrossSources: true,
      })
    const lowest = (items: CalculatedModelItem[]) =>
      items
        .filter(({ isLowestPrice }) => isLowestPrice)
        .map(({ calculatedPrice }) => calculatedPrice.quote?.amount)
    expect(
      rank().find(({ calculatedPrice }) => calculatedPrice.quote?.amount === 5)
        ?.effectiveGroup,
    ).toBe("a")
    expect(lowest(rank())).toEqual([])
    expect(lowest(rank("a"))).toEqual([0.3])
    expect(lowest(rank(undefined, true))).toEqual([0.1])
  })

  it("counts a hidden per-call minimum when the visible token quote is partial", () => {
    const mixed = buildModelListItemFixture("mixed", { a: 1, b: 1 })
    const base = {
      source: { kind: "catalog" },
      groupMultiplier: "included",
      rules: [],
      issues: [],
    } satisfies Partial<PricingPlan>
    const token = { currency: "USD", unit: "token", per: 1_000_000 } as const
    mixed.model.publishedOffers = [
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Tokens" },
        billingType: BILLING.TOKEN,
        pricingPlan: {
          ...base,
          usageMode: "tokens",
          rates: {
            input: { ...token, amount: 2 },
            output: {
              ...token,
              amount: 8,
              unverifiedReason: "output-token-mix",
            },
          },
        },
      },
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "b", label: "Call" },
        billingType: BILLING.PER_CALL,
        pricingPlan: {
          ...base,
          usageMode: "request",
          rates: {
            request: { amount: 0.1, currency: "USD", unit: "request", per: 1 },
          },
        },
      },
    ]
    const calls = [0.3, 0.4].map((amount) => {
      const item = buildModelListItemFixture(String(amount), { a: 1 }, ["a"])
      item.model.quota_type = 1
      item.model.model_price = amount
      return item
    })
    const rawItems = [mixed, ...calls]
    const params = {
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    }
    const rank = (mode: "browse" | "pin" | "sort" | "expand") =>
      rankModelListPrices({
        ...params,
        items: calculateModelListPrices({
          ...params,
          rawItems,
          getGroupCandidates: (item) =>
            item === mixed && mode === "pin" ? ["a"] : undefined,
          expandGroups: mode === "expand",
          isPriceComparisonActive: mode === "sort",
        }),
        sortMode:
          mode === "sort"
            ? MODEL_LIST_SORT_MODES.PRICE_ASC
            : MODEL_LIST_SORT_MODES.DEFAULT,
        compareAcrossSources: true,
      })
    const winners = (rows: CalculatedModelItem[]) =>
      rows
        .filter((row) => row.isLowestPrice)
        .map((row) => [row.source.value, row.effectiveGroup])
    const browsing = rank("browse")
    expect(browsing[0]).toMatchObject({
      effectiveGroup: "a",
      isPriceComparable: false,
    })
    expect(winners(browsing)).toEqual([])
    expect(winners(rank("pin"))).toEqual([[calls[0]!.source.value, "a"]])
    expect(winners(rank("sort"))).toEqual([[mixed.source.value, "b"]])
    expect(winners(rank("expand"))).toEqual([[mixed.source.value, "b"]])

    mixed.model.availability = { available: false }
    expect(winners(rank("browse"))).toEqual([[calls[0]!.source.value, "a"]])
  })

  it("checks hidden alternatives by complete quote even when their cheapest published rate is partial", () => {
    const mixed = buildModelListItemFixture("mixed", { a: 1, b: 1, c: 1 })
    const groups = ["a", "b", "c"]
    mixed.model.enable_groups = groups
    mixed.groupContext = {
      ...mixed.groupContext,
      supportedGroups: groups,
      usableGroups: groups,
      priceableGroups: groups,
    }
    mixed.model.publishedOffers = [
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Call" },
        billingType: BILLING.PER_CALL,
        pricingPlan: {
          rates: {
            request: { amount: 1, currency: "USD", unit: "request", per: 1 },
          },
          usageMode: "request",
          groupMultiplier: "included",
          rules: [],
          issues: [],
          source: { kind: "catalog" },
        },
      },
      ...["b", "c"].map((id) => {
        const rate = {
          amount: id === "b" ? 0.1 : 0.5,
          currency: "USD",
          unit: "token",
          per: 1_000_000,
        } as const
        return {
          scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
          billingType: BILLING.TOKEN,
          pricingPlan: {
            rates: {
              input: rate,
              output:
                id === "b"
                  ? { ...rate, unverifiedReason: "output-token-mix" }
                  : rate,
            },
            usageMode: "tokens",
            groupMultiplier: "included",
            rules: [],
            issues: [],
            source: { kind: "catalog" },
          },
        } satisfies PublishedModelOffer
      }),
    ]
    const other = buildModelListItemFixture("other", { a: 1 }, ["a"])
    const last = buildModelListItemFixture("last", { a: 2 }, ["a"])
    for (const sorted of [false, true]) {
      const rows = rankAcrossSources([mixed, other, last], "USD", sorted)
      expect(
        rows.find((row) => row.source === mixed.source)?.effectiveGroup,
      ).toBe("a")
      expect(rows.some((row) => row.isLowestPrice)).toBe(false)
    }
    mixed.groupContext.priceableGroups = ["a", "b"]
    for (const sorted of [false, true]) {
      const rows = rankAcrossSources([mixed, other, last], "USD", sorted)
      expect(
        rows.filter((row) => row.isLowestPrice).map((row) => row.source),
      ).toEqual([other.source])
    }
  })

  it.each([true, false])(
    "compares compatible routes across native billing families (preferred route quotable: %s)",
    (hasImageSize) => {
      const item = buildModelListItemFixture("routes", { a: 1, b: 1 })
      const imageRate = (amount: number) =>
        ({
          image: { amount, currency: "CNY", unit: "image", per: 1 },
        }) as const
      const basePlan = {
        usageMode: "image",
        source: { kind: "catalog" },
        groupMultiplier: "included",
        issues: [],
      } satisfies Partial<PricingPlan>
      item.model.publishedOffers = [
        {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "a",
            label: "Resolution route",
          },
          billingType: BILLING.PER_CALL,
          browsePriority: 0,
          pricingPlan: {
            ...basePlan,
            rates: {},
            requiresRuleMatch: true,
            rules: [
              {
                id: "2k",
                conditions: [
                  { kind: "selection", axis: "imageSize", value: "2k" },
                ],
                rates: imageRate(0.8),
              },
            ],
          },
        },
        {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "b",
            label: "Image count route",
          },
          billingType: BILLING.PER_CALL,
          browsePriority: 1,
          pricingPlan: { ...basePlan, rates: imageRate(0.4), rules: [] },
        },
      ]
      expect(calculate([item])[0]?.effectiveGroup).toBe("a")
      const [compared] = calculateModelListPrices({
        ...options,
        comparisonCurrency: CURRENCIES.CNY,
        rawItems: [item],
        getGroupCandidates: () => undefined,
        pricingScenario: {
          purpose: "token-index",
          imageSize: hasImageSize ? "2k" : undefined,
          usage: { image: 1 },
        },
      })
      expect(compared).toMatchObject({
        effectiveGroup: "b",
        activeGroupContext: { actionGroups: ["b"] },
        hasUniquelyOptimalGroup: hasImageSize,
        calculatedPrice: { quote: { status: "complete", amount: 0.4 } },
      })
    },
  )

  it("compares CNY prices using each catalog's reported conversion", () => {
    const items = [
      buildModelListItemFixture("provider-rate", { a: 1 }),
      buildModelListItemFixture("account-rate", { a: 1 }),
    ]
    for (const item of items) {
      if (item.source.kind === "account") item.source.account.exchangeRate = 7.2
      item.model.token_price_usd_per_million = { input: 5, output: 25 }
    }
    items[0]!.model.price_metadata = {
      source: "provider-catalog",
      precision: "exact",
      usd_to_cny_rate: 6.7,
    }
    for (const sorted of [false, true]) {
      const result = rankAcrossSources([items[1]!, items[0]!], "CNY", sorted)
      expect(result[0]!.source).toBe(items[sorted ? 0 : 1]!.source)
      expect(
        result.filter((row) => row.isLowestPrice).map((row) => row.source),
      ).toEqual([items[0]!.source])
    }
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
  it("keeps unavailable flat prices unranked while browsing a single source", () => {
    const item = buildModelListItemFixture("catalog", { a: 1 })
    item.model.price_metadata = {
      source: "provider-catalog",
      precision: "unavailable",
    }
    item.model.pricingPlan = {
      rates: {
        input: { amount: 1, currency: "USD", unit: "token", per: 1_000_000 },
      },
      groupMultiplier: "included",
      source: { kind: "catalog" },
      rules: [],
      issues: [],
    }
    const [row] = rankModelListPrices({
      ...options,
      items: calculate([item]),
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      compareAcrossSources: false,
    })
    expect(row?.isPriceComparable).toBe(false)
    expect(row?.calculatedPrice.quote).toBeUndefined()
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
  function videoTierItem(id = "conditional-video") {
    const item = buildModelListItemFixture(id, {})
    item.groupContext = {
      ...item.groupContext,
      accessState: "not-applicable",
    }
    item.model.quota_type = 1
    item.model.pricingPlan = {
      rates: {},
      rules: [
        {
          id: "720p",
          conditions: [
            { kind: "selection", axis: "videoQuality", value: "720p" },
          ],
          rates: {
            videoSeconds: {
              amount: 0.08,
              currency: "CNY",
              unit: "second",
              per: 1,
            },
          },
        },
        {
          id: "1080p",
          conditions: [
            { kind: "selection", axis: "videoQuality", value: "1080p" },
          ],
          rates: {
            videoSeconds: {
              amount: 0.1,
              currency: "CNY",
              unit: "second",
              per: 1,
            },
          },
        },
      ],
      groupMultiplier: "included",
      usageMode: "metered",
      comparison: { meter: "videoSeconds" },
      requiresRuleMatch: true,
      source: { kind: "catalog" },
      issues: [],
    }
    return item
  }

  it("keeps different video starting tiers out of the same favorite minimum", () => {
    const other = videoTierItem("other")
    other.model.pricingPlan!.rules[1]!.rates.videoSeconds!.amount = 0.06
    const items = rankAcrossSources(
      [videoTierItem(), other],
      CURRENCIES.CNY,
      false,
    )
    const offers = getOffers(items)
    expect(offers.rows).toHaveLength(2)
    expect(offers.lowest?.amount).toBe(0.08)
    expect(offers.count).toBe(1)
  })

  it.each([false, true])(
    "compares matching video resolutions only (comparison %s)",
    (active) => {
      const other = videoTierItem("other")
      const rate = other.model.pricingPlan!.rules[1]!.rates.videoSeconds!
      const rank = (quality?: string) => {
        const params = { ...options, comparisonCurrency: CURRENCIES.CNY }
        return rankModelListPrices({
          ...params,
          items: calculateModelListPrices({
            ...params,
            rawItems: [videoTierItem(), other],
            getGroupCandidates: () => undefined,
            isPriceComparisonActive: active,
            ...(quality
              ? {
                  pricingScenario: {
                    purpose: "token-index" as const,
                    usage: {},
                    videoQuality: quality,
                  },
                }
              : {}),
          }),
          sortMode: active
            ? MODEL_LIST_SORT_MODES.PRICE_ASC
            : MODEL_LIST_SORT_MODES.DEFAULT,
          compareAcrossSources: true,
        })
          .filter((item) => item.isLowestPrice)
          .map(
            (item) => item.source.kind === "account" && item.source.account.id,
          )
      }
      rate.amount = 0.06
      expect(rank()).toEqual([])
      expect(rank("1080p")).toEqual(["other"])
      rate.amount = 0.12
      expect(rank().sort()).toEqual(["conditional-video", "other"])
    },
  )

  it("compares single-axis price schedules on the lowest published tier", () => {
    const item = videoTierItem()
    const [calculated] = calculateModelListPrices({
      ...options,
      comparisonCurrency: CURRENCIES.CNY,
      rawItems: [item],
      getGroupCandidates: () => undefined,
      isPriceComparisonActive: true,
    })
    const [result] = rankModelListPrices({
      ...options,
      comparisonCurrency: CURRENCIES.CNY,
      items: [calculated!],
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: true,
    })
    expect(result?.calculatedPrice.quote).toMatchObject({
      status: "complete",
      amount: 0.08,
    })
    expect(result?.calculatedPrice.isStartingTier).toBe(true)
    expect(result?.isPriceComparable).toBe(true)
  })

  it("keeps an explicit video tier even when a lower price exists", () => {
    const [item] = calculateModelListPrices({
      ...options,
      rawItems: [videoTierItem()],
      comparisonCurrency: CURRENCIES.CNY,
      getGroupCandidates: () => undefined,
      pricingScenario: {
        purpose: "token-index",
        usage: {},
        videoQuality: "1080p",
      },
    })
    expect(item?.calculatedPrice.quote).toMatchObject({
      status: "complete",
      amount: 0.1,
    })
    expect(item?.calculatedPrice.isStartingTier).toBeUndefined()
  })

  it.each(["unit", "axis", "extra charge", "currency", "denominator"])(
    "does not auto-select a tier when one rule has a different %s",
    (difference) => {
      const item = videoTierItem()
      const rules = item.model.pricingPlan!.rules
      const extra = structuredClone(rules[1]!)
      extra.id = "4k"
      extra.conditions = [
        {
          kind: "selection",
          axis: difference === "axis" ? "imageSize" : "videoQuality",
          value: "4k",
        },
      ]
      const rate = extra.rates.videoSeconds!
      if (difference === "unit") rate.unit = "request"
      if (difference === "currency") rate.currency = "USD"
      if (difference === "denominator") rate.per = 10
      if (difference === "extra charge")
        extra.rates.request = { ...rate, unit: "request" }
      rules.push(extra)
      const [result] = calculateModelListPrices({
        ...options,
        rawItems: [item],
        getGroupCandidates: () => undefined,
        isPriceComparisonActive: true,
      })
      expect(result!.calculatedPrice.quote?.status).not.toBe("complete")
      expect(result!.calculatedPrice.isStartingTier).toBeUndefined()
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
      expect(createPriceComparisonDisplayGroups(result)).toHaveLength(
        scope === "unit" || scope === "display-only" ? 1 : 2,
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
    "locally sorts finite secondary prices before missing ones in either input order (reverse: %s)",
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
        compareAcrossSources: false,
      })
      expect(result.map((item) => item.source)).toEqual([
        atIndex(items, 1).source,
        atIndex(items, 0).source,
      ])
      expect(result.map((item) => item.isLowestPrice)).toEqual([false, false])
    },
  )
  it("uses profile names to order equal legacy prices without account currency conversion", () => {
    const items = [
      buildModelListItemFixture("zulu", { a: 1 }),
      buildModelListItemFixture("alpha", { a: 1 }),
    ]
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
      item.model.token_price_usd_per_million = { input: 1, output: 1 }
    }
    const result = rankAcrossSources(items, "USD", true)
    expect(result.map((item) => item.source)).toEqual([
      atIndex(items, 1).source,
      atIndex(items, 0).source,
    ])
    expect(result.every((item) => item.isLowestPrice)).toBe(true)
    const missingRate = rankAcrossSources(items, "CNY", true)
    expect(
      missingRate.every(
        (item) => !item.isPriceComparable && !item.isLowestPrice,
      ),
    ).toBe(true)
  })
  it("ranks legacy token prices using output and cache weights in the account currency", () => {
    const items = [
      buildModelListItemFixture("cached", { a: 1 }),
      buildModelListItemFixture("uncached", { a: 1 }),
    ]
    for (const item of items)
      if (item.source.kind === "account") item.source.account.exchangeRate = 7.2
    atIndex(items, 0).model.token_price_usd_per_million = {
      input: 10,
      output: 2,
      cache_read: 1,
      cache_write: 1,
    }
    atIndex(items, 1).model.token_price_usd_per_million = {
      input: 1,
      output: 10,
      cache_read: 4,
      cache_write: 4,
    }
    for (const sorted of [false, true]) {
      const result = rankAcrossSources(items, "CNY", sorted, {
        input: 1,
        output: 1,
        cacheRead: 2,
        cacheWrite: 2,
      })
      expect(result.map((item) => item.source)).toEqual(
        items.map((item) => item.source),
      )
      expect(result.map((item) => item.isLowestPrice)).toEqual([true, false])
    }
  })
  it("keeps separate per-call components visible but out of cross-account minima", () => {
    const raw = [3, 2].map((output) => {
      const item = buildModelListItemFixture(String(output), { a: 1 })
      item.model.quota_type = 1
      item.model.model_price = { input: 1, output }
      return item
    })
    for (const sorted of [false, true]) {
      const rows = rankAcrossSources(raw, "USD", sorted)
      expect(rows.map((row) => row.source)).toEqual(
        raw.map((item) => item.source),
      )
      for (const row of rows) {
        expect(
          row.calculatedPrice.publishedPricing?.schedule[0]?.rates.output,
        ).toBeDefined()
        expect(row.isPriceComparable).toBe(false)
        expect(row.isLowestPrice).toBe(false)
      }
    }
  })
  it("locally orders legacy per-call prices by input then output and keeps missing prices last", () => {
    const items = calculate([
      buildModelListItemFixture("high-output", { a: 1 }),
      buildModelListItemFixture("low-output", { a: 1 }),
      buildModelListItemFixture("missing", { a: 1 }),
    ])
    for (const item of items)
      if (item.source.kind === "account") item.source.account.exchangeRate = 7.2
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
      comparisonCurrency: CURRENCIES.CNY,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      compareAcrossSources: false,
    })
    expect(result.map((item) => item.source)).toEqual([
      atIndex(items, 1).source,
      atIndex(items, 0).source,
      atIndex(items, 2).source,
    ])
    expect(result.map((item) => item.isLowestPrice)).toEqual([
      false,
      false,
      false,
    ])
    expect(result.map((item) => item.isPriceComparable)).toEqual([
      true,
      true,
      false,
    ])
  })
  it("locally compares finite legacy secondary prices even when the primary price is missing", () => {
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
      compareAcrossSources: false,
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

  it("publishes multiplier offers independently of the active quote selection", () => {
    const raw = buildModelListItemFixture("ratio-offers", { a: 1, b: 0 })
    const item = atIndex(calculate([raw], ["a"]), 0)

    expect(item.effectiveGroup).toBe("a")
    expect(item.readOfferPrices?.(["a", "b", "unknown"])).toMatchObject([
      {
        offer: { scope: { kind: OFFER_SCOPE.GROUP, id: "a" }, multiplier: 1 },
        price: {
          publishedPricing: { schedule: [{ rates: { input: { amount: 2 } } }] },
        },
      },
      {
        offer: { scope: { kind: OFFER_SCOPE.GROUP, id: "b" }, multiplier: 0 },
        price: {
          publishedPricing: { schedule: [{ rates: { input: { amount: 0 } } }] },
        },
      },
    ])
  })

  it("keeps published references read-only and outside quote ranking", () => {
    const raw = buildModelListItemFixture("reference-offers", {})
    raw.groupContext = {
      ...raw.groupContext,
      accessState: "not-applicable",
      usableGroups: [],
    }
    const sourcePlan: PricingPlan = {
      rates: {
        input: { amount: 1, currency: "CNY", unit: "token", per: 1_000_000 },
      },
      rules: [],
      source: { kind: "catalog" },
      groupMultiplier: "included",
      issues: [],
    }
    raw.model.pricingPlan = sourcePlan
    raw.model.publishedOffers = [
      {
        scope: { kind: OFFER_SCOPE.REFERENCE, id: "vip", label: "VIP" },
        billingType: BILLING.TOKEN,
        publishedPriceText: "Contact sales",
      },
      {
        scope: { kind: OFFER_SCOPE.REFERENCE, id: "vip-2", label: "VIP 2" },
        billingType: BILLING.TOKEN,
        pricingPlan: {
          ...sourcePlan,
          rates: {
            input: {
              amount: 0.5,
              currency: "CNY",
              unit: "token",
              per: 1_000_000,
            },
          },
        },
      },
    ]

    const item = atIndex(calculate([raw]), 0)
    expect(item.effectiveOffer?.scope).toEqual({ kind: OFFER_SCOPE.SOURCE })
    expect(item.referenceOfferIds).toEqual(["vip", "vip-2"])
    expect(item.offerPricingPlans).toEqual([sourcePlan])
    expect(
      item.readOfferPrices?.(["vip"], OFFER_SCOPE.REFERENCE),
    ).toMatchObject([
      {
        offer: {
          scope: { kind: OFFER_SCOPE.REFERENCE, id: "vip", label: "VIP" },
        },
        publishedPriceText: "Contact sales",
      },
    ])
    expect(item.activeGroupContext.actionGroups).toEqual([])
  })

  it.each([
    { mode: "browse", a: 2, b: 2, group: "b", optimal: false },
    { mode: "comparison", a: 2, b: 2, group: "a", optimal: false },
    { mode: "comparison", a: 1, b: 2, group: "a", optimal: true },
    { mode: "comparison", a: undefined, b: 2, group: "b", optimal: false },
  ])(
    "uses group $group and reports unique optimum $optimal in $mode with prices $a and $b",
    ({ mode, a, b, group, optimal }) => {
      const raw = buildModelListItemFixture("published-groups", { a: 1, b: 1 })
      const plan = (amount: number): PricingPlan => ({
        rates: {
          request: { amount, currency: "USD", unit: "request", per: 1 },
        },
        rules: [],
        usageMode: "request",
        groupMultiplier: "included",
        source: { kind: "catalog" },
        issues: [],
      })
      raw.model.publishedOffers = [
        {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "b", label: "b" },
          pricingPlan: plan(b),
          billingType: BILLING.PER_CALL,
          browsePriority: 0,
        },
        {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "a" },
          pricingPlan: a === undefined ? undefined : plan(a),
          billingType: BILLING.PER_CALL,
          browsePriority: a === undefined ? undefined : 0,
        },
      ]

      const [item] = calculateModelListPrices({
        ...options,
        rawItems: [raw],
        getGroupCandidates: () => undefined,
        isPriceComparisonActive: mode === "comparison",
      })

      expect(item).toMatchObject({
        effectiveGroup: group,
        hasUniquelyOptimalGroup: optimal,
        calculatedPrice: { usdPerCall: group === "a" ? a : b },
      })
    },
  )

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
    const before = cloneDeep(items)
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

it("flips the lowest same-model quote with the selected currency and skips missing cross rates", () => {
  const offer = (
    id: string,
    currency: "USD" | "CNY",
    amount: number,
    rate: number,
  ) => {
    const item = buildModelListItemFixture(id, { a: 1 }, ["a"])
    if (item.source.kind === "account") item.source.account.exchangeRate = rate
    item.model.quota_type = 1
    item.model.pricingPlan = {
      rates: { request: { currency, amount, unit: "request", per: 1 } },
      rules: [],
      groupMultiplier: "included",
      usageMode: "request",
      source: { kind: "catalog" },
      issues: [],
    }
    return item
  }
  const rawItems = [
    offer("A", "USD", 1, 8),
    offer("B", "CNY", 7.5, 7),
    offer("C", "CNY", 9, 0),
  ]
  const rank = (comparisonCurrency: CurrencyType) => {
    const items = calculateModelListPrices({
      ...options,
      rawItems,
      comparisonCurrency,
      getGroupCandidates: () => undefined,
      isPriceComparisonActive: true,
    })
    return rankModelListPrices({
      ...options,
      items,
      comparisonCurrency,
      compareAcrossSources: true,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    }).map((row) => [
      row.source.kind === "account" && row.source.account.id,
      row.isLowestPrice,
      row.isPriceComparable,
    ])
  }
  expect(rank("USD")).toEqual([
    ["A", true, true],
    ["B", false, true],
    ["C", false, false],
  ])
  expect(rank("CNY")).toEqual([
    ["B", true, true],
    ["A", false, true],
    ["C", false, true],
  ])
})
