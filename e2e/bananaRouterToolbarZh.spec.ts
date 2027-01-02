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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("shows Chinese toolbar switches with the conversion toggle on and off", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  test.setTimeout(60_000)
  installExtensionPageGuards(page)
  // The shared catalog helper asserts English navigation copy, so load the
  // catalog in English, then switch the persisted language and reload.
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const baseUrl = "https://bananarouter.com"
  const accountId = "banana-toolbar-zh"

  await context.route(`${baseUrl}/api/user/profile`, (route) =>
    route.fulfill({ json: { id: 1, username: "e2e-user", balance: 1 } }),
  )
  await context.route(`${baseUrl}/api/models`, (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          modelCode: "toolbar-token-model",
          name: "toolbar-token-model",
          type: "llm",
          vendor: "fixture",
          adapterType: "gemini",
          aliases: [],
          allowedPricingShapes: ["token"],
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
            modelCode: "toolbar-token-model",
            code: "toolbar-token-model",
            name: "toolbar-token-model",
            pricingShape: "token",
            billingType: "per_token",
            priceInputTokens: 20,
            priceOutputTokens: 120,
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
  await expect(
    page.getByRole("heading", { name: "模型列表", exact: true }),
  ).toBeVisible()

  const card = page
    .locator("[data-model-row-key]")
    .filter({
      has: page.getByRole("heading", {
        name: "toolbar-token-model",
        exact: true,
      }),
    })
    .first()
    .locator('[data-slot="card"]')
  await page.getByRole("button", { name: "视图", exact: true }).click()
  const displayOptions = page.getByRole("group", { name: "显示内容" })
  const reference = displayOptions.getByRole("switch", { name: "换算参考" })

  await expect(displayOptions.getByText("同时显示无权使用的模型")).toBeVisible()
  await expect(displayOptions.getByText("端点类型")).toBeVisible()
  const currency = displayOptions.getByRole("combobox", { name: "价格币种" })
  await expect(currency).toHaveText("原币")
  await expect(reference).toBeChecked()
  await expect(card).toContainText("≈ $")
  await captureVisualViews({
    page,
    ready: displayOptions,
    captureTarget: displayOptions,
    id: "bananarouter-toolbar-switches-zh-on",
    extensionDir,
    views: [{ id: "zh-light-wide", width: 1536, height: 700, theme: "light" }],
    useConfiguredViews: false,
  })

  await reference.uncheck()
  await expect(reference).not.toBeChecked()
  await expect(currency).toHaveText("原币")
  await expect(card).not.toContainText("≈ $")
  await captureVisualViews({
    page,
    ready: displayOptions,
    captureTarget: displayOptions,
    id: "bananarouter-toolbar-switches-zh-off",
    extensionDir,
    views: [{ id: "zh-light-wide", width: 1536, height: 700, theme: "light" }],
    useConfiguredViews: false,
  })
})
