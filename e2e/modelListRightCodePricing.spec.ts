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

test("preserves RightCode channel offers and distinguishes missing from zero request prices", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  installExtensionPageGuards(page)
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const baseUrl = "https://rightcode.example.com"
  const model = "channel-choice"
  await context.route(`${baseUrl}/**`, (route) => {
    if (new URL(route.request().url()).pathname !== "/models/effective")
      return route.fulfill({ json: {} })
    return route.fulfill({
      json: {
        upstreams: [
          {
            upstream_id: 1,
            name: "Input channel",
            prefix: "/input",
            copy_with_v1: true,
            supported_protocols: ["completions"],
            models: [
              {
                model_id: 1,
                name: model,
                billing_mode: "token",
                effective_price_config: { input_price: 1, output_price: 100 },
              },
              {
                model_id: 2,
                name: "missing-call",
                billing_mode: "request",
                effective_price_config: {},
              },
              {
                model_id: 3,
                name: "free-call",
                billing_mode: "request",
                effective_price_config: { request_price: 0 },
              },
              {
                model_id: 5,
                name: "mixed-free",
                billing_mode: "request",
                effective_price_config: {},
              },
            ],
          },
          {
            upstream_id: 2,
            name: "Output channel",
            prefix: "/output",
            copy_with_v1: true,
            supported_protocols: ["completions"],
            models: [
              {
                model_id: 4,
                name: model,
                billing_mode: "token",
                effective_price_config: { input_price: 10, output_price: 1 },
              },
              {
                model_id: 6,
                name: "mixed-free",
                billing_mode: "request",
                effective_price_config: { request_price: 0 },
              },
            ],
          },
        ],
      },
    })
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "rightcode-prices",
      site_name: "RightCode fixture",
      site_type: SITE_TYPES.RIGHT_CODE,
      site_url: baseUrl,
    }),
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "rightcode-prices" },
    expectations: { totalModels: 4 },
  })
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "USD ($)" }).click()
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: model, exact: true }) })
  await card.getByRole("button", { name: /^2 routes.*Expand$/ }).click()
  await card
    .getByRole("button", { name: "View quote for Output channel" })
    .click()
  await expect(
    card.getByRole("combobox", {
      name: "Quote route: Output channel",
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    card
      .getByText("$10.00/M", { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
  await expect(
    card
      .getByText("$1.00/M", { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: card,
    id: "rightcode-channel-quote",
    beforeCapture: () =>
      page
        .getByText("Model data loaded successfully", { exact: true })
        .waitFor({ state: "hidden" }),
    views: [
      { id: "desktop", width: 1280, height: 1000, theme: "light" },
      { id: "narrow", width: 720, height: 1000, theme: "light" },
    ],
  })
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await panel
    .getByRole("combobox")
    .filter({ hasText: "All Billing Modes" })
    .click()
  await page
    .getByRole("option", { name: "Per-call billing", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: model, exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "missing-call", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "free-call", exact: true }),
  ).toBeVisible()
  await panel.getByRole("switch", { name: "Free models only" }).click()
  await expect(
    page.getByRole("heading", { name: "missing-call", exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "free-call", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "mixed-free", exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: panel,
    id: "rightcode-free-request",
  })
})
