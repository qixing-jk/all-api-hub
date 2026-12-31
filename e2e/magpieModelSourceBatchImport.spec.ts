import type { Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const catalog = "Provider list (automatic updates)"
const latest = "Latest per family"
const explicit = "Selected models"

const english = {
  language: "en",
  themeMode: "light" as const,
  width: 1440,
  height: 1050,
  open: /Batch import to Magpie/i,
  title: "Batch import to self-hosted AI gateway",
  source: "Model source",
}

async function openBatch(
  page: Page,
  extensionId: string,
  extensionDir: string,
  discovery: "ok" | "empty" | "failed" = "ok",
  appearance: Omit<typeof english, "themeMode"> & {
    themeMode: "light" | "dark"
  } = english,
) {
  const context = page.context()
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({
    width: appearance.width,
    height: appearance.height,
  })
  await forceExtensionLanguage(page, appearance.language)
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [createStoredAccount()])
  await seedUserPreferences(worker, {
    themeMode: appearance.themeMode,
    managedSiteType: SITE_TYPES.MAGPIE,
    magpie: {
      baseUrl: "https://magpie-model-source.example.invalid",
      webKey: "fixture-web-key",
    },
    openChangelogOnUpdate: false,
    autoCheckin: { globalEnabled: false },
    managedSiteModelSync: { enabled: false },
  })
  await stubNewApiSiteRoutes(context, {
    models: discovery === "ok" ? ["aah-source-model"] : [],
    initialTokens: [1, 2].map((id) => ({
      id,
      user_id: 1,
      name: `Batch key ${id}`,
      key: `sk-source-${id}`,
      status: 1,
      created_time: 0,
      accessed_time: 0,
      expired_time: -1,
      remain_quota: -1,
      unlimited_quota: true,
      used_quota: 0,
      model_limits_enabled: false,
      model_limits: "",
      allow_ips: "",
      group: "default",
    })),
  })
  let reads = 0
  await context.route("**/v1/models", async (route) => {
    reads++
    if (discovery === "failed")
      await route.fulfill({ status: 503, json: { error: "Unavailable" } })
    else await route.fallback()
  })
  await context.route(
    "https://magpie-model-source.example.invalid/**",
    async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === "/" && route.request().method() === "GET") {
        await route.fulfill({ status: 200, body: "ok" })
        return
      }
      if (
        url.pathname === "/api/providers" &&
        route.request().method() === "GET"
      ) {
        await route.fulfill({ json: { providers: [] } })
        return
      }
      throw new Error(
        `Unexpected Magpie fixture request: ${route.request().method()} ${url.pathname}`,
      )
    },
  )

  await page.goto(
    `chrome-extension://${extensionId}/options.html#keys?accountId=e2e-account-1`,
  )
  await waitForExtensionRoot(page)
  for (const id of [1, 2])
    await page
      .getByRole("checkbox", { name: new RegExp(`Batch key ${id}`) })
      .check()
  await page.getByRole("button", { name: appearance.open }).click()

  const dialog = page.getByRole("dialog").filter({
    hasText: appearance.title,
  })
  const modelSources = dialog.getByRole("combobox", { name: appearance.source })
  await expect(modelSources).toHaveCount(2)
  const choose = async (index: number, name: string) => {
    await modelSources.nth(index).click()
    await page.getByRole("option", { name, exact: true }).click()
    await expect(modelSources.nth(index)).toHaveText(name)
  }
  const check = (index: number) =>
    dialog.getByRole("checkbox", {
      name: new RegExp("Batch key " + (index + 1)),
    })
  const snap = async (name: string) => {
    await modelSources.last().scrollIntoViewIfNeeded()
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id: test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + name,
      extensionDir,
    })
  }
  const refresh = async () => {
    const before = reads
    const button = dialog.getByRole("button", { name: "Refresh preview" })
    await button.click()
    await expect.poll(() => reads).toBeGreaterThan(before)
    await expect(button).toBeEnabled()
  }
  return { dialog, choose, check, modelSources, refresh, snap }
}

for (const discovery of ["failed", "empty", "ok"] as const) {
  test(
    "Magpie source before and after refresh with discovery " + discovery,
    async ({ page, extensionId, extensionDir }) => {
      const { choose, check, modelSources, refresh, snap } = await openBatch(
        page,
        extensionId,
        extensionDir,
        discovery,
      )
      await expect(modelSources).toHaveText([catalog, catalog])
      await snap("default")
      await choose(0, latest)
      await refresh()
      await snap("after-refresh")
      await choose(1, latest)
      await expect(modelSources).toHaveText([latest, latest])
      await snap("both-latest")
      for (const index of [0, 1]) await expect(check(index)).toBeChecked()
      if (discovery !== "ok") {
        await choose(1, explicit)
        await snap("empty-explicit")
        await expect(check(1)).toBeDisabled()
        await expect(check(1)).not.toBeChecked()
        await choose(1, catalog)
        await expect(check(1)).toBeChecked()
        await expect(check(1)).toBeEnabled()
        await snap("recovered")
        await check(1).uncheck()
        await choose(1, explicit)
        await expect(check(1)).toBeDisabled()
        await choose(1, catalog)
        await expect(check(1)).toBeEnabled()
        await expect(check(1)).not.toBeChecked()
        await snap("recovered-unchecked")
      }
    },
  )
}

test("Magpie keeps discovered suggestions and recovers after clearing explicit picks", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  const { dialog, choose, check, refresh, snap } = await openBatch(
    page,
    extensionId,
    extensionDir,
  )
  await choose(1, latest)
  await snap("latest")
  await choose(1, explicit)
  await snap("explicit")
  await choose(0, explicit)
  const picks = dialog.getByRole("combobox", { name: /Edit models for/ })
  await expect(picks).toHaveCount(2)
  await expect(
    dialog.getByText("aah-source-model", { exact: true }),
  ).toHaveCount(2)
  await dialog.getByRole("button", { name: "Cancel selection" }).last().click()
  await expect(check(1)).toBeDisabled()
  await snap("cleared")
  await choose(1, catalog)
  await snap("back-to-catalog")
  await expect(check(1)).toBeChecked()
  await expect(check(1)).toBeEnabled()
  await refresh()
  await expect(check(1)).toBeChecked()
  await choose(1, explicit)
  await expect(check(1)).toBeDisabled()
  await choose(1, latest)
  await expect(check(1)).toBeChecked()
  await check(1).uncheck()
  await choose(1, catalog)
  await expect(check(1)).not.toBeChecked()
})

test("Magpie grouped and reuse previews describe the saved policy", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  const { dialog, choose, modelSources } = await openBatch(
    page,
    extensionId,
    extensionDir,
    "ok",
    { ...english, height: 1400 },
  )
  const mode = dialog.getByRole("combobox", { name: "Key import method" })
  const group = dialog.getByTestId("managed-site-import-group")
  await modelSources.first().click()
  await expect(page.getByRole("option")).toHaveText([catalog, latest, explicit])
  await captureVisualViews({
    page,
    ready: page.getByRole("option").first(),
    id: test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + "menu",
    extensionDir,
  })
  await page.keyboard.press("Escape")
  for (const [name, label] of [
    ["Combine same-site keys into one new channel", "merged"],
    ["Prefer adding to an existing channel", "reuse"],
  ] as const) {
    await mode.click()
    await page.getByRole("option", { name, exact: true }).click()
    await expect(group).toHaveCount(1)
    await group.scrollIntoViewIfNeeded()
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id: test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + label,
      extensionDir,
    })
    await expect(group).toContainText(catalog)
    await expect(group).not.toContainText("aah-source-model")
    await choose(1, latest)
    await expect(group).toHaveCount(2)
    await expect(group.first()).toContainText(catalog)
    await expect(group.last()).toContainText(latest)
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id:
        test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") +
        "-" +
        ("mixed-" + label),
      extensionDir,
    })
    await choose(0, explicit)
    await choose(1, explicit)
    await expect(group).toHaveCount(1)
    await expect(group).toContainText("aah-source-model")
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id:
        test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") +
        "-" +
        ("explicit-" + label),
      extensionDir,
    })
    await choose(0, catalog)
    await choose(1, catalog)
  }
})

test("Magpie model source fits the narrow Chinese dark layout", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  const { dialog, modelSources, choose } = await openBatch(
    page,
    extensionId,
    extensionDir,
    "ok",
    {
      language: "zh-CN",
      themeMode: "dark",
      width: 390,
      height: 844,
      open: /批量导入到 Magpie/,
      title: "批量导入到自建 AI 网关",
      source: "模型来源",
    },
  )
  await expect(page.locator("html")).toHaveClass(/(^| )dark( |$)/)
  await expect(modelSources).toHaveText(Array(2).fill("供应商列表（自动更新）"))
  await captureVisualViews({
    page,
    ready: dialog,
    captureTarget: dialog,
    id: test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + "default-top",
    extensionDir,
  })
  await modelSources.first().click()
  await expect(page.getByRole("option")).toHaveText([
    "供应商列表（自动更新）",
    "每系最新",
    "仅所选模型",
  ])
  await captureVisualViews({
    page,
    ready: page.getByRole("option").first(),
    id: test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + "menu-narrow",
    extensionDir,
  })
  await page.keyboard.press("Escape")
  await choose(1, "仅所选模型")
  const chip = dialog.getByText("aah-source-model", { exact: true })
  await chip.evaluate((element) => element.scrollIntoView({ block: "center" }))
  await expect(chip).toBeInViewport({ ratio: 1 })
  await captureVisualViews({
    page,
    ready: dialog,
    captureTarget: dialog,
    id:
      test.info().title.replace(/[^a-zA-Z0-9]+/g, "-") + "-" + "explicit-rows",
    extensionDir,
  })
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true)
})
