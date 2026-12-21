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
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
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
          {
            upstream_id: 3,
            name: "Paid channel",
            prefix: "/paid",
            copy_with_v1: true,
            supported_protocols: ["completions"],
            models: [
              {
                model_id: 7,
                name: "mixed-free",
                billing_mode: "request",
                effective_price_config: { request_price: 1 },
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
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "USD ($)" }).click()
  await closeModelListEditor(page)
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: model, exact: true }) })
  await expect(card.getByText("All routes (2)")).toBeVisible()
  const controls = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  const search = controls.getByRole("textbox", { name: "Search Models" })
  await search.fill(model)
  await openModelListEditor(page, "view")
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Compare routes · keep filters/ })
    .click()
  await expect(search).toHaveValue(model)
  await expect(page).toHaveURL(/accountId=rightcode-prices/)
  await expect(card).toContainText("$8.61 / million tokens")
  await expect(
    card.getByRole("button", { name: /^Output channel/ }).first(),
  ).toHaveAttribute("aria-pressed", "true")
  await controls.getByRole("combobox", { name: "Sort By" }).click()
  await page.getByRole("option", { name: "Default Order" }).click()
  await search.clear()
  const waitForModelToastToClear = () =>
    page
      .getByText("Model data loaded successfully", { exact: true })
      .waitFor({ state: "hidden" })
  const alternative = card.getByRole("button", { name: /^Input channel/ })
  await expect(alternative).not.toContainText("$")
  const badge = card.getByRole("button", {
    name: /Compare routes.*Input channel/,
  })
  await expect(badge).toContainText("-90%~+9900%")
  await captureVisualViews({
    page,
    extensionDir,
    ready: card,
    captureTarget: card,
    id: "rightcode-channel-ledger",
    beforeCapture: waitForModelToastToClear,
    views: [
      { id: "desktop", width: 1536, height: 1000, theme: "light" },
      { id: "narrow", width: 390, height: 1200, theme: "dark" },
    ],
  })
  await badge.hover()
  const preview = page.getByRole("dialog", { name: /Input channel/ })
  await expect(preview).toContainText("Some rates rise while others fall.")
  await expect(preview).toContainText("Lowest compares Input only.")
  await expect(preview).toContainText(
    /Input.*\$1\.00\/M.*-90%.*Output.*\$100\.00\/M.*\+9900%/,
  )
  await preview.hover()
  await captureVisualViews({
    page,
    extensionDir,
    ready: preview,
    id: "rightcode-hover-preview",
    preserveHover: true,
    beforeCapture: waitForModelToastToClear,
  })
  await badge.click()
  await page.mouse.move(0, 0)
  await expect(preview).toBeVisible()
  await badge.press("Escape")
  await expect(preview).toBeHidden()
  await expect(alternative).toHaveAttribute("aria-pressed", "false")
  await card.getByRole("button", { name: /^2 routes.*Expand$/ }).click()
  const input = card.getByRole("listitem").filter({ hasText: "Input channel" })
  await expect(input.locator("dd").filter({ hasText: "-90%" })).toContainText(
    "$1.00/M",
  )
  await expect(input.locator("dd").filter({ hasText: "+9900%" })).toContainText(
    "$100.00/M",
  )
  await captureVisualViews({
    page,
    extensionDir,
    ready: card,
    captureTarget: card,
    id: "rightcode-expanded-mixed",
    views: [
      { id: "desktop", width: 1280, height: 1000, theme: "light" },
      { id: "390", width: 390, height: 1400, theme: "dark" },
    ],
  })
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
    beforeCapture: waitForModelToastToClear,
    views: [
      { id: "desktop", width: 1280, height: 1000, theme: "light" },
      { id: "narrow", width: 720, height: 1000, theme: "light" },
    ],
  })
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await openModelListEditor(page, "filters")
  await page
    .getByRole("combobox")
    .filter({ hasText: "All Billing Modes" })
    .click()
  await page
    .getByRole("option", { name: "Per-call billing", exact: true })
    .click()
  await closeModelListEditor(page)
  await expect(
    page.getByRole("heading", { name: model, exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "missing-call", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "free-call", exact: true }),
  ).toBeVisible()
  const mixed = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "mixed-free", exact: true }),
  })
  await mixed.getByRole("button", { name: /^Output channel/ }).click()
  await mixed
    .getByRole("button", { name: /Compare routes.*Paid channel/ })
    .click()
  const paid = page.getByRole("dialog", { name: /Paid channel/ })
  await expect(paid).toContainText("zero price")
  await expect(paid).not.toContainText(/Infinity|NaN|%/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: paid,
    id: "rightcode-zero-base",
  })
  await page.keyboard.press("Escape")
  await mixed.getByRole("button", { name: /^Paid channel/ }).click()
  await mixed
    .getByRole("button", { name: /Compare routes.*Output channel/ })
    .click()
  const free = page.getByRole("dialog", { name: /Output channel/ })
  await expect(free).toContainText("$0")
  await expect(free).toContainText("-100%")
  await captureVisualViews({
    page,
    extensionDir,
    ready: free,
    id: "rightcode-zero-price",
  })
  await page.keyboard.press("Escape")
  await mixed.getByRole("button", { name: /^Output channel/ }).click()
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
