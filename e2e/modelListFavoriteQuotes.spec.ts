import type { BrowserContext, Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import {
  APIONE_ORIGIN,
  APIONE_SQUARE_PATH,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import type {
  WorkbenchPrice,
  WorkbenchSourceSnapshot,
} from "~/services/modelList/workbenchQuotes"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  MODEL_LIST_BASE_URL,
  PRICING_MODELS,
  seedModelListAccount,
  waitForModelToast,
} from "~~/e2e/fixtures/modelListAccount"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  createStubApiToken,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

parallelizeShardableSpec()

const FAVORITE_SOURCE_B_ERROR = "E2E favorite source B pricing unavailable"

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      // The production adapter logs the deliberately rejected source B request.
      message.text().startsWith("[Options][NewApiFamilyModelPricing]") &&
      message.text().includes(FAVORITE_SOURCE_B_ERROR),
    ignoreConsoleErrorPatterns: [/Failed to load resource: .*status of 403/u],
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
})

test("keeps favorite quotes independent and tests a model hidden by the catalog filter", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await context.route(MODEL_METADATA_URL, (route) =>
    route.fulfill({ json: { models: [{ id: "favorite-test" }] } }),
  )
  const groups = { default: { desc: "Default", ratio: 1 } }
  await seedModelListAccount(
    context,
    ["favorite-test", "second-model"].map((model_name) => ({
      ...atIndex(PRICING_MODELS, 0),
      model_name,
      quota_type: 1,
      model_price: 2,
      enable_groups: ["default"],
    })),
    "Model Catalog Account",
    groups,
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 2 },
  })
  const search = page.getByRole("textbox", {
    name: "Search Models",
    exact: true,
  })
  const add = page.getByRole("button", { name: "Add to favorites" })
  await search.fill("favorite-test")
  await captureVisualViews({
    page,
    extensionDir,
    ready: add,
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "catalog",
    beforeCapture: () => waitForModelToast(page),
  })
  await expect(add).toHaveCount(1)
  await add.click()
  const star = page.getByRole("button", { name: "Remove from favorites" })
  await expect(star).toHaveAttribute("aria-pressed", "true")
  await captureVisualViews({
    page,
    ready: star,
    extensionDir,
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay),
    id: "favorite-catalog-card",
  })
  await search.fill("second-model")
  await add.click()
  await expect(star).toHaveAttribute("aria-pressed", "true")
  const title = page.getByTestId(MODEL_LIST_TEST_IDS.titleActions)
  const entry = title.getByRole("button", { name: "Favorite models 2" })
  await entry.press("Enter")
  const back = title.getByRole("button", { name: "Catalog" })
  await expect(entry).toBeFocused()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton),
  ).toBeHidden()
  await page.keyboard.press("Shift+Tab")
  await expect(back).toBeFocused()
  await back.press("Space")
  await expect(back).toBeFocused()
  await expect(search).toHaveValue("second-model")
  await expect(star).toHaveAttribute("aria-pressed", "true")
  await entry.click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  await page.setViewportSize({ width: 390, height: 844 })
  const choices = workbench.getByRole("navigation").getByRole("button")
  await expect(choices).toHaveCount(2)
  for (const choice of await choices.all())
    await expect(choice).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1280, height: 720 })
  const offers = workbench.getByRole("region", { name: "Offers" })
  await expect(offers).toContainText("USD 2.0000")
  await workbench.getByRole("button", { name: "Refresh prices" }).click()
  const confirm = page.getByRole("button", {
    name: "Start comparison",
  })
  await expect(confirm).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: confirm,
    id: "favorite-confirmation",
  })
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toBeHidden()
  const refresh = async () => {
    await workbench.getByRole("button", { name: "Refresh prices" }).click()
    const response = page.waitForResponse((r) =>
      r.url().startsWith(MODEL_LIST_BASE_URL + "/api/pricing"),
    )
    await page.getByRole("button", { name: "Start comparison" }).click()
    await response
    await expect(
      workbench.getByRole("button", { name: "Refresh prices" }),
    ).toBeEnabled()
  }
  groups.default.ratio = 0.5
  await refresh()
  await expect(offers).toContainText("USD 1.0000")
  await workbench
    .getByRole("navigation")
    .getByRole("button", { name: /second-model/ })
    .click()
  groups.default.ratio = 1.5
  await refresh()
  await expect(offers).toContainText("USD 3.0000")
  await workbench
    .getByRole("navigation")
    .getByRole("button", { name: /favorite-test/ })
    .click()
  await expect(offers).toContainText("USD 1.0000")
  const worker = await getServiceWorker(context)
  await expect
    .poll(async () => {
      const raw = await getPlasmoStorageRawValue<string>(
        worker,
        MODEL_LIST_WORKBENCH_STORAGE_KEY,
      )
      return raw ? JSON.parse(raw).snapshots : []
    })
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelId: "favorite-test",
          lowestPrice: expect.objectContaining({ amount: 1 }),
        }),
        expect.objectContaining({
          modelId: "second-model",
          lowestPrice: expect.objectContaining({ amount: 3 }),
        }),
      ]),
    )
  await expect(workbench.getByText("Not updated")).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: offers,
    extensionDir,
    captureTarget: workbench,
    id: "favorite-online-refresh",
    beforeCapture: () => waitForModelToast(page),
  })
  await workbench.getByRole("button", { name: "Test model" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("favorite-test")
  await expect(dialog).not.toContainText("second-model")
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    captureTarget: dialog,
    id: "favorite-test-dialog",
  })
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()
  await page.reload()
  await expect(
    page.getByRole("heading", { name: "favorite-test" }),
  ).toBeVisible()
  await entry.click()
  await workbench
    .getByRole("navigation")
    .getByRole("button", { name: /favorite-test/ })
    .click()
  await captureVisualViews({
    page,
    ready: offers,
    extensionDir,
    captureTarget: workbench,
    id: "favorite-reopened",
    beforeCapture: () => waitForModelToast(page),
  })
  await expect(offers).toContainText("USD 1.0000")
  const reopened = await getPlasmoStorageRawValue<string>(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
  )
  expect(JSON.parse(reopened!).snapshots).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        modelId: "favorite-test",
        lowestPrice: expect.objectContaining({ amount: 1 }),
      }),
      expect.objectContaining({
        modelId: "second-model",
        lowestPrice: expect.objectContaining({ amount: 3 }),
      }),
    ]),
  )
  groups.default.ratio = 2
  await refresh()
  await expect(offers).toContainText("USD 4.0000")
  await back.click()
  groups.default.ratio = 2.5
  const loaded = page.waitForResponse((r) =>
    r.url().startsWith(MODEL_LIST_BASE_URL + "/api/pricing"),
  )
  await page.getByRole("button", { name: "Refresh Data", exact: true }).click()
  await loaded
  await entry.click()
  await expect(
    workbench.getByRole("button", { name: "Refresh prices" }),
  ).toBeEnabled()
  await captureVisualViews({
    page,
    extensionDir,
    ready: offers,
    captureTarget: workbench,
    id: "favorite-newer-catalog",
    beforeCapture: () => waitForModelToast(page),
  })
  await expect(offers).toContainText("USD 5.0000")
  await workbench.getByRole("button", { name: "More", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove from favorites" }).click()
  await expect(
    workbench.getByRole("heading", { name: "second-model" }),
  ).toBeVisible()
  await workbench.getByRole("button", { name: "More", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove from favorites" }).click()
  await expect(workbench.getByText("No favorite models yet")).toBeVisible()
  await expect(
    workbench.getByRole("button", { name: "Browse model catalog" }),
  ).toBeEnabled()
  await expect(
    title.getByRole("button", { name: "Favorite models 0" }),
  ).toHaveAttribute("aria-pressed", "true")
  await expect(
    page.getByRole("button", { name: "Catalog", exact: true }),
  ).toHaveCount(1)
  await captureVisualViews({
    page,
    extensionDir,
    ready: workbench.getByText("No favorite models yet"),
    captureTarget: workbench,
    id: "favorite-empty",
  })
})

/** Shared controls for confirmed refreshes, navigation and captures. */
function favoriteQuoteControls(page: Page, extensionDir: string) {
  const entry = page.getByRole("button", { name: /Favorite models/ })
  const back = page.getByRole("button", { name: "Catalog", exact: true })
  const workbench = page.getByRole("region", { name: "Favorite models" })
  const offers = workbench.getByRole("region", { name: "Offers" })
  const capture = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: offers,
      captureTarget: workbench,
      id,
      beforeCapture: () => waitForModelToast(page),
    })
  const refresh = async () => {
    const button = workbench.getByRole("button", { name: "Refresh prices" })
    await button.click()
    await page.getByRole("button", { name: "Start comparison" }).click()
    await expect(button).toBeEnabled()
  }
  const refreshCatalog = async (baseUrl: string) => {
    const loaded = page.waitForResponse((r) =>
      r.url().startsWith(baseUrl + "/api/pricing"),
    )
    const button = page.getByRole("button", {
      name: "Refresh Data",
      exact: true,
    })
    await button.click()
    await loaded
    await expect(button).toBeEnabled()
  }
  return { entry, back, workbench, offers, capture, refresh, refreshCatalog }
}

test("recovers hidden favorite quotes only from a newer catalog", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const model = "hidden-model"
  const row = {
    ...atIndex(PRICING_MODELS, 0),
    model_name: model,
    quota_type: 1,
    model_price: 1,
    enable_groups: ["default"],
  }
  await seedModelListAccount(context, [
    row,
    { ...row, model_name: "other-model" },
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 2 },
  })
  const { entry, back, workbench, offers, capture, refresh, refreshCatalog } =
    favoriteQuoteControls(page, extensionDir)
  const search = page.getByRole("textbox", {
    name: "Search Models",
    exact: true,
  })
  await search.fill("other-model")
  await expect(page.getByRole("heading", { name: model })).toBeHidden()
  await entry.click()
  await page.getByRole("button", { name: "Add model manually" }).click()
  const dialog = page.getByRole("dialog")
  await dialog
    .getByRole("textbox", { name: "Model ID", exact: true })
    .fill(model)
  await dialog.getByRole("button", { name: /Add to favorites/ }).click()
  const pricing = MODEL_LIST_BASE_URL + "/api/pricing*"
  const fail = async () => {
    await context.route(pricing, (route) =>
      route.fulfill({ json: { success: false, message: "Unavailable" } }),
    )
    await refresh()
    await expect(offers).toContainText("Last refresh did not update")
    await context.unroute(pricing)
  }
  await fail()
  await back.click()
  await search.clear()
  await expect(page.getByRole("heading", { name: model })).toBeVisible()
  await entry.click()
  await capture("favorite-clear-search")
  await expect(offers).toContainText("Last refresh did not update")
  await expect(
    workbench.getByText("Comparable sources").locator(".."),
  ).toHaveText("Comparable sources0")
  await fail()
  await back.click()
  await search.fill("other-model")
  row.model_price = 5
  await refreshCatalog(MODEL_LIST_BASE_URL)
  await expect(search).toHaveValue("other-model")
  await entry.click()
  await capture("favorite-hidden-recovery")
  await expect(offers).toContainText("USD 5.0000")
  await expect(offers).not.toContainText("Last refresh did not update")
  await expect(
    workbench.getByText("Comparable sources").locator(".."),
  ).toHaveText("Comparable sources1")
  const worker = await getServiceWorker(context)
  await expect
    .poll(async () => {
      const raw = await getPlasmoStorageRawValue<string>(
        worker,
        MODEL_LIST_WORKBENCH_STORAGE_KEY,
      )
      return JSON.parse(raw!).snapshots[0]
    })
    .toMatchObject({ lowestPrice: { amount: 5 }, sources: [{ stale: false }] })
})

const ALIAS_ORDER = {
  TokenFirst: "token-first",
  CallFirst: "call-first",
} as const

/** Open the same two-account comparison through the catalog star. */
async function openFavoriteQuotes(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  extensionDir: string,
  aliasOrder?: (typeof ALIAS_ORDER)[keyof typeof ALIAS_ORDER],
  restricted = false,
) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  const accounts = (restricted ? ["a", "b", "c"] : ["a", "b"]).map((id) =>
    createStoredAccount({
      id,
      site_name: "Source " + id.toUpperCase(),
      site_url: "https://" + id + ".example.com",
    }),
  )
  await seedStoredAccounts(worker, accounts)
  const model = aliasOrder ? "gpt-4o-mini" : "workload-model"
  for (const account of accounts) {
    const token = {
      ...atIndex(PRICING_MODELS, 0),
      model_name: model,
      model_ratio: account.id === "a" ? 0.6 : 0.5,
      completion_ratio: account.id === "a" ? 2.5 : 10,
      enable_groups: ["default"],
    }
    let pricingModels: ModelPricing[] = [token]
    if (account.id === "c") {
      pricingModels = [
        {
          ...token,
          model_ratio: 0.02,
          availability: { available: false, reason: "plan_restricted" },
        },
      ]
    } else if (aliasOrder) {
      const call = { ...token, quota_type: 1, model_price: 4 }
      const alias = {
        ...call,
        model_name: "openai/gpt-4o-mini",
        model_price: 1,
      }
      pricingModels = account.id === "a" ? [call] : [token, alias]
      if (aliasOrder === ALIAS_ORDER.CallFirst) pricingModels.reverse()
    }
    await stubNewApiSiteRoutes(context, {
      initialTokens: [createStubApiToken()],
      baseUrl: account.site_url,
      models: pricingModels.map((row) => row.model_name),
      groups: { default: { desc: "Default", ratio: 1 } },
      pricingModels,
    })
  }
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "a" },
    expectations: { sourceLabel: "Source A", totalModels: 1 },
  })
  const chooseUseCase = async (name: string) => {
    await openModelListEditor(page, "scenario")
    await page.getByRole("combobox", { name: "Use case" }).click()
    await page.getByRole("option", { name, exact: true }).click()
    await closeModelListEditor(page)
  }
  const chooseSource = async (name: RegExp) => {
    await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
    await page.getByRole("option", { name }).click()
    await expect(
      page.getByRole("heading", { name: model }).first(),
    ).toBeVisible()
  }
  await chooseSource(/All accounts/)
  await page.getByRole("combobox", { name: "Sort By" }).click()
  await page.getByRole("option", { name: "Price: Low to High" }).click()
  if (!aliasOrder && !restricted) await chooseUseCase("Code completion")
  await page.getByRole("button", { name: "Add to favorites" }).first().click()
  const controls = favoriteQuoteControls(page, extensionDir)
  const { entry, workbench } = controls
  const minimum = workbench
    .getByText("Lowest price", { exact: true })
    .locator("..")
  const count = workbench.getByText("Comparable sources").locator("..")
  await entry.click()
  const snapshot = async () => {
    const raw = await getPlasmoStorageRawValue<string>(
      worker,
      MODEL_LIST_WORKBENCH_STORAGE_KEY,
    )
    return JSON.parse(raw!).snapshots[0]
  }
  return { ...controls, minimum, count, chooseUseCase, chooseSource, snapshot }
}

/** Respond to inference locally and retain only the requested host, path and model. */
async function recordFavoriteRequests(context: BrowserContext) {
  const pricing: string[] = []
  const calls: string[] = []
  await context.route("https://*.example.com/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === "/api/pricing") pricing.push(url.hostname)
    if (request.method() === "POST" && url.pathname.startsWith("/v1/")) {
      const { model } = request.postDataJSON() as { model: string }
      calls.push(`${url.hostname}${url.pathname} ${model}`)
      const chunk = {
        id: "favorite",
        object: "chat.completion.chunk",
        model,
        created: 0,
      }
      await route.fulfill({
        contentType: "text/event-stream",
        body:
          [
            {
              index: 0,
              delta: { role: "assistant", content: "OK" },
              finish_reason: null,
            },
            { index: 0, delta: {}, finish_reason: "stop" },
          ]
            .map(
              (choice) =>
                `data: ${JSON.stringify({ ...chunk, choices: [choice] })}\n\n`,
            )
            .join("") + "data: [DONE]\n\n",
      })
      return
    }
    await route.fallback()
  })
  return { pricing, calls }
}

test("runs only the selected favorite aliases after refreshing account quotes", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const { workbench, refresh, offers, snapshot } = await openFavoriteQuotes(
    context,
    page,
    extensionId,
    extensionDir,
    ALIAS_ORDER.TokenFirst,
  )
  await expect(offers.getByText("Source B")).toBeVisible()
  const { pricing, calls } = await recordFavoriteRequests(context)
  const dialog = page.getByRole("dialog")
  const openTargets = async (id: string) => {
    await workbench.getByRole("button", { name: "Test model" }).click()
    const selected = dialog.getByRole("checkbox", {
      name: /^Select model /,
      checked: true,
    })
    await expect(selected.first()).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: dialog,
      captureTarget: dialog,
      id,
      beforeCapture: () => waitForModelToast(page),
    })
    return selected
  }
  await expect(await openTargets("favorite-targets-before")).toHaveCount(3)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(pricing).toEqual([])
  await refresh()
  const selected = await openTargets("favorite-targets-after")
  const priceTime = (await snapshot()).capturedAt
  expect(pricing.sort()).toEqual(["a.example.com", "b.example.com"])
  expect(calls).toEqual([])
  await expect(selected).toHaveCount(3)
  await dialog.getByRole("button", { name: "Start batch test" }).click()
  const rerun = dialog.getByRole("button", { name: "Run batch again" })
  await expect(rerun).toBeVisible()
  expect(calls.sort()).toEqual([
    "a.example.com/v1/chat/completions gpt-4o-mini",
    "b.example.com/v1/chat/completions gpt-4o-mini",
    "b.example.com/v1/chat/completions openai/gpt-4o-mini",
  ])
  await expect
    .poll(snapshot)
    .toMatchObject({ capturedAt: priceTime, testSummary: "3 passed, 0 failed" })
  await captureVisualViews({
    page,
    extensionDir,
    ready: rerun,
    captureTarget: dialog,
    id: "favorite-targets-completed",
  })
  calls.length = 0
  await dialog
    .getByRole("checkbox", { name: "Select model openai/gpt-4o-mini" })
    .click()
  await rerun.click()
  await expect(dialog).toContainText(
    "Test complete · 2 passed · 0 failed · 0 skipped",
  )
  await expect(
    dialog.getByText(
      "This model was not selected, so it was skipped in this batch run.",
    ),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: rerun,
    captureTarget: dialog,
    id: "favorite-targets-skipped",
  })
  expect(calls.sort()).toEqual([
    "a.example.com/v1/chat/completions gpt-4o-mini",
    "b.example.com/v1/chat/completions gpt-4o-mini",
  ])
  await expect
    .poll(snapshot)
    .toMatchObject({ capturedAt: priceTime, testSummary: "2 passed, 0 failed" })
})

for (const order of Object.values(ALIAS_ORDER)) {
  test(`compares favorite aliases within the first complete billing unit (${order})`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const { minimum, count, offers, refresh, capture, workbench, snapshot } =
      await openFavoriteQuotes(context, page, extensionId, extensionDir, order)
    const check = async () => {
      await expect(offers.getByRole("listitem")).toHaveCount(2)
      await expect(minimum).toContainText("USD 1.0000 / call")
      await expect(count).toHaveText("Comparable sources2")
      await expect(workbench.getByRole("navigation")).toContainText(
        "USD 1.0000",
      )
      await expect(
        offers.getByText("Lowest", { exact: true }).locator(".."),
      ).toContainText("Source B")
      await expect.poll(snapshot).toMatchObject({
        lowestPrice: { amount: 1 },
        sources: [{ price: { amount: 4 } }, { price: { amount: 1 } }],
      })
    }
    await expect(offers.getByText("Source B")).toBeVisible()
    if (order === ALIAS_ORDER.TokenFirst) await capture("favorite-mixed-alias")
    await check()
    const initial = await snapshot()
    await refresh()
    await expect
      .poll(async () => (await snapshot()).capturedAt)
      .toBeGreaterThan(initial.capturedAt)
    await check()
  })
}

test("excludes a plan-restricted source from favorite minima before and after refresh", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const { minimum, count, offers, capture, refresh, snapshot } =
    await openFavoriteQuotes(
      context,
      page,
      extensionId,
      extensionDir,
      undefined,
      true,
    )
  for (const stage of ["catalog", "refresh"]) {
    if (stage === "refresh") await refresh()
    await expect(offers).toContainText("Source C")
    await capture("favorite-restricted-" + stage)
    await expect(count).toHaveText("Comparable sources2")
    await expect(minimum).toContainText("USD 1.4783")
    await expect
      .soft(offers.getByText("Source C").locator(".."))
      .toContainText("Your current plan does not support this model")
    await expect
      .poll(snapshot)
      .toMatchObject({ lowestPrice: { amount: expect.closeTo(1.47828, 6) } })
  }
})

for (const partial of [false, true]) {
  test(`reprices favorite refresh results after switching use case (${partial ? "partial" : "all"})`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const {
      minimum,
      count,
      offers,
      refresh,
      capture,
      workbench,
      entry,
      back,
      chooseUseCase,
      snapshot,
    } = await openFavoriteQuotes(context, page, extensionId, extensionDir)
    await expect(minimum).toContainText("USD 1.1206")
    await expect(count).toHaveText("Comparable sources2")
    if (partial) {
      await context.route("https://b.example.com/api/pricing*", (route) =>
        route.fulfill({
          json: { success: false, message: FAVORITE_SOURCE_B_ERROR },
        }),
      )
    }
    await refresh()
    await expect(count).toHaveText(
      partial ? "Comparable sources1" : "Comparable sources2",
    )
    const manual = await snapshot()
    await back.click()
    await chooseUseCase("General chat")
    await entry.click()
    await expect(offers.getByText("Source A")).toBeVisible()
    await capture(partial ? "favorite-refresh-partial" : "favorite-refresh-all")
    await expect(minimum).toContainText("USD 1.4783")
    await expect(workbench.getByRole("navigation")).toContainText("USD 1.4783")
    await expect(count).toHaveText(
      partial ? "Comparable sources1" : "Comparable sources2",
    )
    await expect(
      offers.getByText("Lowest", { exact: true }).locator(".."),
    ).toContainText("Source A")
    await expect(offers).toContainText(partial ? "USD 1.1206" : "USD 2.3914")
    if (partial)
      await expect(workbench).toContainText("Some quotes could not be updated")
    await expect.poll(snapshot).toMatchObject({
      capturedAt: manual.capturedAt,
      lowestPrice: { amount: expect.closeTo(1.47828, 6) },
      sources: [
        { name: "Source A", stale: false, catalogUpdatedAt: manual.capturedAt },
        {
          name: "Source B",
          stale: partial,
          catalogUpdatedAt: manual.capturedAt,
          price: { amount: expect.closeTo(partial ? 1.1206 : 2.3914, 6) },
        },
      ],
    })
  })
}

test("ranks favorite quotes only for the current use case", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const {
    minimum,
    count,
    back,
    chooseSource,
    chooseUseCase,
    refreshCatalog,
    entry,
    offers,
    capture,
    workbench,
  } = await openFavoriteQuotes(context, page, extensionId, extensionDir)
  await expect(minimum).toContainText("USD 1.1206")
  await expect(count).toContainText("2")
  await back.click()
  await chooseSource(/Source A/)
  await chooseUseCase("General chat")
  await refreshCatalog("https://a.example.com")
  await entry.click()
  await expect(offers).toContainText("USD 1.4783")
  await expect(offers).toContainText("USD 1.1206")
  await capture("favorite-use-case")
  await expect(minimum).toContainText("USD 1.4783")
  await expect(count).toContainText("1")
  await expect(
    offers.getByText("Lowest", { exact: true }).locator(".."),
  ).toContainText("Source A")
  await expect(offers.getByText("Source B").locator("..")).toContainText(
    "Not updated",
  )
  await expect(workbench.getByRole("navigation")).toContainText("USD 1.4783")
  await back.click()
  await chooseSource(/All accounts/)
  await entry.click()
  await expect(offers).toContainText("USD 2.3914")
  await expect(count).toContainText("2")
  await expect(minimum).toContainText("USD 1.4783")
  await capture("favorite-use-case-recovered")
})

test("keeps the cheapest favorite alias across refresh and reopen", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(
    context,
    ["gpt-4o-mini", "openai/gpt-4o-mini"].map((model_name, index) => ({
      ...atIndex(PRICING_MODELS, 0),
      model_name,
      quota_type: 1,
      model_price: index ? 4 : 1,
      enable_groups: ["default"],
    })),
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { totalModels: 2 },
  })
  await page.getByRole("button", { name: "Add to favorites" }).first().click()
  const { entry, workbench, offers, capture, refresh } = favoriteQuoteControls(
    page,
    extensionDir,
  )
  await entry.click()
  const minimum = workbench
    .getByText("Lowest price", { exact: true })
    .locator("..")
  await expect(offers.getByRole("listitem")).toHaveCount(1)
  await capture("favorite-alias")
  await expect(minimum).toContainText("USD 1.0000")
  await refresh()
  await expect(offers.getByRole("listitem")).toHaveCount(1)
  await expect(minimum).toContainText("USD 1.0000")
  const worker = await getServiceWorker(context)
  await expect
    .poll(async () => {
      const raw = await getPlasmoStorageRawValue<string>(
        worker,
        MODEL_LIST_WORKBENCH_STORAGE_KEY,
      )
      return JSON.parse(raw!).snapshots[0]
    })
    .toMatchObject({
      lowestPrice: { amount: 1 },
      sources: [{ price: { amount: 1 } }],
    })
  await page.reload()
  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)).toBeVisible()
  await entry.click()
  await expect(minimum).toContainText("USD 1.0000")
  await expect(offers.getByRole("listitem")).toHaveCount(1)
})

test("clears the first favorite refresh warning when a public catalog recovers", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const model = "workload-model"
  const worker = await getServiceWorker(context)
  const account = createStoredAccount({
    id: "a",
    site_name: "Source A",
    site_url: "https://a.example.com",
  })
  await seedStoredAccounts(worker, [
    account,
    createStoredAccount({
      id: "shared-catalog",
      site_name: "Requesty",
      site_type: "requesty",
      site_url: "https://app.requesty.ai",
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: account.site_url,
    models: [model],
    groups: { default: { desc: "Default", ratio: 1 } },
    pricingModels: [
      {
        ...atIndex(PRICING_MODELS, 0),
        model_name: model,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
    ],
  })
  let available = false
  await context.route("https://router.requesty.ai/v1/models", (route) =>
    route.fulfill({
      json: available
        ? {
            data: [
              { id: model, input_price: 0.000001, output_price: 0.000001 },
            ],
          }
        : { error: "Catalog unavailable" },
    }),
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "a" },
    expectations: { sourceLabel: "Source A", totalModels: 1 },
  })
  await page.getByRole("button", { name: "Add to favorites" }).click()
  const { entry, back, workbench, offers, capture, refresh } =
    favoriteQuoteControls(page, extensionDir)
  const count = workbench.getByText("Comparable sources").locator("..")
  const minimum = workbench
    .getByText("Lowest price", { exact: true })
    .locator("..")
  await entry.click()
  await refresh()
  await expect(offers).toContainText("Some quotes could not be updated")
  await expect(count).toHaveText("Comparable sources1")
  await expect(minimum).toContainText("USD 2.0000")
  await capture("favorite-public-failed")
  available = true
  await back.click()
  await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: /Requesty/ }).click()
  await expect(page.getByRole("heading", { name: model })).toBeVisible()
  await entry.click()
  await expect(offers).toContainText("Requesty")
  await capture("favorite-public-recovered")
  await expect(count).toHaveText("Comparable sources2")
  await expect(minimum).toContainText("USD 1.0000")
  await expect(offers).not.toContainText("Some quotes could not be updated")
})

test("ignores an older catalog after the first favorite refresh fails for that source", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const model = "first-refresh"
  const worker = await getServiceWorker(context)
  const accounts = ["a", "b"].map((id) =>
    createStoredAccount({
      id,
      site_name: "Source " + id.toUpperCase(),
      site_url: "https://" + id + ".example.com",
    }),
  )
  await seedStoredAccounts(worker, accounts)
  for (const account of accounts) {
    await stubNewApiSiteRoutes(context, {
      baseUrl: account.site_url,
      models: [model],
      groups: { default: { desc: "Default", ratio: 1 } },
      pricingModels: [
        {
          ...atIndex(PRICING_MODELS, 0),
          model_name: model,
          quota_type: 1,
          model_price: account.id === "a" ? 1 : 2,
          enable_groups: ["default"],
        },
      ],
    })
  }
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "a" },
    expectations: { sourceLabel: "Source A", totalModels: 1 },
  })
  const choose = async (name: RegExp) => {
    await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
    await page.getByRole("option", { name }).click()
    await expect(page.getByRole("heading", { name: model })).toBeVisible()
  }
  await choose(/Source B/)
  await page.getByRole("button", { name: "Add to favorites" }).click()
  const { entry, back, workbench, offers, capture, refresh, refreshCatalog } =
    favoriteQuoteControls(page, extensionDir)
  await entry.click()
  await expect(offers).toContainText("USD 2.0000")
  await expect(offers).not.toContainText("Source A")
  const url = "https://a.example.com/api/pricing*"
  let failures = 0
  await context.route(url, (route) => {
    failures++
    return route.fulfill({
      json: { success: false, message: FAVORITE_SOURCE_B_ERROR },
    })
  })
  await refresh()
  expect(failures).toBe(1)
  await context.unroute(url)
  await back.click()
  await choose(/Source A/)
  await entry.click()
  await capture("favorite-first-partial")
  const count = workbench.getByText("Comparable sources").locator("..")
  const minimum = workbench
    .getByText("Lowest price", { exact: true })
    .locator("..")
  await expect(count).toHaveText("Comparable sources1")
  await expect(minimum).toContainText("USD 2.0000")
  await expect(offers).toContainText("Some quotes could not be updated")
  await expect(offers).toContainText("Source A · Refresh failed · No quote")
  await expect(offers).not.toContainText("USD 1.0000")
  await back.click()
  await refreshCatalog("https://a.example.com")
  await entry.click()
  await expect(count).toHaveText("Comparable sources2")
  await expect(minimum).toContainText("USD 1.0000")
  await expect(offers).not.toContainText("Some quotes could not be updated")
  await capture("favorite-first-recovered")
})

test("keeps the newer favorite groups after switching catalogs and reopening", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const model = "group-switch"
  const worker = await getServiceWorker(context)
  const accounts = ["a", "b"].map((id) =>
    createStoredAccount({
      id,
      site_name: "Source " + id.toUpperCase(),
      site_url: "https://" + id + ".example.com",
    }),
  )
  await seedStoredAccounts(worker, accounts)
  const stub = (id: string, group: string, amount: number) =>
    stubNewApiSiteRoutes(context, {
      baseUrl: "https://" + id + ".example.com",
      models: [model],
      groups: { [group]: { desc: group, ratio: 1 } },
      pricingModels: [
        {
          ...atIndex(PRICING_MODELS, 0),
          model_name: model,
          quota_type: 1,
          model_price: amount,
          enable_groups: [group],
        },
      ],
    })
  await stub("a", "old", 4)
  await stub("b", "default", 6)
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "a" },
    expectations: { sourceLabel: "Source A", totalModels: 1 },
  })
  await page.getByRole("button", { name: "Add to favorites" }).first().click()
  const { entry, back, workbench, offers, capture, refresh, refreshCatalog } =
    favoriteQuoteControls(page, extensionDir)
  await entry.click()
  await refresh()
  await expect(offers).toContainText("USD 6.0000")
  await expect(offers).toContainText("USD 4.0000")
  await back.click()
  await stub("a", "new", 5)
  await refreshCatalog("https://a.example.com")
  await entry.click()
  await capture("favorite-replaced-group")
  await expect(offers).toContainText("USD 5.0000")
  await expect(offers).not.toContainText("USD 4.0000")
  await back.click()
  await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: /Source B/ }).click()
  await expect(page.getByRole("heading", { name: model })).toBeVisible()
  await entry.click()
  await capture("favorite-switch-source")
  await expect(offers).toContainText("USD 5.0000")
  await expect(offers).toContainText("USD 6.0000")
  await expect(offers).not.toContainText("USD 4.0000")
  await expect(
    workbench.getByText("Lowest price", { exact: true }).locator(".."),
  ).toContainText("USD 5.0000")
  await page.reload()
  await expect(page.getByRole("heading", { name: model })).toBeVisible()
  await entry.click()
  await capture("favorite-group-reopened")
  await expect(offers).toContainText("USD 5.0000")
  await expect(offers).not.toContainText("USD 4.0000")
  const raw = await getPlasmoStorageRawValue<string>(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
  )
  const [snapshot] = JSON.parse(raw!).snapshots
  expect(snapshot.lowestPrice.amount).toBe(5)
  expect(snapshot.sources).toHaveLength(2)
  expect(snapshot.sources).toContainEqual(
    expect.objectContaining({ accountId: "a", group: "new" }),
  )
})

test("excludes a disabled favorite source when another source fails to refresh", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const model = "favorite-refresh"
  const worker = await getServiceWorker(context)
  const accounts = ["a", "b", "c"].map((id) =>
    createStoredAccount({
      id,
      site_name: "Source " + id.toUpperCase(),
      site_url: "https://" + id + ".example.com",
      disabled: id === "c",
    }),
  )
  await seedStoredAccounts(worker, accounts)
  await context.route(MODEL_METADATA_URL, (route) =>
    route.fulfill({ json: { models: [{ id: model }] } }),
  )
  const stubPrice = (baseUrl: string, amount: number) =>
    stubNewApiSiteRoutes(context, {
      baseUrl,
      models: [model],
      groups: { default: { desc: "Default", ratio: 1 } },
      pricingModels: [
        {
          ...atIndex(PRICING_MODELS, 0),
          model_name: model,
          quota_type: 1,
          model_price: amount,
          enable_groups: ["default"],
        },
      ],
    })
  await stubPrice("https://a.example.com", 0.5)
  const attempted = new Set<string>()
  await context.route(/^https:\/\/[bc]\.example\.com\//, (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === "/api/pricing") attempted.add(url.hostname)
    return route.fulfill({
      json: { success: false, message: FAVORITE_SOURCE_B_ERROR },
    })
  })
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_PREFERENCES_STORAGE_KEY,
    { favoriteModelIds: [model] },
    { lock: STORAGE_LOCKS.MODEL_LIST_PREFERENCES },
  )
  const price = (amount: number) => ({
    amount,
    currency: "USD",
    unit: "request",
  })
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
    {
      schemaVersion: 1,
      favorites: [{ id: model, name: model }],
      snapshots: [
        {
          modelId: model,
          capturedAt: 100,
          lowestPrice: price(0.1),
          sources: accounts.map((account) => ({
            id: account.id + ":default",
            accountId: account.id,
            name: account.site_name,
            group: "default",
            stale: false,
            price: price(account.disabled ? 0.1 : 1),
          })),
        },
      ],
    },
    { lock: STORAGE_LOCKS.MODEL_LIST_WORKBENCH },
  )
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "a" },
    expectations: { sourceLabel: "Source A", totalModels: 1 },
  })
  await page.getByRole("button", { name: /Favorite models/ }).click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  const refresh = async () => {
    await workbench.getByRole("button", { name: "Refresh prices" }).click()
    await page.getByRole("button", { name: "Start comparison" }).click()
  }
  await refresh()
  await expect(
    workbench.getByText(/Some quotes could not be updated/),
  ).toBeVisible()
  expect([...attempted]).toEqual(["b.example.com"])
  await expect(
    workbench.getByText("Comparable sources").locator(".."),
  ).toHaveText("Comparable sources1")
  await expect(
    workbench.getByText("Lowest price", { exact: true }).locator(".."),
  ).toContainText("USD 0.5000 / call")
  const offers = workbench.getByRole("region", { name: "Offers" })
  await expect(offers.getByText(/Source B/).locator("..")).toContainText(
    "Refresh failed",
  )
  await expect(offers.getByText(/Source C/).locator("..")).toContainText(
    "Skipped this refresh",
  )
  await captureVisualViews({
    page,
    extensionDir,
    ready: offers,
    captureTarget: workbench,
    id: "favorite-disabled-source",
    beforeCapture: () => waitForModelToast(page),
  })
  await page.reload()
  await expect(page.getByRole("heading", { name: model })).toBeVisible()
  await page.getByRole("button", { name: /Favorite models/ }).click()
  await captureVisualViews({
    page,
    extensionDir,
    ready: offers,
    captureTarget: workbench,
    id: "favorite-reopened-failure",
    beforeCapture: () => waitForModelToast(page),
  })
  await expect(offers).toContainText("Some quotes could not be updated")
  await expect(offers).toContainText("Refresh failed")
  await stubPrice("https://b.example.com", 0.25)
  await refresh()
  await expect(
    workbench.getByText("Comparable sources").locator(".."),
  ).toHaveText("Comparable sources2")
  await expect(
    workbench.getByText("Lowest price", { exact: true }).locator(".."),
  ).toContainText("USD 0.2500 / call")
  await expect(
    offers.getByText(/Refresh failed|Some quotes could not be updated/),
  ).toHaveCount(0)
  await expect(offers.getByText(/Source C/).locator("..")).toContainText(
    "Skipped this refresh",
  )
  expect([...attempted]).toEqual(["b.example.com"])
  await captureVisualViews({
    page,
    extensionDir,
    ready: offers,
    captureTarget: workbench,
    id: "favorite-source-recovered",
  })
})

test("keeps profile-only favorites pickable and testable after refreshing account quotes", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  const baseUrl = "https://favorite-profile.example.com"
  await seedApiCredentialProfiles(worker, [
    createStoredApiCredentialProfile({
      id: "account-switch",
      name: "Favorite profile",
      baseUrl,
    }),
  ])
  await context.route(baseUrl + "/v1/models", (route) =>
    route.fulfill({
      json: { data: [{ id: "profile-only" }, { id: "shared-model" }] },
    }),
  )
  await seedModelListAccount(context, [
    {
      ...atIndex(PRICING_MODELS, 0),
      model_name: "shared-model",
      quota_type: 1,
      model_price: 4,
      enable_groups: ["default"],
    },
  ])
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "model-list-account" },
    expectations: { sourceLabel: "Model Catalog Account", totalModels: 1 },
  })
  await page.getByRole("button", { name: "Add to favorites" }).first().click()
  const { entry, back, workbench, refresh, capture } = favoriteQuoteControls(
    page,
    extensionDir,
  )
  await entry.click()
  await refresh()
  await back.click()
  await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: /Favorite profile/ }).click()
  await expect(
    page.getByRole("heading", { name: "profile-only" }),
  ).toBeVisible()
  await entry.click()
  const { pricing, calls } = await recordFavoriteRequests(context)
  const requested = page.waitForResponse((r) =>
    r.url().startsWith(MODEL_LIST_BASE_URL + "/api/pricing"),
  )
  await refresh()
  await requested
  await capture("favorite-shared-profile")
  await expect(
    workbench.getByText("Lowest price", { exact: true }).locator(".."),
  ).toContainText("USD 4.0000")
  await expect(
    workbench.getByText("Comparable sources").locator(".."),
  ).toHaveText("Comparable sources1")
  await workbench.getByRole("button", { name: "Test model" }).click()
  const sharedDialog = page.getByRole("dialog", { name: "Dialog" })
  await expect(sharedDialog).toContainText("shared-model")
  await expect(sharedDialog).toContainText("Favorite profile")
  await expect(sharedDialog).not.toContainText("Model Catalog Account")
  await captureVisualViews({
    page,
    extensionDir,
    ready: sharedDialog,
    captureTarget: sharedDialog,
    id: "favorite-shared-test",
  })
  expect(pricing).toEqual([new URL(MODEL_LIST_BASE_URL).hostname])
  expect(calls).toEqual([])
  await sharedDialog.getByRole("button", { name: "Start batch test" }).click()
  await expect(
    sharedDialog.getByRole("button", { name: "Run batch again" }),
  ).toBeVisible()
  await expect(sharedDialog).toContainText(
    "Test complete · 1 passed · 0 failed · 0 skipped",
  )
  expect(calls).toEqual([
    "favorite-profile.example.com/v1/chat/completions shared-model",
  ])
  await page.keyboard.press("Escape")
  await expect(sharedDialog).toBeHidden()
  await page.getByRole("button", { name: "Add model manually" }).click()
  const dialog = page.getByRole("dialog")
  const tab = dialog.getByRole("tab", { name: "Choose from Model List" })
  await tab.click()
  await captureVisualViews({
    page,
    extensionDir,
    ready: tab,
    captureTarget: dialog,
    id: "favorite-profile-picker",
    beforeCapture: () => waitForModelToast(page),
  })
  await expect(
    dialog.getByRole("checkbox", { name: /profile-only/ }),
  ).toBeVisible()
  await dialog.getByRole("checkbox", { name: /profile-only/ }).click()
  await dialog.getByRole("button", { name: /Add to favorites/ }).click()
  const testButton = page.getByRole("button", { name: "Test model" })
  await expect(testButton).toBeEnabled()
  await testButton.click()
  await expect(dialog).toContainText("profile-only")
  await expect(dialog).not.toContainText("shared-model")
  await expect(dialog).toContainText("Favorite profile")
  await captureVisualViews({
    page,
    extensionDir,
    ready: dialog,
    captureTarget: dialog,
    id: "favorite-profile-test",
  })
})

test("counts the APIONE public square once across two favorite accounts", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  const model = "square-chat"
  const accounts = ["Alpha", "Beta"].map((name, index) =>
    createStoredAccount({
      id: name,
      site_name: name,
      site_type: SITE_TYPES.APIONE,
      site_url: APIONE_ORIGIN,
      account_info: { id: String(index + 1), username: name, access_token: "" },
      authType: AuthTypeEnum.Cookie,
    }),
  )
  await seedStoredAccounts(worker, accounts)
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_PREFERENCES_STORAGE_KEY,
    { favoriteModelIds: [model] },
    { lock: STORAGE_LOCKS.MODEL_LIST_PREFERENCES },
  )
  let rate = 1
  let missNext = false
  let requests = 0
  await context.route(APIONE_ORIGIN + APIONE_SQUARE_PATH, (route) => {
    requests++
    if (rate === 0)
      return route.fulfill({ status: 403, json: { error: "unavailable" } })
    const micro = String(rate * 1_000_000)
    const price = { inputPriceMicro: micro, outputPriceMicro: micro }
    const items = missNext ? [] : [{ id: model, available: true, price }]
    missNext = false
    return route.fulfill({ json: { data: { items } } })
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "all" },
  })
  await page.getByRole("button", { name: /Favorite models/ }).click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  const offers = workbench.getByRole("region", { name: "Offers" })
  const refresh = workbench.getByRole("button", { name: "Refresh prices" })
  const check = async (state: string, amount: number) => {
    const offline = state.endsWith("offline")
    await expect(offers).toContainText(`USD ${amount}.0000`)
    const testModel = workbench.getByRole("button", { name: "Test model" })
    if (offline) {
      await expect(refresh).toHaveCount(0)
      await expect(testModel).toHaveCount(0)
    } else {
      await expect(refresh).toBeEnabled()
      await expect(testModel).toBeEnabled()
      await expect(workbench.getByText("Switch to all accounts")).toHaveCount(0)
    }
    await captureVisualViews({
      page,
      extensionDir,
      ready: offers,
      captureTarget: workbench,
      beforeCapture: () => waitForModelToast(page),
      id: `favorite-apione-${state}`,
      views: [
        { id: "desktop", width: 1280, height: 900, theme: "light" },
        { id: "narrow", width: 390, height: 1050, theme: "dark" },
      ],
      assertView: async () => {
        expect(
          await workbench.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true)
      },
    })
    const rows = offers.getByRole("listitem")
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText("APIONE · Full site catalogue")
    await expect(
      rows.getByText("Reference price", { exact: true }),
    ).toBeVisible()
    await expect(workbench.getByRole("navigation")).toContainText(
      "Reference price",
    )
    await expect(
      workbench.getByText("Comparable sources").locator(".."),
    ).toHaveText(`Comparable sources${rate && !offline ? 1 : 0}`)
    await expect(
      workbench
        .getByText(/^(Lowest price|Last saved minimum) · Reference price$/)
        .locator(".."),
    ).toContainText(`USD ${amount}.0000`)
  }
  const update = async (next: number) => {
    rate = next
    await refresh.click()
    await page.getByRole("button", { name: "Start comparison" }).click()
  }
  await check("loaded", 1)
  expect(requests).toBe(2)
  // A shared reference price still has two independent account test targets.
  await workbench.getByRole("button", { name: "Test model" }).click()
  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("checkbox", {
      name: `Select model ${model}`,
      checked: true,
    }),
  ).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await update(2)
  await check("refreshed", 2)
  await update(0)
  await expect(offers).toContainText("Refresh failed")
  await check("failed", 2)
  await update(3)
  await check("recovered", 3)
  await expect(offers).not.toContainText("Refresh failed")
  await context.setOffline(true)
  await expect(workbench.getByText("Offline · local data")).toBeVisible()
  await check("offline", 3)

  // Reopen development snapshots without a live catalog masking the result.
  const saved = JSON.parse(
    await getPlasmoStorageRawValue<string>(
      worker,
      MODEL_LIST_WORKBENCH_STORAGE_KEY,
    ),
  )
  const snapshot = saved.snapshots[0]
  const previous = snapshot.sources[0]
  const capturedAt = Date.now()
  const price = { ...previous.price, amount: 4 }
  const accountRow = (accountId: string) => ({
    ...previous,
    id: accountId + ":",
    name: accountId,
    accountId,
    catalogUpdatedAt: capturedAt,
  })
  const reopen = (
    sources: WorkbenchSourceSnapshot[],
    lowestPrice: WorkbenchPrice,
    refreshFailedAt: number,
  ) =>
    setPlasmoStorageValue(
      worker,
      MODEL_LIST_WORKBENCH_STORAGE_KEY,
      {
        ...saved,
        snapshots: [
          { ...snapshot, capturedAt, refreshFailedAt, lowestPrice, sources },
        ],
      },
      { lock: STORAGE_LOCKS.MODEL_LIST_WORKBENCH },
    )
  const retained = (id: string, staleReason: "skipped" | "failed") => ({
    ...accountRow(id),
    catalogUpdatedAt: capturedAt + 1,
    stale: true,
    staleReason,
  })
  await reopen(
    [retained("Alpha", "skipped"), retained("Beta", "failed")],
    previous.price,
    capturedAt + 1,
  )
  await expect(offers).toContainText("Last refresh did not update")
  await expect(offers.getByRole("listitem")).toContainText("Refresh failed")

  await reopen(
    [{ ...retained("Beta", "failed"), price }, retained("Alpha", "failed")],
    price,
    capturedAt + 1,
  )
  await expect(offers.getByRole("listitem")).toContainText("USD 4.0000")
  await expect(offers).toContainText("Last refresh did not update")
  await expect(workbench.getByRole("navigation")).toContainText(
    "Reference price",
  )

  await reopen(
    [
      { ...accountRow("Beta"), price },
      { ...accountRow("Alpha"), stale: true, staleReason: "failed" },
    ],
    price,
    capturedAt,
  )
  await expect(offers).not.toContainText("Last refresh did not update")
  await check("legacy-offline", 4)
  await context.setOffline(false)
  await check("legacy-mixed", 4)
  await expect(offers).not.toContainText("Some quotes could not be updated")
  await update(0)
  await expect(offers).toContainText("Refresh failed")
  await check("legacy-failed", 4)
  await update(3)
  await expect(offers).toContainText("USD 3.0000")
  await expect(refresh).toBeEnabled()
  missNext = true
  await update(4)
  await check("mixed", 4)
  await expect(offers).not.toContainText("Some quotes could not be updated")
  const raw = await getPlasmoStorageRawValue<string>(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
  )
  expect(JSON.parse(raw!).snapshots[0].sources).toEqual([
    expect.objectContaining({
      name: "APIONE",
      price: expect.objectContaining({ amount: 4 }),
    }),
  ])
})
