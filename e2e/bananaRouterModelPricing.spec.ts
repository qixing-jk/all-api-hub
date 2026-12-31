import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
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
  openPreviewTime,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("shows BananaRouter pricing shapes, currencies and failure recovery", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  test.setTimeout(process.env.AAH_VISUAL_CAPTURE_DIR ? 240_000 : 120_000)
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.text().includes("status of 401") &&
      message.location().url === "https://bananarouter.com/api/user/profile",
  })
  await forceExtensionLanguage(page, "en")
  const tokenModel = "gemini-3.1-pro-preview"
  await stubLlmMetadataIndex(context)
  await context.route(MODEL_METADATA_URL, (route) =>
    route.fulfill({
      json: {
        models: [
          {
            id: tokenModel,
            name: tokenModel,
            provider_id: "google",
            tool_call: true,
            reasoning: true,
          },
        ],
      },
    }),
  )
  const baseUrl = "https://bananarouter.com"
  const accountId = "banana-pricing"
  const desktopViewport = { width: 1536, height: 900 }
  await page.setViewportSize(desktopViewport)
  await page.emulateMedia({ reducedMotion: "reduce" })
  // The clock is shared by both language tabs. Only the wall time matters.
  await page.clock.setFixedTime(new Date("2026-12-04T02:00:00.000Z"))
  const models = [
    { id: 1, modelCode: tokenModel, shape: "token", type: "llm" },
    { id: 2, modelCode: "image-model", shape: "fixed_call", type: "image" },
    {
      id: 3,
      modelCode: "image-count-model",
      shape: "image_count",
      type: "image",
    },
    {
      id: 4,
      modelCode: "resolution-model",
      shape: "resolution_bucket",
      type: "image",
    },
    {
      id: 5,
      modelCode: "video-duration-model",
      shape: "video_duration",
      type: "video",
    },
    {
      id: 6,
      modelCode: "video-usage-model",
      shape: "video_usage",
      type: "video",
    },
    {
      id: 7,
      modelCode: "video-token-model",
      shape: "video_token",
      type: "video",
    },
    {
      id: 8,
      modelCode: "unpriced-image-model",
      shape: "image_count_unpriced",
      type: "image",
    },
    { id: 9, modelCode: "gpt-image-2", shape: "token", type: "image" },
  ]
  let profileResponseStatus = 200
  let emptyGroupOptions = false
  let profileRequestCount = 0
  let groupOptionsRequestCount = 0
  let modelCatalog = models.map(({ id, modelCode, shape, type }) => ({
    id,
    modelCode,
    name: modelCode,
    type,
    vendor: "fixture",
    adapterType: shape === "token" ? "gemini" : "openai",
    aliases: [],
    allowedPricingShapes: [shape],
  }))
  let fallbackRuntimeKeyRequests = 0
  context.on("request", (request) => {
    const requestUrl = new URL(request.url())
    if (requestUrl.origin === baseUrl && requestUrl.pathname === "/api/tokens")
      fallbackRuntimeKeyRequests += 1
  })
  await context.route(`${baseUrl}/api/user/profile`, (route) => {
    profileRequestCount += 1
    return route.fulfill({
      status: profileResponseStatus,
      json:
        profileResponseStatus === 401
          ? { error: { code: "UNAUTHORIZED", message: "Unauthorized" } }
          : { id: 1, username: "e2e-user", balance: 1 },
    })
  })
  await context.route(`${baseUrl}/api/models`, (route) =>
    route.fulfill({ json: modelCatalog }),
  )
  await context.route(`${baseUrl}/api/tokens/group-options`, (route) => {
    groupOptionsRequestCount += 1
    return route.fulfill({
      json: {
        groups: emptyGroupOptions
          ? []
          : [
              ...models.map(({ id, modelCode, shape }) => ({
                id,
                modelId: id,
                modelCode,
                code: modelCode,
                name: modelCode,
                pricingShape:
                  shape === "image_count_unpriced" ? "image_count" : shape,
                billingType: shape === "token" ? "token" : "per_call",
                ...(shape === "token"
                  ? {
                      ...(id === 9
                        ? {
                            priceInputTextTokens: 25,
                            priceInputImageTokens: 40,
                            priceOutputImageTokens: 150,
                            priceBadgeType: "discount",
                            priceBadgeDiscount: 96,
                            inputImageFreeCount: 5,
                          }
                        : {
                            priceInputTokens: 10,
                            priceOutputTokens: 50,
                          }),
                      ...(id === 1
                        ? {
                            pricePeakInputTokens: 20,
                            pricePeakOutputTokens: 80,
                            priceBadgeType: "discount",
                            priceBadgeDiscount: 40,
                            inputImageFreeCount: 5,
                          }
                        : {}),
                      priceCacheReadTokens: 0.5,
                      priceCacheWriteTokens: 12.5,
                      priceCacheWrite1hTokens: 20,
                      priceInput200kTokens: 20,
                      priceOutput200kTokens: 75,
                      priceCacheRead200kTokens: 1,
                    }
                  : shape === "image_count_unpriced"
                    ? {}
                    : shape === "resolution_bucket"
                      ? {
                          price05k: 0.2,
                          price1k: 0.35,
                          price2k: 0.6,
                          price4k: 1.1,
                        }
                      : shape === "video_duration"
                        ? {
                            price480pPerSec: 0.08,
                            price720pPerSec: 0.15,
                            price1080pPerSec: 0.25,
                          }
                        : shape === "video_usage"
                          ? {
                              price480pPerSec: 0.1,
                              price720pPerSec: 0.2,
                              priceInputVideo768pPerSec: 0.03,
                            }
                          : shape === "video_token"
                            ? {
                                priceVideoTokenSdNoVideo1m: 0.5,
                                priceVideoTokenSdVideo1m: 0.7,
                                priceVideoTokenHdNoVideo1m: 1,
                                priceVideoTokenHdVideo1m: 1.2,
                              }
                            : {
                                pricePerCall:
                                  shape === "image_count" ? 0.243 : 0.7,
                              }),
              })),
              {
                id: 4,
                modelId: 2,
                modelCode: "image-model",
                code: "standard",
                name: "Standard",
                pricingShape: "fixed_call",
                billingType: "per_call",
                pricePerCall: 1.4,
              },
              {
                id: 5,
                modelId: 1,
                modelCode: tokenModel,
                code: "premium",
                name: "Premium",
                pricingShape: "token",
                billingType: "token",
                priceInputTokens: 30,
                priceOutputTokens: 90,
                priceInput200kTokens: 40,
                priceOutput200kTokens: 100,
              },
              {
                id: 6,
                modelId: 6,
                modelCode: "video-usage-model",
                code: "unpriced-route",
                name: "Unpriced Route",
                pricingShape: "video_usage",
                billingType: "per_call",
              },
            ],
      },
    })
  })
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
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
    expectations: { totalModels: 9 },
  })
  const cardForModel = (modelName: string) =>
    page
      .locator("[data-model-row-key]")
      .filter({
        has: page.getByRole("heading", { name: modelName, exact: true }),
      })
      .first()
      .locator('[data-slot="card"]')
  const tokenCard = cardForModel(tokenModel)
  const fixedCard = cardForModel("image-model")
  const imageCard = cardForModel("image-count-model")
  const resolutionCard = cardForModel("resolution-model")
  const videoDurationCard = cardForModel("video-duration-model")
  const videoUsageCard = cardForModel("video-usage-model")
  const videoTokenCard = cardForModel("video-token-model")
  const unpricedImageCard = cardForModel("unpriced-image-model")
  const imageTokenCard = cardForModel("gpt-image-2")
  const modelSearch = page.getByRole("textbox", {
    name: "Search Models",
    exact: true,
  })
  const waitForModelToastToClear = () =>
    page
      .getByText("Model data loaded successfully")
      .waitFor({ state: "hidden" })
  const pricingResponsiveViews = [
    { id: "light-wide", width: 1536, height: 900, theme: "light" as const },
    { id: "dark-wide", width: 1536, height: 900, theme: "dark" as const },
    { id: "light-narrow", width: 480, height: 900, theme: "light" as const },
    { id: "dark-narrow", width: 480, height: 900, theme: "dark" as const },
  ]
  const quoteLayoutViews = [
    { id: "light-wide", width: 1536, height: 1000, theme: "light" as const },
    { id: "dark-wide", width: 1536, height: 1000, theme: "dark" as const },
    { id: "light-narrow", width: 480, height: 1600, theme: "light" as const },
    { id: "dark-narrow", width: 480, height: 1600, theme: "dark" as const },
    {
      id: "light-narrow-390",
      width: 390,
      height: 1600,
      theme: "light" as const,
    },
  ]
  const pricingDetailViews = [
    { id: "light-wide", width: 1536, height: 1600, theme: "light" as const },
    { id: "dark-wide", width: 1536, height: 1600, theme: "dark" as const },
    { id: "light-narrow", width: 480, height: 1600, theme: "light" as const },
    { id: "dark-narrow", width: 480, height: 1600, theme: "dark" as const },
  ]
  const currencyToggle = page.getByRole("switch", {
    name: "Conversion reference",
  })
  await openModelListEditor(page, "view")
  await expect(currencyToggle).toBeChecked()
  await closeModelListEditor(page)
  await expect(tokenCard).toContainText("1-hour cache write")
  const selectedRates = tokenCard
    .getByRole("table", { name: "Price tiers" })
    .first()
  await expect(selectedRates).toContainText("¥20.0000")
  await expect(selectedRates).toContainText("≈ $2.7778")
  await expect(tokenCard.getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "600",
  )
  await expect(tokenCard.getByText(/Peak rates on/)).toBeVisible()
  await expect(tokenCard.getByText("+13%~+50%")).toBeVisible()
  const rowPositions = () =>
    tokenCard
      .locator("button[aria-pressed]")
      .filter({ hasText: /Premium|gemini-3/ })
      .evaluateAll((rows) =>
        rows.map(
          (row) =>
            row.getBoundingClientRect().top -
            row.closest('[data-slot="card"]')!.getBoundingClientRect().top,
        ),
      )
  await page.setViewportSize({ width: 390, height: 1200 })
  const automaticPositions = await rowPositions()
  await page.setViewportSize(desktopViewport)
  await expect(tokenCard).toContainText("40% discount")
  await expect(tokenCard).toContainText("Free input images: 5")
  await modelSearch.fill("gpt-image-2")
  await expect(imageTokenCard).toContainText("96% discount")
  await expect(imageTokenCard).toContainText("Free input images: 5")
  await expect(imageTokenCard).toContainText(
    "Text input, image input, and image output are billed separately",
  )
  await expect(imageTokenCard).toContainText("Image input")
  await expect(imageTokenCard).toContainText("Image output tokens")
  await captureVisualViews({
    page,
    ready: imageTokenCard,
    captureTarget: imageTokenCard,
    id: "bananarouter-image-route-metadata",
    extensionDir,
    views: quoteLayoutViews,
    useConfiguredViews: false,
  })
  await modelSearch.fill("")
  const tokenCapabilities = tokenCard.getByRole("button", {
    name: "Model Capabilities",
  })
  const toolCalling = page.getByText("Tool Calling", { exact: true })
  await expect(tokenCapabilities).toBeVisible()
  await expect(tokenCapabilities).toHaveText("2")
  await expect(tokenCapabilities).toHaveCSS("border-style", "solid")
  await tokenCapabilities.click()
  await expect(toolCalling).toBeVisible()
  await captureVisualViews({
    page,
    ready: tokenCard,
    id: "bananarouter-capabilities-popover-a-wide",
    extensionDir,
    views: [{ id: "popover-wide", width: 1536, height: 900, theme: "light" }],
    useConfiguredViews: false,
    beforeCapture: waitForModelToastToClear,
  })
  // Capture blurs the trigger. Escape dismisses the popover even after refocus.
  await tokenCapabilities.press("Escape")
  await expect(tokenCapabilities).toHaveAttribute("aria-expanded", "false")
  await expect(toolCalling).toBeHidden()
  const groupQuotes = tokenCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  await expect(groupQuotes).toBeVisible()
  await expect(groupQuotes).toContainText("2 routes")
  await expect(tokenCard.getByText("Current", { exact: true })).toBeVisible()
  await expect(
    tokenCard.getByText("All routes (2)", { exact: true }),
  ).toBeVisible()
  // The card returns under the pointer after filtering. Keep the capabilities
  // popover from reopening above the keyboard-driven route preview.
  await modelSearch.hover()
  await modelSearch.fill("image-count-model")
  await expect(tokenCard).toBeHidden()
  await expect(imageCard.getByText("Current", { exact: true })).toBeVisible()
  await expect(
    imageCard.getByRole("combobox", { name: "Model group" }),
  ).toHaveCount(0)
  await modelSearch.fill("")
  await expect(tokenCard.getByText("Current", { exact: true })).toBeVisible()
  const premiumQuickSwitch = tokenCard.getByRole("button", {
    name: "Premium",
    exact: true,
  })
  await expect(premiumQuickSwitch).toBeVisible()
  const currentRoute = tokenCard.getByRole("button", {
    name: tokenModel,
    exact: true,
    pressed: true,
  })
  await expect(currentRoute).not.toContainText("¥")
  await expect(premiumQuickSwitch).not.toContainText("¥")
  await expect(selectedRates).toContainText("¥0.5000")
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-route-default-a-wide",
    extensionDir,
    views: quoteLayoutViews,
    useConfiguredViews: false,
    beforeCapture: waitForModelToastToClear,
  })
  await premiumQuickSwitch.focus()
  await page.keyboard.press("Tab")
  const preview = page.getByRole("dialog", { name: /Compare routes.*Premium/ })
  await expect(preview).toContainText("¥30.00/M")
  await expect(preview).toContainText("¥90.00/M")
  await expect(preview).toContainText(
    "Only on the current route: Cache read · Cache write · 1-hour cache write",
  )
  const badge = tokenCard.getByRole("button", {
    name: /Compare routes.*Premium/,
  })
  await expect(badge).toBeFocused()
  await page.keyboard.press("Enter")
  await captureVisualViews({
    page,
    extensionDir,
    ready: preview,
    id: "bananarouter-keyboard-preview",
    beforeCapture: waitForModelToastToClear,
  })
  await page.keyboard.press("Escape")
  await expect(preview).toBeHidden()
  await expect(badge).toBeFocused()
  await expect(premiumQuickSwitch).toHaveAttribute("aria-pressed", "false")
  await premiumQuickSwitch.click()
  await expect(premiumQuickSwitch).toHaveAttribute("aria-pressed", "true")
  await page.setViewportSize({ width: 390, height: 1200 })
  await expect(tokenCard.getByText("-33%~-11%")).toBeVisible()
  expect(await rowPositions()).toEqual(automaticPositions)
  await page.setViewportSize(desktopViewport)
  await expect(
    tokenCard.getByText("Premium", { exact: true }).first(),
  ).toBeVisible()
  await expect(tokenCard.getByText("Current", { exact: true })).toBeVisible()
  await expect(selectedRates).toContainText("¥30.0000")
  await expect(selectedRates).toContainText("≈ $4.1667")
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-route-premium-a-wide",
    extensionDir,
    views: [{ id: "premium-wide", width: 1536, height: 900, theme: "light" }],
    useConfiguredViews: false,
    beforeCapture: waitForModelToastToClear,
  })
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme-density", "compact"),
  )
  await expect(selectedRates).toBeVisible()
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-quote-layout-compact",
    extensionDir,
    views: [
      { id: "compact-light-wide", width: 1536, height: 1000, theme: "light" },
      { id: "compact-dark-wide", width: 1536, height: 1000, theme: "dark" },
      { id: "compact-light-narrow", width: 480, height: 1600, theme: "light" },
      { id: "compact-dark-narrow", width: 480, height: 1600, theme: "dark" },
    ],
    useConfiguredViews: false,
  })
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme-density", "default"),
  )
  await expect(selectedRates).toBeVisible()
  await captureVisualViews({
    page,
    ready: tokenCard,
    captureTarget: tokenCard,
    id: "bananarouter-quote-layout-boundary",
    extensionDir,
    views: [
      { id: "below-720-1040", width: 1040, height: 1200, theme: "light" },
      { id: "at-720-1057", width: 1057, height: 1200, theme: "light" },
      { id: "above-720-1070", width: 1070, height: 1200, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await modelSearch.fill("")
  await groupQuotes.click()
  const groupRows = tokenCard.getByRole("list", {
    name: "million tokens",
    exact: true,
  })
  await expect(groupRows).toContainText("Premium")
  const resetRoute = tokenCard.getByRole("button", {
    name: "Restore auto",
  })
  const captureExpanded = (state: string, card = tokenCard) =>
    captureVisualViews({
      page,
      ready: card,
      captureTarget: card,
      id: `bananarouter-expanded-${state}`,
      beforeCapture: () =>
        page
          .locator("[data-group-change-highlight]")
          .first()
          .waitFor({ state: "hidden" }),
      extensionDir,
      views: [
        { id: "desktop", width: 1536, height: 1600, theme: "light" },
        { id: "narrow", width: 390, height: 2300, theme: "light" },
        { id: "dark", width: 1100, height: 1700, theme: "dark" },
      ],
    })
  const routeBand = tokenCard.getByRole("region", { name: "Compare routes" })
  const lockedStatus = routeBand.getByText("Pinned · Premium")
  await expect(lockedStatus).toBeVisible()
  const clock = page.getByRole("region", { name: "Preview prices" })
  const previewTime = await openPreviewTime(clock)
  await previewTime.fill("00:30")
  await expect(lockedStatus).toBeVisible()
  const alternative = groupRows
    .getByRole("listitem")
    .filter({ hasText: tokenModel })
  await expect(alternative).toContainText("¥10.00/M")
  await expect(alternative).toContainText("-67%")
  await captureExpanded("locked-off-peak")
  await clock.getByRole("button", { name: "Back to now" }).click()
  await clock
    .getByRole("button", { name: "Adjust time", expanded: true })
    .click()
  await expect(lockedStatus).toBeVisible()
  await expect(alternative).toContainText("¥20.00/M")
  await expect(alternative).toContainText("-33%")
  const lockedColor = await lockedStatus.evaluate(
    (node) => getComputedStyle(node).color,
  )
  const tiers = tokenCard.getByRole("table", { name: "Price tiers" })
  await expect(tiers).toHaveCount(1)
  await expect(tiers).toContainText("¥100.0000")
  await expect(tiers).not.toContainText("Asia/Shanghai")
  await captureExpanded("locked")
  await resetRoute.click()
  await expect(tokenCard.getByText("Current", { exact: true })).toBeVisible()
  await expect(premiumQuickSwitch).toBeVisible()
  await expect(groupQuotes).toHaveAttribute("aria-expanded", "true")
  await groupQuotes.click()
  await expect(groupQuotes).toHaveAttribute("aria-expanded", "false")
  await groupQuotes.click()
  await expect(resetRoute).toHaveCount(0)
  const automatic = routeBand.getByText(`Auto · ${tokenModel}`)
  await expect(automatic).toBeVisible()
  await expect(automatic).not.toHaveCSS("color", lockedColor)
  await expect(automatic).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await expect(tiers).toHaveCount(2)
  await expect(selectedRates.getByRole("row")).toHaveCount(3)
  const peakWindows = [/9:00–12:00/, /14:00–18:00/]
  const remainingRates = tiers.last()
  await expect(
    selectedRates.getByRole("row", { name: /0–200000 tokens/ }),
  ).toContainText("¥80.0000")
  await expect(
    selectedRates.getByRole("row", { name: /200001–∞ tokens/ }),
  ).toContainText("¥75.0000")
  await expect(
    remainingRates.getByRole("row", { name: /14:00–18:00/ }),
  ).toContainText("¥80.0000")
  await expect(
    remainingRates.getByRole("row", { name: /9:00–12:00/ }),
  ).toHaveCount(0)
  await expect(tokenCard).not.toContainText("¥100.0000")
  await expect(remainingRates).toContainText("¥10.0000")
  await expect(tokenCard).toContainText("≈ $1.3889")
  await expect(tokenCard).toContainText("≥ 200,001")
  await expect(tokenCard).toContainText("¥20.0000")
  await expect(tokenCard).toContainText("≈ $2.7778")
  await expect(tokenCard).not.toContainText("Published in CNY")
  await captureExpanded("automatic")
  const modelCards = page.getByRole("tabpanel").filter({ has: tokenCard })
  await captureVisualViews({
    page,
    ready: modelCards,
    captureTarget: modelCards,
    id: "bananarouter-model-rates",
    extensionDir,
    beforeCapture: waitForModelToastToClear,
  })
  await modelSearch.fill("video-usage-model")
  await expect(videoUsageCard).toContainText("¥0.1000 / s")
  await expect(videoUsageCard).toContainText("≈ $0.0139 / s")
  await expect(videoUsageCard).toContainText(
    "Other unverified billing items are excluded from this estimate.",
  )
  await captureVisualViews({
    page,
    ready: videoUsageCard,
    captureTarget: videoUsageCard,
    id: "bananarouter-video-usage-published-list",
    extensionDir,
    beforeCapture: waitForModelToastToClear,
  })
  const videoUsageDisclosure = videoUsageCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  await videoUsageDisclosure.click()
  await expect(videoUsageCard).not.toContainText("Item prices")
  await expect(videoUsageCard).toContainText("Unpriced Route")
  await captureVisualViews({
    page,
    ready: videoUsageCard,
    captureTarget: videoUsageCard,
    id: "bananarouter-video-usage-partial-routes",
    extensionDir,
  })
  await videoUsageDisclosure.click()
  const missing = videoUsageCard.getByRole("button", {
    name: /^Unpriced Route/,
  })
  await page.setViewportSize({ width: 390, height: 1200 })
  const videoNameWidth = () =>
    videoUsageCard
      .getByRole("button", { name: /^video-usage-model/ })
      .getByText("video-usage-model", { exact: true })
      .evaluate((el) => el.clientWidth)
  const nameWidth = await videoNameWidth()
  const noQuote = videoUsageCard.getByRole("button", {
    name: /Compare routes.*No quote/,
  })
  await noQuote.click()
  const unavailable = page.getByRole("dialog", { name: /No quote/ })
  await expect(unavailable).toContainText("No quote is available")
  await captureVisualViews({
    page,
    extensionDir,
    ready: unavailable,
    id: "bananarouter-no-quote",
  })
  await noQuote.press("Escape")
  await expect(unavailable).toBeHidden()
  const offset = () =>
    missing.evaluate(
      (row) =>
        row.getBoundingClientRect().top -
        row.closest('[data-slot="card"]')!.getBoundingClientRect().top,
    )
  const original = await offset()
  await missing.click()
  await expect(missing).toHaveAttribute("aria-pressed", "true")
  await expect(
    videoUsageCard.getByText("No price found for this model."),
  ).toBeVisible()
  expect(await offset()).toBe(original)
  expect(await videoNameWidth()).toBe(nameWidth)
  const conditional = videoUsageCard.getByText("Conditional pricing", {
    exact: true,
  })
  await expect(conditional).toBeVisible()
  await conditional.click()
  const guidance = page.getByRole("dialog", { name: /Conditional pricing/ })
  await expect(guidance).toContainText("Select this route")
  await captureVisualViews({
    page,
    extensionDir,
    ready: guidance,
    id: "bananarouter-conditional",
  })
  await page.keyboard.press("Escape")
  await expect(guidance).toBeHidden()
  expect(
    await conditional.evaluate((el) => el.clientHeight),
  ).toBeLessThanOrEqual(20)
  await videoUsageCard
    .getByRole("button", {
      pressed: false,
      name: "video-usage-model",
      exact: true,
    })
    .click()
  await expect(videoUsageCard).toContainText("Video output · Reference")
  await expect(videoUsageCard).toContainText(/480p\s*¥0\.1000 \/ s/)
  await expect(videoUsageCard).toContainText(/720p\s*¥0\.2000 \/ s/)
  await expect(videoUsageCard).toContainText(
    "Other unverified billing items are excluded from this estimate.",
  )
  expect(await offset()).toBe(original)
  await page.setViewportSize(desktopViewport)
  await modelSearch.fill("")
  const fixedSummary = fixedCard.locator(".model-route-price-summary")
  await expect(fixedSummary.getByText("Request", { exact: true })).toBeVisible()
  const fixedRate = fixedSummary.getByText("¥0.7000 / call", { exact: true })
  await expect(fixedRate).toBeVisible()
  await expect(fixedSummary).toContainText("≈ $0.0972 / call")
  await captureVisualViews({
    page,
    ready: modelCards,
    id: "bananarouter-model-list-context",
    extensionDir,
    views: [
      { id: "light-wide", width: 1536, height: 900, theme: "light" },
      { id: "dark-wide", width: 1536, height: 900, theme: "dark" },
      { id: "light-narrow", width: 480, height: 900, theme: "light" },
      { id: "dark-narrow", width: 480, height: 900, theme: "dark" },
    ],
  })
  await openModelListEditor(page, "view")
  await currencyToggle.uncheck()
  await closeModelListEditor(page)
  await expect(
    fixedSummary.getByText("¥0.7000 / call", { exact: true }),
  ).toBeVisible()
  await expect(fixedCard).not.toContainText("≈")
  await captureVisualViews({
    page,
    ready: modelCards,
    captureTarget: modelCards,
    id: "bananarouter-model-rates-cny",
    extensionDir,
  })
  await expect(tokenCard).not.toContainText("Per-call price")
  await modelSearch.fill("image-count-model")
  const imageSummary = imageCard.locator(".model-route-price-summary")
  await expect(
    imageSummary.getByText("¥0.2430 / image", { exact: true }),
  ).toBeVisible()
  await expect(imageCard).not.toContainText("Display conversion")
  await expect(imageSummary.getByText("Image", { exact: true })).toBeVisible()
  // This single flat route already exposes its whole price in the summary.
  await expect(
    imageCard.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await expect(imageSummary).not.toContainText("≈")
  await expect(imageCard.getByText("Item prices")).toHaveCount(0)
  await expect(imageCard.getByText(/Site price conversion/)).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: imageCard,
    captureTarget: imageCard,
    id: "bananarouter-image-summary",
    extensionDir,
  })
  await openModelListEditor(page, "view")
  await currencyToggle.check()
  await closeModelListEditor(page)
  await expect(imageSummary).toContainText("¥0.2430 / image")
  await expect(imageSummary).toContainText("≈ $0.0337 / image")
  await expect(imageCard.getByText("Item prices")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: imageCard,
    captureTarget: imageCard,
    id: "bananarouter-image-summary-conversion",
    extensionDir,
  })
  await modelSearch.fill("resolution-model")
  await expect(resolutionCard).toContainText("From")
  await expect(resolutionCard).toContainText("¥")
  await captureVisualViews({
    page,
    ready: resolutionCard,
    captureTarget: resolutionCard,
    id: "bananarouter-resolution-rates",
    extensionDir,
    views: pricingResponsiveViews,
  })
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme-density", "compact"),
  )
  // This plan has no base rates, so the summary has no replacement price and
  // the header keeps the starting-tier From badge visible.
  await expect(resolutionCard.locator(".model-header-pricing")).toBeVisible()
  await expect(resolutionCard).toContainText("From")
  await expect(resolutionCard.getByText(/0\.5K · From/)).toBeVisible()
  await expect(resolutionCard.getByText(/0\.5K ¥0\.2000 \/ image/)).toHaveCount(
    0,
  )
  const compactStartingTier = resolutionCard.locator(
    ".model-route-starting-tier",
  )
  await expect(compactStartingTier).toBeHidden()
  await captureVisualViews({
    page,
    ready: resolutionCard,
    captureTarget: resolutionCard,
    id: "bananarouter-quote-layout-compact-starting-tier",
    extensionDir,
    views: [
      { id: "compact-light-wide", width: 1536, height: 900, theme: "light" },
      { id: "compact-dark-wide", width: 1536, height: 900, theme: "dark" },
      { id: "compact-light-narrow", width: 480, height: 900, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme-density", "default"),
  )
  await expect(resolutionCard.locator(".model-header-pricing")).toBeVisible()
  const resolutionDetails = resolutionCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  if ((await resolutionDetails.getAttribute("aria-expanded")) === "false")
    await resolutionDetails.click()
  await expect(resolutionDetails).toHaveAttribute("aria-expanded", "true")
  await expect(resolutionCard.getByText("Image size: 4K")).toBeVisible()
  await expect(resolutionCard.getByText("View pricing source")).toHaveCount(1)
  await expect(resolutionCard.getByText("Item prices")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: resolutionCard,
    captureTarget: resolutionCard,
    id: "bananarouter-resolution-pricing-details",
    extensionDir,
    views: pricingDetailViews,
  })
  await resolutionDetails.click()
  await modelSearch.fill("video-duration-model")
  await expect(videoDurationCard).toContainText("From")
  await expect(videoDurationCard).toContainText("¥0.0800 / s")
  await expect(videoDurationCard).toContainText("720p ¥0.1500 / s")
  await expect(videoDurationCard).not.toContainText("No published price")
  await captureVisualViews({
    page,
    ready: videoDurationCard,
    captureTarget: videoDurationCard,
    id: "bananarouter-video-duration",
    extensionDir,
    views: pricingResponsiveViews,
  })
  await videoDurationCard
    .getByRole("button", { name: "Details Expand" })
    .click()
  await expect(
    videoDurationCard.getByRole("button", { name: "Details Collapse" }),
  ).toBeVisible()
  await expect(
    videoDurationCard.getByText("Video quality: 1080p"),
  ).toBeVisible()
  await expect(videoDurationCard.getByRole("table")).toContainText("¥0.2500")
  await expect(videoDurationCard).not.toContainText("No published price")
  await expect(videoDurationCard.getByText("Item prices")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: videoDurationCard,
    captureTarget: videoDurationCard,
    id: "bananarouter-video-duration-details",
    extensionDir,
    views: pricingDetailViews,
  })
  await videoDurationCard
    .getByRole("button", { name: "Details Collapse" })
    .click()
  await modelSearch.fill("video-usage-model")
  await expect(videoUsageCard).toContainText("Video output · Reference")
  await expect(videoUsageCard).toContainText("¥")
  await captureVisualViews({
    page,
    ready: videoUsageCard,
    captureTarget: videoUsageCard,
    id: "bananarouter-video-usage",
    extensionDir,
    views: pricingResponsiveViews,
  })
  await videoUsageDisclosure.click()
  await expect(videoUsageDisclosure).toHaveAttribute("aria-expanded", "true")
  await captureVisualViews({
    page,
    ready: videoUsageCard,
    captureTarget: videoUsageCard,
    id: "bananarouter-video-usage-details",
    extensionDir,
    views: pricingDetailViews,
  })
  await videoUsageDisclosure.click()
  await modelSearch.fill("video-token-model")
  await expect(videoTokenCard).toBeVisible()
  await expect(videoTokenCard).toContainText("¥")
  await captureVisualViews({
    page,
    ready: videoTokenCard,
    captureTarget: videoTokenCard,
    id: "bananarouter-video-token",
    extensionDir,
    views: pricingResponsiveViews,
  })
  await videoTokenCard.getByRole("button", { name: "Details Expand" }).click()
  await expect(
    videoTokenCard.getByRole("button", { name: "Details Collapse" }),
  ).toBeVisible()
  const videoMatrix = videoTokenCard.getByRole("table")
  await expect(videoMatrix.getByRole("row")).toHaveCount(3)
  await expect(
    videoMatrix.getByRole("columnheader", { name: /With video reference/ }),
  ).toHaveCount(1)
  await captureVisualViews({
    page,
    ready: videoTokenCard,
    captureTarget: videoTokenCard,
    id: "bananarouter-video-token-details",
    extensionDir,
    views: pricingDetailViews,
  })
  await videoTokenCard.getByRole("button", { name: "Details Collapse" }).click()
  await modelSearch.fill("no-such-model")
  const emptyResults = page.getByRole("status").filter({
    hasText: "No matching models found",
  })
  const clearFilters = page
    .getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
    .getByRole("button", {
      name: "Clear filters",
    })
  await expect(clearFilters).toBeVisible()
  await captureVisualViews({
    page,
    ready: emptyResults,
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "bananarouter-empty-results",
    extensionDir,
  })
  await clearFilters.click()
  await expect(modelSearch).toHaveValue("")
  await expect(emptyResults).not.toBeVisible()
  await modelSearch.fill("unpriced-image-model")
  await expect(
    unpricedImageCard.getByText("No published price", { exact: true }),
  ).toHaveCount(1)
  await expect(unpricedImageCard).not.toContainText(
    "the published reference rate is shown",
  )
  await expect(
    unpricedImageCard.getByRole("link", { name: "View pricing source" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: unpricedImageCard,
    captureTarget: unpricedImageCard,
    id: "bananarouter-unpriced-model",
    extensionDir,
    beforeCapture: waitForModelToastToClear,
  })
  await modelSearch.fill(tokenModel)
  await expect(tokenCard).toBeVisible()
  const comparison = page.getByTestId(
    MODEL_LIST_TEST_IDS.headerPriceComparisonButton,
  )
  await comparison.click()
  const comparedCard = page
    .locator("[data-model-row-key]")
    .filter({ hasText: tokenModel })
    .first()
    .locator('[data-slot="card"]')
  const comparedToggle = comparedCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  await expect(comparedToggle).toBeVisible()
  if ((await comparedToggle.getAttribute("aria-expanded")) !== "true")
    await comparedToggle.click()
  await expect(comparedToggle).toHaveAttribute("aria-expanded", "true")
  await expect(
    comparedCard.getByRole("heading", { name: /Price breakdown/ }),
  ).toBeVisible()
  await expect(comparedCard).toContainText("84.54%")
  await expect(comparedCard).toContainText("15.46%")
  await expect(comparedCard.getByRole("table")).toHaveCount(1)
  const formula = comparedCard.getByRole("region", { name: /Price breakdown/ })
  await expect(comparedCard).toContainText("¥29.28")
  await openPreviewTime(clock)
  await previewTime.fill("00:30")
  await expect(comparedCard.getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "30",
  )
  await expect(formula).toContainText("84.54%")
  await expect(comparedCard).toContainText("¥29.28")
  await clock.getByRole("button", { name: "Back to now" }).click()
  await expect(comparedCard.getByRole("slider")).toHaveCount(0)
  await openModelListEditor(page, "view")
  const currency = page.getByRole("combobox", { name: "Price currency" })
  await expect(currency).toHaveText("Original")
  await expect(formula).toContainText("$4.066111")
  await expect(formula).toContainText("$2.348333")
  await expect(formula).toContainText("$1.717778")
  await currency.click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await closeModelListEditor(page)
  await expect(formula).toContainText("¥29.276")
  await expect(formula).toContainText("¥16.908")
  await expect(formula).toContainText("¥12.368")
  for (const name of peakWindows) {
    await expect(
      comparedCard.getByRole("row", { name }).getByText("Same as base"),
    ).toHaveCount(3)
  }
  await expect(
    comparedCard.getByRole("link", { name: "View pricing source" }),
  ).toHaveCount(1)
  await page.setViewportSize({ width: 390, height: 900 })
  await expect(formula).toBeVisible()
  expect(
    await comparedCard.evaluate((card) => card.scrollWidth - card.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.setViewportSize(desktopViewport)
  await captureExpanded("comparison", comparedCard)
  await expect(
    comparedCard.getByRole("button", { name: "View quote for Premium" }),
  ).toBeVisible()
  await comparedCard
    .getByRole("button", { name: "View quote for Premium" })
    .click()
  await expect(comparedCard).toContainText("¥39.28")
  await expect(formula).toContainText("¥39.276")
  await expect(formula).toContainText("¥25.362")
  await expect(formula).toContainText("¥13.914")
  // A scalar quote has no meter grid. Give the note room beside the amount.
  const routes = comparedCard.getByRole("region", { name: "Compare routes" })
  const note = routes.getByText(/Peak rates on/)
  expect((await note.boundingBox())!.width).toBeGreaterThan(
    (await routes.boundingBox())!.width / 2,
  )
  await captureExpanded("comparison-locked", comparedCard)
  await expect(comparedCard.getByRole("table")).toContainText("¥100.0000")
  await expect(
    comparedCard.getByRole("button", { name: "Restore auto" }),
  ).toBeVisible()
  await comparedCard.getByRole("button", { name: "Restore auto" }).click()
  await expect(formula).toContainText("¥29.276")
  await expect(comparedToggle).toHaveAttribute("aria-expanded", "true")
  await page.setViewportSize({ width: 390, height: 1200 })
  await modelSearch.fill("video-usage-model")
  const videoOffer = page
    .locator("[data-model-row-key]")
    .filter({ hasText: "video-usage-model" })
    .locator('[data-slot="card"]')
  const from = videoOffer.getByText("From", { exact: true })
  const noPrice = videoOffer.getByText("No price found for this model.")
  const videoLayout = () =>
    videoOffer.evaluate((card) => {
      const box = card.getBoundingClientRect()
      return {
        height: box.height,
        tops: Array.from(
          card.querySelectorAll('[role="group"] > button[aria-pressed]'),
          (row) => row.getBoundingClientRect().top - box.top,
        ),
      }
    })
  await expect(from).toBeVisible()
  await expect(videoOffer).toBeInViewport()
  const startingLayout = await videoLayout()
  expect(startingLayout.height).toBeGreaterThan(0)
  expect(startingLayout.tops).toHaveLength(2)
  await videoOffer.getByRole("button", { name: /^Unpriced Route/ }).click()
  await expect(noPrice).toBeVisible()
  await expect(from).toBeHidden()
  expect(await videoLayout()).toEqual(startingLayout)
  await videoOffer.getByRole("button", { name: /^video-usage-model/ }).click()
  await expect(from).toBeVisible()
  await expect(noPrice).toBeHidden()
  expect(await videoLayout()).toEqual(startingLayout)
  await page.setViewportSize(desktopViewport)
  await modelSearch.fill("image-model")
  const flatComparison = page
    .getByRole("region", { name: /^image-model / })
    .first()
  await expect(flatComparison).toBeVisible()
  await expect(
    flatComparison.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toBeVisible()
  await flatComparison
    .getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    .click()
  await expect(
    flatComparison.getByRole("heading", { name: "Compare routes" }),
  ).toBeVisible()
  await expect(
    flatComparison.getByText("Base rates", { exact: true }),
  ).toHaveCount(0)
  await expect(
    flatComparison.getByRole("heading", {
      name: /View calculation|Price breakdown/,
    }),
  ).toHaveCount(0)
  await captureExpanded(
    "fixed",
    flatComparison.locator('[data-slot="card"]').first(),
  )
  // Chrome 114/116 inherit the context clock on navigation, not on about:blank.
  const chinesePage = await context.newPage()
  await forceExtensionLanguage(chinesePage, "zh-CN")
  await chinesePage.goto(
    `chrome-extension://${extensionId}/options.html?accountId=${accountId}#models`,
  )
  await chinesePage.setViewportSize({ width: 390, height: 1600 })
  await expect(
    chinesePage.getByRole("heading", { name: "模型列表" }),
  ).toBeVisible()
  const chineseSearch = chinesePage.getByRole("textbox", { name: "搜索模型" })
  await chineseSearch.fill("resolution-model")
  const chineseResolutionCard = chinesePage
    .locator("[data-model-row-key]")
    .filter({
      has: chinesePage.getByRole("heading", {
        name: "resolution-model",
        exact: true,
      }),
    })
    .locator('[data-slot="card"]')
  await expect(chineseResolutionCard).toContainText("起价")
  await expect(chineseResolutionCard).toContainText("0.5K")
  const chineseExpand = chineseResolutionCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  await expect(chineseExpand).toHaveAccessibleName("详情 展开")
  await chineseExpand.click()
  await expect(chineseExpand).toHaveAccessibleName("详情 收起")
  await expect(chineseResolutionCard).toContainText("图片尺寸: 4K")
  await captureVisualViews({
    page: chinesePage,
    ready: chineseResolutionCard,
    captureTarget: chineseResolutionCard,
    id: "bananarouter-resolution-card-a-zh-390",
    extensionDir,
    views: [
      { id: "expanded-zh-390", width: 390, height: 1600, theme: "light" },
    ],
    useConfiguredViews: false,
  })
  await chineseSearch.fill(tokenModel)
  const chinesePeakCard = chinesePage
    .locator("[data-model-row-key]")
    .filter({
      has: chinesePage.getByRole("heading", {
        name: tokenModel,
        exact: true,
      }),
    })
    .locator('[data-slot="card"]')
  await expect(chinesePeakCard.getByText(/高峰时段.*09:00/)).toBeVisible()
  await expect(chinesePeakCard.getByRole("table")).toContainText("¥20.0000")
  await expect(chinesePeakCard).toContainText("≈ $2.7778")
  await expect(chinesePeakCard).toContainText("40% 折扣")
  await expect(chinesePeakCard).toContainText("免费输入图片：5 张")
  await expect(chinesePeakCard).not.toContainText("40% discount")
  await expect(chinesePeakCard).not.toContainText("Free input images")
  await captureVisualViews({
    page: chinesePage,
    ready: chinesePeakCard,
    captureTarget: chinesePeakCard,
    id: "bananarouter-peak-card-a-zh-390",
    extensionDir,
    views: [
      { id: "collapsed-zh-390", width: 390, height: 900, theme: "light" },
    ],
    useConfiguredViews: false,
    beforeCapture: () =>
      chinesePage.getByText("模型数据加载成功").waitFor({ state: "hidden" }),
  })
  const chinesePeakExpand = chinesePeakCard.getByTestId(
    MODEL_LIST_TEST_IDS.modelExpandButton,
  )
  if ((await chinesePeakExpand.getAttribute("aria-expanded")) !== "true")
    await chinesePeakExpand.click()
  await expect(chinesePeakCard).toContainText("¥10.0000")
  await expect(chinesePeakCard).toContainText("≈ $1.3889")
  await captureVisualViews({
    page: chinesePage,
    ready: chinesePeakCard,
    captureTarget: chinesePeakCard,
    id: "bananarouter-peak-details-a-zh-390",
    extensionDir,
    views: [
      { id: "expanded-zh-390", width: 390, height: 2300, theme: "light" },
    ],
    useConfiguredViews: false,
    beforeCapture: () =>
      chinesePage.getByText("模型数据加载成功").waitFor({ state: "hidden" }),
  })
  await chinesePage.clock.setFixedTime(new Date("2026-12-04T22:00:00.000Z"))
  await chinesePage.reload()
  await chineseSearch.fill(tokenModel)
  await expect(chinesePeakCard.getByText(/高峰时段.*09:00/)).toBeVisible()
  await expect(chinesePeakCard.getByRole("table")).toContainText("¥10.0000")
  await expect(chinesePeakCard).toContainText("≈ $1.3889")
  await captureVisualViews({
    page: chinesePage,
    ready: chinesePeakCard,
    captureTarget: chinesePeakCard,
    id: "bananarouter-off-peak-card-a-zh-390",
    extensionDir,
    views: [
      { id: "collapsed-zh-390", width: 390, height: 900, theme: "light" },
    ],
    useConfiguredViews: false,
    beforeCapture: () =>
      chinesePage.getByText("模型数据加载成功").waitFor({ state: "hidden" }),
  })
  await chinesePage.close()
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=${accountId}#models`,
  )
  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.page)).toBeVisible()

  profileResponseStatus = 401
  const priorProfileRequestCount = profileRequestCount
  await serviceWorker.evaluate(() =>
    chrome.storage.local.remove("modelCatalog_cache_v2"),
  )
  await page.reload()
  await expect
    .poll(() => profileRequestCount)
    .toBeGreaterThan(priorProfileRequestCount)
  const expiredLoginTitle = page.getByText("Sign-in required", { exact: true })
  await expect(expiredLoginTitle).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Sign in to the site" }),
  ).toHaveAttribute("href", `${baseUrl}/sign-in`)
  expect(fallbackRuntimeKeyRequests).toBe(0)
  const authAlert = page.getByRole("alert")
  await captureVisualViews({
    page,
    ready: authAlert,
    captureTarget: authAlert,
    id: "bananarouter-expired-login",
    extensionDir,
    views: [
      { id: "light-wide", width: 1536, height: 900, theme: "light" },
      { id: "dark-narrow", width: 480, height: 900, theme: "dark" },
    ],
  })

  profileResponseStatus = 200
  emptyGroupOptions = true
  const priorGroupOptionsRequestCount = groupOptionsRequestCount
  await serviceWorker.evaluate(() =>
    chrome.storage.local.remove("modelCatalog_cache_v2"),
  )
  await page.reload()
  await expect
    .poll(() => groupOptionsRequestCount)
    .toBeGreaterThan(priorGroupOptionsRequestCount)
  const noAvailableModels = page.getByText(
    "No available models match the filters",
    { exact: true },
  )
  await expect(noAvailableModels).toBeVisible()
  await expect(
    page.getByRole("button", {
      name: "Also show models without account access",
    }),
  ).toBeVisible()
  await expect(modelSearch).toHaveValue("")
  await expect(
    page.getByRole("button", {
      name: /^(Reset search and group filters|Clear filters(?: and search)?)$/,
    }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: noAvailableModels,
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "bananarouter-no-available-groups",
    extensionDir,
    views: [
      { id: "light-wide", width: 1536, height: 900, theme: "light" },
      { id: "dark-narrow", width: 480, height: 900, theme: "dark" },
    ],
    beforeCapture: waitForModelToastToClear,
  })
  await page
    .getByRole("button", {
      name: "Also show models without account access",
    })
    .click()
  await modelSearch.fill("resolution-model")
  await expect(cardForModel("resolution-model")).toBeVisible()
  await modelSearch.clear()

  modelCatalog = []
  await serviceWorker.evaluate(() =>
    chrome.storage.local.remove("modelCatalog_cache_v2"),
  )
  await page.reload()
  const emptyCatalog = page.getByRole("status").filter({
    hasText: "No models in this source",
  })
  await expect(emptyCatalog).toBeVisible()
  await expect(emptyCatalog.getByRole("button")).toHaveCount(0)
  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)).toHaveCount(
    0,
  )
  await expect(
    page
      .getByTestId(MODEL_LIST_TEST_IDS.page)
      .locator("header")
      .getByRole("button", { name: "Refresh Data" }),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(
    0,
  )
  await captureVisualViews({
    page,
    ready: emptyCatalog,
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "bananarouter-empty-catalog",
    extensionDir,
    views: [
      { id: "light-wide", width: 1536, height: 900, theme: "light" },
      { id: "dark-narrow", width: 480, height: 900, theme: "dark" },
    ],
    beforeCapture: waitForModelToastToClear,
  })
})
