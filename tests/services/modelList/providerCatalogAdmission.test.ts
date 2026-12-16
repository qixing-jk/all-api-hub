import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import {
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import { MODEL_DISPLAY_PRICE_CONDITION_TYPES } from "~/services/models/modelDisplayFacts"

const completeActionPolicy = {
  supportsGroupFiltering: false,
  supportsAccountSummary: false,
  supportsTokenCompatibility: false,
  supportsCredentialVerification: false,
  supportsBatchCredentialVerification: false,
  supportsCliVerification: false,
}

function createProviderResponse(modelOverrides: Record<string, unknown> = {}) {
  return {
    data: [
      {
        model_name: "example/model-alpha",
        quota_type: 0,
        model_ratio: 0,
        model_price: 0,
        token_price_usd_per_million: { input: 1, output: 2 },
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        },
        completion_ratio: 1,
        enable_groups: [],
        supported_endpoint_types: [],
        ...modelOverrides,
      },
    ],
    groupRatios: {},
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.OPENROUTER,
      supportsRuntimeModelList: false,
      supportsPricing: true,
      actionPolicy: completeActionPolicy,
    },
  }
}

describe("provider model-catalog admission", () => {
  it.each([true, false])(
    "admits a primary price published only in a conditional rule (source=%s)",
    (hasSource) => {
      const response = createProviderResponse({
        token_price_usd_per_million: undefined,
        price_metadata: {
          source: "provider-catalog",
          precision: "estimated",
          ...(hasSource
            ? { source_url: "https://provider.example/pricing" }
            : {}),
        },
        pricingPlan: {
          rates: {},
          rules: [
            {
              id: "quality",
              conditions: [
                { kind: "selection", axis: "videoQuality", value: "720p" },
              ],
              rates: {
                videoSeconds: {
                  amount: 0.1,
                  currency: "USD",
                  unit: "second",
                  per: 1,
                },
              },
            },
          ],
          source: { kind: "catalog" },
          groupMultiplier: "included",
          issues: [],
        },
      })
      expect(
        isValidProviderModelCatalogPricing(response, SITE_TYPES.OPENROUTER),
      ).toBe(hasSource)
    },
  )
  it.each(["no-plan", "cache-only", "no-source"])(
    "rejects estimated catalog entries with %s",
    (kind) => {
      const response = createProviderResponse({
        price_metadata: {
          source: "provider-catalog",
          precision: "estimated",
          ...(kind !== "no-source"
            ? { source_url: "https://provider.example/prices" }
            : {}),
        },
        ...(kind !== "no-plan"
          ? {
              pricingPlan: {
                rates:
                  kind === "cache-only"
                    ? {
                        cacheRead: {
                          amount: 1,
                          currency: "USD",
                          unit: "token",
                          per: 1000000,
                        },
                      }
                    : {
                        input: {
                          amount: 1,
                          currency: "USD",
                          unit: "token",
                          per: 1000000,
                        },
                      },
                rules: [],
                source: { kind: "catalog" },
                groupMultiplier: "included",
                issues: [],
              },
            }
          : {}),
      })
      expect(
        isValidProviderModelCatalogPricing(response, SITE_TYPES.OPENROUTER),
      ).toBe(false)
    },
  )

  it("accepts the extended provider-neutral presentation fact vocabulary", () => {
    const label = { fallback: "Example fact" }
    const price = {
      label,
      amount: 1.25,
      currency: "USD",
      unit: "million-input-tokens",
    }

    expect(
      isValidProviderModelCatalogPricing(
        createProviderResponse({
          presentation: {
            summaryFacts: [
              { type: "boolean", label, value: true },
              { type: "number", label, value: 42 },
              { type: "date", label, value: "2026-08-08" },
              {
                type: "link",
                label,
                href: "https://provider.example.invalid/models/example",
                text: { fallback: "Open details" },
              },
            ],
            sections: [
              {
                id: "pricing",
                label,
                facts: [
                  { type: "currency-price", ...price },
                  {
                    type: "price-overrides",
                    label,
                    overrides: [
                      {
                        conditions: [
                          {
                            type: MODEL_DISPLAY_PRICE_CONDITION_TYPES.MinimumPromptTokens,
                            value: 200_000,
                          },
                        ],
                        prices: [price],
                      },
                    ],
                  },
                  {
                    type: "benchmark-list",
                    label,
                    entries: [
                      {
                        arena: "models",
                        category: "example",
                        score: 1200,
                        rank: 3,
                        winRatePercent: 62.5,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        }),
        SITE_TYPES.OPENROUTER,
      ),
    ).toBe(true)
  })

  it.each([
    {
      name: "an unsafe link scheme",
      fact: {
        type: "link",
        label: { fallback: "Provider details" },
        href: "http://provider.example.invalid/models/example",
        text: { fallback: "Open details" },
      },
    },
    {
      name: "an impossible calendar date",
      fact: {
        type: "date",
        label: { fallback: "Expiration date" },
        value: "2026-02-30",
      },
    },
    {
      name: "an invalid UTC clock",
      fact: {
        type: "price-overrides",
        label: { fallback: "Conditional prices" },
        overrides: [
          {
            conditions: [
              {
                type: MODEL_DISPLAY_PRICE_CONDITION_TYPES.UtcWindow,
                start: 1260,
                end: 30,
              },
            ],
            prices: [
              {
                label: { fallback: "Input price" },
                amount: 1,
                currency: "USD",
                unit: "million-input-tokens",
              },
            ],
          },
        ],
      },
    },
  ])("rejects $name in extended presentation facts", ({ fact }) => {
    expect(
      isValidProviderModelCatalogPricing(
        createProviderResponse({
          presentation: {
            sections: [
              {
                id: "links",
                label: { fallback: "Links" },
                facts: [fact],
              },
            ],
          },
        }),
        SITE_TYPES.OPENROUTER,
      ),
    ).toBe(false)
  })

  it("accepts cache-only prices when comparable primary pricing is unavailable", () => {
    expect(
      isValidProviderModelCatalogPricing(
        createProviderResponse({
          token_price_usd_per_million: { cache_read: 0.25 },
          price_metadata: {
            source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            unavailable_reason:
              MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
          },
        }),
        SITE_TYPES.OPENROUTER,
      ),
    ).toBe(true)
  })

  it.each([
    {
      name: "an empty presentation",
      overrides: { presentation: {} },
    },
    {
      name: "unavailable pricing without a reason",
      overrides: {
        token_price_usd_per_million: undefined,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        },
      },
    },
    {
      name: "exact pricing with an unavailable reason",
      overrides: {
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
      },
    },
    {
      name: "exact pricing without both comparable token prices",
      overrides: {
        token_price_usd_per_million: { cache_read: 0.25 },
      },
    },
  ])("rejects $name", ({ overrides }) => {
    expect(
      isValidProviderModelCatalogPricing(
        createProviderResponse(overrides),
        SITE_TYPES.OPENROUTER,
      ),
    ).toBe(false)
  })
})

it("validates shared rule prices before admitting a provider response", () => {
  const plan = {
    rates: {
      input: {
        amount: 2,
        currency: "USD",
        unit: PRICE_RATE_UNITS.TOKEN,
        per: TOKENS_PER_MILLION,
      },
    },
    rules: [],
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: "catalog" },
    issues: [],
  }
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({ pricingPlan: plan }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(true)
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        pricingPlan: {
          ...plan,
          rates: { input: { ...plan.rates.input, unit: "image" } },
        },
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(false)
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        pricingPlan: {
          ...plan,
          rules: [
            {
              id: "untrusted",
              conditions: [{ kind: "javascript", expression: "arbitrary()" }],
              rates: plan.rates,
            },
          ],
        },
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(false)
})

it("admits native-asset prices with independent payment and meter units", () => {
  const prices = [
    {
      asset: {
        kind: "quota",
        id: "qulink-points",
        label: "Points",
        displayScale: 1,
        displayLabel: "points",
      },
      meter: "image",
      unit: PRICE_RATE_UNITS.IMAGE,
      amount: 12,
      per: 1,
    },
  ]
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        token_price_usd_per_million: undefined,
        publishedUnitPrices: prices,
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(true)
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        token_price_usd_per_million: undefined,
        publishedOffers: [
          {
            scope: { kind: "reference", id: "image-offer", label: "Image" },
            billingType: 1,
            publishedUnitPrices: prices,
          },
        ],
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(true)
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        publishedUnitPrices: [{ ...prices[0], unit: PRICE_RATE_UNITS.TOKEN }],
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(false)
  expect(
    isValidProviderModelCatalogPricing(
      createProviderResponse({
        publishedUnitPrices: [{ ...prices[0], unit: "fortnight" }],
      }),
      SITE_TYPES.OPENROUTER,
    ),
  ).toBe(false)
})
