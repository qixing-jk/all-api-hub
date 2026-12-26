import { OPTIONS_PAGE_PATH, POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { POPUP_TEST_IDS } from "~/entrypoints/popup/testIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  captureVisualViews,
  lightAndDarkViews,
} from "~~/e2e/utils/visualCapture"

test.beforeEach(async ({ page }) => {
  installExtensionPageGuards(page)
})

test("groups credentials by Base URL while preserving each credential entry", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "en")
  const firstBaseUrl = "https://team-gateway.example.invalid"
  const secondBaseUrl = "https://backup-gateway.example.invalid"
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "team-primary",
      name: "Team primary",
      baseUrl: firstBaseUrl,
      apiKey: "sk-team-primary",
    }),
    createStoredApiCredentialProfile({
      id: "team-fallback",
      name: "Team fallback",
      baseUrl: firstBaseUrl,
      apiKey: "sk-team-fallback",
    }),
    createStoredApiCredentialProfile({
      id: "backup-key",
      name: "Backup endpoint key",
      baseUrl: secondBaseUrl,
      apiKey: "sk-backup-key",
    }),
  ])

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const endpointNavigation = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.endpointNavigation,
  )
  await expect(endpointNavigation).toBeVisible()
  await endpointNavigation
    .getByRole("button", {
      name: "https://team-gateway.example.invalid",
      exact: true,
    })
    .click()
  await expect(page.getByText("Team primary", { exact: true })).toBeVisible()
  await expect(page.getByText("Team fallback", { exact: true })).toBeVisible()
  await expect(page.getByText(firstBaseUrl, { exact: true })).toHaveCount(1)
  await expect(
    page.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.endpointCopyBaseUrlButton,
    ),
  ).toHaveCount(1)
  await expect(
    page.getByText("Backup endpoint key", { exact: true }),
  ).toHaveCount(0)

  const credentialRows = page
    .locator("[data-slot='card-list']")
    .filter({ has: page.getByText("Team primary", { exact: true }) })
    .locator(":scope > div")
  await expect(credentialRows).toHaveCount(2)
  await expect(credentialRows.first()).toHaveCSS("border-bottom-width", "1px")
  await expect(credentialRows.first()).toHaveCSS("border-bottom-style", "solid")
  const dividerColor = await page.evaluate(() => {
    const sample = document.createElement("span")
    sample.style.color = "var(--border)"
    document.body.append(sample)
    const color = getComputedStyle(sample).color
    sample.remove()
    return color
  })
  expect(dividerColor).not.toBe("rgba(0, 0, 0, 0)")
  await expect(credentialRows.first()).toHaveCSS(
    "border-bottom-color",
    dividerColor,
  )
  await expect(credentialRows.last()).toHaveCSS("border-bottom-width", "0px")

  await captureVisualViews({
    page,
    ready: page.getByText("Team primary", { exact: true }),
    id: "endpoint-credentials-options",
    extensionDir,
    views: lightAndDarkViews(1920, 1080),
  })

  await page.getByRole("checkbox", { name: /Select Team primary/ }).check()
  await page.setViewportSize({ width: 1440, height: 720 })
  const dock = page.getByRole("group", { name: "1 credential selected" })
  await expect(dock).toBeInViewport()
  const region = page.getByRole("region", {
    name: "Credentials for " + firstBaseUrl,
  })
  await region.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect
    .poll(
      async () =>
        await credentialRows
          .last()
          .evaluate((el) => el.getBoundingClientRect().bottom),
    )
    .toBeLessThanOrEqual((await dock.boundingBox())!.y)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await endpointNavigation
    .getByRole("button", {
      name: "https://backup-gateway.example.invalid",
      exact: true,
    })
    .click()

  await expect(
    page.getByText("Backup endpoint key", { exact: true }),
  ).toBeVisible()
  await expect(page.getByText(secondBaseUrl, { exact: true })).toHaveCount(1)
  await expect(
    page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.editButton),
  ).toBeVisible()

  const selectedTeam = endpointNavigation.getByRole("button", {
    name: firstBaseUrl,
    exact: true,
  })
  await expect(selectedTeam).toContainText("1/2 selected")
  await expect(
    page.getByRole("region", { name: "Credentials for " + secondBaseUrl }),
  ).toContainText(secondBaseUrl)
  await expect(
    page.getByRole("checkbox", { name: "0/1 credentials selected" }),
  ).not.toBeChecked()
  await captureVisualViews({
    page,
    extensionDir,
    ready: selectedTeam,
    id: "batch-other-endpoint",
  })
  await page.setViewportSize({ width: 420, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
  await waitForExtensionRoot(page)
  await page.getByTestId(POPUP_TEST_IDS.apiCredentialProfilesTab).click()

  const endpointSelector = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.endpointSelector,
  )
  await expect(endpointSelector).toBeVisible()
  await endpointSelector.click()
  await page
    .getByRole("option", { name: /backup-gateway\.example\.invalid/ })
    .click()
  await expect(
    page.getByText("Backup endpoint key", { exact: true }),
  ).toBeVisible()
  await endpointSelector.click()
  await page
    .getByRole("option", { name: /team-gateway\.example\.invalid/ })
    .click()
  await expect(page.getByText("Team primary", { exact: true })).toBeVisible()
  await expect(page.getByText("Team fallback", { exact: true })).toBeVisible()
  await captureVisualViews({
    page,
    ready: page.getByText("Team primary", { exact: true }),
    id: "endpoint-credentials-popup",
    extensionDir,
    views: [
      { id: "light", width: 420, height: 1000, theme: "light" },
      { id: "dark", width: 320, height: 1100, theme: "dark" },
    ],
  })
  await page.setViewportSize({ width: 320, height: 600 })
  const allEndpoints = page.getByRole("checkbox", {
    name: "Select all endpoints",
  })
  const capturePopup = (id: string) =>
    captureVisualViews({
      page,
      ready: endpointSelector,
      beforeCapture: async () =>
        endpointSelector.evaluate((element) =>
          element.scrollIntoView({ block: "center" }),
        ),
      id,
      views: lightAndDarkViews(320, 600),
      extensionDir,
    })
  await expect(allEndpoints).not.toBeChecked()
  await capturePopup("select-popup-none")
  await page.getByText("Select all endpoints", { exact: true }).click()
  await expect(allEndpoints).toBeChecked()
  const summary = page.getByRole("button", {
    name: "3 credentials selected across 2 endpoints",
  })
  await expect(summary).toBeInViewport()
  await capturePopup("select-popup-all")
  await summary.click()
  const details = page.getByRole("dialog", {
    name: "3 credentials selected across 2 endpoints",
  })
  await expect(details.getByText(secondBaseUrl)).toBeVisible()
  await capturePopup("select-popup-details")
  await details
    .getByRole("button", { name: "Remove Backup endpoint key" })
    .click()
  await page.keyboard.press("Escape")
  await expect(allEndpoints).toBeChecked({ indeterminate: true })
  const currentEndpoint = page.getByRole("checkbox", {
    name: /credentials selected/,
  })
  await expect(currentEndpoint).toBeChecked()
  await page
    .getByRole("group", { name: "2 credentials selected" })
    .getByRole("button", { name: "Clear selection" })
    .click()
  await expect(allEndpoints).not.toBeChecked()
  await currentEndpoint.check()
  await expect(allEndpoints).toBeChecked({ indeterminate: true })
  const openBatch = page.getByRole("button", {
    name: /Batch import to .*\(2\)/,
  })
  await capturePopup("batch-popup-selection")
  await endpointSelector.click()
  const selectedOption = page.getByRole("option", {
    name: /team-gateway.*2\/2 selected/,
  })
  await expect(selectedOption).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: selectedOption,
    id: "batch-popup-endpoints",
  })
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 360, height: 600 })
  await openBatch.click()
  const batch = page
    .getByRole("dialog")
    .filter({ hasText: "Batch import to self-hosted AI gateway" })
  await expect(batch).toContainText("2 blocked")
  const switcher = batch.getByRole("combobox", { name: "Change target" })
  await expect(switcher).toBeVisible()
  const configure = batch.getByRole("button", {
    name: "Configure self-hosted AI gateway",
  })
  await expect(configure).toBeVisible()
  await expect(
    batch.getByText("Self-hosted AI gateway admin configuration is missing."),
  ).toHaveCount(1)
  await expect(
    batch.getByText("Team primary", { exact: true }),
  ).toBeInViewport()
  await expect(
    batch.getByText("Team fallback", { exact: true }),
  ).toBeInViewport()
  const close = batch.getByRole("button", { name: "Close", exact: true })
  const titleRight = await batch
    .getByText("Batch import to self-hosted AI gateway", { exact: true })
    .evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return range.getBoundingClientRect().right
    })
  expect(titleRight).toBeLessThanOrEqual((await close.boundingBox())!.x)
  const start = batch.getByRole("button", { name: "Start import" })
  await expect(start).toBeDisabled()
  await expect(
    batch.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeHidden()
  expect(
    await start.evaluate(
      (button) =>
        button.getBoundingClientRect().width ===
        button.parentElement!.getBoundingClientRect().width,
    ),
  ).toBe(true)
  await captureVisualViews({
    page,
    ready: batch,
    id: "batch-popup-unconfigured",
    views: lightAndDarkViews(360, 600),
    extensionDir,
  })
  await close.click()
  await expect(batch).toHaveCount(0)
  await expect(openBatch).toBeEnabled()
  await page.setViewportSize({ width: 320, height: 1100 })
  // Responsive layout can settle after setViewportSize resolves. Keep the
  // no-overflow requirement, but observe it through the resize update.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    )
    .toBe(true)
  await page.setViewportSize({ width: 420, height: 900 })
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    )
    .toBe(true)

  const toolbar = page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.toolbar)
    .first()
  const separators = toolbar.locator(":scope > div > span[aria-hidden='true']")
  await expect(separators).toHaveCount(3)
  const expectSeparatorRows = async () => {
    for (const separator of await separators.all()) {
      const startsRow = await separator.evaluate((element) => {
        const group = element.parentElement!.getBoundingClientRect()
        const previous =
          element.parentElement!.previousElementSibling!.getBoundingClientRect()
        return (
          Math.abs(
            group.top + group.height / 2 - (previous.top + previous.height / 2),
          ) > 1
        )
      })
      if (startsRow) await expect(separator).toBeHidden()
      else await expect(separator).toBeVisible()
    }
  }
  await expectSeparatorRows()

  // A narrow parent can wrap actions even when the viewport stays unchanged.
  await toolbar.evaluate((element) => {
    element.style.maxWidth = "160px"
  })
  await expect
    .poll(() =>
      separators.evaluateAll(
        (elements) =>
          elements.filter(
            (element) => getComputedStyle(element).visibility === "hidden",
          ).length,
      ),
    )
    .toBeGreaterThan(0)
  await expectSeparatorRows()
  await toolbar.evaluate((element) => {
    element.style.removeProperty("max-width")
  })
  await expectSeparatorRows()
  await openBatch.click()
  const settingsPagePromise = context.waitForEvent("page")
  await configure.click()
  const settings = await settingsPagePromise
  await expect(settings).toHaveURL(
    /tab=managedSite.*anchor=managed-site-selector/,
  )
  await settings.close()
})

test("keeps Chinese selection counts readable across three endpoints", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  const worker = await getServiceWorker(context)
  await seedApiCredentialProfiles(
    worker,
    ["atlas", "atlas", "boreal", "coral"].map((host, index) =>
      createStoredApiCredentialProfile({
        id: "team-" + index,
        name: "Team " + (index + 1),
        baseUrl: "https://" + host + ".example.invalid",
        apiKey: "sk-team-" + index,
      }),
    ),
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  const search = page.getByPlaceholder(/按完整密钥、密钥片段、名称、Base URL/)
  const atlas = "https://atlas.example.invalid"
  await page.getByRole("button", { name: atlas, exact: true }).click()
  const current = page.getByRole("checkbox", { name: /已选 \d\/2 条凭据/ })
  const captureSelection = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: current,
      beforeCapture: async () =>
        current.evaluate((element) =>
          element.scrollIntoView({ block: "center" }),
        ),
      views: [
        ...lightAndDarkViews(1440, 900),
        ...lightAndDarkViews(320, 600).map((view) => ({
          ...view,
          id: "compact-" + view.id,
        })),
      ],
    })
  await expect(current).not.toBeChecked()
  await captureSelection("select-none")
  await current.check()
  await expect(page.getByRole("group", { name: "已选 2 条凭据" })).toBeVisible()
  await captureSelection("select-endpoint")
  const all = page.getByRole("checkbox", { name: "跨端点全选" })
  await expect(all).toBeChecked({ indeterminate: true })
  await all.click()
  await expect(all).toBeChecked()
  const summary = page.getByRole("button", {
    name: "已选 4 条凭据 跨 3 个端点",
  })
  await expect(summary).toBeVisible()
  await captureSelection("select-library")
  await search.fill("Team 1")
  await expect(all).toHaveCount(0)
  await page.getByRole("checkbox", { name: "已选 1/1 条凭据" }).uncheck()
  await expect(
    page.getByRole("group", { name: "已选 3 条凭据 跨 3 个端点" }),
  ).toBeVisible()
  await search.clear()
  await expect(all).toBeChecked({ indeterminate: true })
  await expect(current).toBeChecked({ indeterminate: true })
  await all.click()
  await all.uncheck()
  await expect(current).not.toBeChecked()
  await search.fill("Team")
  await page.getByRole("checkbox", { name: "已选 0/4 条凭据" }).check()
  const count = summary.getByText("已选 4 条", { exact: true })
  const scope = summary.getByText("跨 3 个端点", { exact: true })
  for (const width of [1440, 380, 320]) {
    const height = width === 1440 ? 900 : 600
    await page.setViewportSize({ width, height })
    for (const part of [count, scope]) {
      await expect(part).toBeInViewport()
      expect(
        await part.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true)
    }
    await captureVisualViews({
      page,
      extensionDir,
      id: "dock-zh-" + width,
      ready: summary,
      views: lightAndDarkViews(width, height),
    })
  }
  await page.getByRole("button", { name: "更换目标", exact: true }).click()
  const gateways = page.getByRole("dialog", { name: "更换目标" })
  await expect(
    gateways.getByText("自建 AI 网关", { exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    id: "dock-zh-gateways",
    ready: gateways,
    views: lightAndDarkViews(380, 600),
  })
})
