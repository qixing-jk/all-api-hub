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
  assertModelDisclosure,
  captureModelDisclosure,
  disclosureOffset,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ contextOptions: { hasTouch: true } })

test("lays out mixed per-call and token routes in stable columns", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  test.setTimeout(90_000)
  installExtensionPageGuards(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const baseUrl = "https://bananarouter.com"
  const accountId = "banana-multi-route"

  await context.route(`${baseUrl}/api/user/profile`, (route) =>
    route.fulfill({ json: { id: 1, username: "e2e-user", balance: 1 } }),
  )
  await context.route(`${baseUrl}/api/models`, (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          modelCode: "multi-route-model",
          name: "multi-route-model",
          type: "image",
          vendor: "fixture",
          adapterType: "openai",
          aliases: [],
          allowedPricingShapes: ["fixed_call", "token"],
        },
      ],
    }),
  )
  await context.route(`${baseUrl}/api/tokens/group-options`, (route) =>
    route.fulfill({
      json: {
        groups: [
          {
            id: 1,
            modelId: 1,
            modelCode: "multi-route-model",
            code: "default-特价",
            name: "default-特价",
            pricingShape: "fixed_call",
            billingType: "per_call",
            description: "1.5k分辨率原生，2k、4k分辨率是自动超分",
            priceBadgeType: "discount",
            priceBadgeDiscount: 96,
            inputImageFreeCount: 5,
            pricePerCall: 0.04,
          },
          {
            id: 2,
            modelId: 1,
            modelCode: "multi-route-model",
            code: "default",
            name: "default",
            pricingShape: "fixed_call",
            billingType: "per_call",
            description: "支持全分辨率，质量参数和4K。支持4K图",
            inputImageFreeCount: 5,
            pricePerCall: 0.12,
          },
          {
            id: 3,
            modelId: 1,
            modelCode: "multi-route-model",
            code: "OAI-5x",
            name: "OAI-5x",
            pricingShape: "token",
            billingType: "per_token",
            priceInputTextTokens: 25,
            priceInputImageTokens: 40,
            priceOutputImageTokens: 150,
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
    expectations: { totalModels: 1 },
  })
  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.page)).toBeVisible()

  const card = page
    .locator("[data-model-row-key]")
    .filter({
      has: page.getByRole("heading", {
        name: "multi-route-model",
        exact: true,
      }),
    })
    .first()
    .locator('[data-slot="card"]')
  const routeToggle = card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  const capture = (expanded: boolean) =>
    captureModelDisclosure({
      page,
      card,
      id: `bananarouter-multi-route-${expanded ? "expanded" : "collapsed"}`,
      expanded,
      extensionDir,
      desktopWidth: 1536,
      beforeCapture: () =>
        page.getByText("模型数据加载成功").waitFor({ state: "hidden" }),
    })

  await expect(card.locator(".model-header-pricing")).toBeHidden()
  await expect(routeToggle).toContainText("3 条线路")
  await expect(routeToggle).toContainText("展开")
  await expect(card.getByRole("button", { name: "查看 3 条线路" })).toHaveCount(
    0,
  )
  await assertModelDisclosure(card, false)
  await capture(false)

  const routes = card.locator("button[aria-pressed]")
  const rows = card
    .getByRole("group")
    .filter({ has: page.locator("button[aria-pressed]") })
  const positions = () =>
    routes.evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect()
        const cardBox = button
          .closest('[data-slot="card"]')!
          .getBoundingClientRect()
        return [box.top - cardBox.top, box.height]
      }),
    )
  for (const width of [390, 1536]) {
    await page.setViewportSize({ width, height: 1200 })
    await expect(routes).toHaveCount(3)
    await expect(routes.nth(0)).toHaveAttribute("aria-pressed", "true")
    await expect(rows.nth(0)).toContainText("按次最低")
    await expect(rows.nth(1)).toContainText("+200%")
    await expect(rows.nth(2)).toContainText("异单位")
    if (width === 390) {
      const rightEdge = (text: string) =>
        rows
          .getByText(text, { exact: true })
          .evaluate((el) => el.getBoundingClientRect().right)
      await rows
        .nth(2)
        .getByRole("button", { name: /异单位/ })
        .tap()
      const preview = page.getByRole("dialog", { name: /异单位/ })
      await expect(preview).toContainText("¥25.00/M")
      await expect(preview).toContainText("¥40.00/M")
      await expect(preview).toContainText("¥150.00/M")
      await expect(preview).toContainText("计费单位")
      await expect(preview).not.toContainText("%")
      await expect(preview).toBeInViewport({ ratio: 1 })
      await captureVisualViews({
        page,
        extensionDir,
        ready: preview,
        id: "bananarouter-touch-unit-390",
      })
      await card.getByRole("heading", { name: "multi-route-model" }).tap()
      await expect(preview).toBeHidden()
      await expect(routes.nth(0)).toHaveAttribute("aria-pressed", "true")
      const end = await rightEdge("+200%")
      expect(await rightEdge("按次最低")).toBe(end)
      expect(await rightEdge("当前")).toBe(end)
    }
    const height = () => card.evaluate((el) => el.clientHeight)
    const callHeight = await height()
    const initial = await positions()
    await routes.nth(1).click()
    await expect(routes.nth(1)).toHaveAttribute("aria-pressed", "true")
    await expect(rows.nth(1)).toContainText("已固定")
    await expect(rows.nth(0)).toContainText("按次最低")
    await expect(rows.nth(0)).toContainText("-67%")
    await expect(rows.nth(0)).toContainText("1.5k分辨率原生")
    expect(await positions()).toEqual(initial)
    expect(await height()).toBe(callHeight)
    await routes.nth(2).click()
    await expect(routes.nth(2)).toHaveAttribute("aria-pressed", "true")
    await expect(rows.nth(0)).toContainText("异单位")
    await expect(rows.nth(2)).not.toContainText("最低")
    expect(await positions()).toEqual(initial)
    // On stacked cards only the active rates should take space below the routes.
    if (width === 390) expect(await height()).toBeGreaterThan(callHeight)
    else expect(await height()).toBe(callHeight)
    await routes.nth(0).click()
    await expect(routes.nth(0)).toHaveAttribute("aria-pressed", "true")
    expect(await positions()).toEqual(initial)
    expect(await height()).toBe(callHeight)
  }

  const source = card.getByText("BananaRouter", { exact: true })
  const sourceOffset = () =>
    source.evaluate(
      (label) =>
        label.getBoundingClientRect().top -
        label.closest('[data-slot="card"]')!.getBoundingClientRect().top,
    )
  const collapsedSourceOffset = await sourceOffset()
  const initialOffset = await disclosureOffset(card)
  await routeToggle.press("Enter")
  const panel = await assertModelDisclosure(card, true)
  expect(await disclosureOffset(card)).toBeCloseTo(initialOffset)
  await expect(panel).toBeFocused()
  expect(await sourceOffset()).toBeCloseTo(collapsedSourceOffset)
  await expect(routeToggle).toContainText("收起")
  await expect(
    panel.getByText("支持全分辨率，质量参数和4K。支持4K图"),
  ).toBeVisible()
  await expect(
    panel.getByText("文本输入、图像输入和图像输出分别计费"),
  ).toBeVisible()
  await expect(card.getByText("次", { exact: true })).toHaveCount(0)
  await expect(card.getByText("百万 Token", { exact: true })).toHaveCount(0)
  await expect(card.getByTestId("model-list-model-details")).toHaveCount(0)
  const call = panel.getByRole("listitem").first()
  // Measure both cells in one frame while the card can still move.
  const { labelTop, amountTop } = await call.evaluate((row) => ({
    labelTop: row.querySelector("dt")!.getBoundingClientRect().top,
    amountTop: row.querySelector("dd")!.getBoundingClientRect().top,
  }))
  expect(labelTop).toBeCloseTo(amountTop)
  const tokenLabels = panel
    .getByRole("listitem")
    .filter({ hasText: "OAI-5x" })
    .locator("dt")
  await expect(tokenLabels).toHaveCount(3)
  expect(
    await tokenLabels.evaluateAll(
      (labels) =>
        new Set(labels.map((label) => label.getBoundingClientRect().top)).size,
    ),
  ).toBe(1)
  await capture(true)

  await routeToggle.click()
  await assertModelDisclosure(card, false)
  await expect(
    rows.nth(2).getByText("文本输入、图像输入和图像输出分别计费"),
  ).toBeVisible()

  const selector = card.getByRole("combobox", { name: /报价线路/ })
  await selector.click()
  await page.getByRole("option", { name: "恢复自动" }).click()
  const controls = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await controls.getByRole("combobox").filter({ hasText: "默认顺序" }).click()
  await page.getByRole("option", { name: "价格从低到高" }).click()
  await controls.getByRole("button", { name: "筛选", exact: true }).click()
  await page.getByRole("combobox").filter({ hasText: "所有计费方式" }).click()
  await page.getByRole("option", { name: "按次计费" }).click()
  await page.keyboard.press("Escape")
  await expect(routes).toHaveCount(2)
  await selector.click()
  await expect(page.getByRole("option").first()).toHaveText("自动选最低 (2)")
  await page.keyboard.press("Escape")
})
