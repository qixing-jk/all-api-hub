import { createHash, randomUUID } from "node:crypto"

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
import { runScenarioWithCleanup } from "~~/e2e/utils/scenarioErrors"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createMagpieNativeClient } from "~~/scripts/suites/magpie/native.mjs"

// Management writes/readback use a real backend; source key inventory is a fixture.
test.use({ trace: "off", video: "off", screenshot: "off" })

test("Magpie batch import creates one provider with selected keys and remembers organization", async ({
  context,
  page,
  extensionId,
  extensionDir,
  request,
}, testInfo) => {
  const baseUrl = process.env.AAH_E2E_MAGPIE_BASE_URL
  const webKey = process.env.AAH_E2E_MAGPIE_WEB_KEY
  test.skip(!baseUrl || !webKey, "Requires a disposable Magpie backend")
  const config = { baseUrl: baseUrl!, webKey: webKey! }
  const prefix = `AAH batch ${randomUUID()}`
  const native = await createMagpieNativeClient(request, config)
  const baseline = await native.inventory()
  const keys = [
    `sk-first-${randomUUID()}`,
    `sk-second-${randomUUID()}`,
    `sk-third-${randomUUID()}`,
    `sk-fourth-${randomUUID()}`,
  ]
  await runScenarioWithCleanup({
    run: async () => {
      await forceExtensionLanguage(page, "en")
      await stubLlmMetadataIndex(context)
      const worker = await getServiceWorker(context)
      await seedStoredAccounts(worker, [
        createStoredAccount({
          site_name: prefix,
          account_info: { username: prefix },
        }),
      ])
      await seedUserPreferences(worker, {
        managedSiteType: SITE_TYPES.MAGPIE,
        magpie: config,
        openChangelogOnUpdate: false,
        autoCheckin: { globalEnabled: false },
        managedSiteModelSync: { enabled: false },
      })
      await stubNewApiSiteRoutes(context, {
        models: ["aah-batch-model"],
        initialTokens: keys.map((key, index) => ({
          id: index + 1,
          user_id: 1,
          name: `Batch key ${index + 1}`,
          key,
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
      // Keep the source fixture independent of the real Magpie writes.
      let discoveredModels = ["aah-batch-model"]
      let modelRequests = 0
      await context.route("https://example.com/v1/models", async (route) => {
        modelRequests++
        await route.fulfill({
          json: { data: discoveredModels.map((id) => ({ id })) },
        })
      })
      await page.goto(
        `chrome-extension://${extensionId}/options.html#keys?accountId=e2e-account-1`,
      )
      await waitForExtensionRoot(page)
      for (const index of [1, 2])
        await page
          .getByRole("checkbox", { name: new RegExp(`Batch key ${index}`) })
          .check()
      await page
        .getByRole("button", { name: /Batch import to Magpie/i })
        .click()
      const modelSource = page.getByRole("combobox", {
        name: /^Model source for /,
      })
      await expect(modelSource.first()).toHaveText(
        "Provider list (automatic updates)",
      )
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-default-model-source",
        extensionDir,
      })
      const mode = page.getByRole("combobox", {
        name: "Key import method",
        exact: true,
      })
      await expect(mode).toHaveText("Create one new channel per key")
      await mode.click()
      await page
        .getByRole("option", {
          name: "Combine same-site keys into one new channel",
          exact: true,
        })
        .click()
      const group = page.getByTestId("managed-site-import-group")
      await expect(group).toHaveCount(1)
      await expect(group).toContainText("2 keys")
      const resourceName = `${prefix} shared provider`
      await group
        .getByRole("textbox", { name: "New channel name", exact: true })
        .fill(resourceName)
      const secondKey = page
        .getByRole("dialog")
        .getByRole("checkbox", { name: /Batch key 2/ })
      await secondKey.uncheck()
      await expect(group).toContainText("1 key")
      await secondKey.check()
      await expect(group).toContainText("2 keys")
      await mode.scrollIntoViewIfNeeded()
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-grouped-preview",
        extensionDir,
      })
      await page
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      await page
        .getByRole("dialog", { name: "Import selected keys", exact: true })
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      await expect
        .poll(
          async () =>
            (await native.inventory())
              .filter((provider: { name: string }) =>
                provider.name.includes(prefix),
              )
              .map((provider) =>
                Array.isArray(provider.keyList) ? provider.keyList.length : 0,
              ),
          { timeout: 45_000 },
        )
        .toEqual([2])
      const created = (await native.inventory()).find(
        (provider: { name: string }) => provider.name.includes(prefix),
      )
      if (!created) throw new Error("Grouped provider was not persisted")
      expect(created.name).toBe(resourceName)
      if (!Array.isArray(created.keyList))
        throw new Error("Native key pool is missing")
      expect(created.keyList.map((key) => key.id).sort()).toEqual(
        keys
          .slice(0, 2)
          .map((key) =>
            createHash("sha256").update(key).digest("hex").slice(0, 10),
          )
          .sort(),
      )
      expect(created.chat).toBe("https://example.com/v1")
      expect(created.chosen ?? []).toEqual([])
      expect(created.bestInFamily ?? false).toBe(false)
      await expect(page.getByText("Imported", { exact: true })).toHaveCount(2)
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-grouped-batch",
        extensionDir,
      })
      await page
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click()
      // Reimport includes existing pool members and one missing key. Native key
      // actions must preserve the provider instead of submitting another save.
      const beforeAppend = (await native.inventory()).find(
        (provider) => provider.id === created.id,
      )
      if (!beforeAppend || !Array.isArray(beforeAppend.keyList))
        throw new Error("Existing provider pool is missing")
      let saves = 0
      let additions = 0
      const countWrites = (request: import("@playwright/test").Request) => {
        if (request.url().endsWith("/api/provider/save")) saves++
        if (request.url().endsWith("/api/keys/add")) additions++
      }
      context.on("request", countWrites)
      for (const index of [1, 2, 3])
        await page
          .getByRole("checkbox", { name: new RegExp(`Batch key ${index}`) })
          .check()
      await page
        .getByRole("button", { name: /Batch import to Magpie/i })
        .click()
      await mode.click()
      await page
        .getByRole("option", {
          name: "Prefer adding to an existing channel",
          exact: true,
        })
        .click()
      await page
        .getByRole("dialog")
        .getByRole("checkbox", { name: /Batch key 3/ })
        .check()
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-reuse-preview",
        extensionDir,
      })
      await expect(group).toHaveCount(1)
      await expect(group).toContainText(
        `Add to existing channel: ${resourceName}`,
      )
      await page
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      await page
        .getByRole("dialog", { name: "Import selected keys", exact: true })
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      await expect(page.getByText("Imported", { exact: true })).toHaveCount(1)
      const afterAppend = (await native.inventory()).find(
        (provider) => provider.id === created.id,
      )
      if (!afterAppend || !Array.isArray(afterAppend.keyList))
        throw new Error("Appended provider pool is missing")
      expect(afterAppend?.keyList).toHaveLength(3)
      expect(afterAppend).toMatchObject({
        name: beforeAppend.name,
        chat: beforeAppend.chat,
        chosen: beforeAppend.chosen,
        off: beforeAppend.off,
      })
      for (const original of beforeAppend.keyList)
        expect(
          afterAppend.keyList.find((key) => key.id === original.id),
        ).toEqual(original)
      expect(
        (await native.inventory()).filter((provider) =>
          provider.name.includes(prefix),
        ),
      ).toHaveLength(1)
      expect(saves).toBe(0)
      expect(additions).toBe(1)
      context.off("request", countWrites)
      await page
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click()
      await native.remove(created.id)
      await page.reload()
      for (const index of [1, 2, 3, 4])
        await page
          .getByRole("checkbox", { name: new RegExp(`Batch key ${index}`) })
          .check()
      await page
        .getByRole("button", { name: /Batch import to Magpie/i })
        .click()
      const sourceChoices = page.getByRole("combobox", {
        name: /^Model source for /,
      })
      await expect(sourceChoices).toHaveCount(4)
      const sourceForKey = (index: number) =>
        page.getByRole("combobox", {
          name: new RegExp(`^Model source for .* / Batch key ${index + 1}$`),
        })
      const chooseSource = async (index: number, name: string) => {
        await sourceForKey(index).click()
        await page.getByRole("option", { name, exact: true }).click()
        await expect(sourceForKey(index)).toHaveText(name)
      }
      const firstModel = page.getByText("aah-batch-model", { exact: true })
      const refreshedModel = page.getByText("aah-refreshed-model", {
        exact: true,
      })
      await chooseSource(0, "Selected models")
      await expect(firstModel).toBeVisible()
      const priorRequests = modelRequests
      discoveredModels = ["aah-refreshed-model"]
      const refresh = page.getByRole("button", { name: "Refresh preview" })
      await refresh.click()
      await expect.poll(() => modelRequests).toBeGreaterThan(priorRequests)
      await expect(refresh).toBeEnabled()
      await expect(firstModel).toBeVisible()
      await chooseSource(1, "Selected models")
      await expect(refreshedModel).toBeVisible()
      await chooseSource(2, "Latest per family")
      await expect(sourceForKey(3)).toHaveText(
        "Provider list (automatic updates)",
      )
      await expect(mode).toHaveText("Prefer adding to an existing channel")
      await mode.click()
      await page
        .getByRole("option", {
          name: "Create one new channel per key",
          exact: true,
        })
        .click()
      await expect(group).toHaveCount(0)
      await sourceForKey(3).scrollIntoViewIfNeeded()
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-latest-per-family-preview",
        extensionDir,
      })
      await page
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      let saveCount = 0
      const savesByKey = new Map<
        string,
        { models: string[]; bestInFamily: boolean }
      >()
      const captureSave = (request: import("@playwright/test").Request) => {
        if (
          !request.url().endsWith("/api/provider/save") ||
          request.method() !== "POST"
        )
          return
        const { key, models, bestInFamily } = request.postDataJSON()
        saveCount++
        savesByKey.set(key, { models, bestInFamily })
      }
      context.on("request", captureSave)
      await page
        .getByRole("dialog", { name: "Import selected keys", exact: true })
        .getByRole("button", { name: "Start import", exact: true })
        .click()
      await expect
        .poll(
          async () =>
            (await native.inventory())
              .filter((provider) => provider.name.includes(prefix))
              .map((provider) =>
                Array.isArray(provider.keyList) ? provider.keyList.length : 0,
              ),
          { timeout: 45_000 },
        )
        .toEqual([1, 1, 1, 1])
      await expect(page.getByText("Imported", { exact: true })).toHaveCount(4)
      await page
        .getByText("Imported", { exact: true })
        .first()
        .scrollIntoViewIfNeeded()
      await captureVisualViews({
        page,
        ready: page.getByRole("dialog"),
        directory:
          process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputPath("visual"),
        id: "magpie-explicit-and-latest-completed",
        extensionDir,
      })
      context.off("request", captureSave)
      const separatelyCreated = (await native.inventory()).filter((provider) =>
        provider.name.includes(prefix),
      )
      expect(separatelyCreated).toHaveLength(4)
      expect(saveCount).toBe(4)
      expect(savesByKey.size).toBe(4)
      const readback = []
      for (const [index, [models, bestInFamily]] of [
        [["aah-batch-model"], false],
        [["aah-refreshed-model"], false],
        [[], true],
        [[], false],
      ].entries()) {
        const key = keys[index]!
        expect(savesByKey.get(key)).toEqual({ models, bestInFamily })
        const keyId = createHash("sha256")
          .update(key)
          .digest("hex")
          .slice(0, 10)
        const saved = separatelyCreated.find((provider) =>
          provider.keyList?.some((entry) => entry.id === keyId),
        )
        expect(saved).toBeDefined()
        expect(saved?.chosen ?? []).toEqual(models)
        expect(saved?.bestInFamily ?? false).toBe(bestInFamily)
        readback.push({
          row: index + 1,
          submitted: savesByKey.get(key),
          saved: {
            chosen: saved?.chosen,
            bestInFamily: saved?.bestInFamily ?? false,
            bestInFamilyReturned: saved?.bestInFamily !== undefined,
          },
        })
      }
      await testInfo.attach("magpie batch readback", {
        body: JSON.stringify(readback, null, 2),
        contentType: "application/json",
      })
    },
    finalizers: [
      async () => {
        for (const provider of await native.inventory()) {
          if (
            provider.name.includes(prefix) &&
            !baseline.some(
              (original: { id: string }) => original.id === provider.id,
            )
          )
            await native.remove(provider.id)
        }
        expect(await native.inventory()).toEqual(baseline)
      },
    ],
    cleanupMessage: "Magpie batch import cleanup failed",
    failureMessage: "Magpie batch import failed",
  })
})

test("Magpie native provider preserves external picks whether saved before or after opening", async ({
  context,
  page,
  extensionId,
  request,
}) => {
  test.setTimeout(180000)
  const baseUrl = process.env.AAH_E2E_MAGPIE_BASE_URL
  const webKey = process.env.AAH_E2E_MAGPIE_WEB_KEY
  test.skip(!baseUrl || !webKey, "Requires a disposable Magpie backend")
  const config = { baseUrl: baseUrl!, webKey: webKey! }
  const native = await createMagpieNativeClient(request, config)
  const prefix = "AAH scope " + randomUUID()
  const baseline = await native.inventory()
  const find = async (name: string) =>
    (await native.inventory()).find((provider) => provider.name === name)
  const dialog = page.getByRole("dialog")
  const source = dialog.getByRole("combobox", {
    name: "Model source",
    exact: true,
  })
  const edit = async (name: string) => {
    await page.getByTestId("managed-site-channels-search-input").fill(name)
    await page
      .getByRole("row")
      .filter({ hasText: name })
      .getByRole("button", { name: "Actions", exact: true })
      .click()
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
    await expect(dialog.locator("#channel-name")).toHaveValue(name, {
      timeout: 35000,
    })
  }
  const picks = ["aah-native-model"]
  await runScenarioWithCleanup({
    run: async () => {
      await forceExtensionLanguage(page, "en")
      await stubLlmMetadataIndex(context)
      await seedUserPreferences(await getServiceWorker(context), {
        managedSiteType: SITE_TYPES.MAGPIE,
        magpie: config,
        openChangelogOnUpdate: false,
        managedSiteModelSync: { enabled: false },
      })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/options.html#managedSiteChannels",
      )
      await waitForExtensionRoot(page)
      await page
        .getByRole("button", { name: "Add channel", exact: true })
        .click()
      await dialog.locator("#channel-name").fill(prefix)
      await dialog.locator("#channel-key").fill("sk-native-" + randomUUID())
      const chat = "https://upstream.example.invalid/v1"
      await dialog
        .getByLabel("Chat Completions URL", { exact: true })
        .fill(chat)
      await source.click()
      await page
        .getByRole("option", { name: "Selected models", exact: true })
        .click()
      const input = dialog.getByRole("combobox", { name: "Available Models" })
      await input.fill(picks[0]!)
      await input.press("Enter")
      await input.press("Tab")
      await dialog
        .getByRole("button", { name: "Create Channel", exact: true })
        .click()
      await expect(dialog).toBeHidden({ timeout: 35000 })
      const created = await find(prefix)
      expect(created?.chosen).toEqual(picks)
      if (!created) throw new Error("Missing provider")
      let name = prefix
      for (const order of ["before", "after"] as const) {
        const externalSave = async (models: string[]) => {
          await native.save({
            id: created.id,
            name,
            chat,
            baseAPI: "chat",
            models,
            bestInFamily: false,
          })
          expect((await find(name))?.chosen ?? []).toEqual(models)
        }
        await externalSave([])
        if (order === "before") await externalSave(picks)
        await edit(name)
        await expect(source).toHaveText(
          order === "before"
            ? "Selected models"
            : "Provider list (automatic updates)",
        )
        if (order === "after") await externalSave(picks)
        name = prefix + " " + order
        await dialog.locator("#channel-name").fill(name)
        await dialog
          .getByRole("button", { name: "Save Changes", exact: true })
          .click()
        await expect(dialog).toBeHidden({ timeout: 35000 })
        const saved = await find(name)
        expect(saved?.chosen).toEqual(picks)
        await edit(name)
        await expect(source).toHaveText("Selected models")
        await expect(dialog.locator('[data-slot="combobox-chip"]')).toHaveText(
          picks,
        )
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click()
        await expect(dialog).toBeHidden()
      }
    },
    finalizers: [
      async () => {
        for (const item of await native.inventory())
          if (
            item.name.startsWith(prefix) &&
            !baseline.some((original) => original.id === item.id)
          )
            await native.remove(item.id)
        expect(
          (await native.inventory()).some((item) =>
            item.name.startsWith(prefix),
          ),
        ).toBe(false)
      },
    ],
    cleanupMessage: "Magpie rename cleanup failed",
    failureMessage: "Magpie rename failed",
  })
})
