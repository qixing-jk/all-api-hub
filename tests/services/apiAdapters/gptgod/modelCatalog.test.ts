import { http, HttpResponse } from "msw"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createGptGodCatalog } from "~/services/apiAdapters/gptgod/modelCatalog"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { loadAccountCatalogSource } from "~/services/modelCatalog/loader"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import {
  getModelOfferBillingType,
  resolveModelOffer,
} from "~/services/modelPricing/modelOffers"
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
  const input = { model: snapshot.data[0]!, groupRatios: {} }
  expect(getModelOfferBillingType(input, "current")).toBe(0)
  expect(getModelOfferBillingType(input, "missing")).toBeUndefined()
  expect(
    resolveModelOffer(input, "missing").model.price_metadata
      ?.billing_mode_known,
  ).toBe(false)
  expect(snapshot.data).toMatchObject([
    {
      model_name: "model-a",
      enable_groups: ["missing", "current"],
      publishedOffers: [
        { scope: { id: "missing" }, publishedUnitPrices: [] },
        {
          scope: { id: "current" },
          publishedUnitPrices: [
            { unit: "token", amount: 300_000, per: 1_000_000 },
          ],
        },
      ],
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
  for (const model of [snapshot.data[1]!, snapshot.data[3]!]) {
    const input = { model, groupRatios: {} }
    expect(getModelOfferBillingType(input)).toBeUndefined()
    expect(getModelOfferBillingType(input, "default")).toBeUndefined()
    expect(getModelOfferBillingType(input, "official")).toBeUndefined()
  }
  expect(snapshot.model_list_source.offerScopeKind).toBe("route")
  expect(snapshot.data[0]?.publishedOffers).toMatchObject([
    {
      scope: { kind: "route", id: "official", label: "Official" },
      billingType: 0,
      quotaPricing: {
        unit: { id: "https://gptgod.online/credits" },
        rates: {
          input: { amount: 750_000, per: 1_000_000 },
          output: { amount: 2_250_000, per: 1_000_000 },
          cacheRead: { amount: 150_000, per: 1_000_000 },
        },
      },
    },
    {
      scope: { kind: "route", id: "default", label: "Default" },
      billingType: 1,
      browsePriority: 0,
      publishedUnitPrices: [
        { meter: "request", unit: "request", amount: 47, per: 1 },
      ],
    },
  ])
  expect(snapshot.data[0]?.presentation?.sections).toBeUndefined()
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
      presentation: { descriptionInDetails: true },
      quota_type: 1,
    },
    {
      model_name: "unpriced-model",
      enable_groups: ["default"],
      price_metadata: { precision: "unavailable" },
    },
    {
      model_name: "tiered-model",
      publishedOffers: [
        {
          scope: { id: "official" },
          publishedUnitPrices: [
            { condition: "0–100", meter: "input", amount: 20 },
            { condition: "0–100", meter: "output", amount: 40 },
            { condition: "≥101", meter: "input", amount: 30 },
            { condition: "≥101", meter: "output", amount: 60 },
          ],
        },
        { scope: { id: "default" }, publishedUnitPrices: [] },
      ],
    },
    {
      model_name: "video-model",
      publishedOffers: [
        { publishedUnitPrices: [{ unit: "second", amount: 44, per: 1 }] },
        { publishedUnitPrices: [] },
      ],
    },
  ])
  expect(snapshot.data[2]?.publishedOffers?.[0]?.quotaPricing).toBeUndefined()
  expect(snapshot.data[1]?.presentation).toBeUndefined()
})

it.each([
  { models: null, groups: [] },
  { models: [], groups: null },
  { models: [{ model: " " }], groups: [] },
  { models: [], groups: [{ code: "..", models: [] }] },
  { models: [], groups: [{ code: "ok", models: ["*"] }] },
])(
  "rejects unsafe or incomplete catalog responses %#",
  async ({ models, groups }) => {
    const serve = (data: unknown) => HttpResponse.json({ code: 0, data })
    server.use(
      http.get(origin + "/api/user/models", () => serve(models)),
      http.get(origin + "/api/user/groups", () => serve(groups)),
      http.get(origin + "/api/user/groups/ok", () =>
        serve({ code: "wrong", pricing: [] }),
      ),
    )
    await expect(
      getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.providerModelCatalog!.fetchPricing({}),
    ).rejects.toThrow("Invalid GPT-GOD response")
  },
)
it("rejects a failed public envelope even when arrays are present", async () => {
  server.use(
    http.get(origin + "/api/user/models", () =>
      HttpResponse.json({ code: -1, data: [] }),
    ),
    http.get(origin + "/api/user/groups", () =>
      HttpResponse.json({ code: 0, data: [] }),
    ),
  )
  await expect(
    getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.providerModelCatalog!.fetchPricing({}),
  ).rejects.toThrow("Invalid GPT-GOD response")
})
it("does not infer charges from incomplete tiers, missing prices or unsupported units", () => {
  const models = ["partial", "unknown", "unit", "empty"].map((model) => ({
    model,
  }))
  const catalog = createGptGodCatalog({
    models,
    groups: [
      {
        summary: { code: "a", name: "", models: ["*"], is_default: true },
        detail: {
          multiplier: 1,
          pricing: [
            null,
            {
              model: "partial",
              billing_type: "official",
              tiers: [null, {}, { min: 1, input_credits: 4 }],
            },
            { model: "unknown", billing_type: "unknown", input_price: 1 },
            {
              model: "unit",
              billing_type: "times",
              price_unit: "hour",
              input_price: 1,
            },
            { model: "empty", billing_type: "token" },
          ],
        },
      },
    ],
  })
  expect(
    catalog.data.map(
      (model) => model.publishedOffers?.[0]?.publishedUnitPrices,
    ),
  ).toEqual([
    [expect.objectContaining({ amount: 4, meter: "input" })],
    [],
    [],
    [],
  ])
})
