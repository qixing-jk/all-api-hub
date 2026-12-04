import { http, HttpResponse } from "msw"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { loadAccountCatalogSource } from "~/services/modelCatalog/loader"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import { server } from "~~/tests/msw/server"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const origin = "https://gptgod.online"

it("uses the same public catalog for both views and only binds actions to a selected account", async () => {
  const account = buildDisplaySiteData({
    siteType: SITE_TYPES.GPTGOD,
    baseUrl: origin,
  })
  const capability = getSiteTypeCapabilities(SITE_TYPES.GPTGOD).account!
    .providerModelCatalog!
  const pricing: ModelCatalogSnapshot = {
    data: [],
    groupRatios: {},
    groupAccess: { kind: "not-applicable" },
    success: true,
    model_list_source: {
      kind: "provider-catalog",
      provider: SITE_TYPES.GPTGOD,
      catalogScope: "provider",
      supportsRuntimeModelList: false,
      supportsPricing: true,
      actionPolicy: {
        supportsAccountSummary: false,
        supportsGroupFiltering: true,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      },
    },
  }
  const cache = vi.spyOn(modelPricingCache, "get").mockResolvedValue(pricing)
  try {
    const selected = await loadAccountCatalogSource({
      account,
      loadScope: {},
      forSelectedAccount: true,
    })
    const aggregate = await loadAccountCatalogSource({ account, loadScope: {} })
    expect(selected.contexts[0]).toMatchObject({
      account: { id: account.id },
      sourceIdentity: {
        kind: "provider-catalog",
        hasSelectedAccount: true,
        catalogUrl: `${origin}/token/price`,
      },
      pricing: {
        model_list_source: {
          catalogScope: "provider",
          actionPolicy: {
            supportsGroupFiltering: true,
            supportsTokenCompatibility: true,
            supportsCredentialVerification: true,
            supportsBatchCredentialVerification: true,
            supportsCliVerification: true,
          },
        },
      },
    })
    expect(aggregate.contexts[0]).toMatchObject({
      sourceIdentity: {
        kind: "provider-catalog",
        catalogUrl: `${origin}/token/price`,
      },
      pricing: {
        model_list_source: {
          actionPolicy: {
            supportsCredentialVerification: false,
            supportsBatchCredentialVerification: false,
            supportsCliVerification: false,
          },
        },
      },
    })
    expect(aggregate.contexts[0]?.sourceIdentity).toMatchObject({
      hasSelectedAccount: false,
    })
    expect(aggregate.contexts[0]?.pricing).toBe(pricing)
    expect(cache.mock.calls[0]?.[0]).toBe(
      `provider-catalog|${capability.source.id}`,
    )
  } finally {
    cache.mockRestore()
  }
})

it("keeps a group with failed detail visible without borrowing its summary price", async () => {
  server.use(
    http.get(`${origin}/api/user/models`, () =>
      HttpResponse.json({ code: 0, data: [{ model: "model-a" }] }),
    ),
    http.get(`${origin}/api/user/groups`, () =>
      HttpResponse.json({
        code: 0,
        data: [
          {
            code: "missing",
            models: ["model-a"],
            pricing: { "model-a": { billing_type: "times", input_price: 1 } },
          },
          { code: "current", models: ["model-a"] },
        ],
      }),
    ),
    http.get(
      `${origin}/api/user/groups/missing`,
      () => new HttpResponse(null, { status: 503 }),
    ),
    http.get(`${origin}/api/user/groups/current`, () =>
      HttpResponse.json({
        code: 0,
        data: {
          code: "current",
          multiplier: 2,
          pricing: [
            {
              model: "model-a",
              billing_type: "token",
              multiplier: 1.5,
              input_price: 0.1,
            },
          ],
        },
      }),
    ),
  )
  const catalog = getSiteTypeCapabilities(SITE_TYPES.GPTGOD).account
    ?.providerModelCatalog
  const snapshot = await catalog!.fetchPricing({})
  expect(snapshot.data).toMatchObject([
    {
      model_name: "model-a",
      enable_groups: ["missing", "current"],
      presentation: {
        publishedRate: { groupId: "current", unit: "token", amount: 300_000 },
        sections: [{ facts: [{ entries: [{ groupId: "current" }] }] }],
      },
    },
  ])
})

it("publishes group rates without credentials or account access claims", async () => {
  const models = [
    { model: "model-a", vendor: "Vendor", desc: "Model description" },
    { model: "unpriced-model" },
    { model: "tiered-model" },
    { model: "video-model" },
  ]
  const groups = [
    {
      code: "default",
      name: "Default",
      is_default: true,
      multiplier: 1.5,
      models: ["*"],
      pricing: {
        "model-a": { billing_type: "times", input_price: 25, output_price: 0 },
      },
    },
    {
      code: "official",
      name: "Official",
      multiplier: 4,
      models: ["model-a", "tiered-model", "video-model"],
      pricing: {
        "model-a": {
          billing_type: "official",
          input_price: 1.2,
          output_price: 0,
        },
        "unpriced-model": {
          billing_type: "official",
          input_price: 5,
          output_price: 5,
        },
      },
    },
  ]
  server.use(
    ...Object.entries({
      models,
      groups,
      "groups/default": {
        code: "default",
        multiplier: 1.5,
        pricing: [
          {
            model: "model-a",
            billing_type: "times",
            input_price: 25.1,
            multiplier: 1.2,
          },
        ],
      },
      "groups/official": {
        code: "official",
        multiplier: 4,
        pricing: [
          {
            model: "model-a",
            billing_type: "official",
            multiplier: 1.25,
            input_credits: 150_000,
            output_credits: 450_000,
            cached_credits: 30_000,
          },
          {
            model: "tiered-model",
            billing_type: "official",
            multiplier: 0.5,
            tiers: [
              { min: 0, max: 100, input_credits: 10, output_credits: 20 },
              { min: 101, max: null, input_credits: 15, output_credits: 30 },
            ],
          },
          {
            model: "video-model",
            billing_type: "times",
            multiplier: 1.01,
            input_price: 10,
            price_unit: "second",
          },
        ],
      },
    }).map(([route, data]) =>
      http.get(`${origin}/api/user/${route}`, ({ request }) => {
        expect(request.headers.has("authorization")).toBe(false)
        expect(request.headers.has("cookie")).toBe(false)
        expect(request.credentials).toBe("omit")
        return HttpResponse.json({ code: 0, data })
      }),
    ),
  )

  const catalog = getSiteTypeCapabilities(SITE_TYPES.GPTGOD).account
    ?.providerModelCatalog
  expect(catalog).toBeDefined()
  // The default group should determine the row's reference even if another
  // priced group is listed first by the deployment.
  groups.reverse()
  const snapshot = await catalog!.fetchPricing({})

  expect(isValidProviderModelCatalogPricing(snapshot, SITE_TYPES.GPTGOD)).toBe(
    true,
  )
  expect(snapshot.groupAccess).toEqual({ kind: "not-applicable" })
  expect(snapshot.model_list_source.actionPolicy).toMatchObject({
    supportsTokenCompatibility: false,
    supportsCredentialVerification: false,
  })
  expect(snapshot.data).toMatchObject([
    {
      model_name: "model-a",
      model_description: "Model description",
      enable_groups: ["official", "default"],
      groupDisplayNames: { official: "Official", default: "Default" },
      presentation: {
        descriptionInDetails: true,
        publishedRate: {
          group: { fallback: "Default" },
          amount: 47,
          unit: "request",
          asset: { id: "https://gptgod.online/credits" },
        },
        sections: [
          {
            facts: [
              {
                type: "price-table",
                entries: [
                  {
                    groupId: "official",
                    label: { fallback: "Official" },
                    quota: {
                      asset: { id: "https://gptgod.online/credits" },
                      unit: "token",
                      tokenRates: {
                        input: { amount: 750_000, per: 1_000_000 },
                        output: { amount: 2_250_000, per: 1_000_000 },
                        cacheRead: { amount: 150_000, per: 1_000_000 },
                      },
                    },
                  },
                  {
                    groupId: "default",
                    label: { fallback: "Default" },
                    quota: {
                      asset: { id: "https://gptgod.online/credits" },
                      amount: 47,
                      unit: "request",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    {
      model_name: "unpriced-model",
      enable_groups: ["default"],
      price_metadata: { precision: "unavailable" },
    },
    {
      model_name: "tiered-model",
      presentation: {
        publishedRate: { unit: "token", conditional: true },
        sections: [
          {
            facts: [
              {
                entries: [
                  {
                    label: { fallback: "Official · 0–100" },
                    quota: {
                      tokenRates: {
                        input: { amount: 20 },
                        output: { amount: 40 },
                      },
                      conditional: true,
                    },
                  },
                  {
                    label: { fallback: "Official · ≥101" },
                    quota: {
                      tokenRates: {
                        input: { amount: 30 },
                        output: { amount: 60 },
                      },
                      conditional: true,
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    {
      model_name: "video-model",
      presentation: {
        publishedRate: { unit: "second", amount: 44 },
      },
    },
  ])
  expect(snapshot.data[1]?.presentation).toBeUndefined()
})
