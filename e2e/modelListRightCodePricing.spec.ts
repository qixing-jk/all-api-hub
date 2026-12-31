import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { openFavoriteSources } from "~~/e2e/fixtures/modelListFavorites"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ contextOptions: { hasTouch: true } })

test("preserves RightCode channel offers and distinguishes missing from zero request prices", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  installExtensionPageGuards(page)
  const model = "channel-choice"
  await context.route(MODEL_METADATA_URL, (route) =>
    route.fulfill({ json: { models: [{ id: model }] } }),
  )
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const baseUrl = "https://rightcode.example.com"
  const cachedModel = (id: number, input: number, output: number) => ({
    model_id: id,
    name: "cache-choice",
    billing_mode: "token",
    effective_price_config: {
      input_price: input,
      output_price: output,
      cache_read_input_price: 0,
      cache_creation_input_price: 3,
    },
  })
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
              cachedModel(8, 1, 5),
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
              cachedModel(9, 2, 2),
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
    expectations: { totalModels: 5 },
  })
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "USD ($)" }).click()
  await closeModelListEditor(page)
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: model, exact: true }) })
  await expect(card.getByText("All routes (2)")).toBeVisible()
  const inputRoute = card.getByRole("group", { name: "Input channel" })
  const outputRoute = card.getByRole("group", { name: "Output channel" })
  const legend = card.getByRole("button", { name: "Lowest rate icons" })
  await legend.focus()
  const explanation = page.getByRole("dialog", { name: "Lowest rate icons" })
  await expect(explanation).toContainText("Input")
  await expect(explanation).toContainText("Output")
  await expect(explanation).toContainText(
    "A dot (·) means there is no comparable rate.",
  )
  await legend.press("Escape")
  await expect(explanation).toBeHidden()
  const inputWinner = inputRoute.getByRole("button", { name: "Lowest · Input" })
  await inputWinner.hover()
  await expect(page.getByRole("dialog")).toContainText("$1.00/M")
  await inputWinner.click()
  await inputWinner.press("Escape")
  await expect(
    outputRoute.getByRole("button", { name: "Lowest · Output" }),
  ).toBeVisible()
  await expect(outputRoute).toContainText("Current")
  for (const width of [340, 390, 1280]) {
    await page.setViewportSize({ width, height: 1000 })
    const otherInput = outputRoute.getByRole("button", {
      name: "Input · Higher or tied",
    })
    const selection = inputRoute.getByRole("button", {
      name: "Input channel",
      exact: true,
    })
    const bounds = await inputWinner.boundingBox()
    expect(bounds!.width).toBeGreaterThanOrEqual(24)
    expect(bounds!.height).toBeGreaterThanOrEqual(24)
    expect((await otherInput.boundingBox())?.x).toBe(bounds?.x)
    const target = await selection.boundingBox()
    expect(bounds!.y >= target!.y + target!.height).toBe(width === 340)
    if (width === 340) {
      await otherInput.tap()
      await expect(page.getByRole("dialog")).toContainText("$10.00/M")
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toBeHidden()
    }
  }
  const controls = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  const search = controls.getByRole("textbox", { name: "Search Models" })
  await search.fill("cache-choice")
  const cached = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "cache-choice", exact: true }),
  })
  await page.setViewportSize({ width: 390, height: 1000 })
  const row = cached.getByRole("group", { name: "Output channel" })
  const name = row.getByRole("button", { name: "Output channel", exact: true })
  const meter = row.getByRole("button", { name: "Lowest · Output" })
  await expect(meter).toBeVisible()
  const label = (await name.boundingBox())!
  const icon = (await meter.boundingBox())!
  expect(icon.y).toBeGreaterThanOrEqual(label.y + label.height)
  expect(label.height).toBeLessThanOrEqual(20)
  expect(icon.width).toBeGreaterThanOrEqual(24)
  expect(icon.height).toBeGreaterThanOrEqual(24)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await search.fill(model)
  const routeSelector = card.getByRole("combobox", { name: /Quote route/ })
  const locked = card.getByText("Pinned", { exact: true })
  await expect(locked).toHaveCount(0)
  await card.getByRole("button", { name: /^Input channel/ }).click()
  await expect(locked).toBeVisible()
  await expect(inputWinner).toBeVisible()
  await expect(inputRoute).toContainText("Current")
  await routeSelector.click()
  await page.getByRole("option", { name: "Restore auto" }).click()
  await expect(locked).toHaveCount(0)
  await expect(routeSelector).toContainText("Output channel")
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
  const auto = card.getByText("Auto", { exact: true })
  await expect(auto).toBeVisible()
  await expect(legend).toHaveCount(0)
  await routeSelector.click()
  await expect(
    page.getByRole("option", { name: "Auto-select lowest (2)" }),
  ).toBeVisible()
  await page.getByRole("option", { name: "Input channel" }).click()
  await expect(locked).toBeVisible()
  await expect(card).toContainText("$16.31 / million tokens")
  await routeSelector.click()
  await page.getByRole("option", { name: "Restore auto" }).click()
  await expect(auto).toBeVisible()
  await expect(card).toContainText("$8.61 / million tokens")
  const mixed = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "mixed-free", exact: true }),
  })
  await search.fill("mixed-free")
  await mixed.getByRole("button", { name: /^Input channel/ }).click()
  await expect(mixed.getByText("Pinned", { exact: true })).toBeVisible()
  await mixed.getByRole("combobox", { name: /Quote route/ }).click()
  await page.getByRole("option", { name: "Restore auto" }).click()
  await expect(mixed.getByText("Auto", { exact: true })).toBeVisible()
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
  await expect(preview).not.toContainText("Lowest compares Input only.")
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
  await mixed.getByRole("button", { name: /^Output channel/ }).click()
  await expect(mixed).toContainText("Lowest per request")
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
  const freeCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "free-call", exact: true }),
  })
  await freeCard.getByRole("button", { name: "Add to favorites" }).click()
  await page.getByRole("button", { name: /Favorite models/ }).click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  await expect(
    workbench.getByRole("button", { name: "Test model" }),
  ).toBeDisabled()
  await expect(
    workbench.getByText("None of the loaded sources can test this model."),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: workbench.getByRole("region", { name: "Offers" }),
    captureTarget: workbench,
    id: "favorite-test-unavailable",
  })
  await openFavoriteSources(workbench)
  await workbench.getByRole("combobox", { name: "Select Source" }).click()
  await expect(workbench).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
  ).toHaveAttribute("aria-expanded", "true")
})
