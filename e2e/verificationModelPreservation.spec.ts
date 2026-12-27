import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS as IDS } from "~/features/ApiCredentialProfiles/testIds"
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

for (const source of ["profile", "account"] as const) {
  test(
    "keeps the " + source + " model through protocol and client changes",
    async ({ context, page, extensionId, extensionDir }) => {
      const account = source === "account"
      const baseUrl = "https://model-switch.example.test"
      const original = account ? "gpt-5.4" : "claude-sonnet-4.5"
      const variant = "vendor/claude-sonnet-4-5-20250929"
      const worker = await getServiceWorker(context)
      await stubLlmMetadataIndex(context)
      await forceExtensionLanguage(page, account ? "en" : "zh-CN")
      if (account) {
        await stubNewApiSiteRoutes(context, {
          baseUrl,
          models: [original],
          initialTokens: [buildNewApiToken({ key: "synthetic-key" })],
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
        await config.getByRole("button", { name: "Check model list" }).click()
        await expect(config).toContainText("wasn’t found")
        await capture("missing")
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
      const picker = page.getByTestId(IDS.verifyModelId)
      await expect(picker).toContainText(original)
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
      } finally {
        gate.resolve()
      }
      await expect(config).toContainText("列表中有此模型")
      await expect(picker).toContainText(original)
      await capture("exact")
      await config.getByRole("switch", { name: "增强 CLI 模拟" }).click()
      catalog = ["claude-haiku-4-5", variant]
      await choose(client, "Claude Code")
      await expect(config).toContainText("有同族模型")
      await expect(config).toContainText("已关闭增强 CLI 模拟")
      await expect(picker).toContainText(original)
      await capture("variant")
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
      googleFailed = false
      await config.getByRole("button", { name: "重新获取列表" }).click()
      await expect(config).toContainText("未返回模型")
      await expect(picker).toContainText(original)
      await capture("empty")
      await page.setViewportSize({ width: 1440, height: 1000 })
      await showVerificationSettings(page)
      await page.keyboard.press("Escape")
      await expect(config).not.toBeVisible()
      await page.getByTestId(IDS.verifyButton).click()
      await expect(picker).toContainText("gpt-5")
      await choose(client, "Claude Code")
      await expect(config).toContainText("列表中有此模型")
      await expect(config).not.toContainText("上次在 Anthropic")
    },
  )
}
