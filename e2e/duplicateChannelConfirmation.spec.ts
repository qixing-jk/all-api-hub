import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { openInterceptedNewApiManagedSiteChannels } from "~~/e2e/fixtures/managedSiteChannelsIntercepted"
import {
  createStoredApiCredentialProfile,
  seedApiCredentialProfiles,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const upstream = "https://upstream.example.invalid/v1"
const gateway = "https://managed.example.invalid"
const matchingChannelName =
  "upstream.example.invalid | upstream.example.invalid (auto)"

async function openImportPage(
  page: import("@playwright/test").Page,
  extensionId: string,
) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    { waitUntil: "domcontentloaded" },
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", {
      name: /^(API 凭据库|API credential library)$/,
    }),
  ).toBeVisible()
}

test("lets users review duplicate channel details before choosing", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  test.setTimeout(120_000)
  const writes: string[] = []
  let modelMapping = '{"model-a":"remote-model-a"}'
  context.on("request", (request) => {
    if (request.url().startsWith(gateway) && request.method() !== "GET") {
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`)
    }
  })
  await openInterceptedNewApiManagedSiteChannels({
    context,
    page,
    extensionId,
    nativeFields: {
      name: matchingChannelName,
      key: "sk-fixture-revealed",
      other_info:
        '{"status_reason":"safe status reason","privateOverride":"should-not-show"}',
    },
  })
  await context.route(`${gateway}/api/channel/search?**`, async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              id: 101,
              name: matchingChannelName,
              type: 1,
              key: "sk-fixture-revealed",
              base_url: upstream,
              models: "model-a,model-b",
              model_mapping: modelMapping,
              group: "default,example",
              status: 1,
              priority: 3,
              weight: 2,
              param_override:
                '{"temperature":0.4,"privateOverride":"should-not-show"}',
              header_override: '{"Authorization":"Bearer header-secret"}',
            },
          ],
          total: 1,
          type_counts: { "1": 1 },
        },
        message: "ok",
      },
    })
  })
  let gateDetailRead = false
  let detailReadStarted!: () => void
  let releaseDetailRead!: () => void
  let detailReadFinished!: () => void
  const detailReadStartedPromise = new Promise<void>((resolve) => {
    detailReadStarted = resolve
  })
  const detailReadReleasePromise = new Promise<void>((resolve) => {
    releaseDetailRead = resolve
  })
  const detailReadFinishedPromise = new Promise<void>((resolve) => {
    detailReadFinished = resolve
  })
  await context.route(`${gateway}/api/channel/101`, async (route) => {
    if (gateDetailRead) {
      gateDetailRead = false
      detailReadStarted()
      try {
        await detailReadReleasePromise
        await route.fallback()
      } catch {
        // Closing the read-only sheet may abort the pending detail request.
      } finally {
        detailReadFinished()
      }
      return
    }
    await route.fallback()
  })
  await context.route(`${upstream}/models`, async (route) => {
    await route.fulfill({
      json: { data: [{ id: "model-a" }, { id: "model-b" }] },
    })
  })
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      id: "duplicate-channel-preview",
      name: "示例上游",
      baseUrl: upstream,
      apiKey: "sk-fixture-revealed",
    }),
  ])
  await page.emulateMedia({ reducedMotion: "reduce" })

  await openImportPage(page, extensionId)
  await page
    .getByRole("button", { name: /Interface language selector|界面语言选择/ })
    .click()
  await page.getByRole("menuitemradio", { name: /Simplified Chinese/ }).click()
  await expect(
    page.getByRole("heading", { name: "API 凭据库", exact: true }),
  ).toBeVisible()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton)
    .click()
  const warning = page.getByRole("dialog", {
    name: "可能存在重复渠道",
    exact: true,
  })
  await expect(warning).toBeVisible({ timeout: 30_000 })
  await expect(warning.getByRole("alert")).toHaveCount(0)
  await expect(
    warning.getByText(matchingChannelName, { exact: true }),
  ).toBeVisible()
  const matchedRow = warning.getByRole("button", {
    name: "查看详情",
    exact: true,
  })
  await expect(matchedRow).toHaveAttribute("aria-haspopup", "dialog")
  await expect(matchedRow).toContainText("New API · #101")
  await expect(
    page.locator("html"),
    "the desktop acceptance run uses the light theme",
  ).not.toHaveClass(/\bdark\b/u)
  await page.setViewportSize({ width: 1280, height: 800 })
  await captureVisualViews({
    page,
    extensionDir,
    ready: warning,
    captureTarget: warning.locator("[data-slot=modal-panel]"),
    id: "warning-wide",
    useConfiguredViews: false,
  })
  await matchedRow.click()
  const drawer = page.getByRole("dialog").filter({
    has: page.getByText("管理站点中的只读渠道详情", { exact: true }),
  })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText("101", { exact: true })).toBeVisible()
  await expect(drawer.getByText("OpenAI", { exact: true })).toBeVisible()
  await expect(
    drawer.getByText("safe status reason", { exact: true }),
  ).toBeVisible()
  await expect(drawer.getByText("privateOverride")).toHaveCount(0)
  await expect(
    drawer.getByText("default, example", { exact: true }),
  ).toBeVisible()
  await expect(drawer.getByText("已启用", { exact: true })).toBeVisible()
  await expect(drawer.getByText("1", { exact: true })).toHaveCount(0)
  await expect(drawer.getByText("3", { exact: true })).toBeVisible()
  await expect(drawer.getByText("2", { exact: true })).toBeVisible()
  await expect(drawer.getByText(upstream, { exact: true })).toBeVisible()
  await expect(
    drawer.getByRole("listitem").filter({ hasText: /^model-a$/ }),
  ).toBeVisible()
  await expect(
    drawer.getByRole("listitem").filter({ hasText: /^model-b$/ }),
  ).toBeVisible()
  await expect(
    drawer.getByRole("listitem").filter({
      hasText: /model-a\s*→\s*remote-model-a/u,
    }),
  ).toBeVisible()
  await expect(
    drawer.getByRole("listitem", {
      name: "来源模型 model-a 映射到目标模型 remote-model-a",
      exact: true,
    }),
  ).toBeVisible()
  await expect(drawer.getByText("→", { exact: true })).toBeVisible()
  await expect(drawer.getByText("模型映射", { exact: true })).toBeVisible()
  await expect(drawer.getByText("可用模型", { exact: true })).toBeVisible()
  await expect(drawer.getByText("sk-fixture-revealed")).toHaveCount(0)
  await expect(drawer.getByText('{"model-a":"remote-model-a"}')).toHaveCount(0)
  await expect(drawer.getByText("privateOverride")).toHaveCount(0)
  await expect(drawer.getByText("header-secret")).toHaveCount(0)
  const gatewayLinks = drawer.getByRole("link", {
    name: "在网关中打开",
    exact: true,
  })
  await expect(gatewayLinks).toHaveAttribute("href", `${gateway}/channels`)
  await expect(gatewayLinks).toHaveAttribute("target", "_blank")
  const [gatewayPage] = await Promise.all([
    context.waitForEvent("page"),
    gatewayLinks.click(),
  ])
  await expect(gatewayPage).toHaveURL(`${gateway}/channels`)
  await gatewayPage.close()
  await captureVisualViews({
    page,
    extensionDir,
    ready: drawer,
    captureTarget: drawer,
    id: "drawer-wide",
    useConfiguredViews: false,
  })
  await page.keyboard.press("Escape")
  await expect(drawer).toBeHidden()
  await expect(matchedRow).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(warning).toBeHidden()
  await expect(
    page.getByRole("heading", { name: "创建渠道", exact: true }),
  ).toBeHidden()
  expect(writes).toEqual([])

  await openImportPage(page, extensionId)
  await expect(
    page.getByRole("heading", { name: "API 凭据库", exact: true }),
  ).toBeVisible()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton)
    .click()
  await expect(warning).toBeVisible({ timeout: 30_000 })
  gateDetailRead = true
  await matchedRow.click()
  await detailReadStartedPromise
  await expect(drawer).toBeVisible()
  await expect(
    drawer.getByText("正在加载渠道配置…", { exact: true }),
  ).toBeVisible()
  await drawer.getByRole("button", { name: "返回确认", exact: true }).click()
  await expect(drawer).toBeHidden()
  await expect(warning).toBeVisible()
  await expect(matchedRow).toBeFocused()
  releaseDetailRead()
  await detailReadFinishedPromise
  await warning.getByRole("button", { name: "取消", exact: true }).click()
  await expect(warning).toBeHidden()
  expect(writes).toEqual([])

  await openImportPage(page, extensionId)
  await page
    .getByRole("button", { name: /Interface language selector|界面语言选择/ })
    .click()
  await page.getByRole("menuitemradio", { name: /English|英文/ }).click()
  await expect(
    page.getByRole("heading", { name: "API credential library", exact: true }),
  ).toBeVisible()
  const englishWarning = page.getByRole("dialog", {
    name: "Potential duplicate",
    exact: true,
  })
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton)
    .click()
  await expect(englishWarning).toBeVisible({ timeout: 30_000 })
  await page.setViewportSize({ width: 390, height: 800 })
  await captureVisualViews({
    page,
    extensionDir,
    ready: englishWarning,
    captureTarget: englishWarning.locator("[data-slot=modal-panel]"),
    id: "warning-narrow",
    useConfiguredViews: false,
  })
  await englishWarning
    .getByRole("button", { name: "View details", exact: true })
    .click()
  const englishDrawer = page.getByRole("dialog").filter({
    has: page.getByText("Read-only details from the managed gateway", {
      exact: true,
    }),
  })
  await expect(englishDrawer).toBeVisible()
  await expect(
    englishDrawer.getByText("Channel Groups", { exact: true }),
  ).toBeVisible()
  await expect(
    englishDrawer.getByText("Status code", { exact: true }),
  ).toBeVisible()
  await expect(
    englishDrawer.getByText("Model mapping", { exact: true }),
  ).toBeVisible()
  await expect(
    englishDrawer.getByRole("listitem").filter({
      hasText: /model-a\s*→\s*remote-model-a/u,
    }),
  ).toBeVisible()
  await expect(
    englishDrawer.getByRole("listitem", {
      name: "Source model model-a maps to target model remote-model-a",
      exact: true,
    }),
  ).toBeVisible()
  await expect(englishDrawer.getByText("→", { exact: true })).toBeVisible()
  await expect(
    englishDrawer.getByText("Available Models", { exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: englishDrawer,
    captureTarget: englishDrawer,
    id: "drawer-narrow",
    useConfiguredViews: false,
  })
  await page.keyboard.press("Escape")
  await englishWarning
    .getByRole("button", { name: "Continue", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Create Channel", exact: true }),
  ).toBeVisible({ timeout: 30_000 })
  expect(writes).toEqual([])

  modelMapping = "{}"
  await page.reload({ waitUntil: "domcontentloaded" })
  await openImportPage(page, extensionId)
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton)
    .click()
  await expect(englishWarning).toBeVisible({ timeout: 30_000 })
  await englishWarning
    .getByRole("button", { name: "View details", exact: true })
    .click()
  await expect(englishDrawer).toBeVisible()
  await expect(englishDrawer.getByText("101", { exact: true })).toBeVisible()
  await expect(
    englishDrawer.getByText("Model mapping", { exact: true }),
  ).toHaveCount(0)
  await expect(englishDrawer.getByText("remote-model-a")).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: englishDrawer,
    captureTarget: englishDrawer,
    id: "drawer-empty-narrow",
    useConfiguredViews: false,
  })
  await page.keyboard.press("Escape")
  await englishWarning
    .getByRole("button", { name: "Cancel", exact: true })
    .click()
  await expect(englishWarning).toBeHidden()
  await expect(
    page.getByRole("heading", { name: "Create Channel", exact: true }),
  ).toBeHidden()
  expect(writes).toEqual([])
})
