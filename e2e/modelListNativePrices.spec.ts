import type { BrowserContext } from "@playwright/test"

import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  type ModelPricing,
  type PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const MODEL_LIST_URL = "https://native-pricing.example.com"

async function seedModelListAccount(
  context: BrowserContext,
  models: ModelPricing[],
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
    groups: { default: { desc: "Default", ratio: 1 } },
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

  const cnyPrices = page.getByRole("switch", { name: "CNY prices" })
  if (!(await cnyPrices.isChecked())) await cnyPrices.click()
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
  await expect(
    page.getByRole("heading", { name: "Compare model prices" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "currency-and-native-price", level: 2 }),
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
