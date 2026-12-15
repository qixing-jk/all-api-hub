import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { routerPark } from "~/features/DevPanel/modelCardCatalogResponses"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const origin = "https://sub2-plaza-matrix.example"

async function openPlaza(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  language: string,
  waitForContent = true,
) {
  const account = createStoredAccount({
    id: "plaza-matrix-account",
    site_type: SITE_TYPES.SUB2API,
    site_name: "Sub2API",
    site_url: origin,
  })
  await forceExtensionLanguage(page, language)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [account])
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  if (waitForContent) await waitForExtensionRoot(page)
}

async function routePlaza(
  context: BrowserContext,
  options: {
    empty?: boolean
    fail?: boolean
    failAfterFirst?: boolean
    failStatus?: number
    priced?: boolean
  } = {},
) {
  let reads = 0
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/api/v1/model-plaza") {
      reads++
      if (options.fail || (options.failAfterFirst && reads > 1)) {
        await route.fulfill({
          status: options.failStatus ?? 503,
          json: {
            message:
              options.failStatus === 401 ? "Unauthorized" : "Unavailable",
          },
        })
        return
      }
      const groups = options.empty
        ? []
        : [
            {
              id: 1,
              name: "Standard",
              rate_multiplier: 1,
              models: [
                {
                  name: "model-standard",
                  ...(options.priced
                    ? {
                        pricing: {
                          billing_mode: "token",
                          input_price: 0.00000025,
                          output_price: 0.00000125,
                        },
                      }
                    : {}),
                },
              ],
            },
            {
              id: 2,
              name: "Research",
              rate_multiplier: 1,
              models: [
                {
                  name: "model-research",
                  ...(options.priced
                    ? {
                        pricing: {
                          billing_mode: "token",
                          input_price: 0.0000005,
                          output_price: 0.000002,
                        },
                      }
                    : {}),
                },
              ],
            },
          ]
      await route.fulfill({
        json: { code: 0, message: "success", data: { groups } },
      })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  return () => reads
}

for (const direction of ["Low to High", "High to Low"]) {
  test(`keeps the selected Price: ${direction} label when Router Park loads first`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await stubLlmMetadataIndex(context)
    const account = createStoredAccount({
      id: "priced-account",
      site_type: SITE_TYPES.SUB2API,
      site_name: "Sub2API",
      site_url: origin,
    })
    await seedStoredAccounts(await getServiceWorker(context), [
      account,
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
    await routePlaza(context, { priced: true })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
    )
    await waitForExtensionRoot(page)
    const priceLabel = "Price: " + direction
    const selectedSort = page
      .getByRole("combobox")
      .filter({ hasText: priceLabel })
    await page
      .getByRole("combobox")
      .filter({ hasText: "Default Order" })
      .click()
    await page.getByRole("option", { name: priceLabel, exact: true }).click()
    await expect(selectedSort).toBeVisible()
    // Expire the single-account quote before opening the aggregate catalog.
    await page.clock.setFixedTime(new Date(Date.now() + 60 * 60 * 1000))
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await context.route(origin + "/api/v1/model-plaza", async (route) => {
      await pending
      await route.fallback()
    })
    try {
      await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
      await page
        .getByRole("option", { name: "All accounts", exact: true })
        .click()
      await expect(
        page.getByRole("heading", { name: "park-chat", exact: true }),
      ).toBeVisible()
      await expect(
        page.getByRole("heading", { name: "model-standard", exact: true }),
      ).toHaveCount(0)
      await page.screenshot({
        path: testInfo.outputPath("park-first.png"),
        animations: "disabled",
      })
      await expect(selectedSort).toBeVisible()
    } finally {
      release()
    }
    await expect(
      page.getByRole("heading", { name: "model-standard", exact: true }),
    ).toBeVisible()
    await expect(selectedSort).toBeVisible()
  })
}

test("keeps one-click price comparison when an unpriced plaza loads first", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  const pricedOrigin = "https://sub2-priced.example"
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(
    await getServiceWorker(context),
    [origin, pricedOrigin].map((site_url, index) =>
      createStoredAccount({
        id: "comparison-" + index,
        site_type: SITE_TYPES.SUB2API,
        site_name: "Sub2API " + index,
        site_url,
      }),
    ),
  )
  await routePlaza(context)
  let releaseResponse!: () => void
  const responseReleased = new Promise<void>((resolve) => {
    releaseResponse = resolve
  })
  await context.route(pricedOrigin + "/api/v1/model-plaza", async (route) => {
    await responseReleased
    await route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          groups: [
            {
              id: 1,
              name: "Paid",
              rate_multiplier: 1,
              models: [
                {
                  name: "late-priced-model",
                  pricing: {
                    billing_mode: "token",
                    input_price: 0.000001,
                    output_price: 0.000002,
                  },
                },
              ],
            },
          ],
        },
      },
    })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#models`,
  )
  await waitForExtensionRoot(page)
  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .first()
    .click()
  try {
    await expect(
      page.getByText("model-standard", { exact: true }).first(),
    ).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath("first-unpriced.png"),
      animations: "disabled",
    })
    await expect(
      page
        .getByRole("combobox")
        .filter({ hasText: "Cheapest First Per Model" }),
    ).toBeVisible()
  } finally {
    releaseResponse()
  }
  await expect(
    page.getByText("late-priced-model", { exact: true }).first(),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("late-priced.png"),
    animations: "disabled",
  })
  await expect(
    page.getByRole("combobox").filter({ hasText: "Cheapest First Per Model" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "late-priced-model", level: 2 }),
  ).toBeVisible()
})

for (const filter of ["free", "billing"] as const) {
  test(`ignores the hidden ${filter} filter on an unpriced plaza until prices return`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    const options = { priced: true }
    await routePlaza(context, options)
    await openPlaza(context, page, extensionId, "en")
    const model = page.getByRole("heading", {
      name: "model-standard",
      exact: true,
    })
    await expect(model).toBeVisible()
    const free = page.getByRole("switch", { name: "Free models only" })
    if (filter === "free") await free.click()
    else {
      await page
        .getByRole("combobox")
        .filter({ hasText: "All Billing Modes" })
        .click()
      await page
        .getByRole("option", { name: "Per-call billing", exact: true })
        .click()
    }
    await expect(model).toHaveCount(0)
    options.priced = false
    const refresh = page.getByRole("button", { name: "Refresh Data" })
    await refresh.click()
    await expect(free).toHaveCount(0)
    await page.screenshot({
      path: testInfo.outputPath("unpriced.png"),
      animations: "disabled",
    })
    await expect(model).toBeVisible()
    options.priced = true
    await refresh.click()
    if (filter === "free") await expect(free).toBeChecked()
    else
      await expect(
        page.getByRole("combobox").filter({ hasText: "Per-call billing" }),
      ).toBeVisible()
    await expect(model).toHaveCount(0)
  })
}

test("captures normal, narrow and empty account-visible plaza states", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  const reads = await routePlaza(context)
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-research", exact: true }),
  ).toBeVisible()
  await expect(page.getByText("模型数据加载成功", { exact: true })).toHaveCount(
    0,
  )
  await expect(page.getByRole("button", { name: "一键比价" })).toBeVisible()
  const sourceSelector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
  await expect(sourceSelector).toBeVisible()
  const sourceActionRow = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  const copySourceAction = sourceActionRow.getByRole("button", {
    name: "复制站点 URL",
  })
  const openSourceAction = sourceActionRow.getByRole("button", {
    name: "打开站点",
  })
  await expect(copySourceAction).toBeVisible()
  await expect(openSourceAction).toBeVisible()
  const expectSourceActions = async () => {
    const [selector, copy, open] = await Promise.all([
      sourceSelector.boundingBox(),
      copySourceAction.boundingBox(),
      openSourceAction.boundingBox(),
    ])
    if (!selector || !copy || !open)
      throw new Error("Expected all source controls to be visible")
    expect(copy).toMatchObject({ width: 32, height: 32 })
    expect(open).toMatchObject({ width: 32, height: 32 })
    expect(copy.x).toBeGreaterThanOrEqual(selector.x + selector.width)
    expect(Math.abs(copy.y - open.y)).toBeLessThan(1)
  }
  await expectSourceActions()
  await page.screenshot({
    path: testInfo.outputPath("source-actions-wide.png"),
    animations: "disabled",
  })

  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  const firstModel = page.getByRole("heading", {
    name: "model-standard",
    exact: true,
  })
  await firstModel.scrollIntoViewIfNeeded()
  await expect(firstModel).toBeInViewport()
  await sourceSelector.scrollIntoViewIfNeeded()
  await expectSourceActions()
  await page.screenshot({
    path: testInfo.outputPath("source-actions-compact.png"),
    animations: "disabled",
  })
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await expect(page.getByText("排序方式", { exact: true })).toBeVisible()
  await expect(page.getByText("计费方式", { exact: true })).toHaveCount(0)
  await expect(page.getByText("价格币种", { exact: true })).toHaveCount(0)
  await expect(panel.getByText("测试结果", { exact: true })).toBeVisible()
  await expect(
    panel.getByRole("combobox").filter({ hasText: /成功.*失败/ }),
  ).toBeVisible()
  await expect(panel.locator("details")).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath("narrow-account-visible-plaza.png"),
    animations: "disabled",
  })
  expect(reads()).toBeGreaterThan(0)
  expect(reads()).toBe(1)
})

test("shows key recovery when the plaza request fails without keys", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  await routePlaza(context, { fail: true })
  await openPlaza(context, page, extensionId, "zh-CN")
  await page.setViewportSize({ width: 390, height: 844 })
  const modelList = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(
    modelList.getByRole("heading", { name: "未找到可用密钥" }),
  ).toBeVisible()
  await expect(
    modelList.getByRole("button", { name: "重试模型广场" }),
  ).toBeVisible()
  await expect(
    modelList.getByText("管理账号密钥", { exact: true }).last(),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("failed-account-visible-plaza.png"),
    animations: "disabled",
  })
})

test("keeps the page shell visible during the first catalog request", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  let signalRequest!: () => void
  let releaseResponse!: () => void
  const requestStarted = new Promise<void>((resolve) => {
    signalRequest = resolve
  })
  const responseReleased = new Promise<void>((resolve) => {
    releaseResponse = resolve
  })
  await context.route(origin + "/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/v1/model-plaza") {
      signalRequest()
      await responseReleased
      await route.fulfill({
        json: {
          code: 0,
          message: "success",
          data: {
            groups: [
              { id: 1, name: "Standard", models: [{ name: "model-standard" }] },
            ],
          },
        },
      })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  try {
    await openPlaza(context, page, extensionId, "zh-CN", false)
    await requestStarted
    await expect(
      page.getByRole("heading", { name: "模型列表", exact: true }),
    ).toBeVisible()
    await expect(page.locator("[data-options-page-content]")).toHaveCSS(
      "opacity",
      "1",
    )
    await expect(
      page.getByText("正在加载模型数据...", { exact: true }),
    ).toBeVisible()
    await expect(page.getByRole("combobox")).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath("initial-loading-account-visible-plaza.png"),
      animations: "disabled",
    })
  } finally {
    releaseResponse()
  }
})

test("shows key recovery when plaza authentication fails without keys", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  await routePlaza(context, { fail: true, failStatus: 401 })
  await openPlaza(context, page, extensionId, "zh-CN")
  const modelList = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(
    modelList.getByRole("heading", { name: "未找到可用密钥" }),
  ).toBeVisible()
  await expect(
    modelList.getByRole("button", { name: "重试模型广场" }),
  ).toBeVisible()
  await expect(
    modelList.getByText("管理账号密钥", { exact: true }).last(),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("failed-authentication-plaza.png"),
    animations: "disabled",
  })
})

test("captures the retained catalog while refreshing", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  let reads = 0
  let signalRequest!: () => void
  let releaseResponse!: () => void
  const requestStarted = new Promise<void>((resolve) => {
    signalRequest = resolve
  })
  const responseReleased = new Promise<void>((resolve) => {
    releaseResponse = resolve
  })
  await context.route(origin + "/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/v1/model-plaza") {
      reads += 1
      if (reads === 1) {
        await route.fulfill({
          json: {
            code: 0,
            message: "success",
            data: {
              groups: [
                {
                  id: 1,
                  name: "Standard",
                  models: [{ name: "model-standard" }],
                },
              ],
            },
          },
        })
        return
      }
      signalRequest()
      await responseReleased
      await route.fulfill({
        json: {
          code: 0,
          message: "success",
          data: {
            groups: [
              { id: 1, name: "Standard", models: [{ name: "model-standard" }] },
            ],
          },
        },
      })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "刷新数据" }).click()
  await requestStarted
  await expect(page.getByRole("button", { name: "刷新中..." })).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("refresh-loading-with-retained-models.png"),
    animations: "disabled",
  })
  releaseResponse()
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
})

test("captures filtered-empty results and dark plaza styling", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  await routePlaza(context)
  await seedUserPreferences(await getServiceWorker(context), {
    themeMode: "dark",
  })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("dark-account-visible-plaza.png"),
    animations: "disabled",
  })
  await page.getByRole("textbox", { name: "搜索模型" }).fill("no-match")
  await expect(page.getByText("没有找到匹配的模型")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "清除筛选条件" }),
  ).toBeInViewport()
  await expect(page.getByRole("button", { name: "一键比价" })).toHaveCount(0)
  await expect(page.getByRole("note")).toHaveCount(0)
  await expect(
    page.getByText("2 个模型暂无价格数据", { exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("filtered-empty-account-visible-plaza.png"),
    animations: "disabled",
  })
})

test("keeps the previous plaza catalog visible when a refresh response is malformed", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  let reads = 0
  await context.route(origin + "/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/v1/model-plaza") {
      reads += 1
      await route.fulfill({
        json:
          reads === 1
            ? {
                code: 0,
                message: "success",
                data: {
                  groups: [
                    {
                      id: 1,
                      name: "Standard",
                      models: [{ name: "model-standard" }],
                    },
                  ],
                },
              }
            : {
                code: 0,
                message: "success",
                data: {
                  groups: [{ id: "invalid", name: "Bad", models: [] }],
                },
              },
      })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "刷新数据" }).click()
  const alert = page.getByRole("alert")
  await expect(alert).toContainText("刷新失败")
  await expect(alert).toContainText(
    "仍在显示上次加载的数据，价格和模型信息可能已经过期。",
  )
  await expect(alert).toContainText("模型数据格式不符合标准")
  await expect(alert).toContainText(
    "当前站点的模型数据格式不符合标准，请手动查看站点定价页面",
  )
  await expect(
    alert.getByRole("button", { name: "前往站点查看定价信息" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeInViewport()
  await expect(alert.getByRole("button")).toHaveCount(2)
  await page.screenshot({
    path: testInfo.outputPath("refresh-malformed-response-retains-model.png"),
    animations: "disabled",
  })
})

test("captures priced plaza cards and inline filters on desktop and mobile", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  await routePlaza(context, { priced: true })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText("$0.2500/M", { exact: false }).first(),
  ).toBeVisible()
  await expect(page.getByRole("note")).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("priced-account-visible-plaza.png"),
    animations: "disabled",
  })

  // Flat prices are displayed directly on the current model card.
  const standard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "model-standard", exact: true }),
  })
  await expect(standard).toContainText("$1.25/M")
  await expect(
    standard.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)

  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await expect(panel.locator("details")).toHaveCount(0)
  await expect(page.getByText("排序方式", { exact: true })).toBeVisible()
  await expect(page.getByText("计费方式", { exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("priced-plaza-inline-filters-desktop.png"),
    animations: "disabled",
  })

  await page.setViewportSize({ width: 390, height: 844 })
  const search = panel.getByRole("region", { name: "搜索模型" })
  const sortSelector = search.locator('[data-slot="searchable-select-trigger"]')
  await expect(sortSelector).toContainText("默认顺序")
  await sortSelector.scrollIntoViewIfNeeded()
  await expect(sortSelector).toBeInViewport({ ratio: 1 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await page.screenshot({
    path: testInfo.outputPath("priced-plaza-inline-filters-mobile.png"),
    animations: "disabled",
  })
  await sortSelector.click()
  await page.getByRole("option", { name: "价格从高到低" }).click()
  await expect(sortSelector).toContainText("价格从高到低")
  await sortSelector.click()
  await page.getByRole("option", { name: "默认顺序" }).click()
  await expect(sortSelector).toContainText("默认顺序")
  const endpoint = panel.getByText("端点类型", { exact: true })
  await endpoint.scrollIntoViewIfNeeded()
  await expect(endpoint).toBeInViewport({ ratio: 1 })
  await expect(panel.getByText("价格币种", { exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("priced-plaza-mobile-display-options.png"),
    animations: "disabled",
    fullPage: true,
  })
})

test("shows an inline error and preserves old models after refresh fails", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  const keyReads: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/keys")
      keyReads.push(request.url())
  })
  await routePlaza(context, { failAfterFirst: true })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "刷新数据" }).click()
  const failure = page.getByText("无法连接站点，请检查网络后重试。", {
    exact: true,
  })
  await expect(failure).toHaveCount(0)
  await expect(page.getByRole("alert")).toContainText(
    "无法连接站点，请检查网络后重试。",
  )
  await expect(page.getByRole("alert")).toContainText(
    "仍在显示上次加载的数据，价格和模型信息可能已经过期。",
  )
  await expect(page.getByRole("time")).toHaveAttribute(
    "datetime",
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
  )
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await expect(
    page
      .getByTestId(MODEL_LIST_TEST_IDS.page)
      .getByText("加载模型数据失败，请稍后重试", { exact: true }),
  ).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath("refresh-failed-with-retained-models.png"),
    animations: "disabled",
  })
  expect(keyReads).toEqual([])
})

test("captures empty plaza copy in German, Russian and Japanese", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  for (const language of ["de", "ru", "ja"]) {
    await routePlaza(context, { empty: true })
    await openPlaza(context, page, extensionId, language)
    await expect(
      page.getByText(
        /Keine Modelle in dieser Quelle|В источнике нет моделей|このデータソースにモデルはありません/,
      ),
    ).toBeVisible()
    await expect(
      page.getByRole("button", {
        name: /Neu laden|Загрузить снова|再読み込み/,
      }),
    ).toBeVisible()
    await expect(
      page.getByRole("button", {
        name: /Neu laden|Загрузить снова|再読み込み/,
      }),
    ).toHaveCount(1)
    await page.screenshot({
      path: testInfo.outputPath(`empty-plaza-${language}.png`),
      animations: "disabled",
    })
    await page.goto("about:blank")
    await context.unroute(origin + "/**")
  }
})
