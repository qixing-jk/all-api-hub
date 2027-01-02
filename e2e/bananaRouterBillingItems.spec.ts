import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("shows 12-hour cache writes, SVG authoring, Seedream Pro buckets and video input surcharges", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  test.setTimeout(60_000)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const baseUrl = "https://bananarouter.com"
  const accountId = "banana-billing-items"

  const models = [
    {
      id: 1,
      modelCode: "billing-token-model",
      name: "billing-token-model",
      type: "llm",
      pricingShape: "token",
    },
    {
      id: 2,
      modelCode: "seedream-5-0",
      name: "seedream-5-0",
      type: "image",
      pricingShape: "volcengine_seedream_pro",
    },
    {
      id: 3,
      modelCode: "video-usage-model",
      name: "video-usage-model",
      type: "video",
      pricingShape: "video_usage",
    },
    {
      id: 5,
      modelCode: "single-route-model",
      name: "single-route-model",
      type: "llm",
      pricingShape: "token",
    },
  ]
  await context.route(`${baseUrl}/api/user/profile`, (route) =>
    route.fulfill({ json: { id: 1, username: "e2e-user", balance: 1 } }),
  )
  await context.route(`${baseUrl}/api/models`, (route) =>
    route.fulfill({
      json: models.map(({ id, modelCode, name, type, pricingShape }) => ({
        id,
        modelCode,
        name,
        type,
        vendor: "fixture",
        adapterType: type === "llm" ? "gemini" : "openai",
        aliases: [],
        allowedPricingShapes: [pricingShape],
      })),
    }),
  )
  await context.route(`${baseUrl}/api/tokens/group-options`, (route) =>
    route.fulfill({
      json: {
        groups: [
          {
            id: 1,
            modelId: 1,
            modelCode: "billing-token-model",
            code: "billing-token-model",
            name: "billing-token-model",
            pricingShape: "token",
            billingType: "per_token",
            priceInputTokens: 20,
            priceOutputTokens: 120,
            priceCacheWrite12hTokens: 5,
            priceSvgInputTokens: 8,
            priceSvgOutputTokens: 40,
            priceInput200kTokens: 40,
            priceOutput200kTokens: 240,
            priceCacheWrite12h200kTokens: 10,
          },
          {
            id: 4,
            modelId: 1,
            modelCode: "billing-token-model",
            code: "billing-token-premium",
            name: "Premium",
            pricingShape: "token",
            billingType: "per_token",
            priceInputTokens: 40,
            priceOutputTokens: 240,
            priceCacheWrite12hTokens: 10,
            priceSvgInputTokens: 16,
            priceSvgOutputTokens: 80,
          },
          {
            id: 2,
            modelId: 2,
            modelCode: "seedream-5-0",
            code: "seedream-5-0",
            name: "seedream-5-0",
            pricingShape: "volcengine_seedream_pro",
            billingType: "per_call",
            priceInputImage: 0.018,
            inputImageFreeCount: 1,
            priceSeedreamProSingleLow: 0.27,
            priceSeedreamProSingleHigh: 0.54,
            priceSeedreamProSingleUltra: 0.81,
            priceSeedreamProLayerLow: 0.135,
            priceSeedreamProLayerHigh: 0.27,
            priceSeedreamProLayerUltra: 0.405,
          },
          {
            id: 6,
            modelId: 5,
            modelCode: "single-route-model",
            code: "single-route-model",
            name: "single-route-model",
            pricingShape: "token",
            billingType: "per_token",
            priceInputTokens: 10,
            priceOutputTokens: 50,
            priceCacheReadTokens: 0.5,
          },
          {
            id: 3,
            modelId: 3,
            modelCode: "video-usage-model",
            code: "video-usage-model",
            name: "video-usage-model",
            pricingShape: "video_usage",
            billingType: "per_call",
            price768pPerSec: 0.28,
            price2kPerSec: 0.44,
            priceInputVideo768pPerSec: 0.28,
            priceInputVideo2kPerSec: 0.44,
            priceInputImage: 0.12,
            inputImageFreeCount: 5,
          },
        ],
      },
    }),
  )
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: accountId,
      site_name: "BananaRouter",
      site_type: SITE_TYPES.BANANAROUTER,
      site_url: baseUrl,
      exchange_rate: 7.2,
    }),
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId },
    expectations: { totalModels: 4 },
  })

  const cardForModel = (modelName: string) =>
    page
      .locator("[data-model-row-key]")
      .filter({
        has: page.getByRole("heading", { name: modelName, exact: true }),
      })
      .first()
      .locator('[data-slot="card"]')

  const modelSearch = page.getByRole("textbox", {
    name: "Search Models",
    exact: true,
  })
  const tokenCard = cardForModel("billing-token-model")
  const tokenRates = tokenCard.getByRole("table", { name: "Price tiers" })
  await expect(
    tokenRates.getByRole("columnheader", { name: /million tokens/ }),
  ).toBeVisible()
  const base = tokenRates.getByRole("row", { name: /Base rates/ })
  await expect(base).toContainText("12-hour cache write¥5.0000")
  await expect(base).toContainText("SVG authoring input¥8.0000")
  await expect(base).toContainText("SVG authoring output¥40.0000")
  const tokenDisclosure = tokenCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  await tokenDisclosure.click()
  await expect(tokenDisclosure).toHaveAttribute("aria-expanded", "true")
  await expect(tokenRates).toBeVisible()
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-billing-token-meters",
    extensionDir,
    views: [
      { id: "expanded-light-wide", width: 1536, height: 1200, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await tokenDisclosure.click()

  const seedreamCard = cardForModel("seedream-5-0")
  await modelSearch.fill("seedream-5-0")
  await expect(seedreamCard).toContainText("Image")
  await expect(seedreamCard).toContainText("¥0.135")
  await expect(seedreamCard).toContainText("Excess input image ¥0.0180 / image")
  await seedreamCard.getByRole("button", { name: "Details Expand" }).click()
  await expect(seedreamCard).toContainText("Image mode: Single image")
  await expect(seedreamCard).toContainText("Image pixel bucket: ≤ 2.61 MP")
  await expect(seedreamCard).toContainText("Image mode: Layer decomposition")
  const imageRates = seedreamCard.getByRole("table")
  await expect(imageRates.getByRole("columnheader")).toHaveCount(4)
  await expect(imageRates.getByRole("row")).toHaveCount(3)
  await expect(
    imageRates.getByRole("row", { name: /Layer decomposition/ }),
  ).toContainText("¥0.4050")
  await expect(
    imageRates.getByRole("row", { name: /Single image/ }),
  ).toContainText("¥0.8100")
  // A single-route card must render its schedule once; the details drawer no
  // longer repeats the route table under "Item prices".
  await expect(seedreamCard.getByText("View pricing source")).toHaveCount(1)
  await expect(seedreamCard.getByText("Item prices")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: seedreamCard,
    captureTarget: seedreamCard,
    id: "bananarouter-seedream-pro-buckets",
    beforeCapture: () =>
      page
        .getByText("Model data loaded successfully")
        .waitFor({ state: "hidden" }),
    extensionDir,
    views: [
      { id: "expanded-light-narrow", width: 390, height: 1450, theme: "light" },
      { id: "expanded-light-wide", width: 1536, height: 1600, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await seedreamCard.getByRole("button", { name: "Details Collapse" }).click()

  const videoCard = cardForModel("video-usage-model")
  await modelSearch.fill("video-usage-model")
  await expect(videoCard).toContainText(
    "Reference video 768p ¥0.2800/s · 2K ¥0.4400/s",
  )
  await expect(videoCard).toContainText("Excess input image ¥0.1200 / image")
  await expect(videoCard).toContainText(
    "Other unverified billing items are excluded from this estimate.",
  )
  await captureVisualViews({
    page,
    ready: videoCard,
    captureTarget: videoCard,
    id: "bananarouter-video-input-surcharges",
    extensionDir,
    views: [
      { id: "collapsed-light-wide", width: 1536, height: 900, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await modelSearch.fill("")
  await expect(tokenCard).toBeVisible()

  // Comparison (price-sort) mode uses route quotes. The main route price stays
  // in the published currency and the footnote converts that main value, so a
  // CNY source must never repeat `≈ ¥` under a CNY main price.
  const sortBy = page.getByRole("combobox").filter({ hasText: "Default Order" })
  await sortBy.click()
  await page
    .getByRole("option", { name: "Price: Low to High", exact: true })
    .click()
  await expect(tokenDisclosure).toHaveAttribute("aria-expanded", "false")
  await tokenDisclosure.click()
  await expect(tokenCard).toContainText("¥")
  await expect(tokenCard.getByText(/≈ \$/u).first()).toBeVisible()
  await expect(tokenCard.getByText(/≈ ¥/u)).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-compare-route-quotes",
    extensionDir,
    views: [
      { id: "compare-light-wide", width: 1536, height: 1200, theme: "light" },
    ],
    useConfiguredViews: false,
  })

  // With no conditional rates, the weighted breakdown is the entire panel.
  const singleRouteCard = cardForModel("single-route-model")
  await page
    .getByRole("textbox", { name: "Search Models", exact: true })
    .fill("single-route-model")
  await expect(singleRouteCard).toBeVisible()
  await singleRouteCard.getByRole("button", { name: "Details Expand" }).click()
  const breakdown = singleRouteCard.getByRole("region", {
    name: /Price breakdown/,
  })
  await expect(breakdown).toBeVisible()
  await openModelListEditor(page, "view")
  const currency = page.getByRole("combobox", { name: "Price currency" })
  await expect(currency).toHaveText("Original")
  await expect(breakdown).toContainText("Original ¥16.18")
  await expect(breakdown).toContainText("$1.388889 ×")
  await expect(breakdown).toContainText("$6.944444 ×")
  await currency.click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await closeModelListEditor(page)
  await expect(breakdown).toContainText("¥10 ×")
  await expect(breakdown).toContainText("¥50 ×")
  await expect(singleRouteCard.getByText("Base rates")).toHaveCount(0)
  await expect(singleRouteCard.getByText("Item prices")).toHaveCount(0)
  await expect(singleRouteCard.getByText("Compare routes")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: singleRouteCard,
    captureTarget: singleRouteCard,
    id: "bananarouter-compare-single-route-details",
    extensionDir,
    views: [
      {
        id: "compare-single-light-wide",
        width: 1536,
        height: 1400,
        theme: "light",
      },
    ],
    useConfiguredViews: false,
  })
})
