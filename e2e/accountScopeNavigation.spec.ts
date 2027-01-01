import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS as models } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

async function horizontalBounds(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 })
  return control.evaluate((node) => {
    const { x, width } = node.getBoundingClientRect()
    return { x, width }
  })
}

async function accountBounds(page: Page, picker: Locator, active: string) {
  const views = page.getByRole("group", { name: "Account views" })
  await expect(views.getByRole("button", { pressed: true })).toHaveText(active)
  return Promise.all([
    horizontalBounds(picker),
    horizontalBounds(views.getByRole("button", { name: "Models" })),
    horizontalBounds(views.getByRole("button", { name: "Keys" })),
  ])
}

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page)
  const account = createStoredAccount({ id: "mint", site_name: "Mint API" })
  await stubNewApiSiteRoutes(context, {
    baseUrl: account.site_url,
    models: ["mint-model"],
    initialTokens: [createStubApiToken({ name: "Mint key" })],
  })
  const other = createStoredAccount({
    id: "other",
    site_name: "Other API",
    site_url: "https://other.example.com",
  })
  await stubNewApiSiteRoutes(context, {
    baseUrl: other.site_url,
    models: ["other-model"],
    initialTokens: [createStubApiToken({ name: "Other key" })],
  })
  await seedStoredAccounts(await getServiceWorker(context), [other, account])
})

test("keeps focus on the picker after recovering from a missing account", async ({
  extensionId,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=missing`,
  )
  const picker = page.getByTestId(keys.accountScopeSelect)
  await expect(picker).toHaveText("Please select account")
  await page
    .getByRole("button", { name: "Select Account", exact: true })
    .click()
  await page.getByRole("dialog").getByRole("combobox").fill("Mint")
  await page.getByRole("option", { name: "Mint API" }).click()
  await expect(picker).toHaveText("Mint API")
  await expect(picker).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(
    page.getByRole("button", { name: "Copy site URL" }),
  ).toBeFocused()
})

test("keeps the same account and picker position from models to keys and back", async ({
  extensionDir,
  extensionId,
  page,
}) => {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#models?accountId=mint`,
  )

  const source = page.getByTestId(models.sourceSelector)
  const accountPicker = page.getByTestId(keys.accountScopeSelect)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(source).toHaveText("Mint API")
    await expect(page.getByTestId(models.modelDisplay)).toContainText(
      "mint-model",
    )
    const initial = await accountBounds(page, source, "Models")
    await captureVisualViews({
      page,
      extensionDir,
      ready: source,
      id: `models-${width}`,
    })
    await page.getByTestId(models.openSelectedAccountKeysButton).click()
    await expect(accountPicker).toHaveText("Mint API")
    await expect(page.getByTestId(keys.nativeKeyRow)).toContainText("Mint key")
    const onKeys = await accountBounds(page, accountPicker, "Keys")
    await captureVisualViews({
      page,
      extensionDir,
      ready: accountPicker,
      id: `keys-${width}`,
    })
    await page.getByTestId(keys.openSelectedAccountModelsButton).click()
    await expect(source).toHaveText("Mint API")
    await expect(page.getByTestId(models.modelDisplay)).toContainText(
      "mint-model",
    )
    expect(onKeys).toEqual(initial)
    expect(await accountBounds(page, source, "Models")).toEqual(initial)
  }
})

test("keeps all accounts across views even with a single key summary filter", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=all`,
  )
  const picker = page.getByTestId(keys.accountScopeSelect)
  await expect(picker).toHaveText("All accounts")
  const filter = page.getByRole("button", {
    name: "Mint API 1 key",
    exact: true,
  })
  await filter.click()
  await expect(filter).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "Copy site URL" })).toHaveCount(
    0,
  )
  const initial = await accountBounds(page, picker, "Keys")
  await page.getByTestId(keys.openSelectedAccountModelsButton).click()
  const source = page.getByTestId(models.sourceSelector)
  await expect(source).toHaveText("All accounts")
  const results = page.getByTestId(models.modelDisplay)
  await expect(results).toContainText("mint-model")
  await expect(results).toContainText("other-model")
  expect(await accountBounds(page, source, "Models")).toEqual(initial)
  await page.getByTestId(models.openSelectedAccountKeysButton).click()
  await expect(picker).toHaveText("All accounts")
  await expect(
    page.getByRole("button", { name: "Other API 1 key", exact: true }),
  ).toBeVisible()
  expect(await accountBounds(page, picker, "Keys")).toEqual(initial)
})
