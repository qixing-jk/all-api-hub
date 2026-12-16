import { SITE_TYPES } from "~/constants/siteType"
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

test("prices a token group that only publishes SVG authoring rates", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  test.setTimeout(60_000)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const baseUrl = "https://bananarouter.com"
  const accountId = "banana-svg-only"

  await context.route(`${baseUrl}/api/user/profile`, (route) =>
    route.fulfill({ json: { id: 1, username: "e2e-user", balance: 1 } }),
  )
  await context.route(`${baseUrl}/api/models`, (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          modelCode: "svg-only-model",
          name: "svg-only-model",
          type: "image",
          vendor: "fixture",
          adapterType: "openai",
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
            modelCode: "svg-only-model",
            code: "svg-only-model",
            name: "svg-only-model",
            pricingShape: "token",
            billingType: "per_token",
            priceSvgInputTokens: 8,
            priceSvgOutputTokens: 40,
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

  const card = page
    .locator("[data-model-row-key]")
    .filter({
      has: page.getByRole("heading", {
        name: "svg-only-model",
        exact: true,
      }),
    })
    .first()
    .locator('[data-slot="card"]')

  // A group whose only rates are SVG authoring must be priced, not reported as
  // incomplete. Both states are captured for visual sign-off.
  await expect(card).toContainText("SVG authoring input")
  await expect(card).toContainText("SVG authoring output")
  await expect(card).toContainText("¥8.00/M")
  await expect(card).toContainText("¥40.00/M")
  await expect(card).not.toContainText("Billing rules are incomplete")
  await captureVisualViews({
    page,
    ready: card,
    captureTarget: card,
    id: "bananarouter-svg-only-token-collapsed",
    extensionDir,
    views: [
      { id: "collapsed-light-wide", width: 1536, height: 900, theme: "light" },
    ],
    useConfiguredViews: false,
  })

  // Comparison mode keeps a base-only route's schedule in the details drawer;
  // browse mode renders it in the route row only when conditional rules exist.
  const sortBy = page.getByRole("combobox").filter({ hasText: "Default Order" })
  await sortBy.click()
  await page
    .getByRole("option", { name: "Price: Low to High", exact: true })
    .click()
  await card.getByRole("button", { name: "Details Expand" }).click()
  await expect(card.getByText("Base rates")).toBeVisible()
  await expect(card.getByRole("definition")).toHaveText([
    /CNY: ¥8\.0000\/M\s*≈ \$1\.1111\/M/,
    /CNY: ¥40\.0000\/M\s*≈ \$5\.5556\/M/,
  ])
  await expect(
    card.getByRole("link", { name: "View pricing source", exact: true }),
  ).toHaveCount(1)
  await captureVisualViews({
    page,
    ready: card,
    captureTarget: card,
    id: "bananarouter-svg-only-token-expanded",
    extensionDir,
    views: [
      { id: "expanded-light-wide", width: 1536, height: 1200, theme: "light" },
    ],
    useConfiguredViews: false,
  })
})
