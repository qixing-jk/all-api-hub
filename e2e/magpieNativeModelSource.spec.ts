import type { Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const catalog = "Provider list (automatic updates)"
const latest = "Latest per family"
const explicit = "Selected models"

async function openWorkspace(
  page: Page,
  extensionId: string,
  {
    language = "en",
    width = 1440,
    height = 2000,
    themeMode = "light",
  }: {
    language?: string
    width?: number
    height?: number
    themeMode?: "light" | "dark"
  } = {},
) {
  const context = page.context()
  const provider = {
    id: "relay",
    name: "Synthetic relay",
    chat: "https://relay.test/v1",
    responses: "",
    anthropic: "",
    key: { set: true, masked: "sk-***", optional: false },
    chosen: [] as string[],
    models: [{ id: "aah-native-model" }],
    off: false,
    bestInFamily: false,
  }
  const writes: { models: string[]; bestInFamily?: boolean }[] = []
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width, height })
  await forceExtensionLanguage(page, language)
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [createStoredAccount()])
  await seedUserPreferences(worker, {
    themeMode,
    managedSiteType: SITE_TYPES.MAGPIE,
    magpie: {
      baseUrl: "https://magpie-native-editor.example.invalid",
      webKey: "fixture-web-key",
    },
    openChangelogOnUpdate: false,
  })
  await context.route(
    "https://magpie-native-editor.example.invalid/**",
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
        await route.fulfill({ json: { providers: [provider] } })
        return
      }
      if (url.pathname === "/api/provider/list") {
        await route.fulfill({ json: { models: [{ id: "aah-native-model" }] } })
        return
      }
      if (url.pathname === "/api/provider/save") {
        const payload = route.request().postDataJSON()
        writes.push({
          models: payload.models,
          bestInFamily: payload.bestInFamily,
        })
        provider.name = payload.name
        provider.id = payload.id
        provider.chosen = payload.models
        provider.bestInFamily = payload.bestInFamily ?? provider.bestInFamily
        await route.fulfill({ json: { providers: [provider] } })
        return
      }
      throw new Error(
        `Unexpected Magpie fixture request: ${route.request().method()} ${url.pathname}`,
      )
    },
  )
  await page.goto(
    `chrome-extension://${extensionId}/options.html#managedSiteChannels`,
  )
  await waitForExtensionRoot(page)
  const dialog = page.getByRole("dialog")
  const source = dialog.getByRole("combobox", {
    name: "Model source",
    exact: true,
  })
  const edit = async () => {
    const row = page.getByRole("row").filter({ hasText: provider.name })
    await row.getByRole("button", { name: "Actions", exact: true }).click()
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
    await expect(dialog.locator("#channel-name")).toHaveValue(provider.name)
  }
  const snap = async (name: string) => {
    await source.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await expect(
      dialog.getByLabel("Model catalog", { exact: true }),
    ).toBeInViewport()
    await dialog.screenshot({
      path: test.info().outputPath(name + ".png"),
      animations: "disabled",
    })
  }
  return { provider, writes, edit, dialog, source, snap }
}

test("Magpie native editor exposes model source policies and rejects empty explicit picks", async ({
  page,
  extensionId,
}) => {
  const { dialog, source, snap, writes } = await openWorkspace(
    page,
    extensionId,
  )
  await page.getByRole("button", { name: "Add channel", exact: true }).click()

  await expect(
    dialog.getByRole("heading", { name: "Create Channel", exact: true }),
  ).toBeVisible()
  await dialog.locator("#channel-name").fill("Synthetic Magpie")
  await dialog.locator("#channel-key").fill("sk-native-editor")
  await dialog
    .getByLabel("Chat Completions URL", { exact: true })
    .fill("https://upstream.example.invalid/v1")
  await expect(source).toHaveText(catalog)
  await snap("default")
  await source.click()
  const options = page.getByRole("option")
  await expect(options).toHaveCount(3)
  await page.screenshot({
    path: test.info().outputPath("expanded.png"),
    animations: "disabled",
  })
  await expect
    .soft(options)
    .toHaveText([catalog, latest, explicit], { timeout: 1000 })
  await page.getByRole("option", { name: /Latest/ }).click()
  await snap("latest")
  await source.click()
  await page.getByRole("option", { name: explicit, exact: true }).click()
  await expect(source).toHaveText(explicit)
  await snap("explicit")
  const create = dialog.getByRole("button", {
    name: "Create Channel",
    exact: true,
  })
  if (await create.isEnabled()) await create.click()
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole("button", { name: "Load Available Models" }),
  ).toBeEnabled()
  await snap("required")
  expect(writes).toEqual([])
  await dialog.getByRole("button", { name: "Load Available Models" }).click()
  await expect(
    dialog.getByRole("button", { name: "Refresh Available Models" }),
  ).toBeVisible()
  const input = dialog.getByRole("combobox", { name: "Available Models" })
  await input.click()
  await page.getByRole("option", { name: "aah-native-model" }).click()
  await input.press("Tab")
  await snap("filled")
  await create.click()
  await expect(dialog).toBeHidden()
  expect(writes).toEqual([
    { models: ["aah-native-model"], bestInFamily: false },
  ])
})

for (const order of ["before", "after"] as const) {
  test(
    "Magpie rename keeps picks saved " + order + " opening",
    async ({ page, extensionId }) => {
      const { dialog, source, snap, edit, writes, provider } =
        await openWorkspace(page, extensionId)
      const picks = ["aah-native-model"]
      if (order === "before") provider.chosen = picks
      await edit()
      await expect(source).toHaveText(order === "before" ? explicit : catalog)
      await snap("opened-" + order)
      if (order === "after") provider.chosen = picks
      await dialog.locator("#channel-name").fill("Renamed")
      await dialog.getByRole("button", { name: "Save Changes" }).click()
      await expect(dialog).toBeHidden()
      await edit()
      await snap("renamed-" + order)
      expect(writes).toEqual([{ models: picks, bestInFamily: undefined }])
      await expect(source).toHaveText(explicit)
      await expect(dialog.locator('[data-slot="combobox-chip"]')).toHaveText(
        picks,
      )
    },
  )
}

test("Magpie reopens a latest-per-family provider", async ({
  page,
  extensionId,
}) => {
  const { source, snap, edit, provider } = await openWorkspace(
    page,
    extensionId,
  )
  provider.bestInFamily = true
  await edit()
  await expect(source).toHaveText(/Latest/)
  await snap("opened-latest")
})

test("Magpie editor wraps long German labels on a narrow dark viewport", async ({
  page,
  extensionId,
}) => {
  const { dialog } = await openWorkspace(page, extensionId, {
    language: "de",
    width: 390,
    height: 844,
    themeMode: "dark",
  })
  await page.getByTestId("managed-site-channels-add-channel-button").click()
  const source = dialog.getByRole("combobox", {
    name: "Modellquelle",
    exact: true,
  })
  await expect(page.locator("html")).toHaveClass(/(^| )dark( |$)/)
  await expect(source).toHaveText("Anbieterliste (automatische Aktualisierung)")
  const modelsHeading = dialog.getByRole("button", {
    name: "Modelle",
    exact: true,
  })
  await modelsHeading.evaluate((element) =>
    element.scrollIntoView({ block: "start" }),
  )
  await page.screenshot({
    path: test.info().outputPath("default.png"),
    animations: "disabled",
  })
  await source.click()
  await expect(page.getByRole("option")).toHaveText([
    "Anbieterliste (automatische Aktualisierung)",
    "Neueste je Familie",
    "Ausgewählte Modelle",
  ])
  await page.screenshot({
    path: test.info().outputPath("menu.png"),
    animations: "disabled",
  })
  await page
    .getByRole("option", { name: "Ausgewählte Modelle", exact: true })
    .click()
  await modelsHeading.evaluate((element) =>
    element.scrollIntoView({ block: "start" }),
  )
  await page.screenshot({
    path: test.info().outputPath("explicit.png"),
    animations: "disabled",
  })
  await dialog
    .getByLabel("Modellkatalog", { exact: true })
    .scrollIntoViewIfNeeded()
  await page.screenshot({
    path: test.info().outputPath("catalog-and-footer.png"),
    animations: "disabled",
  })
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true)
})
