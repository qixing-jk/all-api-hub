import type { BrowserContext, Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { OPENROUTER_WEB_ORIGIN, SITE_TYPES } from "~/constants/siteType"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { pmPricing } from "~/features/DevPanel/modelCardAccessResponses"
import {
  emrank,
  kimi,
  routerPark,
  specs,
} from "~/features/DevPanel/modelCardCatalogResponses"
import {
  bananaGroupOptions,
  bananaModels,
  sharedRows,
} from "~/features/DevPanel/modelCardResponses"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { OPENROUTER_API_BASE_URL } from "~/services/accountSiteDefinitions/identifiers"
import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  MODEL_LIST_BASE_URL,
  PRICING_MODELS,
  seedModelListAccount,
  waitForModelToast,
} from "~~/e2e/fixtures/modelListAccount"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { assertModelSummaryRates } from "~~/e2e/utils/modelCardLayout"
import {
  assertModelDisclosure,
  captureModelDisclosure,
  closeModelListEditor,
  disclosureOffset,
  MODEL_LIST_EDITOR_NAMES,
  openModelListEditor,
  openPreviewTime,
} from "~~/e2e/utils/modelListDisclosure"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import mediaPricingRows from "~~/tests/fixtures/newApi/mediaPricing.json" with { type: "json" }
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

parallelizeShardableSpec()

const PRICE_COMPARISON_BASE_URL_A = "https://comparison-a.example.com"
const PRICE_COMPARISON_BASE_URL_B = "https://comparison-b.example.com"
const PRICE_COMPARISON_ACCOUNT_A_ID = "price-comparison-account-a"
const PRICE_COMPARISON_ACCOUNT_B_ID = "price-comparison-account-b"
const PRICE_COMPARISON_MODEL_ID = "comparison-model"
const ALL_GROUPS_OPTION = "All groups (2)"
const OPENROUTER_ACCOUNT_A_ID = "openrouter-catalog-account-a"
const OPENROUTER_ACCOUNT_B_ID = "openrouter-catalog-account-b"
const OPENROUTER_MANAGEMENT_KEYS = [
  "sk-or-management-a-example",
  "sk-or-management-b-example",
] as const
const OPENROUTER_MODEL_ID = "example/provider-model"
const OPENROUTER_MODEL_DISPLAY_NAME = "Readable Provider Model"
const OPENROUTER_PERSONALIZED_MODEL_A_ID = "example/personalized-model-a"
const OPENROUTER_PERSONALIZED_MODEL_A_NAME = "Personalized Model A"
const OPENROUTER_PERSONALIZED_MODEL_B_ID = "example/personalized-model-b"
const OPENROUTER_PERSONALIZED_MODEL_B_NAME = "Personalized Model B"

/** Record the exact copied value without changing the system clipboard. */
function recordClipboardWrites() {
  Object.defineProperty(navigator.clipboard, "writeText", {
    value: async (value: string) => {
      document.body.dataset.copied = value
    },
  })
}

async function expectSiteActionsInSelectorRow(
  page: Page,
  copy: Locator,
  open: Locator,
) {
  const selector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
  const [row, trigger, copyBox, openBox] = await Promise.all([
    selector.locator("../..").boundingBox(),
    selector.boundingBox(),
    copy.boundingBox(),
    open.boundingBox(),
  ])
  if (!row || !trigger || !copyBox || !openBox) {
    throw new Error("Expected a visible account selector and both site actions")
  }
  expect(trigger.x).toBeGreaterThanOrEqual(row.x)
  expect(trigger.x + trigger.width).toBeLessThanOrEqual(copyBox.x)
  expect(copyBox.x + copyBox.width).toBeLessThanOrEqual(openBox.x)
  expect(openBox.x + openBox.width).toBeLessThanOrEqual(row.x + row.width)
  for (const action of [copyBox, openBox]) {
    expect(action).toMatchObject({ width: 32, height: 32 })
    expect(action.y).toBeGreaterThanOrEqual(row.y)
    expect(action.y + action.height).toBeLessThanOrEqual(row.y + row.height)
    expect(action.y + action.height / 2).toBeCloseTo(
      trigger.y + trigger.height / 2,
      0,
    )
  }
}

async function expectFocusedSiteActionToOpen(page: Page, baseUrl: string) {
  const context = page.context()
  const destination = `${baseUrl}/`
  await context.route(destination, (route) =>
    route.fulfill({ body: "Model source site" }),
  )
  const [site] = await Promise.all([
    context.waitForEvent("page"),
    page.keyboard.press("Enter"),
  ])
  await expect(site).toHaveURL(destination)
  await site.close()
}

test("renders Chinese per-call prices with a distinct call unit", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await seedModelListAccount(context, [
    {
      ...atIndex(PRICING_MODELS, 0),
      model_name: "per-call-copy",
      quota_type: 1,
      model_price: 2,
      enable_groups: ["default"],
    },
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 1 },
  })
  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(page.getByText("$2.00 / 次", { exact: true })).toBeVisible()
  await expect(page.getByText("请求", { exact: true })).toBeVisible()
  await expect(
    page.getByText("$2.00 / 次", { exact: true }).locator(".."),
  ).not.toContainText("按次计费")
  await expect(page.getByText("按次计费", { exact: true })).toHaveCount(0)
  await expect(page.getByText(/每次调用:/)).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByText("$2.00 / 次", { exact: true }),
    id: "per-call-price-copy",
  })
})

test("filters the catalog to free model offers and restores the full list", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const baseModel = atIndex(PRICING_MODELS, 0)
  const freeModel = "fixture-free-model"
  const paidModel = "fixture-paid-model"
  await seedModelListAccount(context, [
    { ...baseModel, model_name: freeModel, model_ratio: 0 },
    { ...baseModel, model_name: paidModel },
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 2, modelNames: [freeModel, paidModel] },
  })
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await captureVisualViews({
    page,
    ready: panel,
    id: "free-model-filter-off",
    extensionDir,
  })
  const freeFilter = panel.getByRole("switch", { name: "Free models only" })
  const billingSelect = page
    .getByRole("combobox")
    .filter({ hasText: "All Billing Modes" })
  const originalViewport = page.viewportSize()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(freeFilter).toBeVisible()
    await expect(billingSelect).toHaveCount(0)
    await openModelListEditor(page, "filters")
    await expect(billingSelect).toBeInViewport()
    await closeModelListEditor(page)
  }
  if (originalViewport) await page.setViewportSize(originalViewport)
  await openModelListEditor(page, "filters")
  await billingSelect.click()
  await page
    .getByRole("option", { name: "Per-call billing", exact: true })
    .click()
  await expect(
    page
      .getByRole("region", { name: "Search results" })
      .getByText("No matching models found", { exact: true }),
  ).toBeVisible()
  await page
    .getByRole("combobox")
    .filter({ hasText: "Per-call billing" })
    .click()
  await page
    .getByRole("option", { name: "All Billing Modes", exact: true })
    .click()
  await closeModelListEditor(page)
  await expect(
    page.getByRole("heading", { name: paidModel, exact: true }),
  ).toBeVisible()
  await expect(freeFilter).not.toBeChecked()
  await freeFilter.click()
  await expect(freeFilter).toBeChecked()
  await expect(page.getByText(freeModel, { exact: true })).toBeVisible()
  await expect(page.getByText(paidModel, { exact: true })).toHaveCount(0)
  await expect(panel.getByText("1 model", { exact: true })).toBeVisible()
  await page.mouse.move(0, 0)
  await captureVisualViews({
    page,
    ready: panel,
    id: "free-model-filter-on",
    extensionDir,
  })
  const search = panel.getByRole("textbox", { name: "Search models" })
  await search.fill(paidModel)
  await expect(panel.getByText("0 models", { exact: true })).toBeVisible()
  const noMatches = page
    .getByRole("region", { name: "Search results" })
    .getByText("No matching models found", { exact: true })
  await expect(noMatches).toBeVisible()
  await captureVisualViews({
    page,
    ready: noMatches,
    id: "free-model-filter-empty",
    extensionDir,
  })
  await freeFilter.click()
  await expect(page.getByText(paidModel, { exact: true })).toBeVisible()
  await search.clear()
  await expect(panel.getByText("2 models", { exact: true })).toBeVisible()

  await freeFilter.click()
  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .first()
    .click()
  await expect(freeFilter).toHaveCount(0)
  const paidComparisonGroup = page.getByRole("heading", {
    name: paidModel,
    level: 2,
    exact: true,
  })
  await expect(paidComparisonGroup).toBeVisible()

  await openModelListEditor(page, "filters")
  const freeOnly = page.getByRole("switch", { name: "Free models only" })
  await freeOnly.click()
  await closeModelListEditor(page)
  await expect(paidComparisonGroup).toHaveCount(0)
  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .click()
  await openModelListEditor(page, "filters")
  await expect(freeOnly).not.toBeChecked()
  await closeModelListEditor(page)
  await expect(paidComparisonGroup).toBeVisible()
})

async function seedPriceComparisonAccounts(
  context: BrowserContext,
  multipleGroups = false,
  includeDefaultOnlyModel = false,
) {
  const serviceWorker = await getServiceWorker(context)
  const createPricingModel = (
    modelRatio: number,
    includeCacheRead = false,
  ): ModelPricing => ({
    model_name: PRICE_COMPARISON_MODEL_ID,
    model_description: "Shared comparison model",
    quota_type: 0,
    model_ratio: modelRatio,
    model_price: 0,
    completion_ratio: 1,
    ...(includeCacheRead ? { cache_ratio: 0.5 } : {}),
    enable_groups: multipleGroups ? ["default", "vip"] : ["default"],
    supported_endpoint_types: ["chat_completions"],
  })

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: PRICE_COMPARISON_ACCOUNT_A_ID,
      site_name: "Comparison Account A",
      site_url: PRICE_COMPARISON_BASE_URL_A,
      account_info: {
        id: "comparison-user-a",
        username: "comparison-user-a",
        access_token: "comparison-token-a",
      },
    }),
    createStoredAccount({
      id: PRICE_COMPARISON_ACCOUNT_B_ID,
      site_name: "Comparison Account B",
      site_url: PRICE_COMPARISON_BASE_URL_B,
      account_info: {
        id: "comparison-user-b",
        username: "comparison-user-b",
        access_token: "comparison-token-b",
      },
    }),
  ])

  await stubNewApiSiteRoutes(context, {
    baseUrl: PRICE_COMPARISON_BASE_URL_A,
    models: [
      PRICE_COMPARISON_MODEL_ID,
      ...(includeDefaultOnlyModel ? ["default-only-model"] : []),
    ],
    pricingModels: [
      createPricingModel(1, true),
      ...(includeDefaultOnlyModel
        ? [
            {
              ...createPricingModel(1),
              model_name: "default-only-model",
              enable_groups: ["default"],
            },
          ]
        : []),
    ],
    groups: {
      default: { desc: "Default", ratio: 1 },
      ...(multipleGroups ? { vip: { desc: "VIP", ratio: 3 } } : {}),
    },
  })
  await stubNewApiSiteRoutes(context, {
    baseUrl: PRICE_COMPARISON_BASE_URL_B,
    models: [
      PRICE_COMPARISON_MODEL_ID,
      ...(includeDefaultOnlyModel ? ["default-only-model"] : []),
    ],
    pricingModels: [
      createPricingModel(2),
      ...(includeDefaultOnlyModel
        ? [
            {
              ...createPricingModel(1),
              model_name: "default-only-model",
              enable_groups: ["default"],
            },
          ]
        : []),
    ],
    groups: {
      default: { desc: "Default", ratio: 1 },
      ...(multipleGroups ? { vip: { desc: "VIP", ratio: 3 } } : {}),
    },
  })
}

test(
  "preserves the site failure message in catalog details and on the selected account",
  { tag: "@pricing-503" },
  async ({ context, extensionId, page }) => {
    const message = "session=expired. Sign in again to retry."
    await seedPriceComparisonAccounts(context)
    let failed = true
    await context.route(
      `${PRICE_COMPARISON_BASE_URL_B}/api/pricing`,
      (route) =>
        failed
          ? route.fulfill({ status: 503, json: { success: false, message } })
          : route.fallback(),
    )
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#${MENU_ITEM_IDS.MODELS}`,
    )

    const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
    const alert = panel.getByRole("alert")
    await expect(alert).toHaveText(
      "Incomplete model catalog · Comparison Account B",
    )
    await panel
      .getByRole("button", {
        name: "Comparison Account B · load failed",
        exact: true,
      })
      .click()
    const details = panel.getByRole("group", { name: /Models unavailable/ })
    await expect(details).toContainText(message)
    await expect(details.getByTitle(message, { exact: true })).toContainText(
      "Comparison Account B",
    )

    // A failed refresh keeps the selected account's cached offers and badge.
    failed = false
    await panel.getByRole("button", { name: "Retry" }).click()
    await expect(details).toHaveCount(0)
    await expect(alert).toHaveCount(0)
    await openModelListEditor(page, "filters")
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Comparison Account B/ })
      .click()
    await closeModelListEditor(page)
    const badge = panel.getByRole("button", { name: /^Comparison Account B/ })
    await expect(badge).toHaveAttribute("aria-pressed", "true")
    failed = true
    await page
      .getByRole("button", { name: "Refresh Data", exact: true })
      .click()
    await expect(alert).toHaveText(
      "Incomplete model catalog · Comparison Account B",
    )
    await expect(badge).toHaveAttribute("title", message)
    await expect(badge).toHaveAccessibleName(
      `Comparison Account B load failed ${message}`,
    )
    await expect(badge).toHaveAttribute("aria-pressed", "true")
  },
)

test(
  "retries only the failed account when the healthy catalog is empty",
  { tag: "@pricing-503" },
  async ({ context, extensionId, page }) => {
    await seedPriceComparisonAccounts(context)
    let healthyReads = 0
    let failed = true
    await context.route(
      `${PRICE_COMPARISON_BASE_URL_A}/api/pricing`,
      (route) => {
        healthyReads++
        return route.fulfill({
          json: {
            success: true,
            data: [],
            group_ratio: { default: 1 },
            usable_group: { default: "Default" },
          },
        })
      },
    )
    await context.route(
      `${PRICE_COMPARISON_BASE_URL_B}/api/pricing`,
      (route) =>
        failed
          ? route.fulfill({
              status: 503,
              json: { success: false, message: "Offline" },
            })
          : route.fallback(),
    )
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#${MENU_ITEM_IDS.MODELS}`,
    )
    await expect(
      page.getByRole("button", { name: "Retry Load", exact: true }),
    ).toBeVisible()
    const retry = page.getByRole("button", { name: "Retry", exact: true })
    await expect(retry).toBeVisible()
    expect(healthyReads).toBe(1)
    failed = false
    await retry.click()
    await expect(
      page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    ).toBeVisible()
    await expect(retry).toHaveCount(0)
    expect(healthyReads).toBe(1)
  },
)

test("aligns group offers with the expanded base rates", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedPriceComparisonAccounts(context, true)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_B_ID },
    expectations: { totalModels: 1 },
  })
  const card = page
    .getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    .locator('[data-slot="card"]')
    .filter({ hasText: "Comparison Account B" })
  await card
    .getByRole("button", { name: "2 groups · Price details Expand" })
    .click()
  const vip = card.getByRole("button", { name: "View quote for vip" })
  await vip.click()
  await expect(vip).toHaveAttribute("aria-pressed", "true")
  const reset = card.getByRole("button", { name: "Restore auto" })
  await expect(reset).toBeVisible()
  const base = card.getByRole("group", { name: "Base rates" })
  await expect(base).toBeVisible()
  const offers = card
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^View quote for / }) })
  await expect(offers).toHaveCount(2)
  await expect(offers.nth(0).locator("dd")).toHaveText([
    "$4.00/M≈ ¥28.00/M",
    "$4.00/M≈ ¥28.00/M",
    "$0 / call≈ ¥0 / call",
  ])
  await expect(offers.nth(1).locator("dd")).toHaveText([
    "$12.00/M≈ ¥84.00/M",
    "$12.00/M≈ ¥84.00/M",
    "$0 / call≈ ¥0 / call",
  ])
  await expect(base.locator("dt")).toHaveText(["Input", "Output", "Request"])
  await expect(base.locator("dd")).toHaveText([
    /\$4\.0000/,
    /\$4\.0000/,
    /\$0 \/ call/,
  ])
  const columns = (row: Locator) =>
    row.locator("dt").evaluateAll((labels) =>
      labels.map((label) => {
        const heading = label.getBoundingClientRect()
        const value = label.nextElementSibling!.getBoundingClientRect()
        return {
          meter: label.textContent,
          labelX: Math.round(heading.x),
          valueX: Math.round(value.x),
          stacked: value.top >= heading.bottom - 1,
        }
      }),
    )
  await page
    .getByText("Model data loaded successfully", { exact: true })
    .waitFor({ state: "hidden" })
  for (const [id, width] of [
    ["wide", 1536],
    ["medium", 1100],
    ["narrow", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1400 })
    await captureVisualViews({
      page,
      extensionDir,
      ready: reset,
      captureTarget: card,
      id: `group-rates-${id}`,
    })
    const expected = await columns(base)
    for (const row of await offers.all()) {
      const actual = await columns(row)
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.info(id, JSON.stringify({ actual, expected }))
      expect(actual).toEqual(expected)
    }
    expect(
      await card.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
  await reset.click()
  await expect(reset).toBeHidden()
})

function verticalCenter(control: Locator) {
  return control.evaluate((node) => {
    const { top, height } = node.getBoundingClientRect()
    return top + height / 2
  })
}

test("keeps the Chinese favorite entry and return action inline at 390px", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedModelListAccount(context)
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=model-list-account#${MENU_ITEM_IDS.MODELS}`,
  )
  const title = page.getByTestId(MODEL_LIST_TEST_IDS.titleActions)
  const compare = page.getByTestId(
    MODEL_LIST_TEST_IDS.headerPriceComparisonButton,
  )
  await expect(compare).toBeEnabled()
  const entry = title.getByRole("button", { name: "我的收藏 0" })
  await expect(entry).toBeVisible()
  const checkFocusInset = async (control: Locator) => {
    const inset = await control.evaluate((node) => {
      const style = getComputedStyle(node)
      return Math.min(
        parseFloat(style.paddingLeft),
        parseFloat(style.paddingRight),
      )
    })
    expect(inset).toBeGreaterThanOrEqual(4)
  }
  await checkFocusInset(entry)
  await captureVisualViews({
    page,
    extensionDir,
    ready: entry,
    id: "favorite-navigation-390",
  })
  expect(await verticalCenter(entry)).toBeCloseTo(
    await verticalCenter(compare),
    0,
  )
  const before = await verticalCenter(entry)
  await entry.click()
  const back = title.getByRole("button", { name: "目录" })
  await checkFocusInset(back)
  await expect(page.getByText("还没有收藏模型")).toBeVisible()
  await expect(compare).toBeHidden()
  await captureVisualViews({
    page,
    extensionDir,
    ready: back,
    id: "favorite-return-390",
  })
  expect(await verticalCenter(back)).toBeCloseTo(before, 0)
  await back.click()
  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)).toBeVisible()
})

test("keeps segmented navigation readable with large text and a long favorite count", async ({
  context,
  extensionId,
  page,
}) => {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { appearance: { textSize: "extra-large" } })
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_PREFERENCES_STORAGE_KEY,
    {
      favoriteModelIds: Array.from(
        { length: 123 },
        (_, index) => "saved-" + index,
      ),
    },
    { lock: STORAGE_LOCKS.MODEL_LIST_PREFERENCES },
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await forceExtensionLanguage(page, "es-419")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  const title = page.getByTestId(MODEL_LIST_TEST_IDS.titleActions)
  await title
    .getByRole("button", { name: "Modelos favoritos 123" })
    .press("Enter")
  const back = title.getByRole("button", { name: "Catálogo" })
  const entry = title.getByRole("button", { name: "Modelos favoritos 123" })
  await expect(entry).toBeFocused()
  const count = entry.getByText("123", { exact: true })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  expect(
    await count.evaluate(
      (el) => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight),
    ),
  ).toBe(true)
  await back.press("Space")
  await expect(back).toBeFocused()
})

test("keeps comparison reachable above the full-width initial source picker", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedPriceComparisonAccounts(context)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )

  const header = page.getByTestId(MODEL_LIST_TEST_IDS.page).locator("header")
  const selector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
  const compare = header.getByTestId(
    MODEL_LIST_TEST_IDS.headerPriceComparisonButton,
  )
  await expect(compare).toBeEnabled()
  // The English hint can wrap to three lines at different system font widths.
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 900 })
    const bounds = await header.boundingBox()
    const picker = await selector.boundingBox()
    const action = await compare.boundingBox()
    if (!bounds || !picker || !action)
      throw new Error("Missing model source controls")
    expect(picker.width).toBeCloseTo(bounds.width, 0)
    expect(picker.y).toBeGreaterThan(action.y + action.height)

    await selector.focus()
    await page.keyboard.press("Shift+Tab")
    await expect(compare).toBeFocused()
    const hint = page.getByRole("tooltip")
    await expect(hint).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: hint,
      id: `comparison-hint-${width}`,
    })
    await expect(async () => {
      const box = await hint.boundingBox()
      if (!box) throw new Error("Missing price comparison tooltip")
      expect(box.x + box.width).toBeCloseTo(action.x + action.width, 0)
      const gap = action.y - (box.y + box.height)
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(gap).toBeLessThanOrEqual(16)
    }).toPass({ timeout: 3000 })
    await page.keyboard.press("Tab")
    await expect(selector).toBeFocused()
    await expect(hint).toBeHidden()
  }

  await selector.click()
  await expect(page.getByRole("option", { name: "All accounts" })).toBeVisible()
  await compare.click()
  await expect(selector).toHaveText("All accounts")
  await expect(page.getByText("Select Source", { exact: true })).toHaveCount(0)
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
  ).toContainText("Cheapest First Per Model")
})

test("keeps all-account sources with their group controls", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 660, height: 940 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await seedPriceComparisonAccounts(context, true)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: { totalModels: 1 },
  })
  const results = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const singleAccountSource = results.getByRole("button", {
    name: "Comparison Account A",
    exact: true,
  })
  await singleAccountSource.focus()
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(singleAccountSource).toBeFocused()
  await page.keyboard.press("Enter")
  const toolbar = page.getByRole("dialog")
  await expect(
    toolbar.getByRole("button", { name: "Copy site URL" }),
  ).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(singleAccountSource).toBeFocused()
  await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: "All accounts", exact: true }).click()

  const selector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
  const refresh = page.getByRole("button", {
    name: "Refresh Data",
    exact: true,
  })
  for (const width of [390, 744]) {
    await page.setViewportSize({ width, height: 940 })
    await expect(refresh).toBeVisible()
    expect(await verticalCenter(refresh)).toBeLessThan(
      await verticalCenter(selector),
    )
  }
  await page.setViewportSize({ width: 660, height: 940 })

  const accountA = results
    .locator('[data-slot="card"]')
    .filter({ hasText: "Comparison Account A" })
  const accountB = results
    .locator('[data-slot="card"]')
    .filter({ hasText: "Comparison Account B" })
  await expect(accountB).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: accountA,
    id: "all-account-sources",
    beforeCapture: () =>
      page
        .getByText("Model data loaded successfully", { exact: true })
        .waitFor({ state: "hidden" }),
    views: [
      { id: "desktop", width: 1536, height: 940, theme: "light" },
      { id: "compact", width: 660, height: 940, theme: "light" },
      { id: "narrow", width: 390, height: 940, theme: "light" },
    ],
  })
  const source = accountA.getByRole("button", {
    name: /Comparison Account A/,
  })
  const group = accountA.getByRole("combobox", { name: "Model group" })
  await expect(source).toBeVisible()
  await expect(group).toBeVisible()
  await expect(accountA.getByRole("button", { name: "Open site" })).toHaveCount(
    0,
  )
  expect(
    Math.abs((await verticalCenter(source)) - (await verticalCenter(group))),
  ).toBeLessThanOrEqual(1)

  await source.focus()
  await page.keyboard.press("Enter")
  await expect(toolbar).toContainText(PRICE_COMPARISON_BASE_URL_A)
  await expect(accountB).toBeVisible()
  const filter = toolbar.getByRole("button", {
    name: "Comparison Account A",
    exact: true,
  })
  await expect(filter).toBeFocused()
  await captureVisualViews({
    page,
    extensionDir,
    ready: toolbar,
    id: "all-account-source-menu",
    views: [{ id: "compact", width: 660, height: 940, theme: "light" }],
  })
  await page.keyboard.press("Tab")
  await expect(
    toolbar.getByRole("button", { name: "Copy site URL" }),
  ).toBeFocused()
  await page.keyboard.press("Enter")
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(PRICE_COMPARISON_BASE_URL_A)
  await expect(source).toBeFocused()

  await page.keyboard.press("Space")
  await expect(filter).toBeFocused()
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await expect(toolbar.getByRole("button", { name: "Open site" })).toBeFocused()
  await expectFocusedSiteActionToOpen(page, PRICE_COMPARISON_BASE_URL_A)

  await expect(source).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(filter).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(accountB).toHaveCount(0)
  await expect(source).toHaveAttribute("aria-pressed", "true")
  await expect(source).toBeFocused()
  await page.keyboard.press("Space")
  await expect(filter).toHaveAttribute("aria-pressed", "true")
  await expect(filter).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(accountB).toBeVisible()

  await page.setViewportSize({ width: 390, height: 940 })
  await expect(source).toBeVisible()
  await expect(group).toBeVisible()
  expect(await accountA.evaluate((card) => card.scrollWidth)).toBe(
    await accountA.evaluate((card) => card.clientWidth),
  )

  await page.setViewportSize({ width: 1536, height: 940 })
  const [wideSource, details] = await Promise.all([
    source.boundingBox(),
    accountA.getByRole("button", { name: "Details Expand" }).boundingBox(),
  ])
  expect(wideSource!.y + wideSource!.height).toBeLessThanOrEqual(details!.y)

  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await expect(
    panel.getByRole("button", { name: /^Comparison Account A/ }),
  ).toHaveCount(0)
  await openModelListEditor(page, "filters")
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Comparison Account A/ })
    .click()
  await closeModelListEditor(page)
  await panel.getByRole("button", { name: /^Comparison Account B/ }).click()
  await expect(
    panel.getByText("Comparison Account A", { exact: true }),
  ).toHaveCount(1)
  await expect(accountA).toBeVisible()
  await expect(accountB).toBeVisible()
  await panel
    .getByRole("button", { name: /^Comparison Account A/, pressed: true })
    .click()
  await expect(accountA).toHaveCount(0)
  await expect(accountB).toBeVisible()
  await expect(
    panel.getByRole("button", { name: /^Comparison Account B/, pressed: true }),
  ).toBeVisible()
})

test("keeps a loading account selection removable when both catalogs omit account summaries", async ({
  context,
  extensionId,
  page,
}) => {
  const banana = "https://bananarouter.com"
  const pm = "https://pm.example.com"
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "banana",
      site_name: "BananaRouter",
      site_type: SITE_TYPES.BANANAROUTER,
      site_url: banana,
    }),
    createStoredAccount({
      id: "pm",
      site_name: "PM-API",
      site_type: SITE_TYPES.PMAPI,
      site_url: pm,
    }),
  ])
  const catalogs = createDeferred<void>()
  for (const [url, json] of [
    [`${banana}/api/user/profile`, { id: 1, username: "e2e-user", balance: 1 }],
    [`${banana}/api/models`, bananaModels],
    [`${banana}/api/tokens/group-options`, bananaGroupOptions],
    [`${pm}/api/pricing`, { success: true, data: pmPricing }],
    [`${pm}/api/me`, { success: true, data: { id: 1, username: "e2e-user" } }],
    [`${pm}/api/token-groups`, { success: true, data: ["standard"] }],
  ] as const) {
    await context.route(url, async (route) => {
      await catalogs.promise
      await route.fulfill({ json })
    })
  }

  try {
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#${MENU_ITEM_IDS.MODELS}`,
    )
    const pending = page.getByRole("button", { name: "BananaRouter loading" })
    await pending.click()
    await expect(pending).toHaveAttribute("aria-pressed", "true")
  } finally {
    catalogs.resolve()
  }

  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  const results = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  await expect(page.getByRole("button", { name: "Refresh Data" })).toBeEnabled()
  await expect(results).toContainText("gpt-image-2")
  await expect(results).not.toContainText("group-chat")
  const clear = panel.getByRole("button", { name: "Clear Only BananaRouter" })
  await expect(clear).toBeVisible()
  await expect(
    panel.getByRole("button", { name: "Clear filters" }),
  ).toBeVisible()
  const search = panel.getByRole("textbox", { name: "Search models" })
  await search.fill("group-chat")
  await expect(
    page
      .getByRole("region", { name: "Search results" })
      .getByText("No matching models found", { exact: true }),
  ).toBeVisible()
  await clear.click()
  await expect(search).toHaveValue("group-chat")
  await expect(results).toContainText("group-chat")
  await expect(clear).toHaveCount(0)
})

async function seedMixedOpenRouterModelList(context: BrowserContext) {
  const serviceWorker = await getServiceWorker(context)
  const ordinaryModel: ModelPricing = {
    model_name: "ordinary-account-model",
    model_description: "Ordinary account model",
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: ["default"],
    supported_endpoint_types: ["chat_completions"],
  }

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "ordinary-catalog-account",
      site_name: "Ordinary Catalog Account",
      site_url: MODEL_LIST_BASE_URL,
      account_info: {
        id: "ordinary-user",
        username: "ordinary-user",
        access_token: "ordinary-account-token",
      },
    }),
    createStoredAccount({
      id: OPENROUTER_ACCOUNT_A_ID,
      site_name: "Example OpenRouter A",
      site_url: OPENROUTER_WEB_ORIGIN,
      site_type: SITE_TYPES.OPENROUTER,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "openrouter-user-a",
        username: "OpenRouter user A",
        access_token: OPENROUTER_MANAGEMENT_KEYS[0],
      },
    }),
    createStoredAccount({
      id: OPENROUTER_ACCOUNT_B_ID,
      site_name: "Example OpenRouter B",
      site_url: OPENROUTER_WEB_ORIGIN,
      site_type: SITE_TYPES.OPENROUTER,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "openrouter-user-b",
        username: "OpenRouter user B",
        access_token: OPENROUTER_MANAGEMENT_KEYS[1],
      },
    }),
  ])

  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    models: [ordinaryModel.model_name],
    pricingModels: [ordinaryModel],
    groups: {
      default: { desc: "Default", ratio: 1 },
    },
  })

  const publicCatalogRequests: Array<{
    url: string
    headers: Record<string, string>
    postData: string | null
  }> = []
  const personalizedCatalogRequests: Array<{
    url: string
    authorization?: string
  }> = []
  let fallbackAccountAttempts = 0
  await context.route(`${OPENROUTER_API_BASE_URL}/models**`, async (route) => {
    const request = route.request()
    const requestUrl = new URL(request.url())
    const authorization = request.headers().authorization

    if (requestUrl.pathname.endsWith("/models/user")) {
      personalizedCatalogRequests.push({
        url: request.url(),
        ...(authorization ? { authorization } : {}),
      })

      if (authorization === `Bearer ${OPENROUTER_MANAGEMENT_KEYS[1]}`) {
        fallbackAccountAttempts += 1
        if (fallbackAccountAttempts === 1) {
          await route.fulfill({
            status: 403,
            contentType: "application/json",
            body: JSON.stringify({ message: "fixture permission failure" }),
          })
          return
        }
      }

      const isSecondAccount =
        authorization === `Bearer ${OPENROUTER_MANAGEMENT_KEYS[1]}`
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: isSecondAccount
                ? OPENROUTER_PERSONALIZED_MODEL_B_ID
                : OPENROUTER_PERSONALIZED_MODEL_A_ID,
              name: isSecondAccount
                ? OPENROUTER_PERSONALIZED_MODEL_B_NAME
                : OPENROUTER_PERSONALIZED_MODEL_A_NAME,
              description: "Personalized example model",
              context_length: 64_000,
              pricing: {
                prompt: "0.000001",
                completion: "0.000002",
                request: "0.005",
                image_output: "0.02",
                overrides: [
                  {
                    min_prompt_tokens: 200_000,
                    prompt: "0.000003",
                  },
                ],
              },
              architecture: {
                input_modalities: ["text", "image"],
                output_modalities: ["text"],
                tokenizer: "Example tokenizer",
              },
              supported_parameters: ["temperature", "tools"],
              reasoning: {
                default_enabled: true,
                supported_efforts: ["medium", "high"],
              },
              top_provider: {
                context_length: 48_000,
                max_completion_tokens: 4096,
                is_moderated: true,
              },
              per_request_limits: {
                prompt_tokens: 32_000,
                completion_tokens: 2048,
              },
              benchmarks: {
                design_arena: [
                  {
                    arena: "models",
                    category: "website",
                    elo: 1385.2,
                    win_rate: 62.5,
                    rank: 5,
                  },
                ],
              },
              links: {
                details: `/api/v1/models/${
                  isSecondAccount
                    ? OPENROUTER_PERSONALIZED_MODEL_B_ID
                    : OPENROUTER_PERSONALIZED_MODEL_A_ID
                }/endpoints`,
              },
            },
          ],
          total_count: 1,
          links: { next: null },
        }),
      })
      return
    }

    publicCatalogRequests.push({
      url: request.url(),
      headers: request.headers(),
      postData: request.postData(),
    })

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: OPENROUTER_MODEL_ID,
            name: OPENROUTER_MODEL_DISPLAY_NAME,
            description: "Provider-wide example model",
            context_length: 64_000,
            pricing: {
              prompt: "0.000001",
              completion: "0.000002",
              request: "0.005",
              image_output: "0.02",
              overrides: [
                {
                  min_prompt_tokens: 200_000,
                  prompt: "0.000003",
                },
              ],
            },
            architecture: {
              input_modalities: ["text", "image"],
              output_modalities: ["text"],
              tokenizer: "Example tokenizer",
            },
            supported_parameters: ["temperature", "tools"],
            reasoning: {
              default_enabled: true,
              supported_efforts: ["medium", "high"],
            },
            top_provider: {
              context_length: 48_000,
              max_completion_tokens: 4096,
              is_moderated: true,
            },
            per_request_limits: {
              prompt_tokens: 32_000,
              completion_tokens: 2048,
            },
            benchmarks: {
              design_arena: [
                {
                  arena: "models",
                  category: "website",
                  elo: 1385.2,
                  win_rate: 62.5,
                  rank: 5,
                },
              ],
            },
            links: {
              details: `/api/v1/models/${OPENROUTER_MODEL_ID}/endpoints`,
            },
          },
        ],
        total_count: 1,
        links: { next: null },
      }),
    })
  })

  return { personalizedCatalogRequests, publicCatalogRequests }
}

test.beforeEach(async ({ context, page }, testInfo) => {
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      testInfo.tags.includes("@pricing-503") &&
      message.location().url === `${PRICE_COMPARISON_BASE_URL_B}/api/pricing` &&
      /Failed to load resource: .*status of 503/u.test(message.text()),
    ignoreConsoleErrorPatterns: [/Failed to load resource: .*status of 403/u],
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
})

test("keeps the fee captions on adjacent mixed and single-rate cards", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await context.route(`${OPENROUTER_API_BASE_URL}/models**`, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "fixture/mixed-rates",
            name: "Mixed rates",
            pricing: {
              prompt: "0.00000005",
              completion: "0.0000004",
              request: "0",
              input_cache_read: "0.000000005",
            },
          },
          {
            id: "fixture/image-rate",
            name: "Image rate",
            pricing: { image: "0.0347" },
          },
        ],
        total_count: 2,
        links: { next: null },
      },
    }),
  )
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: OPENROUTER_ACCOUNT_A_ID,
      site_name: "OpenRouter",
      site_url: OPENROUTER_WEB_ORIGIN,
      site_type: SITE_TYPES.OPENROUTER,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "openrouter-user-a",
        username: "openrouter-user-a",
        access_token: OPENROUTER_MANAGEMENT_KEYS[0],
      },
    }),
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: OPENROUTER_ACCOUNT_A_ID },
    expectations: { modelNames: ["Mixed rates", "Image rate"], totalModels: 2 },
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const mixedCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "Mixed rates", exact: true }),
  })
  const imageCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "Image rate", exact: true }),
  })
  const panel = page.getByRole("tabpanel").filter({ has: mixedCard })
  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(mixedCard.getByText("请求", { exact: true })).toHaveCount(0)
  await expect(mixedCard.getByText("$0 / 次", { exact: true })).toHaveCount(0)
  await expect(mixedCard.getByText("缓存读取", { exact: true })).toBeVisible()
  await expect(imageCard.getByText("图片", { exact: true })).toBeVisible()
  await expect(
    imageCard.getByText("$0.0347 / 张", { exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: panel,
    captureTarget: panel,
    id: "adjacent-pricing-items-zh-CN",
    extensionDir,
  })
})

test("keeps batch settings compact and groups search and status filtering", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await seedModelListAccount(
    context,
    PRICING_MODELS,
    "Model Catalog Account",
    undefined,
    [
      createStubApiToken(),
      createStubApiToken({ id: 2, group: "vip", key: "sk-existing-vip-token" }),
    ],
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 3 },
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByTestId(MODEL_LIST_TEST_IDS.batchVerifyButton).click()
  const dialog = page.locator('[data-slot="modal-content"]')
  const probes = dialog.getByRole("button", { name: /^Test items/ })
  const textProbe = dialog.getByRole("checkbox", {
    name: "Text generation",
    exact: true,
  })
  const planned = dialog.getByText(/Planned probe calls/)
  const status = dialog.getByRole("status")
  await expect(
    dialog.getByRole("combobox", { name: "Test mode" }),
  ).toContainText("Streaming")
  await expect(probes).toHaveAttribute("aria-expanded", "false")
  await expect(textProbe).toBeHidden()
  const hasFriendlyFooter = (await status.innerText()).trim().length > 0
  const hasLegacyFooter = !hasFriendlyFooter
  if (hasLegacyFooter) await expect(planned).toBeVisible()
  else {
    await expect(status).toContainText(/models? can be tested/)
    await expect(planned).toBeHidden()
    const filters = dialog.getByRole("group", { name: "Filter models" })
    await expect(filters.getByRole("searchbox")).toBeVisible()
    await expect(filters.getByRole("button", { name: "Total 3" })).toBeVisible()
  }
  await expect(dialog.getByText("Compatible key", { exact: true })).toHaveCount(
    3,
  )
  const footer = dialog.locator('[data-slot="modal-footer"]')
  const rows = dialog.getByTestId(/^batch-verify-row-/)
  await expect(rows).toHaveCount(3)
  for (const row of await rows.all()) {
    expect(
      (await row.boundingBox())!.y + (await row.boundingBox())!.height,
    ).toBeLessThanOrEqual((await footer.boundingBox())!.y)
  }
  await captureVisualViews({
    page,
    ready: dialog,
    captureTarget: dialog,
    id: "batch-compact-idle",
    extensionDir,
  })
  await probes.click()
  await expect(textProbe).toBeVisible()
  if (hasFriendlyFooter) {
    await expect(status).toContainText(/models? can be tested/)
    await dialog.getByText("Test details", { exact: true }).click()
    await expect(planned).toBeVisible()
  } else await expect(planned).toBeVisible()
  await captureVisualViews({
    page,
    ready: textProbe,
    captureTarget: dialog,
    id: "batch-compact-expanded",
    extensionDir,
  })
  if (hasFriendlyFooter)
    await dialog.getByText("Test details", { exact: true }).click()
  await probes.click()
  if (!hasFriendlyFooter) await expect(planned).toBeVisible()
  const expectLayerInsidePanel = async (
    layer: Locator,
    width: number,
    state: string,
  ) => {
    await expect(layer).toBeVisible()
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      )
    })
    const geometry = await layer.evaluate((element) => {
      const panel = element.closest('[data-slot="modal-panel"]')!
      const body = panel.querySelector('[data-slot="modal-body"]')!
      const bounds = (target: Element) => {
        const { left, right, top, bottom } = target.getBoundingClientRect()
        return { left, right, top, bottom }
      }
      return {
        layer: bounds(element),
        panel: bounds(panel),
        scrollWidth: body.scrollWidth,
        clientWidth: body.clientWidth,
        scrollLeft: body.scrollLeft,
      }
    })
    await test.info().attach(`geometry-${width}-${state}`, {
      body: JSON.stringify(geometry, null, 2),
      contentType: "application/json",
    })
    const label = `${width}px ${state}`
    expect
      .soft(geometry.layer.left, label)
      .toBeGreaterThanOrEqual(geometry.panel.left)
    expect
      .soft(geometry.layer.right, label)
      .toBeLessThanOrEqual(geometry.panel.right)
    expect
      .soft(geometry.layer.top, label)
      .toBeGreaterThanOrEqual(geometry.panel.top)
    expect
      .soft(geometry.layer.bottom, label)
      .toBeLessThanOrEqual(geometry.panel.bottom)
    expect
      .soft(geometry.scrollWidth, label)
      .toBeLessThanOrEqual(geometry.clientWidth)
    expect.soft(geometry.scrollLeft, label).toBe(0)
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id: `batch-${width}-${state}`,
      extensionDir,
      useConfiguredViews: false,
    })
  }
  const chip = dialog.getByRole("button", { name: /^Concurrency per origin/ })
  const concurrency = dialog.getByRole("dialog", {
    name: "Concurrency per origin",
  })
  const input = concurrency.getByRole("textbox", {
    name: "Concurrency per origin",
  })
  const increase = concurrency.getByRole("button", {
    name: "Increase concurrency",
  })
  const start = dialog.getByRole("button", { name: "Start batch test" })
  const expectCompactAlignment = async (width: number) => {
    const filters = [
      "Total 3",
      "Passed 0",
      "Failed 0",
      "Skipped 0",
      "Stopped 0",
    ].map((name) => dialog.getByRole("button", { name, exact: true }))
    const ys = await Promise.all(
      filters.map(async (filter) => (await filter.boundingBox())!.y),
    )
    // The compact group is one row on desktop and intentionally stacks at 390px.
    if (width > 500) expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(2)
    else expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1)
  }
  const expectDesktopAnchor = async () => {
    const anchor = (await chip.boundingBox())!
    const layer = (await concurrency.boundingBox())!
    expect(layer.x).toBeCloseTo(anchor.x, 0)
    expect(layer.y - (anchor.y + anchor.height)).toBeCloseTo(4, 0)
  }
  for (const width of [1440, 900, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const information = dialog.locator("summary").filter({
      hasText: /Test information|Test details/,
    })
    await information.focus()
    await information.press("Enter")
    const hint = dialog.getByText(/Results are advisory/)
    await expectLayerInsidePanel(hint.locator(".."), width, "information")
    await expect(dialog.getByText(/Only checked entries run/)).toBeVisible()
    await information.press("Enter")
    await expect(hint).toBeHidden()
    await chip.click()
    await expect(input).toHaveValue("2")
    await expect(start).toBeEnabled()
    await expectLayerInsidePanel(concurrency, width, "default-2")
    if (width === 1440) await expectDesktopAnchor()

    await input.fill("8")
    await expect(concurrency.getByText(/Above 6/)).toBeVisible()
    await expect(start).toBeEnabled()
    await expectLayerInsidePanel(concurrency, width, "warning-8")
    await test.step(`click the plus button at ${width}px`, async () => {
      const { x, y, hit } = await increase.evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect()
        const x = left + width / 2
        const y = top + height / 2
        return { x, y, hit: button.contains(document.elementFromPoint(x, y)) }
      })
      expect.soft(hit, `${width}px plus button is reachable`).toBe(true)
      if (!hit) return
      // Click the painted control without letting locator.click scroll it into view.
      await page.mouse.click(x, y)
      await expect(input).toHaveValue("9")
    })
    await input.fill("8")
    await input.press("Escape")
    await expect(concurrency).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect(chip).toBeFocused()
    await chip.click()
    await expect(input).toHaveValue("8")

    await input.fill("17")
    await expect(input).toHaveAttribute("aria-invalid", "true")
    await expect(
      concurrency.getByText("Enter an integer from 1 to 16"),
    ).toBeVisible()
    await expect(start).toBeDisabled()
    await expect(increase).toBeDisabled()
    await expectLayerInsidePanel(concurrency, width, "invalid-17")
    await dialog.getByRole("heading", { name: "Batch Test Models" }).click()
    await expect(input).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect(start).toBeDisabled()
    await chip.click()
    await expect(input).toHaveValue("17")
    await dialog.getByRole("button", { name: "2", exact: true }).click()
    if (width === 390) {
      const search = dialog.getByRole("searchbox")
      // The right-aligned narrow popover covers the search field's center.
      await search.click({ position: { x: 8, y: 8 } })
      await expect(search).toBeFocused()
    } else {
      await input.press("Escape")
    }
    await expect(input).toBeHidden()
    await expect(start).toBeEnabled()
    await expectCompactAlignment(width)
  }
  await captureVisualViews({
    page,
    ready: dialog,
    captureTarget: dialog,
    id: "batch-compact-390",
    extensionDir,
  })

  await test.step("reposition an open editor when the dialog narrows and widens", async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await chip.click()
    await input.fill("8")
    await expectDesktopAnchor()
    await page.setViewportSize({ width: 820, height: 900 })
    await expectLayerInsidePanel(concurrency, 820, "resize-open-8")
    await expect(input).toHaveValue("8")
    await expect(input).toBeFocused()
    await increase.click()
    await expect(input).toHaveValue("9")
    await input.fill("8")
    await page.setViewportSize({ width: 1440, height: 900 })
    await expectLayerInsidePanel(concurrency, 1440, "resize-open-8")
    await expectDesktopAnchor()
    await expect(input).toHaveValue("8")
    await input.press("Escape")
    await expect(chip).toBeFocused()
  })
})

test("keeps narrow batch settings reachable after manual and automatic collapse", async ({
  context,
  extensionId,
  page,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await seedModelListAccount(context)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 3 },
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId(MODEL_LIST_TEST_IDS.batchVerifyButton).click()
  const dialog = page.getByRole("dialog")
  const settings = dialog.getByRole("button", {
    name: "Settings",
    exact: true,
  })
  const mode = dialog.getByRole("combobox", { name: "Test mode" })
  const results = dialog.getByRole("searchbox")
  await expect(results).toBeVisible()
  await settings.click()
  await expect(mode).toBeVisible()
  await dialog.getByRole("button", { name: "Models to run" }).click()
  await expect(results).toBeVisible()
  await settings.click()
  await expect(mode).toBeVisible()
  await dialog.getByRole("button", { name: "Start batch test" }).click()
  await expect(dialog.getByRole("button", { name: "Skipped 3" })).toBeVisible()
  await settings.click()
  await expect(mode).toBeVisible()
  await dialog.getByRole("button", { name: "Models to run" }).click()
  await expect(results).toBeVisible()
  const rows = dialog.getByTestId(/^batch-verify-row-/)
  await expect(rows).toHaveCount(3)
  for (const row of await rows.all()) {
    await expect(row).toHaveCSS("border-bottom-width", "1px")
  }
})

test("loads account-backed models from the options route", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await seedModelListAccount(context)

  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: {
      sourceLabel: "Model Catalog Account",
      modelNames: ["gpt-4o-mini", "claude-3-5-sonnet", "gemini-1.5-flash"],
      totalModels: 3,
    },
  })
  const copy = page.getByRole("button", { name: "Copy site URL", exact: true })
  const open = page.getByRole("button", { name: "Open site", exact: true })
  const originalViewport = page.viewportSize()
  const narrow = { width: 390, height: 800 }
  await page.setViewportSize(narrow)
  await expect(open).toBeInViewport({ ratio: 1 })
  await expectSiteActionsInSelectorRow(page, copy, open)
  if (originalViewport) await page.setViewportSize(originalViewport)
  await captureVisualViews({
    page,
    extensionDir,
    ready: open,
    captureTarget: open.locator(".."),
    id: "account-source-actions",
    beforeCapture: () => waitForModelToast(page),
    views: [
      { id: "desktop", width: 1280, height: 800, theme: "light" },
      { id: "narrow", ...narrow, theme: "dark" },
    ],
  })
  await expect(open).toHaveText("")
  await open.hover()
  await expect(page.getByRole("tooltip")).toHaveText("Open site")
  await copy.click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(MODEL_LIST_BASE_URL)
  await page.keyboard.press("Tab")
  await expect(open).toBeFocused()
  await expectFocusedSiteActionToOpen(page, MODEL_LIST_BASE_URL)
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  await page
    .getByRole("button", { name: "Details Expand", exact: true })
    .first()
    .click()
  await expect(
    page.getByRole("heading", { name: "View calculation", exact: true }),
  ).toBeVisible()
  const sourceLink = page
    .getByRole("link", { name: "View pricing source", exact: true })
    .first()
  await expect(sourceLink).toBeVisible()
  await expect(sourceLink).toHaveAttribute("target", "_blank")
  const destination = new URL((await sourceLink.getAttribute("href"))!)
  expect(destination.origin).toBe(new URL(MODEL_LIST_BASE_URL).origin)
  expect(destination.pathname).toBe("/pricing")
  expect(["gpt-4o-mini", "claude-3-5-sonnet", "gemini-1.5-flash"]).toContain(
    destination.searchParams.get("search"),
  )
})

test("keeps model controls together above prices for a numeric site name", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, [atIndex(PRICING_MODELS, 0)], "243344")
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 1 },
  })
  const card = page
    .locator("[data-model-row-key]")
    .filter({ hasText: "gpt-4o-mini" })
  const title = card.getByRole("heading", { name: "gpt-4o-mini" })
  const scope = card.getByRole("group", { name: "Site and group" })
  const site = scope.getByRole("button", { name: "243344" })
  const status = card.getByText("Not tested", { exact: true })
  const group = scope.getByRole("combobox", { name: "Model group" })
  const capabilities = card.getByRole("button", { name: "Model Capabilities" })
  await expect(site).toBeVisible()
  await expect(status).toBeVisible()
  await expect(group).toBeVisible()
  await expect(capabilities).toHaveCount(0)
  await page
    .getByText("Model data loaded successfully", { exact: true })
    .waitFor({ state: "hidden" })
  for (const [id, width] of [
    ["wide", 1536],
    ["medium", 1100],
    ["narrow", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1400 })
    const groupY = await verticalCenter(group)
    const siteEnd = await site.evaluate(
      (node) => node.getBoundingClientRect().right,
    )
    const groupStart = await group.evaluate(
      (node) => node.getBoundingClientRect().left,
    )
    expect(groupStart - siteEnd).toBeCloseTo(1)
    expect(Math.abs((await verticalCenter(site)) - groupY)).toBeLessThanOrEqual(
      1,
    )
    expect(
      Math.abs((await verticalCenter(status)) - groupY),
    ).toBeLessThanOrEqual(1)
    expect(groupY).toBeLessThan(
      await verticalCenter(card.getByText("Input", { exact: true })),
    )
    await expect(title).toBeVisible()
    await expect(status).toHaveCSS(
      "height",
      await scope.evaluate((node) => getComputedStyle(node).height),
    )
    expect(
      await card.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1)
    await captureVisualViews({
      page,
      extensionDir,
      ready: group,
      captureTarget: card,
      id: `model-controls-${id}`,
    })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const copy = page
    .getByRole("dialog")
    .getByRole("button", { name: "Copy site URL" })
  await site.hover()
  await expect(copy).toBeVisible()
  await site.click()
  await expect(site).toHaveAttribute("aria-expanded", "true")
  await expect(copy).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: copy,
    id: "model-site-click",
  })
  await site.click()
  await expect(copy).toBeHidden()
})

const LONG_GROUP_NAME =
  "Long default route name that would otherwise push the selector beyond the card"

test("keeps a numeric site readable beside long model groups", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const model = {
    ...atIndex(PRICING_MODELS, 0),
    groupDisplayNames: { default: LONG_GROUP_NAME },
  }
  await seedModelListAccount(
    context,
    [
      model,
      {
        ...model,
        model_name: "single-group-model",
        enable_groups: ["default"],
      },
    ],
    "243344",
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 2 },
  })
  await page
    .getByText("Model data loaded successfully", { exact: true })
    .waitFor({ state: "hidden" })
  const cards = page.locator("[data-model-row-key]")
  const selectable = cards.filter({ hasText: model.model_name })
  const single = cards.filter({ hasText: "single-group-model" })
  const selector = selectable.getByRole("combobox", { name: "Model group" })
  await selectable.getByRole("button", { name: "243344" }).focus()
  await page.keyboard.press("Tab")
  await expect(selector).toBeFocused()
  await page.keyboard.press("Enter")
  await page.getByRole("option", { name: LONG_GROUP_NAME }).click()
  await expect(selector).toContainText(LONG_GROUP_NAME)
  await expect(single.getByRole("combobox")).toHaveCount(0)

  for (const width of [390, 340]) {
    await page.setViewportSize({ width, height: 1400 })
    for (const [state, card] of [
      ["selected", selectable],
      ["single", single],
    ] as const) {
      const scope = card.getByRole("group", { name: "Site and group" })
      const site = scope.getByRole("button", { name: "243344" })
      const label = site.getByText("243344", { exact: true })
      const group = scope.getByText(LONG_GROUP_NAME)
      await expect(group).toBeVisible()
      await captureVisualViews({
        page,
        extensionDir,
        ready: scope,
        captureTarget: card,
        id: `numeric-site-${state}-${width}`,
      })
      const { clientWidth, scrollWidth } = await label.evaluate((node) => ({
        clientWidth: node.clientWidth,
        scrollWidth: node.scrollWidth,
      }))
      expect(clientWidth).toBeGreaterThan(0)
      expect(clientWidth, `${state} at ${width}px`).toBe(scrollWidth)
      expect(
        await card.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1)
    }
    await expectGroupSelectorInsideRow(selector)
  }
})

test("keeps a long account group label inside its model row on narrow screens", async ({
  context,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedModelListAccount(context, [
    {
      ...atIndex(PRICING_MODELS, 0),
      model_name: "long-group-label-model",
      groupDisplayNames: {
        default: LONG_GROUP_NAME,
        vip: "Long premium route name that also needs a bounded selector width",
      },
    },
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: {
      sourceLabel: "Model Catalog Account",
      modelNames: ["long-group-label-model"],
      totalModels: 1,
    },
  })

  const modelRow = page
    .locator("[data-model-row-key]")
    .filter({ hasText: "long-group-label-model" })
  const groupSelector = modelRow.getByRole("combobox", {
    name: "Model group",
  })
  await groupSelector.click()
  await page.getByRole("option", { name: LONG_GROUP_NAME }).click()
  await expectGroupSelectorInsideRow(groupSelector)
})

async function expectGroupSelectorInsideRow(groupSelector: Locator) {
  const layout = await groupSelector.evaluate((selector) => {
    const selectorBounds = selector.getBoundingClientRect()
    const rowBounds = selector
      .closest("[data-model-row-key]")
      ?.getBoundingClientRect()
    const label = selector.querySelector("span.flex-1.truncate")
    const arrow = selector.querySelector("svg")
    const arrowBounds = arrow?.getBoundingClientRect()

    return {
      selectorInsideRow:
        rowBounds !== undefined && selectorBounds.right <= rowBounds.right + 1,
      labelCanShrink:
        label !== null && getComputedStyle(label).minWidth === "0px",
      arrowInsideSelector:
        arrowBounds !== undefined &&
        arrowBounds.width > 0 &&
        arrowBounds.left >= selectorBounds.left - 1 &&
        arrowBounds.right <= selectorBounds.right + 1,
    }
  })

  expect(layout).toEqual({
    selectorInsideRow: true,
    labelCanShrink: true,
    arrowInsideSelector: true,
  })
}

for (const width of [1536, 390]) {
  test(`keeps the account pricing link for an unresolved expression at ${width}px`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    await page.setViewportSize({ width, height: 3000 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await stubLlmMetadataIndex(context)
    const models = Object.entries({
      "expression-model": "arbitrary()",
      "expression-version": 'v9:tier("base", c * 2)',
      "condition-syntax": 'c == 100 ? tier("a", c * 2) : tier("b", c * 3)',
      "request-condition":
        '(tier("base", c * 2)) * (header("x") == "y" ? 2 : 1)',
    }).map(([model_name, billing_expr]) => ({
      ...atIndex(PRICING_MODELS, 0),
      model_name,
      model_description: "",
      billing_mode: "tiered_expr",
      billing_expr,
    }))
    await seedModelListAccount(context, models)
    await verifyAccountModelCatalogUsage({
      page,
      extensionId,
      account: { accountId: "model-list-account" },
      expectations: {
        sourceLabel: "Model Catalog Account",
        totalModels: models.length,
      },
    })
    const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    const cardFor = (name: string) =>
      display.locator('[data-slot="card"]').filter({
        has: page.getByRole("heading", { name, exact: true }),
      })
    for (const { model_name } of models) {
      const card = cardFor(model_name)
      await card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
      await assertModelDisclosure(card, true)
    }
    await captureVisualViews({
      page,
      extensionDir,
      ready: display,
      captureTarget: display,
      beforeCapture: () => waitForModelToast(page),
      id: `account-expressions-${width}`,
    })
    for (const { model_name } of models) {
      const card = cardFor(model_name)
      await expect(card).not.toContainText(
        /Base rates|Item prices|Detailed Pricing|\$0/,
      )
      await expect(
        card.getByText("No published price", { exact: true }),
      ).toHaveCount(2)
      await expect(card).toContainText(
        "Some billing rules cannot currently be calculated",
      )
      const source = card.getByRole("link", { name: "View pricing source" })
      const url = `${MODEL_LIST_BASE_URL}/pricing?search=${model_name}`
      await expect(source).toHaveCount(1)
      await expect(source).toBeVisible()
      await expect(source).toHaveAttribute("href", url)
      await card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
      // A narrow card can move a site menu under the pointer as it collapses.
      await page.mouse.move(0, 0)
      await expect(source).toBeVisible()
      await context.route(url, (route) => route.fulfill({ body: "Pricing" }))
      const opened = page.waitForEvent("popup")
      await source.click()
      const pricing = await opened
      await expect(pricing).toHaveURL(url)
      await pricing.close()
    }
  })
}

test("explains unavailable legacy pricing in expanded comparison details", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, [
    {
      ...PRICING_MODELS[0]!,
      model_name: "invalid-price-model",
      token_price_usd_per_million: {},
      price_metadata: {
        source: "none",
        precision: "unavailable",
        unavailable_reason: "official-price-missing",
      },
    },
    atIndex(PRICING_MODELS, 1),
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: {
      sourceLabel: "Model Catalog Account",
      modelNames: ["invalid-price-model", "claude-3-5-sonnet"],
      totalModels: 2,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const unpriced = display
    .locator("[data-model-row-key]")
    .filter({ hasText: "invalid-price-model" })
  await unpriced.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  await expect(
    unpriced.getByText("Detailed Pricing", { exact: true }),
  ).toBeVisible()
  await expect(
    unpriced
      .getByText("No price found for this model.", {
        exact: true,
      })
      .and(display.locator("div")),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: unpriced,
    captureTarget: unpriced,
    id: "unavailable-comparison-details",
    extensionDir,
  })
})

test("groups same-model offers when comparing prices at narrow options width", async ({
  context,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 900 })
  await seedPriceComparisonAccounts(context)

  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Comparison Account A",
      modelNames: [PRICE_COMPARISON_MODEL_ID],
      totalModels: 1,
    },
  })

  await page.setViewportSize({ width: 720, height: 900 })
  await expect(page.getByRole("button", { name: "Refresh Data" })).toBeVisible()
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  await expect(page).toHaveURL((url) => {
    return (
      url.hash === `#${MENU_ITEM_IDS.MODELS}` &&
      url.searchParams.get("accountId") === "all"
    )
  })

  const comparisonGroup = page.getByRole("region", {
    name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
  })
  await expect(comparisonGroup).toBeVisible()
  await expect(comparisonGroup).toContainText("Comparable offers: 2")
  await expect(comparisonGroup).toContainText("Comparison Account A")
  await expect(comparisonGroup).toContainText("Comparison Account B")

  await expect(comparisonGroup).toBeVisible()
  expect(
    await comparisonGroup.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true)

  await openModelListEditor(page, "scenario")
  await page.getByRole("combobox", { name: "Use case" }).click()
  await page.getByRole("option", { name: "Coding agent" }).click()
  await closeModelListEditor(page)
  await expect(comparisonGroup).toContainText("Comparable offers: 1")
  await expect(comparisonGroup).toContainText(
    "Not compared under current conditions: 1",
  )
  await expect(comparisonGroup.getByRole("note")).toContainText(
    "The offers below are excluded from comparison; see each offer for the reason.",
  )
  await expect(comparisonGroup).toContainText("Comparison Account A")
  await expect(comparisonGroup).toContainText("Comparison Account B")
  await comparisonGroup.scrollIntoViewIfNeeded()
  await expect(comparisonGroup).toBeVisible()
  expect(
    await comparisonGroup.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true)
})

test("compares peak rates across partial, unavailable and complete group quotes", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-14T10:00:00+08:00"))
  await page.setViewportSize({ width: 1440, height: 5600 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(
    context,
    [{ ...atIndex(PRICING_MODELS, 0), ...sharedRows.timed }],
    "Model Catalog Account",
    {
      default: { desc: "Default", ratio: 1 },
      priority: { desc: "Priority", ratio: 2 },
    },
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 1 },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const controls = page.getByRole("region", {
    name: "Set conditions",
    exact: true,
  })
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "USD ($)" }).click()
  await closeModelListEditor(page)
  // A closing popover can return focus after it disappears and dismiss
  // the next editor. Wait for that handoff before switching editors.
  await expect(
    page.getByRole("button", {
      name: MODEL_LIST_EDITOR_NAMES.view,
      exact: true,
    }),
  ).toBeFocused()
  const scenarioTrigger = page.getByRole("button", {
    name: MODEL_LIST_EDITOR_NAMES.scenario,
  })
  const setWeights = async (
    input: number,
    output: number,
    cacheWrite: number,
  ) => {
    await openModelListEditor(page, "scenario")
    for (const [meter, value] of Object.entries({
      input,
      output,
      cacheRead: 0,
      cacheWrite,
    })) {
      await controls
        .locator(`#model-price-comparison-weight-${meter}`)
        .fill(String(value))
    }
    await closeModelListEditor(page)
    await expect(scenarioTrigger).toBeFocused()
  }
  await setWeights(70, 20, 10)
  const card = page.getByRole("region", {
    name: "time-window-model Token-based billing",
  })
  await card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const group = card.getByRole("combobox", { name: "Model group" })
  const capture = async (
    state: string,
    subtotal: string | null,
    target = card,
  ) => {
    const details = target.getByRole("region", { name: "View calculation" })
    if (subtotal) {
      await expect(details.getByRole("table")).toContainText(subtotal)
    } else {
      await expect(target).toContainText("Choose Billing response format")
      await expect(target).not.toContainText("Known subtotal")
      await expect(details.getByRole("table")).toHaveCount(0)
    }
    const peak = {
      name: /^Asia\/Shanghai Hour >= 9 · Asia\/Shanghai Hour < 12$/,
    }
    const doubled = state !== "auto" && state !== "restored"
    const current = details.getByRole("group", peak)
    const alternate = target.locator("li details")
    if (target === card) {
      await expect(alternate).toHaveCount(1)
      if ((await alternate.getAttribute("open")) === null) {
        await expect(target.getByRole("group", peak)).toHaveCount(1)
        await alternate.locator("summary").click()
      }
    }
    await expect(target.getByRole("group", peak)).toHaveCount(
      target === card ? 2 : 1,
    )
    await expect(current).toContainText("Matched rule")
    await expect(current).toContainText(doubled ? "$6.0000" : "$3.0000")
    await expect(current).toContainText(doubled ? "$18.0000" : "$9.0000")
    await expect(current).toContainText(doubled ? "$0.2000" : "$0.1000")
    const openAI = details.getByRole("group", {
      name: /^Asia\/Shanghai Hour >= 9 · Asia\/Shanghai Hour < 12 · Billing response format: OpenAI$/,
    })
    await expect(
      openAI.getByText("Cache write", { exact: true }).locator(".."),
    ).toContainText(doubled ? "$6.0000" : "$3.0000")
    await captureVisualViews({
      page,
      extensionDir,
      ready: details,
      captureTarget: target,
      id: "timed-" + state,
    })
  }
  const priority = { name: "priority (2x)" }
  const chooseGroup = async (option: { name: string; exact?: boolean }) => {
    await group.click()
    await page.getByRole("option", option).click()
    await expect(group).toBeFocused()
  }
  await capture("auto", "$3.900000")
  await chooseGroup(priority)
  await capture("locked", "$7.800000")
  await openModelListEditor(page, "scenario")
  await controls.getByText("Other billing conditions", { exact: true }).click()
  const format = controls.getByRole("combobox", {
    name: "Billing response format",
  })
  const chooseFormat = async (name: "OpenAI" | "Unspecified") => {
    await format.click()
    await page.getByRole("option", { name, exact: true }).click()
    await expect(format).toContainText(name)
    await page
      .getByRole("dialog", { name: "Adjust comparison" })
      .getByRole("button", { name: "Close", exact: true })
      .click()
    await expect(controls).toBeHidden()
    await expect(scenarioTrigger).toBeFocused()
  }
  await chooseFormat("OpenAI")
  await capture("complete", "$8.400000")
  await openModelListEditor(page, "scenario")
  await controls.getByText("Other billing conditions", { exact: true }).click()
  await chooseFormat("Unspecified")
  await chooseGroup({ name: ALL_GROUPS_OPTION, exact: true })
  await capture("restored", "$3.900000")

  await chooseGroup(priority)
  await setWeights(1, 0, 99)
  await capture("write-partial", "$0.060000")
  await setWeights(0, 0, 100)
  await capture("write-unavailable", null)
  await openModelListEditor(page, "scenario")
  await controls.getByText("Other billing conditions", { exact: true }).click()
  await chooseFormat("OpenAI")
  await capture("write-complete", "$6.000000")
  await openModelListEditor(page, "scenario")
  await controls.getByText("Other billing conditions", { exact: true }).click()
  await chooseFormat("Unspecified")
  await openModelListEditor(page, "view")
  await page.getByRole("switch", { name: "Expand account groups" }).click()
  await closeModelListEditor(page)
  // The deferred list still contains the previously expanded priority card until both groups render.
  const offers = card.locator('[data-slot="card"]')
  await expect(offers).toHaveCount(2)
  const fixed = offers.filter({ hasText: priority.name })
  const disclosure = fixed.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await expect(disclosure).toHaveAttribute("aria-expanded", "false")
  await disclosure.click()
  await expect(disclosure).toHaveAttribute("aria-expanded", "true")
  await capture("write-independent", null, fixed)
})

test("keeps mixed pricing settings compact and opens the missing condition group", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  const pricingModels = [
    {
      ...atIndex(PRICING_MODELS, 0),
      model_name: "tiered-chat",
      enable_groups: ["default", "vip"],
      billing_mode: "tiered_expr",
      billing_expr:
        'len <= 100000 ? tier("short", p * 1 + c * 2) : tier("long", p * 3 + c * 4)',
    },
    {
      ...atIndex(PRICING_MODELS, 0),
      model_name: "timed-chat",
      enable_groups: ["default"],
      billing_mode: "tiered_expr",
      billing_expr:
        'hour("Asia/Shanghai") < 12 ? tier("morning", p * 1 + c * 2) : tier("afternoon", p * 2 + c * 3)',
    },
    ...mediaPricingRows
      .filter((row) => ["gpt-image-2", "wan2.7-t2v"].includes(row.model_name))
      .map((row) => ({
        ...atIndex(PRICING_MODELS, 0),
        ...row,
        enable_groups: ["default"],
      })),
  ]
  await seedModelListAccount(context, pricingModels)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: {
      sourceLabel: "Model Catalog Account",
      totalModels: pricingModels.length,
    },
  })
  const tokenCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "tiered-chat", exact: true }),
  })
  const groups = tokenCard.getByRole("group", {
    name: "Model group",
    exact: true,
  })
  await expect(groups.getByRole("button", { pressed: true })).toContainText(
    "Conditional pricing",
  )
  await expect(groups.getByRole("button", { pressed: false })).toContainText(
    "Conditional pricing",
  )
  await captureVisualViews({
    page,
    ready: groups,
    captureTarget: tokenCard,
    id: "model-conditional-group-chips",
    extensionDir,
  })
  // Taller tier summaries can move the third row outside Virtuoso's render window.
  await page.setViewportSize({ width: 1440, height: 1600 })
  const tieredCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "gpt-image-2", exact: true }),
  })
  const referenceRate = tieredCard.getByText("Image · From", {
    exact: true,
  })
  await expect(referenceRate).toBeVisible()
  await expect(
    tieredCard.getByText("$0.0137 / image", { exact: true }),
  ).toBeVisible()
  await expect(
    tieredCard.getByText("Conditional pricing", { exact: true }),
  ).toBeHidden()
  await expect(
    tieredCard.getByRole("button", { name: /^View \d+ price tiers$/u }),
  ).toHaveCount(0)
  await expect(
    tieredCard.getByRole("button", { name: "Details Expand" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: referenceRate,
    captureTarget: tieredCard,
    id: "model-conditional-rate-summary",
    extensionDir,
    beforeCapture: () =>
      page
        .getByText("Model data loaded successfully")
        .waitFor({ state: "hidden" }),
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const controls = page.getByRole("region", {
    name: "Set conditions",
    exact: true,
  })
  await openModelListEditor(page, "scenario")
  await expect(controls).toBeVisible()
  await expect(page.getByText(/Complete quotes:/)).toHaveCount(0)
  await expect(controls.getByText(/^Compare prices at:/)).toBeVisible()
  await expect(page.getByText("Model data loaded successfully")).toBeHidden()
  for (const width of [1440, 720, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect(
      controls.getByText("Tiered pricing conditions", { exact: true }),
    ).toBeVisible()
    await expect(
      controls.getByText("Image settings", { exact: true }),
    ).toBeVisible()
    await expect(
      controls.getByText("Video settings", { exact: true }),
    ).toBeVisible()
    await expect(
      controls.getByText("Other billing conditions", { exact: true }),
    ).toBeVisible()
    expect(
      await controls.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true)
    const bounds = await controls.boundingBox()
    // On narrow screens, keep the expanded controls within one viewport;
    // font metrics and wrapped copy vary between local and CI platforms.
    expect(bounds!.height).toBeLessThan(
      width >= 1000 ? 600 : page.viewportSize()!.height,
    )
    await controls.screenshot({
      path: testInfo.outputPath(`pricing-groups-${width}.png`),
    })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(controls.getByLabel("Image size", { exact: true })).toBeHidden()
  await expect(
    controls.getByLabel("Video quality", { exact: true }),
  ).toBeHidden()
  const url = page.url()
  await controls.getByText("Image settings", { exact: true }).click()
  const size = controls.getByRole("combobox", {
    name: "Image size",
    exact: true,
  })
  await expect(size).toBeVisible()
  await size.focus()
  await expect(size).toBeFocused()
  await expect(
    controls.getByLabel("Video quality", { exact: true }),
  ).toBeHidden()
  await expect(page).toHaveURL(url)
  await size.click()
  await page.getByRole("option", { name: "2K", exact: true }).click()
  await expect(size).toContainText("2K")
  await controls.getByText("Image settings", { exact: true }).click()
  await expect(size).toBeHidden()
  await controls.getByText("Image settings", { exact: true }).press("Enter")
  await expect(size).toContainText("2K")
  await controls.screenshot({
    path: testInfo.outputPath("pricing-image-expanded.png"),
  })
})

test("retains the full-day output price under a timed OpenRouter input price", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.setFixedTime(new Date("2026-09-07T17:00Z"))
  await page.setViewportSize({ width: 1280, height: 1300 })
  await seedMixedOpenRouterModelList(context)
  await context.route(`${OPENROUTER_API_BASE_URL}/models/user**`, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "test/timed",
            pricing: {
              prompt: "0.000002",
              completion: "0.000004",
              overrides: [
                {
                  utc_start: 1630,
                  utc_end: 30,
                  utc_days: ["monday"],
                  prompt: "0.000001",
                },
              ],
            },
          },
        ],
        total_count: 1,
        links: { next: null },
      },
    }),
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: OPENROUTER_ACCOUNT_A_ID },
    expectations: { sourceLabel: "Example OpenRouter A", totalModels: 1 },
  })
  const card = page
    .getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    .locator('[data-slot="card"]')
  const matched = card.getByRole("row").filter({ hasText: "Matched rule" })
  await expect(matched).toContainText("$1.0000")
  await card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const capture = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: card,
      captureTarget: card,
      beforeCapture: () => waitForModelToast(page),
    })
  await capture("partial")
  const clock = page.getByRole("region", { name: "Preview prices" })
  const previewTime = await openPreviewTime(clock)
  await previewTime.fill("14:30")
  await capture("outside")
  await expect(matched).toContainText("$4.0000")
  await expect(matched).not.toContainText("$1.0000")
  await page.getByRole("button", { name: "Back to now" }).click()
  await expect(matched).toContainText("$4.0000")
  await expect(card).toContainText("Base rates")
})

test("loads personalized OpenRouter catalogs with visible provider fallback and retry", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 480 })
  const { personalizedCatalogRequests, publicCatalogRequests } =
    await seedMixedOpenRouterModelList(context)

  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: OPENROUTER_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Example OpenRouter A",
      totalModels: 1,
    },
  })

  await expect(
    page.getByRole("heading", {
      name: OPENROUTER_PERSONALIZED_MODEL_A_NAME,
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    page.getByText(OPENROUTER_PERSONALIZED_MODEL_A_ID, { exact: true }),
  ).toBeVisible()
  await expect(
    page
      .getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
      .locator("span")
      .getByText("Example OpenRouter A · Personalized Model Catalog", {
        exact: true,
      }),
  ).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialogButton),
  ).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
  ).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.verifyCliSupportButton),
  ).toBeVisible()
  await openModelListEditor(page, "view")
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.batchVerifyButton),
  ).toBeVisible()
  await closeModelListEditor(page)

  await page.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  await expect(
    page.getByRole("heading", { name: "Pricing", exact: true }),
  ).toBeVisible()
  const inputTier = page.getByRole("group", {
    name: "Reference input length (tokens, including cache) · Context: 200001–∞ tokens",
    exact: true,
  })
  await expect(inputTier).toBeVisible()
  await expect(inputTier).toContainText("$3.0000")
  await expect(
    page.getByRole("link", { name: "View pricing source", exact: true }),
  ).toHaveAttribute(
    "href",
    `${OPENROUTER_WEB_ORIGIN}/${OPENROUTER_PERSONALIZED_MODEL_A_ID}`,
  )
  await expect(
    page.getByRole("heading", { name: "Routing provider" }),
  ).toBeVisible()
  await expect(
    page.getByText("Content moderation", { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByLabel("Routing provider").getByText("Yes", { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Benchmarks", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Open provider details" }),
  ).toHaveAttribute(
    "href",
    `${OPENROUTER_WEB_ORIGIN}/api/v1/models/${OPENROUTER_PERSONALIZED_MODEL_A_ID}/endpoints`,
  )
  const personalizedModel = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", {
      name: OPENROUTER_PERSONALIZED_MODEL_A_NAME,
      exact: true,
    }),
  })
  await captureVisualViews({
    page,
    ready: personalizedModel,
    captureTarget: personalizedModel,
    beforeCapture: () => waitForModelToast(page),
    id: "openrouter-personalized-metadata-expanded",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 1800, theme: "light" }],
  })

  await expect.poll(() => personalizedCatalogRequests.length).toBe(1)
  expect(personalizedCatalogRequests[0]).toEqual({
    url: `${OPENROUTER_API_BASE_URL}/models/user`,
    authorization: `Bearer ${OPENROUTER_MANAGEMENT_KEYS[0]}`,
  })
  expect(publicCatalogRequests).toHaveLength(0)

  await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: "All accounts", exact: true }).click()
  await expect(page).toHaveURL((url) => {
    return (
      url.hash === `#${MENU_ITEM_IDS.MODELS}` &&
      url.searchParams.get("accountId") === "all"
    )
  })

  await expect(
    page.getByRole("heading", { name: "ordinary-account-model", exact: true }),
  ).toBeVisible()
  // The first expanded card can push adjacent models outside the window.
  const revealModel = async (name: string) => {
    const heading = page.getByRole("heading", { name, exact: true })
    await expect(async () => {
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      )
      for (let i = 0; i < 10; i++) {
        if (await heading.count()) break
        await page.evaluate(async () => {
          window.scrollBy({ top: window.innerHeight / 2, behavior: "instant" })
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
        })
      }
      await expect(heading).toHaveCount(1, { timeout: 1000 })
    }).toPass({ timeout: 10000 })
  }
  await revealModel(OPENROUTER_PERSONALIZED_MODEL_A_NAME)
  // Source rows are virtualized; the provider catalog can be below the rendered
  // range while the previously expanded personalized model remains above it.
  const modelScroller = page.locator("html")
  await expect(page.getByText("Using the provider-wide catalog")).toBeVisible()
  await expect(
    page.getByRole("status").filter({ hasText: /3 offers/ }),
  ).toBeVisible()
  await expect(page.getByText(/^3 models · 3 offers$/)).toBeVisible()
  const providerFallback = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", {
      name: OPENROUTER_MODEL_DISPLAY_NAME,
      exact: true,
    }),
  })
  // Wait for all sources before scrolling. A late row can evict the fallback
  // from the virtual list between finding its badge and measuring its rates.
  const revealFallback = () =>
    expect(async () => {
      await modelScroller.evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      await expect(
        providerFallback
          .locator('[data-slot="badge"]')
          .getByText("OpenRouter · Provider Model Catalog", { exact: true }),
      ).toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 10_000 })
  await revealFallback()
  await expect(
    providerFallback.getByRole("button", { name: /View 2 price tiers/u }),
  ).toHaveCount(0)
  const fallbackToggle = providerFallback.getByRole("button", {
    name: "Details Expand",
    exact: true,
  })
  const captureFallback = (expanded: boolean) =>
    captureModelDisclosure({
      page,
      card: providerFallback,
      id: `openrouter-provider-catalog-fallback-${expanded ? "expanded" : "collapsed"}`,
      expanded,
      extensionDir,
      desktopWidth: 1280,
      // The full catalog facts exceed one viewport.
      desktopHeight: expanded ? 2100 : 1200,
      narrowHeight: expanded ? 2800 : 1800,
      beforeCapture: async () => {
        await page
          .getByText("Model data loaded successfully", { exact: true })
          .waitFor({ state: "hidden" })
        await revealFallback()
      },
    })
  await assertModelDisclosure(providerFallback, false)
  expect(await assertModelSummaryRates(providerFallback, 4)).toBe(1)
  await captureFallback(false)
  const initialOffset = await disclosureOffset(providerFallback)
  await fallbackToggle.click()
  const panel = await assertModelDisclosure(providerFallback, true)
  expect(await disclosureOffset(providerFallback)).toBeCloseTo(initialOffset)
  await expect(panel.getByTestId("model-list-model-details")).toBeVisible()
  await expect(providerFallback).toContainText("Base rates")
  await expect(providerFallback).toContainText("Context: 200001–∞ tokens")
  await expect(
    providerFallback.getByRole("button", { name: /View 2 price tiers/u }),
  ).toHaveCount(0)
  const facts = panel.getByTestId("model-presentation-details")
  const pricing = await facts
    .getByRole("heading", { name: "Pricing", exact: true })
    .boundingBox()
  const architecture = await facts
    .getByRole("heading", { name: "Architecture" })
    .boundingBox()
  expect(architecture!.y).toBeCloseTo(pricing!.y)
  expect(architecture!.x).toBeGreaterThan(pricing!.x + pricing!.width)
  const routing = facts.getByRole("region", { name: "Routing provider" })
  expect(
    (await routing.getByText("Content moderation").boundingBox())!.y,
  ).toBeCloseTo(
    (await routing.getByText("Routing context limit").boundingBox())!.y,
  )
  await captureFallback(true)
  await providerFallback
    .getByRole("button", { name: "Details Collapse", exact: true })
    .click()
  await page.setViewportSize({ width: 390, height: 900 })
  await revealFallback()
  await assertModelDisclosure(providerFallback, false)
  expect(await assertModelSummaryRates(providerFallback, 4)).toBeGreaterThan(1)
  expect(publicCatalogRequests).toHaveLength(1)

  const publicRequest = publicCatalogRequests[0]!
  expect(new URL(publicRequest.url).searchParams.get("output_modalities")).toBe(
    "all",
  )
  expect(publicRequest.headers.authorization).toBeUndefined()
  expect(publicRequest.postData).toBeNull()
  for (const managementKey of OPENROUTER_MANAGEMENT_KEYS) {
    expect(JSON.stringify(publicRequest)).not.toContain(managementKey)
  }

  const search = page.getByRole("textbox", { name: "Search models" })
  await search.fill(OPENROUTER_MODEL_ID)
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  await openModelListEditor(page, "scenario")
  const editor = page.getByRole("dialog")
  await expect(editor).toContainText("OpenRouter · Provider Model Catalog")
  await expect(editor).not.toContainText("Example OpenRouter B")
  await closeModelListEditor(page)
  await page.getByRole("combobox", { name: "Sort By" }).click()
  await page.getByRole("option", { name: "Default Order", exact: true }).click()
  await search.clear()
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.retryPersonalizedCatalogButton)
    .click()
  await expect(page.getByText("Using the provider-wide catalog")).toHaveCount(0)
  await revealModel(OPENROUTER_PERSONALIZED_MODEL_B_NAME)
  await revealModel(OPENROUTER_PERSONALIZED_MODEL_A_NAME)
  await expect(
    page.getByRole("heading", {
      name: OPENROUTER_MODEL_DISPLAY_NAME,
      exact: true,
    }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("status").filter({ hasText: /3 offers/ }),
  ).toBeVisible()
})

test("names the OpenRouter details disclosure by its visible Simplified Chinese labels", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await seedMixedOpenRouterModelList(context)
  // The catalog details need enough room inside the viewport.
  await page.setViewportSize({ width: 1280, height: 2100 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await page
    .getByRole("button", { name: /^Interface language selector:/u })
    .click()
  await page
    .getByRole("menuitemradio", { name: "Simplified Chinese", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "当前使用提供商级目录" }),
  ).toBeVisible()

  const card = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", {
      name: OPENROUTER_MODEL_DISPLAY_NAME,
      exact: true,
    }),
  })
  const toggle = card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  const capture = (state: "collapsed" | "expanded") =>
    captureVisualViews({
      page,
      ready: card,
      captureTarget: card,
      id: `openrouter-details-zh-cn-${state}`,
      extensionDir,
      beforeCapture: async () => {
        await page
          .getByText("模型数据加载成功", { exact: true })
          .waitFor({ state: "hidden" })
        await card.scrollIntoViewIfNeeded()
        await expect(card).toBeInViewport({ ratio: 0.99 })
      },
    })

  await assertModelDisclosure(card, false)
  await expect(toggle.getByText("详情", { exact: true })).toBeVisible()
  await expect(toggle.getByText("展开", { exact: true })).toBeVisible()
  await expect(toggle).toHaveAccessibleName("详情 展开")

  await toggle.click()
  await assertModelDisclosure(card, true)
  await expect(toggle.getByText("详情", { exact: true })).toBeVisible()
  await expect(toggle.getByText("收起", { exact: true })).toBeVisible()
  await expect(toggle).toHaveAccessibleName("详情 收起")
  await capture("expanded")

  await toggle.click()
  await assertModelDisclosure(card, false)
  await expect(toggle).toHaveAccessibleName("详情 展开")
  await capture("collapsed")
})

test("routes no-source setup CTAs to account and API credential management", async ({
  extensionId,
  page,
}) => {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(page.getByRole("heading", { name: "Model List" })).toBeVisible()
  await expect(page.getByText("No model sources yet")).toBeVisible()
  await expect(
    page.getByText(
      "Add a site account or API credential before viewing the model list.",
    ),
  ).toBeVisible()

  await page.getByTestId(MODEL_LIST_TEST_IDS.addFirstAccountButton).click()
  await expect(page).toHaveURL(/options\.html#account$/)
  await expect(
    page.getByRole("heading", { name: "Account Management" }),
  ).toBeVisible()

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await page
    .getByTestId(MODEL_LIST_TEST_IDS.addApiCredentialProfileButton)
    .click()
  await expect(page).toHaveURL(/options\.html#apiCredentialProfiles$/)
  await expect(
    page.getByRole("heading", { name: "API credential library" }),
  ).toBeVisible()
})

test("creates an API profile from the empty model list and loads models from it", async ({
  context,
  extensionId,
  page,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const serviceWorker = await getServiceWorker(context)
  await context.route(
    "https://first-model-profile.example.com/v1/models",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: "gpt-first-profile" }, { id: "gpt-first-profile-pro" }],
        }),
      }),
  )

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(page.getByText("No model sources yet")).toBeVisible()
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.addApiCredentialProfileButton)
    .click()
  await expect(page).toHaveURL(/options\.html#apiCredentialProfiles$/)

  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.addButton).click()
  const profileDialog = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.dialog,
  )
  await expect(profileDialog).toBeVisible()
  await expect(
    profileDialog.getByRole("heading", { name: "Save API credential" }),
  ).toBeVisible()

  await page.locator("#api-credential-profile-name").fill("First Model Profile")
  await page
    .locator("#api-credential-profile-baseUrl")
    .fill("https://first-model-profile.example.com/v1")
  await page.locator("#api-credential-profile-apiKey").fill("sk-first-model")
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.dialogSaveButton)
    .click()

  await expect(
    page.getByRole("heading", { name: "First Model Profile" }),
  ).toBeVisible()

  let profileId: string | null = null
  await expect
    .poll(async () => {
      const raw = await getPlasmoStorageRawValue<unknown>(
        serviceWorker,
        STORAGE_KEYS.API_CREDENTIAL_PROFILES,
      )

      if (typeof raw !== "string") return null

      try {
        const parsed = JSON.parse(raw) as {
          profiles?: Array<{ id?: string; name?: string; baseUrl?: string }>
        }
        const profile = parsed.profiles?.find(
          (candidate) => candidate.name === "First Model Profile",
        )
        profileId = profile?.id ?? null
        return profile
          ? {
              baseUrl: profile.baseUrl,
              id: profile.id,
            }
          : null
      } catch {
        return null
      }
    })
    .toMatchObject({
      baseUrl: "https://first-model-profile.example.com",
      id: expect.any(String),
    })

  expect(profileId).toBeTruthy()

  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.openModelManagementButton)
    .click()

  await expect(page).toHaveURL((url) => {
    return (
      url.hash === `#${MENU_ITEM_IDS.MODELS}` &&
      url.searchParams.get("profileId") === profileId
    )
  })
  await waitForExtensionRoot(page)

  await expect(page.getByRole("heading", { name: "Model List" })).toBeVisible()
  await expect(
    page.getByRole("heading", {
      name: "gpt-first-profile",
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "gpt-first-profile-pro" }),
  ).toBeVisible()
  await expect(
    page.getByText("Credential: First Model Profile", { exact: false }).first(),
  ).toBeVisible()
  const rows = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  await expect(
    rows.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await expect(
    rows.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
  ).toHaveCount(2)
  await expect(rows).not.toContainText(/[$¥]/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: rows,
    captureTarget: rows,
    beforeCapture: () => waitForModelToast(page),
    id: "credential-models",
  })
})

test("switches account groups and expands independent group offers", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedPriceComparisonAccounts(context, true)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Comparison Account A",
      modelNames: [PRICE_COMPARISON_MODEL_ID],
      totalModels: 1,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  await page
    .getByText("Model data loaded successfully", { exact: true })
    .waitFor({ state: "hidden" })
  const group = page.getByRole("region", {
    name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
  })
  await expect(group).toContainText("Comparable offers: 2")
  await group.screenshot({
    path: testInfo.outputPath("account-group-dropdown.png"),
    animations: "disabled",
  })
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "group-quote-controls-compact",
  })
  await expect(
    group.getByRole("combobox", { name: "Model group" }).first(),
  ).toHaveText("All groups (2)")
  await group.getByRole("combobox", { name: "Model group" }).first().click()
  await group.screenshot({
    path: testInfo.outputPath("account-group-menu.png"),
    animations: "disabled",
  })
  await page.getByRole("option", { name: "vip (3x)" }).click()
  // Account B's default offer becomes cheaper than A's VIP offer.
  await expect(group.locator("li").first()).toContainText(
    "Comparison Account B",
  )
  await expect(group.locator("li").last()).toContainText("Comparison Account A")
  const accountA = group
    .locator("li")
    .filter({ hasText: "Comparison Account A" })
  const highlight = accountA.locator("[data-group-change-highlight]")
  await expect(highlight).toBeVisible()
  await expect(group.locator("[data-group-change-highlight]")).toHaveCount(1)
  await group.screenshot({
    path: testInfo.outputPath("moved-account-highlight.png"),
    animations: "disabled",
  })
  await expect(highlight).toHaveCount(0)
  await accountA.getByRole("combobox", { name: "Model group" }).click()
  await page
    .getByRole("option", { name: ALL_GROUPS_OPTION, exact: true })
    .click()
  await expect(group.locator("li").first()).toContainText(
    "Comparison Account A",
  )
  await expect(accountA.locator("[data-group-change-highlight]")).toBeVisible()
  await openModelListEditor(page, "view")
  const displayOptions = page.getByRole("group", {
    name: "Display",
    exact: true,
  })
  await expect(displayOptions.getByRole("switch")).toHaveCount(4)
  for (const [name, hint] of [
    ["Expand account groups", "List each eligible group separately."],
    [
      "Conversion reference",
      "Conversion uses the catalog rate first, then the account rate.",
    ],
    ["Endpoint Types", "Show the API endpoint types supported by each model."],
    ["Also show models without account access", ""],
  ]) {
    const toggle = displayOptions.getByRole("switch", { name, exact: true })
    await toggle.hover()
    const tooltip = page.getByRole("tooltip")
    await expect(tooltip).toBeVisible()
    if (hint) await expect(tooltip).toContainText(hint)
    if (name === "Conversion reference")
      await captureVisualViews({
        page,
        extensionDir,
        ready: toggle,
        id: "model-list-cny-rate-help",
        preserveHover: true,
      })
  }
  await page.mouse.move(0, 0)
  await page.getByRole("switch", { name: "Expand account groups" }).click()
  await closeModelListEditor(page)
  await expect(group).toContainText("Comparable offers: 4")
  await expect(group.locator("li")).toHaveCount(4)
  await expect(
    group.getByRole("combobox", { name: "Model group" }),
  ).toHaveCount(0)
  await expect(group.locator("li").nth(2)).toContainText("Comparison Account A")
  await expect(group.locator("li").nth(2)).toContainText("vip (3x)")
  await group.screenshot({
    path: testInfo.outputPath("expanded-account-groups.png"),
    animations: "disabled",
  })
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "group-quote-controls-expanded",
  })
  await page.setViewportSize({ width: 720, height: 900 })
  await expect(group).toBeVisible()
  expect(
    await group.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true)
  await group.screenshot({
    path: testInfo.outputPath("expanded-account-groups-narrow.png"),
    animations: "disabled",
  })
  await openModelListEditor(page, "view")
  await page.getByRole("switch", { name: "Expand account groups" }).click()
  await closeModelListEditor(page)
  await expect(group).toContainText("Comparable offers: 2")
  await group.screenshot({
    path: testInfo.outputPath("account-group-dropdown-narrow.png"),
    animations: "disabled",
  })
})

test("shows the only eligible model group as a static badge", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 720, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedPriceComparisonAccounts(context)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Comparison Account A",
      modelNames: [PRICE_COMPARISON_MODEL_ID],
      totalModels: 1,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const group = page.getByRole("region", {
    name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
  })
  await expect(
    group.getByRole("combobox", { name: "Model group" }),
  ).toHaveCount(0)
  const badge = group.getByText("default (1x)", { exact: true }).first()
  await expect(badge).toBeVisible()
  await expect(badge.locator("..")).toHaveAttribute("title", "1 selected / 1")
  await page
    .getByText("Model data loaded successfully", { exact: true })
    .waitFor({ state: "hidden" })
  await group.screenshot({
    path: testInfo.outputPath("single-model-group.png"),
    animations: "disabled",
  })
})

test("keeps a reordered account offer visible in a short comparison viewport", async ({
  context,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 560 })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await seedPriceComparisonAccounts(context, true)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Comparison Account A",
      modelNames: [PRICE_COMPARISON_MODEL_ID],
      totalModels: 1,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const group = page.getByRole("region", {
    name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
  })
  await group.getByRole("combobox", { name: "Model group" }).first().click()
  await page.getByRole("option", { name: "vip (3x)", exact: true }).click()
  const moved = group
    .locator("li")
    .filter({ hasText: "Comparison Account A" })
    .getByRole("combobox", { name: "Model group" })
  await expect(group.locator("[data-group-change-highlight]")).toContainText(
    "Comparison Account A",
  )
  await expect
    .poll(() =>
      moved.evaluate((element) => {
        const toolbar = document.querySelector(
          '[data-testid="model-list-control-panel"]',
        )
        if (!toolbar) return false
        const row = element.getBoundingClientRect()
        const viewport = {
          top: toolbar.getBoundingClientRect().bottom,
          bottom: window.innerHeight,
        }
        return row.top >= viewport.top - 1 && row.bottom <= viewport.bottom + 1
      }),
    )
    .toBe(true)
})

test("model group selection preserves other models and account group filters", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedPriceComparisonAccounts(context, true, true)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: PRICE_COMPARISON_ACCOUNT_A_ID },
    expectations: {
      sourceLabel: "Comparison Account A",
      modelNames: [PRICE_COMPARISON_MODEL_ID, "default-only-model"],
      totalModels: 2,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const compared = page.getByRole("region", {
    name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
  })
  const defaultOnly = page.getByRole("region", {
    name: "default-only-model Token-based billing",
  })
  await compared.getByRole("combobox", { name: "Model group" }).first().click()
  await page.getByRole("option", { name: "vip (3x)", exact: true }).click()
  await expect(compared.locator("li").last()).toContainText(
    "Comparison Account A",
  )
  await expect(
    compared
      .locator("li")
      .last()
      .getByRole("combobox", { name: "Model group" }),
  ).toHaveText("vip (3x)")
  await expect(defaultOnly).toContainText("Comparable offers: 2")
  await expect(defaultOnly).toContainText("Comparison Account A")
  await expect(
    defaultOnly.getByRole("combobox", { name: "Model group" }),
  ).toHaveCount(0)
  await expect(
    defaultOnly.getByText("default (1x)", { exact: true }).first(),
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Filter Account Groups", exact: true })
    .click()
  const accountSection = page
    .getByRole("dialog")
    .locator("section")
    .filter({ has: page.getByText("Comparison Account A", { exact: true }) })
  await expect(accountSection).toContainText("2 selected / 2")
  await page.keyboard.press("Escape")
  await compared
    .locator("li")
    .last()
    .getByRole("combobox", { name: "Model group" })
    .click()
  await page
    .getByRole("option", { name: ALL_GROUPS_OPTION, exact: true })
    .click()
  await expect(compared.locator("li").first()).toContainText(
    "Comparison Account A",
  )
  await expect(defaultOnly).toContainText("Comparable offers: 2")
  await defaultOnly.scrollIntoViewIfNeeded()
  await defaultOnly.screenshot({
    path: testInfo.outputPath("other-models-preserved.png"),
    animations: "disabled",
  })
})

/** Load one comparable offer per account, optionally with another scheduled model. */
async function openVariableHeightComparison(
  {
    page,
    context,
    extensionId,
  }: { page: Page; context: BrowserContext; extensionId: string },
  count: number,
  scheduledModel?: ModelPricing,
) {
  const accounts = Array.from({ length: count }, (_, index) =>
    createStoredAccount({
      id: `long-account-${index}`,
      site_name: `Long Account ${String(index).padStart(2, "0")}`,
      site_url: `https://long-comparison-${index}.example.com`,
      account_info: {
        id: `${index}`,
        username: `long-user-${index}`,
        access_token: `long-token-${index}`,
      },
    }),
  )
  await seedStoredAccounts(await getServiceWorker(context), accounts)
  for (const [index, account] of accounts.entries()) {
    const pricingModels: ModelPricing[] = [
      {
        model_name: PRICE_COMPARISON_MODEL_ID,
        model_description: "Variable height description. ".repeat(
          1 + (index % 4) * 20,
        ),
        quota_type: 0,
        model_ratio: index + 1,
        completion_ratio: 1,
        model_price: 0,
        enable_groups: ["default", "vip"],
        supported_endpoint_types: ["chat_completions"],
      },
    ]
    if (index === 1 && scheduledModel) pricingModels.push(scheduledModel)
    await stubNewApiSiteRoutes(context, {
      baseUrl: account.site_url,
      models: pricingModels.map((model) => model.model_name),
      pricingModels,
      groups: {
        default: { desc: "Default", ratio: 1 },
        vip: { desc: "VIP", ratio: 100 },
      },
    })
  }
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "long-account-0" },
    expectations: {
      sourceLabel: "Long Account 00",
      modelNames: [PRICE_COMPARISON_MODEL_ID],
      totalModels: 1,
    },
  })
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  // All-account loading outlives the first rendered offer on slower runners.
  // A trial action waits for the loading button to become usable without refreshing.
  await page
    .getByRole("button", { name: "Refresh Data", exact: true })
    .click({ trial: true })
  if (scheduledModel) {
    // The scheduled offer can sort above the shared model in the virtual list.
    // Scroll it into view before checking both fixtures together.
    await page
      .getByRole("region", { name: "Search results" })
      .evaluate((node) => node.scrollIntoView({ block: "start" }))
  }
  await expect(
    page.getByRole("region", {
      name: `${PRICE_COMPARISON_MODEL_ID} Token-based billing`,
    }),
  ).toContainText(`Comparable offers: ${count}`)
}

test("keeps expanded offer actions reachable below the sticky price preview", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 650 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const scheduledModel = {
    ...atIndex(PRICING_MODELS, 0),
    model_name: "half-hour-clock",
    billing_mode: "tiered_expr",
    billing_expr:
      '(tier("base", p * 1 + c * 2)) * (minute("UTC") < 30 ? 0.5 : 1)',
  }
  await openVariableHeightComparison(
    { context, extensionId, page },
    12,
    scheduledModel,
  )
  const preview = page.getByRole("region", { name: "Preview prices" })
  await expect(preview).toHaveCSS("position", "sticky")
  const target = page
    .locator("[data-model-row-key]")
    .filter({ hasText: "Long Account 00" })
  const select = target.getByRole("combobox", { name: "Model group" })
  const expand = target.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await expand.click()
  const actions = [
    target.getByRole("button", { name: "Copy model name" }),
    target.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialogButton),
    target.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
    target.getByTestId(MODEL_LIST_TEST_IDS.verifyCliSupportButton),
    select,
  ]
  const changeGroup = async (name: string, id: string) => {
    await select.click()
    await page.getByRole("option", { name, exact: true }).click()
    await expect(select).toHaveText(name)
    await expect(target).toHaveAttribute("data-group-change-highlight")
    await expect(expand).toHaveAttribute("aria-expanded", "true")
    // A click would scroll a covered control back into view. Hit-test the
    // settled card before performing any more actions or capturing a view.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    const hits = await Promise.all(
      actions.map((control) =>
        control.evaluate((node) => {
          const rect = node.getBoundingClientRect()
          return node.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          )
        }),
      ),
    )
    expect.soft(hits, id).toEqual([true, true, true, true, true])
    const previewBox = await preview.boundingBox()
    const cardBox = await target.boundingBox()
    expect
      .soft(cardBox!.y, id)
      .toBeGreaterThanOrEqual(previewBox!.y + previewBox!.height - 1)
    await captureVisualViews({
      page,
      extensionDir,
      ready: preview,
      id,
      beforeCapture: () => waitForModelToast(page),
    })
  }
  await changeGroup("vip (100x)", "offer-preview-vip")
  await expect(await openPreviewTime(preview)).toBeVisible()
  // Make room to operate the selector after opening the time editor.
  await select.evaluate((node) =>
    node.scrollIntoView({ block: "center", behavior: "instant" }),
  )
  await changeGroup(ALL_GROUPS_OPTION, "offer-preview-all")
})

for (const grouped of [true, false]) {
  test(`tracks the same offer across a long variable-height list (grouped: ${grouped})`, async ({
    context,
    extensionId,
    page,
  }) => {
    // On Chrome 114 CI, catalog setup alone can exceed two minutes.
    // Preserve fixture startup compensation and unlimited debugging runs.
    const currentTimeout = test.info().timeout
    if (currentTimeout > 0) {
      test.setTimeout(currentTimeout + 120_000)
    }
    await page.setViewportSize({ width: 1100, height: 560 })
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await openVariableHeightComparison({ context, extensionId, page }, 80)
    if (!grouped) {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Cheapest First Per Model" })
        .click()
      await page
        .getByRole("option", { name: "Price: Low to High", exact: true })
        .click()
    }
    const target = page
      .locator("[data-model-row-key]")
      .filter({ hasText: "Long Account 00" })
    const targetSelect = target.getByRole("combobox", { name: "Model group" })
    const expectTargetSettledInView = async () => {
      let settledSamples = 0
      await expect
        .poll(
          async () => {
            const visible = await targetSelect
              .evaluate(
                (element, { checkRowTop, toolbarId }) => {
                  const toolbar = document.querySelector(
                    `[data-testid="${toolbarId}"]`,
                  )
                  const header = document.querySelector("[data-options-header]")
                  const row = element.closest("[data-model-row-key]")
                  if (!header || !toolbar || !row) return false
                  const select = element.getBoundingClientRect()
                  const viewport = {
                    top: Math.max(
                      header.getBoundingClientRect().bottom,
                      toolbar.getBoundingClientRect().bottom,
                    ),
                    bottom: window.innerHeight,
                  }
                  return (
                    (!checkRowTop ||
                      row.getBoundingClientRect().top >= viewport.top - 1) &&
                    select.top >= viewport.top - 1 &&
                    select.bottom <= viewport.bottom + 1
                  )
                },
                {
                  checkRowTop: grouped,
                  toolbarId: MODEL_LIST_TEST_IDS.controlPanel,
                },
              )
              .catch(() => false)
            settledSamples = visible ? settledSamples + 1 : 0
            return settledSamples
          },
          { intervals: [100], timeout: 8000 },
        )
        .toBeGreaterThanOrEqual(5)
    }
    await expect
      .poll(() =>
        targetSelect.evaluate(
          (element) => element.ownerDocument.documentElement.scrollHeight,
        ),
      )
      .toBeGreaterThan(10000)
    await expectTargetSettledInView()
    const changeGroup = async (name: string) => {
      await targetSelect.click()
      await page.getByRole("option", { name, exact: true }).click()
      await expect(targetSelect).toHaveText(name)
      await expect(target).toHaveAttribute("data-group-change-highlight")
      await expectTargetSettledInView()
    }
    const vip = "vip (100x)"
    const previousTarget = await target.elementHandle()
    await changeGroup(vip)
    if (!grouped) {
      // A successful reveal must remount the offer outside the old virtual range.
      expect(
        await previousTarget?.evaluate((element) => element.isConnected),
      ).toBe(false)
    }
    await previousTarget?.dispose()
    await expect
      .poll(() =>
        targetSelect.evaluate(
          (element) => element.ownerDocument.documentElement.scrollTop,
        ),
      )
      .toBeGreaterThan(5000)
    await changeGroup(ALL_GROUPS_OPTION)

    if (grouped) {
      // The toolbar scrolls away in landscape. Reserving its full height
      // would push the price below the viewport in both directions.
      await page.setViewportSize({ width: 568, height: 300 })
      await changeGroup(vip)
      await expect(target.getByText("$200.00", { exact: true })).toBeInViewport(
        {
          ratio: 1,
        },
      )
      await changeGroup(ALL_GROUPS_OPTION)
      await expect(target.getByText("$2.00", { exact: true })).toBeInViewport({
        ratio: 1,
      })
    }
  })
}

test("copies the request ID from a specifications-only public catalog and skips empty details", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(recordClipboardWrites)
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "specs-account",
      site_name: "Public catalog",
      site_url: OPENROUTER_WEB_ORIGIN,
      site_type: SITE_TYPES.OPENROUTER,
      account_info: { id: "demo", username: "demo", access_token: "" },
    }),
  ])
  await context.route(`${OPENROUTER_API_BASE_URL}/models**`, (route) =>
    route.fulfill({ json: specs }),
  )
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=specs-account#models`,
  )
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const card = display
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: "Catalog Vision" }) })
  await expect(card).toContainText("demo/specs")
  await expect(display.getByText("View pricing source")).toHaveCount(0)
  await expect(display).toContainText("demo/empty")
  const toggle = display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await expect(toggle).toHaveCount(1)
  await toggle.press("Enter")
  const body = await assertModelDisclosure(card, true)
  await expect(body.getByRole("table")).toContainText("Document understanding")
  await expect(body).not.toContainText(
    /Base rates|Published prices|Calculation details|Supported parameters|[$¥]/,
  )
  await captureVisualViews({
    page,
    extensionDir,
    ready: card,
    captureTarget: display,
    beforeCapture: () => waitForModelToast(page),
    id: "catalog-specs",
    views: [
      { id: "desktop", width: 1280, height: 1000, theme: "light" },
      { id: "narrow", width: 390, height: 1200, theme: "dark" },
    ],
  })
  await card.getByRole("button", { name: "Copy model name" }).click()
  await expect(page.locator("body")).toHaveAttribute(
    "data-copied",
    "demo/specs",
  )
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  await expect(page.getByText("2 models have no price data")).toBeVisible()
  await expect(page.getByText("Default Order", { exact: true })).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton),
  ).toHaveCount(0)
  await expect(display).toContainText("demo/empty")
  await expect(toggle).toHaveCount(1)
  await expect(display).not.toContainText("Calculation details")
})

async function openKimiCatalog(
  {
    page,
    context,
    extensionId,
  }: { page: Page; context: BrowserContext; extensionId: string },
  others: ReturnType<typeof createStoredAccount>[] = [],
) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    ...others,
    createStoredAccount({
      id: "kimi-account",
      site_name: "Kimi",
      site_url: "https://platform.kimi.com",
      site_type: SITE_TYPES.KIMI,
      account_info: { id: "demo", username: "demo", access_token: "" },
    }),
  ])
  await context.route("https://platform.kimi.com/docs/pricing.md", (route) =>
    route.fulfill({ body: kimi, contentType: "text/markdown" }),
  )
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=kimi-account#models`,
  )
}

test("keeps both native cache lifetimes visible when hiding Kimi currency conversion", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await openKimiCatalog({ page, context, extensionId })
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const rates = display.locator('[data-slot="model-rate-value"]')
  const native = ["¥6.00/M", "¥20.00/M", "¥8.00/M", "¥12.00/M"]
  await expect(rates).toHaveText(native)
  await expect(
    page.getByText("1 model has no price data", { exact: true }),
  ).toHaveCount(0)
  await expect(display).toContainText("5 min")
  await expect(display).toContainText("1-hour cache write")
  const toggle = page.getByRole("switch", { name: "Conversion reference" })
  await expect(display).toContainText("≈ $")
  await captureVisualViews({
    page,
    extensionDir,
    ready: display,
    beforeCapture: () => waitForModelToast(page),
    id: "kimi-converted",
  })
  await openModelListEditor(page, "view")
  await toggle.click()
  await closeModelListEditor(page)
  await expect(rates).toHaveText(native)
  await expect(display).not.toContainText("$")
  await captureVisualViews({
    page,
    extensionDir,
    ready: display,
    id: "kimi-native",
  })
})

test("preserves native quota warnings and cache lifetimes across comparison scenarios", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 1536, height: 1700 })
  await context.route("https://emrank.tech/**", (route) =>
    route.fulfill({ json: emrank }),
  )
  await openKimiCatalog({ page, context, extensionId }, [
    createStoredAccount({
      id: "quota-account",
      site_name: "EMRank",
      site_url: "https://emrank.tech",
      site_type: SITE_TYPES.EMRANK,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "__Host-gateway_session=e2e-fixture" },
    }),
  ])
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  await expect(display).toContainText("kimi-k2.6")
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton)
    .click()
  const controls = page.getByRole("region", {
    name: "Set conditions",
    exact: true,
  })
  const preset = controls.getByRole("combobox", { name: "Use case" })
  const cards = display.locator('[data-slot="card"]')
  const quota = cards.filter({ hasText: "example/embedding" })
  const cache = cards.filter({ hasText: "kimi-k2.6" })
  const capture = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: display,
      beforeCapture: () => waitForModelToast(page),
      id: "compare-" + id,
      views: [
        { id: "desktop", width: 1536, height: 1700, theme: "light" },
        { id: "narrow", width: 390, height: 3000, theme: "dark" },
      ],
    })
  await expect(quota).toContainText("/ million modeled tokens")
  await expect(quota.getByText(/Base usage only/)).toHaveCount(1)
  await capture("default")
  await openModelListEditor(page, "scenario")
  await preset.click()
  await page.getByRole("option", { name: "Coding agent", exact: true }).click()
  await closeModelListEditor(page)
  await expect(cache).toContainText("1-hour cache write: ¥12.000000")
  await expect(cache).toContainText("Not included: Cache read")
  await expect(quota).not.toContainText("/ million modeled tokens")
  await expect(quota).toContainText("0 M Token")
  await expect(quota).toContainText("rounded down")
  await expect(quota.getByText(/Base usage only/)).toHaveCount(1)
  await expect(cache).toContainText("Cache write (5 min): ¥8.000000")
  await capture("tracelab")
  await openModelListEditor(page, "scenario")
  for (const [meter, value] of Object.entries({
    input: "60",
    output: "20",
    cacheRead: "",
    cacheWrite: "20",
  })) {
    await controls
      .locator(`#model-price-comparison-weight-${meter}`)
      .fill(value)
  }
  await closeModelListEditor(page)
  await cache.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const calculation = cache.getByRole("table")
  const write = calculation
    .getByRole("row")
    .filter({ hasText: "Cache write (5 min)" })
  await expect(write).toContainText("¥8.000000")
  await expect(write).toContainText("20%")
  await expect(write).toContainText("$0.228571")
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await closeModelListEditor(page)
  await expect(write).toContainText("¥1.600000")
  await expect(calculation).toContainText("¥9.200000")
  await capture("custom")
  await openModelListEditor(page, "scenario")
  await preset.click()
  await page.getByRole("option", { name: "General chat", exact: true }).click()
  await closeModelListEditor(page)
  await expect(quota).toContainText("/ million modeled tokens")
  await expect(quota.getByText(/Base usage only/)).toHaveCount(1)
})

test("retains verification on an unpriced account catalog with no expandable content", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "park-account",
      site_name: "Router Park",
      site_url: "https://routerpark.com",
      site_type: SITE_TYPES.ROUTERPARK,
      authType: AuthTypeEnum.Cookie,
    }),
  ])
  await context.route("https://routerpark.com/v1/models", (route) =>
    route.fulfill({ json: routerPark }),
  )
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=park-account#models`,
  )
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  await expect(
    display.getByRole("heading", { name: "park-chat" }),
  ).toBeVisible()
  await expect(
    display.getByRole("button", { name: "Copy model name" }),
  ).toBeEnabled()
  await expect(
    display.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
  ).toBeEnabled()
  await expect(
    display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await expect(display.getByRole("combobox")).toHaveCount(0)
  await expect(display).not.toContainText(/[$¥]|Lowest price/)

  await captureVisualViews({
    page,
    extensionDir,
    ready: display,
    captureTarget: display,
    beforeCapture: () => waitForModelToast(page),
    id: "catalog-ids",
  })
})

test("shows scheduled call rates and recurring discounts across a fixed-price filter", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.setFixedTime(new Date("2026-12-19T08:10:00Z"))
  const fixed = atIndex(PRICING_MODELS, 0)
  const rows = [
    [
      "call",
      'hour("UTC") < 9 ? tier("free",fixed(0)) : tier("normal",fixed(0.2))',
    ],
    [
      "half-hour",
      '(tier("base", p * 1 + c * 2)) * (minute("UTC") < 30 ? 0.5 : 1)',
    ],
    [
      "combined",
      '(tier("base", p * 1 + c * 2)) * (weekday("UTC") >= 6 ? 0.8 : 1) * (hour("UTC") < 9 ? 0.5 : 1)',
    ],
  ].map(([name, billing_expr]) => ({
    ...fixed,
    model_name: name + "-clock",
    billing_mode: "tiered_expr",
    billing_expr,
  }))
  await seedModelListAccount(context, [...rows, fixed])
  await page.setViewportSize({ width: 1440, height: 1800 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 4 },
  })
  const controls = page.getByRole("region", { name: "Preview prices" })
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const record = async (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: controls,
      captureTarget: display,
      beforeCapture: () => waitForModelToast(page),
    })
  await expect(controls).toContainText("08:10")
  const card = (name: string) =>
    display
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("heading", { name }) })
  const matched = (name: string) =>
    card(name).getByRole("row").filter({ hasText: "Matched rule" })
  await expect(
    matched("call-clock").getByText("$0", { exact: true }),
  ).toBeVisible()
  await expect(card("call-clock")).not.toContainText(
    /No published rate|Next rate/,
  )
  await expect(
    card("half-hour-clock").getByRole("combobox", { name: "Time slot" }),
  ).toHaveText("08:00–08:30")
  await expect(card("half-hour-clock")).toContainText("$0.5000")
  await expect(matched("combined-clock")).toContainText("$0.4000")
  await record("discounts")
  const callColors = await card("call-clock")
    .getByRole("slider")
    .evaluate((slider) =>
      Array.from(
        slider.querySelectorAll(
          ":scope > div:first-child > span:not(:last-child)",
        ),
        (segment) => getComputedStyle(segment).backgroundColor,
      ),
    )
  expect.soft(new Set(callColors).size).toBe(2)
  const search = page.getByRole("textbox", { name: "Search models" })
  await search.fill(fixed.model_name)
  await expect(controls).toHaveCount(0)
  await expect(
    display.getByRole("heading", { name: fixed.model_name }),
  ).toBeVisible()
  await page.clock.setFixedTime(new Date("2026-12-19T09:04:03Z"))
  await search.clear()
  await expect(controls).toBeVisible()
  await expect(controls).toContainText("09:04")
  await expect(matched("call-clock")).toContainText("$0.2000")
  await record("resume")
})

test("separates required per-call tiers from timed token discounts", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.setFixedTime(new Date("2026-12-18T23:59:00Z"))
  const rows = [
    'len <= 32000 ? tier("short", fixed(0.01)) : tier("long", fixed(0.03))',
    '(len <= 200000 ? tier("short", p * 2 + c * 4) : tier("long", p * 4 + c * 8)) * (hour("Asia/Shanghai") >= 8 && hour("Asia/Shanghai") < 12 ? 0.5 : 1)',
  ].map((billing_expr, index) => ({
    ...atIndex(PRICING_MODELS, 0),
    model_name: index ? "token-tiers" : "call-tiers",
    enable_groups: ["default"],
    billing_mode: "tiered_expr",
    billing_expr,
  }))
  await seedModelListAccount(context, rows)
  await page.setViewportSize({ width: 1440, height: 1800 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 2 },
  })
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const controls = page.getByRole("region", { name: "Preview prices" })
  const tokens = display.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "token-tiers" }),
  })
  const record = (id: string, captureTarget = display) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: tokens,
      captureTarget,
      beforeCapture: () => waitForModelToast(page),
    })
  const calls = display.getByRole("table").filter({ hasText: "$0.0100" })
  await expect(calls.getByRole("cell")).toHaveCount(2)
  await expect(calls.getByRole("cell")).toContainText(["$0.0100", "$0.0300"])
  const slot = tokens.getByRole("combobox", { name: "Time slot" })
  const time = await openPreviewTime(controls)
  const ordinary = ["$2.0000", "$4.0000", "$4.0000", "$8.0000"]
  for (const [id, value, rates] of [
    ["early", "07:59", ordinary],
    ["discount", "08:00", ["$1.0000", "$2.0000", "$2.0000", "$4.0000"]],
    ["noon", "12:00", ordinary],
  ] as const) {
    await time.fill(value)
    await expect(controls).toContainText(value)
    await expect(tokens.getByRole("cell")).toHaveCount(4)
    await expect(tokens.getByRole("cell")).toContainText([...rates])
    await record("required-tiers-" + id)
  }
  // Give the virtual list room for all response-format rows in the disclosure.
  await page.setViewportSize({ width: 1440, height: 3400 })
  await tokens.getByRole("button", { name: /Expand/ }).click()
  const details = tokens.getByTestId("model-list-model-details")
  await expect(details.getByText(/USD: \$0 \/ call/)).toHaveCount(2)
  await record("required-tiers-full", tokens)
  await expect(slot).toHaveText("12:00–24:00")
  await slot.click()
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
    "00:00–08:00",
    "08:00–12:00",
    "12:00–24:00",
  ])
  await page.getByRole("option", { name: "08:00–12:00" }).click()
  await expect(time).toHaveValue("08:00")
  await expect(tokens.getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "480",
  )
})

test("previews weekday and context rates together without changing the selected group", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-16T00:30:00Z"))
  const expression =
    'weekday("Asia/Shanghai") >= 6 ? tier("weekend", p * 0.5 + c * 2) : hour("Asia/Shanghai") < 9 ? tier("early", p * 1 + c * 2) : tier("day", p * 2 + c * 4)'
  const contextExpression =
    'hour("Asia/Shanghai") < 9 && len <= 200000 ? tier("short", p * 1 + c * 2) : len <= 200000 ? tier("ordinary", p * 2 + c * 4) : tier("long", p * 3 + c * 6)'
  const rows = [expression, contextExpression].map((billing_expr, index) => ({
    ...atIndex(PRICING_MODELS, 0),
    model_name: index ? "context-clock" : "weekday-clock",
    enable_groups: ["default", "vip"],
    billing_mode: "tiered_expr",
    billing_expr,
  }))
  await seedModelListAccount(context, rows)
  await page.setViewportSize({ width: 1440, height: 1600 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 2 },
  })
  const controls = page.getByRole("region", { name: "Preview prices" })
  const card = (name: string) =>
    page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
  const weekly = card("weekday-clock")
  const contextCard = card("context-clock")
  await expect(weekly.getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "510",
  )
  await expect(contextCard.getByRole("table")).toContainText("$1.0000")
  await weekly.getByRole("button", { name: "Sat", exact: true }).click()
  await openPreviewTime(controls)
  await expect(controls.getByLabel("Preview date")).toHaveValue("2026-12-19")
  await expect(weekly.getByRole("slider")).toHaveCount(0)
  await expect(weekly).toContainText("$0.5000")
  await captureVisualViews({
    page,
    extensionDir,
    id: "weekend",
    ready: weekly,
    captureTarget: weekly,
  })
  const from = controls.getByRole("button", { name: "Sat", exact: true })
  const to = controls.getByRole("button", { name: "Wed", exact: true })
  await from.dragTo(to)
  await expect(controls.getByLabel("Preview date")).toHaveValue("2026-12-16")
  await contextCard.getByRole("combobox", { name: "Time slot" }).press("Enter")
  await page.getByRole("option", { name: "09:00–24:00" }).press("Enter")
  await expect(weekly.getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "540",
  )
  await expect(contextCard.getByRole("table")).toContainText("$2.0000")
  await captureVisualViews({
    page,
    extensionDir,
    id: "weekday",
    ready: weekly,
    captureTarget: weekly,
  })
  await captureVisualViews({
    page,
    extensionDir,
    id: "context-window",
    ready: contextCard,
    captureTarget: contextCard,
  })
  await expect(
    contextCard.getByRole("button", { name: /vip/i, pressed: false }),
  ).toBeVisible()
  const checkPeak = async () => {
    const selected = weekly.getByRole("button", { name: "Wed", pressed: true })
    await expect
      .poll(() =>
        selected.evaluate((button) => {
          const peak = button.querySelector(
            '[aria-hidden="true"] > :last-child',
          )!
          return (
            getComputedStyle(peak).backgroundColor !==
            getComputedStyle(button).backgroundColor
          )
        }),
      )
      .toBe(true)
  }
  await expect(controls).toHaveCSS("position", "sticky")
  await checkPeak()
  const heading = weekly.getByRole("heading", { name: "weekday-clock" })
  const right = (role: "columnheader" | "cell") =>
    weekly
      .getByRole(role)
      .last()
      .evaluate(
        (element) =>
          element.getBoundingClientRect().right -
          parseFloat(getComputedStyle(element).paddingRight),
      )
  expect.soft(await right("columnheader")).toBe(await right("cell"))
  for (const width of [480, 639, 640, 768, 1023, 1024]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "instant",
      }),
    )
    await expect(controls).toHaveCSS(
      "position",
      width < 1024 ? "static" : "sticky",
    )
    if (width < 1024) {
      // The window now scrolls through the entire list. Center this row before hit testing.
      await heading.evaluate((node) =>
        node.scrollIntoView({ block: "center", behavior: "instant" }),
      )
      await expect
        .poll(() =>
          heading.evaluate((node) => {
            const rect = node.getBoundingClientRect()
            return node.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              ),
            )
          }),
        )
        .toBe(true)
    }
    await captureVisualViews({
      page,
      extensionDir,
      id: "weekday-" + width,
      ready: heading,
      beforeCapture: () => waitForModelToast(page),
    })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  // Scrolling to the page footer can unmount the weekly card in the virtual list.
  await heading.evaluate((node) =>
    node.scrollIntoView({ block: "center", behavior: "instant" }),
  )
  await expect(heading).toBeInViewport()
  await captureVisualViews({
    page,
    extensionDir,
    id: "weekday-mobile",
    ready: heading,
  })
  await checkPeak()
  const row = weekly
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader") })
    .first()
  const leftPadding = (name: "rowheader" | "cell") =>
    row
      .getByRole(name)
      .first()
      .evaluate((node) => getComputedStyle(node).paddingLeft)
  expect.soft(await leftPadding("cell")).toBe(await leftPadding("rowheader"))
  expect(
    await controls.evaluate((node) => getComputedStyle(node).position),
  ).not.toBe("sticky")
  await page.setViewportSize({ width: 320, height: 844 })
  await captureVisualViews({
    page,
    extensionDir,
    id: "weekday-small",
    ready: heading,
  })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320)
})

test("opens My Favorites without catalog controls and adds an unlisted model by ID", async ({
  context,
  extensionId,
  page,
  extensionDir,
}) => {
  if (process.env.AAH_VISUAL_CAPTURE_DIR) test.setTimeout(150_000)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(recordClipboardWrites)
  await seedModelListAccount(context)
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=model-list-account#${MENU_ITEM_IDS.MODELS}`,
  )
  const title = page.getByTestId(MODEL_LIST_TEST_IDS.titleActions)
  const compare = page.getByTestId(
    MODEL_LIST_TEST_IDS.headerPriceComparisonButton,
  )
  await expect(compare).toBeEnabled()
  await title.getByRole("button", { name: "我的收藏 0" }).click()
  const workbench = page.getByRole("region", { name: "我的收藏" })
  await expect(workbench.getByText("还没有收藏模型")).toBeVisible()
  await expect(title.getByRole("heading")).toHaveAccessibleName("模型列表")
  await expect(compare).toBeHidden()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
  ).toBeHidden()
  const add = page.getByRole("button", { name: "手动添加模型" })
  await expect(add).toBeVisible()
  await add.click()
  const dialog = page.getByRole("dialog")
  await dialog
    .getByRole("textbox", { name: "模型 ID", exact: true })
    .fill("custom/model-v2")
  await dialog.getByLabel("显示名", { exact: true }).fill("主力模型")
  await dialog.getByLabel("厂商", { exact: true }).fill("Example")
  const capture = async (id: string, ready: Locator) =>
    captureVisualViews({
      page,
      ready,
      captureTarget: ready,
      extensionDir,
      id,
      beforeCapture: () =>
        page
          .getByText("模型数据加载成功", { exact: true })
          .waitFor({ state: "hidden" }),
      views: [
        { id: "1366", width: 1366, height: 900, theme: "light" },
        { id: "390", width: 390, height: 844, theme: "light" },
      ],
      assertView: async () => {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true)
      },
    })
  await capture("favorite-manual", dialog)
  for (const name of ["显示名", "厂商"]) {
    const gap = await dialog
      .getByLabel(name, { exact: true })
      .evaluate((input) => {
        const label = input.closest("label")!
        const range = document.createRange()
        range.selectNodeContents(label.firstChild!)
        return (
          input.getBoundingClientRect().top -
          range.getBoundingClientRect().bottom
        )
      })
    expect(gap).toBeGreaterThanOrEqual(4)
  }
  await dialog.getByRole("button", { name: "加入收藏" }).click()
  const selected = workbench.getByRole("heading", { name: "主力模型" })
  await expect(selected).toBeVisible()
  await expect(workbench).toContainText("custom/model-v2")
  await expect(workbench).toContainText("Example")
  await workbench.getByRole("button", { name: "重新比价" }).click()
  await capture("favorite-confirm", workbench)
  await page.getByRole("button", { name: "开始比价" }).click()
  await expect(
    workbench.getByRole("button", { name: "重新比价" }),
  ).toBeEnabled()
  await capture("favorite-first-absence", workbench)
  await expect(workbench).toContainText(
    "此模型在 Model Catalog Account 中没有找到 custom/model-v2 的报价。",
  )
  await expect(workbench).not.toContainText("上次刷新未能更新报价")
  await page.reload()
  await title.getByRole("button", { name: "我的收藏 1" }).click()
  await expect(selected).toBeVisible()
  await expect(workbench).not.toContainText("上次刷新未能更新报价")
  const view = workbench.getByRole("button", { name: "在模型列表中查看" })
  await view.click()
  const search = page.getByRole("textbox", { name: "搜索模型", exact: true })
  await expect(search).toHaveValue("custom/model-v2")
  const miss = page.getByText("当前结果中未找到 custom/model-v2。")
  await expect(miss).toBeVisible()
  await capture("favorite-miss", miss.locator(".."))
  await page.getByRole("button", { name: "所有账号", exact: true }).click()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
  ).toContainText("所有账号")
  await page.getByRole("button", { name: "返回我的收藏" }).click()
  await expect(selected).toBeVisible()
  const more = workbench.getByRole("button", { name: "更多", exact: true })
  await more.click()
  await expect(page.getByRole("menuitem", { name: "编辑显示名" })).toHaveCount(
    0,
  )
  await expect(page.getByRole("menuitem", { name: "取消收藏" })).toBeVisible()
  await expect(
    page.getByRole("menuitem", { name: "按指定来源查看" }),
  ).toBeVisible()
  await expect(page.getByRole("menuitem")).toHaveCount(3)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByRole("menu"),
    id: "favorite-actions-menu",
  })
  await page.keyboard.press("Escape")
  const rename = workbench.getByRole("button", { name: "编辑显示名" })
  await rename.focus()
  await expect(page.getByRole("tooltip")).toHaveText("编辑显示名")
  await rename.press("Enter")
  const edit = workbench.getByLabel("显示名")
  await edit.press("Escape")
  await expect(rename).toBeFocused()
  await rename.click()
  await edit.fill("改名后")
  await capture("favorite-edit", workbench)
  await edit.press("Enter")
  const renamed = workbench.getByRole("heading", { name: "改名后" })
  await expect(renamed).toBeVisible()
  await expect(rename).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  const copy = workbench.getByRole("button", {
    name: "复制模型 ID（custom/model-v2）",
  })
  await copy.hover()
  const hint = page.getByRole("tooltip").filter({ hasText: "custom/model-v2" })
  await expect(hint).toBeVisible()
  expect((await hint.boundingBox())!.y).toBeGreaterThan(
    (await copy.boundingBox())!.y,
  )
  await copy.click()
  await expect(hint).toBeHidden()
  await expect(
    page.getByText("已复制。", { exact: true }).first(),
  ).toHaveAttribute("aria-live", "polite")
  await expect(page.locator("body")).toHaveAttribute(
    "data-copied",
    "custom/model-v2",
  )
  await more.click()
  await page.getByRole("menuitem", { name: "取消收藏" }).click()
  await expect(workbench.getByText("还没有收藏模型")).toBeVisible()
  const undo = page.getByRole("button", { name: "撤销" })
  await captureVisualViews({
    page,
    ready: undo,
    id: "favorite-undo",
    extensionDir,
  })
  await undo.click()
  await expect(renamed).toBeVisible()
  await expect(workbench).toContainText("custom/model-v2")
  await add.click()
  const input = dialog.getByRole("textbox", { name: "模型 ID", exact: true })
  await input.fill("custom/model-v2")
  await expect(dialog.getByRole("button", { name: "加入收藏" })).toBeDisabled()
  await input.fill("custom/model-v2,extra-a\nextra-b，extra-a")
  await expect(dialog.getByRole("status")).toContainText(
    "可新增 2 项 · 跳过 2 项重复",
  )
  const copied = page.getByText("已复制。", { exact: true })
  await captureVisualViews({
    page,
    extensionDir,
    ready: dialog,
    id: "favorite-copy-narrow",
  })
  const notice = await copied
    .first()
    .evaluateAll((nodes) => nodes[0]?.getBoundingClientRect().bottom)
  const submit = await dialog
    .getByRole("button", { name: "加入收藏 (2)" })
    .boundingBox()
  if (notice && submit) expect(notice).toBeLessThanOrEqual(submit.y)
  await page.setViewportSize({ width: 1366, height: 900 })
  await capture("favorite-paste", dialog)
  await dialog.getByRole("button", { name: "加入收藏 (2)" }).click()
  await expect(title.getByRole("button", { name: "我的收藏 3" })).toBeVisible()
  await add.click()
  await input.fill("gpt-4")
  await dialog.getByRole("button", { name: /gpt-4o-mini/ }).click()
  await expect(input).toHaveValue("gpt-4o-mini")
  await dialog.getByRole("tab", { name: "从模型列表挑选" }).click()
  await dialog.getByRole("checkbox", { name: /gpt-4o-mini/ }).click()
  await dialog.getByRole("checkbox", { name: /claude-3-5-sonnet/ }).click()
  await capture("favorite-picker", dialog)
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.getByRole("button", { name: "加入收藏 (2)" }).click()
  await expect(title.getByRole("button", { name: "我的收藏 5" })).toBeVisible()
  await expect(
    workbench
      .getByRole("navigation")
      .getByRole("button", { name: /gpt-4o[- ]mini/i }),
  ).toBeInViewport({ ratio: 1 })
  await captureVisualViews({
    page,
    ready: view,
    id: "favorite-selected-narrow",
    extensionDir,
  })
  await page.setViewportSize({ width: 1366, height: 900 })
  await view.click()
  await expect(search).toHaveValue("gpt-4o-mini")
  await expect(page.getByText("已定位到 gpt-4o-mini")).toBeVisible()
  await page.getByRole("button", { name: "清空搜索" }).click()
  await expect(search).toHaveValue("")
  await title.getByRole("button", { name: "我的收藏 5" }).click()
  await more.click()
  await page.getByRole("menuitem", { name: "在所有账号中比价" }).click()
  await expect(search).toHaveValue("gpt-4o-mini")
})
