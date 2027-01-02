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
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { closeSelectAndWaitForFocus } from "~~/e2e/utils/selectFocus"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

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
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, language)
  await page.emulateMedia({ reducedMotion: "reduce" })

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
    standardName?: string
    standardInputPrice?: number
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
                  name: options.standardName ?? "model-standard",
                  ...(options.priced
                    ? {
                        pricing: {
                          billing_mode: "token",
                          input_price: options.standardInputPrice ?? 0.00000025,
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

for (const { direction, retained } of [
  { direction: "Low to High", retained: false },
  { direction: "High to Low", retained: false },
  { direction: "Low to High", retained: true },
]) {
  const title = retained
    ? "shows the last plaza quote while All accounts refreshes an expired price"
    : `keeps the selected Price: ${direction} label when Router Park loads first`
  test(title, async ({ context, page, extensionDir, extensionId }) => {
    // Keep both retained quotes and the third, unpriced virtual row in view.
    if (retained) await page.setViewportSize({ width: 1280, height: 960 })
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })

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
    const plaza = {
      priced: true,
      standardName: "model-standard",
      standardInputPrice: 0.00000025,
    }
    await routePlaza(context, plaza)
    await page.clock.install()
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
    )
    await waitForExtensionRoot(page)
    const priceLabel = "Price: " + direction
    const sort = page.getByRole("combobox", { name: "Sort By", exact: true })
    const selectedSort = sort.filter({ hasText: priceLabel })
    await sort.filter({ hasText: "Default Order" }).click()
    await closeSelectAndWaitForFocus(sort, () =>
      page.getByRole("option", { name: priceLabel, exact: true }).click(),
    )
    await expect(selectedSort).toBeVisible()
    const selector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
    const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    const pricedRows = display.getByRole("heading", { name: /^model-/ })
    const previous = page.getByRole("heading", {
      name: plaza.standardName,
      exact: true,
    })
    await expect(previous).toBeVisible()
    if (!retained) {
      // Let the inactive quote be collected. Keep Router Park offline until
      // the aggregate load so an unpriced single source cannot reset the sort.
      await context.setOffline(true)
      await page.waitForFunction(() => !navigator.onLine)
      await selector.click()
      await closeSelectAndWaitForFocus(selector, () =>
        page.getByRole("option", { name: "Router Park", exact: true }).click(),
      )
      await expect(selector).toContainText("Router Park")
    }
    await page.clock.fastForward(60 * 60 * 1000)
    if (retained) {
      plaza.standardName = "model-refreshed"
      // Equal input and output rates put this offer above Research at $1.25/M.
      plaza.standardInputPrice = 0.00000125
    }
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await context.route(origin + "/api/v1/model-plaza", async (route) => {
      await pending
      await route.fallback()
    })
    try {
      await selector.click()
      await page
        .getByRole("option", { name: "All accounts", exact: true })
        .click()
      await expect(selector).toContainText("All accounts")
      if (!retained) await context.setOffline(false)
      await expect(
        page.getByRole("heading", { name: "park-chat", exact: true }),
      ).toBeVisible()
      await expect(page.getByTestId(MODEL_LIST_TEST_IDS.page)).toHaveAttribute(
        "aria-busy",
        "true",
      )
      if (retained) {
        await expect(previous).toBeVisible()
        await expect(pricedRows).toHaveText([
          "model-standard",
          "model-research",
        ])
        await expect(display).toContainText("$0.4046")
      } else await expect(previous).toHaveCount(0)
      await captureVisualViews({
        page,
        extensionDir,
        ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
        id: retained
          ? "plaza-matrix-refreshing"
          : `plaza-matrix-park-first-${direction === "Low to High" ? "asc" : "desc"}`,
      })
      await expect(selectedSort).toBeVisible()
    } finally {
      release()
    }
    await expect(
      page.getByRole("heading", { name: plaza.standardName, exact: true }),
    ).toBeVisible()
    if (retained) {
      await expect(previous).toHaveCount(0)
      await expect(display).toContainText("$1.25")
      await expect(display).not.toContainText("$0.4046")
      await expect(pricedRows).toHaveText(["model-research", "model-refreshed"])
    }
    await expect(selectedSort).toBeVisible()
  })
}

test("keeps one-click price comparison when an unpriced plaza loads first", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const pricedOrigin = "https://sub2-priced.example"
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")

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
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: "plaza-matrix-first-unpriced",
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-late-priced",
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
    extensionDir,
    extensionId,
  }) => {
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
      await openModelListEditor(page, "filters")
      await page
        .getByRole("combobox")
        .filter({ hasText: "All Billing Modes" })
        .click()
      await page
        .getByRole("option", { name: "Per-call billing", exact: true })
        .click()
      await closeModelListEditor(page)
    }
    await expect(model).toHaveCount(0)
    options.priced = false
    const refresh = page.getByRole("button", { name: "Refresh Data" })
    await refresh.click()
    await expect(free).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-matrix-unpriced-${filter}`,
    })
    await expect(model).toBeVisible()
    options.priced = true
    await refresh.click()
    if (filter === "free") await expect(free).toBeChecked()
    else {
      await expect(
        page.getByRole("button", { name: /Clear Per-call billing/ }),
      ).toBeVisible()
      await openModelListEditor(page, "filters")
      await expect(
        page.getByRole("combobox").filter({ hasText: "Per-call billing" }),
      ).toBeVisible()
      await closeModelListEditor(page)
    }
    await expect(model).toHaveCount(0)
  })
}

test("captures normal, narrow and empty account-visible plaza states", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-source-actions-wide",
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-source-actions-compact",
  })
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await expect(panel.getByRole("combobox", { name: "排序方式" })).toBeVisible()
  await panel.getByRole("button", { name: "筛选", exact: true }).click()
  const filters = page.getByRole("dialog")
  await expect(page.getByText("计费方式", { exact: true })).toHaveCount(0)
  await expect(filters.getByText("测试结果", { exact: true })).toBeVisible()
  await expect(
    filters.getByRole("combobox").filter({ hasText: /成功.*失败/ }),
  ).toBeVisible()
  await closeModelListEditor(page)
  await panel.getByRole("button", { name: "视图", exact: true }).click()
  await expect(page.getByText("价格币种", { exact: true })).toHaveCount(0)
  await closeModelListEditor(page)
  await expect(panel.locator("details")).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-narrow-account-visible-plaza",
  })
  expect(reads()).toBeGreaterThan(0)
  expect(reads()).toBe(1)
})

test("shows key recovery when the plaza request fails without keys", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-failed-account-visible-plaza",
  })
})

test("keeps the page shell visible during the first catalog request", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: "plaza-matrix-initial-loading-account-visible-plaza",
    })
  } finally {
    releaseResponse()
  }
})

test("shows key recovery when plaza authentication fails without keys", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-failed-authentication-plaza",
  })
})

test("captures the retained catalog while refreshing", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-refresh-loading-with-retained-models",
  })
  releaseResponse()
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
})

test("captures filtered-empty results and dark plaza styling", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await routePlaza(context)
  await seedUserPreferences(await getServiceWorker(context), {
    themeMode: "dark",
  })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-dark-account-visible-plaza",
  })
  await page.getByRole("textbox", { name: "搜索模型" }).fill("no-match")
  await expect(
    page
      .getByRole("region", { name: "搜索结果" })
      .getByText("没有找到匹配的模型"),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "清除筛选和搜索词" }),
  ).toBeInViewport()
  await expect(page.getByRole("button", { name: "一键比价" })).toHaveCount(0)
  await expect(page.getByRole("note")).toHaveCount(0)
  await expect(
    page.getByText("2 个模型暂无价格数据", { exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-filtered-empty-account-visible-plaza",
  })
})

test("keeps the previous plaza catalog visible when a refresh response is malformed", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-refresh-malformed-response-retains-model",
  })
})

test("captures priced plaza cards and inline filters on desktop and mobile", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await routePlaza(context, { priced: true })
  await openPlaza(context, page, extensionId, "zh-CN")
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText("$0.2500/M", { exact: false }).first(),
  ).toBeVisible()
  await expect(page.getByRole("note")).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-priced-account-visible-plaza",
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
  await expect(panel.getByRole("combobox", { name: "排序方式" })).toBeVisible()
  await panel.getByRole("button", { name: "筛选", exact: true }).click()
  const filters = page.getByRole("dialog")
  await expect(filters.getByText("计费方式", { exact: true })).toBeVisible()
  await closeModelListEditor(page)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-priced-plaza-inline-filters-desktop",
  })

  await page.setViewportSize({ width: 390, height: 844 })
  const sortSelector = panel.getByRole("combobox", { name: "排序方式" })
  await expect(sortSelector).toContainText("默认顺序")
  await sortSelector.scrollIntoViewIfNeeded()
  await expect(sortSelector).toBeInViewport({ ratio: 1 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-priced-plaza-inline-filters-mobile",
  })
  await sortSelector.click()
  await page.getByRole("option", { name: "价格从高到低" }).click()
  await expect(sortSelector).toContainText("价格从高到低")
  await sortSelector.click()
  await page.getByRole("option", { name: "默认顺序" }).click()
  await expect(sortSelector).toContainText("默认顺序")
  await panel.getByRole("button", { name: "视图", exact: true }).click()
  const endpoint = page.getByText("端点类型", { exact: true })
  await endpoint.scrollIntoViewIfNeeded()
  await expect(endpoint).toBeInViewport({ ratio: 1 })
  await expect(page.getByText("价格币种", { exact: true })).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: endpoint,
    id: "plaza-matrix-priced-plaza-mobile-display-options",
  })
})

test("shows an inline error and preserves old models after refresh fails", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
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
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-matrix-refresh-failed-with-retained-models",
  })
  expect(keyReads).toEqual([])
})

test("captures empty plaza copy in German, Russian and Japanese", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  for (const [language, title, action] of [
    ["de", "Keine Modelle in dieser Quelle", "Daten aktualisieren"],
    ["ru", "В источнике нет моделей", "Обновить данные"],
    ["ja", "このデータソースにモデルはありません", "データを更新"],
  ] as const) {
    await routePlaza(context, { empty: true })
    await openPlaza(context, page, extensionId, language)
    await expect(page.locator("html")).toHaveAttribute("lang", language)
    await expect(page.getByText(title, { exact: true })).toBeVisible()
    const reload = page
      .getByTestId(MODEL_LIST_TEST_IDS.page)
      .locator("header")
      .getByRole("button", { name: action, exact: true })
    await expect(reload).toHaveCount(1)
    await expect(reload).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-matrix-empty-plaza-${language}`,
    })
    await page.goto("about:blank")
    await context.unroute(origin + "/**")
  }
})
