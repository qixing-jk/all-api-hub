import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import {
  createModelListFilterPipeline,
  getModelBillingGroupCandidates,
} from "~/features/ModelList/filtering/modelFiltering"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  fetchChannels,
  fetchInferenceOrigin,
} from "~/services/apiService/foxcode/catalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import { calculateModelPrice } from "~/services/models/utils/modelPricing"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"

const origin = "https://foxcode.rjj.cc"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId: "user" },
}
beforeEach(async () => {
  const boundary = installCookieTransport()
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "foxcode.rjj.cc", name: "auth_token" },
  ])
  server.use(
    http.get(`${origin}/api/auth/me`, () =>
      HttpResponse.json({
        success: true,
        data: { user: { id: "user", name: "Work" } },
      }),
    ),
    http.get(`${origin}/api/system-config/public/model_square_config`, () =>
      HttpResponse.json({
        success: true,
        data: {
          config: {
            channels: [
              {
                key: "official",
                name: "Official",
                models: ["claude", "unknown"],
                groupKeys: ["anthropic"],
                quotaMultiplier: 0.125,
                groupOverrides: {},
              },
              {
                key: "discount",
                name: "Discount",
                models: ["claude", "image"],
                groupKeys: ["openai"],
                quotaMultiplier: 4,
                groupOverrides: {},
              },
            ],
          },
        },
      }),
    ),
    http.get(`${origin}/api/model-pricing`, () =>
      HttpResponse.json({
        success: true,
        data: {
          pricing: {
            claude: {
              times: false,
              input: 3,
              output: 15,
              cacheRead: 0.3,
              cacheWrite: 3.75,
            },
            image: { times: true, perCall: 0.25 },
          },
        },
      }),
    ),
  )
})
afterEach(() => vi.restoreAllMocks())

it.each([
  {},
  {
    channels: [
      { key: "same", models: [] },
      { key: "same", models: [] },
    ],
  },
  { channels: [{ key: "bad", models: [null] }] },
])("rejects malformed channel configuration", async (config) => {
  server.use(
    http.get(`${origin}/api/system-config/public/model_square_config`, () =>
      HttpResponse.json({ success: true, data: { config } }),
    ),
  )
  await expect(fetchChannels(request)).rejects.toMatchObject({
    code: "JSON_PARSE_ERROR",
  })
})

it.each([
  { description: "missing price row", entry: undefined },
  { description: "missing times flag", entry: { input: 3, output: 15 } },
  { description: "nonboolean times flag", entry: { times: "false" } },
])(
  "keeps $description visible under either billing filter",
  async ({ entry }) => {
    server.use(
      http.get(`${origin}/api/model-pricing`, () =>
        HttpResponse.json({
          success: true,
          data: {
            pricing: {
              claude: { times: false },
              image: { times: true },
              unknown: entry,
            },
          },
        }),
      ),
    )
    const pricing =
      await getSiteTypeCapabilities(
        "foxcode",
      ).account!.modelPricing!.fetchPricing(request)
    const prepared = prepareModelListSource({
      source: createAccountSource(buildModelListAccountFixture("foxcode")),
      pricing,
    })
    const items = prepared.items.map((item) => ({
      ...item,
      comparableModelIdentity: {
        key: `exact:${item.model.model_name}`,
        displayName: item.model.model_name,
      },
      resolvedVendor: { state: "unknown" as const },
    }))
    for (const [billingMode, knownModel] of [
      [MODEL_LIST_BILLING_MODES.PER_CALL, "image"],
      [MODEL_LIST_BILLING_MODES.TOKEN_BASED, "claude"],
    ] as const) {
      const filtered = createModelListFilterPipeline({
        items,
        filters: {
          searchTerm: "",
          selectedBillingMode: billingMode,
          selectedGroups: [],
          selectedModelCapabilities: [],
        },
        supportsModelCapabilityFilter: false,
        isAllAccounts: false,
        accountFilterAccountIds: [],
        getGroupCandidates: () => undefined,
      })
        .forVendor(MODEL_VENDOR_FILTER_VALUES.All)
        .getFilteredModels()
      expect(filtered.map((item) => item.model.model_name).sort()).toEqual([
        knownModel,
        "unknown",
      ])
      const quotes = calculateModelListPrices({
        rawItems: filtered,
        getGroupCandidates: (item) =>
          getModelBillingGroupCandidates(item, undefined, billingMode),
        comparisonCurrency: CURRENCIES.USD,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
      })
      expect(
        quotes.find((item) => item.model.model_name === "unknown"),
      ).toMatchObject({
        model: { price_metadata: { billing_mode_known: false } },
        effectiveOffer: { scope: { kind: "route", id: "official" } },
        activeGroupContext: { actionGroups: ["official"] },
        calculatedPrice: { kind: "unavailable" },
      })
    }
  },
)

it("preserves channel labels and explicitly unavailable multipliers", async () => {
  server.use(
    http.get(`${origin}/api/system-config/public/model_square_config`, () =>
      HttpResponse.json({
        success: true,
        data: {
          channels: [
            {
              key: "localized",
              name: { "zh-CN": "本地" },
              models: [],
              groupKey: "openai",
            },
            { key: "fallback", models: [], quotaMultiplier: 0 },
          ],
        },
      }),
    ),
  )
  expect(await fetchChannels(request)).toMatchObject([
    { key: "localized", name: "本地", protocols: ["openai"] },
    { key: "fallback", name: "fallback", quotaMultiplier: undefined },
  ])
})

it.each([
  {},
  { defaultKey: "missing", endpoints: [] },
  ...[
    "bad-url",
    "http://inference.example",
    "https://user:password@inference.example",
    "https://inference.example?token=private",
  ].map((baseUrl) => ({
    defaultKey: "primary",
    endpoints: [{ key: "primary", baseUrl }],
  })),
])(
  "rejects invalid inference routes before projecting credentials",
  async (data) => {
    server.use(
      http.get(`${origin}/api/system-config/public/api_endpoint_config`, () =>
        HttpResponse.json({ success: true, data }),
      ),
    )
    await expect(fetchInferenceOrigin(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  },
)

it("rejects missing pricing instead of inventing rates", async () => {
  server.use(
    http.get(`${origin}/api/model-pricing`, () =>
      HttpResponse.json({ success: true, data: {} }),
    ),
  )
  await expect(
    getSiteTypeCapabilities("foxcode").account!.modelPricing!.fetchPricing(
      request,
    ),
  ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
})

it("projects native USD token and request rates with channel multipliers through the shared calculator", async () => {
  const catalog =
    await getSiteTypeCapabilities(
      "foxcode",
    ).account!.modelPricing!.fetchPricing(request)
  expect(catalog.model_list_source).toMatchObject({
    kind: "provider-catalog",
    supportsPricing: true,
  })
  expect(catalog.groupRatios).toEqual({ official: 8, discount: 0.25 })
  expect(
    catalog.data.find((model) => model.model_name === "claude")
      ?.publishedOffers,
  ).toMatchObject([
    { scope: { id: "official" }, supportedEndpointTypes: ["anthropic"] },
    { scope: { id: "discount" }, supportedEndpointTypes: ["openai"] },
  ])
  const model = catalog.data.find((model) => model.model_name === "claude")!
  expect(model.price_metadata?.precision).toBe("exact")
  expect(
    calculateModelPrice(model, catalog.groupRatios.official!),
  ).toMatchObject({
    usdPerMillionTokens: {
      input: 24,
      output: 120,
      cacheRead: 2.4,
      cacheWrite: 30,
    },
  })
  expect(
    calculateModelPrice(model, catalog.groupRatios.discount!),
  ).toMatchObject({ usdPerMillionTokens: { input: 0.75, output: 3.75 } })
  expect(
    calculateModelPrice(
      catalog.data.find((model) => model.model_name === "image")!,
      0.25,
    ),
  ).toMatchObject({ usdPerCall: 0.0625 })
  expect(
    catalog.data.find((model) => model.model_name === "unknown")!.price_metadata
      ?.precision,
  ).toBe("unavailable")
})

it.each([
  { pricing: "missing multiplier", fields: {} },
  {
    pricing: "channel overrides",
    fields: { quotaMultiplier: 0.125, groupOverrides: { openai: {} } },
  },
])("quotes a known route when another has $pricing", async ({ fields }) => {
  server.use(
    http.get(`${origin}/api/system-config/public/model_square_config`, () =>
      HttpResponse.json({
        success: true,
        data: {
          config: {
            channels: [
              { key: "official", models: ["claude"], ...fields },
              { key: "discount", models: ["claude"], quotaMultiplier: 4 },
            ],
          },
        },
      }),
    ),
  )
  const pricing =
    await getSiteTypeCapabilities(
      "foxcode",
    ).account!.modelPricing!.fetchPricing(request)
  const prepared = prepareModelListSource({
    source: createAccountSource(buildModelListAccountFixture("foxcode")),
    pricing,
  })
  const claude = prepared.items.find(
    (item) => item.model.model_name === "claude",
  )!
  const weights = { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }
  const [quoted, unpriced] = calculateModelListPrices({
    rawItems: [
      {
        ...claude,
        comparableModelIdentity: { key: "exact:claude", displayName: "claude" },
        resolvedVendor: { state: "unknown" },
      },
    ],
    getGroupCandidates: () => undefined,
    expandGroups: true,
    comparisonCurrency: CURRENCIES.USD,
    priceComparisonWeights: weights,
    pricingScenario: { purpose: "token-index", usage: weights },
  }).sort((left, right) =>
    (left.comparisonGroup ?? "").localeCompare(right.comparisonGroup ?? ""),
  )

  expect(quoted).toMatchObject({
    effectiveOffer: {
      scope: { kind: "route", id: "discount" },
      multiplier: 0.25,
    },
    activeGroupContext: { actionGroups: ["discount"] },
    calculatedPrice: { quote: { status: "complete", amount: 0.75 } },
  })
  expect(unpriced).toMatchObject({
    effectiveOffer: { scope: { kind: "route", id: "official" } },
    activeGroupContext: { actionGroups: ["official"] },
    calculatedPrice: { kind: "unavailable" },
  })
})
