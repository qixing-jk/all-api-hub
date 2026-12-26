import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test("identifies full-site catalog accounts and rows at desktop and narrow widths", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  installExtensionPageGuards(page)
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "zh-CN")
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "fallback-account",
      site_name: "范围未确认账号",
      site_url: "https://aihubmix.com",
      site_type: SITE_TYPES.AIHUBMIX,
      account_info: { access_token: "fallback-token" },
    }),
    createStoredAccount({
      id: "scoped-account",
      site_name: "已确认账号",
      site_url: "https://aihubmix.com",
      site_type: SITE_TYPES.AIHUBMIX,
      account_info: { access_token: "scoped-token" },
    }),
  ])
  await context.route("https://aihubmix.com/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown = { success: true, data: [] }
    if (path === "/api/v1/models") {
      body = {
        success: true,
        data: [
          { model_id: "fallback-model", pricing: { input: 1, output: 2 } },
        ],
      }
    } else if (
      path === "/api/user/available_models" ||
      path === "/call/usr/avail_mdls"
    ) {
      body =
        route.request().headers().authorization === "scoped-token"
          ? { success: true, data: [{ model: "scoped-model" }] }
          : { success: false, message: "Model scope unavailable" }
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#models`,
  )
  await waitForExtensionRoot(page)
  const summary = page.getByRole("button", {
    name: "完整目录 · 1 · 可用性未确认",
  })
  await expect(summary).toHaveAttribute("aria-expanded", "false")
  await summary.click()
  const notice = page
    .getByRole("alert")
    .filter({ hasText: "已回退到站点完整模型目录" })
  await expect(notice).toContainText("范围未确认账号")
  await expect(notice).not.toContainText("已确认账号")
  const fallbackRow = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "fallback-model", exact: true }),
  })
  const scopedRow = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "scoped-model", exact: true }),
  })
  await expect(
    fallbackRow.getByText("站点完整目录", { exact: true }),
  ).toBeVisible()
  await expect(scopedRow).toBeVisible()
  await expect(
    scopedRow.getByText("站点完整目录", { exact: true }),
  ).toHaveCount(0)
  const filter = notice.getByRole("button", { name: "范围未确认账号" })
  await filter.click()
  await expect(scopedRow).toBeHidden()
  await expect(
    page.getByRole("button", {
      pressed: true,
      name: "范围未确认账号 站点完整目录",
    }),
  ).toBeVisible()
  await filter.click()
  await expect(scopedRow).toBeVisible()
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    await notice.scrollIntoViewIfNeeded()
    await expect(notice).toBeVisible()
    expect(
      await notice.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath(`catalog-fallback-${width}.png`),
    })
    await fallbackRow.scrollIntoViewIfNeeded()
    await expect(
      fallbackRow.getByText("站点完整目录", { exact: true }),
    ).toBeVisible()
    expect(
      await fallbackRow.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true)
  }
})

test("scrolls long account names both ways and retries failures outside the error search", async ({
  page,
  context,
  extensionId,
}) => {
  installExtensionPageGuards(page)
  await stubLlmMetadataIndex(context)
  await page.setViewportSize({ width: 390, height: 960 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "zh-CN")
  const accounts = Array.from({ length: 6 }, (_, index) =>
    createStoredAccount({
      id: "catalog-" + index,
      site_name: "测试账号 " + index + " 长名称分组",
      site_url: "https://catalog-" + index + ".example.test",
    }),
  )
  const healthyCount = 4
  let failing = true
  const reads = accounts.map(() => 0)
  for (const [index, account] of accounts.entries()) {
    const baseUrl = account.site_url
    await stubNewApiSiteRoutes(context, { baseUrl, models: ["model-" + index] })
    await context.route(baseUrl + "/api/pricing", (route) => {
      reads[index] = (reads[index] ?? 0) + 1
      return failing && index >= healthyCount
        ? route.fulfill({ json: { success: false, message: "故障 " + index } })
        : route.fallback()
    })
  }
  await seedStoredAccounts(await getServiceWorker(context), accounts)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#models`,
  )
  const failures = page.getByRole("button", { name: "未能加载模型 · 2" })
  await expect(failures).toBeVisible()
  // Initial loads can retry automatically. Measure the manual retry separately.
  const initialReads = [...reads]
  expect(initialReads.slice(0, healthyCount)).toEqual([1, 1, 1, 1])
  for (const count of initialReads.slice(healthyCount)) {
    expect([1, 2]).toContain(count)
  }
  const left = page.getByRole("button", { name: "向左滚动账号" })
  await page.getByRole("button", { name: "向右滚动账号" }).click()
  await left.click()
  await expect(left).toBeDisabled()
  await failures.click()
  await page
    .getByRole("searchbox", { name: "搜索账号或错误原因" })
    .fill("故障 5")
  const details = page.getByRole("group", { name: "未能加载模型 · 2" })
  await expect(details).toContainText("测试账号 5")
  await expect(details).not.toContainText("测试账号 4")
  expect(reads).toEqual(initialReads)
  failing = false
  await page.getByRole("button", { name: "重试", exact: true }).click()
  await expect(details).toBeHidden()
  await expect(
    page.getByRole("alert").filter({ hasText: "模型目录不完整" }),
  ).toBeHidden()
  await expect
    .poll(() => reads)
    .toEqual(
      initialReads.map((count, index) =>
        index < healthyCount ? count : count + 1,
      ),
    )
})
