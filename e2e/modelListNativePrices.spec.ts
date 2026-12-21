import type { BrowserContext } from "@playwright/test"

import { qulink } from "~/features/DevPanel/modelCardCatalogResponses"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  type ModelPricing,
  type PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const MODEL_LIST_URL = "https://native-pricing.example.com"

test("keeps narrow route switches above five token rates and a single request price", async ({
  context,
  extensionId,
  page,
}) => {
  const origin = "https://qulink.cyou"
  const modelName = "mixed-billing"
  const quotes = [
    { ...qulink[0], model_name: modelName },
    {
      model_name: modelName,
      route_choice: "P93066",
      provider_name: "P93066",
      points_enabled: true,
      billing_type: "per_call",
      billing_mode: "fixed",
      price_currency: "POINTS",
      price_unit: "per_call",
      points_fixed_price: 0.432,
    },
  ]
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", (route) => {
    const path = new URL(route.request().url()).pathname
    const data = path === "/api/dist/marketplace/models" ? quotes : []
    return route.fulfill({ json: { success: true, data } })
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "mixed-routes",
      site_url: origin,
      site_type: SITE_TYPES.QULINK,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=fixture" },
    }),
  ])
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 420, height: 1220 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=mixed-routes#models`,
  )
  await waitForExtensionRoot(page)
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: modelName }) })
  const request = card.getByRole("button", { name: /^P93066/ })
  const rates = card.locator('[data-slot="model-rate"]:visible')
  for (const count of [5, 1]) {
    await expect(rates).toHaveCount(count)
    const button = await request.boundingBox()
    const price = await rates.first().boundingBox()
    expect(button!.y + button!.height).toBeLessThan(price!.y)
    if (count === 5) await request.click()
  }
})

test("finds a distant Qulink route and keeps its own latency and zero hit rate when folded", async ({
  context,
  page,
  extensionId,
}) => {
  const origin = "https://qulink.cyou"
  const modelName = "mixed-billing"
  const quotes = Array.from({ length: 18 }, (_, i) => ({
    ...qulink[i === 17 ? 1 : 0],
    model_name: modelName,
    route_choice: "Path" + String(i + 1).padStart(2, "0"),
    provider_name: "Path" + String(i + 1).padStart(2, "0"),
    median_ttft: i === 17 ? 85 : 1111 + i,
    cache_hit_rate: i === 17 ? 0 : 75 + i,
  }))
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", (route) => {
    const path = new URL(route.request().url()).pathname
    const data = path === "/api/dist/marketplace/models" ? quotes : []
    return route.fulfill({ json: { success: true, data } })
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "mixed-routes",
      site_url: origin,
      site_type: SITE_TYPES.QULINK,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=fixture" },
    }),
  ])

  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    "chrome-extension://" +
      extensionId +
      "/options.html?accountId=mixed-routes#models",
  )
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const extra = display.getByRole("button", { name: /14.*Expand/ })
  await expect(extra).toBeVisible()
  await expect(display).toContainText("Cache hit rate 75%")
  await display.getByRole("combobox", { name: /Quote route/ }).click()
  await page.locator("input:visible").last().fill("Path18")
  await page.getByRole("option", { name: /Path18/ }).click()
  await expect(extra).toHaveAttribute("aria-expanded", "false")
  const current = display.getByRole("button", { name: /^Path18/ }).first()
  await expect(current).toHaveAttribute("aria-pressed", "true")
  await expect(display).toContainText("Median time to first token 85 ms")
  await expect(display).toContainText("Cache hit rate 0%")
})

async function seedModelListAccount(
  context: BrowserContext,
  models: ModelPricing[],
  groups: Record<string, { desc: string; ratio: number }> = {
    default: { desc: "Default", ratio: 1 },
  },
) {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "native-pricing-account",
      site_name: "Native Pricing Account",
      site_url: MODEL_LIST_URL,
      account_info: {
        id: "51",
        username: "model-user",
        access_token: "model-token",
      },
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_URL,
    models: models.map((model) => model.model_name),
    pricingModels: models,
    groups,
  })
}

async function prepareVisualCapture(
  page: Parameters<typeof captureVisualViews>[0]["page"],
) {
  await page.mouse.move(0, 0)
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
}

function model(
  modelName: string,
  overrides: Partial<ModelPricing> = {},
): ModelPricing {
  return {
    model_name: modelName,
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: ["default"],
    supported_endpoint_types: [],
    ...overrides,
  }
}

function nativeUnitModel(
  modelName: string,
  overrides: Partial<ModelPricing>,
): ModelPricing & { billing_mode: "tiered_expr" } {
  return {
    ...model(modelName, overrides),
    billing_mode: "tiered_expr",
  }
}

const pointsPerImage = {
  asset: {
    kind: "quota" as const,
    id: "native-points",
    label: "Points",
    displayScale: 1,
    displayLabel: "points",
  },
  meter: "image" as const,
  unit: "image" as const,
  amount: 12,
  per: 1,
}

const nativeMeterRates = [
  { meter: "input", unit: "token", amount: 2, per: 1_000_000 },
  { meter: "output", unit: "token", amount: 8, per: 1_000_000 },
  { meter: "cacheRead", unit: "token", amount: 0.5, per: 1_000_000 },
  { meter: "videoSeconds", unit: "second", amount: 3, per: 1 },
  { meter: "characters", unit: "character", amount: 2, per: 1_000 },
  { meter: "pages", unit: "page", amount: 4, per: 1 },
  {
    meter: "outputMegapixels",
    unit: "megapixel",
    amount: 5,
    per: 1,
  },
  { meter: "searchUnits", unit: "search-unit", amount: 1, per: 1 },
].map((rate) => ({
  asset: pointsPerImage.asset,
  ...rate,
})) as PublishedUnitPrice[]

const nativeOnlyPriceMetadata = {
  source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
  precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
}

test("renders native unit pricing variants", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const names = [
    "normal-currency",
    "native-price-only",
    "currency-and-native-price",
    "very-small-currency",
    "unknown-unit",
    "explicit-zero-currency",
    "native-cny-currency",
    "multiple-native-meters",
  ]
  const models: ModelPricing[] = [
    model(names[0]!),
    nativeUnitModel(names[1]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [pointsPerImage],
    }),
    model(names[2]!, {
      publishedUnitPrices: [pointsPerImage],
    }),
    nativeUnitModel(names[3]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 0.0000001,
          per: 1_000_000,
        },
      ],
    }),
    nativeUnitModel(names[4]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "image",
          unit: "fortnight",
          amount: 2,
          per: 1,
        } as unknown as PublishedUnitPrice,
      ],
    }),
    nativeUnitModel(names[5]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 0,
          per: 1_000_000,
        },
      ],
    }),
    nativeUnitModel(names[6]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "CNY" },
          meter: "outputImage",
          unit: "image",
          amount: 0.25,
          per: 1,
        },
      ],
    }),
    nativeUnitModel(names[7]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: nativeMeterRates,
      publishedOffers: [
        {
          scope: { kind: "reference", id: "image", label: "Image offer" },
          billingType: 0,
          publishedUnitPrices: [pointsPerImage],
        },
        {
          scope: { kind: "reference", id: "video", label: "Video offer" },
          billingType: 0,
          publishedUnitPrices: [
            {
              ...pointsPerImage,
              meter: "videoSeconds",
              unit: "second",
              amount: 4,
            },
          ],
        },
      ],
    }),
  ]

  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, models)
  await page.setViewportSize({ width: 1440, height: 2200 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "native-pricing-account" },
    expectations: {
      sourceLabel: "Native Pricing Account",
      totalModels: models.length,
      modelNames: names,
    },
  })

  for (const name of names)
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible()
  const normalCurrencyCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "normal-currency", exact: true }),
  })
  await expect(normalCurrencyCard.getByText(/Request/)).toHaveCount(0)
  await expect(page.getByText(/12 points \/ image/)).toHaveCount(2)
  await expect(page.getByText("Image offer", { exact: true })).toHaveCount(0)
  await expect(page.getByText(/\$0\.0000001\/M/)).toBeVisible()
  await expect(page.getByText(/\$0\/M/)).toBeVisible()
  await expect(page.getByText(/¥0\.25 \/ image/)).toBeVisible()
  await expect(page.getByText(/3 points \/ s/)).toBeVisible()
  await expect(page.getByText(/0\.002 points \/ character/)).toBeVisible()
  await expect(page.getByText(/4 points \/ page/)).toBeVisible()
  await expect(page.getByText(/5 points \/ megapixel/)).toBeVisible()
  await expect(page.getByText(/1 points \/ unit/)).toBeVisible()
  await expect(
    page.getByText("Unrecognized pricing unit", { exact: true }),
  ).toBeVisible()
  await expect(page.getByText(/fortnight|undefined/)).toHaveCount(0)
  await expect(
    page.getByText("Pricing data has not been retrieved yet.", { exact: true }),
  ).toHaveCount(0)

  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })

  await openModelListEditor(page, "view")
  const currency = page.getByRole("combobox", { name: "Price currency" })
  await currency.click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await expect(currency).toHaveText("CNY (¥)")
  await closeModelListEditor(page)
  await expect(page.getByText(/¥14\.00\/M/).first()).toBeVisible()
  await expect(page.getByText(/¥0\.0000007\/M/)).toBeVisible()
  await expect(page.getByText(/¥0\/M/)).toBeVisible()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states-cny",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })

  const chinesePage = await context.newPage()
  await forceExtensionLanguage(chinesePage, "zh-CN")
  await chinesePage.goto(page.url())
  await chinesePage.setViewportSize({ width: 390, height: 2200 })
  await expect(chinesePage.getByText(/¥0\.25 \/ 张/)).toBeVisible()
  await expect(
    chinesePage.getByText("计费单位未识别", { exact: true }),
  ).toBeVisible()
  await chinesePage
    .getByRole("textbox", { name: "搜索模型" })
    .fill("multiple-native-meters")
  await expect(
    chinesePage.getByRole("heading", {
      name: "multiple-native-meters",
      exact: true,
    }),
  ).toBeVisible()
  await prepareVisualCapture(chinesePage)
  await captureVisualViews({
    page: chinesePage,
    ready: chinesePage.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states-zh-narrow",
    extensionDir,
    views: [{ id: "zh-narrow", width: 390, height: 2200, theme: "light" }],
    useConfiguredViews: false,
  })
  await chinesePage.close()

  await page
    .getByRole("button", { name: "View 2 offers", exact: true })
    .first()
    .click()
  await expect(page.getByText("Image offer", { exact: true })).toBeVisible()
  await expect(page.getByText("Video offer", { exact: true })).toBeVisible()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-expanded-offers",
    extensionDir,
    views: [{ id: "expanded", width: 1440, height: 2200, theme: "light" }],
  })

  const sortBy = page.getByRole("combobox").filter({ hasText: "Default Order" })
  await sortBy.click()
  await page
    .getByRole("option", { name: "Price: Low to High", exact: true })
    .click()
  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .first()
    .click()
  await openModelListEditor(page, "scenario")
  await expect(
    page.getByRole("heading", { name: "Compare model prices" }),
  ).toBeVisible()
  await closeModelListEditor(page)
  await expect(
    page.getByRole("heading", { name: "currency-and-native-price", level: 2 }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "native-price-only", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "unknown-unit", exact: true }),
  ).toBeVisible()
  const nativeOnlyComparison = page.getByRole("region", {
    name: /native-price-only/,
  })
  await expect(nativeOnlyComparison).toContainText("image")
  await expect(nativeOnlyComparison).not.toContainText(
    /Token-based billing|No usable rate is available for (Input|Output)/,
  )
  const unknownUnitComparison = page.getByRole("region", {
    name: /unknown-unit/,
  })
  await expect(unknownUnitComparison).toContainText("Unrecognized pricing unit")
  await expect(unknownUnitComparison).not.toContainText(
    /Token-based billing|No usable rate is available for (Input|Output)/,
  )
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-compare-sorted",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })
})

test("shows complete route schedules in expanded price comparison", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const conditionalRoutePlan = {
    usageMode: "tokens" as const,
    groupMultiplier: "included" as const,
    rates: {
      input: {
        amount: 2,
        currency: "USD" as const,
        unit: "token" as const,
        per: 1_000_000,
      },
      output: {
        amount: 8,
        currency: "USD" as const,
        unit: "token" as const,
        per: 1_000_000,
      },
    },
    rules: [
      {
        id: "long-context",
        conditions: [
          {
            kind: "range" as const,
            axis: "inputTokens" as const,
            min: 128_000,
          },
        ],
        rates: {
          input: {
            amount: 1,
            currency: "USD" as const,
            unit: "token" as const,
            per: 1_000_000,
          },
        },
      },
    ],
    source: { kind: "catalog" as const },
    issues: [],
  }
  const routeModel = model("conditional-route-model", {
    enable_groups: ["default", "economy"],
    publishedOffers: ["default", "economy"].map((id) => ({
      scope: {
        kind: "route" as const,
        id,
        label: id === "default" ? "Default route" : "Economy route",
      },
      pricingPlan: conditionalRoutePlan,
      billingType: 0 as const,
    })),
  })

  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, [routeModel], {
    default: { desc: "Default", ratio: 1 },
    economy: { desc: "Economy", ratio: 1 },
  })
  await page.setViewportSize({ width: 1440, height: 1900 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "native-pricing-account" },
    expectations: {
      sourceLabel: "Native Pricing Account",
      totalModels: 1,
      modelNames: [routeModel.model_name],
    },
  })

  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "conditional-route-model", level: 2 }),
  ).toBeVisible()
  await page.getByRole("button", { name: /^2 routes.*Expand$/ }).click()
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await closeModelListEditor(page)
  await expect(page.getByText("¥20.4932").first()).toBeVisible()
  const routes = page.getByRole("region", { name: "Compare routes" })
  const current = routes
    .getByRole("listitem")
    .filter({ hasText: "Default route" })
  const economy = routes
    .getByRole("listitem")
    .filter({ hasText: "Economy route" })
  await expect(current.getByText(/128000–∞ tokens/)).toBeVisible()
  await expect(economy.getByText(/128000–∞ tokens/)).toBeHidden()
  await economy.getByText("Conditional pricing", { exact: true }).click()
  for (const route of [current, economy]) {
    const rates = route.getByRole("definition")
    await expect(rates.filter({ hasText: "CNY: ¥14.0000/M" })).toBeVisible()
    await expect(rates.filter({ hasText: "CNY: ¥56.0000/M" })).toBeVisible()
    await expect(
      route.getByText(/CNY: ¥7\.0000 \/ million tokens/),
    ).toBeVisible()
    await expect(route.getByText(/128000–∞ tokens/)).toBeVisible()
  }
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-route-compare-expanded",
    extensionDir,
    views: [{ id: "desktop", width: 1440, height: 1900, theme: "light" }],
  })
})
