import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { projectModelListMetadata } from "~/features/ModelList/catalog/modelMetadataProjection"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import { createModelMetadataIndex } from "~/features/ModelList/filtering/modelCapabilityFilters"
import { getModelBillingGroupCandidates } from "~/features/ModelList/filtering/modelFiltering"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { hasConfirmedFreePricing } from "~/features/ModelList/pricing/freeModelPricing"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { buildRightCodePricingResponse } from "~/services/apiAdapters/rightcode/models/catalogMapping"
import type { RightCodeEffectiveUpstream } from "~/services/apiService/rightcode/type"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { resolveModelOffer } from "~/services/modelPricing/modelOffers"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { resolveVerificationApiType } from "~/services/verification/aiApiVerification/apiTypeResolution"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"

const upstream = (
  overrides: Partial<RightCodeEffectiveUpstream> = {},
): RightCodeEffectiveUpstream => ({
  upstream_id: 1,
  name: "Codex",
  prefix: "/codex",
  copy_with_v1: true,
  effective_upstream_rate: "0.4",
  default_protocol: "responses",
  supported_protocols: ["responses", "completions"],
  models: [
    {
      model_id: 1,
      name: "gpt-5.5",
      is_available: true,
      billing_mode: "token",
      effective_price_config: {
        input_price: "2",
        output_price: "12",
        cache_read_input_price: "0.2",
        cache_creation_input_price: "0.1",
      },
    },
  ],
  ...overrides,
})

describe("buildRightCodePricingResponse", () => {
  it("keeps billing knowledge and estimation local to each channel", () => {
    const pricing = buildRightCodePricingResponse([
      upstream({
        upstream_id: 1,
        models: [
          {
            model_id: 1,
            name: "mixed",
            billing_mode: "unknown",
            effective_price_config: {},
          },
        ],
      }),
      upstream({
        upstream_id: 2,
        models: [
          {
            model_id: 2,
            name: "mixed",
            billing_mode: "request",
            effective_price_config: { request_price: 0 },
          },
        ],
      }),
      upstream({
        upstream_id: 3,
        models: [
          {
            model_id: 3,
            name: "mixed",
            billing_mode: "tiered",
            effective_price_config: {
              tiers: [{ input_price: 10, output_price: 20 }],
            },
          },
        ],
      }),
    ])
    const prepared = prepareModelListSource({
      source: createAccountSource(buildModelListAccountFixture("RightCode")),
      pricing,
    })
    const row = projectModelListMetadata(
      prepared.items,
      createModelMetadataIndex([]),
    )[0]!
    expect(
      getModelBillingGroupCandidates(
        row,
        undefined,
        MODEL_LIST_BILLING_MODES.PER_CALL,
      ),
    ).toEqual(["1", "2"])
    expect(
      getModelBillingGroupCandidates(
        row,
        undefined,
        MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      ),
    ).toEqual(["1", "3"])
    expect(hasConfirmedFreePricing(resolveModelOffer(row, "2").model, 1)).toBe(
      true,
    )
    expect(resolveModelOffer(row, "3").model.price_metadata?.precision).toBe(
      "estimated",
    )
    expect(
      resolveModelOffer(row, "3").model.presentation?.summaryFacts ?? [],
    ).toContainEqual(
      expect.objectContaining({
        value: expect.objectContaining({
          translationKey: "displayFacts.baseContextTier",
        }),
      }),
    )
    for (const [billingMode, group, amount] of [
      [MODEL_LIST_BILLING_MODES.PER_CALL, "2", 0],
      [MODEL_LIST_BILLING_MODES.TOKEN_BASED, "3", 10],
    ] as const) {
      const calculated = calculateModelListPrices({
        rawItems: [row],
        getGroupCandidates: (item) =>
          getModelBillingGroupCandidates(item, undefined, billingMode),
        isPriceComparisonActive: true,
        comparisonCurrency: CURRENCIES.USD,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
      })
      expect(calculated[0]?.effectiveGroup).toBe(group)
      expect(calculated[0]?.calculatedPrice.quote).toMatchObject({
        status: "complete",
        amount,
      })
    }
  })

  it.each([false, true])(
    "retains channel quotes until input or output usage is selected (expanded=%s)",
    (expandGroups) => {
      const pricing = buildRightCodePricingResponse([
        upstream({
          upstream_id: 1,
          default_protocol: "gemini",
          supported_protocols: ["gemini"],
          models: [
            {
              model_id: 1,
              name: "shared",
              billing_mode: "token",
              effective_price_config: { input_price: 1, output_price: 100 },
            },
          ],
        }),
        upstream({
          upstream_id: 2,
          supported_protocols: ["responses"],
          models: [
            {
              model_id: 2,
              name: "shared",
              billing_mode: "token",
              effective_price_config: { input_price: 10, output_price: 1 },
            },
          ],
        }),
      ])
      const prepared = prepareModelListSource({
        source: createAccountSource(buildModelListAccountFixture("RightCode")),
        pricing,
      })
      const rawItems = projectModelListMetadata(
        prepared.items,
        createModelMetadataIndex([]),
      )
      const quote = (input: number, output: number, groups?: string[]) =>
        calculateModelListPrices({
          rawItems,
          expandGroups,
          getGroupCandidates: () => groups,
          isPriceComparisonActive: true,
          comparisonCurrency: CURRENCIES.USD,
          priceComparisonWeights: {
            input,
            output,
            cacheRead: 0,
            cacheWrite: 0,
          },
        })
      expect(pricing.data[0]?.publishedOffers).toHaveLength(2)
      expect(pricing.data[0]?.supported_endpoint_types).toEqual([
        "gemini",
        "responses",
      ])
      expect(
        Math.min(
          ...quote(1, 0).map((row) => row.calculatedPrice.quote!.amount!),
        ),
      ).toBe(1)
      expect(
        Math.min(
          ...quote(0, 1).map((row) => row.calculatedPrice.quote!.amount!),
        ),
      ).toBe(1)
      for (const [group, endpoint, apiType, amount] of [
        ["1", "gemini", "google", 100],
        ["2", "responses", "openai", 1],
      ] as const) {
        const pinned = quote(0, 1, [group])
        expect(pinned).toHaveLength(1)
        const row = atIndex(pinned, 0)
        expect(row.effectiveGroup).toBe(group)
        expect(row.activeGroupContext.actionGroups).toEqual([group])
        expect(row.calculatedPrice.quote?.amount).toBe(amount)
        expect(
          resolveVerificationApiType({
            modelId: row.model.model_name,
            supportedEndpointTypes: row.model.supported_endpoint_types,
          }),
        ).toBe(apiType)
        expect(row.model.supported_endpoint_types).toEqual([endpoint])
      }
    },
  )

  it.each([
    { mode: "token", prices: {}, status: "unavailable", free: false, type: 0 },
    {
      mode: "request",
      prices: {},
      status: "unavailable",
      free: false,
      type: 1,
    },
    {
      mode: "request",
      prices: { request_price: 0 },
      status: "complete",
      free: true,
      type: 1,
    },
    {
      mode: "token",
      prices: { input_price: 0, output_price: 0 },
      status: "complete",
      free: true,
      type: 0,
    },
    {
      mode: "unknown",
      prices: { input_price: 0, output_price: 0 },
      status: "unavailable",
      free: false,
      type: 0,
    },
  ])(
    "distinguishes $mode rates $prices from missing or unknown pricing",
    ({ mode, prices, status, free, type }) => {
      const row = atIndex(
        buildRightCodePricingResponse([
          upstream({
            models: [
              {
                model_id: 1,
                name: "example",
                is_available: true,
                billing_mode: mode,
                effective_price_config: prices,
              },
            ],
          }),
        ]).data,
        0,
      )
      const quote = quoteCanonicalModelPrice(
        row,
        { purpose: "token-index", usage: { input: 1, output: 0 } },
        { groupMultiplier: 1 },
      )
      expect(row.quota_type).toBe(type)
      expect(quote.status).toBe(status)
      expect(quote.amount).toBe(status === "complete" ? 0 : null)
      expect(hasConfirmedFreePricing(row, 1)).toBe(free)
    },
  )

  it("publishes the account's effective per-million token prices", () => {
    const snapshot = buildRightCodePricingResponse([upstream()])

    expect(snapshot.success).toBe(true)
    expect(snapshot.groupAccess).toEqual({
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
      usableGroups: ["1"],
    })
    expect(snapshot.groupRatios).toEqual({})
    expect(snapshot.data).toEqual([
      expect.objectContaining({
        model_name: "gpt-5.5",
        quota_type: 0,
        model_ratio: 0,
        token_price_usd_per_million: {
          input: 2,
          output: 12,
          cache_read: 0.2,
          cache_write: 0.1,
        },
        supported_endpoint_types: ["responses", "completions"],
        price_metadata: { source: "channel-pricing", precision: "exact" },
      }),
    ])
  })

  it("uses the upstream prefix as a route label when its name is blank", () => {
    const snapshot = buildRightCodePricingResponse([upstream({ name: "" })])

    expect(atIndex(snapshot.data, 0).publishedOffers?.[0]?.scope).toEqual({
      kind: "route",
      id: "1",
      label: "/codex",
    })
  })

  it("qualifies base-tier prices while other context tiers are not modeled", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        models: [
          {
            model_id: 2,
            name: "gpt-5.5-tiered",
            is_available: true,
            billing_mode: "tiered",
            effective_price_config: {
              tiers: [
                {
                  input_price: "2",
                  output_price: "12",
                  max_context_length: 272000,
                },
                { input_price: "4", output_price: "18" },
              ],
            },
          },
        ],
      }),
    ])

    expect(atIndex(snapshot.data, 0).token_price_usd_per_million).toEqual({
      input: 2,
      output: 12,
    })
    expect(atIndex(snapshot.data, 0).price_metadata?.precision).toBe(
      "estimated",
    )
    expect(atIndex(snapshot.data, 0).presentation?.summaryFacts).toContainEqual(
      {
        type: "text",
        label: {
          translationKey: "displayFacts.pricingConditions",
          fallback: "Pricing conditions",
        },
        value: {
          translationKey: "displayFacts.baseContextTier",
          fallback: "Base tier shown; rates vary by context length",
        },
      },
    )
  })

  it("maps request-billed models to per-call pricing", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 12,
        name: "画图",
        prefix: "/draw",
        copy_with_v1: false,
        models: [
          {
            model_id: 79,
            name: "gpt-image-2",
            is_available: true,
            billing_mode: "request",
            effective_price_config: { request_price: "0.04" },
          },
        ],
      }),
    ])

    expect(atIndex(snapshot.data, 0)).toMatchObject({
      model_name: "gpt-image-2",
      quota_type: 1,
      model_price: 0.04,
      price_metadata: { source: "channel-pricing", precision: "exact" },
    })
    expect(
      atIndex(snapshot.data, 0).token_price_usd_per_million,
    ).toBeUndefined()
  })

  it("folds channels into one row while retaining their separate rates", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 2,
        name: "Claude 官方渠道",
        prefix: "/claude",
        effective_upstream_rate: "1",
        models: [
          {
            model_id: 3,
            name: "shared-model",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "9" },
          },
        ],
      }),
      upstream({
        upstream_id: 1,
        effective_upstream_rate: "0.4",
        models: [
          {
            model_id: 4,
            name: "shared-model",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "2" },
          },
        ],
      }),
    ])

    expect(snapshot.data).toHaveLength(1)
    expect(atIndex(snapshot.data, 0).token_price_usd_per_million?.input).toBe(2)
    expect(
      atIndex(snapshot.data, 0).publishedOffers?.map(
        (offer) => offer.pricingPlan?.rates.input?.amount,
      ),
    ).toEqual([2, 9])
  })

  it("places upstreams with missing rates after priced channels stably", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 10,
        effective_upstream_rate: undefined,
        models: [
          {
            model_id: 101,
            name: "unranked-model",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "5" },
          },
        ],
      }),
      upstream({
        upstream_id: 11,
        effective_upstream_rate: "0.2",
        models: [
          {
            model_id: 102,
            name: "unranked-model",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "1" },
          },
        ],
      }),
    ])

    expect(snapshot.data).toHaveLength(1)
    expect(atIndex(snapshot.data, 0).token_price_usd_per_million?.input).toBe(1)
  })

  it("omits unavailable models", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        models: [
          {
            model_id: 5,
            name: "disabled-model",
            is_available: false,
            billing_mode: "token",
            effective_price_config: { input_price: "1" },
          },
        ],
      }),
    ])

    expect(snapshot.data).toEqual([])
  })

  it("retains both channel prices regardless of channel rate", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 1,
        effective_upstream_rate: "0.1",
        models: [
          {
            model_id: 10,
            name: "gpt-4o",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "5", output_price: "15" },
          },
        ],
      }),
      upstream({
        upstream_id: 2,
        effective_upstream_rate: "0.5",
        models: [
          {
            model_id: 20,
            name: "gpt-4o",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "2.5", output_price: "10" },
          },
        ],
      }),
    ])

    expect(snapshot.data).toHaveLength(1)
    expect(
      atIndex(snapshot.data, 0).publishedOffers?.map(
        (offer) => offer.pricingPlan?.rates.input?.amount,
      ),
    ).toEqual([5, 2.5])
  })

  it("skips models with empty or missing name", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        models: [
          {
            model_id: 1,
            name: "   ",
            is_available: true,
          } as never,
        ],
      }),
    ])

    expect(snapshot.data).toEqual([])
  })

  it("sorts upstreams with undefined rate after those with defined rate", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 1,
        effective_upstream_rate: undefined,
        models: [
          {
            model_id: 1,
            name: "claude-3-opus",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "15" },
          },
        ],
      }),
      upstream({
        upstream_id: 2,
        effective_upstream_rate: "0.8",
        models: [
          {
            model_id: 2,
            name: "claude-3-opus",
            is_available: true,
            billing_mode: "token",
            effective_price_config: { input_price: "10" },
          },
        ],
      }),
    ])

    expect(snapshot.data).toHaveLength(1)
    expect(atIndex(snapshot.data, 0).token_price_usd_per_million?.input).toBe(
      10,
    )
  })

  it("retains competing per-call channels for scenario selection", () => {
    const snapshot = buildRightCodePricingResponse([
      upstream({
        upstream_id: 1,
        models: [
          {
            model_id: 1,
            name: "dall-e-3",
            is_available: true,
            billing_mode: "request",
            request_price: "0.08",
          },
        ],
      }),
      upstream({
        upstream_id: 2,
        models: [
          {
            model_id: 2,
            name: "dall-e-3",
            is_available: true,
            billing_mode: "request",
            request_price: "0.04",
          },
        ],
      }),
    ])

    expect(snapshot.data).toHaveLength(1)
    expect(atIndex(snapshot.data, 0).quota_type).toBe(1)
    expect(
      atIndex(snapshot.data, 0).publishedOffers?.map(
        (offer) => offer.pricingPlan?.rates.request?.amount,
      ),
    ).toEqual([0.08, 0.04])
  })
})
