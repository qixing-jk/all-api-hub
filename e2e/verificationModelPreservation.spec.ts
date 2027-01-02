import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  getApiCredentialProfileVerifyProbeTestId,
  API_CREDENTIAL_PROFILES_TEST_IDS as IDS,
} from "~/features/ApiCredentialProfiles/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { showVerificationSettings } from "~~/e2e/utils/verificationWorkspace"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

for (const source of ["profile", "account", "profile-vi"] as const) {
  test(
    "keeps the " + source + " model through protocol and client changes",
    async ({ context, page, extensionId, extensionDir }) => {
      const account = source === "account"
      const baseUrl = "https://model-switch.example.test"
      const original = account ? "gpt-5.4" : "claude-sonnet-4.5"
      const variant = "vendor/claude-sonnet-4-5-20250929"
      const worker = await getServiceWorker(context)
      await stubLlmMetadataIndex(context)
      await forceExtensionLanguage(
        page,
        account ? "en" : source === "profile-vi" ? "vi" : "zh-CN",
      )
      if (account) {
        await stubNewApiSiteRoutes(context, {
          baseUrl,
          models: [original],
          initialTokens: [
            buildNewApiToken({ key: "synthetic-key" }),
            buildNewApiToken({
              id: 2,
              name: "Beta",
              key: "synthetic-beta",
              model_limits: original,
            }),
            buildNewApiToken({
              id: 3,
              name: "Gamma",
              key: "synthetic-gamma",
              model_limits: "other-model",
            }),
          ],
        })
        await seedStoredAccounts(worker, [
          createStoredAccount({ site_url: baseUrl }),
        ])
      } else {
        await seedApiCredentialProfiles(worker, [
          createStoredApiCredentialProfile({
            baseUrl,
            apiKey: "synthetic-key",
            apiType: "openai-compatible",
            name: "Model comparison",
            telemetryConfig: { mode: "disabled" },
          }),
        ])
      }
      let catalog = [original]
      let googleFailed = true
      await context.route(baseUrl + "/v1/models**", (route) =>
        route.fulfill({
          json: {
            data: catalog.map((id) => ({
              id,
              type: "model",
              display_name: id,
              created_at: "2025-01-01T00:00:00Z",
            })),
            has_more: false,
          },
        }),
      )
      await context.route(baseUrl + "/v1beta/models**", (route) =>
        googleFailed
          ? route.fulfill({
              status: 401,
              json: { error: { message: "Unauthorized" } },
            })
          : route.fulfill({ json: { models: [] } }),
      )
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.setViewportSize({ width: 1440, height: 1000 })
      const target = account
        ? "?accountId=e2e-account-1#" + MENU_ITEM_IDS.MODELS
        : "#" + MENU_ITEM_IDS.API_CREDENTIAL_PROFILES
      await page.goto(
        "chrome-extension://" + extensionId + "/" + OPTIONS_PAGE_PATH + target,
      )
      await waitForExtensionRoot(page)
      await page
        .getByTestId(
          account ? MODEL_LIST_TEST_IDS.verifyApiButton : IDS.verifyButton,
        )
        .first()
        .click()
      const config = page.getByTestId("verification-config")
      const capture = async (id: string) => {
        await expect(config).toBeVisible()
        expect(
          await config.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1)
        await captureVisualViews({
          page,
          ready: config,
          captureTarget: config,
          id: source + "-" + id,
          extensionDir,
        })
      }
      const choose = async (name: string, value: string) => {
        await config.getByRole("combobox", { name, exact: true }).click()
        await page.getByRole("option", { name: value, exact: true }).click()
      }
      const client = account ? "Client simulation" : "客户端模拟"
      const protocol = account ? "API type" : "接口类型"
      const picker = page.getByTestId(IDS.verifyModelId)
      const expectSilentMatch = async (model: string, fetched: string) => {
        await expect(picker.getByTitle(fetched)).toBeVisible()
        await expect(picker).toContainText(model)
        await expect(
          config.getByRole("status").filter({ hasText: model }),
        ).toHaveCount(0)
      }
      if (source === "profile-vi") {
        await expect(picker).toContainText(original)
        catalog = [original, "other-model"]
        await choose("Loại API", "Anthropic")
        await expectSilentMatch(original, "Đã lấy 2 mô hình.")
        await capture("found")
        await picker.click()
        await page.getByRole("option", { name: "other-model" }).click()
        await choose("Loại API", "Tương thích OpenAI")
        await expectSilentMatch("other-model", "Đã lấy 2 mô hình.")
        await expect(config).toContainText(
          "Mô hình dùng lần trước với Tương thích OpenAI",
        )
        await expect(config).not.toContainText("{{")
        await capture("previous")
        return
      }
      if (account) {
        const model = config.getByRole("textbox", {
          name: "Model",
          exact: true,
        })
        await expect(model).toHaveValue(original)
        await choose(client, "Claude Code")
        await expect(model).toHaveValue(original)
        await capture("unchecked")
        catalog = ["claude-haiku-4-5"]
        const check = config.getByRole("button", { name: "Check model list" })
        const models = page.getByTestId("verify-probe-models")
        const pending = createDeferred<void>()
        let started = false
        await context.route(
          baseUrl + "/v1/models**",
          async (route) => {
            started = true
            await pending.promise
            await route.fallback()
          },
          { times: 1 },
        )
        try {
          await check.click()
          await expect.poll(() => started).toBe(true)
          await models.getByRole("button", { name: "Stop Model list" }).click()
          await expect(models).toContainText("Stopped")
          await expect(check).toBeEnabled()
          await capture("stopped")
        } finally {
          pending.resolve()
        }
        await check.click()
        await expect(config).toContainText("wasn’t found")
        await capture("missing")
        const key = config.getByRole("combobox", { name: "Key", exact: true })
        const changeKey = async (name: string) => {
          await key.click()
          await page.getByRole("option", { name: new RegExp(name) }).click()
          await expect(model).toHaveValue(original)
        }
        await changeKey("Beta")
        await expect(config).toContainText("is suggested for this key")
        await expect(check).toBeEnabled()
        await expect(config).not.toContainText("claude-haiku-4-5")
        const detail = page.locator("[data-verification-detail]:not([hidden])")
        await expect(detail).not.toContainText("claude-haiku-4-5")
        await capture("suggested")
        await changeKey("Test Token")
        await expect(config).toContainText("wasn’t found")
        await expect(detail).toContainText("claude-haiku-4-5")
        await changeKey("Gamma")
        await expect(config).toContainText("isn’t among this key’s suggestions")
        await expect(check).toBeEnabled()
        await capture("not-suggested")
        await model.fill("")
        await expect(model).toHaveValue("")
        await expect(check).not.toBeVisible()
        await capture("cleared")
        await model.fill(original)
        catalog = [original]
        await check.click()
        await expect(detail).toContainText(
          `Current test model ${original} is in this list.`,
        )
        await expect(model).toHaveValue(original)
        await expect(
          config.getByRole("status").filter({ hasText: original }),
        ).toHaveCount(0)
        await expect(check).not.toBeVisible()
        await capture("rechecked")
        await changeKey("Test Token")
        await expect(config).toContainText("hasn’t been checked yet")
        catalog = ["claude-haiku-4-5"]
        await context.route(
          baseUrl + "/v1/models**",
          (route) =>
            route.fulfill({
              json: {
                data: [{ id: catalog[0], type: "model" }],
                has_more: true,
              },
            }),
          { times: 1 },
        )
        await check.click()
        await expect(config).toContainText(
          "The model list is incomplete. Showing 1 so far.",
        )
        await expect(config).not.toContainText("wasn’t found")
        await expect(detail).not.toContainText("is not in this list")
        await expect(model).toHaveValue(original)
        await capture("partial")
        await config.getByRole("button", { name: "Retry model list" }).click()
        await expect(config).toContainText("wasn’t found")
        await expect(detail).toContainText("is not in this list")
        await config
          .getByRole("button", { name: "Use claude-haiku-4-5" })
          .click()
        await choose(protocol, "OpenAI-compatible")
        await expect(model).toHaveValue("claude-haiku-4-5")
        await capture("return")
        await config
          .getByRole("button", { name: original, exact: true })
          .click()
        await expect(model).toHaveValue(original)
        return
      }
      await expect(picker).toContainText(original)
      const assertModelColor = async () => {
        const reference = config.getByRole("combobox", {
          name: protocol,
          exact: true,
        })
        await expect(picker).toHaveCSS(
          "color",
          await reference.evaluate((el) => getComputedStyle(el).color),
        )
      }
      catalog = ["claude-haiku-4-5", original]
      const gate = createDeferred<void>()
      await context.route(
        baseUrl + "/v1/models**",
        async (route) => {
          await gate.promise
          await route.fallback()
        },
        { times: 1 },
      )
      try {
        await choose(client, "Codex CLI")
        await expect(config).toContainText("正在核对")
        await expect(picker).toContainText(original)
        await expect(picker).toBeEnabled()
        await expect(
          page.getByRole("button", { name: "运行常规测试", exact: true }),
        ).toBeEnabled()
        await capture("loading")
        await assertModelColor()
      } finally {
        gate.resolve()
      }
      await expectSilentMatch(original, "已获取 2 个模型。")
      await capture("exact")
      const enhanced = config.getByRole("switch", { name: "增强 CLI 模拟" })
      await expect(enhanced).toBeChecked()
      await enhanced.click()
      catalog = ["claude-haiku-4-5", variant]
      await context.route(
        baseUrl + "/v1/models**",
        (route) =>
          route.fulfill({
            json: { data: [{ id: catalog[0] }], has_more: true },
          }),
        { times: 1 },
      )
      await choose(client, "Claude Code")
      await expect(config).toContainText("未完整获取")
      await expect(config).not.toContainText("未找到")
      await expect(picker).toContainText(original)
      await capture("partial")
      await context.route(
        baseUrl + "/v1/models**",
        (route) => route.fulfill({ json: { data: [], has_more: true } }),
        { times: 1 },
      )
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expect(config).toContainText("在 0 个模型后未完整获取")
      await expect(picker).toContainText(original)
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expect(config).toContainText("有同族模型")
      await expect(enhanced).not.toBeChecked()
      await expect(config).not.toContainText("已关闭增强 CLI 模拟")
      await expect(picker).toContainText(original)
      await capture("variant")
      await assertModelColor()
      await config.getByRole("button", { name: "从列表选择" }).click()
      await expect(page.getByRole("option").first()).toContainText(variant)
      await expect(page.getByRole("option").first()).toContainText("同族")
      await captureVisualViews({
        page,
        ready: page.getByRole("option").first(),
        id: "profile-related-list",
        extensionDir,
      })
      await page.keyboard.press("Escape")
      await config.getByRole("button", { name: "改用 " + variant }).click()
      await expect(picker).toContainText(variant)
      catalog = ["gpt-5", original]
      await choose(protocol, "OpenAI 兼容")
      await expect(config).toContainText("上次在 OpenAI 兼容")
      await expect(picker).toContainText(variant)
      await capture("return")
      await assertModelColor()
      await expect(config).not.toContainText("有同族模型")
      await picker.click()
      await expect(page.getByRole("option").first()).toContainText("上次使用")
      await captureVisualViews({
        page,
        ready: page.getByRole("option").first(),
        id: "profile-last-list",
        extensionDir,
      })
      await page.keyboard.press("Escape")
      await config.getByRole("button", { name: original, exact: true }).click()
      await expect(picker).toContainText(original)
      await page.setViewportSize({ width: 380, height: 840 })
      await showVerificationSettings(page)
      await page.evaluate(() => document.documentElement.classList.add("dark"))
      await choose(client, "Gemini CLI")
      await expect(config.getByRole("alert")).toContainText("列表获取失败")
      await expect(picker).toContainText(original)
      await capture("failed")
      await assertModelColor()
      googleFailed = false
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expect(config).toContainText("未返回模型")
      await expect(picker).toContainText(original)
      await capture("empty")
      await assertModelColor()
      await page.setViewportSize({ width: 1440, height: 1000 })
      await showVerificationSettings(page)
      await page.keyboard.press("Escape")
      await expect(config).not.toBeVisible()
      await page.getByTestId(IDS.verifyButton).click()
      await expect(picker).toContainText("gpt-5")
      catalog = ["gpt-5"]
      await choose(client, "Claude Code")
      await expectSilentMatch("gpt-5", "已获取 1 个模型。")
      await expect(config).not.toContainText("上次在 Anthropic")
      googleFailed = true
      await choose(client, "Gemini CLI")
      await expect(config.getByRole("alert")).toContainText("列表获取失败")
      await context.route(baseUrl + "/v1beta/models**", (route) =>
        route.fulfill({
          json: {
            models: [
              {
                name: "models/gpt-5",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          },
        }),
      )
      const models = page.getByTestId(
        getApiCredentialProfileVerifyProbeTestId("models"),
      )
      await models.getByTestId(IDS.verifyProbeRunButton).click()
      await expect(models).toContainText("通过")
      await expect(picker).toContainText("gpt-5")
      await expectSilentMatch("gpt-5", "已获取 1 个模型。")
      await expect(config.getByRole("alert")).toHaveCount(0)
      await capture("recovered-with-cli")
      await choose(client, "普通 API")
      await expect(config.getByRole("alert")).toContainText("列表获取失败")
      await expect(picker.getByTitle("获取列表失败。")).toBeVisible()
      await expect(
        config.getByRole("button", { name: "重新获取列表" }),
      ).toBeEnabled()
      await expect(picker).toContainText("gpt-5")
      await models.getByTestId(IDS.verifyProbeRunButton).click()
      await expectSilentMatch("gpt-5", "已获取 1 个模型。")
      await expect(config.getByRole("alert")).toHaveCount(0)
      await capture("recovered")

      // The CLI's user-agent override takes an exclusive lock. Queue it between
      // pages so its response can arrive before the ordinary list is complete.
      const firstPage = createDeferred<void>()
      const lastPage = createDeferred<void>()
      await context.route(baseUrl + "/v1/models**", async (route) => {
        if (route.request().headers()["x-app"] === "cli") {
          return route.fulfill({
            json: { data: [{ id: "cli-only" }], has_more: false },
          })
        }
        if (new URL(route.request().url()).searchParams.has("after_id")) {
          await lastPage.promise
          return route.fulfill({
            json: { data: [{ id: "gpt-5" }], has_more: false },
          })
        }
        await firstPage.promise
        await route.fulfill({
          json: { data: [{ id: "other" }], has_more: true, last_id: "other" },
        })
      })
      try {
        await choose(client, "Claude Code")
        await expect(config).toContainText("正在核对")
        await models.getByTestId(IDS.verifyProbeRunButton).click()
        await expect
          .poll(() =>
            page.evaluate(async () =>
              (await navigator.locks.query()).pending?.some(
                (lock) =>
                  lock.name === "all-api-hub:request-header-overrides" &&
                  lock.mode === "exclusive",
              ),
            ),
          )
          .toBe(true)
        firstPage.resolve()
        await expect(models).toContainText("通过")
        await expect(config).not.toContainText("正在核对")
        await expect(config).toContainText("未找到")
      } finally {
        firstPage.resolve()
        lastPage.resolve()
      }
      // Completing the ordinary lookup cannot replace the selected CLI result.
      await expect(picker.getByTitle("已获取 1 个模型。")).toBeVisible()
      await choose(client, "普通 API")
      await expectSilentMatch("gpt-5", "已获取 2 个模型。")
      await capture("independent")
      await context.route(
        baseUrl + "/v1beta/models**",
        (route) => route.fulfill({ json: { models: [] } }),
        { times: 1 },
      )
      await choose(client, "Gemini CLI")
      await expect(config).toContainText("未返回模型")
      await context.route(
        baseUrl + "/v1beta/models**",
        (route) =>
          route.fulfill({
            json: { models: [{ name: "models/cli-only" }] },
          }),
        { times: 1 },
      )
      await models.getByTestId(IDS.verifyProbeRunButton).click()
      await expect(models).toContainText("通过")
      await expect(config).not.toContainText("未返回模型")
      await expect(picker.getByTitle("已获取 1 个模型。")).toBeVisible()
      await expect(picker).toContainText("gpt-5")
      await choose(client, "普通 API")
      await expect(config).toContainText("未返回模型")
      await expect(
        config.getByRole("button", { name: "重新获取列表" }),
      ).toBeEnabled()
      await capture("empty-with-cli")
      await context.route(baseUrl + "/v1/models**", (route) =>
        route.fulfill({
          json: {
            data: [{ id: "gpt-5" }, { id: "cli-only" }],
            has_more: false,
          },
        }),
      )
      await context.route(
        baseUrl + "/v1/models**",
        (route) => route.fulfill({ json: { data: [], has_more: true } }),
        { times: 1 },
      )
      await choose(client, "Claude Code")
      await expect(config).toContainText("在 0 个模型后未完整获取")
      await models.getByTestId(IDS.verifyProbeRunButton).click()
      await expect(models).toContainText("通过")
      await picker.click()
      await expect(page.getByRole("option", { name: "cli-only" })).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(config).not.toContainText("在 0 个模型后未完整获取")
      await expectSilentMatch("gpt-5", "已获取 2 个模型。")
      await expect(picker).toContainText("gpt-5")
      await capture("truncated-with-cli")
      await choose(client, "普通 API")
      await expect(config).toContainText("在 0 个模型后未完整获取")
      await context.route(
        baseUrl + "/v1/models**",
        (route) =>
          route.fulfill({
            json: { data: [{ id: "gpt-5" }, { id: "old" }], has_more: true },
          }),
        { times: 1 },
      )
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expect(config).not.toContainText("未完整获取")
      await picker.click()
      const menu = page.locator('[data-slot="popover-content"]').filter({
        has: page.getByRole("option", { name: "old" }),
      })
      await expect(menu).toContainText("在 2 个模型后未完整获取")
      await captureVisualViews({
        page,
        ready: menu,
        captureTarget: menu,
        id: "profile-partial-retry",
        extensionDir,
      })
      // Keep the failure active across any transport retries until the user retries.
      let refreshFails = true
      await context.route(baseUrl + "/v1/models**", (route) =>
        refreshFails
          ? route.fulfill({
              status: 401,
              json: { error: { message: "Unauthorized" } },
            })
          : route.fallback(),
      )
      await menu.getByRole("button", { name: "重新获取列表" }).click()
      await expect(menu.getByRole("option", { name: "old" })).toBeVisible()
      await expect(menu.getByRole("option", { name: "cli-only" })).toHaveCount(
        0,
      )
      await expect(menu.getByRole("option", { name: "gpt-5" })).toHaveCount(1)
      await page.keyboard.press("Escape")
      await expect(config.getByRole("alert")).toContainText("列表获取失败")
      refreshFails = false
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expectSilentMatch("gpt-5", "已获取 2 个模型。")
    },
  )
}
